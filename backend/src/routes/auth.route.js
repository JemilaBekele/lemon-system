const express = require('express');

const router = express.Router();
const validate = require('../middlewares/validate');
const { authValidation } = require('../validations');
const { authController } = require('../controllers');
const auth = require('../middlewares/auth');
const {
  checkPermission,
  checkPermissionOrSelf,
} = require('../middlewares/permission.middleware');
const { authLimiter } = require('../middlewares/authLimiter');

// User management routes
router.post(
  '/api/register',
  auth,
  checkPermission('CREATE_Employee'),
  // validate(userValidation.createUserSchema),
  authController.createUser,
);

router.get(
  '/api/users',
  auth,
  // validate(userValidation.getUsersSchema),
  authController.getUsers,
);

router.get(
  '/api/users/:userId',
  auth,
  checkPermissionOrSelf('VIEW_Employee'),
  // validate(userValidation.getUserSchema),
  authController.getUser,
);
router.get(
  '/api/users/Usermy/data',
  auth,
  // validate(userValidation.getUserSchema),
  authController.getUsermy,
);

router.put(
  '/api/users/:userId',
  auth,
  checkPermissionOrSelf('UPDATE_Employee'),
  // validate(userValidation.updateUserSchema),
  authController.updateUser,
);
router.patch(
  '/api/users/change-password',
  auth,
  authController.changeUserPassword,
);
router.delete(
  '/api/users/:userId',
  auth,
  checkPermission('DELETE_Employee'),
  authController.deleteUser,
);

router.put(
  '/api/users/:userId/status',
  auth,
  checkPermission('UPDATE_Employee'),
  // validate(userValidation.changeStatusSchema),
  authController.changeUserStatus,
);

router.get(
  '/api/users/email',
  auth,
  checkPermission('VIEW_Employee'),
  // validate(userValidation.getUserByEmailSchema),
  authController.getUserByEmail,
);

// Authentication route
router.post(
  '/api/login',
  authLimiter,
  // validate(userValidation.loginSchema),  , Saleslogin,
  authController.login,
);
router.post(
  '/api/login/Sales/only',
  authLimiter,
  // validate(userValidation.loginSchema),  , ,
  authController.Saleslogin,
);
router.post(
  '/api/login/Store/only',
  authLimiter,
  // validate(userValidation.loginSchema),  Storelogin, Saleslogin,
  authController.Storelogin,
);
router.post(
  '/api/auth/refresh-tokens',
  validate(authValidation.refreshTokenSchema),
  authController.refreshTokens,
);
router.put(
  '/api/user/reset-password/:userId',
  auth,
  checkPermission('CHANGE_USER_PASSWORD'),
  authController.resetPassword,
);
module.exports = router;
