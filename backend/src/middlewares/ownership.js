// Carts and waitlists belong to the seller who made them. These checks stop
// one user from reading or changing another user's cart, waitlist or order
// by guessing its id. Admins, and users with the given permission where one
// is named, may act on anyone's.
const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');
const prisma = require('../services/prisma');
const { isAdminUser } = require('../utils/accessibleLocations');
const { checkPermission } = require('./permission.middleware');

const deny = () =>
  new ApiError(httpStatus.FORBIDDEN, 'This belongs to another user');

/**
 * `findOwnerId(req)` returns the owner's user id, null when the record does
 * not exist (the handler then answers 404), or undefined for no owner.
 * Anyone else needs `orPermission` (or is refused when none is given).
 */
const ownedBy =
  (findOwnerId, orPermission = null) =>
  async (req, res, next) => {
    try {
      if (isAdminUser(req.user)) {
        next();
        return;
      }
      const ownerId = await findOwnerId(req);
      if (ownerId === null || ownerId === req.user.id) {
        next();
        return;
      }
      if (orPermission) {
        checkPermission(orPermission)(req, res, next);
        return;
      }
      next(deny());
    } catch (error) {
      next(error);
    }
  };

const cartOwner = (param) => async (req) => {
  const id = req.params[param];
  if (!id) return null;
  const cart = await prisma.addToCart.findUnique({
    where: { id },
    select: { userId: true },
  });
  return cart ? cart.userId : null;
};

const ownsCart = (param = 'cartId') => ownedBy(cartOwner(param));

const ownsCartItem = ownedBy(async (req) => {
  const item = await prisma.cartItem.findUnique({
    where: { id: req.params.cartItemId },
    select: { cart: { select: { userId: true } } },
  });
  return item ? item.cart.userId : null;
});

const ownsWaitlistItem = (param, orPermission = null) =>
  ownedBy(async (req) => {
    const item = await prisma.waitlist.findUnique({
      where: { id: req.params[param] },
      select: { userId: true, cart: { select: { userId: true } } },
    });
    if (!item) return null;
    return item.userId || item.cart?.userId || undefined;
  }, orPermission);

// Turning an order back into a cart: the seller who made it, or a user who
// may change sales
const ownsSale = (param, orPermission) =>
  ownedBy(async (req) => {
    const sale = await prisma.sell.findUnique({
      where: { id: req.params[param] },
      select: { createdById: true },
    });
    if (!sale) return null;
    return sale.createdById || undefined;
  }, orPermission);

module.exports = { ownsCart, ownsCartItem, ownsWaitlistItem, ownsSale };
