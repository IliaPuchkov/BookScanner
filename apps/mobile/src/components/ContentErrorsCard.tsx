import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './AppText';
import { adminService, type ContentErrors, type ContentKind } from '../services/admin.service';

const KIND_LABEL: Record<ContentKind, string> = {
  extra_photos: 'Доп. фото',
  rich_content: 'Rich-контент',
  video_cover: 'Видеообложка',
};
const SHOWN = 30;

/**
 * Settings → «Доп. контент на Ozon» → «Не применилось на Ozon»: cards where Ozon dropped the
 * extra photos / rich content / video cover because of an error in the card itself, with Ozon's
 * reason. Fix the card — the content is sent again after it is edited.
 */
export function ContentErrorsCard() {
  const navigation = useNavigation<any>();
  const [data, setData] = useState<ContentErrors | null>(null);
  const [error, setError] = useState(false);
  const [kind, setKind] = useState<ContentKind | undefined>(undefined);
  const [expanded, setExpanded] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      adminService
        .getContentErrors(kind, expanded ? 200 : SHOWN)
        .then((d) => alive && (setData(d), setError(false)))
        .catch(() => alive && setError(true));
      return () => {
        alive = false;
      };
    }, [kind, expanded]),
  );

  const total = data ? Object.values(data.counts).reduce((a, b) => a + (b ?? 0), 0) : 0;
  const shownTotal = kind ? data?.counts[kind] ?? 0 : total;

  return (
    <View style={styles.card}>
      <AppText style={styles.title}>Не применилось на Ozon</AppText>
      <AppText style={styles.desc}>
        Ozon проверяет всю карточку заново и не применяет изменение, если находит в ней ошибку. Исправьте
        карточку — доп. контент отправится снова.
      </AppText>

      {error && <AppText style={styles.desc}>Не удалось загрузить список</AppText>}
      {!data && !error && <ActivityIndicator style={{ marginTop: 12 }} color="#1976D2" />}

      {data && (
        <>
          <View style={styles.chips}>
            <Chip label={`Все: ${total}`} active={!kind} onPress={() => setKind(undefined)} />
            {(Object.keys(KIND_LABEL) as ContentKind[]).map((k) => (
              <Chip
                key={k}
                label={`${KIND_LABEL[k]}: ${data.counts[k] ?? 0}`}
                active={kind === k}
                onPress={() => setKind(k)}
              />
            ))}
          </View>
          {data.pendingChecks > 0 && (
            <AppText style={styles.desc}>Ещё проверяется отправок: {data.pendingChecks}</AppText>
          )}
          {data.items.length === 0 && <AppText style={styles.line}>Всё применилось ✓</AppText>}
          {data.items.map((item) => (
            <TouchableOpacity
              key={`${item.bookId}:${item.kind}`}
              style={styles.row}
              onPress={() => navigation.navigate('MainTab', { screen: 'ProductDetail', params: { bookId: item.bookId } })}
            >
              <View style={{ flex: 1 }}>
                <AppText style={styles.rowTitle} numberOfLines={1}>
                  {item.sku} · {item.title}
                </AppText>
                <AppText style={styles.rowMeta}>
                  {KIND_LABEL[item.kind]}
                  {item.storeName ? ` · ${item.storeName}` : ''}
                </AppText>
                <AppText style={styles.reason}>{item.reason}</AppText>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#bbb" />
            </TouchableOpacity>
          ))}
          {!expanded && shownTotal > data.items.length && (
            <TouchableOpacity onPress={() => setExpanded(true)}>
              <AppText style={styles.more}>Показать ещё (всего {shownTotal})</AppText>
            </TouchableOpacity>
          )}
        </>
      )}
    </View>
  );
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity style={[styles.chip, active && styles.chipActive]} onPress={onPress}>
      <AppText style={[styles.chipText, active && styles.chipTextActive]}>{label}</AppText>
    </TouchableOpacity>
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
  title: { fontSize: 16, fontWeight: '700', color: '#222', marginBottom: 4 },
  desc: { fontSize: 13, color: '#888', marginTop: 4 },
  line: { fontSize: 14, color: '#444', marginTop: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  chip: { borderRadius: 14, borderWidth: 1, borderColor: '#ddd', paddingHorizontal: 10, paddingVertical: 5 },
  chipActive: { backgroundColor: '#1976D2', borderColor: '#1976D2' },
  chipText: { fontSize: 13, color: '#444' },
  chipTextActive: { color: '#fff' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#eee',
  },
  rowTitle: { fontSize: 14, fontWeight: '600', color: '#222' },
  rowMeta: { fontSize: 12, color: '#888', marginTop: 2 },
  reason: { fontSize: 13, color: '#C62828', marginTop: 2 },
  more: { fontSize: 14, color: '#1976D2', marginTop: 12 },
});
