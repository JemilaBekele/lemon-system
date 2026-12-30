/* eslint-disable no-underscore-dangle */
const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');
const prisma = require('./prisma');

// One customer's buying history. Counted the same way as the main dashboard
// (BusinessAnalytics.service): only approved sales count, and the money is the
// sale's NetTotal (after discount and approved returns). The order list shows
// every order, also the ones that do not count.

const COUNTED_SALE_STATUSES = ['APPROVED', 'PARTIALLY_DELIVERED', 'DELIVERED'];
const TOP_PRODUCTS = 10;
const MAX_PAGE_SIZE = 50;

const round2 = (value) => Math.round(value * 100) / 100;
const lineKey = (line) => `${line.productId}|${line.subProductId || ''}`;
const lineName = (line) =>
  line.subProduct
    ? `${line.product.name} · ${line.subProduct.name}`
    : line.product.name;

const productSelect = {
  product: { select: { name: true, productCode: true } },
  subProduct: { select: { name: true } },
};

const positiveInt = (value, fallback) => {
  const n = parseInt(value, 10);
  return n > 0 ? n : fallback;
};

const getCustomerHistory = async (customerId, { page, limit } = {}) => {
  const pageNo = positiveInt(page, 1);
  const pageSize = Math.min(positiveInt(limit, 10), MAX_PAGE_SIZE);

  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
  });
  if (!customer) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Customer not found');
  }

  const counted = { customerId, saleStatus: { in: COUNTED_SALE_STATUSES } };

  const [totals, byStatus, soldLines, correctedLines, orders] =
    await Promise.all([
      prisma.sell.aggregate({
        where: counted,
        _sum: { NetTotal: true },
        _count: { id: true },
        _min: { saleDate: true },
        _max: { saleDate: true },
      }),
      prisma.sell.groupBy({
        by: ['saleStatus'],
        where: { customerId },
        _count: { id: true },
      }),
      prisma.sellItem.groupBy({
        by: ['productId', 'subProductId'],
        where: { sell: counted },
        _sum: { quantity: true, totalPrice: true },
      }),
      // Returns (negative) and extra deliveries (positive) already applied
      prisma.sellStockCorrectionItem.findMany({
        where: { itemSaleStatus: 'DELIVERED', correction: { sell: counted } },
        select: {
          productId: true,
          subProductId: true,
          quantity: true,
          unitPrice: true,
        },
      }),
      prisma.sell.findMany({
        where: { customerId },
        orderBy: [{ saleDate: 'desc' }, { id: 'desc' }],
        skip: (pageNo - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          invoiceNo: true,
          saleStatus: true,
          saleDate: true,
          source: true,
          externalOrderNumber: true,
          discount: true,
          NetTotal: true,
          createdBy: { select: { name: true } },
          items: {
            select: {
              id: true,
              quantity: true,
              unitPrice: true,
              totalPrice: true,
              shop: { select: { name: true } },
              ...productSelect,
            },
          },
          SellStockCorrection: {
            select: {
              items: {
                where: { itemSaleStatus: 'DELIVERED' },
                select: {
                  id: true,
                  quantity: true,
                  unitPrice: true,
                  ...productSelect,
                },
              },
            },
          },
        },
      }),
    ]);

  // What was really kept of each product: sold lines plus corrections
  const products = new Map();
  const add = (line, quantity, amount) => {
    const key = lineKey(line);
    const entry = products.get(key) || {
      productId: line.productId,
      subProductId: line.subProductId,
      quantity: 0,
      amount: 0,
    };
    entry.quantity += quantity;
    entry.amount += amount;
    products.set(key, entry);
  };
  soldLines.forEach((line) =>
    add(line, line._sum.quantity || 0, line._sum.totalPrice || 0),
  );
  correctedLines.forEach((line) =>
    add(line, line.quantity, line.quantity * line.unitPrice),
  );

  const kept = [...products.values()].filter((entry) => entry.quantity > 0);
  const top = kept
    .sort((a, b) => b.quantity - a.quantity || b.amount - a.amount)
    .slice(0, TOP_PRODUCTS);
  const [productRows, subProductRows] = await Promise.all([
    prisma.product.findMany({
      where: { id: { in: top.map((entry) => entry.productId) } },
      select: { id: true, name: true, productCode: true },
    }),
    prisma.subProduct.findMany({
      where: {
        id: { in: top.map((entry) => entry.subProductId).filter(Boolean) },
      },
      select: { id: true, name: true },
    }),
  ]);
  const productById = new Map(productRows.map((row) => [row.id, row]));
  const subProductById = new Map(subProductRows.map((row) => [row.id, row]));

  const countOf = (statuses) =>
    byStatus
      .filter((row) => statuses.includes(row.saleStatus))
      .reduce((sum, row) => sum + row._count.id, 0);
  const totalOrders = byStatus.reduce((sum, row) => sum + row._count.id, 0);
  const purchases = totals._count.id;
  const totalSpent = round2(totals._sum.NetTotal || 0);

  return {
    customer,
    summary: {
      purchases,
      itemsBought: [...products.values()].reduce(
        (sum, entry) => sum + entry.quantity,
        0,
      ),
      differentProducts: kept.length,
      totalSpent,
      averageSpent: purchases > 0 ? round2(totalSpent / purchases) : 0,
      firstPurchase: totals._min.saleDate,
      lastPurchase: totals._max.saleDate,
      waitingApproval: countOf(['NOT_APPROVED']),
      cancelledOrReturned: countOf(['CANCELLED', 'RETURNED']),
    },
    topProducts: top.map((entry) => {
      const product = productById.get(entry.productId);
      return {
        id: lineKey(entry),
        name: lineName({
          product,
          subProduct: subProductById.get(entry.subProductId),
        }),
        code: product.productCode,
        quantity: entry.quantity,
        amount: round2(entry.amount),
      };
    }),
    orders: orders.map(({ SellStockCorrection, items, ...order }) => {
      const corrections = SellStockCorrection.flatMap((c) => c.items);
      return {
        id: order.id,
        invoiceNo: order.invoiceNo,
        saleStatus: order.saleStatus,
        saleDate: order.saleDate,
        source: order.source,
        externalOrderNumber: order.externalOrderNumber,
        discount: order.discount,
        netTotal: order.NetTotal,
        seller: order.createdBy?.name || null,
        counted: COUNTED_SALE_STATUSES.includes(order.saleStatus),
        itemCount: [...items, ...corrections].reduce(
          (sum, line) => sum + line.quantity,
          0,
        ),
        items: items.map((line) => ({
          id: line.id,
          name: lineName(line),
          code: line.product.productCode,
          shop: line.shop.name,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          totalPrice: line.totalPrice,
        })),
        corrections: corrections.map((line) => ({
          id: line.id,
          name: lineName(line),
          code: line.product.productCode,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          totalPrice: round2(line.quantity * line.unitPrice),
        })),
      };
    }),
    totalOrders,
    page: pageNo,
    limit: pageSize,
  };
};

module.exports = { getCustomerHistory };
