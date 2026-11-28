const express = require('express');

const router = express.Router();
const checkPermission = require('../middlewares/permission.middleware');
const { categoryController } = require('../controllers');
const auth = require('../middlewares/auth');
const { uploadImage } = require('../utils/multer');

// const checkPermission = require('../middlewares/permission.middleware');

// Category Routes
router.post(
  '/api/categories',
  auth,
  checkPermission('CREATE_CATEGORY'),
  uploadImage,
  categoryController.createCategory,
);

router.get(
  '/api/categories/:id',
  auth,
  //   checkPermission('VIEW_CATEGORY'),
  categoryController.getCategory,
);

router.get('/api/categories', auth, categoryController.getCategories);
router.get(
  '/api/subcategories-with-images',
  auth,
  categoryController.getSubCategoriesWithImages,
);
router.get(
  '/api/products-with-images',
  auth,
  categoryController.getProductsWithImages,
);
router.get('/api/products/all/get', auth, categoryController.getProducts);
router.put(
  '/api/categories/:id',
  auth,
  checkPermission('UPDATE_CATEGORY'),
  uploadImage,
  categoryController.updateCategory,
);

router.delete(
  '/api/categories/:id',
  auth,
  checkPermission('DELETE_CATEGORY'),
  categoryController.deleteCategory,
);

// SubCategory Routes
router.post(
  '/api/subcategories',
  auth,
  checkPermission('CREATE_SUBCATEGORY'),
  uploadImage,
  categoryController.createSubCategory,
);

router.get(
  '/api/subcategories/:id',
  auth,
  //   checkPermission('VIEW_SUBCATEGORY'),
  categoryController.getSubCategory,
);
router.get(
  '/api/products/subcategory/all/:subCategoryId',
  auth,
  // checkPermission('VIEW_PRODUCTS'),
  categoryController.getProductsBySubCategory,
);

// Get products by subcategory name and category ID
router.get(
  '/api/products/category/:categoryId/subcategory',
  auth,
  // checkPermission('VIEW_PRODUCTS'),
  categoryController.getProductsBySubCategoryName,
);
router.get(
  '/api/subcategories',
  auth,
  categoryController.getSubCategoriesByCategory,
);
router.get(
  '/api/subcategories/veiw/all/find',
  auth,
  categoryController.getAllSubCategories,
);

router.put(
  '/api/subcategories/:id',
  auth,
  checkPermission('UPDATE_SUBCATEGORY'),
  uploadImage,
  categoryController.updateSubCategory,
);

router.delete(
  '/api/subcategories/:id',
  auth,
  checkPermission('DELETE_SUBCATEGORY'),
  categoryController.deleteSubCategory,
);

module.exports = router;
