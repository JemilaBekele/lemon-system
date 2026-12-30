import React, { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ScrollView,
  YStack,
  XStack,
  Text,
  Button,
  Spinner,
} from 'tamagui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Alert,
  Modal as RNModal,
  View,
  TouchableWithoutFeedback,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { SellItem, DeliveryData } from '@/(utils)/types';
import {
  getSellByIdByUser,
  partialSaleDelivery,
} from '@/(services)/api/sell';
import { formatMoney } from '@/(utils)/format';
import AppImage from '@/components/AppImage';
import SaleCorrections from '@/components/SaleCorrections';
import ScanPackModal from '@/components/ScanPackModal';
import {
  lineLabel,
  scanProgress,
  scannedBatches,
  scannedCount,
  deliveryItemsFor,
  formatExpiry,
  isFullyScanned,
  packableItems,
  type PackBatches,
  type ScanCounts,
} from '@/(utils)/packScan';
import { getPackBatches } from '@/(services)/api/barcode';

// Presentation palette (white, black text, orange accent) - same as the sales app
const C = {
  accent: '#FF6B00',
  accentTint: '#FFF7ED',
  text: '#111827',
  label: '#374151',
  muted: '#6B7280',
  placeholder: '#9CA3AF',
  border: '#E5E7EB',
  subtle: '#F9FAFB',
  danger: '#DC2626',
  success: '#166534',
};

// Light-tint pill colours for sale / item statuses
const statusPill = (status: string): { bg: string; fg: string } => {
  switch (status) {
    case 'DELIVERED': return { bg: '#DCFCE7', fg: '#166534' };
    case 'APPROVED': return { bg: '#FFF7ED', fg: '#C2410C' };
    case 'PARTIALLY_DELIVERED': return { bg: '#FEF3C7', fg: '#92400E' };
    case 'PENDING': return { bg: '#FEF3C7', fg: '#92400E' };
    case 'CANCELLED': return { bg: '#FEE2E2', fg: '#991B1B' };
    case 'NOT_APPROVED': return { bg: '#F3F4F6', fg: '#374151' };
    default: return { bg: '#F3F4F6', fg: '#374151' };
  }
};

const StatusPill = ({ status, label }: { status: string; label: string }) => {
  const { bg, fg } = statusPill(status);
  return (
    <YStack backgroundColor={bg} paddingHorizontal={10} paddingVertical={3} borderRadius={999}>
      <Text color={fg} fontSize={12} fontWeight="700">
        {label}
      </Text>
    </YStack>
  );
};

const InfoRow = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <XStack justifyContent="space-between" alignItems="center" gap="$3">
    <Text color={C.label} fontSize={14}>{label}</Text>
    {children}
  </XStack>
);

const SectionCard = ({ children, gap = 10 }: { children: React.ReactNode; gap?: number }) => (
  <YStack
    backgroundColor="white"
    borderWidth={1}
    borderColor={C.border}
    borderRadius={14}
    padding={14}
    gap={gap}
  >
    {children}
  </YStack>
);

const primaryBtn = {
  backgroundColor: C.accent,
  borderWidth: 0,
  borderRadius: 10,
  pressStyle: { backgroundColor: '$orange10' },
} as const;

const secondaryBtn = {
  backgroundColor: 'white',
  borderColor: C.border,
  borderWidth: 1,
  borderRadius: 10,
  pressStyle: { backgroundColor: C.subtle, borderColor: C.border },
} as const;

const getProductName = (item: SellItem) =>
  item.product?.name || `Product ${item.productId?.slice(-8) || 'Unknown'}`;

// "Sub name (CODE)" when the line is for a sub-product, otherwise null
const getSubProductLabel = (item?: SellItem | null): string | null => {
  const sub = item?.subProduct;
  if (!sub?.name) return null;
  return sub.subProductCode ? `${sub.name} (${sub.subProductCode})` : sub.name;
};

