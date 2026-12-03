import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SettingsService } from '../settings/settings.service';
import { EncryptionService } from '../common/encryption.service';
import { OZON_DESCRIPTION_CATEGORY_ID, OZON_TYPE_ID } from '@bookscanner/shared';
import type { OzonStoreRecord } from './dto/ozon-store.dto';

const OZON_STORES_KEY = 'ozon_stores';
const ACTIVE_STORE_KEY = 'active_ozon_store_id';

/** One attribute of a category in Ozon's catalogue (/v1/description-category/attribute) */
export interface OzonCategoryAttribute {
  id: number;
  name: string;
  description?: string;
  type?: string;
  is_required?: boolean;
  is_collection?: boolean;
  /** 0 — free text, otherwise the value must come from the dictionary */
  dictionary_id?: number;
  group_name?: string;
  /** ≠ 0 — part of a complex attribute (sent with that complex_id; the payload config sends complex 0 only) */
  attribute_complex_id?: number;
  max_value_count?: number;
}

export interface OzonProductLimits {
  daily_create: { limit: number; reset_at: string; usage: number };
  daily_update: { limit: number; reset_at: string; usage: number };
  total: { limit: number; usage: number };
}

export interface OzonImportResult {
  task_id: number;
}

export interface OzonImportInfoItem {
  offer_id: string;
  product_id: number;
  status: string; // 'pending' | 'imported' | 'skipped' (already existed, no changes) | 'failed'
  errors: Array<{ code: string; message: string }>;
}

export interface OzonProductInfoStatus {
  state: string;
  state_failed: string;
  moderate_status: string;
  state_name: string;
  state_description: string;
  is_failed: boolean;
  state_tooltip: string;
}

export interface OzonProductInfo {
  id: number;
  offer_id: string;
  name: string;
  status: OzonProductInfoStatus;
}

export interface OzonProductListItem {
  product_id: number;
  offer_id: string;
  name: string;
}

export interface OzonProductArchiveInfo {
  id: number;
  offer_id: string;
  is_archived: boolean;
  is_autoarchived: boolean;
}

export interface OzonProductAttribute {
  id: number;
  complex_id: number;
  values: Array<{ dictionary_value_id: number; value: string }>;
}

export interface OzonProductPriceItem {
  offer_id: string;
  product_id: number;
  price: {
    price: number;
    old_price: number;
    marketing_seller_price: number;
    min_price: number;
    currency_code: string;
  };
}

export interface OzonProductAttributes {
  id: number;
  offer_id: string;
  name: string;
  height: number;
  depth: number;
  width: number;
  dimension_unit: string;
  weight: number;
  weight_unit: string;
  primary_image: string;
  images: string[];
  attributes: OzonProductAttribute[];
}

