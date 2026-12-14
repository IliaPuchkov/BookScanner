import React, { useCallback, useEffect, useState } from "react";
import {
  View,
  StyleSheet,
  Alert,
  TextInput,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { AppText } from "../../components/AppText";
import { UnsavedBar } from "../../components/UnsavedBar";
import { useUnsavedChangesGuard } from "../../hooks/useUnsavedChanges";
import {
  visionModelsService,
  type VisionModelInfo,
  type VisionModelsOverview,
  type VisionModelSettings,
  type VisionModelTestResult,
} from "../../services/cardPipeline.service";
import { settingsStyles as s } from "./settingsStyles";

function rub(value: number): string {
  const digits = value < 1 ? 2 : value < 100 ? 1 : 0;
  return `${value.toLocaleString("ru-RU", { minimumFractionDigits: digits, maximumFractionDigits: digits })} ₽`;
}

function serverMessage(e: any, fallback: string): string {
  const msg = e?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join("\n");
  return typeof msg === "string" ? msg : fallback;
}

const NO_MODEL = "";

function ModelInfo({ model }: { model: VisionModelInfo }) {
  return (
    <View style={styles.info}>
      <AppText style={styles.infoId}>
        {model.provider} · {model.id}
      </AppText>
      <View style={styles.facts}>
        <AppText style={styles.fact}>
          ≈ {rub(model.costPerBookRub)} за книгу{model.tested === false ? " (оценка)" : ""}
        </AppText>
        <AppText style={styles.fact}>1000 книг ≈ {rub(model.costPerBookRub * 1000)}</AppText>
        <AppText style={styles.fact}>Ответ: {model.speed}</AppText>
        <AppText style={styles.fact}>Качество: {model.quality}</AppText>
      </View>
      <AppText style={styles.infoDesc}>{model.description}</AppText>
    </View>
  );
}

function InfoButton({ active, onPress }: { active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} hitSlop={10} style={styles.infoBtn} activeOpacity={0.7}>
      <Ionicons
        name={active ? "information-circle" : "information-circle-outline"}
        size={24}
        color="#1976D2"
      />
    </TouchableOpacity>
  );
}

