/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax */
// One-time move to the new product codes and barcodes (2026-11):
//
//   product  PRS009 / PROD-30147 / ...   ->  P0001, P0002, ... (oldest first)
//   variant  PRS009-SUB-002 / ...        ->  P0009-S0002 (its product's code + S number)
//   barcode  generated ones are remade to match: 2 | 000009 | 00002 | check
//
// Codes already in the new form are kept. Factory barcodes (scanned from a
// box, not made by the system) are kept. Safe to run again: a second run
// changes nothing.
//
//   node prisma/rename-product-codes.js           preview, changes nothing
//   node prisma/rename-product-codes.js --apply   rename
//
// Back up the database first. The e-commerce site picks up the new codes on
// its next stock sync (it matches products by id, not by code).

const path = require('path');

const root = path.join(__dirname, '..');
// eslint-disable-next-line import/no-dynamic-require
const prisma = require(path.join(root, 'src/services/prisma'));
const {
  assignMissingBarcodes,
  structuredBarcode,
  isValidEan13,
  // eslint-disable-next-line import/no-dynamic-require
} = require(path.join(root, 'src/services/barcode.service'));

const APPLY = process.argv.includes('--apply');
const pad = (n) => String(n).padStart(4, '0');
const NEW_PRODUCT = /^P(\d{4,})$/;
const NEW_VARIANT = /^(P\d{4,})-S(\d{4,})$/;

// A barcode the system generated (in-store EAN-13), not a factory one
const isGenerated = (code) =>
  !!code && code.startsWith('2') && isValidEan13(code);

const plan = async () => {
  const products = await prisma.product.findMany({
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      name: true,
      productCode: true,
      subProducts: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, subProductCode: true },
      },
    },
  });

  // Numbers already used by codes in the new form stay theirs
  const used = new Set();
  products.forEach((p) => {
    const m = NEW_PRODUCT.exec(p.productCode);
    if (m) used.add(Number(m[1]));
  });
  let next = 1;
  const takeNext = () => {
    while (used.has(next)) next += 1;
    used.add(next);
    return next;
  };

  const changes = [];
  products.forEach((p) => {
    const keep = NEW_PRODUCT.test(p.productCode);
    const code = keep ? p.productCode : `P${pad(takeNext())}`;
    const variants = [];
    const taken = new Set();
    // Variants already right for this product keep their number
    p.subProducts.forEach((s) => {
      const m = NEW_VARIANT.exec(s.subProductCode);
      if (m && m[1] === code) taken.add(Number(m[2]));
    });
    let nextS = 1;
    p.subProducts.forEach((s) => {
      const m = NEW_VARIANT.exec(s.subProductCode);
      if (m && m[1] === code) return;
      // Keep the old variant number when free (PRS009-SUB-002 -> S0002)
      const old = /SUB-?(\d+)/i.exec(s.subProductCode);
      let n = old ? Number(old[1]) : 0;
      if (!n || taken.has(n)) {
        while (taken.has(nextS)) nextS += 1;
        n = nextS;
      }
      taken.add(n);
      variants.push({
        id: s.id,
        name: s.name,
        from: s.subProductCode,
        to: `${code}-S${pad(n)}`,
      });
    });
    if (code !== p.productCode || variants.length) {
      changes.push({
        id: p.id,
        name: p.name,
        from: p.productCode,
        to: code,
        variants,
      });
    }
  });
  return changes;
};

const run = async () => {
  const changes = await plan();
  const variantCount = changes.reduce((n, c) => n + c.variants.length, 0);
  changes.forEach((c) => {
    if (c.from !== c.to)
      console.log(`${c.from.padEnd(22)} -> ${c.to}   ${c.name}`);
    c.variants.forEach((v) =>
      console.log(`  ${v.from.padEnd(20)} -> ${v.to}   ${v.name}`),
    );
  });
  const productCount = changes.filter((c) => c.from !== c.to).length;
  console.log(
    `\n${productCount} product code(s), ${variantCount} variant code(s) to change.`,
  );

  if (!APPLY) {
    console.log('Preview only. Run with --apply to rename.');
    return;
  }

  if (changes.length) {
    await prisma.$transaction(
      async (tx) => {
        // Temporary codes first, so the unique indexes never clash mid-rename
        for (const c of changes) {
          if (c.from !== c.to) {
            await tx.product.update({
              where: { id: c.id },
              data: { productCode: `TMP-${c.id}` },
            });
          }
          for (const v of c.variants) {
            await tx.subProduct.update({
              where: { id: v.id },
              data: { subProductCode: `TMP-${v.id}` },
            });
          }
        }
        for (const c of changes) {
          if (c.from !== c.to) {
            await tx.product.update({
              where: { id: c.id },
              data: { productCode: c.to },
            });
          }
          for (const v of c.variants) {
            await tx.subProduct.update({
              where: { id: v.id },
              data: { subProductCode: v.to },
            });
          }
        }
      },
      { timeout: 120000 },
    );
  }

  // Generated barcodes that no longer match their code are remade
  const all = await prisma.product.findMany({
    select: {
      id: true,
      productCode: true,
      barcode: true,
      subProducts: {
        select: { id: true, subProductCode: true, barcode: true },
      },
    },
  });
  let remade = 0;
  for (const p of all) {
    if (
      p.subProducts.length === 0 &&
      isGenerated(p.barcode) &&
      p.barcode !== structuredBarcode(p.productCode)
    ) {
      await prisma.product.update({
        where: { id: p.id },
        data: { barcode: null },
      });
      remade += 1;
    }
    for (const s of p.subProducts) {
      if (
        isGenerated(s.barcode) &&
        s.barcode !== structuredBarcode(p.productCode, s.subProductCode)
      ) {
        await prisma.subProduct.update({
          where: { id: s.id },
          data: { barcode: null },
        });
        remade += 1;
      }
    }
  }
  const assigned = await assignMissingBarcodes();
  console.log(
    `Renamed. ${remade} barcode(s) remade, ${assigned} barcode(s) given out.`,
  );
};

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
