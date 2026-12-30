import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  Vibration,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useAppDispatch } from '@/(redux)/hooks';
import { fetchMyCart } from '@/(redux)/CART';
import { lookupBarcode, scanToCart } from '@/(services)/api/barcode';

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
  info: '#1E40AF',
  infoBg: '#DBEAFE',
};

type Mode = 'add' | 'lookup';
type Feedback = { tone: 'ok' | 'bad' | 'info'; title: string; detail?: string } | null;

// The camera reports a code many times a second while it is in view: count
// the same code again only after it has been out of view this long
const SAME_CODE_GAP_MS = 1200;

const formatBirr = (n: number) =>
  `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} birr`;

interface Props {
  visible: boolean;
  onClose: () => void;
}

/**
 * Shop sales scanner. "Add to cart": each scan puts one unit in my cart.
 * "Look up": a scan opens the item (stock per shop, prices, variants).
 * Works with the phone camera or a Bluetooth / USB scanner (types + Enter).
 */
export default function SalesScanModal({ visible, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const dispatch = useAppDispatch();
  const [mode, setMode] = useState<Mode>('add');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [useCamera, setUseCamera] = useState(!!CameraModule);
  const inputRef = useRef<TextInput>(null);
  const lastSeen = useRef<Record<string, number>>({});
  const busyRef = useRef(false);
  const [permission, requestPermission] = useCameraPermissionsSafe();

  useEffect(() => {
    if (!visible) return;
    setFeedback(null);
    lastSeen.current = {};
    const t = setTimeout(() => inputRef.current?.focus(), 300);
    return () => clearTimeout(t);
  }, [visible]);

  const good = () =>
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  const bad = () => {
    Vibration.vibrate(Platform.OS === 'android' ? [0, 400, 150, 400] : 400);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
  };

  const openItem = (productId: string, productName: string, subProductId?: string | null) => {
    onClose();
    router.push({
      pathname: '/home/ProductDetails/[id]' as any,
      params: {
        id: productId,
        productId,
        productName,
        ...(subProductId ? { subProductId } : {}),
      },
    });
  };

  const handleCode = async (raw: string) => {
    const code = String(raw ?? '').trim();
    if (!code || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (mode === 'lookup') {
        const found = await lookupBarcode(code);
        if (!found) {
          bad();
          setFeedback({ tone: 'bad', title: 'Unknown barcode', detail: `No product has ${code}.` });
          return;
        }
        good();
        openItem(found.product.id, found.product.name, found.subProduct?.id);
        return;
      }

      const result = await scanToCart(code);
      const label = result.item.variantName
        ? `${result.item.name} (${result.item.variantName})`
        : result.item.name;
      if (result.status === 'added') {
        good();
        dispatch(fetchMyCart());
        setFeedback({
          tone: 'ok',
          title: `✓ ${label}`,
          detail: `${result.quantityInCart} in the cart · ${result.shop.shopName} · ${formatBirr(result.unitPrice)} each`,
        });
        return;
      }
      // Several shops or prices: choose on the item's page
      good();
      setFeedback({
        tone: 'info',
        title: label,
        detail:
          result.reason === 'variant'
            ? 'It has several options: choose one on the next page.'
            : result.reason === 'shop'
            ? 'It is in more than one shop: choose the shop on the next page.'
            : 'It has more than one price: choose the price on the next page.',
      });
      setTimeout(
        () => openItem(result.item.productId, result.item.name, result.item.subProductId),
        700,
      );
    } catch (error: any) {
      bad();
      setFeedback({ tone: 'bad', title: 'Not added', detail: error?.message || 'Scan again.' });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const onCameraScan = ({ data }: { data: string }) => {
    const code = String(data ?? '').trim();
    if (!code) return;
    const now = Date.now();
    const prev = lastSeen.current[code] ?? 0;
    lastSeen.current[code] = now;
    if (now - prev < SAME_CODE_GAP_MS) return; // still the same item in view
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
  const tone = feedback?.tone;
  const toneColor = tone === 'ok' ? C.ok : tone === 'bad' ? C.bad : C.info;
  const toneBg = tone === 'ok' ? C.okBg : tone === 'bad' ? C.badBg : C.infoBg;

  const modeButton = (value: Mode, label: string, icon: keyof typeof Ionicons.glyphMap) => (
    <Pressable
      onPress={() => {
        setMode(value);
        setFeedback(null);
        inputRef.current?.focus();
      }}
      style={[styles.modeBtn, mode === value && styles.modeBtnActive]}
    >
      <Ionicons name={icon} size={16} color={mode === value ? 'white' : C.muted} />
      <Text style={[styles.modeText, mode === value && { color: 'white' }]}>{label}</Text>
    </Pressable>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.root, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Scan barcode</Text>
            <Text style={styles.sub}>
              {mode === 'add' ? 'Each scan adds one to the cart' : 'A scan opens the item'}
            </Text>
          </View>
          <Pressable onPress={onClose} style={styles.doneBtn}>
            <Text style={styles.doneText}>Done</Text>
          </Pressable>
        </View>

        <View style={styles.modes}>
          {modeButton('add', 'Add to cart', 'cart-outline')}
          {modeButton('lookup', 'Look up', 'search-outline')}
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
            placeholder="Scanner ready: scan a barcode"
            placeholderTextColor={C.muted}
            style={styles.scannerInput}
          />
          {busy ? <ActivityIndicator color={C.accent} /> : null}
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

        {feedback ? (
          <View style={[styles.feedback, { backgroundColor: toneBg }]}>
            <Text style={[styles.feedbackTitle, { color: toneColor }]}>{feedback.title}</Text>
            {feedback.detail ? (
              <Text style={[styles.feedbackDetail, { color: toneColor }]}>{feedback.detail}</Text>
            ) : null}
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'white', paddingHorizontal: 16, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontSize: 22, fontWeight: '700', color: C.text },
  sub: { fontSize: 13, color: C.muted, marginTop: 2 },
  doneBtn: { backgroundColor: C.accent, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 10 },
  doneText: { color: 'white', fontWeight: '700' },
  modes: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 9,
  },
  modeBtnActive: { backgroundColor: C.accent },
  modeText: { fontWeight: '700', color: C.muted },
  cameraBox: { height: 240, borderRadius: 14, overflow: 'hidden', backgroundColor: '#111827' },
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
});
