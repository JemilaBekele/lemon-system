/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/lib/format';
import { toast } from 'sonner';
import Image from 'next/image';
import {
  Package,
  Calendar,
  User,
  Info,
  Check,
  X,
  Loader2,
  ShoppingCart,
  Truck,
  CreditCard,
  AlertTriangle,
  Printer,
  Eye,
  Lock,
  Unlock,
  Trash2,
  XCircle
} from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import { Checkbox } from '@/components/ui/checkbox';
import { ISell, ISellItem, SaleStatus, ItemSaleStatus } from '@/models/Sell';
import {
  ISellStockCorrection,
  SellStockCorrectionStatus,
  ISellStockCorrectionItem
} from '@/models/SellStockCorrection';
import {
  getSellByIdByUser,
  getSellId,
  partialSaleDelivery
} from '@/service/Sell';
import {
  approveSellStockCorrection,
  deleteSellStockCorrection,
  getSellStockCorrectionsfilterSellId,
  rejectSellStockCorrection
} from '@/service/SellStockCorrection';
import { unlockSellById } from '@/service/Sell';
import { AlertModal } from '@/components/modal/alert-modal';
import ScanPackPanel from './ScanPackPanel';
import {
  deliveryItemsFor,
  fitToStock,
  overStock,
  pickProgress,
  pickedBatches,
  pickedCount,
  type PackBatches,
  type Picks
} from '@/lib/packScan';
import { getPackBatches } from '@/service/barcode';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog';

type SaleViewProps = {
  id?: string;
};

interface NetTotalAdjustment {
  totalAdjustment: number;
  adjustments: Array<{
    productName: string;
    batchNumber: string;
    quantity: number;
    unitPrice: number;
    adjustmentValue: number;
    type: 'increase' | 'decrease';
    reason: string;
  }>;
}

interface PrintableSaleData {
  sale: ISell;
  stockCorrections: ISellStockCorrection[];
  netTotalAdjustment: NetTotalAdjustment | null;
  printedAt: string;
}

