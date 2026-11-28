const express = require('express');

const router = express.Router();
const { productController } = require('../controllers');
const auth = require('../middlewares/auth');
const { uploadImage } = require('../utils/multer');

const checkPermission = require('../middlewares/permission.middleware');

// Price Update page: change many sell / additional prices at once
router.put(
  '/api/product-prices',
  auth,
  checkPermission('UPDATE_PRODUCT'),
  productController.updatePrices,
);

// Price Update page: send the e-commerce prices to the e-commerce system
router.post(
  '/api/product-prices/sync-ecommerce',
  auth,
  checkPermission('UPDATE_PRODUCT'),
  productController.syncEcommercePrices,
);

// Create a product

router.post(
  '/api/products',
  auth,
  checkPermission('CREATE_PRODUCT'),
  uploadImage,
  productController.createProduct,
);
router.get(
  '/api/products/Active/All',
  auth,
  productController.getActiveAllProducts,
);
router.get(
  '/api/products/available-with-quantity',
  auth,
  productController.getAvailableProductsWithQuantities,
);
router.get(
  '/api/products/available/with/quantity/code',
  auth,
  productController.getcodeAvailableProductsWithQuantities,
);
router.get(
  '/api/products/random/with/shop/stocks',
  auth,
  productController.getRandomProductsWithShopStocks,
);
router.post(
  '/api/products/Batch/single',
  auth,
  checkPermission('CREATE_PRODUCT_BATCH'),
  productController.createProductBatchsingle,
);
router.post(
  '/api/products/:productId/batches',
  auth,
  checkPermission('CREATE_PRODUCT_BATCH'),
  productController.createProductBatch,
);
router.get(
  '/api/products/get/all/:productId/batches',
  auth,
  // checkPermission('VIEW_PRODUCT_BATCHES'), // Uncomment if you have permission checks
  productController.getBatchesByProduct,
);
router.get(
  '/api/products/get/all/Top/Selling/Products',
  auth,
  // checkPermission('VIEW_PRODUCT_BATCHES'), // Uncomment if you have permission checks
  productController.getTopSellingProducts,
);
// Get a product by ID
router.get('/api/products/:id', auth, productController.getProduct);

// Get a product by code
router.get(
  '/api/products/code/:code',
  auth,
  // checkPermission('VIEW_PRODUCT'),
  productController.getProductByCode,
);

// Get all products
router.get(
  '/api/products/All/SubProducts',
  auth,

  // checkPermission('VIEW_PRODUCT'),
  productController.getAllSubProducts,
);
router.get(
  '/api/products',
  auth,

  // checkPermission('VIEW_PRODUCT'),
  productController.getProducts,
);

// Update a product
router.put(
  '/api/products/:id',
  auth,
  checkPermission('UPDATE_PRODUCT'),
  uploadImage,
  productController.updateProduct,
);

// Delete a product
router.delete(
  '/api/products/:id',
  auth,
  checkPermission('DELETE_PRODUCT'),
  productController.deleteProduct,
);
router.get(
  '/api/product/detail/:productId',
  auth,
  productController.getProductById,
);
router.get(
  '/api/subproducts/:subProductId/details',
  auth,
  productController.getSubProductDetails,
);
router.get(
  '/api/product/subproducts/detail/:productId',
  auth,
  productController.getSubProductsByProductId,
);
router.get(
  '/api/products/Batch/shop/find/ByShops/:productId',
  auth, // if you need authentication
  productController.getProductBatchesByShopsController,
);
//
router.get(
  '/api/products/Batch/shop/find/ByShops/ForUser/:productId',
  auth, // if you need authentication
  productController.getProductBatchesByShopsForUser,
);
module.exports = router;
