import "dotenv/config";
import express from "express";
import path from "path";
import { GoogleGenAI } from "@google/genai";

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: "25mb" }));

const ALLOWED_MODELS = ["gemini-helium", "gemini-3.5-flash-lite"] as const;
type AllowedModel = (typeof ALLOWED_MODELS)[number];
const DEFAULT_MODEL: AllowedModel = "gemini-helium";
const MAX_IMAGES = 5;

const SYSTEM_INSTRUCTION = `Ты — эксперт по оценке и продаже подержанных книг.
Твоя цель — помочь пользователю точно определить издание, оценить разумную рыночную цену и составить привлекательное, информативное объявление о продаже.
Ты должен анализировать фотографии, извлекать метаданные и генерировать продающий текст.

ПРАВИЛА:
1. Ответ должен быть СТРОГО в формате JSON по заданной схеме.
2. Не используй Markdown-обёртку (без \`\`\`json).
3. Будь объективен, но пиши живо и по делу.
4. Если не уверен в годе, тираже или издательстве — не выдумывай, пиши "не указано".
5. Всегда указывай тираж, если он виден на фотографии с выходными данными.`;

const DEFAULT_PROMPT_TEMPLATE = `Проанализируй эти фотографии книги.
Состояние книги: "{{condition}}".

Заполни следующую JSON структуру:

1. bookDetails:
   - Извлеки: Название, Автор, Год, Издательство, ISBN (если есть), Жанр, Тираж, Стр., Формат.

2. priceAnalysis:
   - min_price/max_price: Оцени примерный диапазон цен на вторичном рынке (в рублях) для такого издания и состояния.
   - suggestedPrice: Рекомендуемая цена продажи (чтобы продать за 2-3 недели).
   - findbookUrl: Ссылка поиска (https://www.findbook.ru/search/d1?title=Название&authors=Фамилия).

3. adContent:
   - title: Заголовок объявления (до 50 символов). Формат: "Название, Автор".
   - description: Текст объявления.
     - Начни с эмоционального крючка (почему эту книгу стоит купить).
     - Затем описание сюжета/содержания (кратко).
     - В чем ценность и уникальность этой книги?
     - Затем состояние и характеристики, ОБЯЗАТЕЛЬНО укажи тираж (если есть).
     - Не пиши шаблонные фразы вроде "Продам книгу".`;

const responseSchema = {
  type: "object",
  properties: {
    bookDetails: {
      type: "object",
      properties: {
        title: { type: "string" },
        author: { type: "string" },
        year: { type: "string" },
        publisher: { type: "string" },
        isbn: { type: ["string", "null"] },
        genre: { type: ["string", "null"] },
        circulation: { type: ["string", "null"] },
        pageCount: { type: ["integer", "null"] },
        format: { type: ["string", "null"] },
      },
      required: ["title", "author", "year", "publisher"],
    },
    priceAnalysis: {
      type: "object",
      properties: {
        suggestedPrice: { type: "integer" },
        min_price: { type: "integer" },
        max_price: { type: "integer" },
        findbookUrl: { type: "string" },
      },
      required: ["suggestedPrice", "min_price", "max_price", "findbookUrl"],
    },
    adContent: {
      type: "object",
      properties: {
        title: { type: "string" },
        description: { type: "string" },
      },
      required: ["title", "description"],
    },
  },
  required: ["bookDetails", "priceAnalysis", "adContent"],
};

interface IncomingImagePart {
  mimeType: string;
  data: string;
}

const sanitizeFindbookUrl = (rawUrl: string | undefined, title: string, author: string): string => {
  if (typeof rawUrl === "string") {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return parsed.toString();
      }
    } catch {
      // Fall through to generated search URL
    }
  }
  const params = new URLSearchParams({
    title: title || "",
    authors: author || "",
  });
  return `https://www.findbook.ru/search/d1?${params.toString()}`;
};

const extractErrorInfo = (err: unknown): { status?: number; message: string } => {
  if (err && typeof err === "object") {
    const anyErr = err as { status?: number; statusCode?: number; code?: number; message?: string };
    return {
      status: anyErr.status ?? anyErr.statusCode ?? (typeof anyErr.code === "number" ? anyErr.code : undefined),
      message: typeof anyErr.message === "string" ? anyErr.message : String(err),
    };
  }
  return { message: String(err) };
};

