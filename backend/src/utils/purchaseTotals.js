// A purchase keeps the lines as they were entered. Approved "purchase error"
// corrections change what was really bought, so they also change what the
// purchase costs. Other reasons (damaged, expired, ...) only move stock: the
// supplier is still owed for those goods.
const roundMoney = (value) => Math.round(Number(value) * 100) / 100;

// Derive the payment status from the amount paid so far
const derivePaymentStatus = (amountPaid, grandTotal) => {
  if (amountPaid <= 0) return 'UNPAID';
  if (amountPaid < grandTotal) return 'PARTIALLY_PAID';
  return 'PAID';
};

// Prisma `include`/`select` value for the corrections that change the total
const PRICE_CORRECTIONS = {
  where: { status: 'APPROVED', reason: 'PURCHASE_ERROR' },
  select: { items: { select: { batchId: true, quantity: true } } },
};

// Purchase lines with correctedQuantity / correctedTotal added. A batch is on
// a purchase only once, so it identifies the line. Corrected batches that are
// not on the purchase have no price here and are left out.
const applyCorrections = (items, corrections) => {
  const changeByBatch = new Map();
  corrections.forEach((correction) =>
    correction.items.forEach(({ batchId, quantity }) =>
      changeByBatch.set(batchId, (changeByBatch.get(batchId) || 0) + quantity),
    ),
  );

  return items.map((item) => {
    const change = changeByBatch.get(item.batchId) || 0;
    const correctedQuantity = Math.max(item.quantity + change, 0);
    return {
      ...item,
      correctedQuantity,
      correctedTotal: change
        ? roundMoney(correctedQuantity * Number(item.unitPrice))
        : roundMoney(item.totalPrice),
    };
  });
};

const sumCorrected = (items) =>
  roundMoney(items.reduce((sum, item) => sum + item.correctedTotal, 0));

// Take the purchase row lock. Call it FIRST in a transaction: later reads then
// see every correction another request has just committed.
const lockPurchase = (tx, purchaseId) =>
  tx.$queryRaw`SELECT _id FROM purchases WHERE _id = ${purchaseId} FOR UPDATE`;

// What the stored totals of a purchase should be now
const getPurchaseTotals = async (db, purchaseId) => {
  const purchase = await db.purchase.findUnique({
    where: { id: purchaseId },
    select: {
      invoiceNo: true,
      grandTotal: true,
      amountPaid: true,
      items: {
        select: {
          batchId: true,
          quantity: true,
          unitPrice: true,
          totalPrice: true,
        },
      },
      StockCorrection: PRICE_CORRECTIONS,
    },
  });
  if (!purchase) return null;
  return {
    invoiceNo: purchase.invoiceNo,
    amountPaid: Number(purchase.amountPaid),
    oldTotal: Number(purchase.grandTotal),
    newTotal: sumCorrected(
      applyCorrections(purchase.items, purchase.StockCorrection),
    ),
  };
};

// Bring the stored total and payment status in line with the approved
// corrections. Always recomputed from the lines, so running it twice is safe.
const syncPurchaseTotals = async (tx, purchaseId, userId) => {
  const totals = await getPurchaseTotals(tx, purchaseId);
  if (!totals || totals.newTotal === totals.oldTotal) return totals;

  const { invoiceNo, amountPaid, oldTotal, newTotal } = totals;
  await tx.purchase.update({
    where: { id: purchaseId },
    data: {
      subTotal: newTotal,
      grandTotal: newTotal,
      paymentStatus: derivePaymentStatus(amountPaid, newTotal),
    },
  });
  await tx.log.create({
    data: {
      action: `Purchase ${invoiceNo} total changed from ${oldTotal.toFixed(
        2,
      )} to ${newTotal.toFixed(2)} by stock correction`,
      userId,
    },
  });
  return totals;
};

module.exports = {
  PRICE_CORRECTIONS,
  roundMoney,
  derivePaymentStatus,
  applyCorrections,
  sumCorrected,
  lockPurchase,
  getPurchaseTotals,
  syncPurchaseTotals,
};
