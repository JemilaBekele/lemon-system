// Quantities for GET /api/integration/availability (see integration.route.js).

const add = (map, key, quantity) =>
  map.set(key, (map.get(key) || 0) + quantity);

/**
 * storeStocks / shopStocks: [{ quantity, shopId?, batch: { productId, subProductId } }]
 * pending: [{ shopId, productId, subProductId, quantity }]
 * shops: [{ id, branchId }]
 */
const buildAvailability = ({ storeStocks, shopStocks, pending, shops }) => {
  const products = new Map();
  [...storeStocks, ...shopStocks].forEach(({ quantity, batch }) => {
    const product = products.get(batch.productId) || {
      quantity: 0,
      subProducts: new Map(),
    };
    product.quantity += quantity;
    if (batch.subProductId) {
      add(product.subProducts, batch.subProductId, quantity);
    }
    products.set(batch.productId, product);
  });

  // Free stock per shop, for the product as a whole ('') and each variant
  const free = new Map();
  const count = (shopId, { productId, subProductId }, quantity) => {
    add(free, `${shopId}|${productId}|`, quantity);
    if (subProductId) {
      add(free, `${shopId}|${productId}|${subProductId}`, quantity);
    }
  };
  shopStocks.forEach((row) => count(row.shopId, row.batch, row.quantity));
  pending.forEach((row) => count(row.shopId, row, -row.quantity));

  // Add up the shops of each branch; an oversold shop counts as 0
  const branchOfShop = new Map(shops.map((shop) => [shop.id, shop.branchId]));
  const byItem = new Map(); // "product|variant" -> Map(branchId -> quantity)
  free.forEach((quantity, key) => {
    if (quantity <= 0) return;
    const [shopId, ...item] = key.split('|');
    const itemKey = item.join('|');
    if (!byItem.has(itemKey)) byItem.set(itemKey, new Map());
    add(byItem.get(itemKey), branchOfShop.get(shopId), quantity);
  });
  const branches = (productId, subProductId) =>
    [...(byItem.get(`${productId}|${subProductId}`) || [])].map(
      ([id, quantity]) => ({ id, quantity }),
    );

  return [...products].map(([id, product]) => ({
    id,
    quantity: product.quantity,
    branches: branches(id, ''),
    subProducts: [...product.subProducts].map(([subId, quantity]) => ({
      id: subId,
      quantity,
      branches: branches(id, subId),
    })),
  }));
};

module.exports = buildAvailability;
