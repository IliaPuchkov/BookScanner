import { classifyAiError, fallbackReason, parseRetryAfterMs, retryDelayMs } from './ai-retry';

const apiError = (status: number, message = '', headers: Record<string, string> = {}) =>
  Object.assign(new Error(`${status} ${message}`), { status, headers });

describe('classifyAiError', () => {
  it('retries the provider limit (429 without Retry-After)', () => {
    const info = classifyAiError(apiError(429, 'Превышен лимит запросов к провайдеру'));
    expect(info).toMatchObject({ status: 429, retryable: true, retryAfterMs: undefined });
    expect(info.userMessage).toMatch(/перегружен/);
  });

  it('keeps Retry-After of the Polza limit and names the wait when it is long', () => {
    const minute = classifyAiError(apiError(429, '', { 'retry-after': '20' }));
    expect(minute.retryAfterMs).toBe(20_000);
    expect(minute.userMessage).toMatch(/перегружен/);

    const daily = classifyAiError(apiError(429, '', { 'retry-after': '3600' }));
    expect(daily.userMessage).toBe('Исчерпан лимит запросов к ИИ. Повторите через 60 мин');
  });

  it('retries 503 "finish_reason: error" and other 5xx / 408', () => {
    for (const status of [503, 502, 500, 504, 408]) {
      expect(classifyAiError(apiError(status, 'Провайдер прервал генерацию')).retryable).toBe(true);
    }
  });

  it('retries 400 when the provider could not fetch our photo (522 from storage)', () => {
    const info = classifyAiError(
      apiError(400, 'Received 522 status code when fetching image from URL: https://storage…'),
    );
    expect(info.retryable).toBe(true);
    expect(info.userMessage).toMatch(/фото/);
  });

  it('never retries other client errors', () => {
    for (const status of [400, 401, 402, 403, 404, 413]) {
      expect(classifyAiError(apiError(status, 'bad')).retryable).toBe(false);
    }
    expect(classifyAiError(apiError(402)).userMessage).toMatch(/баланс/);
  });

  it('retries errors without a status (network, empty or broken JSON)', () => {
    expect(classifyAiError(new Error('AI returned empty response')).retryable).toBe(true);
    expect(classifyAiError(new SyntaxError('Unexpected token')).retryable).toBe(true);
  });
});

describe('parseRetryAfterMs', () => {
  it('reads seconds, retry-after-ms, an HTTP date and a Headers object', () => {
    expect(parseRetryAfterMs({ 'retry-after': '5' })).toBe(5000);
    expect(parseRetryAfterMs({ 'retry-after-ms': '1500', 'retry-after': '5' })).toBe(1500);
    const now = Date.parse('2026-11-26T10:00:00Z');
    expect(parseRetryAfterMs({ 'retry-after': 'Thu, 26 Nov 2026 10:00:30 GMT' }, now)).toBe(30_000);
    expect(parseRetryAfterMs(new Headers({ 'retry-after': '7' }))).toBe(7000);
    expect(parseRetryAfterMs(undefined)).toBeUndefined();
    expect(parseRetryAfterMs({ 'retry-after': 'soon' })).toBeUndefined();
  });
});

describe('retryDelayMs', () => {
  it('grows 1, 2, 4, 8 s with at most 25% jitter', () => {
    const info = classifyAiError(apiError(503));
    expect([1, 2, 3, 4].map((a) => retryDelayMs(a, info, () => 0))).toEqual([1000, 2000, 4000, 8000]);
    expect(retryDelayMs(1, info, () => 1)).toBe(1250);
  });

  it('waits exactly Retry-After when given', () => {
    expect(retryDelayMs(1, classifyAiError(apiError(429, '', { 'retry-after': '12' })), () => 1)).toBe(12_000);
  });
});

describe('fallbackReason', () => {
  const aborted = apiError(
    503,
    'Провайдер прервал генерацию для модели "google/gemini-2.5-flash-lite": ответ обрезан или повреждён. Повторите запрос.',
  );

  it('book: the model stopped the answer itself — at once', () => {
    expect(classifyAiError(aborted).generationAborted).toBe(true);
    expect(fallbackReason(classifyAiError(aborted), 1)).toBe('book');
  });

  it('book: moderation rejected the photos (not retryable with the same model)', () => {
    const info = classifyAiError(apiError(403, 'Контент отклонён модерацией провайдера'));
    expect(info).toMatchObject({ retryable: false, contentRejected: true });
    expect(fallbackReason(info, 1)).toBe('book');
  });

  it('overload: after two failures of the primary, or a long Retry-After', () => {
    const overloaded = classifyAiError(apiError(429, 'Превышен лимит запросов к провайдеру'));
    expect(fallbackReason(overloaded, 1)).toBeNull();
    expect(fallbackReason(overloaded, 2)).toBe('overload');
    expect(fallbackReason(classifyAiError(apiError(429, '', { 'retry-after': '40' })), 1)).toBe('overload');
    expect(fallbackReason(classifyAiError(apiError(429, '', { 'retry-after': '3' })), 1)).toBeNull();
  });

  it('overload: a Polza outage (2026-12-13) is an overload, not a book problem', () => {
    const outage = classifyAiError(
      apiError(503, 'Внешний провайдер отклонил доступ. Поддержка уже уведомлена и восстанавливает подключение'),
    );
    expect(fallbackReason(outage, 1)).toBeNull();
    expect(fallbackReason(outage, 2)).toBe('overload');
  });

  it('never when another model would not help', () => {
    const photo = classifyAiError(apiError(400, 'Received 522 status code when fetching image from URL'));
    expect(fallbackReason(photo, 5)).toBeNull();
    expect(fallbackReason(classifyAiError(apiError(401)), 5)).toBeNull();
    expect(fallbackReason(classifyAiError(apiError(403, 'Forbidden')), 5)).toBeNull();
    expect(fallbackReason(classifyAiError(new Error('fetch failed')), 5)).toBeNull();
  });
});
