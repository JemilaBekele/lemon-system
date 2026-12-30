import { axiosInstance } from './axiosIntance';
import { IBrand } from '@/models/Brand';

const multipart = { headers: { 'Content-Type': 'multipart/form-data' } };

export const getBrands = async () => {
  const response = await axiosInstance.get('/brands');
  return response.data.brands as IBrand[];
};

export const createBrand = async (data: FormData) => {
  const response = await axiosInstance.post('/brands', data, multipart);
  return response.data.brand as IBrand;
};

export const updateBrand = async (id: string, data: FormData) => {
  const response = await axiosInstance.put(`/brands/${id}`, data, multipart);
  return response.data.brand as IBrand;
};

export const deleteBrand = async (id: string) => {
  await axiosInstance.delete(`/brands/${id}`);
};
