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
import { AppText } from "../../components/AppText";
import { UnsavedBar } from "../../components/UnsavedBar";
import { useUnsavedChangesGuard } from "../../hooks/useUnsavedChanges";
import {
  visionModelsService,
  type VisionModelInfo,
  type VisionModelsOverview,
  type VisionModelSettings,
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

function ModelOption({
  model,
  selected,
  disabled,
  note,
  onPress,
}: {
  model: VisionModelInfo;
  selected: boolean;
  disabled?: boolean;
  note?: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={[styles.option, selected && styles.optionSelected, disabled && styles.optionDisabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.8}
    >
      <View style={styles.optionHeader}>
        <View style={[styles.radio, selected && styles.radioSelected]}>
          {selected && <View style={styles.radioDot} />}
        </View>
        <View style={{ flex: 1 }}>
          <AppText style={styles.optionName}>{model.name}</AppText>
          <AppText style={styles.optionProvider}>
            {model.provider} · {model.id}
          </AppText>
        </View>
        <View style={styles.price}>
          <AppText style={styles.priceValue}>≈ {rub(model.costPerBookRub)}</AppText>
          <AppText style={styles.priceUnit}>за книгу</AppText>
        </View>
      </View>
      <View style={styles.facts}>
        <AppText style={styles.fact}>1000 книг ≈ {rub(model.costPerBookRub * 1000)}</AppText>
        <AppText style={styles.fact}>Ответ: {model.speed}</AppText>
        <AppText style={styles.fact}>Качество: {model.quality}</AppText>
      </View>
      <AppText style={styles.optionDesc}>{model.description}</AppText>
      {note ? <AppText style={styles.optionNote}>{note}</AppText> : null}
    </TouchableOpacity>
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
  const known = (id: string) => models.some((m) => m.id === id);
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
            Распознаёт все книги. Цена — по замерам на реальных книгах в кабинете Polza.AI,
            примерная: зависит от числа и размера фото.
          </AppText>
          {!known(draft.primary) && (
            <AppText style={styles.unknown}>Сейчас выбрана модель не из списка: {draft.primary}</AppText>
          )}
          <View style={styles.options}>
            {models.map((m) => (
              <ModelOption
                key={m.id}
                model={m}
                selected={draft.primary === m.id}
                onPress={() => pickPrimary(m.id)}
              />
            ))}
          </View>
        </View>

        <View style={s.card}>
          <AppText style={s.sectionTitle}>Запасная модель</AppText>
          <AppText style={s.sectionDesc}>
            Подключается, если основная не справилась: на книге, где она обрывает ответ или
            отклоняет фото, — всегда; при перегрузке или сбое основной — только когда вы ждёте
            распознавания в карточке. Книги в очереди при сбое повторяются через 1, 2, 4, 8 мин.
          </AppText>
          {draft.fallback !== "" && !known(draft.fallback) && (
            <AppText style={styles.unknown}>Сейчас выбрана модель не из списка: {draft.fallback}</AppText>
          )}
          <View style={styles.options}>
            <TouchableOpacity
              style={[styles.option, draft.fallback === "" && styles.optionSelected]}
              onPress={() => setDraft((d) => (d ? { ...d, fallback: "" } : d))}
              activeOpacity={0.8}
            >
              <View style={styles.optionHeader}>
                <View style={[styles.radio, draft.fallback === "" && styles.radioSelected]}>
                  {draft.fallback === "" && <View style={styles.radioDot} />}
                </View>
                <View style={{ flex: 1 }}>
                  <AppText style={styles.optionName}>Без запасной модели</AppText>
                  <AppText style={styles.optionDesc}>
                    Если основная не справилась — ошибка, книгу можно распознать позже.
                  </AppText>
                </View>
              </View>
            </TouchableOpacity>
            {models.map((m) => (
              <ModelOption
                key={m.id}
                model={m}
                selected={draft.fallback === m.id}
                disabled={draft.primary === m.id}
                note={draft.primary === m.id ? "Выбрана основной" : undefined}
                onPress={() => setDraft((d) => (d ? { ...d, fallback: m.id } : d))}
              />
            ))}
          </View>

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
  options: {
    gap: 10,
  },
  option: {
    borderWidth: 1.5,
    borderColor: "#E0E0E0",
    borderRadius: 12,
    padding: 12,
    backgroundColor: "#fff",
  },
  optionSelected: {
    borderColor: "#1976D2",
    backgroundColor: "#F3F8FE",
  },
  optionDisabled: {
    opacity: 0.45,
  },
  optionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: "#bbb",
    alignItems: "center",
    justifyContent: "center",
  },
  radioSelected: {
    borderColor: "#1976D2",
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#1976D2",
  },
  optionName: {
    fontSize: 15,
    fontWeight: "700",
    color: "#222",
  },
  optionProvider: {
    fontSize: 12,
    color: "#888",
  },
  price: {
    alignItems: "flex-end",
  },
  priceValue: {
    fontSize: 15,
    fontWeight: "700",
    color: "#2E7D32",
  },
  priceUnit: {
    fontSize: 11,
    color: "#888",
  },
  facts: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 10,
  },
  fact: {
    fontSize: 12,
    color: "#555",
    backgroundColor: "#F0F0F0",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  optionDesc: {
    fontSize: 13,
    color: "#666",
    marginTop: 8,
    lineHeight: 18,
  },
  optionNote: {
    fontSize: 12,
    color: "#1976D2",
    marginTop: 6,
    fontWeight: "600",
  },
  unknown: {
    fontSize: 13,
    color: "#E65100",
    marginBottom: 10,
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
