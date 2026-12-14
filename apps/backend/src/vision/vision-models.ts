import { DEFAULT_VISION_MODEL } from '@bookscanner/ocr-processor';
import { DEFAULT_FALLBACK_DAILY_LIMIT, DEFAULT_FALLBACK_MODEL } from './ai-retry';

/** Settings keys of the recognition models (Настройки → «Карточка» → «Модель ИИ»). */
export const VISION_MODEL_SETTING = 'vision_ai_model';
export const VISION_FALLBACK_MODEL_SETTING = 'vision_ai_fallback_model';
export const VISION_FALLBACK_LIMIT_SETTING = 'vision_ai_fallback_daily_limit';

export interface VisionModelInfo {
  /** Polza.AI model id */
  id: string;
  name: string;
  provider: string;
  /** ₽ per book, measured on real requests in the Polza cabinet (December 2026) */
  costPerBookRub: number;
  /** Typical answer time, as measured */
  speed: string;
  quality: string;
  description: string;
}

/** The models the admin can pick from. Add a model here after trying it on real books. */
export const VISION_MODELS: VisionModelInfo[] = [
  {
    id: DEFAULT_VISION_MODEL,
    name: 'Gemini 2.5 Flash Lite',
    provider: 'Google',
    costPerBookRub: 0.05,
    speed: 'несколько секунд',
    quality: 'Хорошее',
    description:
      'Дешёвая и быстрая, хорошо читает обложки и выходные данные. Работает на «flex»-тарифе ' +
      'Google: бывают перегрузки (429/503) и сбои, а на некоторых книгах обрывает ответ ' +
      '(например, 619_KNLU0W).',
  },
  {
    id: 'openai/gpt-6-luna',
    name: 'GPT-6 Luna',
    provider: 'OpenAI',
    costPerBookRub: 0.52,
    speed: '12–14 с',
    quality: 'Хорошее, полнее имена авторов',
    description:
      'Примерно в 10 раз дороже Gemini. Распознаёт книги, на которых Gemini обрывает ответ, ' +
      'пишет авторов полными именами, аннотацию пересказывает своими словами. Другой ' +
      'провайдер, поэтому подходит как запасная при сбоях Gemini.',
  },
];

export const STANDARD_VISION_MODELS = {
  primary: DEFAULT_VISION_MODEL,
  fallback: DEFAULT_FALLBACK_MODEL,
  fallbackDailyLimit: DEFAULT_FALLBACK_DAILY_LIMIT,
};

export function isKnownVisionModel(id: string): boolean {
  return VISION_MODELS.some((m) => m.id === id);
}
