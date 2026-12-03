import {
  Controller,
  Post,
  Get,
  Delete,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  BadRequestException,
  ConflictException,
  Logger,
  ParseIntPipe,
  DefaultValuePipe,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  ApiTags,
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
} from "@nestjs/swagger";
import { randomUUID } from "crypto";
import { OzonService } from "./ozon.service";
import { OzonApiClient } from "./ozon-api.client";
import { PublishDto } from "./dto/publish.dto";
import { BulkPublishDto } from "./dto/bulk-publish.dto";
import { ImportOzonDto } from "./dto/import-ozon.dto";
import {
  CreateOzonStoreDto,
  ImportOzonStoresDto,
  ImportOzonStoresResponse,
  UpdateOzonStoreDto,
  OzonStoreRecord,
  OzonStoreResponse,
} from "./dto/ozon-store.dto";
import { SettingsService } from "../settings/settings.service";
import { EncryptionService } from "../common/encryption.service";
import { JwtAuthGuard } from "../auth/guards/jwt-auth.guard";
import { RolesGuard } from "../common/guards/roles.guard";
import { Roles } from "../common/decorators/roles.decorator";
import { CurrentUser } from "../common/decorators/current-user.decorator";
import {
  UserRole,
  OZON_ATTR_BRAND,
  OZON_ATTR_AUTHOR,
} from "@bookscanner/shared";

const OZON_STORES_KEY = "ozon_stores";
const ACTIVE_STORE_KEY = "active_ozon_store_id";

function maskApiKey(key: string): string {
  if (!key || key.length <= 4) return "****";
  return "****" + key.slice(-4);
}

@ApiTags("Ozon")
@Controller("ozon")
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth()
export class OzonController {
  private readonly logger = new Logger(OzonController.name);

  constructor(
    private readonly ozonService: OzonService,
    private readonly ozonApiClient: OzonApiClient,
    private readonly settingsService: SettingsService,
    private readonly encryptionService: EncryptionService,
    private readonly configService: ConfigService,
  ) {}

  @Post("publish")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Опубликовать карточку на Ozon" })
  publish(@Body() dto: PublishDto) {
    return this.ozonService.publish(dto.bookId, dto.storeId);
  }

