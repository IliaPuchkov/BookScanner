import { Injectable, Logger, Inject, HttpException, HttpStatus } from "@nestjs/common";
import { classifyAiError, retryDelayMs, fallbackReason } from "./ai-retry";
import {
  STANDARD_VISION_MODELS,
  VISION_FALLBACK_LIMIT_SETTING,
  VISION_FALLBACK_MODEL_SETTING,
  VISION_MODEL_SETTING,
  VISION_MODELS,
  isKnownVisionModel,
} from "./vision-models";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue } from "bullmq";
import { VISION_QUEUE, VISION_JOBS } from "./vision.constants";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { ConfigService } from "@nestjs/config";
import { OcrResult } from "./entities/ocr-result.entity";
import { BooksService } from "../books/books.service";
import { PhotosService } from "../photos/photos.service";
import { SettingsService } from "../settings/settings.service";
import { CardDefaultsService } from "../card/card-defaults.service";
import { fillDefaults, type CardDefaultableValues } from "../card/card-defaults";
import {
  IStorageProvider,
  STORAGE_PROVIDER,
} from "../photos/storage/storage.interface";
import { GeminiVisionExtractor, isPlausibleWeight } from "@bookscanner/ocr-processor";
import {
  PaperType,
  CoverType,
  DEFAULT_PRICE,
  DEFAULT_LOWER_PRICE,
  type IExtractionResult,
} from "@bookscanner/shared";
import { Book } from "../books/entities/book.entity";

