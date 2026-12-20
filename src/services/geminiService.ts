import { GoogleGenAI } from '@google/genai';
import { BookAnalysisResult, PriceSource } from '../types';

export const AVAILABLE_MODELS = [
  {
    id: 'gemini-helium',
    label: 'Gemini Helium (Рекомендуется)',
    description: 'Быстрый и точный разбор фото и текста',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    description: 'Максимально лёгкая и быстрая модель',
  },
] as const;

export type SupportedModelId = (typeof AVAILABLE_MODELS)[number]['id'];

export const DEFAULT_MODEL: SupportedModelId = 'gemini-helium';

export const normalizeModel = (model?: string): SupportedModelId => {
  if (model && AVAILABLE_MODELS.some((m) => m.id === model)) {
    return model as SupportedModelId;
  }
  return DEFAULT_MODEL;
};

const getApiKey = (): string => {
  const viteKey = import.meta.env.VITE_API_KEY;
  const injectedKey = typeof process !== 'undefined' ? process.env.GEMINI_API_KEY : '';
  return (viteKey || injectedKey || '').trim();
};

const MAX_UPLOAD_DIMENSION = 1500; // Optimized for speed/quality balance

const SYSTEM_INSTRUCTION = `Ты — эксперт по оценке и продаже подержанных книг.
Твоя цель — помочь пользователю точно определить издание, оценить разумную рыночную цену и составить привлекательное, информативное объявление о продаже.
Ты должен анализировать фотографии, извлекать метаданные и генерировать продающий текст.

ПРАВИЛА:
1. Ответ должен быть СТРОГО в формате JSON по заданной схеме.
2. Не используй Markdown-обёртку (без \`\`\`json).
3. Будь объективен, но пиши живо и по делу.
4. Если не уверен в годе, тираже или издательстве — не выдумывай, пиши "не указано".
5. Всегда указывай тираж, если он виден на фотографии с выходными данными.`;

export const DEFAULT_PROMPT_TEMPLATE = `Проанализируй эти фотографии книги.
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
  type: 'object',
  properties: {
    bookDetails: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        author: { type: 'string' },
        year: { type: 'string' },
        publisher: { type: 'string' },
        isbn: { type: ['string', 'null'] },
        genre: { type: ['string', 'null'] },
        circulation: { type: ['string', 'null'] },
        pageCount: { type: ['integer', 'null'] },
        format: { type: ['string', 'null'] },
      },
      required: ['title', 'author', 'year', 'publisher'],
    },
    priceAnalysis: {
      type: 'object',
      properties: {
        suggestedPrice: { type: 'integer' },
        min_price: { type: 'integer' },
        max_price: { type: 'integer' },
        findbookUrl: { type: 'string' },
      },
      required: ['suggestedPrice', 'min_price', 'max_price', 'findbookUrl'],
    },
    adContent: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
      },
      required: ['title', 'description'],
    },
  },
  required: ['bookDetails', 'priceAnalysis', 'adContent'],
};

const sanitizeFindbookUrl = (rawUrl: string | undefined, title: string, author: string): string => {
  if (typeof rawUrl === 'string') {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
    } catch {
      // Fall through to generated search URL
    }
  }
  const params = new URLSearchParams({
    title: title || '',
    authors: author || '',
  });
  return `https://www.findbook.ru/search/d1?${params.toString()}`;
};

const extractPriceSources = (steps: unknown): PriceSource[] => {
  if (!Array.isArray(steps)) return [];
  const seen = new Set<string>();
  const sources: PriceSource[] = [];

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const typedStep = step as { type?: string; content?: unknown[] };
    if (typedStep.type !== 'model_output' || !Array.isArray(typedStep.content)) continue;

    for (const block of typedStep.content) {
      if (!block || typeof block !== 'object') continue;
      const typedBlock = block as { type?: string; annotations?: unknown[] };
      if (typedBlock.type !== 'text' || !Array.isArray(typedBlock.annotations)) continue;

      for (const ann of typedBlock.annotations) {
        if (!ann || typeof ann !== 'object') continue;
        const typedAnn = ann as { type?: string; url?: string; title?: string };
        if (typedAnn.type !== 'url_citation' || typeof typedAnn.url !== 'string') continue;

        try {
          const parsed = new URL(typedAnn.url);
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
          const cleanUrl = parsed.toString();
          if (seen.has(cleanUrl)) continue;
          seen.add(cleanUrl);
          sources.push({
            url: cleanUrl,
            title: typeof typedAnn.title === 'string' && typedAnn.title.trim() ? typedAnn.title.trim() : undefined,
          });
        } catch {
          // Skip invalid URLs
        }
      }
    }
  }

  return sources.slice(0, 6);
};

