import { IBranch } from './Branch';

export interface IShop {
  id: string;
  name: string;
  isDefault?: boolean; // preselected when selling; at most one per branch
  branchId: string;
  branch?: IBranch;
  createdAt: string; // ISO date string
  updatedAt: string; // ISO date string
}
