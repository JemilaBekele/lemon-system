const express = require('express');

const router = express.Router();
const { requireAdmin } = require('../middlewares/permission.middleware');
const auth = require('../middlewares/auth');
const { rolePermissionController } = require('../controllers');

// Role-Permission Relationship Routes
router.post(
  '/api/role-permissions',
  auth,
  requireAdmin,
  rolePermissionController.createRolePermission,
);
router.post(
  '/api/role-permissions/assign',
  auth,
  requireAdmin,
  rolePermissionController.assignRolePermissions,
);
router.put(
  '/api/role/permissions/update/assign',
  auth,
  requireAdmin,
  rolePermissionController.updateRolePermissions,
);
router.get(
  '/api/role-permissions',
  auth,
  rolePermissionController.getAllRolePermissions,
);
router.delete(
  '/api/role-permissions/:id',
  auth,
  requireAdmin,
  rolePermissionController.deleteRolePermission,
);
// router.delete(
//   '/api/role-permissions/:roleId/:permissionId',
//   auth,
//   rolePermissionController.deleteRolePermissionByRelation,
// );
// router.get(
//   '/api/role-permissions/:id',
//   auth,
//   rolePermissionController.getRolePermissionById,
// );

module.exports = router;
