/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax */
// Approved "purchase error" corrections now change the purchase total. This
// brings purchases corrected before that in line.
//
//   node prisma/fix-corrected-purchase-totals.js           preview only
//   node prisma/fix-corrected-purchase-totals.js --apply   save the new totals
require('dotenv').config();

const prisma = require('../src/services/prisma');
const { runStockTransaction } = require('../src/utils/stockTransaction');
const {
  getPurchaseTotals,
  lockPurchase,
  syncPurchaseTotals,
} = require('../src/utils/purchaseTotals');

const apply = process.argv.includes('--apply');

const main = async () => {
  const corrected = await prisma.stockCorrection.findMany({
    where: {
      status: 'APPROVED',
      reason: 'PURCHASE_ERROR',
      purchaseId: { not: null },
    },
    select: { purchaseId: true },
    distinct: ['purchaseId'],
  });

  let changed = 0;
  for (const { purchaseId } of corrected) {
    const totals = apply
      ? await runStockTransaction(async (tx) => {
          await lockPurchase(tx, purchaseId);
          return syncPurchaseTotals(tx, purchaseId, null);
        })
      : await getPurchaseTotals(prisma, purchaseId);

    if (totals && totals.newTotal !== totals.oldTotal) {
      changed += 1;
      const overpaid =
        totals.amountPaid > totals.newTotal
          ? `  (paid ${totals.amountPaid.toFixed(2)}, more than the new total)`
          : '';
      console.log(
        `${totals.invoiceNo}: ${totals.oldTotal.toFixed(
          2,
        )} -> ${totals.newTotal.toFixed(2)}${overpaid}`,
      );
    }
  }

  console.log(
    `${corrected.length} corrected purchases, ${changed} ${
      apply ? 'updated' : 'to update. Run again with --apply to save.'
    }`,
  );
};

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