  @Post("publish/bulk")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Опубликовать несколько карточек на Ozon (батчами по 100)",
  })
  publishBulk(@Body() dto: BulkPublishDto) {
    return this.ozonService.publishBulk(dto.bookIds, dto.storeId);
  }

  @Post("check-status")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Проверить статус публикации на Ozon" })
  checkStatus(@Body() dto: PublishDto) {
    return this.ozonService.checkStatus(dto.bookId);
  }

  // ─── Import from Ozon ─────────────────────────────────────────────────────

  @Get("import/new-ids")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Получить все незаимпортированные product_id одним запросом",
  })
  @ApiQuery({ name: "storeId", required: false })
  @ApiQuery({ name: "visibility", required: false })
  getAllNewProductIds(
    @Query("storeId") storeId?: string,
    @Query("visibility") visibility?: string,
  ) {
    return this.ozonService.getAllNewProductIds(storeId, visibility);
  }

  @Get("import/list")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Список товаров магазина на Ozon для импорта" })
  @ApiQuery({ name: "storeId", required: false })
  @ApiQuery({ name: "page", required: false, type: Number })
  @ApiQuery({ name: "limit", required: false, type: Number })
  @ApiQuery({ name: "visibility", required: false })
  listImportableProducts(
    @Query("storeId") storeId?: string,
    @Query("page", new DefaultValuePipe(1), ParseIntPipe) page = 1,
    @Query("limit", new DefaultValuePipe(50), ParseIntPipe) limit = 50,
    @Query("visibility") visibility?: string,
  ) {
    return this.ozonService.listImportableProducts(
      storeId,
      page,
      limit,
      visibility,
    );
  }

  @Post("import")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Импортировать выбранные товары с Ozon в систему" })
  importProducts(
    @Body() dto: ImportOzonDto,
    @CurrentUser() user: { id: string },
  ) {
    return this.ozonService.importProducts(
      dto.productIds,
      user.id,
      dto.storeId,
      dto.isArchived,
    );
  }

  @Post("backfill-store-ids")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Привязать магазины к ранее опубликованным карточкам",
  })
  backfillStoreIds() {
    return this.ozonService.backfillStoreIds();
  }

  @Post("reset-stuck-publications")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: 'Сбросить книги, зависшие в статусе "Публикуется в Ozon" > 24ч',
  })
  resetStuckPublications() {
    return this.ozonService.resetStuckPublications();
  }

  @Post("sync-archived-status")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Синхронизировать статус архивации товаров на Ozon",
  })
  syncArchivedStatus() {
    this.ozonService
      .syncArchivedStatus()
      .catch((e) =>
        this.ozonApiClient["logger"]?.error(
          "syncArchivedStatus background error",
          e,
        ),
      );
    return { message: "Запущено в фоне. Результат появится в логах сервера." };
  }

  @Post("sync-status")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Синхронизировать статусы товаров с Ozon (архив и публикация)",
  })
  syncOzonStatus() {
    this.ozonService
      .syncOzonStatus()
      .catch((e) =>
        this.ozonApiClient["logger"]?.error(
          "syncOzonStatus background error",
          e,
        ),
      );
    return { message: "Запущено в фоне. Результат появится в логах сервера." };
  }

  @Get("sync-diff")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Сравнить товары на Ozon с книгами в системе" })
  @ApiQuery({ name: "storeId", required: false })
  getSyncDiff(@Query("storeId") storeId?: string) {
    return this.ozonService.getSyncDiff(storeId);
  }

  @Post("repair-failed-publications")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Найти на Ozon карточки, помеченные как ошибка, но реально опубликованные",
  })
  repairFailedPublications() {
    // Batched lookup (1000 SKUs per Ozon call per store) — fast enough to await
    return this.ozonService.reconcileFailedPublications();
  }

  // ─── Ozon Store Management ───────────────────────────────────────────────

  @Get("stores")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Список подключённых магазинов Ozon" })
  async getStores(): Promise<{
    stores: OzonStoreResponse[];
    activeId: string;
  }> {
    const stores = await this.settingsService.getValue<OzonStoreRecord[]>(
      OZON_STORES_KEY,
      [],
    );
    const activeId = await this.settingsService.getValue<string>(
      ACTIVE_STORE_KEY,
      "",
    );
    return {
      stores: stores.map((s) => ({
        id: s.id,
        name: s.name,
        clientId: s.clientId,
        apiKeyMasked: maskApiKey(this.encryptionService.decrypt(s.apiKey)),
        isActive: s.id === activeId,
      })),
      activeId,
    };
  }

  /** Moves books of deleted stores that Ozon lists in this store to it; never fails the request. */
  private async relinkOrphans(storeId: string): Promise<number> {
    try {
      return await this.ozonService.relinkOrphanBooks(storeId);
    } catch (error) {
      this.logger.warn(`relinkOrphanBooks(${storeId}) failed: ${error}`);
      return 0;
    }
  }

  @Post("stores")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Добавить магазин Ozon" })
  async addStore(@Body() dto: CreateOzonStoreDto): Promise<OzonStoreResponse> {
    const stores = await this.settingsService.getValue<OzonStoreRecord[]>(
      OZON_STORES_KEY,
      [],
    );
    const activeId = await this.settingsService.getValue<string>(
      ACTIVE_STORE_KEY,
      "",
    );

    const newStore: OzonStoreRecord = {
      id: randomUUID(),
      name: dto.name,
      clientId: dto.clientId,
      apiKey: this.encryptionService.encrypt(dto.apiKey),
    };
    stores.push(newStore);

    await this.settingsService.upsert({
      key: OZON_STORES_KEY,
      value: JSON.stringify(stores),
      valueType: "json",
      description: "Список подключённых магазинов Ozon",
    });

    return {
      id: newStore.id,
      name: newStore.name,
      clientId: newStore.clientId,
      apiKeyMasked: maskApiKey(dto.apiKey),
      isActive: newStore.id === activeId,
      relinkedBooks: await this.relinkOrphans(newStore.id),
    };
  }

  @Post("stores/import")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Импорт магазинов Ozon (CSV)",
    description:
      "Добавляет магазины списком. Если Client-Id уже подключён — обновляет название и Api-Key.",
  })
  async importStores(
    @Body() dto: ImportOzonStoresDto,
  ): Promise<ImportOzonStoresResponse> {
    const stores = await this.settingsService.getValue<OzonStoreRecord[]>(
      OZON_STORES_KEY,
      [],
    );
    const activeId = await this.settingsService.getValue<string>(
      ACTIVE_STORE_KEY,
      "",
    );

    let added = 0;
    let updated = 0;
    const touchedIds = new Set<string>();

    for (const row of dto.stores) {
      const name = row.name.trim();
      const clientId = row.clientId.trim();
      const apiKey = row.apiKey.trim();
      if (!name || !clientId || !apiKey) {
        throw new BadRequestException(
          "У каждого магазина должны быть название, Client-Id и Api-Key",
        );
      }

      const existing = stores.find((s) => s.clientId === clientId);
      if (existing) {
        existing.name = name;
        existing.apiKey = this.encryptionService.encrypt(apiKey);
        // A clientId repeated within the file counts once
        if (!touchedIds.has(existing.id)) updated++;
        touchedIds.add(existing.id);
      } else {
        const newStore: OzonStoreRecord = {
          id: randomUUID(),
          name,
          clientId,
          apiKey: this.encryptionService.encrypt(apiKey),
        };
        stores.push(newStore);
        touchedIds.add(newStore.id);
        added++;
      }
    }

    await this.settingsService.upsert({
      key: OZON_STORES_KEY,
      value: JSON.stringify(stores),
      valueType: "json",
      description: "Список подключённых магазинов Ozon",
    });

    let relinkedBooks = 0;
    for (const id of touchedIds) relinkedBooks += await this.relinkOrphans(id);

    return {
      added,
      updated,
      relinkedBooks,
      stores: stores.map((s) => ({
        id: s.id,
        name: s.name,
        clientId: s.clientId,
        apiKeyMasked: maskApiKey(this.encryptionService.decrypt(s.apiKey)),
        isActive: s.id === activeId,
      })),
    };
  }

  @Patch("stores/:id")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Изменить название или Api-Key магазина Ozon" })
  async updateStore(
    @Param("id") id: string,
    @Body() dto: UpdateOzonStoreDto,
  ): Promise<OzonStoreResponse> {
    const name = dto.name?.trim();
    const apiKey = dto.apiKey?.trim();
    if (!name && !apiKey) {
      throw new BadRequestException("Укажите название или Api-Key");
    }

    const stores = await this.settingsService.getValue<OzonStoreRecord[]>(
      OZON_STORES_KEY,
      [],
    );
    const store = stores.find((s) => s.id === id);
    if (!store) {
      throw new BadRequestException("Магазин не найден");
    }
    if (name) store.name = name;
    if (apiKey) store.apiKey = this.encryptionService.encrypt(apiKey);

    await this.settingsService.upsert({
      key: OZON_STORES_KEY,
      value: JSON.stringify(stores),
      valueType: "json",
      description: "Список подключённых магазинов Ozon",
    });

    const activeId = await this.settingsService.getValue<string>(
      ACTIVE_STORE_KEY,
      "",
    );
    return {
      id: store.id,
      name: store.name,
      clientId: store.clientId,
      apiKeyMasked: maskApiKey(this.encryptionService.decrypt(store.apiKey)),
      isActive: store.id === activeId,
    };
  }

  @Get("stores/:id/limits")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Лимиты магазина Ozon" })
  async getStoreLimits(@Param("id") id: string) {
    const stores = await this.settingsService.getValue<OzonStoreRecord[]>(
      OZON_STORES_KEY,
      [],
    );
    if (!stores.find((s) => s.id === id)) {
      throw new BadRequestException("Магазин не найден");
    }
    return this.ozonApiClient.getProductLimits(id);
  }

  @Get("stores/:id/key-expiry")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Дата истечения ключа API магазина Ozon" })
  async getStoreKeyExpiry(@Param("id") id: string) {
    const stores = await this.settingsService.getValue<OzonStoreRecord[]>(
      OZON_STORES_KEY,
      [],
    );
    if (!stores.find((s) => s.id === id)) {
      throw new BadRequestException("Магазин не найден");
    }
    const expiresAt = await this.ozonApiClient.getApiKeyExpiry(id);
    return { expiresAt };
  }

  @Delete("stores/:id")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "Удалить магазин Ozon",
    description:
      "409 StoreHasBooks, если к магазину привязаны книги: удалённый и добавленный заново магазин получает новый id, " +
      "а книги остаются на старом. Чтобы сменить ключ, магазин нужно изменить (PATCH). force=true — удалить всё равно.",
  })
  @ApiQuery({ name: "force", required: false, type: Boolean })
  async removeStore(
    @Param("id") id: string,
    @Query("force") force?: string,
  ): Promise<{ success: boolean }> {
    if (force !== "true") {
      const books = await this.ozonService.countStoreBooks(id);
      if (books.total > 0) {
        throw new ConflictException({
          error: "StoreHasBooks",
          message:
            `К магазину привязано книг: ${books.total}, из них опубликовано: ${books.published}. ` +
            "Если нужно сменить Api-Key — измените магазин, а не удаляйте его: " +
            "после удаления книги потеряют связь с магазином.",
          books: books.total,
          published: books.published,
        });
      }
    }
    const stores = await this.settingsService.getValue<OzonStoreRecord[]>(
      OZON_STORES_KEY,
      [],
    );
    const updated = stores.filter((s) => s.id !== id);

    await this.settingsService.upsert({
      key: OZON_STORES_KEY,
      value: JSON.stringify(updated),
      valueType: "json",
      description: "Список подключённых магазинов Ozon",
    });

    const activeId = await this.settingsService.getValue<string>(
      ACTIVE_STORE_KEY,
      "",
    );
    if (activeId === id) {
      await this.settingsService.upsert({
        key: ACTIVE_STORE_KEY,
        value: "",
        valueType: "string",
        description: "ID активного магазина Ozon",
      });
    }

    return { success: true };
  }

  @Patch("stores/:id/activate")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "Выбрать активный магазин Ozon" })
  async activateStore(@Param("id") id: string): Promise<{ activeId: string }> {
    const stores = await this.settingsService.getValue<OzonStoreRecord[]>(
      OZON_STORES_KEY,
      [],
    );
    if (!stores.find((s) => s.id === id)) {
      throw new BadRequestException("Магазин не найден");
    }

    await this.settingsService.upsert({
      key: ACTIVE_STORE_KEY,
      value: id,
      valueType: "string",
      description: "ID активного магазина Ozon",
    });

    return { activeId: id };
  }

  // ─── Debug (development only) ──────────────────────────────────────────

  @Get("debug/dictionary")
  @Roles(UserRole.ADMIN)
  @ApiOperation({ summary: "DEBUG: поиск значения в словаре Ozon" })
  @ApiQuery({ name: "value", description: "Искомое значение" })
  @ApiQuery({ name: "attr", description: "brand | author", required: false })
  async debugDictionary(
    @Query("value") value: string,
    @Query("attr") attr: "brand" | "author" = "brand",
  ) {
    this.ensureNotProduction();
    const attributeId = attr === "author" ? OZON_ATTR_AUTHOR : OZON_ATTR_BRAND;
    const id = await this.ozonApiClient.findDictionaryValue(attributeId, value);
    return { attributeId, searchValue: value, foundId: id ?? null };
  }

  @Get("debug/dictionary-raw")
  @Roles(UserRole.ADMIN)
  @ApiOperation({
    summary: "DEBUG: сырой ответ словаря Ozon (первые 10 значений)",
  })
  @ApiQuery({ name: "attr", description: "brand | author", required: false })
  @ApiQuery({
    name: "value",
    description: "Фильтр value (опционально)",
    required: false,
  })
  async debugDictionaryRaw(
    @Query("attr") attr: "brand" | "author" = "brand",
    @Query("value") value?: string,
  ) {
    this.ensureNotProduction();
    const attributeId = attr === "author" ? OZON_ATTR_AUTHOR : OZON_ATTR_BRAND;
    return this.ozonApiClient.fetchDictionaryRaw(attributeId, value);
  }

  private ensureNotProduction() {
    if (this.configService.get<string>("NODE_ENV") === "production") {
      throw new BadRequestException(
        "Debug endpoints are disabled in production",
      );
    }
  }
}
