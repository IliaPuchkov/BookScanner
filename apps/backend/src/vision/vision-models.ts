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

/**
 * The models the admin can pick from. Add a model here after trying it on real books.
 * Measured 2026-12-15 on 681_KH94JF («Математика. 5 класс. Ч. 2», 4 photos; the old Gemini 2.5
 * answer: 170×240 mm, hard cover) with `reasoning: { effort: "none" }`; costs = Polza's
 * `cost_rub`. Every model read title, authors, ISBN, publisher, year, pages and print run.
 * Tried and rejected that day: gemma-3-12b/27b (broken JSON keys), gemma-4-26b (format 70×90 as
 * size), deepseek-v4-flash (doesn't see the photos, made up another book), glm-5.3-flash (reasons
 * anyway, no JSON), qwen4-35b (typos, wrong publisher), inkling-2-mini (typo, 70×90).
 * google/gemini-2.5-flash-lite (0.05 ₽, the primary until then) was dropped by Polza on 2026-12-15.
 */
export const VISION_MODELS: VisionModelInfo[] = [
  {
    id: 'qwen/qwen3.5-flash-02-23',
    name: 'Qwen 3.5 Flash',
    provider: 'Alibaba',
    costPerBookRub: 0.1,
    speed: '≈ 12 с',
    quality: 'Хорошее (1 книга)',
    tested: true,
    description:
      'Основная с 15.12.2026, когда Polza убрал Gemini 2.5 Flash Lite. На пробном учебнике ' +
      'верно прочитала все поля, аннотацию взяла с книги; высота 230 вместо 240 мм. ' +
      'Работает в облаке Alibaba — не зависит от Google и OpenAI.',
  },
  {
    id: 'openai/gpt-6-luna',
    name: 'GPT-6 Luna',
    provider: 'OpenAI',
    // 0.52 ₽ / 12–14 s until 2026-12-14: it was reasoning, `reasoning_effort` didn't turn it off
    costPerBookRub: 0.4,
    speed: '≈ 8–10 с',
    quality: 'Хорошее, полнее имена авторов',
    tested: true,
    description:
      'Распознаёт книги, на которых другие модели обрывают ответ (например, 619_KNLU0W), ' +
      'аннотацию пересказывает своими словами, толщину и вес часто не указывает. Цена ' +
      '0,3–0,4 ₽ — фото у OpenAI «весят» больше токенов. Другой провайдер — хорошая запасная.',
  },
  {
    id: 'tencent/hy4-flash',
    name: 'Hunyuan 4 Flash',
    provider: 'Tencent',
    costPerBookRub: 0.07,
    speed: '≈ 10 с',
    quality: 'Хорошее (1 книга)',
    tested: true,
    description:
      'Дешёвая. На пробном учебнике верно прочитала все поля и твёрдую обложку, ' +
      'аннотацию взяла с книги; размеры 205×225 вместо 170×240 мм.',
  },
  {
    id: 'google/gemma-4-31b-it',
    name: 'Gemma 4 31B',
    provider: 'Google (сторонний хостинг)',
    costPerBookRub: 0.06,
    speed: '≈ 5 с',
    quality: 'Среднее (1 книга)',
    tested: true,
    description:
      'Самая быстрая из годных и одна из самых дешёвых. На пробном учебнике: размеры ' +
      '145×215 вместо 170×240 мм, обложка «мягкая» вместо твёрдой, толщину и вес не указала; ' +
      'остальные поля верно.',
  },
  {
    id: 'bytedance-seed/seed-2.0-mini',
    name: 'Seed 2.0 Mini',
    provider: 'ByteDance',
    costPerBookRub: 0.09,
    speed: '≈ 8 с',
    quality: 'Хорошее (1 книга)',
    tested: true,
    description:
      'На пробном учебнике: ширина 145 вместо 170 мм, ISBN без дефисов, толщину и вес не ' +
      'указала, аннотацию сократила; остальное верно.',
  },
  {
    id: 'google/gemini-3.1-flash-lite-preview',
    name: 'Gemini 3.1 Flash Lite',
    provider: 'Google',
    costPerBookRub: 0.24,
    speed: '≈ 17 с',
    quality: 'Хорошее (1 книга)',
    tested: true,
    description:
      'Наследница Gemini 2.5 Flash Lite, но в 5 раз дороже (0,24 ₽ против 0,05 ₽). Тариф ' +
      '«flex», как у прежней: бывают перегрузки. На пробном учебнике высота 215 вместо 240 мм.',
  },
  {
    id: 'mistralai/mistral-small-2603',
    name: 'Mistral Small',
    provider: 'Mistral (Европа)',
    costPerBookRub: 0.2,
    speed: '≈ 7 с',
    quality: 'Среднее (1 книга)',
    tested: true,
    description:
      'На пробном учебнике обложка «мягкая» вместо твёрдой, аннотацию пересказала; ' +
      'остальное верно.',
  },
  {
    id: 'qwen/qwen3.6-plus',
    name: 'Qwen 3.6 Plus',
    provider: 'Alibaba',
    costPerBookRub: 0.5,
    speed: '≈ 16–20 с',
    quality: 'Хорошее (2 книги)',
    tested: true,
    description:
      'Крупная модель Alibaba: на обеих пробных книгах (учебники) всё верно, но в 5 раз ' +
      'дороже Qwen 3.5 Flash. С включёнными «размышлениями» было 161 с и 1,92 ₽ — теперь ' +
      'они отключены.',
  },
  {
    id: 'qwen/qwen3.5-9b',
    name: 'Qwen 3.5 9B',
    provider: 'Qwen (серверы Polza в России)',
    costPerBookRub: 0.2,
    speed: '≈ 10–25 с',
    quality: 'Слабее: ошибки в полях',
    tested: true,
    description:
      'Работает на серверах Polza, не зависит от Google и OpenAI. Цена прыгает: 0,06 ₽ на ' +
      'журнале «Знамя», 0,21 ₽ на учебнике. Ошибается в размерах и типе обложки, на журнале ' +
      'дала ISSN вместо ISBN и хэштеги с выдуманными словами.',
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
