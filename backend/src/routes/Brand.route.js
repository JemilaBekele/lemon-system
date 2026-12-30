const express = require('express');
const auth = require('../middlewares/auth');
const checkPermission = require('../middlewares/permission.middleware');
const { brandController } = require('../controllers');
const { uploadImacamp: uploadLogo } = require('../utils/multer');

const router = express.Router();

router.get('/api/brands', auth, brandController.getBrands);
router.get('/api/brands/:id', auth, brandController.getBrand);
router.post(
  '/api/brands',
  auth,
  checkPermission('CREATE_BRAND'),
  uploadLogo,
  brandController.createBrand,
);
router.put(
  '/api/brands/:id',
  auth,
  checkPermission('UPDATE_BRAND'),
  uploadLogo,
  brandController.updateBrand,
);
router.delete(
  '/api/brands/:id',
  auth,
  checkPermission('DELETE_BRAND'),
  brandController.deleteBrand,
);

module.exports = router;
