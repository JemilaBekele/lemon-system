const httpStatus = require('http-status');
const ApiError = require('../utils/ApiError');
const prisma = require('./prisma');
const {
  PRICE_CORRECTIONS,
  applyCorrections,
} = require('../utils/purchaseTotals');

// Every batch has its own barcode. It is printed on the labels, and packing
// only accepts it, so a scan proves both the item and the batch (expiry):
//
//   29 | 10 random digits | check digit
//
// Products and variants also have one (shop sales can look an item up with
// it), but it is refused when packing because it does not name the batch.
// Something that is sold gets one: each sub-product (variant), and each
// product without variants. A product with variants is only a group, so it
// has none.
//
// Generated codes are EAN-13 in the "in-store" range (they start with 2), so
// any scanner reads them and they never clash with a manufacturer's barcode:
//
//   2 | 000009 | 00001 | check      e.g. P0009-S0001 -> 2 000009 00001 x
//     product   variant              (variant 00000 = product without variants)
//
// The product's number is the digits of its code (P0009 -> 9), the variant's
// the number after "-S" in its code (P0009-S0001 -> 1). If that barcode is
// already taken (two codes with the same digits), the variant part becomes
// 5xxxx. A factory barcode can replace a generated one.

const BARCODE_RE = /^[0-9A-Za-z\-_.]{4,64}$/;

/** EAN-13 check digit for the first 12 digits. */
const ean13CheckDigit = (twelve) => {
  const sum = twelve
    .split('')
    .reduce((acc, d, i) => acc + Number(d) * (i % 2 === 0 ? 1 : 3), 0);
  return String((10 - (sum % 10)) % 10);
};

const isValidEan13 = (code) =>
  /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === code[12];

const ean13 = (twelve) => twelve + ean13CheckDigit(twelve);

const randomDigits = (n) => {
  let out = '';
  for (let i = 0; i < n; i += 1) out += Math.floor(Math.random() * 10);
  return out;
};

/** "20" + 10 random digits + check digit (last resort). */
const randomBarcode = () => ean13(`20${randomDigits(10)}`);

/** The product number in a barcode: the digits of its code, 6 at most. */
const productNumber = (productCode) => {
  const digits = String(productCode ?? '').replace(/\D/g, '');
  return digits.slice(-6).padStart(6, '0');
};

/**
 * The variant number: the digits after "-S" in its code (P0009-S0001), or
 * after "SUB-" in older codes (PRS009-SUB-001). 5 digits at most.
 */
const variantNumber = (subProductCode) => {
  const matches = [
    ...String(subProductCode ?? '').matchAll(/-S(?:UB-)?(\d+)/gi),
  ];
  const digits = matches.length ? matches[matches.length - 1][1] : '';
  const n = Number(digits.slice(-5) || 0);
  return n > 0 && n < 50000 ? String(n).padStart(5, '0') : null;
};

/** Normal barcode for a product without variants, or for a variant. */
const structuredBarcode = (productCode, subProductCode) => {
  const variant =
    subProductCode == null ? '00000' : variantNumber(subProductCode);
  return variant ? ean13(`2${productNumber(productCode)}${variant}`) : null;
};

/** Scanners may add spaces or a newline; compare codes trimmed. */
const normalizeBarcode = (code) => String(code ?? '').trim();

const barcodeInUse = async (code, db = prisma) => {
  const [product, subProduct, batch] = await Promise.all([
    db.product.findFirst({ where: { barcode: code }, select: { id: true } }),
    db.subProduct.findFirst({ where: { barcode: code }, select: { id: true } }),
    db.productBatch.findFirst({
      where: { barcode: code },
      select: { id: true },
    }),
  ]);
  return Boolean(product || subProduct || batch);
};

/** A free barcode for a batch. */
const newBatchBarcode = async (db = prisma) => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = ean13(`29${randomDigits(10)}`);
    // eslint-disable-next-line no-await-in-loop
    if (!(await barcodeInUse(code, db))) return code;
  }
  throw new ApiError(
    httpStatus.INTERNAL_SERVER_ERROR,
    'Could not generate a free barcode, try again',
  );
};

/** Give a barcode to every batch without one (made before batches had them). */
const assignMissingBatchBarcodes = async () => {
  const batches = await prisma.productBatch.findMany({
    where: { barcode: null },
    select: { id: true },
  });
  let assigned = 0;
  // eslint-disable-next-line no-restricted-syntax
  for (const { id } of batches) {
    // eslint-disable-next-line no-await-in-loop
    const barcode = await newBatchBarcode();
    // Only if still empty: another request may have just filled it
    // eslint-disable-next-line no-await-in-loop
    const res = await prisma.productBatch.updateMany({
      where: { id, barcode: null },
      data: { barcode },
    });
    assigned += res.count;
  }
  return assigned;
};

