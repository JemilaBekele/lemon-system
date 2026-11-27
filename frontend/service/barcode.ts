import { axiosInstance } from './axiosIntance';

export interface BarcodeLookup {
  kind: 'product' | 'subProduct';
  product: { id: string; name: string; productCode?: string; imageUrl?: string };
  subProduct: { id: string; name: string; subProductCode?: string } | null;
}

export interface BarcodeLabelItem {
  kind: 'product' | 'subProduct';
  id: string;
  productId: string;
  name: string;
  variantName: string | null;
  code: string;
  barcode: string | null;
  imageUrl?: string;
  unit: string | null;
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

/** Products and variants with their barcodes, for printing labels. */
export const getBarcodeLabelItems = async (params: {
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{ items: BarcodeLabelItem[]; total: number; page: number; limit: number }> => {
  const response = await axiosInstance.get('/barcodes/labels', { params });
  return response.data;
};

/** Save a factory barcode, or pass null to generate a new one. */
export const setItemBarcode = async (
  kind: 'product' | 'subProduct',
  id: string,
  barcode: string | null
): Promise<{ id: string; barcode: string }> => {
  const path = kind === 'subProduct' ? 'sub-product' : 'product';
  const response = await axiosInstance.patch(`/barcodes/${path}/${id}`, {
    barcode
  });
  return response.data;
};
