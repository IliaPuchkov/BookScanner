import api from './api';
import type { User, PaginatedResponse, StatsSummary, Book, DuplicatesResponse, DuplicateCriterion, CopyGroupsResponse } from '../types';

export interface SystemSetting {
  id: string;
  key: string;
  value: string;
  description?: string;
  valueType: string;
  updatedAt: string;
}

/** A copy set offered for adding a book by hand (GET /admin/books/copy-sets) */
export interface CopySetOption {
  copyGroupId: string;
  /** Shortest title among its books */
  title: string;
  author: string | null;
  count: number;
  /** Looks like the book: same valid ISBN or a similar title by the same author */
  suggested: boolean;
  /** Up to 3 books, main copy first, with photos */
  books: Book[];
}

/** A book in no copy set offered as the start of a new set (GET /admin/books/copy-sets) */
export interface LooseBookOption {
  book: Book;
  /** Looks like the book: same ISBN (even with a wrong checksum) or a similar title by the same author */
  suggested: boolean;
}

export interface OzonStore {
  id: string;
  name: string;
  clientId: string;
  apiKeyMasked: string;
  isActive: boolean;
  /** only in the answer to adding a store: books of a deleted store moved to it */
  relinkedBooks?: number;
}

export interface OzonStoreLimits {
  daily_create: { limit: number; reset_at: string; usage: number };
  daily_update: { limit: number; reset_at: string; usage: number };
  total: { limit: number; usage: number };
}

export type HashtagRuleType = 'forbid' | 'replace' | 'add';

/** Mirror of backend `ozon/video-cover/video-cover.service.ts` VideoCoverStatus */
export interface VideoCoverStatus {
  enabled: boolean;
  published: number;
  withCover: number;
  synced: number;
  waitingForOzon: number;
  queue: { waiting: number; active: number; failed: number };
}

/** Mirror of backend `ozon/content-scope.controller.ts` */
export interface ContentScope {
  /** [] = every store */
  storeIds: string[];
  stores: Array<{ id: string; name: string }>;
}

/** Mirror of backend `ozon/rich-content/rich-content.service.ts` RichContentStatus */
export interface RichContentStatus {
  enabled: boolean;
  published: number;
  synced: number;
}

/** Mirror of backend ExtraPhotosService ShopNameRow: the shop name drawn on a store's extra photos */
export interface ShopNameRow {
  storeId: string;
  storeName: string;
  shopName: string;
  standard: string;
  /** books of the store Ozon already has the extra photos of */
  synced: number;
}

/** Mirror of backend `ozon/extra-photos/extra-photos.service.ts` ExtraPhotosStatus (counts within the content scope) */
export interface ExtraPhotosStatus {
  enabled: boolean;
  published: number;
  rendered: number;
  synced: number;
}

/** Mirror of backend `ozon/content-check` */
export type ContentKind = 'extra_photos' | 'rich_content' | 'video_cover';

export interface ContentErrors {
  counts: Partial<Record<ContentKind, number>>;
  pendingChecks: number;
  items: Array<{
    bookId: string;
    sku: string;
    title: string;
    kind: ContentKind;
    storeName: string | null;
    reason: string;
    createdAt: string;
  }>;
}

/** Mirror of backend `settings/hashtag-rules.ts` */
export interface HashtagRule {
  id: string;
  type: HashtagRuleType;
  enabled: boolean;
  /** forbid: word fragment; replace: tag to find; add: tag to add */
  value: string;
  /** replace: the tag put instead */
  replacement?: string | null;
  /** add: only for books published in [yearFrom, yearTo] */
  yearFrom?: number | null;
  yearTo?: number | null;
}

interface UpsertSettingDto {
  key: string;
  value: string;
  description?: string;
  valueType?: string;
}

interface CreateUserDto {
  fullName: string;
  phone: string;
  email: string;
  password: string;
  role?: string;
}

interface UpdateUserDto {
  fullName?: string;
  phone?: string;
  email?: string;
  role?: string;
  isApproved?: boolean;
}

