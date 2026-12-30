const httpStatus = require('http-status');

const ApiError = require('./ApiError');
const prisma = require('../services/prisma');

// Stock of a product with sub-products is tracked per sub-product, so every
// batch of such a product must name one, and it must be the product's own.
const assertBatchSubProduct = async (productId, subProductId) => {
  if (subProductId) {
    const subProduct = await prisma.subProduct.findFirst({
      where: { id: subProductId, productId },
      select: { id: true },
    });
    if (!subProduct) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Sub-product does not belong to this product',
      );
    }
    return;
  }

  const activeSubProducts = await prisma.subProduct.count({
    where: { productId, isActive: true },
  });
  if (activeSubProducts > 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'This product has sub-products: select one for the batch',
    );
  }
};

// A document line must name the sub-product when its product has any
const assertLinesHaveSubProduct = async (items) => {
  const productIds = [
    ...new Set(
      items
        .filter((item) => item.productId && !item.subProductId)
        .map((item) => item.productId),
    ),
  ];
  if (productIds.length === 0) return;

  const subProducts = await prisma.subProduct.findMany({
    where: { productId: { in: productIds }, isActive: true },
    select: { productId: true, product: { select: { name: true } } },
  });
  const needSubProduct = new Map(
    subProducts.map((sp) => [sp.productId, sp.product.name]),
  );
  const index = items.findIndex(
    (item) => !item.subProductId && needSubProduct.has(item.productId),
  );
  if (index !== -1) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Item ${index + 1}: ${needSubProduct.get(
        items[index].productId,
      )} has sub-products, select one`,
    );
  }
};

// Filling in a missing sub-product is always safe: document lines without one
// accept any batch of the product. Switching from one to another is not when a
// document line already names the old one, as it would no longer match its batch.
const assertBatchSubProductCanChange = async (batchId, currentSubProductId) => {
  if (!currentSubProductId) return;

  const line = { batchId, subProductId: currentSubProductId };
  const soldLine = {
    subProductId: currentSubProductId,
    batches: { some: { batchId } },
  };
  const counts = await Promise.all([
    prisma.purchaseItem.count({ where: line }),
    prisma.transferItem.count({ where: line }),
    prisma.stockCorrectionItem.count({ where: line }),
    prisma.sellItem.count({ where: soldLine }),
    prisma.sellStockCorrectionItem.count({ where: soldLine }),
  ]);
  if (counts.some((count) => count > 0)) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Cannot change the sub-product: this batch is already used in purchases, transfers, sales or corrections',
    );
  }
};

module.exports = {
  assertBatchSubProduct,
  assertBatchSubProductCanChange,
  assertLinesHaveSubProduct,
};
