import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppColors } from '@/constants/colors';
import {
  batchStock,
  fillPick,
  formatExpiry,
  pickedCount,
  setPick,
  type PackBatches,
  type Picks,
} from '@/(utils)/packScan';
import type { SellItem } from '@/(utils)/types';

// Batches nothing is taken from that are listed before "Show more"
const MAX_UNPICKED = 3;

interface Props {
  item: SellItem;
  items: SellItem[];
  batches: PackBatches;
  picks: Picks;
  onPicksChange: (picks: Picks) => void;
  disabled?: boolean;
}

/**
 * The batches a line can be delivered from, with the shop's stock of each.
 * Tapping a batch takes what is still missing; the quantity can be changed.
 */
export default function BatchPicker({ item, items, batches, picks, onPicksChange, disabled }: Props) {
  const [showAll, setShowAll] = useState(false);
  const [note, setNote] = useState<{ batchId: string; text: string } | null>(null);

  const rows = batchStock(item, items, batches, picks);
  const picked = pickedCount(picks, item.id);
  // Units this line can still get, next to what it already has
  const possible = rows.reduce((sum, b) => sum + b.picked + Math.max(0, b.left), 0);
  const hidden = showAll ? [] : rows.filter((b) => b.picked === 0).slice(MAX_UNPICKED);
  const shown = rows.filter((b) => !hidden.includes(b));

  const apply = (
    batchId: string,
    change: ReturnType<typeof setPick>
  ) => {
    onPicksChange(change.picks);
    const batch = rows.find((b) => b.batchId === batchId);
    const text =
      change.limit === 'ordered'
        ? change.quantity === 0
          ? `All ${item.quantity} are already chosen. Lower another batch first.`
          : `The order needs only ${item.quantity}.`
        : change.limit === 'stock'
          ? `The shop has only ${batch?.available ?? 0} of this batch.`
          : '';
    setNote(text ? { batchId, text } : null);
  };

  const toggle = (batchId: string, current: number) => {
    if (current > 0) {
      apply(batchId, setPick(items, batches, picks, item.id, batchId, 0));
      return;
    }
    const filled = fillPick(items, batches, picks, item.id, batchId);
    // Filling takes what fits, so only an empty result needs a reason
    const full = picked >= item.quantity;
    apply(batchId, {
      ...filled,
      limit: filled.quantity > 0 ? null : full ? 'ordered' : 'stock',
    });
  };

  return (
    <View style={styles.list}>
      {possible < item.quantity ? (
        <Text style={styles.short}>
          {possible === 0
            ? 'No stock of this item in the shop'
            : `The order needs ${item.quantity}, the shop has ${possible}`}
        </Text>
      ) : null}
      {shown.map((batch) => {
        const on = batch.picked > 0;
        return (
          <View key={batch.batchId} style={{ gap: 2 }}>
            <View style={[styles.row, on && styles.rowPicked]}>
              <Pressable
                style={styles.info}
                disabled={disabled}
                onPress={() => toggle(batch.batchId, batch.picked)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`Batch ${batch.batchNumber}`}
              >
                <Ionicons
                  name={on ? 'checkbox' : 'square-outline'}
                  size={22}
                  color={on ? '#166534' : AppColors.textSecondary}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.batch}>Batch {batch.batchNumber}</Text>
                  <Text style={styles.sub}>{formatExpiry(batch.expiryDate)}</Text>
                  <Text style={[styles.stock, batch.left < 0 && styles.over]}>In shop: {batch.available}</Text>
                </View>
              </Pressable>
              <TextInput
                value={on ? String(batch.picked) : ''}
                onChangeText={(text) =>
                  apply(
                    batch.batchId,
                    setPick(items, batches, picks, item.id, batch.batchId, Number(text.replace(/\D/g, '')))
                  )
                }
                editable={!disabled}
                keyboardType="number-pad"
                selectTextOnFocus
                placeholder="0"
                placeholderTextColor={AppColors.textMuted}
                accessibilityLabel={`Quantity from batch ${batch.batchNumber}`}
                style={styles.input}
              />
            </View>
            {note?.batchId === batch.batchId ? <Text style={styles.short}>{note.text}</Text> : null}
          </View>
        );
      })}
      {hidden.length > 0 ? (
        <Pressable onPress={() => setShowAll(true)} hitSlop={8} accessibilityRole="button">
          <Text style={styles.more}>
            Show {hidden.length} more {hidden.length === 1 ? 'batch' : 'batches'}
          </Text>
        </Pressable>
      ) : null}
      {picked > 0 && picked < item.quantity ? (
        <Text style={styles.partial}>
          Partial: {picked} now, {item.quantity - picked} stays pending
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 6, marginTop: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: AppColors.surfaceMuted,
    borderWidth: 1,
    borderColor: AppColors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  rowPicked: { borderColor: '#86EFAC', backgroundColor: '#F0FDF4' },
  info: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  batch: { fontSize: 13, fontWeight: '600', color: AppColors.textPrimary },
  stock: { fontSize: 13, fontWeight: '700', color: AppColors.textPrimary },
  sub: { fontSize: 12, color: AppColors.textSecondary },
  over: { color: AppColors.error },
  short: { fontSize: 13, fontWeight: '600', color: AppColors.error },
  partial: { fontSize: 13, fontWeight: '600', color: '#92400E' },
  more: { fontSize: 13, fontWeight: '700', color: AppColors.primary, paddingVertical: 4 },
  input: {
    width: 72,
    height: 44,
    borderWidth: 1,
    borderColor: AppColors.borderStrong,
    borderRadius: 8,
    backgroundColor: AppColors.surface,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '700',
    color: AppColors.textPrimary,
    paddingVertical: 0,
  },
});
