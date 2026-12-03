import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Checking that Ozon applied what the content crons sent (ozon/content-check): Ozon answers
 * «imported» even when it re-validates the card, finds an old error and drops the change.
 * - ozon_content_checks: one row per sent batch (kind, store, task, books), checked ~15 min later
 * - ozon_content_errors: books where the change didn't show up on Ozon, with Ozon's reason
 * Books already marked as sent get one check row per 100 books, without a task id.
 */
export class AddOzonContentChecks1748600000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ozon_content_checks" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "kind" varchar(20) NOT NULL,
        "storeId" varchar,
        "taskId" bigint,
        "bookIds" uuid[] NOT NULL,
        "createdAt" timestamp NOT NULL DEFAULT now(),
        "checkedAt" timestamp
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "idx_ozon_content_checks_open" ON "ozon_content_checks" ("createdAt") WHERE "checkedAt" IS NULL`,
    );
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "ozon_content_errors" (
        "bookId" uuid NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
        "kind" varchar(20) NOT NULL,
        "storeId" varchar,
        "reason" text NOT NULL,
        "taskId" bigint,
        "createdAt" timestamp NOT NULL DEFAULT now(),
        PRIMARY KEY ("bookId", "kind")
      )
    `);

    // one-time check of everything sent before this migration
    for (const [kind, column] of [
      ['extra_photos', 'extraPhotosSyncedAt'],
      ['rich_content', 'richContentSyncedAt'],
      ['video_cover', 'videoCoverSyncedAt'],
    ]) {
      await queryRunner.query(
        `INSERT INTO "ozon_content_checks" ("kind", "storeId", "bookIds", "createdAt")
         SELECT $1, sid, array_agg(id), now() - interval '1 hour'
           FROM (
             SELECT b.id, op."storeId" AS sid,
                    (row_number() OVER (PARTITION BY op."storeId" ORDER BY b.id) - 1) / 100 AS chunk
               FROM books b JOIN ozon_products op ON op.book_id = b.id
              WHERE b."${column}" IS NOT NULL AND b.status = 'published'
           ) t
          GROUP BY sid, chunk`,
        [kind],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "ozon_content_errors"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "ozon_content_checks"`);
  }
}