/**
 * A free barcode for a product (subProductCode omitted) or a variant:
 * product number first, then the variant number.
 */
const newBarcodeFor = async (productCode, subProductCode, db = prisma) => {
  const preferred = structuredBarcode(productCode, subProductCode);
  if (preferred && !(await barcodeInUse(preferred, db))) return preferred;
  // Same digits as another code: keep the product number, vary the rest
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const variant = 50000 + Math.floor(Math.random() * 50000);
    const code = ean13(`2${productNumber(productCode)}${variant}`);
    // eslint-disable-next-line no-await-in-loop
    if (!(await barcodeInUse(code, db))) return code;
  }
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = randomBarcode();
    // eslint-disable-next-line no-await-in-loop
    if (!(await barcodeInUse(code, db))) return code;
  }
  throw new ApiError(
    httpStatus.INTERNAL_SERVER_ERROR,
    'Could not generate a free barcode, try again',
  );
};

/** Save a generated barcode, retrying if another save takes it meanwhile. */
const saveGenerated = async (model, id, productCode, subProductCode) => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const code = await newBarcodeFor(productCode, subProductCode);
      // eslint-disable-next-line no-await-in-loop
      const res = await prisma[model].updateMany({
        where: { id, barcode: null },
        data: { barcode: code },
      });
      return res.count;
    } catch (error) {
      if (error.code !== 'P2002' || attempt === 2) throw error;
    }
  }
  return 0;
};

/**
 * Make barcodes match what is sold: a product with variants has none (its
 * variants do); every variant and every product without variants has one.
 * Pass a productId to tidy one product, or nothing for all. Safe to run any
 * time (server start, after saving a product, before printing labels).
 */
const assignMissingBarcodes = async (productId) => {
  const only = productId ? { id: productId } : {};
  let assigned = 0;

  await prisma.product.updateMany({
    where: { ...only, barcode: { not: null }, subProducts: { some: {} } },
    data: { barcode: null },
  });

  const products = await prisma.product.findMany({
    where: { ...only, barcode: null, subProducts: { none: {} } },
    select: { id: true, productCode: true },
  });
  // eslint-disable-next-line no-restricted-syntax
  for (const p of products) {
    // eslint-disable-next-line no-await-in-loop
    assigned += await saveGenerated('product', p.id, p.productCode);
  }

  const variants = await prisma.subProduct.findMany({
    where: { barcode: null, ...(productId && { productId }) },
    orderBy: { subProductCode: 'asc' },
    select: {
      id: true,
      subProductCode: true,
      product: { select: { productCode: true } },
    },
  });
  // eslint-disable-next-line no-restricted-syntax
  for (const v of variants) {
    // eslint-disable-next-line no-await-in-loop
    assigned += await saveGenerated(
      'subProduct',
      v.id,
      v.product.productCode,
      v.subProductCode || '',
    );
  }
  return assigned;
};

const productSelect = {
  id: true,
  name: true,
  productCode: true,
  imageUrl: true,
  barcode: true,
  isActive: true,
};

/**
 * What a scanned code is: a batch (with its product and variant), a variant,
 * a product, or nothing.
 */
const lookupBarcode = async (rawCode) => {
  const code = normalizeBarcode(rawCode);
  if (!code) return null;
  const batch = await prisma.productBatch.findFirst({
    where: { barcode: code },
    select: {
      id: true,
      batchNumber: true,
      expiryDate: true,
      barcode: true,
      product: { select: productSelect },
      subProduct: {
        select: {
          id: true,
          name: true,
          subProductCode: true,
          imageUrl: true,
          barcode: true,
        },
      },
    },
  });
  if (batch) {
    const { product: batchProduct, subProduct: batchVariant, ...rest } = batch;
    return {
      kind: 'batch',
      product: batchProduct,
      subProduct: batchVariant,
      batch: rest,
    };
  }
  const subProduct = await prisma.subProduct.findFirst({
    where: { barcode: code },
    select: {
      id: true,
      name: true,
      subProductCode: true,
      imageUrl: true,
      barcode: true,
      product: { select: productSelect },
    },
  });
  if (subProduct) {
    const { product, ...variant } = subProduct;
    return { kind: 'subProduct', product, subProduct: variant };
  }
  const product = await prisma.product.findFirst({
    where: { barcode: code },
    select: productSelect,
  });
  if (product) return { kind: 'product', product, subProduct: null };
  return null;
};

/**
 * Set a product's or variant's barcode: a factory code, or null to get a new
 * generated one.
 */
