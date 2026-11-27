const express = require('express');
const httpStatus = require('http-status');
const auth = require('../middlewares/auth');
const checkPermission = require('../middlewares/permission.middleware');
const catchAsync = require('../utils/catchAsync');
const ApiError = require('../utils/ApiError');
const {
  lookupBarcode,
  setBarcode,
  listLabelItems,
} = require('../services/barcode.service');

const router = express.Router();

// What a scanned barcode is (used by the packing check to name a wrong item)
router.get(
  '/api/barcodes/lookup/:code',
  auth,
  catchAsync(async (req, res) => {
    const found = await lookupBarcode(req.params.code);
    if (!found) {
      throw new ApiError(httpStatus.NOT_FOUND, 'No product has this barcode');
    }
    res.send({ success: true, ...found });
  }),
);

// Products and variants with their barcodes, for printing labels
router.get(
  '/api/barcodes/labels',
  auth,
  catchAsync(async (req, res) => {
    const result = await listLabelItems({
      search: req.query.search,
      page: req.query.page,
      limit: req.query.limit,
    });
    res.send({ success: true, ...result });
  }),
);

// Set a factory barcode (or send an empty barcode to generate a new one)
router.patch(
  '/api/barcodes/:kind/:id',
  auth,
  checkPermission('UPDATE_PRODUCT'),
  catchAsync(async (req, res) => {
    const kind =
      req.params.kind === 'sub-product' ? 'subProduct' : req.params.kind;
    const updated = await setBarcode(kind, req.params.id, req.body.barcode);
    res.send({ success: true, message: 'Barcode saved', ...updated });
  }),
);

module.exports = router;
