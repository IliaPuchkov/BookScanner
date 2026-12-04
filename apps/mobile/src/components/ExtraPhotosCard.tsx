import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Switch, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { AppText } from './AppText';
import { adminService, type ExtraPhotosStatus, type ShopNameRow } from '../services/admin.service';

const SHOP_NAME_MAX = 30;

const n = (v: number) => v.toLocaleString('ru-RU');

/** Settings → «Доп. фото на Ozon»: on/off switch and progress (within the chosen stores). */
export function ExtraPhotosCard() {
  const [status, setStatus] = useState<ExtraPhotosStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      adminService
        .getExtraPhotosStatus()
        .then((s) => alive && (setStatus(s), setError(false)))
        .catch(() => alive && setError(true));
      return () => {
        alive = false;
      };
    }, []),
  );

  const apply = async (enabled: boolean) => {
    setSaving(true);
    try {
      setStatus(await adminService.setExtraPhotosEnabled(enabled));
    } catch {
      Alert.alert('Ошибка', 'Не удалось сохранить настройку');
    } finally {
      setSaving(false);
    }
  };

  const onToggle = (enabled: boolean) => {
    if (!enabled) return apply(false);
    Alert.alert(
      'Включить доп. фото?',
      'После фото книги на Ozon появятся картинки «Об издании», «О книге», «Состояние» и записка магазина. Они добавляются в опубликованные карточки постепенно, каждые 10 минут, только в магазинах из списка выше. Цены и описание не меняются.',
      [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Включить', onPress: () => apply(true) },
      ],
    );
  };

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <AppText style={styles.title}>Доп. фото на Ozon</AppText>
          <AppText style={styles.desc}>
            Картинки после фото книги: об издании, о книге, состояние, записка магазина.
          </AppText>
        </View>
        {saving ? (
          <ActivityIndicator color="#1976D2" />
        ) : (
          <Switch
            value={!!status?.enabled}
            onValueChange={onToggle}
            disabled={!status}
            trackColor={{ false: '#ddd', true: '#BBDEFB' }}
            thumbColor={status?.enabled ? '#1976D2' : '#fff'}
          />
        )}
      </View>

      {error && <AppText style={styles.desc}>Не удалось загрузить статус</AppText>}
      {status && (
        <AppText style={styles.line}>
          В карточках Ozon: <AppText style={styles.value}>{n(status.synced)}</AppText> из{' '}
          {n(status.published)} опубликованных в выбранных магазинах
        </AppText>
      )}
      <ShopNames />
    </View>
  );
}

/** «Название магазина на картинках»: one field per store, empty = the standard name. */
function ShopNames() {
  const [rows, setRows] = useState<ShopNameRow[] | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const load = (list: ShopNameRow[]) => {
    setRows(list);
    setDraft(Object.fromEntries(list.map((r) => [r.storeId, r.shopName === r.standard ? '' : r.shopName])));
  };

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      adminService
        .getShopNames()
        .then((list) => alive && load(list))
        .catch(() => alive && setRows([]));
      return () => {
        alive = false;
      };
    }, []),
  );

  if (!rows?.length) return null;

  const effective = (r: ShopNameRow) => draft[r.storeId]?.replace(/\s+/g, ' ').trim() || r.standard;
  const changed = rows.filter((r) => effective(r) !== r.shopName);

  const save = async (redraw: boolean) => {
    setSaving(true);
    try {
      const res = await adminService.setShopNames(draft, redraw);
      load(res.stores);
      if (res.redrawn) {
        Alert.alert('Сохранено', `Картинки ${n(res.redrawn)} карточек будут перерисованы и отправлены на Ozon заново.`);
      }
    } catch (e: any) {
      Alert.alert('Ошибка', e?.response?.data?.message ?? 'Не удалось сохранить названия');
    } finally {
      setSaving(false);
    }
  };

  const onSave = () => {
    const sent = changed.reduce((sum, r) => sum + r.synced, 0);
    if (!sent) return save(false);
    Alert.alert(
      'Перерисовать отправленные?',
      `У ${n(sent)} карточек на Ozon уже есть картинки со старым названием. Перерисовать их и отправить заново? Это займёт время: около 60 карточек каждые 10 минут.`,
      [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Только новые', onPress: () => save(false) },
        { text: 'Перерисовать', onPress: () => save(true) },
      ],
    );
  };

  return (
    <View style={styles.names}>
      <AppText style={styles.subtitle}>Название магазина на картинках</AppText>
      <AppText style={styles.desc}>Пустое поле — стандартное название.</AppText>
      {rows.map((r) => (
        <View key={r.storeId} style={styles.nameRow}>
          <AppText style={styles.storeName} numberOfLines={1}>
            {r.storeName}
          </AppText>
          <TextInput
            style={styles.input}
            value={draft[r.storeId] ?? ''}
            placeholder={r.standard}
            placeholderTextColor="#aaa"
            maxLength={SHOP_NAME_MAX}
            editable={!saving}
            onChangeText={(v) => setDraft((d) => ({ ...d, [r.storeId]: v }))}
          />
        </View>
      ))}
      {changed.length > 0 && (
        <TouchableOpacity style={styles.button} onPress={onSave} disabled={saving}>
          {saving ? <ActivityIndicator color="#fff" /> : <AppText style={styles.buttonText}>Сохранить названия</AppText>}
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontSize: 16, fontWeight: '700', color: '#222', marginBottom: 4 },
  desc: { fontSize: 13, color: '#888' },
  line: { fontSize: 14, color: '#444', marginTop: 12 },
  value: { fontWeight: '700', color: '#222' },
  names: { marginTop: 20, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#eee', gap: 8 },
  subtitle: { fontSize: 15, fontWeight: '700', color: '#222' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  storeName: { width: 110, fontSize: 14, color: '#444' },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#ddd',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    color: '#222',
  },
  button: { marginTop: 4, backgroundColor: '#1976D2', borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});