const StoreSaleDetailPage: React.FC<SaleViewProps> = ({ id }) => {
  const [sale, setSale] = useState<ISell | null>(null);
  const [allSaleItems, setAllSaleItems] = useState<ISell | null>(null);
  const [stockCorrections, setStockCorrections] = useState<
    ISellStockCorrection[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [loadingCorrections, setLoadingCorrections] = useState(false);
  const [updating, setUpdating] = useState(false);
  // Set synchronously, so a fast second click is ignored before React re-renders
  const actionLockRef = useRef(false);
  const [unlocking, setUnlocking] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [deliveryDialog, setDeliveryDialog] = useState(false);
  const [unlockDialog, setUnlockDialog] = useState(false);

  // The batches each line can be delivered from, and the quantity picked of each
  const [packBatches, setPackBatches] = useState<PackBatches>({});
  const [picks, setPicks] = useState<Picks>({});

  // Stock correction state
  const [open, setOpen] = useState(false);
  const [selectedCorrectionId, setSelectedCorrectionId] = useState<
    string | null
  >(null);
  const [actionType, setActionType] = useState<
    'approve' | 'reject' | 'delete' | null
  >(null);

  // State for stock correction delivery
  const [stockCorrectionDelivery, setStockCorrectionDelivery] = useState<{
    [correctionId: string]: string[];
  }>({});

  // State for stock correction approve modal
  const [approveCorrectionDialog, setApproveCorrectionDialog] = useState(false);
  const [selectedCorrectionForApprove, setSelectedCorrectionForApprove] =
    useState<ISellStockCorrection | null>(null);

  const [netTotalAdjustment, setNetTotalAdjustment] =
    useState<NetTotalAdjustment | null>(null);
  const printRef = useRef<HTMLDivElement>(null);

  const BACKEND_URL =
    process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:5050';

  // Helper functions
  const normalizeImagePath = (path?: string | File) => {
    if (!path) return '/placeholder-image.jpg';
    if (typeof path !== 'string') return '/placeholder-image.jpg';

    const normalizedPath = path.replace(/\\/g, '/');
    if (normalizedPath.startsWith('http')) return normalizedPath;

    const cleanPath = normalizedPath.replace(/^\/+/, '');
    return `${BACKEND_URL}/${cleanPath}`;
  };

  const calculateNetTotalAdjustment = useCallback(
    (corrections: ISellStockCorrection[], currentSale: ISell | null) => {
      if (!currentSale || !currentSale.items || corrections.length === 0) {
        setNetTotalAdjustment(null);
        return;
      }

      const adjustments: NetTotalAdjustment['adjustments'] = [];
      let totalAdjustment = 0;

      corrections.forEach((correction) => {
        if (
          !correction.items ||
          correction.status !== SellStockCorrectionStatus.APPROVED
        ) {
          return;
        }

        correction.items.forEach((correctionItem: ISellStockCorrectionItem) => {
          const saleItem = currentSale.items?.find(
            (item) =>
              item.product?.id === correctionItem.productId &&
              item.shop?.id === correctionItem.shopId
          );

          if (saleItem && correctionItem.quantity !== 0) {
            const adjustmentValue =
              correctionItem.quantity * saleItem.unitPrice;
            const type = correctionItem.quantity > 0 ? 'decrease' : 'increase';
            const absoluteQuantity = Math.abs(correctionItem.quantity);

            const batchNumbers =
              correctionItem.batches
                ?.map((batch) => batch.batch?.batchNumber || 'Unknown Batch')
                .join(', ') || 'Unknown Batch';

            adjustments.push({
              productName: correctionItem.product?.name || 'Unknown Product',
              batchNumber: batchNumbers,
              quantity: absoluteQuantity,
              unitPrice: saleItem.unitPrice,
              adjustmentValue: Math.abs(adjustmentValue),
              type,
              reason:
                correctionItem.quantity > 0
                  ? `Items returned to stock (overstated sale)`
                  : `Items deducted from stock (understated sale)`
            });

            totalAdjustment -= adjustmentValue;
          }
        });
      });

      setNetTotalAdjustment({
        totalAdjustment,
        adjustments
      });
    },
    []
  );

  useEffect(() => {
    const fetchSaleAndCorrections = async () => {
      if (!id) return;

      setLoading(true);
      try {
        const saleData = await getSellByIdByUser(id);
        setSale(saleData);

        const allSaleData = await getSellId(id);
        setAllSaleItems(allSaleData);

        setLoadingCorrections(true);
        const corrections = await getSellStockCorrectionsfilterSellId(id);
        setStockCorrections(corrections);

        calculateNetTotalAdjustment(corrections, allSaleData);
      } catch {
        toast.error('Failed to fetch sale details');
      } finally {
        setLoading(false);
        setLoadingCorrections(false);
      }
    };

    fetchSaleAndCorrections();
  }, [id, refreshTrigger, calculateNetTotalAdjustment]);

  useEffect(() => {
    if (allSaleItems && stockCorrections.length > 0) {
      calculateNetTotalAdjustment(stockCorrections, allSaleItems);
    } else {
      setNetTotalAdjustment(null);
    }
  }, [allSaleItems, stockCorrections, calculateNetTotalAdjustment]);

  const reloadPackBatches = useCallback(async () => {
    const batches = id ? await getPackBatches(id) : {};
    setPackBatches(batches);
    return batches;
  }, [id]);

  useEffect(() => {
    reloadPackBatches().catch(() =>
      toast.error('Could not load the batches for packing')
    );
  }, [reloadPackBatches, refreshTrigger]);

  const getEditableItems = (): ISellItem[] => {
    if (!allSaleItems?.items || !sale?.items) return [];
    return allSaleItems.items.filter((item) =>
      sale.items?.some((userItem) => userItem.id === item.id)
    );
  };

  const getViewOnlyItems = (): ISellItem[] => {
    if (!allSaleItems?.items || !sale?.items) return allSaleItems?.items || [];
    return allSaleItems.items.filter(
      (item) => !sale.items?.some((userItem) => userItem.id === item.id)
    );
  };

  const handleUnlockSale = async () => {
    if (!id) return;

    setUnlocking(true);
    try {
      await unlockSellById(id);
      toast.success('Sale unlocked successfully');
      setRefreshTrigger((prev) => prev + 1);

      if (allSaleItems) {
        setAllSaleItems({
          ...allSaleItems,
          locked: false
        });
      }

      if (sale) {
        setSale({
          ...sale,
          locked: false
        });
      }
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Failed to unlock sale');
    } finally {
      setUnlocking(false);
      setUnlockDialog(false);
    }
  };

  const handlePrint = () => {
    if (!allSaleItems) return;

    const printableData: PrintableSaleData = {
      sale: allSaleItems,
      stockCorrections: stockCorrections.filter(
        (corr) => corr.status === SellStockCorrectionStatus.APPROVED
      ),
      netTotalAdjustment,
      printedAt: new Date().toLocaleString()
    };

    const printHTML = generatePrintHTML(printableData);

    const printContainer = document.createElement('div');
    printContainer.id = 'print-container-temp';
    printContainer.innerHTML = printHTML;

    document.body.appendChild(printContainer);

    const style = document.createElement('style');
    style.innerHTML = `
    @media print {
      body * {
        visibility: hidden;
      }
      #print-container-temp, #print-container-temp * {
        visibility: visible;
      }
      #print-container-temp {
        position: absolute;
        left: 0;
        top: 0;
        width: 100%;
      }
    }
  `;
    document.head.appendChild(style);

    window.print();

    setTimeout(() => {
      if (document.body.contains(printContainer)) {
        document.body.removeChild(printContainer);
      }
      document.head.removeChild(style);
    }, 100);
  };

  const generatePrintHTML = (data: PrintableSaleData) => {
    const { sale, stockCorrections, printedAt } = data;
    const netTotal = sale.NetTotal || 0;

    const combinedItemsMap = new Map();

    if (sale.items) {
      sale.items.forEach((item) => {
        const key = `${item.product?.name}-${item.shop?.name}`;
        const batchInfo =
          item.batches && item.batches.length > 0
            ? item.batches
                .map(
                  (b) =>
                    `Batch Number: ${b.batch?.batchNumber || 'N/A'} , Quantity: ${b.quantity}`
                )
                .join(', ')
            : 'N/A';

        combinedItemsMap.set(key, {
          type: 'sale',
          product: item.product?.name || 'Unknown Product',
          batch: batchInfo,
          shop: item.shop?.name || 'N/A',
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          totalPrice: item.totalPrice,
          status: item.itemSaleStatus,
          operation: 'sale',
          adjustments: [],
          finalQuantity: item.quantity
        });
      });
    }

    stockCorrections
      .filter((corr) => corr.status === SellStockCorrectionStatus.APPROVED)
      .forEach((correction) => {
        correction.items?.forEach((item: ISellStockCorrectionItem) => {
          const key = `${item.product?.name}-${item.shop?.name}`;
          const isAddition = item.quantity > 0;

          if (combinedItemsMap.has(key)) {
            const existingItem = combinedItemsMap.get(key);
            existingItem.adjustments.push({
              type: 'correction',
              quantity: item.quantity,
              operation: isAddition ? 'addition' : 'reduction',
              reason: correction.notes || 'Stock Correction',
              reference: correction.reference
            });
            existingItem.finalQuantity += item.quantity;
            existingItem.totalPrice =
              existingItem.finalQuantity * existingItem.unitPrice;
          } else {
            combinedItemsMap.set(key, {
              type: 'correction',
              product: item.product?.name || 'Unknown Product',
              batch:
                item.batches
                  ?.map(
                    (b) =>
                      `Batch Number: ${b.batch?.batchNumber || 'N/A'} , Quantity: ${b.quantity}`
                  )
                  .join(', ') || 'N/A',
              shop: item.shop?.name || 'N/A',
              quantity: item.quantity,
              unitPrice: item.unitPrice || 0,
              totalPrice: item.totalPrice || 0,
              status: 'ADJUSTMENT',
              operation: isAddition ? 'addition' : 'reduction',
              adjustments: [],
              finalQuantity: item.quantity,
              reason: correction.notes || 'Stock Correction',
              reference: correction.reference
            });
          }
        });
      });

    const combinedItems = Array.from(combinedItemsMap.values());

    return `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Sale Invoice - ${sale.invoiceNo}</title>
          <style>
            @media print {
              @page {
                margin: 0.5in;
                size: letter;
              }
              body {
                font-family: 'Arial', sans-serif;
                font-size: 12px;
                line-height: 1.4;
                color: #000;
                margin: 0;
                padding: 0;
              }
              .print-container {
                max-width: 100%;
                margin: 0 auto;
              }
              .header {
                text-align: center;
                border-bottom: 2px solid #000;
                padding-bottom: 10px;
                margin-bottom: 20px;
              }
              .company-info {
                margin-bottom: 20px;
              }
              .invoice-title {
                font-size: 24px;
                font-weight: bold;
                margin: 10px 0;
              }
              .section {
                margin-bottom: 20px;
                page-break-inside: avoid;
              }
              .section-title {
                font-size: 16px;
                font-weight: bold;
                border-bottom: 1px solid #000;
                padding-bottom: 5px;
                margin-bottom: 10px;
              }
              .grid-2 {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 20px;
                margin-bottom: 15px;
              }
              .grid-3 {
                display: grid;
                grid-template-columns: 1fr 1fr 1fr;
                gap: 15px;
              }
              table {
                width: 100%;
                border-collapse: collapse;
                margin: 10px 0;
              }
              th, td {
                border: 1px solid #000;
                padding: 6px 8px;
                text-align: left;
              }
              th {
                background-color: #f0f0f0;
                font-weight: bold;
              }
              .text-right {
                text-align: right;
              }
              .text-center {
                text-align: center;
              }
              .bold {
                font-weight: bold;
              }
              .total-row {
                background-color: #f8f8f8;
              }
              .adjustment-increase {
                color: #059669;
              }
              .adjustment-decrease {
                color: #dc2626;
              }
              .badge {
                display: inline-block;
                padding: 2px 6px;
                border-radius: 4px;
                font-size: 10px;
                font-weight: bold;
              }
              .badge-approved {
                background-color: #d1fae5;
                color: #065f46;
              }
              .badge-pending {
                background-color: #fef3c7;
                color: #92400e;
              }
              .badge-rejected {
                background-color: #fee2e2;
                color: #991b1b;
              }
              .badge-adjustment {
                background-color: #e0e7ff;
                color: #3730a3;
              }
              .badge-combined {
                background-color: #f3e8ff;
                color: #6b21a8;
              }
              .summary-box {
                border: 1px solid #000;
                padding: 15px;
                margin: 10px 0;
                background-color: #f9fafb;
              }
              .footer {
                margin-top: 30px;
                padding-top: 10px;
                border-top: 1px solid #000;
                text-align: center;
                font-size: 10px;
                color: #666;
              }
              .no-break {
                page-break-inside: avoid;
              }
              .row-sale {
                background-color: #ffffff;
              }
              .row-correction {
                background-color: #f8fafc;
              }
              .row-combined {
                background-color: #f0f9ff;
              }
              .operation-addition {
                color: #059669;
                font-weight: bold;
              }
              .operation-reduction {
                color: #dc2626;
                font-weight: bold;
              }
              .adjustment-details {
                font-size: 10px;
                color: #666;
                margin-top: 2px;
              }
            }
          </style>
        </head>
        <body>
          <div class="print-container">
            <div class="header">
              <div class="company-info">
                <h1>COMPANY NAME</h1>
                <p>Company Address • Phone: (123) 456-7890 • Email: info@company.com</p>
              </div>
              <div class="invoice-title">SALE INVOICE</div>
              <div class="grid-3">
                <div><strong>Invoice No:</strong> ${sale.invoiceNo}</div>
                <div><strong>Date:</strong> ${formatDate(sale.saleDate || sale.createdAt)}</div>
                <div><strong>Status:</strong> ${sale.saleStatus}</div>
                <div><strong>Lock Status:</strong> ${sale.locked ? 'Locked' : 'Unlocked'}</div>
              </div>
            </div>

            <div class="section">
              <div class="section-title">Sale Information</div>
              <div class="grid-2">
                <div>
                  <p><strong>Customer:</strong> ${sale.customer?.name || 'N/A'}</p>
                  <p><strong>Initiated By:</strong> ${sale.createdBy?.name || 'N/A'}</p>
                </div>
              </div>
            </div>

            <div class="section no-break">
              <div class="section-title">Sale Items with Stock Corrections</div>
              <table>
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Product</th>
                    <th>Batch</th>
                    <th>Shop</th>
                    <th class="text-right">Final Quantity</th>
                    <th class="text-right">Unit Price</th>
                    <th class="text-right">Total Price</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    combinedItems.length > 0
                      ? combinedItems
                          .map((item) => {
                            const hasAdjustments =
                              item.adjustments && item.adjustments.length > 0;
                            const rowClass = hasAdjustments
                              ? 'row-combined'
                              : item.type === 'sale'
                                ? 'row-sale'
                                : 'row-correction';
                            const badgeType = hasAdjustments
                              ? 'badge-combined'
                              : item.type === 'sale'
                                ? 'badge-approved'
                                : 'badge-adjustment';
                            const badgeText = hasAdjustments
                              ? 'COMBINED'
                              : item.type === 'sale'
                                ? 'SALE'
                                : 'ADJUSTMENT';

                            return `
                    <tr class="${rowClass}">
                      <td>
                        <span class="badge ${badgeType}">${badgeText}</span>
                        ${
                          hasAdjustments
                            ? `
                          <div class="adjustment-details">
                            ${item.adjustments
                              .map(
                                (adj: {
                                  operation: string;
                                  quantity: number;
                                }) =>
                                  `${adj.operation === 'addition' ? '+' : '-'}${Math.abs(adj.quantity)} ${adj.operation}`
                              )
                              .join(', ')}
                          </div>
                        `
                            : ''
                        }
                      </td>
                      <td>${item.product}</td>
                      <td>${item.batch}</td>
                      <td>${item.shop}</td>
                      <td class="text-right ${hasAdjustments ? 'bold' : ''}">
                        ${item.finalQuantity}
                        ${
                          hasAdjustments
                            ? `
                          <div class="adjustment-details">
                            (Base: ${item.quantity})
                          </div>
                        `
                            : ''
                        }
                      </td>
                      <td class="text-right">${item.unitPrice.toFixed(2)}</td>
                      <td class="text-right">${item.totalPrice.toFixed(2)}</td>
                      <td>
                        ${item.status}
                        ${
                          hasAdjustments
                            ? `
                          <div class="adjustment-details">
                            Adjusted
                          </div>
                        `
                            : ''
                        }
                      </td>
                    </tr>
                  `;
                          })
                          .join('')
                      : '<tr><td colspan="8" class="text-center">No items found</td></tr>'
                  }
                </tbody>
              </table>
            </div>

            <div class="section">
              <div class="grid-2">
                <div class="summary-box">
                  <h3>Original Totals</h3>
                  ${sale.discount > 0 ? `<p><strong>Discount:</strong> -${sale.discount.toFixed(2)}</p>` : ''}
                  ${sale.vat > 0 ? `<p><strong>VAT:</strong> ${sale.vat.toFixed(2)}</p>` : ''}
                  <p><strong>Net Total:</strong> ${netTotal.toFixed(2)}</p>
                </div>
              </div>
            </div>

            <div class="footer">
              <p>Printed on: ${printedAt}</p>
            </div>
          </div>
        </body>
      </html>
    `;
  };

  const itemsToDeliver = deliveryItemsFor(getEditableItems(), picks);

  // The stock may have changed since the batches were picked: never submit
  // more of a batch than the shop has now (the server refuses it too)
  const openDeliveryDialog = async () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setUpdating(true);
    try {
      const items = getEditableItems();
      const fresh = await reloadPackBatches();
      const over = overStock(items, fresh, picks, packBatches);
      if (over.length > 0) {
        setPicks(fitToStock(items, fresh, picks));
        toast.error(
          `Not enough stock in the shop: ${over
            .map(
              (b) =>
                `${b.label}, batch ${b.batchNumber}: ${b.picked} chosen, only ${b.available} left`
            )
            .join('; ')}. The quantities were lowered, please check them.`
        );
        return;
      }
      setDeliveryDialog(true);
    } catch {
      toast.error('Could not check the stock. Try again.');
    } finally {
      actionLockRef.current = false;
      setUpdating(false);
    }
  };

  const confirmDelivery = async () => {
    if (!id || itemsToDeliver.length === 0) return;

    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setUpdating(true);
    try {
      const updatedSale = await partialSaleDelivery(id, {
        items: itemsToDeliver
      });
      setSale(updatedSale);
      toast.success(`Sale delivered successfully`);
      setPicks({});
      setRefreshTrigger((prev) => prev + 1);
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Failed to deliver sale');
    } finally {
      actionLockRef.current = false;
      setUpdating(false);
      setDeliveryDialog(false);
    }
  };

  const handleCorrectionItemDelivery = (correctionId: string, itemId: string) => {
    setStockCorrectionDelivery((prev) => {
      const currentDeliveredItems = prev[correctionId] || [];
      const isAlreadyDelivered = currentDeliveredItems.includes(itemId);
      
      if (isAlreadyDelivered) {
        return {
          ...prev,
          [correctionId]: currentDeliveredItems.filter(id => id !== itemId)
        };
      } else {
        return {
          ...prev,
          [correctionId]: [...currentDeliveredItems, itemId]
        };
      }
    });
  };

  const handleApproveCorrectionWithItems = (correction: ISellStockCorrection) => {
    setSelectedCorrectionForApprove(correction);
    setApproveCorrectionDialog(true);
  };

  const confirmApproveCorrection = async () => {
    if (!selectedCorrectionForApprove) return;

    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setUpdating(true);
    try {
      const deliveredItemIds = stockCorrectionDelivery[selectedCorrectionForApprove.id] || [];
      
      await approveSellStockCorrection(
        selectedCorrectionForApprove.id,
        deliveredItemIds
      );
      
      toast.success('Stock correction approved successfully');
      setRefreshTrigger((prev) => prev + 1);
      
      const { [selectedCorrectionForApprove.id]: _, ...rest } = stockCorrectionDelivery;
      setStockCorrectionDelivery(rest);
    } catch (error: any) {
      toast.error(
        error.response?.data?.message ||
          'Failed to approve stock correction'
      );
    } finally {
      actionLockRef.current = false;
      setUpdating(false);
      setApproveCorrectionDialog(false);
      setSelectedCorrectionForApprove(null);
    }
  };

  const onConfirm = async () => {
    if (!id && !selectedCorrectionId && actionType !== 'delete') return;

    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setUpdating(true);
    try {
      if (actionType === 'approve' && selectedCorrectionId) {
        await approveSellStockCorrection(selectedCorrectionId, []);
        toast.success('Stock correction approved successfully');
      } else if (actionType === 'reject' && selectedCorrectionId) {
        await rejectSellStockCorrection(selectedCorrectionId);
        toast.success('Stock correction rejected successfully');
      } else if (actionType === 'delete' && selectedCorrectionId) {
        await deleteSellStockCorrection(selectedCorrectionId);
        toast.success('Stock correction deleted successfully');
      }
      setRefreshTrigger((prev) => prev + 1);
    } catch (error: any) {
      toast.error(
        error.response?.data?.message ||
          `Failed to ${actionType} stock correction`
      );
    } finally {
      actionLockRef.current = false;
      setUpdating(false);
      setOpen(false);
      setActionType(null);
      setSelectedCorrectionId(null);
    }
  };

  const getAssignedBatches = (itemId: string) =>
    pickedBatches(itemId, packBatches, picks);

  const getProductName = (item: ISellItem): string => {
    return item.product?.name || 'Unknown Product';
  };

  if (loading) {
    return (
      <div className='flex h-screen items-center justify-center'>
        <Loader2 className='mr-2 h-8 w-8 animate-spin' />
        <p>Loading sale details...</p>
      </div>
    );
  }

  if (!allSaleItems) {
    return (
      <div className='flex h-screen items-center justify-center'>
        <p>Sale not found</p>
      </div>
    );
  }

  const isImmutable = [SaleStatus.DELIVERED, SaleStatus.CANCELLED].includes(
    allSaleItems.saleStatus
  );
  const editableItems = getEditableItems();
  const viewOnlyItems = getViewOnlyItems();
  const hasUndeliveredItems = editableItems.some(
    (item) => item.itemSaleStatus !== ItemSaleStatus.DELIVERED
  );
  const undeliveredItemsCount =
    editableItems.filter(
      (item) => item.itemSaleStatus !== ItemSaleStatus.DELIVERED
    ).length || 0;

  const isDeliverable = [
    SaleStatus.APPROVED,
    SaleStatus.PARTIALLY_DELIVERED
  ].includes(allSaleItems.saleStatus);
  const progress = pickProgress(editableItems, picks);

  const getStatusVariant = (
    status: SaleStatus
  ): 'default' | 'destructive' | 'outline' | 'secondary' => {
    switch (status) {
      case SaleStatus.APPROVED:
      case SaleStatus.PARTIALLY_DELIVERED:
        return 'secondary';
      case SaleStatus.CANCELLED:
        return 'destructive';
      case SaleStatus.DELIVERED:
        return 'outline';
      default:
        return 'default';
    }
  };

  const getItemStatusVariant = (
    itemStatus: ItemSaleStatus
  ): 'default' | 'destructive' | 'outline' | 'secondary' => {
    switch (itemStatus) {
      case ItemSaleStatus.DELIVERED:
        return 'default';
      case ItemSaleStatus.PENDING:
        return 'destructive';
      default:
        return 'secondary';
    }
  };

  const grandTotal = allSaleItems.grandTotal || 0;
  const netTotal = allSaleItems.NetTotal || 0;
  const isSaleLocked = allSaleItems.locked === true;

  return (
    <div className='container mx-auto space-y-6 p-4 md:p-8'>
      <div ref={printRef} className='hidden' />

      <AlertDialog open={unlockDialog} onOpenChange={setUnlockDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unlock Sale</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to unlock this sale?
              <br />
              <br />
              <strong>Invoice No:</strong> {allSaleItems.invoiceNo}
              <br />
              <strong>Sale Date:</strong>{' '}
              {formatDate(allSaleItems.saleDate || allSaleItems.createdAt)}
              <br />
              <strong>Current Status:</strong> {allSaleItems.saleStatus}
              <br />
              <br />
              Once unlocked, you will be able to make modifications to this
              sale.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={unlocking}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleUnlockSale}
              disabled={unlocking}
              className='bg-green-600 hover:bg-green-700'
            >
              {unlocking ? (
                <>
                  <Loader2 className='mr-2 h-4 w-4 animate-spin' />
                  Unlocking...
                </>
              ) : (
                <>
                  <Unlock className='mr-2 h-4 w-4' />
                  Yes, Unlock Sale
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={approveCorrectionDialog} onOpenChange={setApproveCorrectionDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Approve Stock Correction</AlertDialogTitle>
            <AlertDialogDescription>
              {selectedCorrectionForApprove && (
                <>
                  <p>Select which items have been delivered for correction:</p>
                  <div className='mt-4 max-h-60 overflow-y-auto'>
                    {selectedCorrectionForApprove.items?.map((item) => {
                      const isDelivered = stockCorrectionDelivery[selectedCorrectionForApprove.id]?.includes(item.id);
                      const isAddition = item.quantity > 0;
                      
                      return (
                        <div
                          key={item.id}
                          className={`flex items-center justify-between p-2 rounded mb-2 ${isDelivered ? 'bg-green-50 border border-green-200' : 'bg-gray-50'}`}
                        >
                          <div className='flex items-center gap-3'>
                            <Checkbox
                              checked={isDelivered}
                              onCheckedChange={() => handleCorrectionItemDelivery(selectedCorrectionForApprove.id, item.id)}
                            />
                            <div>
                              <p className='font-medium'>{item.product?.name}</p>
                              <p className='text-sm text-gray-600'>
                                {isAddition ? '+' : ''}{item.quantity} units • {item.shop?.name}
                              </p>
                            </div>
                          </div>
                          <Badge variant={isAddition ? 'default' : 'destructive'}>
                            {isAddition ? 'Addition' : 'Reduction'}
                          </Badge>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmApproveCorrection}
              disabled={updating}
              className='bg-green-600 hover:bg-green-700'
            >
              {updating ? (
                <>
                  <Loader2 className='mr-2 h-4 w-4 animate-spin' />
                  Approving...
                </>
              ) : (
                <>
                  <Check className='mr-2 h-4 w-4' />
                  Approve Selected Items
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className='flex justify-between gap-2'>
        <div>
          <Button
            onClick={() => setUnlockDialog(true)}
            variant='destructive'
            className='flex items-center gap-2'
            disabled={unlocking}
          >
            {unlocking ? (
              <Loader2 className='h-4 w-4 animate-spin' />
            ) : (
              <Lock className='h-4 w-4' />
            )}
            Click to Unlock/Lock
          </Button>
        </div>
        <div className='flex gap-2'>
          <Button
            onClick={handlePrint}
            variant='outline'
            className='flex items-center gap-2'
          >
            <Printer className='h-4 w-4' />
            Print Invoice
          </Button>
        </div>
      </div>

      <AlertModal
        isOpen={open}
        onClose={() => setOpen(false)}
        onConfirm={onConfirm}
        loading={updating}
        title={
          actionType === 'approve'
            ? 'Approve Correction'
            : actionType === 'reject'
              ? 'Reject Correction'
              : 'Delete Correction'
        }
        description={
          actionType === 'approve'
            ? 'Are you sure you want to approve this stock correction?'
            : actionType === 'reject'
              ? 'Are you sure you want to reject this stock correction?'
              : 'Are you sure you want to delete this stock correction?'
        }
      />

      <AlertDialog open={deliveryDialog} onOpenChange={setDeliveryDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Confirm Delivery
            </AlertDialogTitle>
            <AlertDialogDescription>
              {`Are you sure you want to deliver ${itemsToDeliver.length} item(s)? This action cannot be undone.`}

              {itemsToDeliver.length > 0 && (
                <div className='bg-muted mt-4 rounded p-3'>
                  <p className='mb-2 font-medium'>Items to be delivered:</p>
                  {itemsToDeliver.map(({ itemId }) => {
                    const item = editableItems.find((i) => i.id === itemId);
                    const assignments = getAssignedBatches(itemId);
                    return (
                      <div key={itemId} className='text-sm'>
                        <p className='font-medium'>
                          {item?.product?.name}
                          {item?.subProduct?.name
                            ? ` (${item.subProduct.name})`
                            : ''}
                          : {pickedCount(picks, itemId)} of {item?.quantity}
                        </p>
                        <p className='text-muted-foreground'>
                          {assignments
                            .map((a) => `${a.batchNumber}: ${a.quantity}`)
                            .join(', ')}
                        </p>
                      </div>
                    );
                  })}
                  {!progress.complete && (
                    <p className='mt-2 text-sm font-semibold text-amber-700 dark:text-amber-400'>
                      Partial delivery: {progress.needed - progress.picked}{' '}
                      units stay pending
                    </p>
                  )}
                </div>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelivery} disabled={updating}>
              {updating ? (
                <Loader2 className='mr-2 h-4 w-4 animate-spin' />
              ) : null}
              Confirm Delivery
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Card className='shadow-lg'>
        <CardHeader>
          <CardTitle className='flex items-center gap-2 text-2xl font-bold'>
            <ShoppingCart className='text-primary' />
            Sale {allSaleItems.invoiceNo}
            <Badge
              variant={getStatusVariant(allSaleItems.saleStatus)}
              className='ml-2'
            >
              {allSaleItems.saleStatus === SaleStatus.DELIVERED ? (
                <>
                  <Check className='mr-1 h-3 w-3' /> {allSaleItems.saleStatus}
                </>
              ) : allSaleItems.saleStatus === SaleStatus.CANCELLED ? (
                <>
                  <X className='mr-1 h-3 w-3' /> {allSaleItems.saleStatus}
                </>
              ) : allSaleItems.saleStatus === SaleStatus.PARTIALLY_DELIVERED ? (
                <>
                  <Truck className='mr-1 h-3 w-3' /> {allSaleItems.saleStatus}
                </>
              ) : (
                <>{allSaleItems.saleStatus}</>
              )}
            </Badge>
            {isSaleLocked && (
              <Badge
                variant='destructive'
                className='ml-2 flex items-center gap-1'
              >
                <Lock className='h-3 w-3' />
                Locked
              </Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className='space-y-6'>
          <div className='grid grid-cols-1 gap-6 md:grid-cols-2'>
            <div className='space-y-4'>
              <h3 className='flex items-center gap-2 text-lg font-semibold'>
                <Info className='text-primary h-5 w-5' />
                Sale Information
              </h3>
              <div className='space-y-2'>
                <div className='flex items-center gap-2'>
                  <ShoppingCart className='text-muted-foreground h-4 w-4' />
                  <p>
                    <span className='font-medium'>Invoice No:</span>{' '}
                    {allSaleItems?.invoiceNo}
                  </p>
                </div>
                <div className='flex items-center gap-2'>
                  {isSaleLocked ? (
                    <Lock className='h-4 w-4 text-red-600' />
                  ) : (
                    <Unlock className='h-4 w-4 text-green-600' />
                  )}
                  <p>
                    <span className='font-medium'>Status:</span>{' '}
                    {isSaleLocked ? 'Locked' : 'Unlocked'}
                  </p>
                </div>
                {allSaleItems.branch && (
                  <div className='flex items-center gap-2'>
                    <Package className='text-muted-foreground h-4 w-4' />
                    <p>
                      <span className='font-medium'>Branch:</span>{' '}
                      {allSaleItems?.branch?.name}
                    </p>
                  </div>
                )}
                {allSaleItems.customer && (
                  <div className='flex items-center gap-2'>
                    <User className='text-muted-foreground h-4 w-4' />
                    <p>
                      <span className='font-medium'>Customer:</span>{' '}
                      {allSaleItems?.customer?.name}
                    </p>
                  </div>
                )}
                {allSaleItems.createdBy && (
                  <div className='flex items-center gap-2'>
                    <User className='text-muted-foreground h-4 w-4' />
                    <p>
                      <span className='font-medium'>Created By:</span>{' '}
                      {allSaleItems?.createdBy?.name}
                    </p>
                  </div>
                )}
                {allSaleItems.updatedBy && (
                  <div className='flex items-center gap-2'>
                    <User className='text-muted-foreground h-4 w-4' />
                    <p>
                      <span className='font-medium'>Last Updated By:</span>{' '}
                      {allSaleItems?.updatedBy?.name}
                    </p>
                    <span className='font-medium'>Last Updated At:</span>{' '}
                    {formatDate(allSaleItems.updatedAt)}
                  </div>
                )}
              </div>
            </div>

            <div className='space-y-4'>
              <h3 className='flex items-center gap-2 text-lg font-semibold'>
                <CreditCard className='text-primary h-5 w-5' />
                Financial Details
              </h3>
              <div className='space-y-2'>
                <div>
                  {allSaleItems.subTotal > 0 && (
                    <div>
                      <p className='font-medium'>Sub Total:</p>
                      <p className='text-muted-foreground'>
                        {(allSaleItems.subTotal || 0).toFixed(2)}
                      </p>
                    </div>
                  )}
                  {allSaleItems.discount > 0 && (
                    <div>
                      <p className='font-medium'>Discount:</p>
                      <p className='text-muted-foreground'>
                        -{(allSaleItems.discount || 0).toFixed(2)}
                      </p>
                    </div>
                  )}
                </div>
                <div>
                  <p className='font-medium'>Total:</p>
                  <p className='text-muted-foreground font-bold'>
                    {grandTotal.toFixed(2)}
                  </p>
                </div>
                <div>
                  <p className='font-medium'>Net Total:</p>
                  <p className='text-muted-foreground font-bold'>
                    {netTotal.toFixed(2)}
                  </p>
                </div>

                <div className='flex items-center gap-2'>
                  <Calendar className='text-muted-foreground h-4 w-4' />
                  <p>
                    <span className='font-medium'>Sale Date:</span>{' '}
                    {formatDate(
                      allSaleItems.saleDate || allSaleItems.createdAt
                    )}
                  </p>
                </div>
                <div className='flex items-center gap-2'>
                  <Package className='text-muted-foreground h-4 w-4' />
                  <p>
                    <span className='font-medium'>Total Items:</span>{' '}
                    {allSaleItems.totalProducts}
                  </p>
                </div>
                {hasUndeliveredItems && (
                  <div className='flex items-center gap-2'>
                    <Truck className='h-4 w-4 text-amber-500' />
                    <p className='font-medium text-amber-600'>
                      Undelivered Items (Your Shop): {undeliveredItemsCount}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {allSaleItems.items && allSaleItems.items.length > 0 ? (
            <div className='space-y-6'>
              {isDeliverable && hasUndeliveredItems && (
                  <ScanPackPanel
                    items={editableItems}
                    batches={packBatches}
                    reloadBatches={reloadPackBatches}
                    picks={picks}
                    onPicksChange={setPicks}
                    disabled={updating}
                  />
                )}
              {isDeliverable && itemsToDeliver.length > 0 && (
                <Card className='border-green-200 bg-green-50 shadow-lg dark:border-green-900 dark:bg-green-950'>
                  <CardHeader className='pb-3'>
                    <CardTitle className='flex items-center gap-2 text-xl font-bold text-green-800 dark:text-green-300'>
                      <Truck className='h-5 w-5' />
                      Deliver Chosen Items
                    </CardTitle>
                  </CardHeader>

                  <CardContent className='space-y-4'>
                    <div className='flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center'>
                      <div className='space-y-2'>
                        <p className='font-medium text-green-700 dark:text-green-400'>
                          {progress.picked} of {progress.needed} units chosen
                        </p>

                        {!progress.complete && (
                          <div className='flex items-center gap-2 text-sm text-amber-600 dark:text-amber-400'>
                            <AlertTriangle className='h-4 w-4' />
                            <span>
                              Partial delivery:{' '}
                              {progress.needed - progress.picked} units stay
                              pending
                            </span>
                          </div>
                        )}
                      </div>

                      <div className='flex flex-col gap-2 sm:flex-row'>
                        <Button
                          onClick={openDeliveryDialog}
                          disabled={updating}
                          variant='default'
                          className='bg-green-600 hover:bg-green-700 dark:bg-green-700 dark:hover:bg-green-800'
                          size='xxl'
                        >
                          <Truck className='mr-2 h-10 w-5' />
                          Deliver ({progress.picked} units)
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}

              {editableItems.length > 0 && (
                <div className='space-y-4'>
                  <div className='flex items-center justify-between'>
                    <h3 className='flex items-center gap-2 text-lg font-semibold'>
                      <Truck className='h-5 w-5 text-green-600' />
                      Your Shop Items - Ready for Delivery
                    </h3>
                    {progress.picked > 0 && (
                      <Button
                        variant='destructive'
                        size='sm'
                        onClick={() => setPicks({})}
                        disabled={updating}
                      >
                        <Trash2 className='mr-1 h-3 w-3' />
                        Clear all
                      </Button>
                    )}
                  </div>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Product</TableHead>
                        <TableHead className='whitespace-nowrap text-xs md:text-sm'>SubProduct</TableHead>
                        <TableHead>Batch</TableHead>
                        <TableHead>Shop</TableHead>
                        <TableHead>Unit</TableHead>
                        <TableHead>Quantity</TableHead>
                        <TableHead>Unit Price</TableHead>
                        <TableHead>Total Price</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {editableItems.map((item: ISellItem) => {
                        const assignedBatches = getAssignedBatches(item.id);
                        const totalAssigned = pickedCount(picks, item.id);
                        const isFullyAssigned = totalAssigned === item.quantity;

                        const existingBatches = item.batches ?? [];
                        const hasExistingBatches = existingBatches.length > 0;
                        const existingBatchTotal = hasExistingBatches
                          ? existingBatches.reduce(
                              (sum, batch) => sum + (batch?.quantity || 0),
                              0
                            )
                          : 0;
                        const isExistingFullyAssigned =
                          existingBatchTotal === item.quantity;

                        return (
                          <TableRow
                            key={item.id}
                            className='bg-green-50 dark:bg-green-950/40'
                          >
                            <TableCell className='font-medium'>
                              {getProductName(item)}
                            </TableCell>
                            <TableCell className='font-medium'>
                              {item?.subProduct?.name || ''}
                            </TableCell>
                            <TableCell>
                              <div className='space-y-1'>
                                {hasExistingBatches ? (
                                  <>
                                    {existingBatches.map((batchItem) => (
                                      <div
                                        key={batchItem.id}
                                        className='flex items-center gap-2 text-sm'
                                      >
                                        <Badge
                                          variant='outline'
                                          className='text-xs'
                                        >
                                          {batchItem.batch?.batchNumber ||
                                            'Unknown Batch'}
                                        </Badge>

                                        <span className='text-muted-foreground'>
                                          {batchItem.quantity} quantity
                                        </span>
                                      </div>
                                    ))}
                                    <div
                                      className={`text-xs ${
                                        isExistingFullyAssigned
                                          ? 'text-green-600 dark:text-green-400'
                                          : 'text-amber-600 dark:text-amber-400'
                                      } `}
                                    >
                                      {existingBatchTotal}/{item.quantity}{' '}
                                      assigned
                                    </div>
                                  </>
                                ) : assignedBatches.length > 0 ? (
                                  <>
                                    {assignedBatches.map((batch, index) => (
                                      <div
                                        key={index}
                                        className='flex items-center gap-2 text-sm'
                                      >
                                        <Badge
                                          variant='outline'
                                          className='text-xs'
                                        >
                                          {batch.batchNumber}
                                        </Badge>

                                        <span className='text-muted-foreground'>
                                          {batch.quantity} units
                                        </span>
                                      </div>
                                    ))}
                                    <div
                                      className={`text-xs ${
                                        isFullyAssigned
                                          ? 'text-green-600 dark:text-green-400'
                                          : 'text-amber-600 dark:text-amber-400'
                                      } `}
                                    >
                                      {totalAssigned}/{item.quantity} chosen
                                    </div>
                                  </>
                                ) : (
                                  <span className='text-muted-foreground text-sm'>
                                    Not chosen yet
                                  </span>
                                )}
                                {assignedBatches.length > 0 && (
                                  <Button
                                    size='sm'
                                    variant='ghost'
                                    className='mt-1 h-6 px-2 text-xs text-red-600 hover:text-red-700 hover:bg-red-50'
                                    onClick={() => setPicks((prev) => ({ ...prev, [item.id]: {} }))}
                                    disabled={updating}
                                  >
                                    <Trash2 className='mr-1 h-3 w-3' />
                                    Clear
                                  </Button>
                                )}
                              </div>
                            </TableCell>

                            <TableCell>
                              {item.shop?.name || 'Unknown Shop'}
                            </TableCell>
                            <TableCell>
                              {item.unitOfMeasure?.name || 'Unknown Unit'}
                            </TableCell>
                            <TableCell>{item.quantity}</TableCell>
                            <TableCell>{item.unitPrice.toFixed(2)}</TableCell>
                            <TableCell>{item.totalPrice.toFixed(2)}</TableCell>

                            <TableCell>
                              <Badge
                                variant={getItemStatusVariant(
                                  item.itemSaleStatus
                                )}
                              >
                                {item.itemSaleStatus}
                              </Badge>
                            </TableCell>

                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}

              {viewOnlyItems.length > 0 && (
                <div className='space-y-4'>
                  <h3 className='flex items-center gap-2 text-lg font-semibold'>
                    <Eye className='h-5 w-5 text-blue-600' />
                    Other Shop Items - View Only
                  </h3>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Product</TableHead>
                        <TableHead>Batch Assignment</TableHead>
                        <TableHead>Shop</TableHead>
                        <TableHead>Unit</TableHead>
                        <TableHead>Quantity</TableHead>
                        <TableHead>Unit Price</TableHead>
                        <TableHead>Total Price</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Access</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {viewOnlyItems.map((item: ISellItem) => {
                        const existingBatches = item.batches ?? [];
                        const hasExistingBatches = existingBatches.length > 0;

                        return (
                          <TableRow
                            key={item.id}
                            className='bg-blue-50 dark:bg-blue-950/40'
                          >
                            <TableCell className='font-medium'>
                              {getProductName(item)}
                            </TableCell>

                            <TableCell>
                              {hasExistingBatches ? (
                                <div className='space-y-1'>
                                  {existingBatches.map((batchItem) => (
                                    <div
                                      key={batchItem.id}
                                      className='flex items-center gap-2 text-sm'
                                    >
                                      <Badge
                                        variant='outline'
                                        className='text-xs'
                                      >
                                        {batchItem.batch?.batchNumber ||
                                          'Unknown Batch'}
                                      </Badge>
                                      <span className='text-muted-foreground'>
                                        {batchItem.quantity} quantity
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <span className='text-muted-foreground text-sm'>
                                  Not assigned
                                </span>
                              )}
                            </TableCell>

                            <TableCell>
                              {item.shop?.name || 'Unknown Shop'}
                            </TableCell>
                            <TableCell>
                              {item.unitOfMeasure?.name || 'Unknown Unit'}
                            </TableCell>

                            <TableCell>{item.quantity}</TableCell>
                            <TableCell>{item.unitPrice.toFixed(2)}</TableCell>
                            <TableCell>{item.totalPrice.toFixed(2)}</TableCell>

                            <TableCell>
                              <Badge
                                variant={getItemStatusVariant(
                                  item.itemSaleStatus
                                )}
                              >
                                {item.itemSaleStatus}
                              </Badge>
                            </TableCell>

                            <TableCell>
                              <Badge
                                variant='outline'
                                className='text-blue-700 dark:text-blue-300'
                              >
                                View Only
                              </Badge>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          ) : (
            <div className='text-muted-foreground py-4 text-center'>
              No items found in this sale
            </div>
          )}

          <Card className='shadow-lg'>
            <CardHeader className='flex flex-row items-center justify-between'>
              <CardTitle className='flex items-center gap-2 text-xl font-bold'>
                <AlertTriangle className='text-amber-500' />
                Stock Corrections
                {stockCorrections.length > 0 && (
                  <Badge variant='secondary' className='ml-2'>
                    {stockCorrections.length}
                  </Badge>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {loadingCorrections ? (
                <div className='flex items-center justify-center py-4'>
                  <Loader2 className='mr-2 h-6 w-6 animate-spin' />
                  <p>Loading stock corrections...</p>
                </div>
              ) : stockCorrections.length === 0 ? (
                <div className='text-muted-foreground py-6 text-center'>
                  <p>No stock corrections found for this sale</p>
                </div>
              ) : (
                <div className='space-y-4'>
                  {stockCorrections.map((correction) => (
                    <Card
                      key={correction.id}
                      className='border-l-4 border-l-amber-500'
                    >
                      <CardContent className='pt-4'>
                        <div className='mb-4 flex items-start justify-between'>
                          <div>
                            <div className='mt-2 flex flex-wrap gap-4'>
                              <Badge
                                variant={
                                  correction.status ===
                                  SellStockCorrectionStatus.APPROVED
                                    ? 'default'
                                    : correction.status ===
                                        SellStockCorrectionStatus.REJECTED
                                      ? 'destructive'
                                      : 'secondary'
                                }
                                className='capitalize'
                              >
                                Status: {correction.status.toLowerCase()}
                              </Badge>
                            </div>
                          </div>
                          <div className='flex gap-2'>
                            {(correction.status === SellStockCorrectionStatus.PENDING || 
                              correction.status === SellStockCorrectionStatus.PARTIAL) && (
                              <>
                                <Button
                                  variant='default'
                                  size='sm'
                                  onClick={() => handleApproveCorrectionWithItems(correction)}
                                  disabled={updating}
                                >
                                  <Truck className='mr-2 h-4 w-4' />
                                  Approve with Delivery
                                </Button>
                                {/* Only a pending correction can be rejected; a partial one already moved stock */}
                                {correction.status === SellStockCorrectionStatus.PENDING && (
                                  <Button
                                    variant='destructive'
                                    size='sm'
                                    onClick={() => {
                                      setSelectedCorrectionId(correction.id);
                                      setActionType('reject');
                                      setOpen(true);
                                    }}
                                    disabled={updating}
                                  >
                                    <XCircle className='mr-2 h-4 w-4' />
                                    Reject
                                  </Button>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        <div className='mb-4 grid grid-cols-1 gap-4 md:grid-cols-2'>
                          <div>
                            <p className='text-muted-foreground text-sm'>
                              <span className='font-medium'>Created:</span>{' '}
                              {formatDate(correction.createdAt)}
                              {correction.createdBy &&
                                ` by ${correction.createdBy.name}`}
                            </p>
                          </div>
                          {correction.reference && (
                            <div>
                              <p className='text-muted-foreground text-sm'>
                                <span className='font-medium'>Reference:</span>{' '}
                                {correction.reference}
                              </p>
                            </div>
                          )}
                        </div>

                        {correction.notes && (
                          <div className='bg-muted mb-4 rounded-md p-3'>
                            <p className='text-sm font-medium'>Notes:</p>
                            <p className='text-muted-foreground text-sm'>
                              {correction.notes}
                            </p>
                          </div>
                        )}

                        <div className='mt-4'>
                          <h5 className='mb-3 font-medium'>
                            Correction Items:
                          </h5>
                          <div className='overflow-hidden rounded-lg border'>
                            <Table>
                              <TableHeader>
                                <TableRow>
                                  <TableHead className='w-50'>
                                    Product
                                  </TableHead>
                                                                                                  <TableHead className='w-50'>SubProduct</TableHead>
                                  
                                  <TableHead className='w-30'>
                                    Batch
                                  </TableHead>
                                  <TableHead className='w-30'>
                                    Shop
                                  </TableHead>
                                  <TableHead className='w-25 text-right'>
                                    Unit Price
                                  </TableHead>
                                  <TableHead className='w-35 text-center'>
                                    Adjustment Qty
                                  </TableHead>
                                  <TableHead className='w-25 text-right'>
                                    Total Price
                                  </TableHead>
                                  <TableHead className='w-20'>
                                    Unit
                                  </TableHead>
                                  <TableHead className='w-25'>
                                    Type
                                  </TableHead>
                                  <TableHead className='w-20'>
                                    Status
                                  </TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {correction.items &&
                                  correction.items.map(
                                    (item: ISellStockCorrectionItem, index) => {
                                      const isAddition = item.quantity > 0;
                                      const isDelivered = stockCorrectionDelivery[correction.id]?.includes(item.id);

                                      const batchInfo =
                                        item.batches && item.batches.length > 0
                                          ? item.batches
                                              .map(
                                                (b) =>
                                                  `Batch Number: ${b.batch?.batchNumber || 'N/A'} , Quantity: ${b.quantity}`
                                              )
                                              .join(', ')
                                          : 'N/A';

                                      return (
                                        <TableRow key={index}>
                                          <TableCell className='font-medium'>
                                            <div>
                                              <div>
                                                {item.product?.name ||
                                                  'Unknown Product'}
                                              </div>
                                              <div className='text-muted-foreground text-xs'>
                                                {item.product?.productCode ||
                                                  'No code'}
                                              </div>
                                            </div>
                                          </TableCell>
                                                                <TableCell className='font-medium'>
                                                                                                                                                           {item?.subProduct?.name || ''}
                                                                                                                                                         
                                                                                                                                                       </TableCell>
                                          <TableCell>{batchInfo}</TableCell>
                                          <TableCell>
                                            <div>
                                              <div>
                                                {item.shop?.name ||
                                                  'Unknown Shop'}
                                              </div>
                                              <div className='text-muted-foreground text-xs'>
                                                {isAddition
                                                  ? '➕ Stock added'
                                                  : '➖ Stock reduced'}
                                              </div>
                                            </div>
                                          </TableCell>
                                          <TableCell className='text-right'>
                                            {(item.unitPrice || 0).toFixed(2)}
                                          </TableCell>
                                          <TableCell className='text-center'>
                                            <Badge
                                              variant={
                                                isAddition
                                                  ? 'default'
                                                  : 'destructive'
                                              }
                                              className={
                                                isAddition ? 'bg-green-600' : ''
                                              }
                                            >
                                              {isAddition ? '+' : ''}
                                              {item.quantity}
                                            </Badge>
                                          </TableCell>
                                          <TableCell className='text-right font-medium'>
                                            {(item.totalPrice || 0).toFixed(2)}
                                          </TableCell>
                                          <TableCell>
                                            {item.unitOfMeasure?.name || 'N/A'}
                                          </TableCell>
                                          <TableCell>
                                            <Badge
                                              variant='outline'
                                              className={
                                                isAddition
                                                  ? 'border-green-600 text-green-600'
                                                  : 'border-red-600 text-red-600'
                                              }
                                            >
                                              {isAddition
                                                ? 'Addition'
                                                : 'Reduction'}
                                            </Badge>
                                          </TableCell>
                                          <TableCell>
                                            {(correction.status === SellStockCorrectionStatus.PENDING || 
                                              correction.status === SellStockCorrectionStatus.PARTIAL) && 
                                              item.itemSaleStatus !== 'DELIVERED' ? (
                                              <Checkbox
                                                checked={isDelivered}
                                                onCheckedChange={() => handleCorrectionItemDelivery(correction.id, item.id)}
                                                disabled={updating}
                                              />
                                            ) : item.itemSaleStatus === 'DELIVERED' ? (
                                              <Badge
                                                variant="default"
                                                className='capitalize bg-green-600 hover:bg-green-700'
                                              >
                                                Approved
                                              </Badge>
                                            ) : item.itemSaleStatus ? (
                                              <Badge
                                                variant="secondary"
                                                className='capitalize'
                                              >
                                                {item.itemSaleStatus.toLowerCase()}
                                              </Badge>
                                            ) : null}
                                          </TableCell>
                                        </TableRow>
                                      );
                                    }
                                  )}
                              </TableBody>
                            </Table>
                          </div>

                          {correction.items && correction.items.length > 0 && (
                            <div className='mt-4 space-y-2'>
                              <div className='flex items-center justify-between rounded-lg bg-gray-50 p-3 dark:bg-gray-800'>
                                <div>
                                  <span className='font-medium'>
                                    Items Count:{' '}
                                  </span>
                                  <span className='text-muted-foreground'>
                                    {correction.items.length} items
                                  </span>
                                  {correction.status === SellStockCorrectionStatus.PENDING && (
                                    <div className='mt-1 text-sm'>
                                      <span className='font-medium'>
                                        Selected for delivery:{' '}
                                      </span>
                                      <span className='text-muted-foreground'>
                                        {(stockCorrectionDelivery[correction.id] || []).length} items
                                      </span>
                                    </div>
                                  )}
                                </div>
                                <div className='text-right'>
                                  <span className='font-medium'>
                                    Correction Total:{' '}
                                  </span>
                                  <span className='text-lg font-bold text-blue-600 dark:text-blue-400'>
                                    {(correction.total || 0).toFixed(2)}
                                  </span>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </CardContent>
      </Card>
    </div>
  );
};

export default StoreSaleDetailPage;