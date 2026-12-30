export interface ICustomer {
  id?: string;
  name: string; // mapped from "first_name"
  phone1: string; // primary phone
  phone2?: string; // optional secondary phone
  tinNumber?: string; // TIN number
  address?: string;
  companyName?: string; // added companyName
  createdAt?: string;
  updatedAt?: string;
}

interface ICustomerOrderLine {
  id: string;
  name: string;
  code: string | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface ICustomerOrder {
  id: string;
  invoiceNo: string;
  saleStatus: string;
  saleDate: string;
  source: 'STOCK' | 'ECOMMERCE';
  externalOrderNumber: string | null;
  discount: number;
  netTotal: number; // after discount and approved returns
  seller: string | null;
  counted: boolean; // approved, so part of the totals
  itemCount: number; // after returns
  items: (ICustomerOrderLine & { shop: string })[];
  corrections: ICustomerOrderLine[]; // negative quantity = returned
}

export interface ICustomerHistory {
  customer: ICustomer;
  summary: {
    purchases: number;
    itemsBought: number;
    differentProducts: number;
    totalSpent: number;
    averageSpent: number;
    firstPurchase: string | null;
    lastPurchase: string | null;
    waitingApproval: number;
    cancelledOrReturned: number;
  };
  topProducts: {
    id: string;
    name: string;
    code: string | null;
    quantity: number;
    amount: number;
  }[];
  orders: ICustomerOrder[];
  totalOrders: number;
  page: number;
  limit: number;
}