@Injectable()
export class OzonApiClient {
  private readonly logger = new Logger(OzonApiClient.name);
  private readonly baseUrl = 'https://api-seller.ozon.ru';
  private readonly envApiKey: string;
  private readonly envClientId: string;

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly settingsService?: SettingsService,
    @Optional() private readonly encryptionService?: EncryptionService,
  ) {
    this.envApiKey = this.configService.get<string>('OZON_API_KEY', '');
    this.envClientId = this.configService.get<string>('OZON_CLIENT_ID', '');
  }

  async getCredentials(): Promise<{ apiKey: string; clientId: string } | null> {
    if (this.settingsService) {
      try {
        const activeId = await this.settingsService.getValue<string>(ACTIVE_STORE_KEY, '');
        if (activeId) {
          const stores = await this.settingsService.getValue<OzonStoreRecord[]>(OZON_STORES_KEY, []);
          const store = stores.find((s) => s.id === activeId);
          if (store?.apiKey && store?.clientId) {
            const apiKey = this.encryptionService
              ? this.encryptionService.decrypt(store.apiKey)
              : store.apiKey;
            return { apiKey, clientId: store.clientId };
          }
        }
      } catch {
        // fall through to env vars
      }
    }

    if (this.envApiKey && this.envClientId) {
      return { apiKey: this.envApiKey, clientId: this.envClientId };
    }

    return null;
  }

  async getCredentialsForStore(storeId: string): Promise<{ apiKey: string; clientId: string } | null> {
    if (this.settingsService && this.encryptionService) {
      try {
        const stores = await this.settingsService.getValue<OzonStoreRecord[]>(OZON_STORES_KEY, []);
        const store = stores.find((s) => s.id === storeId);
        if (store?.apiKey && store?.clientId) {
          return { apiKey: this.encryptionService.decrypt(store.apiKey), clientId: store.clientId };
        }
      } catch {
        // fall through
      }
    }
    return null;
  }

  private async post<T>(
    endpoint: string,
    body: Record<string, unknown>,
    overrideCredentials?: { apiKey: string; clientId: string } | null,
  ): Promise<T> {
    const credentials = overrideCredentials !== undefined
      ? overrideCredentials
      : await this.getCredentials();
    if (!credentials) {
      throw new OzonApiError('Ozon API не настроен', 0, '');
    }

    const url = `${this.baseUrl}${endpoint}`;
    this.logger.debug(`POST ${endpoint}`);

    await this.throttle();

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Client-Id': credentials.clientId,
        'Api-Key': credentials.apiKey,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text();
      this.logger.error(`Ozon API ${endpoint} returned ${res.status}: ${text}`);
      throw new OzonApiError(
        `Ozon API error (${res.status}): ${text}`,
        res.status,
        text,
      );
    }

    return res.json() as Promise<T>;
  }

  async importProduct(payload: Record<string, unknown>, storeId?: string): Promise<OzonImportResult> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    const response = await this.post<{ result: OzonImportResult }>(
      '/v3/product/import',
      payload,
      credentials,
    );
    return response.result;
  }

  /**
   * What Ozon shows now for up to 1000 offer_ids of one store: number of pictures and the ids of
   * the filled attributes (complex ones included). Products Ozon doesn't know are missing.
   */
  async getProductStates(
    offerIds: string[],
    storeId?: string,
  ): Promise<Map<string, { pictures: number; attributeIds: Set<number> }>> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    const states = new Map<string, { pictures: number; attributeIds: Set<number> }>();
    if (!offerIds.length) return states;
    type Attr = { id: number; values?: Array<{ value?: string }> };
    const attrs = await this.post<{
      result: Array<{ offer_id: string; primary_image?: string; images?: string[]; attributes?: Attr[]; complex_attributes?: Attr[] }>;
    }>(
      '/v4/product/info/attributes',
      { filter: { offer_id: offerIds, visibility: 'ALL' }, limit: offerIds.length },
      credentials,
    );
    const filled = (a: Attr) => a?.values?.some((v) => `${v.value ?? ''}`.trim());
    for (const p of attrs.result ?? []) {
      const pictures = new Set([p.primary_image, ...(p.images ?? [])].filter(Boolean)).size;
      const ids = [...(p.attributes ?? []), ...(p.complex_attributes ?? [])].filter((a) => a && filled(a)).map((a) => a.id);
      states.set(p.offer_id, { pictures, attributeIds: new Set(ids) });
    }
    return states;
  }

  /**
   * Ozon's own complaints about up to 1000 products (offer_id → error-level texts) from
   * /v3/product/info/list: why it refuses changes (year vs category, banned hashtag, …).
   */
  async getProductErrors(offerIds: string[], storeId?: string): Promise<Map<string, string[]>> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    const out = new Map<string, string[]>();
    if (!offerIds.length) return out;
    type OzonError = { code?: string; level?: string; texts?: { message?: string; description?: string } };
    const res = await this.post<{ items?: Array<{ offer_id: string; errors?: OzonError[] }> }>(
      '/v3/product/info/list',
      { offer_id: offerIds },
      credentials,
    );
    for (const item of res.items ?? []) {
      const texts = (item.errors ?? [])
        .filter((e) => /error|critical/i.test(e.level ?? ''))
        .map((e) => (e.texts?.message || e.texts?.description || e.code || '').trim())
        .filter(Boolean);
      if (texts.length) out.set(item.offer_id, [...new Set(texts)]);
    }
    return out;
  }

  /**
   * Replaces the photo lists of existing products (nothing else changes); `images` = the full list
   * in gallery order, the first one is the main photo. Up to 100 products per call. v1 of this
   * method was switched off on 2026-10-01. Returns the task id for /v1/product/import/info.
   */
  async importPictures(items: Array<{ offer_id: string; images: string[] }>, storeId?: string): Promise<number> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    const response = await this.post<{ task_id: number }>('/v2/product/pictures/import', { items }, credentials);
    return response.task_id;
  }

  /**
   * Changes only the given attributes of existing products (other attributes stay as they are).
   * Counts against the store's daily_update limit. Returns the task id for /v1/product/import/info.
   */
  async updateAttributes(
    items: Array<{
      offer_id: string;
      attributes: Array<{ id: number; complex_id: number; values: Array<{ value: string }> }>;
    }>,
    storeId?: string,
  ): Promise<number> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    const response = await this.post<{ task_id: number }>(
      '/v1/product/attributes/update',
      { items },
      credentials,
    );
    return response.task_id;
  }

  /** offer_ids (of the given, up to 1000) whose product already has a non-empty value of `attributeId`. */
  async offerIdsWithAttribute(offerIds: string[], attributeId: number, storeId?: string): Promise<Set<string>> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    const response = await this.post<{ result: OzonProductAttributes[] }>(
      '/v4/product/info/attributes',
      { filter: { offer_id: offerIds, visibility: 'ALL' }, limit: offerIds.length },
      credentials,
    );
    return new Set(
      (response.result ?? [])
        .filter((p) => p.attributes?.some((a) => a.id === attributeId && a.values?.some((v) => v.value?.trim())))
        .map((p) => p.offer_id),
    );
  }

  async getApiKeyExpiry(storeId?: string): Promise<string | null> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    const response = await this.post<{ expires_at: string }>('/v1/roles', {}, credentials);
    return response.expires_at ?? null;
  }

  async getProductLimits(storeId?: string): Promise<OzonProductLimits> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    return this.post<OzonProductLimits>('/v4/product/info/limit', {}, credentials);
  }

  // task_id is scoped to the seller account — query with the same store's credentials
  // that created the task, otherwise Ozon answers 404 as if the task had expired.
  async getImportInfo(taskId: number, storeId?: string): Promise<OzonImportInfoItem[]> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    const response = await this.post<{ result: { items: OzonImportInfoItem[] } }>(
      '/v1/product/import/info',
      { task_id: taskId },
      credentials,
    );
    return response.result.items;
  }

  async getAllStores(): Promise<Array<{ id: string; name: string }>> {
    if (!this.settingsService) return [];
    try {
      const stores = await this.settingsService.getValue<OzonStoreRecord[]>(OZON_STORES_KEY, []);
      return (stores ?? []).map((s) => ({ id: s.id, name: s.name }));
    } catch {
      return [];
    }
  }

  async getProductList(
    storeId?: string,
    lastId = '',
    limit = 100,
    visibility?: string,
  ): Promise<{ items: OzonProductListItem[]; last_id: string; total: number }> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    const response = await this.post<{
      result: { items: OzonProductListItem[]; last_id: string; total: number };
    }>(
      '/v3/product/list',
      { filter: visibility ? { visibility } : {}, last_id: lastId, limit },
      credentials,
    );
    return response.result;
  }

  async getProductInfoList(
    productIds: number[],
    storeId?: string,
  ): Promise<OzonProductArchiveInfo[]> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    const response = await this.post<{
      result: { items: OzonProductArchiveInfo[] };
    }>(
      '/v3/product/info/list',
      { product_id: productIds },
      credentials,
    );
    return response.result?.items ?? [];
  }

  async findProductByOfferId(
    offerId: string,
    storeId?: string,
  ): Promise<OzonProductListItem | null> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    const response = await this.post<{
      result: { items: OzonProductListItem[]; total: number };
    }>(
      '/v3/product/list',
      { filter: { offer_id: [offerId], visibility: 'ALL' }, last_id: '', limit: 1 },
      credentials,
    );
    return response.result.items?.[0] ?? null;
  }

  /** Batch lookup: Ozon accepts up to 1000 offer_ids per /v3/product/list call. */
  async findProductsByOfferIds(
    offerIds: string[],
    storeId?: string,
  ): Promise<OzonProductListItem[]> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    const found: OzonProductListItem[] = [];
    for (let i = 0; i < offerIds.length; i += 1000) {
      const chunk = offerIds.slice(i, i + 1000);
      const response = await this.post<{
        result: { items: OzonProductListItem[]; total: number };
      }>(
        '/v3/product/list',
        { filter: { offer_id: chunk, visibility: 'ALL' }, last_id: '', limit: 1000 },
        credentials,
      );
      found.push(...(response.result.items ?? []));
    }
    return found;
  }

  async getProductAttributesList(
    productIds: number[],
    storeId?: string,
  ): Promise<OzonProductAttributes[]> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();
    const response = await this.post<{ result: OzonProductAttributes[] }>(
      '/v4/product/info/attributes',
      {
        filter: { product_id: productIds.map(String), visibility: 'ALL' },
        limit: productIds.length,
        sort_by: 'id',
        sort_dir: 'ASC',
      },
      credentials,
    );
    return response.result ?? [];
  }

  async getProductPrices(
    offerIds: string[],
    storeId?: string,
  ): Promise<Map<string, number>> {
    const credentials = storeId
      ? await this.getCredentialsForStore(storeId)
      : await this.getCredentials();

    const priceMap = new Map<string, number>();
    let cursor = '';

    do {
      const response = await this.post<{
        cursor: string;
        items: OzonProductPriceItem[];
        total: number;
      }>(
        '/v5/product/info/prices',
        {
          cursor,
          filter: { offer_id: offerIds, visibility: 'ALL' },
          limit: 1000,
        },
        credentials,
      );

      for (const item of response.items ?? []) {
        const price = item.price?.price ?? item.price?.marketing_seller_price ?? 0;
        if (price > 0) {
          priceMap.set(item.offer_id, price);
        }
      }

      cursor = response.cursor ?? '';
      // Stop if we got all items or no cursor to continue
      if (!cursor || (response.items ?? []).length < 1000) break;
    } while (true);

    return priceMap;
  }

  async getProductInfo(productId: number, offerId?: string): Promise<OzonProductInfo> {
    const body: Record<string, unknown> = offerId
      ? { offer_id: offerId }
      : { product_id: productId };
    const response = await this.post<{ result: OzonProductInfo }>(
      '/v2/product/info',
      body,
    );
    return response.result;
  }

  async fetchDictionaryRaw(
    attributeId: number,
    filterValue?: string,
  ): Promise<unknown> {
    const body: Record<string, unknown> = {
      attribute_id: attributeId,
      description_category_id: OZON_DESCRIPTION_CATEGORY_ID,
      type_id: OZON_TYPE_ID,
      language: 'DEFAULT',
      last_value_id: 0,
      limit: 10,
    };
    if (filterValue) body['value'] = filterValue;

    try {
      return await this.post('/v1/description-category/attribute/values', body);
    } catch (error) {
      return {
        error: true,
        message: error instanceof Error ? error.message : String(error),
        responseBody: error instanceof OzonApiError ? error.responseBody : undefined,
        requestBody: body,
      };
    }
  }

  /** Attributes of a category/type from Ozon's catalogue (cached for an hour — they change rarely). */
  async getCategoryAttributes(descriptionCategoryId: number, typeId: number): Promise<OzonCategoryAttribute[]> {
    const key = `${descriptionCategoryId}:${typeId}`;
    const hit = this.attrCache.get(key);
    if (hit && Date.now() - hit.at < 60 * 60 * 1000) return hit.list;
    const res = await this.post<{ result: OzonCategoryAttribute[] }>('/v1/description-category/attribute', {
      description_category_id: descriptionCategoryId,
      type_id: typeId,
      language: 'DEFAULT',
    });
    const list = res.result ?? [];
    this.attrCache.set(key, { at: Date.now(), list });
    return list;
  }

  private readonly attrCache = new Map<string, { at: number; list: OzonCategoryAttribute[] }>();

  /**
   * Every leaf of Ozon's category tree as «Категория › … › Тип» with its ids (the tree is ~0.85 MB,
   * ~9 000 types — kept for a day). Disabled nodes are left out.
   */
  async getCategoryLeaves(): Promise<Array<{ label: string; descriptionCategoryId: number; typeId: number }>> {
    if (this.treeCache && Date.now() - this.treeCache.at < 24 * 60 * 60 * 1000) return this.treeCache.list;
    type Node = {
      description_category_id?: number;
      category_name?: string;
      type_id?: number;
      type_name?: string;
      disabled?: boolean;
      children?: Node[];
    };
    const res = await this.post<{ result: Node[] }>('/v1/description-category/tree', { language: 'DEFAULT' });
    const list: Array<{ label: string; descriptionCategoryId: number; typeId: number }> = [];
    const walk = (node: Node, path: string[], categoryId: number | null) => {
      if (node.disabled) return;
      if (node.type_id) {
        if (categoryId) list.push({ label: [...path, node.type_name ?? ''].join(' › '), descriptionCategoryId: categoryId, typeId: node.type_id });
        return;
      }
      for (const child of node.children ?? []) {
        walk(child, [...path, node.category_name ?? ''], node.description_category_id ?? categoryId);
      }
    };
    for (const n of res.result ?? []) walk(n, [], null);
    this.treeCache = { at: Date.now(), list };
    return list;
  }

  private treeCache: { at: number; list: Array<{ label: string; descriptionCategoryId: number; typeId: number }> } | null = null;

  /**
   * Values of a dictionary attribute: a search by text (Ozon needs ≥ 2 characters) or,
   * without a query, the first page of the dictionary.
   */
  async searchAttributeValues(
    attributeId: number,
    descriptionCategoryId: number,
    typeId: number,
    query: string,
    limit = 50,
  ): Promise<{ values: Array<{ id: number; value: string; info?: string }>; hasNext: boolean }> {
    const base = { attribute_id: attributeId, description_category_id: descriptionCategoryId, type_id: typeId };
    if (query.trim().length >= 2) {
      const res = await this.post<{ result: Array<{ id: number; value: string; info?: string }> }>(
        '/v1/description-category/attribute/values/search',
        { ...base, value: query.trim(), limit },
      );
      return { values: res.result ?? [], hasNext: false };
    }
    const res = await this.post<{ result: Array<{ id: number; value: string; info?: string }>; has_next?: boolean }>(
      '/v1/description-category/attribute/values',
      { ...base, language: 'DEFAULT', last_value_id: 0, limit },
    );
    return { values: res.result ?? [], hasNext: !!res.has_next };
  }

  // Rate limiter: не более 1 запроса каждые 300ms (Ozon limit ~3 req/sec)
  private lastRequestTime = 0;
  private readonly minRequestInterval = 300;

  private async throttle(): Promise<void> {
    const now = Date.now();
    const wait = this.minRequestInterval - (now - this.lastRequestTime);
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
    this.lastRequestTime = Date.now();
  }

  // Кэш: `${attributeId}:${normalizedValue}` → { id, value } (или null если не найдено)
  private readonly dictCache = new Map<string, { id: number; value: string } | null>();

  private normalize(s: string): string {
    return s.toLowerCase().replace(/\s+/g, ' ').trim();
  }

  // Regex for "initials-first" format: "А.Ф." or "А."
  private readonly INITIALS_RE = /^([А-ЯA-Zа-яa-z]\.)+$/;

  async findDictionaryValue(
    attributeId: number,
    searchValue: string,
  ): Promise<{ id: number; value: string } | undefined> {
    const needle = this.normalize(searchValue);
    const cacheKey = `${attributeId}:${needle}`;

    if (this.dictCache.has(cacheKey)) {
      return this.dictCache.get(cacheKey) ?? undefined;
    }

    // Для авторов Ozon хранит "Фамилия Имя" или "Фамилия И.", пробуем несколько вариантов
    const variants = [searchValue];
    const words = searchValue.trim().split(/\s+/);
    if (words.length === 2) {
      if (this.INITIALS_RE.test(words[0])) {
        // "А.Ф. Галкин" → "Галкин А. Ф." and "Галкин А."
        const initials = words[0].replace(/\.$/, '').split('.').join('. ') + '.';
        variants.push(`${words[1]} ${initials}`);           // "Галкин А. Ф."
        variants.push(`${words[1]} ${words[0][0]}.`);       // "Галкин А."
      } else {
        variants.push(`${words[1]} ${words[0]}`);              // "Воронин Андрей"
        variants.push(`${words[1]} ${words[0][0]}.`);          // "Воронин А."
        variants.push(`${words[0]} ${words[1][0]}.`);          // "Андрей В." (на случай другого порядка)
      }
    } else if (words.length === 3) {
      // "Имя Отчество Фамилия" → "Фамилия Имя Отчество"
      variants.push(`${words[2]} ${words[0]} ${words[1]}`);
      variants.push(`${words[2]} ${words[0][0]}.`);          // "Фамилия И."
    }

    for (const variant of variants) {
      try {
        const response = await this.post<{
          result: Array<{ id: number; value: string }>;
        }>('/v1/description-category/attribute/values/search', {
          attribute_id: attributeId,
          description_category_id: OZON_DESCRIPTION_CATEGORY_ID,
          type_id: OZON_TYPE_ID,
          limit: 100,
          value: variant,
        });

        const items = response.result ?? [];
        const variantNeedle = this.normalize(variant);

        let partialMatch: { id: number; value: string } | undefined;
        for (const item of items) {
          const norm = this.normalize(item.value);
          if (norm === needle || norm === variantNeedle) {
            const entry = { id: item.id, value: item.value };
            this.dictCache.set(cacheKey, entry);
            return entry;
          }
          if (!partialMatch && (norm.includes(needle) || norm.includes(variantNeedle))) {
            partialMatch = { id: item.id, value: item.value };
          }
        }

        if (partialMatch) {
          this.dictCache.set(cacheKey, partialMatch);
          return partialMatch;
        }
      } catch (error) {
        this.logger.warn(
          `Dictionary lookup failed for attribute ${attributeId} / "${variant}": ${error}`,
        );
      }
    }

    this.dictCache.set(cacheKey, null);
    return undefined;
  }
}

export class OzonApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly responseBody: string,
  ) {
    super(message);
    this.name = 'OzonApiError';
  }
}
