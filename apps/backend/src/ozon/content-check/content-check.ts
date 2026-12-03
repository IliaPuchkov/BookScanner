/** What a content cron sent to Ozon; the column marks a book as sent. */
export type ContentKind = 'extra_photos' | 'rich_content' | 'video_cover';

export const CONTENT_KINDS: Record<ContentKind, { column: string; label: string }> = {
  extra_photos: { column: 'extraPhotosSyncedAt', label: 'Доп. фото' },
  rich_content: { column: 'richContentSyncedAt', label: 'Rich-контент' },
  video_cover: { column: 'videoCoverSyncedAt', label: 'Видеообложка' },
};

/**
 * SQL condition for the push queries (books as `b`): leaves out books whose last send of this
 * kind didn't show up on Ozon, until the card is edited after that (books."updatedAt").
 */
export function notRejectedSql(kind: ContentKind): string {
  return `AND NOT EXISTS (SELECT 1 FROM ozon_content_errors ce
                           WHERE ce."bookId" = b.id AND ce.kind = '${kind}' AND ce."createdAt" > b."updatedAt")`;
}

/** What Ozon shows for a product now. */
export interface OzonProductState {
  pictures: number;
  attributeIds: Set<number>;
}

/**
 * Did the change of `kind` show up on Ozon? For extra photos `own` = the book's own photos,
 * `expected` = own + extra: more pictures than own ones is enough (Ozon may drop a repeated photo).
 */
export function isApplied(
  kind: ContentKind,
  state: OzonProductState | undefined,
  pictures: { own: number; expected: number } = { own: 0, expected: 0 },
): boolean {
  if (!state) return false;
  if (kind === 'extra_photos') {
    return state.pictures >= Math.min(pictures.expected, 30) || state.pictures > pictures.own;
  }
  if (kind === 'rich_content') return state.attributeIds.has(11254);
  return state.attributeIds.has(21845);
}

export const NO_REASON = 'Ozon не применил изменение (без пояснения)';

/** Ozon's reason from /v1/product/import/info: error-level messages, else NO_REASON. */
export function rejectionReason(errors: Array<{ code?: string; message?: string; level?: string }> | undefined): string {
  const list = (errors ?? []).filter((e) => /error|critical/i.test(e.level ?? ''));
  if (!list.length) return NO_REASON;
  return [...new Set(list.map((e) => (e.message || e.code || '').trim()).filter(Boolean))].join('; ').slice(0, 1000);
}