const setBarcode = async (kind, id, rawCode) => {
  if (!['product', 'subProduct'].includes(kind)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Unknown item type');
  }
  const existing =
    kind === 'product'
      ? await prisma.product.findUnique({
          where: { id },
          select: {
            id: true,
            barcode: true,
            productCode: true,
          },
        })
      : await prisma.subProduct.findUnique({
          where: { id },
          select: {
            id: true,
            barcode: true,
            subProductCode: true,
            product: { select: { productCode: true } },
          },
        });
  if (!existing) throw new ApiError(httpStatus.NOT_FOUND, 'Item not found');
  if (
    kind === 'product' &&
    (await prisma.subProduct.count({ where: { productId: id } })) > 0
  ) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'This product has variants: each variant has its own barcode',
    );
  }

  let code =
    rawCode == null || rawCode === '' ? null : normalizeBarcode(rawCode);
  if (code === null) {
    const [productCode, subProductCode] =
      kind === 'product'
        ? [existing.productCode, undefined]
        : [existing.product.productCode, existing.subProductCode || ''];
    // Already has its normal code: keep it
    code =
      existing.barcode &&
      existing.barcode === structuredBarcode(productCode, subProductCode)
        ? existing.barcode
        : await newBarcodeFor(productCode, subProductCode);
  } else {
    if (!BARCODE_RE.test(code)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'A barcode is 4 to 64 letters or digits, without spaces',
      );
    }
    if (/^\d{13}$/.test(code) && !isValidEan13(code)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'This 13-digit barcode has a wrong check digit; scan it instead of typing it',
      );
    }
    if (code !== existing.barcode && (await barcodeInUse(code))) {
      throw new ApiError(
        httpStatus.CONFLICT,
        'Another product or variant already has this barcode',
      );
    }
  }
  try {
    return await prisma[kind].update({
      where: { id },
      data: { barcode: code },
      select: { id: true, barcode: true },
    });
  } catch (error) {
    if (error.code === 'P2002') {
      throw new ApiError(
        httpStatus.CONFLICT,
        'Another product or variant already has this barcode',
      );
    }
    throw error;
  }
};

const sumQuantity = (rows) => rows.reduce((sum, row) => sum + row.quantity, 0);

/**
 * Batches to print labels for. `quantity` is the suggested number of labels:
 * what is in stock now, or with a purchaseId what that purchase brought in.
 * Optional search by name, code, batch number or barcode.
 */
const listLabelItems = async ({
  search,
  purchaseId,
  page = 1,
  limit = 50,
} = {}) => {
  await assignMissingBatchBarcodes();
  const term = normalizeBarcode(search);
  const take = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const pageNo = Math.max(Number(page) || 1, 1);

  let purchased = null;
  let invoiceNo = null;
  if (purchaseId) {
    const purchase = await prisma.purchase.findUnique({
      where: { id: purchaseId },
      select: {
        invoiceNo: true,
        items: true,
        StockCorrection: PRICE_CORRECTIONS,
      },
    });
    if (!purchase) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Purchase not found');
    }
    invoiceNo = purchase.invoiceNo;
    purchased = new Map();
    applyCorrections(purchase.items, purchase.StockCorrection).forEach(
      (line) => {
        if (line.correctedQuantity > 0) {
          purchased.set(line.batchId, line.correctedQuantity);
        }
      },
    );
  }

  const filters = [
    purchased
      ? { id: { in: [...purchased.keys()] } }
      : {
          OR: [
            { StoreStock: { some: { quantity: { gt: 0 } } } },
            { ShopStock: { some: { quantity: { gt: 0 } } } },
          ],
        },
  ];
  if (term) {
    filters.push({
      OR: [
        { batchNumber: { contains: term } },
        { barcode: { contains: term } },
        { product: { is: { name: { contains: term } } } },
        { product: { is: { productCode: { contains: term } } } },
        { subProduct: { is: { name: { contains: term } } } },
        { subProduct: { is: { subProductCode: { contains: term } } } },
      ],
    });
  }
  const where = { AND: filters };

  const [total, batches] = await Promise.all([
    prisma.productBatch.count({ where }),
    prisma.productBatch.findMany({
      where,
      orderBy: [
        { product: { name: 'asc' } },
        { expiryDate: 'asc' },
        { id: 'asc' },
      ],
      skip: (pageNo - 1) * take,
      take,
      select: {
        id: true,
        batchNumber: true,
        expiryDate: true,
        barcode: true,
        product: { select: { name: true, productCode: true } },
        subProduct: { select: { name: true, subProductCode: true } },
        StoreStock: { select: { quantity: true } },
        ShopStock: { select: { quantity: true } },
      },
    }),
  ]);

  return {
    items: batches.map((batch) => ({
      id: batch.id,
      name: batch.product.name,
      variantName: batch.subProduct?.name || null,
      code: batch.subProduct?.subProductCode || batch.product.productCode,
      batchNumber: batch.batchNumber,
      expiryDate: batch.expiryDate,
      barcode: batch.barcode,
      quantity: purchased
        ? purchased.get(batch.id)
        : sumQuantity(batch.StoreStock) + sumQuantity(batch.ShopStock),
    })),
    total,
    page: pageNo,
    limit: take,
    invoiceNo,
  };
};

