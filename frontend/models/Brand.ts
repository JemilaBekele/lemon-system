export interface IBrand {
  id: string;
  name: string;
  logo?: string | null;
  isActive: boolean;
  _count?: { products: number };
  createdAt: string;
  updatedAt: string;
}
