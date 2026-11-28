// permission.middleware.js
const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');
const prisma = require('../services/prisma');
const { isAdminUser } = require('../utils/accessibleLocations');

const checkPermission = (requiredPermission) => {
  return async (req, res, next) => {
    try {
      const { user } = req;

      // 1. Check if user exists
      if (!user) {
        throw new ApiError(httpStatus.UNAUTHORIZED, 'Authentication required');
      }

      // 2. Get full user with role and permissions from database
      const userWithPermissions = await prisma.user.findUnique({
        where: { id: user.id },
        include: {
          role: {
            include: {
              permissions: {
                include: {
                  permission: true,
                },
              },
            },
          },
        },
      });

      // 3. Check if user has role and permissions
      if (!userWithPermissions?.role?.permissions) {
        throw new ApiError(
          httpStatus.FORBIDDEN,
          'Access denied - no permissions assigned',
        );
      }

      // 4. Check for required permission (admins have every permission)
      const hasPermission =
        isAdminUser(userWithPermissions) ||
        userWithPermissions.role.permissions.some(
          (rp) => rp.permission.name === requiredPermission,
        );

      if (!hasPermission) {
        throw new ApiError(
          httpStatus.FORBIDDEN,
          `Insufficient permissions. Required: ${requiredPermission}`,
        );
      }

      // Attach full user object to request for downstream use
      req.user = userWithPermissions;
      next();
    } catch (error) {
      next(error);
    }
  };
};

/** Only an admin (the admin flag, or the Admin role). */
const requireAdmin = (req, res, next) => {
  if (!req.user) {
    next(new ApiError(httpStatus.UNAUTHORIZED, 'Authentication required'));
    return;
  }
  if (!isAdminUser(req.user)) {
    next(new ApiError(httpStatus.FORBIDDEN, 'Only an admin can do this'));
    return;
  }
  next();
};

/**
 * The user's own record (req.params[param] is their id), or anyone with the
 * permission. Sets req.isSelfOnly when the user passed only as themselves,
 * so the handler can limit what they may change.
 */
const checkPermissionOrSelf = (requiredPermission, param = 'userId') => {
  const withPermission = checkPermission(requiredPermission);
  return (req, res, next) => {
    if (req.user && req.params[param] === req.user.id) {
      withPermission(req, res, (error) => {
        req.isSelfOnly = Boolean(error);
        next();
      });
      return;
    }
    withPermission(req, res, next);
  };
};

module.exports = checkPermission;
module.exports.checkPermission = checkPermission;
module.exports.requireAdmin = requireAdmin;
module.exports.checkPermissionOrSelf = checkPermissionOrSelf;
