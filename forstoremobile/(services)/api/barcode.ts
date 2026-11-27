import api from "@/(utils)/config";

export interface BarcodeLookup {
  kind: "product" | "subProduct";
  product: { id: string; name: string; productCode?: string; imageUrl?: string };
  subProduct: { id: string; name: string; subProductCode?: string } | null;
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