export const adminService = {
  async getUsers(page = 1, limit = 20): Promise<PaginatedResponse<User>> {
    const { data } = await api.get<PaginatedResponse<User>>('/admin/users', {
      params: { page, limit },
    });
    return data;
  },

  async createUser(dto: CreateUserDto): Promise<User> {
    const { data } = await api.post<User>('/admin/users', dto);
    return data;
  },

  async updateUser(id: string, dto: UpdateUserDto): Promise<User> {
    const { data } = await api.patch<User>(`/admin/users/${id}`, dto);
    return data;
  },

  /** Without `password` the server generates one and returns it once. */
  async setUserPassword(id: string, password?: string): Promise<{ generatedPassword?: string }> {
    const { data } = await api.post<{ generatedPassword?: string }>(
      `/admin/users/${id}/password`,
      password ? { password } : {},
    );
    return data;
  },

  async deleteUser(id: string): Promise<void> {
    await api.delete(`/admin/users/${id}`);
  },

  async getStatistics(dateFrom: string, dateTo: string, includeActiveSessions = false): Promise<StatsSummary> {
    const { data } = await api.get<StatsSummary>('/admin/statistics', {
      params: { dateFrom, dateTo, includeActiveSessions },
    });
    return data;
  },

  async getSettings(): Promise<SystemSetting[]> {
    const { data } = await api.get<SystemSetting[]>('/admin/settings');
    return data;
  },

  async upsertSetting(dto: UpsertSettingDto): Promise<SystemSetting> {
    const { data } = await api.post<SystemSetting>('/admin/settings', dto);
    return data;
  },

  async getHashtagRules(): Promise<{ rules: HashtagRule[]; defaults: HashtagRule[] }> {
    const { data } = await api.get<{ rules: HashtagRule[]; defaults: HashtagRule[] }>(
      '/admin/settings/hashtag-rules',
    );
    return data;
  },

  /** Replaces the whole list; the server validates each rule (400 with "Правило N: …") */
  async saveHashtagRules(rules: HashtagRule[]): Promise<HashtagRule[]> {
    const { data } = await api.put<{ rules: HashtagRule[] }>('/admin/settings/hashtag-rules', { rules });
    return data.rules;
  },

  /** What the given (unsaved) rules do to the tags */
  async previewHashtagRules(tags: string[], rules: HashtagRule[], yearPublished?: number): Promise<string[]> {
    const { data } = await api.post<{ result: string[] }>('/admin/settings/hashtag-rules/preview', {
      tags,
      rules,
      ...(yearPublished ? { yearPublished } : {}),
    });
    return data.result;
  },

  /** Ozon video covers: on/off and how many are ready / sent to Ozon */
  async getVideoCoverStatus(): Promise<VideoCoverStatus> {
    const { data } = await api.get<VideoCoverStatus>('/ozon/video-covers/status');
    return data;
  },

  async setVideoCoverEnabled(enabled: boolean): Promise<VideoCoverStatus> {
    const { data } = await api.put<VideoCoverStatus>('/ozon/video-covers/enabled', { enabled });
    return data;
  },

  /** Stores where video covers and rich content may be sent ([] = all) */
  async getContentScope(): Promise<ContentScope> {
    const { data } = await api.get<ContentScope>('/ozon/content-scope');
    return data;
  },

  async setContentScope(storeIds: string[]): Promise<ContentScope> {
    const { data } = await api.put<ContentScope>('/ozon/content-scope', { storeIds });
    return data;
  },

  /** Ozon rich content: on/off and how many published cards have it */
  async getRichContentStatus(): Promise<RichContentStatus> {
    const { data } = await api.get<RichContentStatus>('/ozon/rich-content/status');
    return data;
  },

  async setRichContentEnabled(enabled: boolean): Promise<RichContentStatus> {
    const { data } = await api.put<RichContentStatus>('/ozon/rich-content/enabled', { enabled });
    return data;
  },

  /** Ozon extra photos: on/off and progress */
  async getExtraPhotosStatus(): Promise<ExtraPhotosStatus> {
    const { data } = await api.get<ExtraPhotosStatus>('/ozon/extra-photos/status');
    return data;
  },

  async setExtraPhotosEnabled(enabled: boolean): Promise<ExtraPhotosStatus> {
    const { data } = await api.put<ExtraPhotosStatus>('/ozon/extra-photos/enabled', { enabled });
    return data;
  },

  async getShopNames(): Promise<ShopNameRow[]> {
    const { data } = await api.get<ShopNameRow[]>('/ozon/extra-photos/shop-names');
    return data;
  },

  /** names: { [storeId]: name }, '' = the standard one; redraw = draw and send again what was already sent */
  async setShopNames(
    names: Record<string, string>,
    redraw: boolean,
  ): Promise<{ stores: ShopNameRow[]; redrawn: number }> {
    const { data } = await api.put<{ stores: ShopNameRow[]; redrawn: number }>('/ozon/extra-photos/shop-names', {
      names,
      redraw,
    });
    return data;
  },

  /** Cards where Ozon dropped the extra photos / rich content / video cover, with the reason */
  async getContentErrors(kind?: ContentKind, limit = 30): Promise<ContentErrors> {
    const { data } = await api.get<ContentErrors>('/ozon/content-errors', { params: { kind, limit } });
    return data;
  },

  async getBookDatabase(
    page = 1,
    limit = 20,
    search?: string,
    filters?: {
      boxId?: string;
      createdById?: string;
      dateFrom?: string;
      dateTo?: string;
      status?: string;
      priceMin?: string;
      priceMax?: string;
      yearFrom?: string;
      yearTo?: string;
    },
  ): Promise<PaginatedResponse<Book>> {
    const { data } = await api.get<PaginatedResponse<Book>>('/admin/books/database', {
      params: { page, limit, search, ...filters },
    });
    return data;
  },

  async getPendingReviewBooks(
    page = 1,
    limit = 20,
    filters?: {
      boxId?: string;
      createdById?: string;
      dateFrom?: string;
      dateTo?: string;
      search?: string;
      priceMin?: string;
      priceMax?: string;
      yearFrom?: string;
      yearTo?: string;
    },
  ): Promise<PaginatedResponse<Book>> {
    const { data } = await api.get<PaginatedResponse<Book>>('/admin/books/pending-review', {
      params: { page, limit, ...filters },
    });
    return data;
  },

  async getPendingReviewCountsByBox(): Promise<Array<{ boxId: string; boxNumber: string; count: number }>> {
    const { data } = await api.get('/admin/books/pending-review/counts-by-box');
    return data;
  },

  async getFailedPublicationBooks(page = 1, limit = 20): Promise<PaginatedResponse<Book>> {
    const { data } = await api.get<PaginatedResponse<Book>>('/admin/books/failed-publication', {
      params: { page, limit },
    });
    return data;
  },

  async getPendingReviewIds(boxId: string, filters?: Record<string, string>): Promise<string[]> {
    const { data } = await api.get<string[]>('/admin/books/pending-review/ids', {
      params: { boxId, ...filters },
    });
    return data;
  },

  async getOzonStores(): Promise<{ stores: OzonStore[]; activeId: string }> {
    const { data } = await api.get<{ stores: OzonStore[]; activeId: string }>('/ozon/stores');
    return data;
  },

  async addOzonStore(dto: { name: string; clientId: string; apiKey: string }): Promise<OzonStore> {
    const { data } = await api.post<OzonStore>('/ozon/stores', dto);
    return data;
  },

  async updateOzonStore(
    id: string,
    dto: { name?: string; apiKey?: string },
  ): Promise<OzonStore> {
    const { data } = await api.patch<OzonStore>(`/ozon/stores/${id}`, dto);
    return data;
  },

  async importOzonStores(
    stores: { name: string; clientId: string; apiKey: string }[],
  ): Promise<{ added: number; updated: number; stores: OzonStore[]; relinkedBooks?: number }> {
    const { data } = await api.post('/ozon/stores/import', { stores });
    return data;
  },

  /** 409 `StoreHasBooks` when books are tied to the store, unless `force` */
  async removeOzonStore(id: string, force = false): Promise<void> {
    await api.delete(`/ozon/stores/${id}`, { params: force ? { force: true } : undefined });
  },

  async activateOzonStore(id: string): Promise<void> {
    await api.patch(`/ozon/stores/${id}/activate`);
  },

  async getOzonStoreLimits(id: string): Promise<OzonStoreLimits> {
    const { data } = await api.get<OzonStoreLimits>(`/ozon/stores/${id}/limits`);
    return data;
  },

  async getOzonStoreKeyExpiry(id: string): Promise<string | null> {
    const { data } = await api.get<{ expiresAt: string | null }>(`/ozon/stores/${id}/key-expiry`);
    return data.expiresAt;
  },

  async getAllNewOzonProductIds(storeId?: string, visibility?: string): Promise<{ productIds: number[]; total: number }> {
    const { data } = await api.get('/ozon/import/new-ids', { params: { storeId, visibility } });
    return data;
  },

  async getOzonProductsForImport(
    storeId?: string,
    page = 1,
    limit = 50,
    visibility?: string,
  ): Promise<{
    items: Array<{
      productId: number;
      offerId: string;
      name: string;
      alreadyImported: boolean;
      bookId?: string;
    }>;
    total: number;
    page: number;
  }> {
    const { data } = await api.get('/ozon/import/list', {
      params: { storeId, page, limit, visibility },
    });
    return data;
  },

  async importOzonProducts(dto: {
    productIds: number[];
    storeId?: string;
    isArchived?: boolean;
  }): Promise<{
    total: number;
    imported: number;
    skipped: number;
    failed: number;
    failedItems: Array<{ productId: number; error: string }>;
  }> {
    const { data } = await api.post('/ozon/import', dto);
    return data;
  },

  async backfillStoreIds(): Promise<{ updated: number; stores: number }> {
    const { data } = await api.post('/ozon/backfill-store-ids', {});
    return data;
  },

  async resetStuckPublications(): Promise<{ checked: number; published: number; failed: number }> {
    const { data } = await api.post('/ozon/reset-stuck-publications', {});
    return data;
  },

  async repairFailedPublications(): Promise<{ checked: number; published: number }> {
    const { data } = await api.post('/ozon/repair-failed-publications', {}, { timeout: 120_000 });
    return data;
  },

  async syncArchivedStatus(): Promise<{ message: string }> {
    const { data } = await api.post('/ozon/sync-archived-status', {});
    return data;
  },

  async syncOzonStatus(): Promise<{ message: string }> {
    const { data } = await api.post('/ozon/sync-status', {});
    return data;
  },

  async getSyncDiff(storeId?: string): Promise<{
    counts: { ozonActive: number; ozonArchived: number; systemPublished: number; systemArchived: number };
    onOzonNotInSystem: Array<{ productId: number; offerId: string; name: string; visibility: string; storeId: string | null }>;
    inSystemNotOnOzon: Array<{ bookId: string; sku: string; title: string; status: string }>;
    statusMismatch?: Array<{ bookId: string; sku: string; title: string; status: string; ozonVisibility: 'ACTIVE' | 'ARCHIVED' }>;
  }> {
    const { data } = await api.get('/ozon/sync-diff', { params: storeId ? { storeId } : {} });
    return data;
  },

  async getDuplicates(
    page = 1,
    limit = 20,
    filters?: {
      search?: string;
      status?: 'published' | 'not_published' | 'archived';
      count?: number;
      operatorId?: string;
      storeId?: string;
      boxId?: string;
      criterion?: DuplicateCriterion;
      /** Title criteria: don't group books with two different valid ISBNs (server default true) */
      respectIsbn?: boolean;
      /** Title criteria: group books without an author ("Не указан") with each other (server default false) */
      includeUnknownAuthor?: boolean;
      /** Also list groups whose every pair is decided */
      showResolved?: boolean;
    },
  ): Promise<DuplicatesResponse> {
    const { data } = await api.get<DuplicatesResponse>('/admin/books/duplicates', {
      params: { page, limit, ...filters },
    });
    return data;
  },

  async resolveDuplicate(book1Id: string, book2Id: string): Promise<void> {
    await api.post('/admin/books/duplicates/resolve', { book1Id, book2Id });
  },

  /** Marks pairs "not copies" in one request */
  async resolveDuplicates(pairs: Array<[string, string]>): Promise<void> {
    if (!pairs.length) return;
    await api.post('/admin/books/duplicates/resolve-many', {
      pairs: pairs.map(([book1Id, book2Id]) => ({ book1Id, book2Id })),
    });
  },

  /** Takes back "not copies" for these pairs */
  async unresolveDuplicates(pairs: Array<[string, string]>): Promise<void> {
    if (!pairs.length) return;
    await api.post('/admin/books/duplicates/unresolve', {
      pairs: pairs.map(([book1Id, book2Id]) => ({ book1Id, book2Id })),
    });
  },

  /**
   * Copy sets and books in no set to add a book to: look-alikes of `forBookId`, or any matching
   * `search`
   */
  async findCopySets(
    forBookId: string,
    search?: string,
  ): Promise<{ sets: CopySetOption[]; books: LooseBookOption[]; total: number }> {
    const { data } = await api.get<{ sets: CopySetOption[]; books?: LooseBookOption[]; total: number }>(
      '/admin/books/copy-sets',
      { params: { forBookId, search } },
    );
    return { ...data, books: data.books ?? [] };
  },

  /**
   * Starts a new copy set of the book and `withBookId` (a book in no set). `master` is the SKU of
   * the main copy picked (a published book first, else the older one).
   */
  async startCopySet(
    bookId: string,
    withBookId: string,
  ): Promise<{ book: Book; master: string | null; oldSetMaster: string | null }> {
    const { data } = await api.post(`/admin/books/${bookId}/copy-set/new`, { withBookId });
    return data;
  },

  /**
   * Puts the book into an existing copy set (moving it out of its own); the set's "not copies"
   * pass to the book. `oldSetMaster` is the SKU of the new main copy of the set it left, if any.
   */
  async moveToCopySet(
    bookId: string,
    copyGroupId: string,
  ): Promise<{ book: Book; removed: number; inherited: number; oldSetMaster: string | null }> {
    const { data } = await api.post(`/admin/books/${bookId}/copy-set`, { copyGroupId });
    return data;
  },

  /**
   * Takes back only the book's latest "not copies" with `otherIds` (one tap); older decisions
   * stay. Returns the pairs that became undecided.
   */
  async unresolveLast(bookId: string, otherIds: string[]): Promise<Array<[string, string]>> {
    if (!otherIds.length) return [];
    const { data } = await api.post<{ pairs: Array<[string, string]> }>(
      '/admin/books/duplicates/unresolve-last',
      { bookId, otherIds },
    );
    return data.pairs;
  },

  /**
   * `restBookIds`: the other books of the duplicate group when only a subset is marked.
   * `overrideResolutions`: drop earlier "not copies" between the marked books.
   * Returns the id of the copy set the books are now in.
   */
  async markCopies(
    bookIds: string[],
    masterBookId?: string,
    restBookIds?: string[],
    overrideResolutions?: boolean,
  ): Promise<{ copyGroupId: string }> {
    const { data } = await api.post<{ copyGroupId: string }>('/admin/books/mark-copies', {
      bookIds,
      masterBookId,
      restBookIds,
      overrideResolutions,
    });
    return data;
  },

  /** Returns every book that stopped being a copy — these plus sets left with one book */
  async unmarkCopies(bookIds: string[]): Promise<{ unmarkedIds: string[] }> {
    const { data } = await api.post<{ unmarkedIds: string[] }>('/admin/books/unmark-copies', { bookIds });
    return data;
  },

  async getCopyGroups(
    page = 1,
    limit = 20,
    filters?: {
      search?: string;
      status?: 'published' | 'not_published' | 'archived';
      /** 2 | 3 | 4 (= 4 and more) */
      count?: number;
      operatorId?: string;
      storeId?: string;
      boxId?: string;
    },
  ): Promise<CopyGroupsResponse> {
    const { data } = await api.get<CopyGroupsResponse>('/admin/books/copies/groups', {
      params: { page, limit, ...filters },
    });
    return data;
  },

  /** Ids of every not-recognized book (all pages) — «Выбрать все» */
  async getOcrFailedIds(): Promise<string[]> {
    const { data } = await api.get<{ ids: string[] }>('/admin/books/ocr-failed/ids');
    return data.ids;
  },

  /** Ids of every book that failed Ozon publication (all pages) — «Выбрать все» */
  async getFailedPublicationIds(): Promise<string[]> {
    const { data } = await api.get<{ ids: string[] }>('/admin/books/failed-publication/ids');
    return data.ids;
  },

  async getOcrFailedBooks(page = 1, limit = 20): Promise<PaginatedResponse<Book>> {
    const { data } = await api.get<PaginatedResponse<Book>>('/admin/books/ocr-failed', {
      params: { page, limit },
    });
    return data;
  },

  async getUnderpricedBooks(page = 1, limit = 20): Promise<PaginatedResponse<Book>> {
    const { data } = await api.get<PaginatedResponse<Book>>('/admin/books/underpriced', {
      params: { page, limit },
    });
    return data;
  },

  async getLibraryBooks(
    page = 1,
    limit = 20,
    filters: { ownerId?: string; search?: string } = {},
  ): Promise<PaginatedResponse<Book>> {
    const { data } = await api.get<PaginatedResponse<Book>>('/admin/books/library', {
      params: { page, limit, ...filters },
    });
    return data;
  },

  async addToLibrary(bookId: string): Promise<Book> {
    const { data } = await api.post<Book>(`/admin/books/${bookId}/library`);
    return data;
  },

  async removeFromLibrary(bookId: string): Promise<Book> {
    const { data } = await api.delete<Book>(`/admin/books/${bookId}/library`);
    return data;
  },
};