const itemLabel = (item) =>
  item.subProduct?.name
    ? `${item.product?.name || 'Item'} (${item.subProduct.name})`
    : item.product?.name || 'Item';

/**
 * For packing a sale: the batches each pending line can be filled from (its
 * product and variant, in stock in its shop), soonest expiry first.
 */
const listPackBatches = async (sellId) => {
  const lines = await prisma.sellItem.findMany({
    where: { sellId, itemSaleStatus: 'PENDING' },
    select: { id: true, productId: true, subProductId: true, shopId: true },
  });
  const stock = await prisma.shopStock.findMany({
    where: {
      status: 'Available',
      quantity: { gt: 0 },
      shopId: { in: [...new Set(lines.map((line) => line.shopId))] },
      batch: {
        productId: { in: [...new Set(lines.map((line) => line.productId))] },
      },
    },
    select: {
      shopId: true,
      quantity: true,
      batch: {
        select: {
          id: true,
          batchNumber: true,
          expiryDate: true,
          barcode: true,
          productId: true,
          subProductId: true,
        },
      },
    },
  });
  // No expiry date sorts last
  const time = (row) =>
    row.batch.expiryDate ? new Date(row.batch.expiryDate).getTime() : Infinity;
  stock.sort((a, b) => (time(a) === time(b) ? 0 : time(a) - time(b)));

  return Object.fromEntries(
    lines.map((line) => [
      line.id,
      stock
        .filter(
          (row) =>
            row.shopId === line.shopId &&
            row.batch.productId === line.productId &&
            (!line.subProductId ||
              row.batch.subProductId === line.subProductId),
        )
        .map((row) => ({
          batchId: row.batch.id,
          batchNumber: row.batch.batchNumber,
          barcode: row.batch.barcode,
          expiryDate: row.batch.expiryDate,
          available: row.quantity,
        })),
    ]),
  );
};

/**
 * Every sale is packed by scanning batch labels: each unit delivered must
 * have been scanned with the barcode of the batch it is taken from. Throws a
 * 400 naming the first problem. `sellItems` must include product and
 * subProduct.
 */
const verifyDeliveryScans = async (deliveryItems, sellItems) => {
  const batchIds = deliveryItems.flatMap((item) =>
    (item.batches || []).map((batch) => batch.batchId).filter(Boolean),
  );
  const batches = await prisma.productBatch.findMany({
    where: { id: { in: [...new Set(batchIds)] } },
    select: { id: true, batchNumber: true, barcode: true },
  });
  const batchById = new Map(batches.map((batch) => [batch.id, batch]));

  deliveryItems.forEach((deliveryItem) => {
    const item = sellItems.find((s) => s.id === deliveryItem.itemId);
    if (!item) return; // the delivery code reports unknown items itself
    const label = itemLabel(item);

    const scans = new Map();
    (Array.isArray(deliveryItem.scannedCodes)
      ? deliveryItem.scannedCodes
      : []
    ).forEach((raw) => {
      const code = normalizeBarcode(raw);
      scans.set(code, (scans.get(code) || 0) + 1);
    });

    (deliveryItem.batches || []).forEach(({ batchId, quantity }) => {
      const batch = batchById.get(batchId);
      if (!batch) return; // reported by the delivery code
      if (!batch.barcode) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Batch ${batch.batchNumber} of ${label} has no barcode yet. Print its label before packing.`,
        );
      }
      const scanned = scans.get(batch.barcode) || 0;
      scans.delete(batch.barcode);
      if (scanned !== Number(quantity)) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Scan check: ${label}, batch ${batch.batchNumber} needs ${quantity} scanned, ${scanned} scanned. Scan the batch label of every unit (update the app if it still asks you to choose the batch).`,
        );
      }
    });

    if (scans.size > 0) {
      const [code] = scans.keys();
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Wrong label scanned for ${label} (barcode ${code}). Scan the batch label of the right item.`,
      );
    }
  });
};

module.exports = {
  ean13CheckDigit,
  isValidEan13,
  randomBarcode,
  newBatchBarcode,
  assignMissingBatchBarcodes,
  structuredBarcode,
  normalizeBarcode,
  newBarcodeFor,
  assignMissingBarcodes,
  lookupBarcode,
  setBarcode,
  listLabelItems,
  listPackBatches,
  verifyDeliveryScans,
};
