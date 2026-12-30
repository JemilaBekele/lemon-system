import { IEmployee } from './employee';
import { IProduct, IProductBatch, ISubProduct } from './Product';
import { IPurchase } from './purchase';
import { IShop } from './shop';
import { IStore } from './store';
import { ITransfer } from './transfer';
import { IUnitOfMeasure } from './UnitOfMeasure';

// ======================= ENUMS ======================= //

export type StockCorrectionReason =
  | 'PURCHASE_ERROR'
  | 'TRANSFER_ERROR'
  | 'EXPIRED'
  | 'DAMAGED'
  | 'MANUAL_ADJUSTMENT';

export enum StockCorrectionStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED'
}

// ======================= ITEM ======================= //
export interface IStockCorrectionItem {
  id: string;
  correctionId: string;

  productId: string;
 subProductId?: string;

  batchId?: string;
  batch?: IProductBatch;

  unitOfMeasureId: string;
  unitOfMeasure?: IUnitOfMeasure;

  quantity: number;


    product?: IProduct;
    subProduct?: ISubProduct;
  createdAt: string;
  updatedAt: string;
}

// ======================= MAIN ======================= //
export interface IStockCorrection {
  id: string; // Prisma uses "id" instead of "_id"
  storeId?: string;
  shopId?: string;
  shop?: IShop;
  store?: IStore;
  reason: StockCorrectionReason;
  status: StockCorrectionStatus;

  purchaseId?: string;
  transferId?: string;
  purchase: IPurchase;
  transfer: ITransfer;

  shortCode?: string; // automatic number, e.g. shown when there is no reference
  reference?: string;
  notes?: string;

  createdById?: string;
  updatedById?: string;

  createdAt: string;
  updatedAt: string;
  createdBy?: IEmployee;
  updatedBy?: IEmployee;
  items: IStockCorrectionItem[];
}
