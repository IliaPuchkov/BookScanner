import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Book } from '../../books/entities/book.entity';
import { OzonApiClient } from '../ozon-api.client';
import { CONTENT_KINDS, ContentKind, isApplied, NO_REASON, rejectionReason } from './content-check';

/** Ozon applies a change within minutes (photos are downloaded first); check after that */
const CHECK_DELAY_MIN = 15;
const CHECKS_PER_RUN = 40;

interface CheckRow {
  id: string;
  kind: ContentKind;
  storeId: string | null;
  taskId: string | null;
  bookIds: string[];
}

export interface ContentError {
  bookId: string;
  sku: string;
  title: string;
  kind: ContentKind;
  storeName: string | null;
  reason: string;
  createdAt: Date;
}

/**
 * Checks that what the content crons (extra photos, rich content, video covers) sent shows up on
 * Ozon. Ozon answers «imported» even when it re-validates the whole card, finds an old error
 * (year vs category, empty ТН ВЭД, unknown publisher, banned hashtag…) and drops the change.
 * Such books get their «sent» mark cleared and a row in ozon_content_errors with Ozon's reason;
 * the push crons leave them out until the card is edited (notRejectedSql).
 */
@Injectable()
export class ContentCheckService {
  private readonly logger = new Logger(ContentCheckService.name);
  private running = false;

  constructor(
    @InjectRepository(Book)
    private readonly bookRepository: Repository<Book>,
    private readonly ozonApiClient: OzonApiClient,
  ) {}

  /** Called by a push cron after a batch went to Ozon. Never throws. */
  async record(kind: ContentKind, storeId: string | undefined, taskId: number | null, bookIds: string[]) {
    if (!bookIds.length) return;
    try {
      await this.bookRepository.query(
        `INSERT INTO ozon_content_checks (kind, "storeId", "taskId", "bookIds") VALUES ($1, $2, $3, $4::uuid[])`,
        [kind, storeId ?? null, taskId, bookIds],
      );
    } catch (error) {
      this.logger.warn(`Content check: could not record ${kind} task ${taskId} — ${error}`);
    }
  }

  async runChecks(): Promise<{ checked: number; rejected: number }> {
    const result = { checked: 0, rejected: 0 };
    if (this.running) return result;
    this.running = true;
    try {
      const rows: CheckRow[] = await this.bookRepository.query(
        `SELECT id, kind, "storeId", "taskId", "bookIds" FROM ozon_content_checks
          WHERE "checkedAt" IS NULL AND "createdAt" < now() - make_interval(mins => $1)
          ORDER BY "createdAt" LIMIT $2`,
        [CHECK_DELAY_MIN, CHECKS_PER_RUN],
      );
      const known = new Set((await this.ozonApiClient.getAllStores()).map((s) => s.id));
      for (const row of rows) {
        try {
          if (row.storeId && !known.has(row.storeId)) {
            await this.close(row.id); // store deleted: nothing to ask
            continue;
          }
          const r = await this.check(row);
          result.checked += r.checked;
          result.rejected += r.rejected;
          await this.close(row.id);
        } catch (error) {
          this.logger.warn(`Content check ${row.kind} ${row.id}: ${error} — next run`);
        }
      }
      if (result.rejected) {
        this.logger.log(`Content check: ${result.checked} books checked, ${result.rejected} not applied on Ozon`);
      }
      return result;
    } finally {
      this.running = false;
    }
  }

