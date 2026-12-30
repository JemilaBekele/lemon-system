import api from "@/(utils)/config";
import type { PackBatches } from "@/(utils)/packScan";

export interface BarcodeLookup {
  kind: "batch" | "product" | "subProduct";
  product: { id: string; name: string; productCode?: string; imageUrl?: string };
  subProduct: { id: string; name: string; subProductCode?: string } | null;
  batch?: { id: string; batchNumber: string; expiryDate: string | null } | null;
}

/** What a scanned barcode is, or null when no product has it. */
export const lookupBarcode = async (code: string): Promise<BarcodeLookup | null> => {
  try {
    const response = await api.get(`/barcodes/lookup/${encodeURIComponent(code)}`);
    return response.data as BarcodeLookup;
  } catch (error: any) {
    if (error.response?.status === 404) return null;
    throw new Error(error.response?.data?.message || "Could not look up the barcode");
  }
};

/** The batches each pending line of a sale can be packed from. */
export const getPackBatches = async (sellId: string): Promise<PackBatches> => {
  try {
    const response = await api.get(`/barcodes/pack/${sellId}`);
    return response.data.batches;
  } catch (error: any) {
    throw new Error(error.response?.data?.message || "Could not load the batches");
  }
};
