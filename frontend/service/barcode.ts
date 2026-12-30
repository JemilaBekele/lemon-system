import { axiosInstance } from './axiosIntance';
import type { PackBatches } from '@/lib/packScan';

export interface BarcodeLookup {
  kind: 'batch' | 'product' | 'subProduct';
  product: { id: string; name: string; productCode?: string; imageUrl?: string };
  subProduct: { id: string; name: string; subProductCode?: string } | null;
  batch?: { id: string; batchNumber: string; expiryDate: string | null } | null;
}

export interface BarcodeLabelItem {
  id: string; // the batch
  name: string;
  variantName: string | null;
  code: string;
  batchNumber: string;
  expiryDate: string | null;
  barcode: string;
  quantity: number; // suggested number of labels
}

/** What a scanned barcode is, or null when no product has it. */
export const lookupBarcode = async (
  code: string
): Promise<BarcodeLookup | null> => {
  try {
    const response = await axiosInstance.get(
      `/barcodes/lookup/${encodeURIComponent(code)}`
    );
    return response.data as BarcodeLookup;
  } catch (error) {
    const status = (error as { response?: { status?: number } })?.response
      ?.status;
    if (status === 404) return null;
    throw error;
  }
};

/** Batches with their barcodes, for printing labels. */
export const getBarcodeLabelItems = async (params: {
  search?: string;
  /** Only the batches of this purchase */
  purchaseId?: string;
  page?: number;
  limit?: number;
}): Promise<{
  items: BarcodeLabelItem[];
  total: number;
  page: number;
  limit: number;
  invoiceNo: string | null;
}> => {
  const response = await axiosInstance.get('/barcodes/labels', { params });
  return response.data;
};

/** The batches each pending line of a sale can be packed from. */
export const getPackBatches = async (sellId: string): Promise<PackBatches> => {
  const response = await axiosInstance.get(`/barcodes/pack/${sellId}`);
  return response.data.batches;
};
