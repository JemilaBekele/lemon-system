// Basics the other sample seeds need on an empty database: units of measure,
// one branch, one store and one shop. Run this first, then
// seed-sample-products.js, then seed-sample-stock.js.
// Safe to re-run: records are matched by name and skipped when they exist.
//
//   node prisma/seed-sample-setup.js
const prisma = require('../src/services/prisma');

const UNITS = [
  { name: 'Piece', symbol: 'pc', base: true },
  { name: 'Box', symbol: 'box' },
  { name: 'Pack', symbol: 'pk' },
  { name: 'Liter', symbol: 'L' },
];

const findOrCreate = async (model, where, data, label) => {
  const existing = await prisma[model].findFirst({ where });
  if (existing) {
    console.log(`= ${label} (exists)`);
    return existing;
  }
  const created = await prisma[model].create({ data });
  console.log(`+ ${label}`);
  return created;
};

const main = async () => {
  for (const u of UNITS) {
    await findOrCreate('unitOfMeasure', { name: u.name }, u, `unit ${u.name}`);
  }

  const branch = await findOrCreate(
    'branch',
    { name: 'Main Branch' },
    { name: 'Main Branch' },
    'branch Main Branch',
  );
  await findOrCreate(
    'store',
    { name: 'Main Store' },
    { name: 'Main Store', branchId: branch.id },
    'store Main Store',
  );
  await findOrCreate(
    'shop',
    { name: 'Main Shop' },
    { name: 'Main Shop', branchId: branch.id },
    'shop Main Shop',
  );
};

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
