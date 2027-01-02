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
  KeyboardAvoidingView,
  Modal as RNModal,
  Platform,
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
import BatchPicker from '@/components/BatchPicker';
import {
  deliveryItemsFor,
  fitToStock,
  overStock,
  packableItems,
  pickProgress,
  pickedBatches,
  pickedCount,
  type PackBatches,
  type Picks,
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
  // Quantity per line and batch, picked by a scan or by hand
  const [picks, setPicks] = useState<Picks>({});
  const [showScanner, setShowScanner] = useState(false);
  const [checkingStock, setCheckingStock] = useState(false);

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
  const deliverable =
    sell?.saleStatus === 'APPROVED' || sell?.saleStatus === 'PARTIALLY_DELIVERED';

  // The batches each line can be delivered from, with the shop's stock
  const {
    data: packBatches = {},
    error: batchesError,
    isLoading: batchesLoading,
    refetch: refetchBatches,
  } = useQuery({
    queryKey: ['packBatches', sellId],
    queryFn: () => getPackBatches(sellId!),
    enabled: !!sellId,
    // Shop stock: always the current quantity, never the app's 5 minute cache
    staleTime: 0,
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
      setPicks({});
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

  const deliveryProcessing = partialDeliveryMutation.isPending || checkingStock;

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

  const prepareDeliveryData = (): DeliveryData | null => {
    const items = deliveryItemsFor(sell?.items || [], picks);
    return items.length > 0 ? { items } : null;
  };

  const handleSubmitDelivery = async () => {
    if (!sellId || deliveryProcessing) return;
    
    const deliveryData = prepareDeliveryData();
    if (!deliveryData) {
      Alert.alert(
        'Choose the batches first',
        'Scan the batch label, or tap a batch of the item and enter the quantity.'
      );
      return;
    }

    // The stock may have changed since the batches were picked: never submit more of a batch
    // than the shop has now (the server refuses it too)
    setCheckingStock(true);
    try {
      const fresh = await reloadBatches();
      const over = overStock(sell?.items || [], fresh, picks, packBatches);
      if (over.length > 0) {
        Alert.alert(
          'Not enough stock in the shop',
          over
            .map(b => `• ${b.label}, batch ${b.batchNumber}: ${b.picked} chosen, only ${b.available} in the shop`)
            .join('\n'),
          [
            {
              text: 'Lower to shop stock',
              onPress: () => setPicks(fitToStock(sell?.items || [], fresh, picks)),
            },
            { text: 'Cancel', style: 'cancel' },
          ]
        );
        return;
      }
    } catch (error: any) {
      Alert.alert('Could not check the stock', error?.message || 'Try again.');
      return;
    } finally {
      setCheckingStock(false);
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
          {sellError?.message || 'Sale not found'}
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
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
      <ScrollView
        flex={1}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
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
          {deliverable && packableItems(sell.items).length > 0 ? (() => {
            const progress = pickProgress(sell.items || [], picks);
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
                      {sell.source === 'ECOMMERCE' ? 'Online order: choose batches' : 'Choose batches'}
                    </Text>
                    <Text color={progress.complete ? C.success : C.muted} fontSize={13}>
                      {progress.complete
                        ? 'Everything is chosen. You can submit the delivery.'
                        : `${progress.picked} of ${progress.needed} chosen. Scan a batch label, or tap a batch below.`}
                    </Text>
                  </YStack>
                </XStack>
                <Button
                  size="$4"
                  {...secondaryBtn}
                  onPress={() => setShowScanner(true)}
                  icon={<Ionicons name="scan-outline" size={18} color={C.accent} />}
                >
                  <Text color={C.text} fontWeight="700" fontSize={15}>
                    Scan (optional)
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
              const picked = pickedCount(picks, item.id);
              const complete = picked >= item.quantity;
              const canPick = deliverable && item.itemSaleStatus === 'PENDING';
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

                  {/* Chosen so far */}
                  {canPick ? (
                    <XStack justifyContent="space-between" alignItems="center">
                      <XStack alignItems="center" gap={6}>
                        <Ionicons
                          name={complete ? 'checkmark-circle' : 'cube-outline'}
                          size={16}
                          color={complete ? C.success : C.label}
                        />
                        <Text fontSize={13} color={C.label} fontWeight="600">To deliver</Text>
                      </XStack>
                      <Text
                        fontSize={13}
                        fontWeight="700"
                        color={complete ? C.success : C.label}
                      >
                        {picked}/{item.quantity}
                      </Text>
                    </XStack>
                  ) : null}

                  {/* Batches to deliver from */}
                  {canPick ? (
                    <YStack gap={8} borderTopWidth={1} borderTopColor={C.border} paddingTop={10}>
                      <Text fontSize={13} fontWeight="600" color={C.label}>
                        Batches in {item.shop?.name || 'the shop'}
                      </Text>
                      {batchesError ? (
                        <Text fontSize={12} color={C.danger}>
                          Could not load the batches. Tap Refresh below.
                        </Text>
                      ) : batchesLoading ? (
                        <Spinner size="small" color={C.accent} />
                      ) : (
                        <BatchPicker
                          item={item}
                          items={sell.items || []}
                          batches={packBatches}
                          picks={picks}
                          onPicksChange={setPicks}
                          disabled={deliveryProcessing}
                        />
                      )}
                    </YStack>
                  ) : null}

                  {/* Batches it was delivered from */}
                  {item.itemSaleStatus === 'DELIVERED' && item.batches?.length > 0 ? (
                    <Text fontSize={12} color={C.muted}>
                      Delivered from:{' '}
                      {item.batches
                        .map(b => `${b.batch?.batchNumber || 'batch'} (${b.quantity})`)
                        .join(', ')}
                    </Text>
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
                      ? 'Some items are still pending. Choose their batches, then submit.'
                      : 'Choose the batches and quantities, then submit. Less than ordered stays pending.'}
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
      </KeyboardAvoidingView>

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
                  {packableItems(sell.items)
                    .filter(item => pickedCount(picks, item.id) > 0)
                    .map(item => {
                      const subLabel = getSubProductLabel(item);
                      const picked = pickedCount(picks, item.id);
                      return (
                        <YStack key={item.id} gap={2}>
                          <XStack justifyContent="space-between" gap={8}>
                            <Text flex={1} fontSize={13} color={C.text} numberOfLines={2}>
                              {getProductName(item)}
                              {subLabel ? ` — ${subLabel}` : ''}
                            </Text>
                            <Text fontSize={13} fontWeight="700" color={C.accent}>
                              {picked}/{item.quantity}
                            </Text>
                          </XStack>
                          <Text fontSize={12} color={C.muted}>
                            {pickedBatches(item.id, packBatches, picks)
                              .map(b => `Batch ${b.batchNumber}: ${b.quantity}`)
                              .join(', ')}
                          </Text>
                        </YStack>
                      );
                    })}
                  {(() => {
                    const progress = pickProgress(sell.items || [], picks);
                    return progress.complete ? null : (
                      <Text fontSize={13} fontWeight="600" color="#92400E">
                        Partial delivery: {progress.needed - progress.picked} units stay pending
                      </Text>
                    );
                  })()}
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
      {deliverable ? (
        <ScanPackModal
          visible={showScanner}
          onClose={() => setShowScanner(false)}
          items={sell.items || []}
          batches={packBatches}
          reloadBatches={reloadBatches}
          picks={picks}
          onPicksChange={setPicks}
          orderLabel={sell.externalOrderNumber ? `Order ${sell.externalOrderNumber}` : sell.invoiceNo}
        />
      ) : null}
    </YStack>
  );
}