/** Drop-down of the models; ⓘ shows the details of the chosen one (and of each option in the list). */
function ModelSelect({
  models,
  value,
  onChange,
  disabledId,
  noneLabel,
  disabled,
}: {
  models: VisionModelInfo[];
  value: string;
  onChange: (id: string) => void;
  /** shown but not selectable (the primary model in the fallback list) */
  disabledId?: string;
  /** adds an option "no model" (value "") */
  noneLabel?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [infoFor, setInfoFor] = useState<string | null>(null);
  const selected = models.find((m) => m.id === value);
  const label =
    value === NO_MODEL ? noneLabel ?? "—" : selected ? selected.name : `Не из списка: ${value}`;

  return (
    <View>
      <View style={styles.selectRow}>
        <TouchableOpacity
          style={[styles.select, open && styles.selectOpen]}
          onPress={() => setOpen((o) => !o)}
          disabled={disabled}
          activeOpacity={0.8}
        >
          <AppText style={styles.selectText} numberOfLines={1}>
            {label}
          </AppText>
          {selected && <AppText style={styles.selectPrice}>≈ {rub(selected.costPerBookRub)}/книга</AppText>}
          <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color="#666" />
        </TouchableOpacity>
        {selected && !open && (
          <InfoButton
            active={infoFor === selected.id}
            onPress={() => setInfoFor((id) => (id === selected.id ? null : selected.id))}
          />
        )}
      </View>

      {open && (
        <View style={styles.list}>
          {noneLabel !== undefined && (
            <TouchableOpacity
              style={[styles.item, value === NO_MODEL && styles.itemSelected]}
              onPress={() => {
                onChange(NO_MODEL);
                setOpen(false);
              }}
              activeOpacity={0.7}
            >
              <AppText style={styles.itemName}>{noneLabel}</AppText>
            </TouchableOpacity>
          )}
          {models.map((m) => {
            const off = m.id === disabledId;
            return (
              <View key={m.id} style={[styles.itemWrap, m.id === value && styles.itemSelected]}>
                <View style={styles.itemRow}>
                  <TouchableOpacity
                    style={[styles.item, styles.itemMain, off && styles.itemDisabled]}
                    disabled={off}
                    onPress={() => {
                      onChange(m.id);
                      setOpen(false);
                    }}
                    activeOpacity={0.7}
                  >
                    <AppText style={styles.itemName}>{m.name}</AppText>
                    <AppText style={styles.itemSub}>
                      {off
                        ? "Выбрана основной"
                        : `≈ ${rub(m.costPerBookRub)} за книгу · ${m.tested === false ? "не проверена" : m.speed}`}
                    </AppText>
                  </TouchableOpacity>
                  <InfoButton
                    active={infoFor === m.id}
                    onPress={() => setInfoFor((id) => (id === m.id ? null : m.id))}
                  />
                </View>
                {infoFor === m.id && (
                  <View style={styles.infoInList}>
                    <ModelInfo model={m} />
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}

      {!open && selected && infoFor === selected.id && <ModelInfo model={selected} />}
    </View>
  );
}

/** Fields of the AI answer shown side by side: this model vs the card's last recognition */
const TEST_FIELDS: Array<{ key: string; label: string }> = [
  { key: "title", label: "Название" },
  { key: "author", label: "Автор" },
  { key: "isbn", label: "ISBN" },
  { key: "publisher", label: "Издательство" },
  { key: "yearPublished", label: "Год" },
  { key: "pageCount", label: "Страниц" },
  { key: "printRun", label: "Тираж" },
  { key: "coverType", label: "Обложка" },
  { key: "paperType", label: "Бумага" },
  { key: "width", label: "Ширина, мм" },
  { key: "height", label: "Высота, мм" },
  { key: "depth", label: "Толщина, мм" },
  { key: "weightGross", label: "Вес, г" },
  { key: "price", label: "Цена от ИИ" },
];

function show(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.join(" ");
  return String(value);
}

function same(a: unknown, b: unknown): boolean {
  return show(a).trim().toLowerCase() === show(b).trim().toLowerCase();
}

/** «Проверить на книге»: one request of a book's photos to any model; nothing is saved. */
function ModelTestCard({ models, initialModel }: { models: VisionModelInfo[]; initialModel: string }) {
  const [sku, setSku] = useState("");
  const [model, setModel] = useState(initialModel);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<VisionModelTestResult | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [picking, setPicking] = useState(false);
  const navigation = useNavigation<any>();
  const [pickedTitle, setPickedTitle] = useState<string | null>(null);

  const pickRandom = async () => {
    setPicking(true);
    try {
      const book = await visionModelsService.randomBook();
      setSku(book.sku);
      setPickedTitle(book.title || "без названия");
      setResult(null);
    } catch (e) {
      Alert.alert("Ошибка", serverMessage(e, "Не удалось выбрать книгу"));
    } finally {
      setPicking(false);
    }
  };

  const run = async () => {
    const value = sku.trim();
    if (!value) {
      Alert.alert("Артикул", "Введите артикул книги, например 619_KNLU0W");
      return;
    }
    setRunning(true);
    setResult(null);
    setShowRaw(false);
    try {
      setResult(await visionModelsService.test(value, model));
    } catch (e: any) {
      const timeout = e?.code === "ECONNABORTED";
      Alert.alert(
        "Ошибка",
        timeout ? "Модель не ответила за 2 минуты" : serverMessage(e, "Не удалось проверить модель"),
      );
    } finally {
      setRunning(false);
    }
  };

  const r = result?.result;
  const saved = result?.saved ?? null;
  const modelName = (id: string) => models.find((m) => m.id === id)?.name ?? id;

  return (
    <View style={s.card}>
      <AppText style={s.sectionTitle}>Проверить модель на книге</AppText>
      <AppText style={s.sectionDesc}>
        Фото книги уходят в выбранную модель с текущим промптом — один запрос, без повторов и
        запасной модели. В карточку ничего не записывается. Деньги списываются как за обычное
        распознавание.
      </AppText>

      <AppText style={styles.limitLabel}>Артикул книги</AppText>
      <View style={styles.skuRow}>
        <TextInput
          style={[styles.skuInput, { flex: 1 }]}
          value={sku}
          onChangeText={(v) => {
            setSku(v);
            setPickedTitle(null);
          }}
          placeholder="619_KNLU0W"
          placeholderTextColor="#aaa"
          autoCapitalize="characters"
          autoCorrect={false}
          editable={!running}
        />
        <TouchableOpacity
          style={[styles.randomBtn, (running || picking) && s.saveBtnDisabled]}
          onPress={pickRandom}
          disabled={running || picking}
          activeOpacity={0.8}
        >
          {picking ? (
            <ActivityIndicator size="small" color="#1976D2" />
          ) : (
            <>
              <Ionicons name="shuffle" size={18} color="#1976D2" />
              <AppText style={styles.randomText}>Случайная</AppText>
            </>
          )}
        </TouchableOpacity>
      </View>
      {pickedTitle ? <AppText style={styles.limitHint}>{pickedTitle}</AppText> : null}

      <AppText style={[styles.limitLabel, { marginTop: 12 }]}>Модель</AppText>
      <ModelSelect models={models} value={model} onChange={setModel} disabled={running} />

      <TouchableOpacity
        style={[s.saveBtn, { marginTop: 14 }, running && s.saveBtnDisabled]}
        onPress={run}
        disabled={running}
        activeOpacity={0.8}
      >
        {running ? (
          <View style={styles.runningRow}>
            <ActivityIndicator color="#fff" size="small" />
            <AppText style={s.saveBtnText}>Модель думает… до 2 минут</AppText>
          </View>
        ) : (
          <AppText style={s.saveBtnText}>Проверить</AppText>
        )}
      </TouchableOpacity>

      {result && (
        <View style={styles.testResult}>
          <TouchableOpacity
            style={styles.bookLink}
            activeOpacity={0.7}
            onPress={() =>
              navigation.navigate("MainTab", {
                screen: "ProductDetail",
                params: { bookId: result.book.id },
              })
            }
          >
            <View style={{ flex: 1 }}>
              <AppText style={styles.testBook}>
                {result.book.sku} · {result.book.title || "без названия"}
              </AppText>
              <AppText style={styles.bookLinkText}>Открыть карточку товара</AppText>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#1976D2" />
          </TouchableOpacity>
          <View style={styles.facts}>
            <AppText style={styles.fact}>{modelName(result.model)}</AppText>
            <AppText style={styles.fact}>{(result.ms / 1000).toFixed(1)} с</AppText>
            <AppText style={styles.fact}>Фото: {result.photos}</AppText>
            {result.usage?.costRub != null && (
              <AppText style={[styles.fact, styles.factCost]}>
                Списано {rub(Number(result.usage.costRub))}
              </AppText>
            )}
            {result.usage?.promptTokens != null && (
              <AppText style={styles.fact}>
                Токены: {result.usage.promptTokens} + {result.usage.completionTokens ?? 0}
              </AppText>
            )}
            {result.finishReason && result.finishReason !== "stop" && (
              <AppText style={[styles.fact, styles.factWarn]}>Обрыв: {result.finishReason}</AppText>
            )}
          </View>

          {result.error ? <AppText style={styles.testError}>{result.error}</AppText> : null}

          {r && (
            <>
              <View style={styles.tableHead}>
                <AppText style={[styles.cellLabel, styles.headText]}>Поле</AppText>
                <AppText style={[styles.cell, styles.headText]}>Эта модель</AppText>
                <AppText style={[styles.cell, styles.headText]}>Сейчас в базе</AppText>
              </View>
              {TEST_FIELDS.map((f) => {
                const differs = saved !== null && !same(r[f.key], saved[f.key]);
                return (
                  <View key={f.key} style={styles.tableRow}>
                    <AppText style={styles.cellLabel}>{f.label}</AppText>
                    <AppText style={[styles.cell, differs && styles.cellDiff]}>{show(r[f.key])}</AppText>
                    <AppText style={[styles.cell, styles.cellSaved]}>
                      {saved ? show(saved[f.key]) : "—"}
                    </AppText>
                  </View>
                );
              })}

              <AppText style={styles.blockLabel}>Аннотация</AppText>
              <AppText style={styles.blockText}>{show(r.annotation)}</AppText>
              {saved && (
                <AppText style={[styles.blockText, styles.cellSaved]}>
                  В базе: {show(saved.annotation)}
                </AppText>
              )}

              <AppText style={styles.blockLabel}>
                Хэштеги ({Array.isArray(r.hashtags) ? r.hashtags.length : 0})
              </AppText>
              <AppText style={styles.blockText}>{show(r.hashtags)}</AppText>
              {saved && (
                <AppText style={[styles.blockText, styles.cellSaved]}>
                  В базе: {show(saved.hashtags)}
                </AppText>
              )}
              {!saved && (
                <AppText style={styles.limitHint}>У книги нет сохранённого распознавания для сравнения.</AppText>
              )}
            </>
          )}

          {result.rawResponse ? (
            <>
              <TouchableOpacity onPress={() => setShowRaw((v) => !v)} style={{ marginTop: 10 }}>
                <AppText style={styles.rawToggle}>
                  {showRaw ? "Скрыть ответ модели" : "Показать ответ модели как есть"}
                </AppText>
              </TouchableOpacity>
              {showRaw && <AppText style={styles.raw}>{result.rawResponse}</AppText>}
            </>
          ) : null}
        </View>
      )}
    </View>
  );
}

export function AiModelScreen() {
  const [overview, setOverview] = useState<VisionModelsOverview | null>(null);
  const [draft, setDraft] = useState<VisionModelSettings | null>(null);
  const [limitText, setLimitText] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const apply = (data: VisionModelsOverview) => {
    setOverview(data);
    setDraft({ primary: data.primary, fallback: data.fallback, fallbackDailyLimit: data.fallbackDailyLimit });
    setLimitText(String(data.fallbackDailyLimit));
  };

  const load = useCallback(async () => {
    try {
      apply(await visionModelsService.get());
    } catch {
      Alert.alert("Ошибка", "Не удалось загрузить модели ИИ");
    }
  }, []);

  useEffect(() => {
    load().finally(() => setLoading(false));
  }, [load]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const parsedLimit = /^\d+$/.test(limitText.trim()) ? Number(limitText.trim()) : NaN;
  const dirty =
    !!overview &&
    !!draft &&
    (draft.primary !== overview.primary ||
      draft.fallback !== overview.fallback ||
      limitText.trim() !== String(overview.fallbackDailyLimit));

  const handleSave = async (): Promise<boolean> => {
    if (!draft) return false;
    if (!Number.isInteger(parsedLimit)) {
      Alert.alert("Ошибка", "Лимит запасной модели — целое число, 0 — не использовать");
      return false;
    }
    setSaving(true);
    try {
      apply(await visionModelsService.save({ ...draft, fallbackDailyLimit: parsedLimit }));
      Alert.alert("Готово", "Модели сохранены. Действуют для новых распознаваний.");
      return true;
    } catch (e) {
      Alert.alert("Ошибка", serverMessage(e, "Не удалось сохранить модели"));
      return false;
    } finally {
      setSaving(false);
    }
  };

  useUnsavedChangesGuard(dirty, saving, handleSave);

  if (loading || !overview || !draft) {
    return (
      <View style={s.center}>
        {loading ? (
          <ActivityIndicator color="#1976D2" />
        ) : (
          <TouchableOpacity onPress={() => { setLoading(true); load().finally(() => setLoading(false)); }}>
            <AppText style={{ color: "#1976D2" }}>Повторить</AppText>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  const models = overview.models;
  const fallbackModel = models.find((m) => m.id === draft.fallback);

  const pickPrimary = (id: string) =>
    setDraft((d) => {
      if (!d) return d;
      // Picking the current fallback as the primary swaps them
      const fallback = d.fallback === id ? d.primary : d.fallback;
      return { ...d, primary: id, fallback };
    });

  return (
    <KeyboardAvoidingView
      style={s.flex}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? 88 : 0}
    >
      <ScrollView
        contentContainerStyle={s.container}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            colors={["#1976D2"]}
            tintColor="#1976D2"
          />
        }
      >
        <View style={s.card}>
          <AppText style={s.sectionTitle}>Основная модель</AppText>
          <AppText style={s.sectionDesc}>
            Распознаёт все книги. ⓘ — цена за книгу, скорость и описание модели;
            цена примерная, по замерам в кабинете Polza.AI.
          </AppText>
          <ModelSelect
            models={models}
            value={draft.primary}
            onChange={pickPrimary}
            disabled={saving}
          />
        </View>

        <View style={s.card}>
          <AppText style={s.sectionTitle}>Запасная модель</AppText>
          <AppText style={s.sectionDesc}>
            Подключается, если основная не справилась: на книге, где она обрывает ответ или
            отклоняет фото, — всегда; при перегрузке или сбое основной — только когда вы ждёте
            распознавания в карточке. Книги в очереди при сбое повторяются через 1, 2, 4, 8 мин.
          </AppText>
          <ModelSelect
            models={models}
            value={draft.fallback}
            onChange={(id) => setDraft((d) => (d ? { ...d, fallback: id } : d))}
            disabledId={draft.primary}
            noneLabel="Без запасной модели"
            disabled={saving}
          />

          {draft.fallback !== "" && (
            <View style={styles.limitBlock}>
              <AppText style={styles.limitLabel}>Не больше ответов запасной модели в сутки</AppText>
              <TextInput
                style={styles.limitInput}
                value={limitText}
                onChangeText={setLimitText}
                keyboardType="number-pad"
                placeholder={String(overview.standard.fallbackDailyLimit)}
                placeholderTextColor="#aaa"
                editable={!saving}
              />
              <AppText style={styles.limitHint}>
                {Number.isInteger(parsedLimit) && parsedLimit > 0 && fallbackModel
                  ? `До ≈ ${rub(parsedLimit * fallbackModel.costPerBookRub)} в сутки. `
                  : ""}
                0 — не использовать. Сутки — по московскому времени.
              </AppText>
              {overview.fallbackUsedToday !== null && (
                <AppText style={styles.limitHint}>
                  Сегодня использовано: {overview.fallbackUsedToday} из {overview.fallbackDailyLimit}
                </AppText>
              )}
            </View>
          )}
        </View>

        <ModelTestCard models={models} initialModel={overview.primary} />
      </ScrollView>
      <UnsavedBar
        visible={dirty}
        saving={saving}
        onSave={handleSave}
        onDiscard={() => apply(overview)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  selectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  select: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1.5,
    borderColor: "#ccc",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: "#FAFAFA",
  },
  selectOpen: {
    borderColor: "#1976D2",
  },
  selectText: {
    flex: 1,
    fontSize: 15,
    fontWeight: "600",
    color: "#222",
  },
  selectPrice: {
    fontSize: 13,
    color: "#2E7D32",
    fontWeight: "600",
  },
  infoBtn: {
    padding: 2,
  },
  list: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: "#E0E0E0",
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#fff",
  },
  itemWrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#E0E0E0",
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 10,
  },
  item: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  itemMain: {
    flex: 1,
  },
  itemSelected: {
    backgroundColor: "#F3F8FE",
  },
  itemDisabled: {
    opacity: 0.45,
  },
  itemName: {
    fontSize: 15,
    color: "#222",
    fontWeight: "600",
  },
  itemSub: {
    fontSize: 12,
    color: "#888",
    marginTop: 2,
  },
  info: {
    marginTop: 8,
    marginHorizontal: 0,
    padding: 12,
    borderRadius: 10,
    backgroundColor: "#F5F8FC",
  },
  infoInList: {
    marginHorizontal: 10,
    marginTop: -4,
    marginBottom: 10,
  },
  infoId: {
    fontSize: 12,
    color: "#888",
  },
  facts: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 8,
  },
  fact: {
    fontSize: 12,
    color: "#555",
    backgroundColor: "#E9EEF4",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  infoDesc: {
    fontSize: 13,
    color: "#555",
    marginTop: 8,
    lineHeight: 18,
  },
  skuInput: {
    borderWidth: 1.5,
    borderColor: "#ccc",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: "#222",
    backgroundColor: "#FAFAFA",
  },
  skuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  randomBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1.5,
    borderColor: "#1976D2",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    minWidth: 112,
    justifyContent: "center",
  },
  randomText: {
    fontSize: 14,
    color: "#1976D2",
    fontWeight: "600",
  },
  runningRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  testResult: {
    marginTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#ddd",
    paddingTop: 12,
  },
  bookLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  bookLinkText: {
    fontSize: 13,
    color: "#1976D2",
    fontWeight: "600",
    marginTop: 2,
  },
  testBook: {
    fontSize: 14,
    fontWeight: "700",
    color: "#222",
  },
  factCost: {
    backgroundColor: "#E8F5E9",
    color: "#2E7D32",
    fontWeight: "600",
  },
  factWarn: {
    backgroundColor: "#FFF3E0",
    color: "#E65100",
  },
  testError: {
    marginTop: 10,
    fontSize: 13,
    color: "#C62828",
    lineHeight: 18,
  },
  tableHead: {
    flexDirection: "row",
    marginTop: 12,
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: "#E0E0E0",
  },
  headText: {
    fontSize: 11,
    color: "#888",
    fontWeight: "700",
    textTransform: "uppercase",
  },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#EEE",
  },
  cellLabel: {
    width: 92,
    fontSize: 12,
    color: "#888",
  },
  cell: {
    flex: 1,
    fontSize: 13,
    color: "#222",
    paddingRight: 6,
  },
  cellDiff: {
    color: "#1565C0",
    fontWeight: "600",
  },
  cellSaved: {
    color: "#888",
  },
  blockLabel: {
    marginTop: 12,
    fontSize: 12,
    fontWeight: "700",
    color: "#888",
    textTransform: "uppercase",
  },
  blockText: {
    marginTop: 4,
    fontSize: 13,
    color: "#333",
    lineHeight: 18,
  },
  rawToggle: {
    fontSize: 13,
    color: "#1976D2",
    fontWeight: "600",
  },
  raw: {
    marginTop: 6,
    fontSize: 12,
    color: "#444",
    fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
    backgroundColor: "#F5F5F5",
    padding: 8,
    borderRadius: 6,
  },
  limitBlock: {
    marginTop: 16,
  },
  limitLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: "#333",
    marginBottom: 6,
  },
  limitInput: {
    borderWidth: 1.5,
    borderColor: "#1976D2",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: "#222",
    backgroundColor: "#FAFAFA",
    width: 140,
  },
  limitHint: {
    fontSize: 12,
    color: "#888",
    marginTop: 6,
  },
});
