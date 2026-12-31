const prisma = require('./prisma');

// Chooses the shop each online order line ships from, inside the branch its
// product (or variant) is linked to in e-commerce:
// 1. the default shop, when it has enough for the whole line;
// 2. otherwise the shop of the branch holding the most, if that is enough;
// 3. when no single shop has enough, the default shop (or, without a default,
//    the one holding the most), marked `short` so staff know to move stock there first.
//
// "Enough" is the Available stock in the shop, minus what approved sales are
// still waiting to deliver (stock only goes down at delivery), minus what
// earlier lines of the same order already took.

// Sale lines that will still take stock from their shop
const pendingSaleItems = {
  itemSaleStatus: 'PENDING',
  sell: { saleStatus: { in: ['APPROVED', 'PARTIALLY_DELIVERED'] } },
};

// Same product and, for a variant line, the same variant. A line without a
// variant can use any batch of the product (as in Sell.service).
const matches = (row, line) =>
  row.productId === line.productId &&
  (!line.subProductId || row.subProductId === line.subProductId);

const total = (rows, shopId, line) =>
  rows
    .filter((row) => row.shopId === shopId && matches(row, line))
    .reduce((sum, row) => sum + row.quantity, 0);

/**
 * shops: [{ id, name, isDefault, branchId }]
 * stock / pending: [{ shopId, productId, subProductId, quantity }]
 * lines: [{ branchId, productId, subProductId, quantity }]
 * Returns one { shop, short } per line; shop is null when the branch has none.
 */
const pickShops = (lines, { shops, stock, pending }) => {
  const taken = [];
  return lines.map((line) => {
    const candidates = shops
      .filter((shop) => shop.branchId === line.branchId)
      .map((shop) => ({
        shop,
        free:
          total(stock, shop.id, line) -
          total(pending, shop.id, line) -
          total(taken, shop.id, line),
      }))
      .sort(
        (a, b) =>
          Number(b.shop.isDefault) - Number(a.shop.isDefault) ||
          b.free - a.free ||
          a.shop.name.localeCompare(b.shop.name),
      );
    const enough = candidates.find(({ free }) => free >= line.quantity);
    const { shop } = enough || candidates[0] || { shop: null };
    if (shop) {
      taken.push({
        shopId: shop.id,
        productId: line.productId,
        subProductId: line.subProductId,
        quantity: line.quantity,
      });
    }
    return { shop, short: !!shop && !enough };
  });
};

const pickShopsForLines = async (lines) => {
  if (lines.length === 0) return [];
  const branchIds = [...new Set(lines.map((line) => line.branchId))];
  const productIds = [...new Set(lines.map((line) => line.productId))];
  const shops = await prisma.shop.findMany({
    where: { branchId: { in: branchIds } },
    select: { id: true, name: true, isDefault: true, branchId: true },
  });
  const shopId = { in: shops.map((shop) => shop.id) };
  const [stock, pending] = await Promise.all([
    prisma.shopStock.findMany({
      where: {
        shopId,
        status: 'Available',
        quantity: { gt: 0 },
        batch: { productId: { in: productIds } },
      },
      select: {
        shopId: true,
        quantity: true,
        batch: { select: { productId: true, subProductId: true } },
      },
    }),
    prisma.sellItem.findMany({
      where: {
        shopId,
        productId: { in: productIds },
        ...pendingSaleItems,
      },
      select: {
        shopId: true,
        productId: true,
        subProductId: true,
        quantity: true,
      },
    }),
  ]);
  return pickShops(lines, {
    shops,
    stock: stock.map(({ batch, ...row }) => ({ ...row, ...batch })),
    pending,
  });
};

module.exports = { pickShops, pickShopsForLines, pendingSaleItems };
