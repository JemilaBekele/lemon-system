import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
  Vibration,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SellItem } from '@/(utils)/types';
import {
  applyScan,
  formatExpiry,
  lineLabel,
  packableItems,
  pickProgress,
  pickedCount,
  refusedMessage,
  type PackBatches,
  type Picks,
} from '@/(utils)/packScan';
import { lookupBarcode } from '@/(services)/api/barcode';
import BatchPicker from '@/components/BatchPicker';

// expo-camera is a native module: a build made before it was added doesn't
// have it, so load it defensively and fall back to the hardware scanner.
let CameraModule: typeof import('expo-camera') | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  CameraModule = require('expo-camera');
} catch {
  CameraModule = null;
}

// Same hook every render: the camera's, or a stand-in without a camera
const noCameraPermission = (): [{ granted: boolean } | null, () => Promise<unknown>] => [
  null,
  async () => null,
];
const cameraPermissionsHook = CameraModule?.useCameraPermissions;
const useCameraPermissionsSafe = (): [{ granted: boolean } | null, () => Promise<unknown>] => {
  if (!cameraPermissionsHook) return noCameraPermission();
  const [permission, request] = cameraPermissionsHook();
  return [permission, request];
};

const C = {
  accent: '#FF6B00',
  text: '#111827',
  muted: '#6B7280',
  border: '#E5E7EB',
  ok: '#166534',
  okBg: '#DCFCE7',
  bad: '#B91C1C',
  badBg: '#FEE2E2',
  warn: '#92400E',
  warnBg: '#FEF3C7',
};

const TONES = {
  ok: { color: C.ok, background: C.okBg },
  warn: { color: C.warn, background: C.warnBg },
  bad: { color: C.bad, background: C.badBg },
};

type Feedback = { tone: 'ok' | 'warn' | 'bad'; title: string; detail?: string } | null;

// The camera reports a code many times a second while it is in view: count
// the same code again only after it has been out of view this long
const SAME_CODE_GAP_MS = 1200;

interface Props {
  visible: boolean;
  onClose: () => void;
  items: SellItem[];
  batches: PackBatches;
  /** Load the batches again (stock may have just arrived) */
  reloadBatches: () => Promise<PackBatches>;
  picks: Picks;
  onPicksChange: (picks: Picks) => void;
  orderLabel?: string;
}

