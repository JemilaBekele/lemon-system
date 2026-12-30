const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');
const prisma = require('./prisma');
const { uploadImage } = require('../utils/upload.util');

const withProductCount = { _count: { select: { products: true } } };

const getAllBrands = async () => {
  const brands = await prisma.brand.findMany({
    orderBy: { name: 'asc' },
    include: withProductCount,
  });
  return { brands, count: brands.length };
};

const getBrandById = async (id) => {
  const brand = await prisma.brand.findUnique({
    where: { id },
    include: withProductCount,
  });
  if (!brand) throw new ApiError(httpStatus.NOT_FOUND, 'Brand not found');
  return brand;
};

/** The trimmed name, refused when empty or used by another brand. */
const checkName = async (rawName, ownId) => {
  const name = String(rawName ?? '').trim();
  if (!name) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Brand name is required');
  }
  // The e-commerce shop allows 2 to 100 letters
  if (name.length < 2 || name.length > 100) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Brand name must be 2 to 100 letters',
    );
  }
  // MySQL compares without upper/lower case, so "gc" finds "GC"
  const existing = await prisma.brand.findFirst({ where: { name } });
  if (existing && existing.id !== ownId) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Brand name already exists');
  }
  return name;
};

const saveLogo = async (file) => {
  try {
    return await uploadImage(file, 'brand_logos');
  } catch (err) {
    throw new ApiError(
      httpStatus.INTERNAL_SERVER_ERROR,
      'Brand logo processing failed',
    );
  }
};

// Form data sends booleans as text
const toBoolean = (value) => value === true || value === 'true';

const createBrand = async (body, logoFile) => {
  const name = await checkName(body.name);
  return prisma.brand.create({
    data: {
      name,
      isActive: body.isActive === undefined ? true : toBoolean(body.isActive),
      logo: logoFile ? await saveLogo(logoFile) : null,
    },
    include: withProductCount,
  });
};

const updateBrand = async (id, body, logoFile) => {
  await getBrandById(id);
  const data = {};
  if (body.name !== undefined) data.name = await checkName(body.name, id);
  if (body.isActive !== undefined) data.isActive = toBoolean(body.isActive);
  if (logoFile) data.logo = await saveLogo(logoFile);
  return prisma.brand.update({
    where: { id },
    data,
    include: withProductCount,
  });
};

/** Refused while products still have the brand. */
const deleteBrand = async (id) => {
  const brand = await getBrandById(id);
  // eslint-disable-next-line no-underscore-dangle
  const productCount = brand._count.products;
  if (productCount > 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Brand still has ${productCount} product(s). Change their brand first, or make the brand inactive.`,
    );
  }
  await prisma.brand.delete({ where: { id } });
};

module.exports = {
  getAllBrands,
  getBrandById,
  createBrand,
  updateBrand,
  deleteBrand,
};
