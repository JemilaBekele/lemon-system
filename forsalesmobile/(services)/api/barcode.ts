import api from "@/(utils)/config";

export interface ScannedItem {
  productId: string;
  subProductId: string | null;
  name: string;
  variantName: string | null;
  code: string;
  barcode: string;
  imageUrl: string | null;
}

export interface ScanShopChoice {
  shopId: string;
  shopName: string;
  available: number;
  inCart: number;
  basePrice: number | null;
  priceOptions: { id: string; label: string; price: number }[];
}

export type ScanToCartResult =
  | {
      status: "added";
      item: ScannedItem;
      shop: { shopId: string; shopName: string };
      unitPrice: number;
      quantityInCart: number;
      available: number;
      cartItemId: string;
    }
  | {
      // The seller has to pick the shop or the price on the item's page
      status: "choose";
      reason: "variant" | "shop" | "price";
      item: ScannedItem;
      shops: ScanShopChoice[];
    };

export interface BarcodeLookup {
  kind: "product" | "subProduct";
  product: { id: string; name: string; productCode?: string; imageUrl?: string };
  subProduct: { id: string; name: string; subProductCode?: string } | null;
}

const messageOf = (error: any, fallback: string) =>
  error?.response?.data?.message || error?.message || fallback;

/** Add one unit of the scanned item to my cart. Throws with the server's message. */
export const scanToCart = async (code: string): Promise<ScanToCartResult> => {
  try {
    const response = await api.post("/barcodes/scan-to-cart", { code });
    return response.data as ScanToCartResult;
  } catch (error: any) {
    throw new Error(messageOf(error, "Could not add the scanned item"));
  }
};

/** What a scanned barcode is, or null when no product has it. */
export const lookupBarcode = async (code: string): Promise<BarcodeLookup | null> => {
  try {
    const response = await api.get(`/barcodes/lookup/${encodeURIComponent(code)}`);
    return response.data as BarcodeLookup;
  } catch (error: any) {
    if (error?.response?.status === 404) return null;
    throw new Error(messageOf(error, "Could not check the barcode"));
  }
};
