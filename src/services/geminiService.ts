import { BookAnalysisResult } from '../types';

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

const MAX_UPLOAD_DIMENSION = 1500; // Optimized for speed/quality balance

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

async function fileToImagePart(file: File): Promise<{ mimeType: string; data: string }> {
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
    mimeType: file.type || 'image/jpeg',
    data: base64EncodedData,
  };
}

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

export const analyzeBookImage = async (
  files: File[],
  condition: string,
  comment: string,
  modelName: string,
  promptTemplate: string
): Promise<BookAnalysisResult> => {
  const optimizedFiles = await Promise.all(files.map(resizeImageForUpload));
  const imageParts = await Promise.all(optimizedFiles.map(fileToImagePart));

  const response = await fetch('./api/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      imageParts,
      condition,
      comment,
      modelName: normalizeModel(modelName),
      promptTemplate,
    }),
  });

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    // Non-JSON response (e.g. HTML 404 on static-only host)
  }

  if (!response.ok) {
    const serverError =
      payload && typeof payload === 'object' && 'error' in payload && typeof (payload as { error: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : null;
    if (serverError) {
      throw new Error(serverError);
    }
    if (response.status === 404) {
      throw new Error('Серверный маршрут /api/analyze недоступен. Убедитесь, что приложение запущено через Node-сервер.');
    }
    throw new Error(`Ошибка сервера (${response.status}). Попробуйте ещё раз.`);
  }

  const result = payload as Partial<BookAnalysisResult> | null;
  if (!result?.bookDetails || !result?.priceAnalysis || !result?.adContent) {
    throw new Error('Получен неполный ответ от сервера.');
  }

  return result as BookAnalysisResult;
};