export default function SellDetailPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const { sellId } = useLocalSearchParams<{ sellId: string }>();
  
  // Local state
  const [refreshing, setRefreshing] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [deliverySuccess, setDeliverySuccess] = useState(false);
  // Units scanned per line and batch while packing
  const [scanCounts, setScanCounts] = useState<ScanCounts>({});
  const [showScanner, setShowScanner] = useState(false);

  // TanStack Query for fetching sell details
  const {
    data: sellData,
    isLoading: loading,
    error: sellError,
    refetch: refetchSell,
  } = useQuery({
    queryKey: ['sell', sellId],
    queryFn: () => getSellByIdByUser({
      id: sellId!,
      status: undefined,
      salesPersonName: undefined,
      customerName: undefined,
      userId: ''
    }),
    enabled: !!sellId,
  });

  const sell = sellData?.sells?.[0];
  // Every sale (online and shop) is packed by scanning every unit; the
  // server checks it too
  const scanRequired = !!sell;

  // The batches each line can be packed from; a scan picks one of them
  const {
    data: packBatches = {},
    error: batchesError,
    refetch: refetchBatches,
  } = useQuery({
    queryKey: ['packBatches', sellId],
    queryFn: () => getPackBatches(sellId!),
    enabled: !!sellId,
  });

  const reloadBatches = async (): Promise<PackBatches> => {
    const { data, error } = await refetchBatches();
    if (error) throw error;
    return data || {};
  };

  // TanStack Mutation for partial delivery
  const partialDeliveryMutation = useMutation({
    mutationFn: ({ id, deliveryData }: { id: string; deliveryData: DeliveryData }) =>
      partialSaleDelivery(id, deliveryData),
    onSuccess: () => {
      setShowConfirmModal(false);
      setDeliverySuccess(true);
      setShowSuccessModal(true);
      setScanCounts({});
    },
    onError: (error: Error) => {
      // e.g. "already delivered" / "changed by another request" / insufficient stock:
      // close the confirm modal and reload so the user sees the current state
      setShowConfirmModal(false);
      Alert.alert('Delivery Error', error.message || 'Failed to process delivery');
    },
    onSettled: () => {
      refetchSell();
      queryClient.invalidateQueries({ queryKey: ['sell', sellId] });
      queryClient.invalidateQueries({ queryKey: ['sells'] });
      queryClient.invalidateQueries({ queryKey: ['packBatches', sellId] });
    },
  });

  const deliveryProcessing = partialDeliveryMutation.isPending;

  useEffect(() => {
    if (sellError) {
      Alert.alert('Error', sellError.message);
    }
  }, [sellError]);

  useEffect(() => {
    if (deliverySuccess) {
      setShowSuccessModal(true);
    }
  }, [deliverySuccess]);

  const handleRefresh = async () => {
    if (!sellId) return;
    setRefreshing(true);
    await Promise.all([refetchSell(), refetchBatches()]);
    setRefreshing(false);
  };

  const handleGoBack = () => {
    router.back();
  };

  // Every line whose units are all scanned, with its batches
  const prepareDeliveryData = (): DeliveryData | null => {
    const items = deliveryItemsFor(sell?.items || [], packBatches, scanCounts);
    return items.length > 0 ? { items } : null;
  };

  const handleSubmitDelivery = () => {
    if (!sellId || partialDeliveryMutation.isPending) return;
    
    const deliveryData = prepareDeliveryData();
    if (!deliveryData) {
      Alert.alert(
        'Scan the items first',
        'Scan the batch label of every item you pack. The batch is filled in by the scan.',
        [
          { text: 'Scan now', onPress: () => setShowScanner(true) },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return;
    }

    const notReady = packableItems(sell?.items || [])
      .filter(item => !isFullyScanned(item, scanCounts))
      .map(item => `• ${lineLabel(item)}: ${scannedCount(scanCounts, item.id)} of ${item.quantity} scanned`);
    if (notReady.length > 0) {
      Alert.alert(
        'Some items are not fully scanned',
        `These stay pending:\n\n${notReady.join('\n')}`,
        [
          { text: 'Keep scanning', onPress: () => setShowScanner(true) },
          { text: 'Deliver the rest', onPress: () => setShowConfirmModal(true) },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return;
    }

    setShowConfirmModal(true);
  };

  const confirmDelivery = () => {
    // Guard against double taps: the backend also rejects a second delivery
    if (!sellId || partialDeliveryMutation.isPending) return;

    const deliveryData = prepareDeliveryData();
    if (!deliveryData) return;

    // The confirm modal stays open (button shows a spinner) until the
    // mutation settles; onSuccess/onError close it.
    partialDeliveryMutation.mutate({
      id: sellId,
      deliveryData,
    });
  };

  const closeConfirmModal = () => {
    if (partialDeliveryMutation.isPending) return;
    setShowConfirmModal(false);
  };


  const getStatusText = (status: string) => {
    switch (status) {
      case 'DELIVERED': return 'Delivered';
      case 'NOT_APPROVED': return 'Not Approved';
      case 'PARTIALLY_DELIVERED': return 'Partially Delivered';
      case 'APPROVED': return 'Approved';
      case 'CANCELLED': return 'Cancelled';
      default: return status;
    }
  };

  const getItemStatusText = (status: string) => {
    switch (status) {
      case 'DELIVERED': return 'Delivered';
      case 'PENDING': return 'Pending';
      default: return status;
    }
  };

  if (loading && !refreshing) {
    return (
      <YStack flex={1} justifyContent="center" alignItems="center" backgroundColor="white">
        <Spinner size="large" color={C.accent} />
        <Text marginTop="$4" color={C.muted} fontSize={15} fontWeight="500">
          Loading sale details...
        </Text>
      </YStack>
    );
  }

  if (!sell) {
    return (
      <YStack flex={1} justifyContent="center" alignItems="center" backgroundColor="white" padding={16} gap={12}>
        <YStack
          width={56}
          height={56}
          borderRadius={999}
          backgroundColor={C.accentTint}
          alignItems="center"
          justifyContent="center"
        >
          <Ionicons name="receipt-outline" size={26} color={C.accent} />
        </YStack>
        <Text fontSize={16} fontWeight="600" color={C.text} textAlign="center">
          Loading sale details...
        </Text>
        <Button {...primaryBtn} onPress={handleGoBack}>
          <Text color="white" fontWeight="700">Go Back</Text>
        </Button>
      </YStack>
    );
  }

  return (
    <YStack flex={1} backgroundColor="white">
      {/* Header */}
      <XStack
        backgroundColor="white"
        borderBottomWidth={1}
        borderBottomColor={C.border}
        padding={16}
        alignItems="center"
        gap={12}
      >
        <Button
          size="$3"
          circular
          {...secondaryBtn}
          onPress={handleGoBack}
          icon={<Ionicons name="arrow-back" size={18} color={C.text} />}
        />
        <YStack flex={1}>
          <Text color={C.text} fontSize={24} fontWeight="700">
            Sale Details
          </Text>
          <Text fontSize={13} color={C.muted} numberOfLines={1}>
            {sell.invoiceNo}
          </Text>
        </YStack>
        <StatusPill status={sell.saleStatus} label={getStatusText(sell.saleStatus)} />
      </XStack>

      {/* Content */}
      <ScrollView
        flex={1}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: 16 }}
      >
        <YStack gap={12}>
          {/* Sale Information Card */}
          <SectionCard>
            <Text color={C.text} fontSize={16} fontWeight="700">
              Sale Information
            </Text>

            <InfoRow label="Invoice Number">
              <Text color={C.text} fontWeight="600">{sell.invoiceNo}</Text>
            </InfoRow>

            <InfoRow label="Sale Date">
              <Text color={C.text} flexShrink={1} textAlign="right">
                {new Date(sell.saleDate).toLocaleDateString()} at {new Date(sell.saleDate).toLocaleTimeString()}
              </Text>
            </InfoRow>

            {sell.branch ? (
              <InfoRow label="Branch">
                <Text color={C.text}>{sell.branch.name}</Text>
              </InfoRow>
            ) : null}

            {sell.customer ? (
              <InfoRow label="Customer">
                <YStack alignItems="flex-end" flexShrink={1}>
                  <Text color={C.text} fontWeight="600">{sell.customer.name}</Text>
                  {sell.customer.phone ? (
                    <Text color={C.muted} fontSize={12}>{sell.customer.phone}</Text>
                  ) : null}
                </YStack>
              </InfoRow>
            ) : null}

            <InfoRow label="Total Products">
              <Text color={C.text}>{sell.totalProducts}</Text>
            </InfoRow>
          </SectionCard>

          {/* Scan check card (items still to pack) */}
          {scanRequired && sell.items?.some(item => item.itemSaleStatus === 'PENDING') ? (() => {
            const progress = scanProgress(sell.items || [], scanCounts);
            return (
              <SectionCard gap={10}>
                <XStack alignItems="center" gap={10}>
                  <YStack
                    width={36}
                    height={36}
                    borderRadius={999}
                    backgroundColor={progress.complete ? '#DCFCE7' : C.accentTint}
                    alignItems="center"
                    justifyContent="center"
                  >
                    <Ionicons
                      name={progress.complete ? 'checkmark-done' : 'barcode-outline'}
                      size={18}
                      color={progress.complete ? C.success : C.accent}
                    />
                  </YStack>
                  <YStack flex={1}>
                    <Text color={C.text} fontSize={16} fontWeight="700">
                      {sell.source === 'ECOMMERCE' ? 'Online order: scan to pack' : 'Scan to pack'}
                    </Text>
                    <Text color={progress.complete ? C.success : C.muted} fontSize={13}>
                      {progress.complete
                        ? 'All items scanned. You can submit the delivery.'
                        : `${progress.scanned} of ${progress.needed} items scanned. Wrong items are refused.`}
                    </Text>
                  </YStack>
                </XStack>
                <Button
                  size="$4"
                  {...primaryBtn}
                  onPress={() => setShowScanner(true)}
                  icon={<Ionicons name="scan-outline" size={18} color="white" />}
                >
                  <Text color="white" fontWeight="700" fontSize={15}>
                    {progress.scanned > 0 ? 'Continue scanning' : 'Scan items'}
                  </Text>
                </Button>
              </SectionCard>
            );
          })() : null}

          {/* Items List with Batch Management */}
          <YStack gap={10}>
            <Text color={C.text} fontSize={16} fontWeight="700">
              Order Items ({sell.items?.length || 0})
            </Text>
            {sell.items?.map((item) => {
              const pickedBatches = scannedBatches(item.id, packBatches, scanCounts);
              const scanned = scannedCount(scanCounts, item.id);
              const fullyScanned = scanned >= item.quantity;
              const firstBatch = packBatches[item.id]?.[0];
              const subLabel = getSubProductLabel(item);

              return (
                <YStack
                  key={item.id}
                  backgroundColor="white"
                  borderWidth={1}
                  borderColor={C.border}
                  borderRadius={12}
                  padding={12}
                  gap={12}
                >
                  {/* Item Header with Image */}
                  <XStack gap={12} alignItems="flex-start">
                    <AppImage path={item.subProduct?.imageUrl || item.product?.imageUrl} size={72} radius={10} zoomable title={getProductName(item)} />
                    <YStack flex={1} gap={2}>
                      <Text fontWeight="700" color={C.text} numberOfLines={2}>
                        {getProductName(item)}
                      </Text>
                      {subLabel ? (
                        <Text fontSize={12} fontWeight="600" color={C.label} numberOfLines={1}>
                          {subLabel}
                        </Text>
                      ) : null}
                      <Text fontSize={12} color={C.muted}>
                        Shop: {item.shop?.name || 'Unknown Shop'}
                      </Text>
                      <Text fontSize={12} color={C.muted}>
                        Unit: {item.unitOfMeasure?.name || item.unitOfMeasure?.symbol || 'unit'}
                      </Text>
                      <XStack justifyContent="space-between" marginTop={4}>
                        <Text fontWeight="600" color={C.text}>
                          {formatMoney(item.unitPrice)}
                        </Text>
                        <Text fontSize={12} color={C.muted}>
                          x{item.quantity || 0}
                        </Text>
                      </XStack>
                    </YStack>
                  </XStack>

                  {/* Item Status */}
                  <XStack justifyContent="space-between" alignItems="center">
                    <StatusPill
                      status={item.itemSaleStatus || 'PENDING'}
                      label={getItemStatusText(item.itemSaleStatus || 'PENDING')}
                    />
                    <Text fontWeight="700" color={C.text}>
                      {formatMoney(item.totalPrice)}
                    </Text>
                  </XStack>

                  {/* Scan check */}
                  {scanRequired && item.itemSaleStatus === 'PENDING' ? (
                    <XStack justifyContent="space-between" alignItems="center">
                      <XStack alignItems="center" gap={6}>
                        <Ionicons
                          name={fullyScanned ? 'checkmark-circle' : 'barcode-outline'}
                          size={16}
                          color={fullyScanned ? C.success : C.label}
                        />
                        <Text fontSize={13} color={C.label} fontWeight="600">Scanned</Text>
                      </XStack>
                      <Text
                        fontSize={13}
                        fontWeight="700"
                        color={fullyScanned ? C.success : C.label}
                      >
                        {scanned}/{item.quantity}
                      </Text>
                    </XStack>
                  ) : null}

                  {/* Batches, filled in by the scans */}
                  {item.itemSaleStatus === 'PENDING' ? (
                    <YStack gap={8} borderTopWidth={1} borderTopColor={C.border} paddingTop={10}>
                      {pickedBatches.length > 0 ? (
                        pickedBatches.map((batch) => (
                          <XStack
                            key={batch.batchId}
                            justifyContent="space-between"
                            alignItems="center"
                            backgroundColor={C.subtle}
                            borderWidth={1}
                            borderColor={C.border}
                            borderRadius={8}
                            paddingHorizontal={10}
                            paddingVertical={6}
                          >
                            <XStack alignItems="center" gap={6} flex={1}>
                              <Ionicons name="cube-outline" size={14} color={C.muted} />
                              <Text fontSize={12} fontWeight="600" color={C.text}>
                                Batch {batch.batchNumber}
                              </Text>
                            </XStack>
                            <Text fontSize={12} color={C.muted}>
                              {batch.quantity} units
                            </Text>
                          </XStack>
                        ))
                      ) : (
                        <Text fontSize={12} color={C.muted}>
                          {batchesError
                            ? 'Could not load the batches. Tap Refresh below.'
                            : firstBatch
                              ? `Take first: batch ${firstBatch.batchNumber} (${formatExpiry(firstBatch.expiryDate)})`
                              : 'No stock of this item in the shop'}
                        </Text>
                      )}
                    </YStack>
                  ) : null}
                </YStack>
              );
            })}
          </YStack>

          {/* Totals */}
          <SectionCard gap={8}>
            <InfoRow label="Subtotal">
              <Text color={C.text}>{formatMoney(sell.subTotal)}</Text>
            </InfoRow>
            <InfoRow label="Discount">
              <Text color={C.danger}>-{formatMoney(sell.discount)}</Text>
            </InfoRow>
            <InfoRow label="VAT">
              <Text color={C.text}>{formatMoney(sell.vat)}</Text>
            </InfoRow>
            <XStack
              justifyContent="space-between"
              alignItems="center"
              borderTopWidth={1}
              borderTopColor={C.border}
              paddingTop={10}
              marginTop={2}
            >
              <Text fontWeight="700" color={C.text} fontSize={16}>Grand Total</Text>
              <Text fontWeight="800" color={C.accent} fontSize={18}>
                {formatMoney(sell.grandTotal)}
              </Text>
            </XStack>
            {sell.NetTotal != null ? (
              <InfoRow label="Net Total">
                <Text color={C.text}>{formatMoney(sell.NetTotal)}</Text>
              </InfoRow>
            ) : null}
          </SectionCard>

          {/* Returns / extra deliveries raised on this sale */}
          {sellId ? <SaleCorrections sellId={sellId} onChanged={refetchSell} /> : null}

          {/* Delivery Action */}
          {(sell.saleStatus === 'APPROVED' || sell.saleStatus === 'PARTIALLY_DELIVERED') &&
          sell.items?.some(item => item.itemSaleStatus === 'PENDING') ? (
            <SectionCard gap={12}>
              <XStack alignItems="center" gap={10}>
                <YStack
                  width={36}
                  height={36}
                  borderRadius={999}
                  backgroundColor={C.accentTint}
                  alignItems="center"
                  justifyContent="center"
                >
                  <Ionicons name="cube-outline" size={18} color={C.accent} />
                </YStack>
                <YStack flex={1}>
                  <Text color={C.text} fontSize={16} fontWeight="700">
                    {sell.saleStatus === 'PARTIALLY_DELIVERED' ? 'Continue Delivery' : 'Ready for Delivery'}
                  </Text>
                  <Text color={C.muted} fontSize={13}>
                    {sell.saleStatus === 'PARTIALLY_DELIVERED'
                      ? 'Some items are still pending. Scan them, then submit for delivery.'
                      : 'Scan the batch label of every item, then submit for delivery.'}
                  </Text>
                </YStack>
              </XStack>
              <Button
                size="$4"
                {...primaryBtn}
                onPress={handleSubmitDelivery}
                disabled={deliveryProcessing}
                opacity={deliveryProcessing ? 0.7 : 1}
              >
                {deliveryProcessing ? (
                  <Spinner size="small" color="white" />
                ) : (
                  <Text color="white" fontWeight="700" fontSize={15}>
                    {sell.saleStatus === 'PARTIALLY_DELIVERED' ? 'Continue Delivery' : 'Submit Delivery'}
                  </Text>
                )}
              </Button>
            </SectionCard>
          ) : null}

          {/* Action Buttons */}
          <XStack gap={12} marginBottom={insets.bottom + 8}>
            <Button
              flex={1}
              {...secondaryBtn}
              onPress={handleGoBack}
            >
              <Text color={C.text} fontWeight="600">Back to List</Text>
            </Button>

            <Button
              flex={1}
              {...primaryBtn}
              onPress={handleRefresh}
              disabled={refreshing}
              icon={refreshing ? undefined : <Ionicons name="refresh" size={16} color="white" />}
            >
              {refreshing ? (
                <Spinner size="small" color="white" />
              ) : (
                <Text color="white" fontWeight="700">Refresh</Text>
              )}
            </Button>
          </XStack>
        </YStack>
      </ScrollView>

      {/* Confirmation Modal */}
      <RNModal
        visible={showConfirmModal}
        animationType="fade"
        transparent={true}
        onRequestClose={closeConfirmModal}
      >
        <TouchableWithoutFeedback onPress={closeConfirmModal}>
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.4)', padding: 16 }}>
            <TouchableWithoutFeedback>
              <YStack
                backgroundColor="white"
                borderColor={C.border}
                borderWidth={1}
                borderRadius={16}
                padding={20}
                width="100%"
                maxWidth={400}
                gap={12}
              >
                <YStack alignItems="center" gap={8}>
                  <YStack
                    width={48}
                    height={48}
                    borderRadius={999}
                    backgroundColor={C.accentTint}
                    alignItems="center"
                    justifyContent="center"
                  >
                    <Ionicons name="cube-outline" size={24} color={C.accent} />
                  </YStack>
                  <Text color={C.text} fontSize={18} fontWeight="700" textAlign="center">
                    Confirm Delivery
                  </Text>
                  <Text color={C.muted} fontSize={14} textAlign="center">
                    Are you sure you want to submit this delivery? This action cannot be undone.
                  </Text>
                </YStack>
                {/* Items included in this delivery */}
                <YStack gap={6} borderWidth={1} borderColor={C.border} borderRadius={12} padding={12}>
                  {sell.items
                    ?.filter(item => isFullyScanned(item, scanCounts))
                    .map(item => {
                      const subLabel = getSubProductLabel(item);
                      return (
                        <XStack key={item.id} justifyContent="space-between" gap={8}>
                          <Text flex={1} fontSize={13} color={C.text} numberOfLines={2}>
                            {getProductName(item)}
                            {subLabel ? ` — ${subLabel}` : ''}
                          </Text>
                          <Text fontSize={13} fontWeight="700" color={C.accent}>
                            {scannedCount(scanCounts, item.id)}/{item.quantity}
                          </Text>
                        </XStack>
                      );
                    })}
                </YStack>
                <XStack gap={12} marginTop={4}>
                  <Button
                    flex={1}
                    {...secondaryBtn}
                    onPress={closeConfirmModal}
                    disabled={deliveryProcessing}
                  >
                    <Text color={C.text} fontWeight="600">Cancel</Text>
                  </Button>
                  <Button
                    flex={1}
                    {...primaryBtn}
                    onPress={confirmDelivery}
                    disabled={deliveryProcessing}
                    opacity={deliveryProcessing ? 0.7 : 1}
                  >
                    {deliveryProcessing ? (
                      <Spinner size="small" color="white" />
                    ) : (
                      <Text color="white" fontWeight="700">Confirm</Text>
                    )}
                  </Button>
                </XStack>
              </YStack>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </RNModal>

      {/* Success Modal */}
      <RNModal
        visible={showSuccessModal}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setShowSuccessModal(false)}
      >
        <TouchableWithoutFeedback onPress={() => setShowSuccessModal(false)}>
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.4)', padding: 16 }}>
            <TouchableWithoutFeedback>
              <YStack
                backgroundColor="white"
                borderColor={C.border}
                borderWidth={1}
                borderRadius={16}
                padding={20}
                width="100%"
                maxWidth={400}
                gap={12}
                alignItems="center"
              >
                <YStack
                  width={56}
                  height={56}
                  borderRadius={999}
                  backgroundColor="#DCFCE7"
                  alignItems="center"
                  justifyContent="center"
                >
                  <Ionicons name="checkmark-circle" size={30} color={C.success} />
                </YStack>
                <Text color={C.text} fontSize={18} fontWeight="700" textAlign="center">
                  Delivery Successful
                </Text>
                <Text color={C.muted} fontSize={14} textAlign="center">
                  The delivery has been processed successfully.
                </Text>
                <Button
                  width="100%"
                  {...primaryBtn}
                  onPress={() => {
                    setShowSuccessModal(false);
                    setDeliverySuccess(false);
                  }}
                  marginTop={4}
                >
                  <Text color="white" fontWeight="700">Continue</Text>
                </Button>
              </YStack>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </RNModal>
      {scanRequired && sell ? (
        <ScanPackModal
          visible={showScanner}
          onClose={() => setShowScanner(false)}
          items={sell.items || []}
          batches={packBatches}
          reloadBatches={reloadBatches}
          counts={scanCounts}
          onCountsChange={setScanCounts}
          orderLabel={sell.externalOrderNumber ? `Order ${sell.externalOrderNumber}` : sell.invoiceNo}
        />
      ) : null}
    </YStack>
  );
}
