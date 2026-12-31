const express = require('express');
const integrationAuth = require('../middlewares/integrationAuth');
const prisma = require('../services/prisma');
const catchAsync = require('../utils/catchAsync');
const {
  createSaleFromEcommerceOrder,
  cancelEcommerceOrderSale,
} = require('../services/ecommerceOrder.service');
const { pendingSaleItems } = require('../services/shopPicker.service');
const buildAvailability = require('../utils/onlineAvailability');

const router = express.Router();

// Endpoints for the e-commerce system. They use the shared integration key
// (see middlewares/integrationAuth.js), not a user login.

// Stock shops, so e-commerce staff can link each warehouse to one
router.get(
  '/api/integration/shops',
  integrationAuth,
  catchAsync(async (req, res) => {
    const shops = await prisma.shop.findMany({
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        branch: { select: { id: true, name: true } },
      },
    });
    res.send({ success: true, data: { shops } });
  }),
);

// Branches, so e-commerce staff can link each bank account to one
router.get(
  '/api/integration/branches',
  integrationAuth,
  catchAsync(async (req, res) => {
    const branches = await prisma.branch.findMany({
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
    res.send({ success: true, data: { branches } });
  }),
);

// Image paths are stored like "uploads\\product_images\\image-1.webp" on
// Windows; send them with forward slashes so e-commerce can download them
// from <stock host>/<path>. Full URLs (e.g. S3) are sent as they are.
const imagePath = (value) =>
  value ? String(value).replace(/\\/g, '/').replace(/^\/+/, '') : null;

// The whole catalogue for the e-commerce product sync: units, categories,
// sub-categories, brands and products with their sub-products. The e-commerce price
// is the price the online shop uses (null = not set yet).
router.get(
  '/api/integration/catalog',
  integrationAuth,
  catchAsync(async (req, res) => {
    const [units, categories, subCategories, brands, products] =
      await Promise.all([
        prisma.unitOfMeasure.findMany({
          select: { id: true, name: true, symbol: true },
        }),
        prisma.category.findMany({
          select: { id: true, name: true, image: true, isActive: true },
        }),
        prisma.subCategory.findMany({
          select: {
            id: true,
            name: true,
            image: true,
            isActive: true,
            categoryId: true,
          },
        }),
        prisma.brand.findMany({
          select: { id: true, name: true, logo: true, isActive: true },
        }),
        prisma.product.findMany({
          orderBy: { productCode: 'asc' },
          select: {
            id: true,
            productCode: true,
            name: true,
            generic: true,
            description: true,
            imageUrl: true,
            isActive: true,
            categoryId: true,
            subCategoryId: true,
            brandId: true,
            unitOfMeasureId: true,
            ecommercePrice: true,
            subProducts: {
              orderBy: { createdAt: 'asc' },
              select: {
                id: true,
                name: true,
                subProductCode: true,
                imageUrl: true,
                isActive: true,
                ecommercePrice: true,
              },
            },
          },
        }),
      ]);

    const price = (value) =>
      value === null || value === undefined ? null : Number(value);

    res.send({
      success: true,
      data: {
        units,
        categories: categories.map((c) => ({
          ...c,
          image: imagePath(c.image),
        })),
        subCategories: subCategories.map((s) => ({
          ...s,
          image: imagePath(s.image),
        })),
        brands: brands.map((b) => ({ ...b, logo: imagePath(b.logo) })),
        products: products.map((p) => ({
          ...p,
          imageUrl: imagePath(p.imageUrl),
          ecommercePrice: price(p.ecommercePrice),
          subProducts: p.subProducts.map((sp) => ({
            ...sp,
            imageUrl: imagePath(sp.imageUrl),
            ecommercePrice: price(sp.ecommercePrice),
          })),
        })),
      },
    });
  }),
);

// Stock on hand for the online shop, per product and variant:
// - `branches`: what each branch can sell online, counting its SHOPS only
//   (Available stock minus approved sales not delivered yet). Used for
//   products linked to a branch.
// - `quantity`: the total across ALL shops and ALL stores, for products that
//   are not linked to a branch yet.
router.get(
  '/api/integration/availability',
  integrationAuth,
  catchAsync(async (req, res) => {
    const where = { status: 'Available', quantity: { gt: 0 } };
    const batch = { select: { productId: true, subProductId: true } };
    const [storeStocks, shopStocks, pending, shops] = await Promise.all([
      prisma.storeStock.findMany({ where, select: { quantity: true, batch } }),
      prisma.shopStock.findMany({
        where,
        select: { quantity: true, shopId: true, batch },
      }),
      prisma.sellItem.groupBy({
        by: ['shopId', 'productId', 'subProductId'],
        where: pendingSaleItems,
        _sum: { quantity: true },
      }),
      prisma.shop.findMany({ select: { id: true, branchId: true } }),
    ]);
    res.send({
      success: true,
      data: {
        products: buildAvailability({
          storeStocks,
          shopStocks,
          pending: pending.map(({ _sum: sum, ...row }) => ({
            ...row,
            quantity: sum.quantity || 0,
          })),
          shops,
        }),
      },
    });
  }),
);

// A confirmed e-commerce order becomes an approved sale here (see
// services/ecommerceOrder.service.js). Sending the same order again returns
// the same sale.
router.post(
  '/api/integration/ecommerce-orders',
  integrationAuth,
  catchAsync(async (req, res) => {
    const sale = await createSaleFromEcommerceOrder(req.body);
    res
      .status(sale.alreadyExisted ? 200 : 201)
      .send({ success: true, data: sale });
  }),
);

// The order was cancelled in e-commerce: cancel its sale (refused once
// delivery has started)
router.post(
  '/api/integration/ecommerce-orders/:orderId/cancel',
  integrationAuth,
  catchAsync(async (req, res) => {
    const result = await cancelEcommerceOrderSale(req.params.orderId);
    res.send({ success: true, data: result });
  }),
);

module.exports = router;
