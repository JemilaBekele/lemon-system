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
  listPackBatches,
} = require('../services/barcode.service');
const { scanToCart } = require('../services/Cart.service');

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

// Batches with their barcodes, for printing labels (all in stock, or the
// batches of one purchase)
router.get(
  '/api/barcodes/labels',
  auth,
  catchAsync(async (req, res) => {
    const result = await listLabelItems({
      search: req.query.search,
      purchaseId: req.query.purchaseId,
      page: req.query.page,
      limit: req.query.limit,
    });
    res.send({ success: true, ...result });
  }),
);

// Packing a sale: the batches each pending line can be filled from
router.get(
  '/api/barcodes/pack/:sellId',
  auth,
  catchAsync(async (req, res) => {
    const batches = await listPackBatches(req.params.sellId);
    res.send({ success: true, batches });
  }),
);

// Shop sales: a scanned item goes into the user's cart (one unit per scan)
router.post(
  '/api/barcodes/scan-to-cart',
  auth,
  catchAsync(async (req, res) => {
    const result = await scanToCart(req.user.id, {
      code: req.body.code,
      shopId: req.body.shopId,
      priceOptionId: req.body.priceOptionId,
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
