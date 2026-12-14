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
  /** ₽ per book: measured in the Polza cabinet (December 2026) when `tested`, else an estimate */
  costPerBookRub: number;
  /** Typical answer time, as measured */
  speed: string;
  quality: string;
  description: string;
  /** false = added from Polza's catalogue, not tried on our books yet: cost is an estimate */
  tested: boolean;
}

const UNTESTED = {
  tested: false,
  speed: 'не замерена',
  quality: 'Не проверена',
};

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
    tested: true,
  },
  {
    id: 'openai/gpt-6-luna',
    name: 'GPT-6 Luna',
    provider: 'OpenAI',
    // 0.52 ₽ / 12–14 s until 2026-12-14: it was reasoning, `reasoning_effort` didn't turn it off
    costPerBookRub: 0.3,
    speed: '≈ 10 с',
    quality: 'Хорошее, полнее имена авторов',
    description:
      'Примерно в 6 раз дороже Gemini. Распознаёт книги, на которых Gemini обрывает ответ, ' +
      'пишет авторов полными именами, аннотацию пересказывает своими словами. Другой ' +
      'провайдер, поэтому подходит как запасная при сбоях Gemini.',
    tested: true,
  },
  {
    // Tried on one book (675_0S7WFB, 2026-12-14): 24 s, 0.058 ₽. Needs our JSON mode
    // (response_format) — without it the model reasons and burns ~1500 tokens (0.43 ₽) on nothing.
    id: 'qwen/qwen3.5-9b',
    name: 'Qwen 3.5 9B',
    provider: 'Qwen (серверы Polza в России)',
    costPerBookRub: 0.06,
    speed: '≈ 25 с',
    quality: 'Слабее: ошибки в полях и хэштегах',
    description:
      'По цене как Gemini, но медленнее и заметно менее точная: на пробной книге — неполное ' +
      'название, ISSN вместо ISBN, неверный тип обложки и размеры, завышенная цена, хэштеги с ' +
      'выдуманными словами. Работает на серверах Polza, не зависит от сбоев Google и OpenAI. ' +
      'Проверена только на одной книге.',
    tested: true,
  },
  // Added 2026-12-14 from Polza's catalogue (direct providers, not Google/OpenAI/Anthropic, all
  // with JSON mode) to try during their outages. Cost = catalogue price × ~5.6k prompt + 0.5k
  // answer tokens — a lower bound: Qwen 3.5 9B was estimated at 0.012 ₽ and charged 0.058 ₽.
  {
    ...UNTESTED,
    id: 'qwen/qwen3.5-flash-02-23',
    name: 'Qwen 3.5 Flash',
    provider: 'Alibaba',
    costPerBookRub: 0.06,
    description:
      'Быстрая модель Alibaba, работает в облаке Alibaba — не зависит от Google и OpenAI. ' +
      'Цена — оценка по каталогу Polza, реальная может быть выше. Проверьте на книгах.',
  },
  {
    ...UNTESTED,
    id: 'bytedance-seed/seed-2.0-mini',
    name: 'Seed 2.0 Mini',
    provider: 'ByteDance',
    costPerBookRub: 0.09,
    description:
      'Модели Seed хорошо читают текст с фото. Работает у ByteDance напрямую. ' +
      'Цена — оценка по каталогу Polza, реальная может быть выше. Проверьте на книгах.',
  },
  {
    ...UNTESTED,
    id: 'mistralai/mistral-small-2603',
    name: 'Mistral Small',
    provider: 'Mistral (Европа)',
    costPerBookRub: 0.14,
    description:
      'Европейский провайдер, хорошо знает кириллицу. Работает у Mistral напрямую. ' +
      'Цена — оценка по каталогу Polza, реальная может быть выше. Проверьте на книгах.',
  },
  {
    id: 'qwen/qwen3.6-plus',
    name: 'Qwen 3.6 Plus',
    provider: 'Alibaba',
    costPerBookRub: 0.42,
    speed: '≈ 20 с',
    quality: 'Хорошее (проверена на 1 книге)',
    tested: true,
    description:
      'Крупная модель Alibaba — другой провайдер, чем Google и OpenAI. На учебнике ' +
      '«Обществознание. 10 класс» верно прочитала ISBN, авторов, год, страницы, тираж, бумагу, ' +
      'аннотация по делу. Дороже и медленнее GPT-6 Luna. С включёнными «размышлениями» ' +
      'было 161 с и 1,92 ₽ — теперь они отключены.',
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
