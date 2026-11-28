const express = require('express');

const router = express.Router();
const { requireAdmin } = require('../middlewares/permission.middleware');
const auth = require('../middlewares/auth');
const { roleController } = require('../controllers');

// Role Routes
router.post('/api/roles', auth, requireAdmin, roleController.createRole);
router.get('/api/roles', auth, roleController.getAllRoles);
router.get('/api/roles/:id', auth, roleController.getRoleById);
// router.get('/api/roles/name/:name', auth, roleController.getRoleByName);
router.put('/api/roles/:id', auth, requireAdmin, roleController.updateRole);
router.delete('/api/roles/:id', auth, requireAdmin, roleController.deleteRole);

// // Role-Permission Relationship Routes
// router.post(
//   '/api/roles/:roleId/permissions',

//   roleController.assignPermissions,
// );
// router.post(
//   '/api/roles/:roleId/permissions/:permissionId',
//   auth,
//   roleController.addPermission,
// );
// router.delete(
//   '/api/roles/:roleId/permissions/:permissionId',
//   auth,
//   roleController.removePermission,
// );

module.exports = router;
