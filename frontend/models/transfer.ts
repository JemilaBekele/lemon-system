import { IEmployee } from './employee';
import { IProduct, IProductBatch, ISubProduct } from './Product';
import { IShop } from './shop';
import { IStore } from './store';
import { IUnitOfMeasure } from './UnitOfMeasure';

// Types
export interface ITransferItem {
  id: string;
  transferId: string;
  productId: string;
  batchId: string;
  quantity: number;
  unitOfMeasureId: string;
      subProductId?: string;
    subProduct?: ISubProduct;

 // foreign key
  unitOfMeasure?: IUnitOfMeasure;
  batch: IProductBatch;
  product: IProduct;
}
export interface ITransfer {
  id: string;
  shortCode?: string; // automatic number, e.g. shown when there is no reference
  reference?: string;
  sourceType: TransferEntityType;
  sourceStoreId?: string;
  sourceShopId?: string;
  destinationType: TransferEntityType;
  destStoreId?: string;
  destShopId?: string;
  status: TransferStatus;
  notes?: string;
  createdById?: string;
  createdAt: string;
  updatedAt: string;
  items: ITransferItem[];
  sourceStore: IStore;
  sourceShop: IShop;
  destStore: IStore;
  destShop: IShop;
  createdBy?: IEmployee;
  updatedBy?: IEmployee;
}
export enum TransferEntityType {
  STORE = 'STORE',
  SHOP = 'SHOP'
}

export enum TransferStatus {
  PENDING = 'PENDING',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED'
}