const extractJsonText = (rawText: string): string => {
  const cleaned = rawText.trim().replace(/^```json\s*|^```\s*|\s*```$/g, '').trim();
  if (cleaned.startsWith('{') && cleaned.endsWith('}')) {
    return cleaned;
  }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return cleaned.slice(firstBrace, lastBrace + 1);
  }
  return cleaned;
};

const WEB_SEARCH_INSTRUCTION = `

Перед тем как указать цены (min_price, max_price, suggestedPrice), обязательно выполни поиск в интернете по названию книги, автору и году издания (Alib.ru, LibeX, Avito, Meshok, FindBook, Ozon). Опирайся на реально найденные предложения с учётом состояния книги. Не добавляй никаких ссылок или пояснений вне JSON-объекта.`;

const extractErrorInfo = (err: unknown): { status?: number; message: string } => {
  if (err && typeof err === 'object') {
    const anyErr = err as { status?: number; statusCode?: number; code?: number; message?: string };
    return {
      status:
        anyErr.status ??
        anyErr.statusCode ??
        (typeof anyErr.code === 'number' ? anyErr.code : undefined),
      message: typeof anyErr.message === 'string' ? anyErr.message : String(err),
    };
  }
  return { message: String(err) };
};

const isNonRetryableError = (status?: number, message = ''): boolean => {
  if (status === 400 || status === 401 || status === 403) return true;
  const upper = message.toUpperCase();
  return (
    upper.includes('API_KEY_INVALID') ||
    upper.includes('API KEY NOT VALID') ||
    upper.includes('API KEY IS MISSING') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('INVALID_ARGUMENT')
  );
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Resizes an image if it's too large, maintaining aspect ratio.
 */
const resizeImageForUpload = (file: File): Promise<File> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;

        if (width <= MAX_UPLOAD_DIMENSION && height <= MAX_UPLOAD_DIMENSION) {
          return resolve(file);
        }

        if (width > height) {
          height *= MAX_UPLOAD_DIMENSION / width;
          width = MAX_UPLOAD_DIMENSION;
        } else {
          width *= MAX_UPLOAD_DIMENSION / height;
          height = MAX_UPLOAD_DIMENSION;
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(width);
        canvas.height = Math.round(height);

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          return reject(new Error('Не удалось обработать изображение.'));
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        canvas.toBlob(
          (blob) => {
            if (!blob) {
              return reject(new Error('Не удалось сжать изображение.'));
            }
            const newFile = new File([blob], file.name, {
              type: 'image/jpeg',
              lastModified: Date.now(),
            });
            resolve(newFile);
          },
          'image/jpeg',
          0.85
        );
      };
      img.onerror = () => reject(new Error(`Не удалось загрузить файл "${file.name}".`));
      img.src = event.target?.result as string;
    };
    reader.onerror = () => reject(new Error(`Не удалось прочитать файл "${file.name}".`));
    reader.readAsDataURL(file);
  });
};

async function fileToImageBlock(file: File): Promise<{ type: 'image'; mime_type: string; data: string }> {
  const base64EncodedData = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result !== 'string' || !result.includes(',')) {
        return reject(new Error(`Не удалось закодировать файл "${file.name}".`));
      }
      resolve(result.split(',')[1]);
    };
    reader.onerror = () => reject(new Error(`Не удалось прочитать файл "${file.name}".`));
    reader.readAsDataURL(file);
  });

  return {
    type: 'image',
    mime_type: file.type || 'image/jpeg',
    data: base64EncodedData,
  };
}

export const analyzeBookImage = async (
  files: File[],
  condition: string,
  comment: string,
  modelName: string,
  promptTemplate: string,
  useWebSearch: boolean = false
): Promise<BookAnalysisResult> => {
  const apiKey = getApiKey();
  if (!apiKey) {
    throw new Error(
      'Не найден API-ключ Gemini. Проверьте переменную VITE_API_KEY (или GEMINI_API_KEY) в настройках хостинга и пересоберите сайт.'
    );
  }

  const ai = new GoogleGenAI({ apiKey });

  let userPrompt = promptTemplate.replace('{{condition}}', condition);
  if (comment && comment.trim() !== '') {
    userPrompt += `\n\nОбрати внимание на комментарий пользователя: "${comment.trim()}"`;
  }
  if (useWebSearch) {
    userPrompt += WEB_SEARCH_INSTRUCTION;
  }

  const optimizedFiles = await Promise.all(files.map(resizeImageForUpload));
  const imageBlocks = await Promise.all(optimizedFiles.map(fileToImageBlock));

  const selectedModel = normalizeModel(modelName);
  const modelsToTry = [
    selectedModel,
    ...AVAILABLE_MODELS.map((m) => m.id).filter((id) => id !== selectedModel),
  ];

  let lastStatus: number | undefined;
  let lastMessage = '';

  const runInteraction = async (model: string, includeResponseFormat: boolean) => {
    const requestPayload = {
      model,
      input: [
        ...imageBlocks,
        {
          type: 'text' as const,
          text: userPrompt,
        },
      ],
      system_instruction: SYSTEM_INSTRUCTION,
      ...(includeResponseFormat
        ? {
            response_format: {
              type: 'text' as const,
              mime_type: 'application/json',
              schema: responseSchema,
            },
          }
        : {}),
      ...(useWebSearch ? { tools: [{ type: 'google_search' as const }] } : {}),
      store: false,
    };

    return ai.interactions.create(requestPayload);
  };

  for (let i = 0; i < modelsToTry.length; i++) {
    const currentModel = modelsToTry[i];
    try {
      let interaction;
      try {
        interaction = await runInteraction(currentModel, true);
      } catch (firstErr) {
        const info = extractErrorInfo(firstErr);
        const lower = info.message.toLowerCase();
        const isSchemaWithToolError =
          useWebSearch &&
          info.status === 400 &&
          (lower.includes('response_format') || lower.includes('schema') || lower.includes('json'));
        if (!isSchemaWithToolError) {
          throw firstErr;
        }
        interaction = await runInteraction(currentModel, false);
      }

      const jsonText = interaction.output_text?.trim();
      if (!jsonText) {
        throw new Error('Пустой ответ от модели.');
      }

      const cleanedJsonText = extractJsonText(jsonText);
      const parsed = JSON.parse(cleanedJsonText) as Partial<BookAnalysisResult>;

      if (!parsed?.bookDetails || !parsed?.priceAnalysis || !parsed?.adContent) {
        throw new Error('Неполный ответ от модели.');
      }

      parsed.priceAnalysis.findbookUrl = sanitizeFindbookUrl(
        parsed.priceAnalysis.findbookUrl,
        parsed.bookDetails.title,
        parsed.bookDetails.author
      );

      if (useWebSearch) {
        const sources = extractPriceSources(interaction.steps);
        if (sources.length > 0) {
          parsed.priceAnalysis.sources = sources;
        }
      }

      return parsed as BookAnalysisResult;
    } catch (err) {
      const { status, message } = extractErrorInfo(err);
      lastStatus = status;
      lastMessage = message;
      console.warn(`Ошибка при вызове модели ${currentModel}:`, status ?? '', message);

      if (isNonRetryableError(status, message)) {
        break;
      }

      if (i < modelsToTry.length - 1) {
        await sleep(600 * (i + 1));
      }
    }
  }

  if (lastStatus === 429 || lastMessage.includes('429') || lastMessage.includes('RESOURCE_EXHAUSTED')) {
    throw new Error(
      'Слишком много запросов или исчерпан лимит бесплатного тарифа. Подождите немного и попробуйте снова.'
    );
  }

  if (
    lastStatus === 401 ||
    lastStatus === 403 ||
    lastMessage.toUpperCase().includes('API_KEY_INVALID') ||
    lastMessage.toUpperCase().includes('API KEY NOT VALID') ||
    lastMessage.toUpperCase().includes('PERMISSION_DENIED')
  ) {
    throw new Error('Ошибка авторизации API. Проверьте ключ Gemini в настройках хостинга.');
  }

  throw new Error(
    lastMessage
      ? `Произошла ошибка при анализе изображения: ${lastMessage}`
      : 'Произошла ошибка при анализе изображения.'
  );
};