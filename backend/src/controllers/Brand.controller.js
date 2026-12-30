const httpStatus = require('http-status');
const catchAsync = require('../utils/catchAsync');
const { brandService } = require('../services');

const logoOf = (req) =>
  (Array.isArray(req.files) ? req.files : []).find(
    (file) => file.fieldname === 'logo',
  );

const getBrands = catchAsync(async (req, res) => {
  const result = await brandService.getAllBrands();
  res.status(httpStatus.OK).send({ success: true, ...result });
});

const getBrand = catchAsync(async (req, res) => {
  const brand = await brandService.getBrandById(req.params.id);
  res.status(httpStatus.OK).send({ success: true, brand });
});

const createBrand = catchAsync(async (req, res) => {
  const brand = await brandService.createBrand(req.body, logoOf(req));
  res
    .status(httpStatus.CREATED)
    .send({ success: true, message: 'Brand created successfully', brand });
});

const updateBrand = catchAsync(async (req, res) => {
  const brand = await brandService.updateBrand(
    req.params.id,
    req.body,
    logoOf(req),
  );
  res
    .status(httpStatus.OK)
    .send({ success: true, message: 'Brand updated successfully', brand });
});

const deleteBrand = catchAsync(async (req, res) => {
  await brandService.deleteBrand(req.params.id);
  res
    .status(httpStatus.OK)
    .send({ success: true, message: 'Brand deleted successfully' });
});

module.exports = { getBrands, getBrand, createBrand, updateBrand, deleteBrand };