export default function ScanPackModal({
  visible,
  onClose,
  items,
  batches,
  reloadBatches,
  picks,
  onPicksChange,
  orderLabel,
}: Props) {
  const insets = useSafeAreaInsets();
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [typed, setTyped] = useState('');
  const [useCamera, setUseCamera] = useState(!!CameraModule);
  const inputRef = useRef<TextInput>(null);
  const lastSeen = useRef<Record<string, number>>({});
  // Latest picks for scans that arrive before a re-render
  const picksRef = useRef(picks);
  picksRef.current = picks;

  const [permission, requestPermission] = useCameraPermissionsSafe();

  useEffect(() => {
    if (!visible) return;
    setFeedback(null);
    lastSeen.current = {};
    const t = setTimeout(() => inputRef.current?.focus(), 300);
    return () => clearTimeout(t);
  }, [visible]);

  const lines = packableItems(items);
  const progress = pickProgress(items, picks);

  const handleCode = async (raw: string) => {
    const code = String(raw ?? '').trim();
    if (!code) return;
    let { picks: next, result } = applyScan(
      items,
      batches,
      picksRef.current,
      code
    );
    if (result.kind === 'not-in-order' || result.kind === 'no-stock') {
      // Stock may have reached the shop after this page was opened
      setFeedback({ tone: 'warn', title: 'Checking the barcode…' });
      try {
        const fresh = await reloadBatches();
        ({ picks: next, result } = applyScan(
          items,
          fresh,
          picksRef.current,
          code
        ));
      } catch {
        // offline: keep the first answer
      }
    }
    if (result.kind === 'ok') {
      picksRef.current = next;
      onPicksChange(next);
      Haptics.notificationAsync(
        result.sooner
          ? Haptics.NotificationFeedbackType.Warning
          : Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
      const progress = `Batch ${result.batchNumber}: ${result.quantity} of ${result.needed}. Change the quantity below if needed`;
      setFeedback(
        result.sooner
          ? {
              tone: 'warn',
              title: `✓ ${result.label}`,
              detail: `${progress}. Batch ${result.sooner.batchNumber} expires sooner (${formatExpiry(result.sooner.expiryDate)}): use it first if you can.`
            }
          : { tone: 'ok', title: `✓ ${result.label}`, detail: progress }
      );
      return;
    }
    if (result.kind === 'already') {
      setFeedback({
        tone: 'ok',
        title: `✓ ${result.label}`,
        detail: `Batch ${result.batchNumber} is already chosen: ${result.quantity}. Change the quantity below if needed.`
      });
      return;
    }
    // Refused: nothing is picked
    Vibration.vibrate(Platform.OS === 'android' ? [0, 400, 150, 400] : 400);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    if (result.kind === 'full') {
      setFeedback({
        tone: 'bad',
        title: 'Already full',
        detail: `All ${result.needed} of ${result.label} are chosen. To use batch ${result.batchNumber}, lower another batch first.`
      });
      return;
    }
    if (result.kind === 'no-stock') {
      setFeedback({
        tone: 'bad',
        title: 'NOT ENOUGH STOCK',
        detail: `The system has only ${result.available} of batch ${result.batchNumber} of ${result.label} in this shop. Use another batch.`
      });
      return;
    }
    try {
      const refused = refusedMessage(items, await lookupBarcode(code), code);
      setFeedback({ tone: 'bad', ...refused });
    } catch {
      setFeedback({
        tone: 'bad',
        title: 'WRONG ITEM',
        detail: `Barcode ${code} is not in this order. Take it out.`
      });
    }
  };

  const onCameraScan = ({ data }: { data: string }) => {
    const code = String(data ?? '').trim();
    if (!code) return;
    const now = Date.now();
    const prev = lastSeen.current[code] ?? 0;
    lastSeen.current[code] = now;
    if (now - prev < SAME_CODE_GAP_MS) return; // still the same box in view
    handleCode(code);
  };

  const onScannerSubmit = () => {
    const code = typed;
    setTyped('');
    handleCode(code);
    inputRef.current?.focus();
  };

  const CameraView = CameraModule?.CameraView;
  const cameraReady = useCamera && CameraView && permission?.granted;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}
      >
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Scan items</Text>
            <Text style={styles.sub}>
              {orderLabel ? `${orderLabel} · ` : ''}
              {progress.picked} of {progress.needed} chosen
            </Text>
          </View>
          <Pressable onPress={onClose} style={styles.doneBtn}>
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
        </View>

        {/* Camera */}
        {useCamera && CameraModule ? (
          cameraReady && CameraView ? (
            <View style={styles.cameraBox}>
              <CameraView
                style={StyleSheet.absoluteFill}
                facing="back"
                barcodeScannerSettings={{
                  barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr'],
                }}
                onBarcodeScanned={visible ? onCameraScan : undefined}
              />
              <View style={styles.aim} pointerEvents="none" />
            </View>
          ) : (
            <Pressable style={[styles.cameraBox, styles.center]} onPress={() => requestPermission()}>
              <Ionicons name="camera-outline" size={28} color="white" />
              <Text style={styles.cameraHint}>Tap to allow the camera</Text>
            </Pressable>
          )
        ) : null}

        {/* Hardware scanner: it types the code and presses Enter */}
        <View style={styles.scannerRow}>
          <Ionicons name="barcode-outline" size={20} color={C.muted} />
          <TextInput
            ref={inputRef}
            value={typed}
            onChangeText={setTyped}
            onSubmitEditing={onScannerSubmit}
            blurOnSubmit={false}
            autoCorrect={false}
            autoCapitalize="none"
            showSoftInputOnFocus={false}
            placeholder="Scanner ready: scan a batch label"
            placeholderTextColor={C.muted}
            style={styles.scannerInput}
          />
          {CameraModule ? (
            <Pressable onPress={() => setUseCamera((v) => !v)} hitSlop={8}>
              <Ionicons
                name={useCamera ? 'videocam-off-outline' : 'videocam-outline'}
                size={22}
                color={C.accent}
              />
            </Pressable>
          ) : null}
        </View>

        {/* Result of the last scan */}
        {feedback ? (
          <View
            style={[
              styles.feedback,
              { backgroundColor: TONES[feedback.tone].background },
            ]}
          >
            <Text
              style={[
                styles.feedbackTitle,
                { color: TONES[feedback.tone].color },
              ]}
            >
              {feedback.title}
            </Text>
            {feedback.detail ? (
              <Text style={[styles.feedbackDetail, { color: TONES[feedback.tone].color }]}>
                {feedback.detail}
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* Lines */}
        <ScrollView
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 8, paddingBottom: 8 }}>
          {lines.map((item) => {
            const picked = pickedCount(picks, item.id);
            const done = picked >= item.quantity;
            return (
              <View key={item.id} style={[styles.line, done && { borderColor: C.ok }]}>
                <Ionicons
                  name={done ? 'checkmark-circle' : 'ellipse-outline'}
                  size={22}
                  color={done ? C.ok : C.muted}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.lineName} numberOfLines={2}>
                    {lineLabel(item)}
                  </Text>
                  <BatchPicker
                    item={item}
                    items={items}
                    batches={batches}
                    picks={picks}
                    onPicksChange={onPicksChange}
                  />
                </View>
                <Text style={[styles.count, done && { color: C.ok }]}>
                  {picked}/{item.quantity}
                </Text>
              </View>
            );
          })}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'white', paddingHorizontal: 16, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontSize: 22, fontWeight: '700', color: C.text },
  sub: { fontSize: 13, color: C.muted, marginTop: 2 },
  doneBtn: { backgroundColor: C.accent, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 10 },
  doneText: { color: 'white', fontWeight: '700' },
  cameraBox: {
    height: 220,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#111827',
  },
  center: { alignItems: 'center', justifyContent: 'center', gap: 6 },
  cameraHint: { color: 'white', fontWeight: '600' },
  aim: {
    position: 'absolute',
    left: '12%',
    right: '12%',
    top: '35%',
    bottom: '35%',
    borderWidth: 2,
    borderColor: C.accent,
    borderRadius: 8,
  },
  scannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  scannerInput: { flex: 1, paddingVertical: 10, fontSize: 15, color: C.text },
  feedback: { borderRadius: 12, padding: 12, gap: 2 },
  feedbackTitle: { fontSize: 18, fontWeight: '800' },
  feedbackDetail: { fontSize: 14, fontWeight: '600' },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    padding: 12,
  },
  lineName: { fontSize: 14, fontWeight: '700', color: C.text },
  count: { fontSize: 16, fontWeight: '800', color: C.text, minWidth: 44, textAlign: 'right' },
});