  private async check(row: CheckRow): Promise<{ checked: number; rejected: number }> {
    const storeId = row.storeId || undefined;
    const books: Array<{ id: string; sku: string; status: string; own: number; expected: number }> =
      await this.bookRepository.query(
      `SELECT b.id, b.sku, b.status,
              (SELECT count(*) FROM book_photos p WHERE p.book_id = b.id)::int AS own,
              (SELECT count(*) FROM book_photos p WHERE p.book_id = b.id)::int
                + COALESCE(jsonb_array_length(b."extraPhotosUrls"), 0) AS expected
         FROM books b WHERE b.id = ANY($1::uuid[])`,
      [row.bookIds],
    );
    // only books still published and still marked as sent are worth judging
    const column = CONTENT_KINDS[row.kind].column;
    const sent: Array<{ id: string }> = await this.bookRepository.query(
      `SELECT id FROM books WHERE id = ANY($1::uuid[]) AND "${column}" IS NOT NULL AND status = 'published'`,
      [row.bookIds],
    );
    const sentIds = new Set(sent.map((s) => s.id));
    const todo = books.filter((b) => sentIds.has(b.id));
    if (!todo.length) return { checked: 0, rejected: 0 };

    const states = await this.ozonApiClient.getProductStates(todo.map((b) => b.sku), storeId);
    const failed = todo.filter((b) => !isApplied(row.kind, states.get(b.sku), { own: b.own, expected: b.expected }));
    const ok = todo.filter((b) => !failed.includes(b));

    if (ok.length) {
      await this.bookRepository.query(`DELETE FROM ozon_content_errors WHERE kind = $1 AND "bookId" = ANY($2::uuid[])`, [
        row.kind,
        ok.map((b) => b.id),
      ]);
    }
    if (!failed.length) return { checked: todo.length, rejected: 0 };

    const reasons = new Map<string, string>();
    if (row.taskId) {
      try {
        for (const item of await this.ozonApiClient.getImportInfo(Number(row.taskId), storeId)) {
          reasons.set(item.offer_id, rejectionReason(item.errors as Array<{ code?: string; message?: string; level?: string }>));
        }
      } catch (error) {
        this.logger.warn(`Content check: import info of task ${row.taskId} failed — ${error}`);
      }
    }
    // no task (checks of old sends) or a task without error-level messages: the card's own errors
    const unexplained = failed.filter((b) => states.has(b.sku) && (!reasons.get(b.sku) || reasons.get(b.sku) === NO_REASON));
    if (unexplained.length) {
      try {
        const cardErrors = await this.ozonApiClient.getProductErrors(unexplained.map((b) => b.sku), storeId);
        for (const [sku, texts] of cardErrors) reasons.set(sku, texts.join('; ').slice(0, 1000));
      } catch (error) {
        this.logger.warn(`Content check: product errors lookup failed — ${error}`);
      }
    }
    for (const b of failed) {
      const reason = states.has(b.sku) ? reasons.get(b.sku) ?? NO_REASON : 'Товар не найден на Ozon в этом магазине';
      await this.bookRepository.query(
        `INSERT INTO ozon_content_errors ("bookId", kind, "storeId", reason, "taskId") VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT ("bookId", kind) DO UPDATE
           SET "storeId" = EXCLUDED."storeId", reason = EXCLUDED.reason, "taskId" = EXCLUDED."taskId", "createdAt" = now()`,
        [b.id, row.kind, row.storeId, reason, row.taskId],
      );
    }
    // raw SQL: must not bump updatedAt — an edit of the card after this is what lets it retry
    await this.bookRepository.query(`UPDATE books SET "${column}" = NULL WHERE id = ANY($1::uuid[])`, [
      failed.map((b) => b.id),
    ]);
    return { checked: todo.length, rejected: failed.length };
  }

  private close(id: string) {
    return this.bookRepository.query(`UPDATE ozon_content_checks SET "checkedAt" = now() WHERE id = $1`, [id]);
  }

  /** Books whose content didn't show up on Ozon, newest first; `counts` per kind. */
  async listErrors(kind?: ContentKind, limit = 100, offset = 0) {
    const where = kind ? `WHERE ce.kind = $3` : '';
    const params: unknown[] = [limit, offset, ...(kind ? [kind] : [])];
    const items: Array<Omit<ContentError, 'storeName'> & { storeId: string | null }> = await this.bookRepository.query(
      `SELECT ce."bookId", b.sku, b.title, ce.kind, ce."storeId", ce.reason, ce."createdAt"
         FROM ozon_content_errors ce JOIN books b ON b.id = ce."bookId"
         ${where}
        ORDER BY ce."createdAt" DESC, b.sku LIMIT $1 OFFSET $2`,
      params,
    );
    const counts: Array<{ kind: ContentKind; n: number }> = await this.bookRepository.query(
      `SELECT kind, count(*)::int AS n FROM ozon_content_errors GROUP BY kind`,
    );
    const pending: Array<{ n: number }> = await this.bookRepository.query(
      `SELECT count(*)::int AS n FROM ozon_content_checks WHERE "checkedAt" IS NULL`,
    );
    const names = new Map((await this.ozonApiClient.getAllStores()).map((s) => [s.id, s.name]));
    return {
      counts: Object.fromEntries(counts.map((c) => [c.kind, c.n])) as Partial<Record<ContentKind, number>>,
      pendingChecks: pending[0]?.n ?? 0,
      items: items.map(({ storeId, ...i }) => ({ ...i, storeName: storeId ? names.get(storeId) ?? null : null })),
    };
  }
}