function normalizeCase(value: string | undefined | null): string | undefined {
  if (!value) return value ?? undefined;
  const letters = value.match(/[\p{L}]/gu) ?? [];
  if (letters.length === 0) return value;
  const upperCount = letters.filter((c) => c === c.toUpperCase()).length;
  if (upperCount / letters.length < 0.8) return value;
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

function normalizePaperType(
  value: string | undefined | null,
): PaperType | undefined {
  if (!value) return undefined;
  const lower = value.toLowerCase().trim();
  if (lower.includes("глянц")) return PaperType.GLOSSY;
  if (lower.includes("матов")) return PaperType.MATTE;
  return PaperType.OFFSET;
}

function normalizeCoverType(
  value: string | undefined | null,
): CoverType | undefined {
  if (!value) return undefined;
  const lower = value.toLowerCase().trim();
  if (lower.includes("мягк")) return CoverType.SOFTCOVER;
  return CoverType.HARDCOVER;
}

@Injectable()
export class VisionService {
  private readonly logger = new Logger(VisionService.name);

  constructor(
    @InjectRepository(OcrResult)
    private readonly ocrResultRepository: Repository<OcrResult>,
    @InjectRepository(Book)
    private readonly bookRepository: Repository<Book>,
    private readonly booksService: BooksService,
    private readonly photosService: PhotosService,
    private readonly settingsService: SettingsService,
    private readonly cardDefaults: CardDefaultsService,
    private readonly configService: ConfigService,
    @Inject(STORAGE_PROVIDER)
    private readonly storage: IStorageProvider,
    @InjectQueue(VISION_QUEUE)
    private readonly extractionQueue: Queue,
  ) {}

  /**
   * The app waits 120 s for the synchronous preview (builds up to 1.14.0: 60 s — they just time
   * out on a long retry); a queue job can take longer. The deadline only stops new attempts, so leave
   * room for one more request after it.
   */
  // overloadFallback: use the (11× dearer) fallback model when the primary is overloaded or down —
  // only where a person waits. A queue job is retried later instead (JOB_OPTS backoff).
  private readonly PREVIEW_AI_BUDGET = { maxAttempts: 5, deadlineMs: 80_000, overloadFallback: true };
  private readonly JOB_AI_BUDGET = { maxAttempts: 6, deadlineMs: 150_000, overloadFallback: false };

  private readonly JOB_OPTS = {
    removeOnComplete: 100,
    removeOnFail: 200,
    // A Polza outage lasts minutes to hours: retry the job after 1, 2, 4, 8 min, not seconds
    attempts: 5,
    backoff: { type: "exponential" as const, delay: 60_000 },
  };

  // ─── Queue ────────────────────────────────────────────────────────────────

  async queueExtraction(bookId: string): Promise<{ queued: number }> {
    let ocrResult = await this.ocrResultRepository.findOne({ where: { bookId } });
    if (!ocrResult) {
      ocrResult = this.ocrResultRepository.create({ bookId, status: "pending" });
    } else {
      ocrResult.status = "pending";
      ocrResult.errorMessage = null as any;
    }
    await this.ocrResultRepository.save(ocrResult);
    await this.extractionQueue.add(VISION_JOBS.EXTRACT_BOOK, { bookId }, this.JOB_OPTS);
    this.logger.log(`[${bookId}] queued for extraction`);
    return { queued: 1 };
  }

  async queueBulkExtraction(bookIds: string[]): Promise<{ queued: number }> {
    const jobs = bookIds.map((bookId) => ({
      name: VISION_JOBS.EXTRACT_BOOK,
      data: { bookId },
      opts: this.JOB_OPTS,
    }));
    await this.ocrResultRepository
      .createQueryBuilder()
      .update()
      .set({ status: "pending", errorMessage: null as any })
      .where("book_id IN (:...bookIds)", { bookIds })
      .execute();
    await this.extractionQueue.addBulk(jobs);
    this.logger.log(`bulk queued ${bookIds.length} books`);
    return { queued: bookIds.length };
  }

  // ─── BullMQ job ───────────────────────────────────────────────────────────

  async extractBookData(bookId: string) {
    this.logger.log(`[${bookId}] ── extractBookData START (BullMQ job)`);

    const photos = await this.photosService.findByBookId(bookId);
    this.logger.log(`[${bookId}] photos in DB: ${photos.length}`);

    let ocrResult = await this.ocrResultRepository.findOne({ where: { bookId } });
    if (!ocrResult) {
      ocrResult = this.ocrResultRepository.create({ bookId, status: "processing" });
    } else {
      ocrResult.status = "processing";
    }

    try {
      ocrResult = await this.ocrResultRepository.save(ocrResult);

      const { extractor, imageUrls, availablePhotos, prompt, models } =
        await this.prepareExtractor(bookId, photos);

      const { result, extractedData } = await this.runAiWithRetry(
        bookId,
        extractor,
        imageUrls,
        prompt,
        this.JOB_AI_BUDGET,
        models,
      );

      // 1a: the AI's answer, normalized; 1b: price formula + card defaults (marked as such)
      const calculatedPrice = await this.calculatePrice(extractedData.price ?? undefined);
      const raw = this.buildUpdatePayload(extractedData, calculatedPrice);
      const { values, defaulted } = fillDefaults(
        raw as CardDefaultableValues,
        await this.cardDefaults.get(),
      );
      await this.booksService.applyExtraction(bookId, { ...raw, ...values }, defaulted);

      ocrResult.photo01Extraction = (availablePhotos[0] ? result : null) as unknown as Record<string, unknown>;
      ocrResult.photo02Extraction = null as unknown as Record<string, unknown>;
      ocrResult.extractedData = extractedData as unknown as Record<string, unknown>;
      ocrResult.status = "completed";
      await this.ocrResultRepository.save(ocrResult);

      this.logger.log(`[${bookId}] ── extractBookData DONE`);
      return { ocrResult, mergedData: extractedData, photosProcessed: photos.length };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(`[${bookId}] ── extractBookData FAILED: ${msg}`);
      if (ocrResult.id) {
        ocrResult.status = "failed";
        ocrResult.errorMessage = msg;
        await this.ocrResultRepository.save(ocrResult).catch((e) =>
          this.logger.error(`[${bookId}] could not save failed status: ${e?.message}`),
        );
      }
      throw error;
    }
  }

  // ─── Preview (synchronous, admin screen) ─────────────────────────────────

  async extractBookDataPreview(bookId: string): Promise<{
    extractedData: Record<string, unknown>;
    calculatedPrice: number;
  }> {
    this.logger.log(`[${bookId}] ── extractBookDataPreview START`);

    const photos = await this.photosService.findByBookId(bookId);
    this.logger.log(`[${bookId}] photos in DB: ${photos.length}`);

    let ocrResult = await this.ocrResultRepository.findOne({ where: { bookId } });
    if (!ocrResult) {
      ocrResult = this.ocrResultRepository.create({ bookId, status: "processing" });
    } else {
      ocrResult.status = "processing";
    }

    try {
      ocrResult = await this.ocrResultRepository.save(ocrResult);

      const { extractor, imageUrls, availablePhotos, prompt, models } =
        await this.prepareExtractor(bookId, photos);

      const { result, extractedData } = await this.runAiWithRetry(
        bookId,
        extractor,
        imageUrls,
        prompt,
        this.PREVIEW_AI_BUDGET,
        models,
      );

      const calculatedPrice = await this.calculatePrice(extractedData.price ?? undefined);

      ocrResult.photo01Extraction = (availablePhotos[0] ? result : null) as unknown as Record<string, unknown>;
      ocrResult.photo02Extraction = null as unknown as Record<string, unknown>;
      ocrResult.extractedData = extractedData as unknown as Record<string, unknown>;
      ocrResult.status = "completed";
      await this.ocrResultRepository.save(ocrResult);

      this.logger.log(`[${bookId}] ── extractBookDataPreview DONE`);
      // Raw tags: the hashtag rules belong to the Ozon payload, not to the card
      return {
        extractedData: extractedData as unknown as Record<string, unknown>,
        calculatedPrice,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.error(`[${bookId}] ── extractBookDataPreview FAILED: ${msg}`);
      if (ocrResult.id) {
        ocrResult.status = "failed";
        ocrResult.errorMessage = msg;
        await this.ocrResultRepository.save(ocrResult).catch((e) =>
          this.logger.error(`[${bookId}] could not save failed status: ${e?.message}`),
        );
      }
      throw error;
    }
  }

  // ─── Private helpers ──────────────────────────────────────────────────────

  private async prepareExtractor(bookId: string, photos: any[]) {
    const apiKey = this.configService.get<string>("POLZA_AI_API_KEY");
    if (!apiKey) throw new Error("POLZA_AI_API_KEY не настроен");

    const prompt = await this.settingsService.getValue<string>(
      "vision_ai_prompt",
      this.getDefaultPrompt(),
    );

    const models = await this.getModelSettings();

    const extractor = new GeminiVisionExtractor(apiKey);
    const availablePhotos = photos
      .slice(0, 4)
      .filter((p) => p && (p.fileKey || p.fileUrl));
    const imageUrls = await Promise.all(
      availablePhotos.map((p) =>
        p.fileKey
          ? this.storage.getSignedUrl(p.fileKey, 3600)
          : Promise.resolve(p.fileUrl),
      ),
    );

    this.logger.log(`[${bookId}] sending ${imageUrls.length} image(s) to AI`);
    if (imageUrls.length === 0) {
      throw new Error(
        `No images available for book ${bookId}: ${photos.length} photo(s) in DB but none have a valid fileKey`,
      );
    }

    return {
      extractor,
      imageUrls,
      availablePhotos,
      prompt,
      models,
    };
  }

  // ─── Model choice (Настройки → «Модель ИИ») ───────────────────────────────

  /** Primary model, fallback (used when the primary fails, see fallbackReason; "" = off) and the
   * daily cap of fallback answers. */
  async getModelSettings(): Promise<{ primary: string; fallback: string; fallbackDailyLimit: number }> {
    const primary =
      (
        await this.settingsService.getValue<string>(VISION_MODEL_SETTING, STANDARD_VISION_MODELS.primary)
      )?.trim() || STANDARD_VISION_MODELS.primary;
    const fallback = (
      await this.settingsService.getValue<string>(
        VISION_FALLBACK_MODEL_SETTING,
        STANDARD_VISION_MODELS.fallback,
      )
    )?.trim() ?? "";
    const limit = Number(
      await this.settingsService.getValue<string | number>(
        VISION_FALLBACK_LIMIT_SETTING,
        STANDARD_VISION_MODELS.fallbackDailyLimit,
      ),
    );
    return {
      primary,
      fallback,
      fallbackDailyLimit: Number.isFinite(limit) ? limit : STANDARD_VISION_MODELS.fallbackDailyLimit,
    };
  }

  async getModelsOverview() {
    return {
      ...(await this.getModelSettings()),
      fallbackUsedToday: await this.fallbackUsedToday(),
      models: VISION_MODELS,
      standard: STANDARD_VISION_MODELS,
    };
  }

  async saveModelSettings(dto: { primary: string; fallback: string; fallbackDailyLimit: number }) {
    const primary = dto.primary.trim();
    const fallback = dto.fallback.trim();
    if (!isKnownVisionModel(primary)) {
      throw new HttpException("Неизвестная основная модель", HttpStatus.BAD_REQUEST);
    }
    if (fallback && !isKnownVisionModel(fallback)) {
      throw new HttpException("Неизвестная запасная модель", HttpStatus.BAD_REQUEST);
    }
    if (fallback === primary) {
      throw new HttpException("Запасная модель должна отличаться от основной", HttpStatus.BAD_REQUEST);
    }
    await this.settingsService.upsert({
      key: VISION_MODEL_SETTING,
      value: primary,
      description: "Модель ИИ для распознавания книг (Polza.AI)",
      valueType: "string",
    });
    await this.settingsService.upsert({
      key: VISION_FALLBACK_MODEL_SETTING,
      value: fallback,
      description: "Запасная модель ИИ, если основная не справилась (пусто — нет)",
      valueType: "string",
    });
    await this.settingsService.upsert({
      key: VISION_FALLBACK_LIMIT_SETTING,
      value: String(dto.fallbackDailyLimit),
      description: "Сколько ответов запасной модели в сутки (0 — не использовать)",
      valueType: "number",
    });
    return this.getModelsOverview();
  }

  /** A random book for «Проверить на книге»: has photos and a completed recognition to compare with. */
  async randomTestBook(): Promise<{ sku: string; title: string | null }> {
    const rows: Array<{ sku: string; title: string | null }> = await this.bookRepository.query(
      `SELECT b.sku, b.title
         FROM books b
         JOIN ocr_results o ON o.book_id = b.id AND o.status = 'completed'
        WHERE b.sku IS NOT NULL
          AND EXISTS (SELECT 1 FROM book_photos p WHERE p.book_id = b.id)
        ORDER BY random()
        LIMIT 1`,
    );
    if (!rows.length) throw new HttpException("Нет книг с фото и распознаванием", HttpStatus.NOT_FOUND);
    return rows[0];
  }

  /**
   * Settings → «Модель ИИ» → «Проверить на книге»: one request of the book's photos to the chosen
   * model, without retries or fallback. Nothing is written — not the card, not ocr_results, not
   * the fallback counter. Errors come back in the body (with Polza's text) so the admin sees why.
   */
  async testModel(dto: { sku: string; model: string }) {
    const model = dto.model.trim();
    if (!isKnownVisionModel(model)) {
      throw new HttpException("Модели нет в списке", HttpStatus.BAD_REQUEST);
    }
    const sku = dto.sku.trim();
    const book = await this.bookRepository
      .createQueryBuilder("book")
      .select(["book.id", "book.sku", "book.title", "book.author"])
      .where("LOWER(book.sku) = LOWER(:sku)", { sku })
      .getOne();
    if (!book) {
      throw new HttpException(`Книга с артикулом «${sku}» не найдена`, HttpStatus.NOT_FOUND);
    }

    const photos = await this.photosService.findByBookId(book.id);
    const { extractor, imageUrls, prompt } = await this.prepareExtractor(book.id, photos);
    const saved = await this.ocrResultRepository.findOne({ where: { bookId: book.id } });
    const base = {
      book: { id: book.id, sku: book.sku, title: book.title, author: book.author },
      model,
      photos: imageUrls.length,
      saved: (saved?.extractedData ?? null) as Record<string, unknown> | null,
    };

    const startedAt = Date.now();
    try {
      const { data, usage, finishReason } = await extractor.extractBookDataDetailed(
        imageUrls.map((url) => ({ url })),
        prompt,
        model,
      );
      const ms = Date.now() - startedAt;
      this.logger.log(`[${book.id}] model test ${model}: ${ms} ms, ${usage.costRub ?? "?"} ₽`);
      return {
        ...base,
        ms,
        usage,
        finishReason,
        result: this.normalizeAiResult(data as unknown as Record<string, unknown>) as unknown as Record<string, unknown>,
      };
    } catch (err) {
      const ms = Date.now() - startedAt;
      const info = classifyAiError(err);
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`[${book.id}] model test ${model} failed after ${ms} ms: ${msg}`);
      const e = err as { rawResponse?: string; usage?: unknown };
      return {
        ...base,
        ms,
        usage: e?.usage ?? null,
        error: info.status
          ? `${info.userMessage}. Ответ Polza: ${msg}`
          : e?.rawResponse !== undefined
            ? `Ответ модели — не JSON: ${msg}`
            : `Нет ответа: ${msg}`,
        rawResponse: e?.rawResponse ?? null,
      };
    }
  }

  /**
   * AI sometimes wraps its response in an array-like object: {"0": {...data...}}
   * instead of returning a flat IExtractionResult. This flattens such responses.
   */
  private normalizeAiResult(raw: Record<string, unknown>): IExtractionResult {
    // Detect array-wrapping: {"0": {...}, "1": {...}} — merge all numeric buckets
    const numericKeys = Object.keys(raw).filter((k) => /^\d+$/.test(k));
    if (numericKeys.length > 0 && !raw.title && !raw.author && !raw.isbn) {
      this.logger.warn(
        `AI returned array-wrapped response with keys [${numericKeys.join(', ')}] — flattening`,
      );
      const merged: Record<string, unknown> = {};
      for (const k of numericKeys) {
        const bucket = raw[k];
        if (bucket && typeof bucket === 'object') {
          Object.assign(merged, bucket);
        }
      }
      return merged as IExtractionResult;
    }
    return raw as IExtractionResult;
  }

  private async runAiWithRetry(
    bookId: string,
    extractor: GeminiVisionExtractor,
    imageUrls: string[],
    prompt: string,
    budget: { maxAttempts: number; deadlineMs: number; overloadFallback: boolean },
    models: { primary: string; fallback: string; fallbackDailyLimit: number },
  ): Promise<{ result: IExtractionResult; extractedData: IExtractionResult }> {
    const primaryModel = models.primary;
    const fallbackModel = models.fallback;
    let result: IExtractionResult | undefined;
    let model = primaryModel;
    let primaryFailures = 0;
    const startedAt = Date.now();
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    let emptyResults = 0;

    for (let attempt = 1; ; attempt++) {
      try {
        this.logger.log(`[${bookId}] AI attempt ${attempt}/${budget.maxAttempts} (${model})…`);
        const raw = await extractor.extractBookData(
          imageUrls.map((url) => ({ url })),
          prompt,
          model,
        );
        result = this.normalizeAiResult(raw as unknown as Record<string, unknown>);
        this.logger.log(
          `[${bookId}] AI attempt ${attempt} result: ` +
          `title=${JSON.stringify(result.title)}, ` +
          `author=${JSON.stringify(result.author)}, ` +
          `isbn=${JSON.stringify(result.isbn)}, ` +
          `price=${result.price}`,
        );
        if (model !== primaryModel) await this.countFallbackUse(bookId);
        if (result.title || result.author || result.isbn) {
          this.logger.log(`[${bookId}] AI returned key fields on attempt ${attempt}`);
          break;
        }
        emptyResults++;
        const pause = 3000 * emptyResults;
        if (
          emptyResults < 3 &&
          attempt < budget.maxAttempts &&
          Date.now() - startedAt + pause <= budget.deadlineMs
        ) {
          this.logger.warn(`[${bookId}] attempt ${attempt}: no key fields, retrying in ${pause / 1000}s`);
          await sleep(pause);
        } else {
          this.logger.warn(`[${bookId}] attempt ${attempt}: no key fields — proceeding with defaults`);
          break;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const info = classifyAiError(err);
        if (model === primaryModel && info.retryable) primaryFailures++;
        const reason =
          fallbackModel && fallbackModel !== model && model === primaryModel
            ? fallbackReason(info, primaryFailures)
            : null;
        let switchModel =
          reason === "book" || (reason === "overload" && budget.overloadFallback);
        if (switchModel && !(await this.fallbackAllowedToday(models.fallbackDailyLimit))) {
          this.logger.warn(
            `[${bookId}] fallback ${fallbackModel} skipped: daily limit ${models.fallbackDailyLimit} reached`,
          );
          switchModel = false;
        }
        // Another model has its own limits — no need to wait out the primary's Retry-After
        const pause = switchModel ? 1000 : retryDelayMs(attempt, info);
        const canRetry =
          (info.retryable || switchModel) &&
          attempt < budget.maxAttempts &&
          Date.now() - startedAt + pause <= budget.deadlineMs;
        this.logger.error(
          `[${bookId}] AI attempt ${attempt} threw (status=${info.status ?? "-"}): ${msg}` +
            (canRetry
              ? ` — retrying in ${(pause / 1000).toFixed(1)}s${switchModel ? ` with fallback ${fallbackModel} (${reason})` : ""}`
              : " — giving up"),
        );
        if (!canRetry) {
          // The app shows this text; the raw Polza error stays in the log above.
          throw new HttpException(
            info.userMessage,
            info.status === 429 ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.SERVICE_UNAVAILABLE,
          );
        }
        if (switchModel) model = fallbackModel;
        await sleep(pause);
      }
    }

    // No defaults here: ocr_results keeps what the AI said, only an impossible weight is dropped
    const extractedData: IExtractionResult = { ...result! };
    if (extractedData.weightGross != null && !isPlausibleWeight(extractedData.weightGross)) {
      this.logger.warn(
        `[${bookId}] implausible AI weightGross=${extractedData.weightGross}g — dropped`,
      );
      extractedData.weightGross = undefined;
    }

    return { result: result!, extractedData };
  }

  /** Redis key of today's fallback answers (Moscow date, like Polza's daily limits). */
  private fallbackCounterKey(): string {
    const moscow = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
    return `vision:fallback-used:${moscow}`;
  }

  /** Under the daily limit of fallback answers? A Redis failure allows it (better a dear answer
   * than none); limit ≤ 0 = no fallback at all. */
  private async fallbackAllowedToday(limit: number): Promise<boolean> {
    if (limit <= 0) return false;
    const used = await this.fallbackUsedToday();
    return used === null || used < limit;
  }

  /** Fallback answers today; null when Redis can't be read. */
  private async fallbackUsedToday(): Promise<number | null> {
    try {
      const redis = await this.extractionQueue.client;
      return Number(await redis.get(this.fallbackCounterKey())) || 0;
    } catch (e) {
      this.logger.warn(`fallback counter read failed: ${(e as Error)?.message}`);
      return null;
    }
  }

  /** Counts every answer the fallback model gave (Polza charges for answers, not for errors). */
  private async countFallbackUse(bookId: string): Promise<void> {
    try {
      const redis = await this.extractionQueue.client;
      const key = this.fallbackCounterKey();
      const used = await redis.incr(key);
      if (used === 1) await redis.expire(key, 3 * 24 * 3600);
      this.logger.log(`[${bookId}] fallback answers today: ${used}`);
    } catch (e) {
      this.logger.warn(`[${bookId}] fallback counter update failed: ${(e as Error)?.message}`);
    }
  }

  private buildUpdatePayload(
    extractedData: IExtractionResult,
    calculatedPrice: number,
  ): Partial<Book> {
    const parseIntSafe = (v: unknown): number | undefined => {
      if (v == null) return undefined;
      const n = parseInt(String(v).replace(/[\s,.']/g, ''), 10);
      return isNaN(n) ? undefined : n;
    };

    return {
      title: normalizeCase(extractedData.title),
      author: normalizeCase(extractedData.author),
      isbn: extractedData.isbn,
      publisher: extractedData.publisher,
      yearPublished: parseIntSafe(extractedData.yearPublished),
      dimensions: {
        width: Number(extractedData.width) || 0,
        height: Number(extractedData.height) || 0,
        depth: Number(extractedData.depth) || 0,
      },
      weightGross: extractedData.weightGross,
      weightNet: extractedData.weightNet,
      paperType: normalizePaperType(extractedData.paperType),
      coverType: normalizeCoverType(extractedData.coverType),
      pageCount: parseIntSafe(extractedData.pageCount),
      printRun: parseIntSafe(extractedData.printRun),
      price: calculatedPrice,
      // The «book is not new» prefix is added by the Ozon payload (ozon_payload_config)
      annotation: extractedData.annotation || undefined,
      language: extractedData.language,
      hashtags: extractedData.hashtags,
    };
  }

  private async calculatePrice(aiPrice: number | undefined | null): Promise<number> {
    const [priceDefault, priceMin, discountThreshold, discountPercent, multiplier] =
      await Promise.all([
        this.settingsService.getValue<number>("price_default", DEFAULT_PRICE),
        this.settingsService.getValue<number>("price_min", DEFAULT_LOWER_PRICE),
        this.settingsService.getValue<number>("price_discount_threshold", 1200),
        this.settingsService.getValue<number>("price_discount_percent", 15),
        this.settingsService.getValue<number>("price_ai_multiplier", 9),
      ]);

    if (!aiPrice || aiPrice <= 0) return priceDefault;
    const adjusted = aiPrice * multiplier;
    if (adjusted < priceMin) return priceMin;
    if (adjusted > discountThreshold)
      return Math.round(adjusted * (1 - discountPercent / 100));
    return Math.round(adjusted);
  }

  // ─── Other ────────────────────────────────────────────────────────────────

  async getOcrResult(bookId: string) {
    return this.ocrResultRepository.findOne({ where: { bookId } });
  }

  async isbnLookup(isbn: string) {
    return { isbn, found: false, message: "ISBN-поиск будет реализован позже" };
  }

  private getDefaultPrompt(): string {
    return `Извлеки из фотографии книги следующую информацию в формате JSON:

- title (название книги)
- author (автор книги)
- isbn (Если их два и более, то выбери один наиболее подходящий)
- publisher (издательство)
- yearPublished (год издания)
- width (ширина в мм)
- height (высота в мм)
- depth (толщина в мм)
- weightGross (вес в граммах)
- paperType (тип бумаги)
- coverType (тип обложки)
- pageCount (количество страниц)
- printRun (тираж книги — число экземпляров, обычно указано на странице с выходными данными)
- annotation (аннотация книги - НЕ БОЛЕЕ 500 СИМВОЛОВ)
- price (выполни поиск по title на Ozon.ru, найди цену; верни число без валюты. Если цену не удается найти, то оцени книгу сам исходя из похожих книг. Укажи цену в рублях, только число без валюты и запятых)
- hashtags (массив хэштегов для маркетплейса Озон. Правила:
    - язык: русский
    - каждый хэштег начинается с # и содержит только буквы и цифры
    - если хэштег состоит из 2+ слов — соединить  слова нижним подчеркиванием _
    - длина каждого хэштега должна быть не более 29 символов!!!!
    - НЕ добавлять бренды, параметры или название товара, никаких рекламных выражений или названий маркетинговых акций
    - НИКАКОГО упоминания политики, военных действий или запрещенных веществ
    - сгенерируй как можно больше релевантных хэштегов (до 30)
    - включи: жанр, тематику, эпоху, настроение, аудиторию, ключевые темы книги, литературное направление, похожие авторы/жанры
    - примеры: #классика, #русская_литература, #проза, #детектив, #советская_книга, #приключения)

Если не найдешь какую-то информацию, то выполни поиск книги по isbn.

Если какое-то поле не удается определить, верни null для этого поля.`;
  }
}