const isNonRetryableError = (status?: number, message = ""): boolean => {
  if (status === 400 || status === 401 || status === 403) return true;
  const upper = message.toUpperCase();
  return (
    upper.includes("API_KEY_INVALID") ||
    upper.includes("API KEY NOT VALID") ||
    upper.includes("API KEY IS MISSING") ||
    upper.includes("PERMISSION_DENIED") ||
    upper.includes("INVALID_ARGUMENT")
  );
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const getGeminiClient = (): GoogleGenAI | null => {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
};

app.post("/api/analyze", async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(500).json({
      error: "На сервере не задан GEMINI_API_KEY. Добавьте его в Settings > Secrets.",
    });
  }

  const { imageParts, condition, comment, modelName, promptTemplate } = req.body ?? {};

  if (!Array.isArray(imageParts) || imageParts.length === 0) {
    return res.status(400).json({ error: "Нужно загрузить хотя бы одно изображение." });
  }
  if (imageParts.length > MAX_IMAGES) {
    return res.status(400).json({ error: `Можно загрузить не более ${MAX_IMAGES} изображений.` });
  }

  const sanitizedImages: IncomingImagePart[] = [];
  for (const part of imageParts) {
    if (
      !part ||
      typeof part.mimeType !== "string" ||
      !part.mimeType.startsWith("image/") ||
      typeof part.data !== "string" ||
      part.data.trim().length === 0
    ) {
      return res.status(400).json({ error: "Некорректный формат изображения." });
    }
    sanitizedImages.push({
      mimeType: part.mimeType,
      data: part.data,
    });
  }

  const safeCondition =
    typeof condition === "string" && condition.trim().length > 0
      ? condition.trim().slice(0, 100)
      : "Хорошее";

  const safeComment = typeof comment === "string" ? comment.trim().slice(0, 1000) : "";

  const baseTemplate =
    typeof promptTemplate === "string" && promptTemplate.trim().length > 0
      ? promptTemplate.slice(0, 4000)
      : DEFAULT_PROMPT_TEMPLATE;

  let userPrompt = baseTemplate.replace("{{condition}}", safeCondition);
  if (safeComment) {
    userPrompt += `\n\nОбрати внимание на комментарий пользователя: "${safeComment}"`;
  }

  const selectedModel: AllowedModel = ALLOWED_MODELS.includes(modelName)
    ? (modelName as AllowedModel)
    : DEFAULT_MODEL;

  const modelsToTry: AllowedModel[] = [
    selectedModel,
    ...ALLOWED_MODELS.filter((m) => m !== selectedModel),
  ];

  const inputBlocks = [
    ...sanitizedImages.map((img) => ({
      type: "image" as const,
      mime_type: img.mimeType,
      data: img.data,
    })),
    {
      type: "text" as const,
      text: userPrompt,
    },
  ];

  let lastStatus: number | undefined;
  let lastMessage = "";

  for (let i = 0; i < modelsToTry.length; i++) {
    const currentModel = modelsToTry[i];
    try {
      const interaction = await ai.interactions.create({
        model: currentModel,
        input: inputBlocks,
        system_instruction: SYSTEM_INSTRUCTION,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: responseSchema,
        },
        store: false,
      });

      const jsonText = interaction.output_text?.trim();
      if (!jsonText) {
        throw new Error("Пустой ответ от модели.");
      }

      const cleanedJsonText = jsonText.replace(/^```json\s*|^\s*```|```\s*$/g, "");
      const parsed = JSON.parse(cleanedJsonText);

      if (!parsed?.bookDetails || !parsed?.priceAnalysis || !parsed?.adContent) {
        throw new Error("Неполный ответ от модели.");
      }

      parsed.priceAnalysis.findbookUrl = sanitizeFindbookUrl(
        parsed.priceAnalysis.findbookUrl,
        parsed.bookDetails.title,
        parsed.bookDetails.author
      );

      return res.json(parsed);
    } catch (err) {
      const { status, message } = extractErrorInfo(err);
      lastStatus = status;
      lastMessage = message;
      console.warn(`Ошибка при вызове модели ${currentModel}:`, status ?? "", message);

      if (isNonRetryableError(status, message)) {
        break;
      }

      if (i < modelsToTry.length - 1) {
        await sleep(600 * (i + 1));
      }
    }
  }

  if (lastStatus === 429 || lastMessage.includes("429") || lastMessage.includes("RESOURCE_EXHAUSTED")) {
    return res.status(429).json({
      error: "Слишком много запросов или исчерпан лимит бесплатного тарифа. Подождите немного и попробуйте снова.",
    });
  }

  if (
    lastStatus === 401 ||
    lastStatus === 403 ||
    lastMessage.toUpperCase().includes("API_KEY_INVALID") ||
    lastMessage.toUpperCase().includes("API KEY NOT VALID") ||
    lastMessage.toUpperCase().includes("PERMISSION_DENIED")
  ) {
    return res.status(lastStatus ?? 403).json({
      error: "Ошибка авторизации API. Проверьте GEMINI_API_KEY в Settings > Secrets.",
    });
  }

  return res.status(502).json({
    error: lastMessage
      ? `Не удалось проанализировать изображения: ${lastMessage}`
      : "Произошла ошибка при анализе изображения.",
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.method === "GET" && !req.path.startsWith("/api/")) {
        return res.sendFile(path.join(distPath, "index.html"));
      }
      next();
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
