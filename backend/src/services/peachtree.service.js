const httpStatus = require('http-status');
const prisma = require('./prisma');
const {
  PRICE_CORRECTIONS,
  applyCorrections,
} = require('../utils/purchaseTotals');
const ApiError = require('../utils/ApiError');

// Sync state for the Peachtree Sync desktop app (peachtree-sync/ in the repo,
// see docs/PEACHTREE_INTEGRATION_PLAN.md).
//
// Nothing is pushed from here: the desktop app asks what is waiting
// (getPending), writes it to Peachtree (directly or as CSV import files) and
// reports back (saveResults). A record is waiting while it has no
// PeachtreeLink row, or its row is FAILED.

const ENTITY_TYPES = [
  'customer',
  'vendor',
  'item',
  'sale',
  'saleCredit',
  'purchase',
  'purchasePayment',
];
const DONE = ['SENT', 'EXPORTED', 'SKIPPED'];
const FINAL_SALE_STATUSES = ['APPROVED', 'PARTIALLY_DELIVERED', 'DELIVERED'];
const REVERSED_SALE_STATUSES = ['CANCELLED', 'RETURNED'];
const CASH_CUSTOMER_LOCAL_ID = 'CASH';
// Peachtree ID fields hold at most 20 characters
const MAX_ID = 20;

const num = (v) => (v === null || v === undefined ? 0 : Number(v));
const round2 = (v) => Math.round(num(v) * 100) / 100;
const isDone = (link) => Boolean(link) && DONE.includes(link.status);

const linkInfo = (link) =>
  link
    ? {
        status: link.status,
        peachtreeId: link.peachtreeId,
        attempts: link.attempts,
        lastError: link.lastError,
        syncedAt: link.syncedAt,
      }
    : null;

// Fit a code from this system into a Peachtree ID: upper case, trimmed, at
// most 20 characters (long codes keep their start plus a piece of the id so
// they stay unique).
const toPeachtreeCode = (code, id) => {
  const clean = String(code || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-');
  if (clean && clean.length <= MAX_ID) return clean;
  const tail = String(id || '')
    .replace(/-/g, '')
    .slice(0, 4)
    .toUpperCase();
  return `${clean.slice(0, MAX_ID - 5)}-${tail}`;
};

// Customers and suppliers have no code here; their Peachtree ID is made from
// the record id once and then kept in PeachtreeLink.
const makeIdAllocator = (prefix, takenIds) => (localId) => {
  const hex = String(localId).replace(/-/g, '').toUpperCase();
  const candidate = [8, 12, 16]
    .map((len) => `${prefix}${hex.slice(0, len)}`)
    .find((id) => !takenIds.has(id));
  if (candidate) {
    takenIds.add(candidate);
    return candidate;
  }
  throw new ApiError(
    httpStatus.CONFLICT,
    `Could not make a unique Peachtree ID for ${localId}`,
  );
};

const loadLinks = async (entityType) => {
  const rows = await prisma.peachtreeLink.findMany({ where: { entityType } });
  return new Map(rows.map((r) => [r.localId, r]));
};

const itemLocalId = (productId, subProductId) =>
  subProductId ? `sub:${subProductId}` : `prd:${productId}`;

/**
 * Everything waiting for Peachtree, in the order it must be written:
 * customers, vendors and items first, then the transactions that use them.
 *
 * @param {object} opts
 * @param {Date}   opts.since  only transactions on or after this date
 * @param {number} opts.limit  most transactions per type
 */
const getPending = async ({ since, limit = 500 } = {}) => {
  const sinceDate = since ? new Date(since) : new Date('2000-01-01');
  if (Number.isNaN(sinceDate.getTime())) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'since is not a valid date');
  }
  const take = Math.min(Math.max(Number(limit) || 500, 1), 2000);

  const [
    customerLinks,
    vendorLinks,
    itemLinks,
    saleLinks,
    creditLinks,
    purchaseLinks,
    paymentLinks,
  ] = await Promise.all(ENTITY_TYPES.map(loadLinks));

  const warnings = [];

  // ---- Transactions -------------------------------------------------------
  const lineSelect = {
    id: true,
    quantity: true,
    unitPrice: true,
    totalPrice: true,
    productId: true,
    subProductId: true,
    product: { select: { productCode: true, name: true } },
    subProduct: { select: { subProductCode: true, name: true } },
    unitOfMeasure: { select: { name: true, symbol: true } },
  };
  const saleSelect = {
    id: true,
    invoiceNo: true,
    saleStatus: true,
    saleDate: true,
    subTotal: true,
    discount: true,
    vat: true,
    grandTotal: true,
    notes: true,
    source: true,
    externalOrderNumber: true,
    updatedAt: true,
    customerId: true,
    customer: { select: { id: true, name: true, companyName: true } },
    branch: { select: { name: true } },
    items: { select: lineSelect },
  };

  const [salesRaw, reversedRaw, purchasesRaw, paidPurchases] =
    await Promise.all([
      prisma.sell.findMany({
        where: {
          saleStatus: { in: FINAL_SALE_STATUSES },
          saleDate: { gte: sinceDate },
        },
        orderBy: { saleDate: 'asc' },
        select: saleSelect,
      }),
      // Only sales already in Peachtree need a credit memo
      prisma.sell.findMany({
        where: {
          saleStatus: { in: REVERSED_SALE_STATUSES },
          id: {
            in: [...saleLinks.values()]
              .filter(isDone)
              .filter((l) => l.status !== 'SKIPPED')
              .map((l) => l.localId),
          },
        },
        orderBy: { updatedAt: 'asc' },
        select: saleSelect,
      }),
      prisma.purchase.findMany({
        where: { status: 'RECEIVED', purchaseDate: { gte: sinceDate } },
        orderBy: { purchaseDate: 'asc' },
        select: {
          id: true,
          invoiceNo: true,
          purchaseDate: true,
          subTotal: true,
          grandTotal: true,
          notes: true,
          supplierId: true,
          supplier: { select: { id: true, name: true } },
          store: { select: { name: true } },
          items: {
            select: {
              ...lineSelect,
              batchId: true,
              batch: { select: { batchNumber: true, expiryDate: true } },
            },
          },
          StockCorrection: PRICE_CORRECTIONS,
        },
      }),
      // Payments can only be applied to purchases already in Peachtree
      prisma.purchase.findMany({
        where: {
          amountPaid: { gt: 0 },
          status: { not: 'REJECTED' },
          id: {
            in: [...purchaseLinks.values()]
              .filter((l) => l.status === 'SENT' || l.status === 'EXPORTED')
              .map((l) => l.localId),
          },
        },
        select: {
          id: true,
          invoiceNo: true,
          amountPaid: true,
          grandTotal: true,
          updatedAt: true,
          supplierId: true,
          supplier: { select: { id: true, name: true } },
        },
      }),
    ]);

  const sales = salesRaw
    .filter((s) => !isDone(saleLinks.get(s.id)))
    .slice(0, take);
  const saleCredits = reversedRaw
    .filter((s) => !isDone(creditLinks.get(s.id)))
    .slice(0, take);
  // Send what was really bought: lines after the approved corrections, so they
  // add up to grandTotal. A purchase corrected down to nothing is not sent.
  const purchases = purchasesRaw
    .filter((p) => !isDone(purchaseLinks.get(p.id)))
    .map((p) => ({
      ...p,
      items: applyCorrections(p.items, p.StockCorrection)
        .filter((i) => i.correctedQuantity > 0)
        .map((i) => ({
          ...i,
          quantity: i.correctedQuantity,
          totalPrice: i.correctedTotal,
        })),
    }))
    .filter((p) => p.items.length > 0)
    .slice(0, take);

  // Already in Peachtree with another total: it can't be changed from here
  purchasesRaw.forEach((p) => {
    const link = purchaseLinks.get(p.id);
    if (!isDone(link) || link.status === 'SKIPPED') return;
    if (link.amount === null || link.amount === undefined) return;
    if (round2(link.amount) !== round2(p.grandTotal)) {
      warnings.push(
        `Purchase ${p.invoiceNo}: total is now ${round2(
          p.grandTotal,
        )} but ${round2(
          link.amount,
        )} was sent. Correct it in Peachtree by hand.`,
      );
    }
  });

  // Payment = increase of amountPaid since the payments already sent
  const purchasePayments = [];
  paidPurchases.forEach((p) => {
    const sentLinks = [...paymentLinks.values()].filter(
      (l) => l.localId.startsWith(`${p.id}#`) && isDone(l),
    );
    const alreadySent = sentLinks.reduce((sum, l) => sum + num(l.amount), 0);
    const delta = round2(num(p.amountPaid) - alreadySent);
    if (delta < 0) {
      warnings.push(
        `Purchase ${p.invoiceNo}: amount paid went down to ${round2(
          p.amountPaid,
        )} after ${round2(
          alreadySent,
        )} was sent. Correct it in Peachtree by hand.`,
      );
      return;
    }
    if (delta === 0) return;
    const localId = `${p.id}#${sentLinks.length + 1}`;
    purchasePayments.push({
      purchase: p,
      localId,
      amount: delta,
      link: paymentLinks.get(localId),
    });
  });

  // ---- Master data ---------------------------------------------------------
  // Customers / vendors / items needed by the transactions above, plus ones
  // created or changed since the start date.
  const neededCustomerIds = new Set();
  let needsCashCustomer = false;
  [...sales, ...saleCredits].forEach((s) => {
    if (s.customerId) neededCustomerIds.add(s.customerId);
    else needsCashCustomer = true;
  });
  const neededVendorIds = new Set();
  purchases.forEach((p) => neededVendorIds.add(p.supplierId));
  purchasePayments.forEach((p) => neededVendorIds.add(p.purchase.supplierId));
  const neededItemKeys = new Set();
  [...sales, ...saleCredits, ...purchases].forEach((t) =>
    t.items.forEach((i) =>
      neededItemKeys.add(itemLocalId(i.productId, i.subProductId)),
    ),
  );

  const [customersRaw, vendorsRaw, productsRaw] = await Promise.all([
    prisma.customer.findMany({
      where: {
        OR: [
          { id: { in: [...neededCustomerIds] } },
          { createdAt: { gte: sinceDate } },
          { updatedAt: { gte: sinceDate } },
        ],
      },
    }),
    prisma.supplier.findMany({
      where: {
        OR: [
          { id: { in: [...neededVendorIds] } },
          { createdAt: { gte: sinceDate } },
          { updatedAt: { gte: sinceDate } },
        ],
      },
    }),
    prisma.product.findMany({
      select: {
        id: true,
        productCode: true,
        name: true,
        generic: true,
        description: true,
        sellPrice: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        category: { select: { name: true } },
        unitOfMeasure: { select: { name: true, symbol: true } },
        subProducts: {
          select: {
            id: true,
            subProductCode: true,
            name: true,
            sellPrice: true,
            isActive: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    }),
  ]);

  // Peachtree IDs: keep the ones already given, make new ones that don't clash
  const takenCustomerIds = new Set(
    [...customerLinks.values()].map((l) => l.peachtreeId).filter(Boolean),
  );
  const takenVendorIds = new Set(
    [...vendorLinks.values()].map((l) => l.peachtreeId).filter(Boolean),
  );
  const newCustomerId = makeIdAllocator('C', takenCustomerIds);
  const newVendorId = makeIdAllocator('V', takenVendorIds);
  const customerPeachtreeId = new Map();
  const vendorPeachtreeId = new Map();

  // A master record is waiting when it was never sent, failed, or changed
  // here after it was sent.
  const masterState = (link, updatedAt) => {
    if (!link || link.status === 'FAILED') return 'new';
    if (link.status === 'SKIPPED') return null;
    if (link.syncedAt && updatedAt && updatedAt > link.syncedAt)
      return 'changed';
    return null;
  };

  const customers = [];
  customersRaw.forEach((c) => {
    const link = customerLinks.get(c.id);
    const peachtreeId = link?.peachtreeId || newCustomerId(c.id);
    customerPeachtreeId.set(c.id, peachtreeId);
    const state = masterState(link, c.updatedAt);
    if (!state) return;
    customers.push({
      entityType: 'customer',
      localId: c.id,
      peachtreeId,
      state,
      reference: peachtreeId,
      date: c.createdAt,
      description: c.companyName || c.name,
      amount: null,
      sync: linkInfo(link),
      data: {
        name: c.companyName || c.name,
        contactName: c.companyName ? c.name : null,
        phone1: c.phone1,
        phone2: c.phone2,
        tinNumber: c.tinNumber,
        address: c.address,
      },
    });
  });
  if (needsCashCustomer) {
    const link = customerLinks.get(CASH_CUSTOMER_LOCAL_ID);
    customerPeachtreeId.set(CASH_CUSTOMER_LOCAL_ID, 'CASH');
    if (masterState(link, null)) {
      customers.push({
        entityType: 'customer',
        localId: CASH_CUSTOMER_LOCAL_ID,
        peachtreeId: 'CASH',
        state: 'new',
        reference: 'CASH',
        date: null,
        description: 'Cash / walk-in customer',
        amount: null,
        sync: linkInfo(link),
        data: {
          name: 'Cash Customer',
          contactName: null,
          phone1: null,
          phone2: null,
          tinNumber: null,
          address: null,
        },
      });
    }
  }
  // Customers of old sales (credit memos) that were sent before
  [...saleCredits].forEach((s) => {
    if (s.customerId && !customerPeachtreeId.has(s.customerId)) {
      const link = customerLinks.get(s.customerId);
      customerPeachtreeId.set(
        s.customerId,
        link?.peachtreeId || newCustomerId(s.customerId),
      );
    }
  });

  const vendors = [];
  vendorsRaw.forEach((v) => {
    const link = vendorLinks.get(v.id);
    const peachtreeId = link?.peachtreeId || newVendorId(v.id);
    vendorPeachtreeId.set(v.id, peachtreeId);
    const state = masterState(link, v.updatedAt);
    if (!state) return;
    vendors.push({
      entityType: 'vendor',
      localId: v.id,
      peachtreeId,
      state,
      reference: peachtreeId,
      date: v.createdAt,
      description: v.name,
      amount: null,
      sync: linkInfo(link),
      data: {
        name: v.name,
        contactName: v.contactName,
        phone: v.phone,
        email: v.email,
        address: v.address,
        city: v.city,
        country: v.country,
        tinNumber: v.tinNumber,
      },
    });
  });

  // Items: every product and every sub-product (variant) is its own item
  const itemPeachtreeId = new Map();
  const items = [];
  const takenItemIds = new Set();
  productsRaw.forEach((p) => {
    const unit = p.unitOfMeasure?.symbol || p.unitOfMeasure?.name || null;
    const entries = [
      {
        key: itemLocalId(p.id, null),
        productName: p.name,
        variantName: null,
        code: p.productCode,
        id: p.id,
        name: p.name,
        price: p.sellPrice,
        isActive: p.isActive,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      },
      ...p.subProducts.map((sp) => ({
        key: itemLocalId(p.id, sp.id),
        code: sp.subProductCode,
        id: sp.id,
        name: `${p.name} - ${sp.name}`,
        productName: p.name,
        variantName: sp.name,
        price: sp.sellPrice ?? p.sellPrice,
        isActive: sp.isActive && p.isActive,
        createdAt: sp.createdAt,
        updatedAt: sp.updatedAt > p.updatedAt ? sp.updatedAt : p.updatedAt,
      })),
    ];
    entries.forEach((e) => {
      const link = itemLinks.get(e.key);
      const peachtreeId = link?.peachtreeId || toPeachtreeCode(e.code, e.id);
      if (!link && takenItemIds.has(peachtreeId)) {
        warnings.push(
          `Item code ${peachtreeId} is used twice after shortening to ${MAX_ID} characters`,
        );
      }
      takenItemIds.add(peachtreeId);
      itemPeachtreeId.set(e.key, peachtreeId);
      const needed = neededItemKeys.has(e.key);
      const recent = e.createdAt >= sinceDate || e.updatedAt >= sinceDate;
      if (!needed && !recent) return;
      const state = masterState(link, e.updatedAt);
      if (!state) return;
      items.push({
        entityType: 'item',
        localId: e.key,
        peachtreeId,
        state,
        reference: peachtreeId,
        date: e.createdAt,
        description: e.name,
        amount: e.price === null || e.price === undefined ? null : num(e.price),
        sync: linkInfo(link),
        data: {
          code: e.code,
          name: e.name,
          productName: e.productName,
          variantName: e.variantName,
          description: p.description || p.generic || null,
          category: p.category?.name || null,
          unit,
          price:
            e.price === null || e.price === undefined ? null : num(e.price),
          isActive: e.isActive,
        },
      });
    });
  });

  // ---- Shape the transactions -----------------------------------------------
  const lineOut = (i) => ({
    itemId:
      itemPeachtreeId.get(itemLocalId(i.productId, i.subProductId)) ||
      toPeachtreeCode(
        i.subProduct?.subProductCode || i.product?.productCode,
        i.subProductId || i.productId,
      ),
    description: i.subProduct
      ? `${i.product?.name} - ${i.subProduct.name}`
      : i.product?.name,
    quantity: num(i.quantity),
    unitPrice: num(i.unitPrice),
    amount: round2(i.totalPrice),
    unit: i.unitOfMeasure?.symbol || i.unitOfMeasure?.name || null,
  });

  const saleOut = (s, entityType, link) => {
    const customerKey = s.customerId || CASH_CUSTOMER_LOCAL_ID;
    const customerName = s.customer
      ? s.customer.companyName || s.customer.name
      : 'Cash Customer';
    const isCredit = entityType === 'saleCredit';
    const reference = isCredit ? `CM-${s.invoiceNo}` : s.invoiceNo;
    return {
      entityType,
      localId: s.id,
      peachtreeId: reference,
      state: 'new',
      reference,
      date: isCredit ? s.updatedAt : s.saleDate,
      description: `${customerName}${
        s.source === 'ECOMMERCE' ? ' (online)' : ''
      }`,
      amount: round2(s.grandTotal),
      sync: linkInfo(link),
      data: {
        invoiceNo: reference,
        appliesToInvoiceNo: isCredit ? s.invoiceNo : null,
        isCreditMemo: isCredit,
        date: isCredit ? s.updatedAt : s.saleDate,
        status: s.saleStatus,
        customerId: customerPeachtreeId.get(customerKey) || 'CASH',
        customerName,
        branch: s.branch?.name || null,
        source: s.source,
        onlineOrderNumber: s.externalOrderNumber,
        notes: s.notes,
        subTotal: round2(s.subTotal),
        discount: round2(s.discount),
        vat: round2(s.vat),
        grandTotal: round2(s.grandTotal),
        lines: s.items.map(lineOut),
      },
    };
  };

  const transactions = [
    ...sales.map((s) => saleOut(s, 'sale', saleLinks.get(s.id))),
    ...saleCredits.map((s) => saleOut(s, 'saleCredit', creditLinks.get(s.id))),
    ...purchases.map((p) => ({
      entityType: 'purchase',
      localId: p.id,
      peachtreeId: p.invoiceNo,
      state: 'new',
      reference: p.invoiceNo,
      date: p.purchaseDate,
      description: p.supplier?.name,
      amount: round2(p.grandTotal),
      sync: linkInfo(purchaseLinks.get(p.id)),
      data: {
        invoiceNo: p.invoiceNo,
        date: p.purchaseDate,
        vendorId: vendorPeachtreeId.get(p.supplierId),
        vendorName: p.supplier?.name,
        store: p.store?.name || null,
        notes: p.notes,
        subTotal: round2(p.subTotal),
        grandTotal: round2(p.grandTotal),
        lines: p.items.map((i) => ({
          ...lineOut(i),
          batchNumber: i.batch?.batchNumber || null,
        })),
      },
    })),
    ...purchasePayments.map(({ purchase: p, localId, amount, link }) => {
      const n = localId.split('#')[1];
      // Check number: PAY-<invoice>-<n>; a long invoice number is cut, the
      // payment number is always kept so payments stay apart
      const suffix = `-${n}`;
      const invoicePart = String(p.invoiceNo)
        .toUpperCase()
        .slice(0, MAX_ID - 4 - suffix.length);
      const reference = `PAY-${invoicePart}${suffix}`;
      return {
        entityType: 'purchasePayment',
        localId,
        peachtreeId: reference,
        state: 'new',
        reference,
        // No payment date is stored here; the last change of the purchase
        // is the closest we have
        date: p.updatedAt,
        description: `${p.supplier?.name} - payment on ${p.invoiceNo}`,
        amount,
        sync: linkInfo(link),
        data: {
          reference,
          date: p.updatedAt,
          vendorId: vendorPeachtreeId.get(p.supplierId),
          vendorName: p.supplier?.name,
          appliesToInvoiceNo: p.invoiceNo,
          amount,
          totalPaid: round2(p.amountPaid),
          purchaseTotal: round2(p.grandTotal),
        },
      };
    }),
  ];

  const records = [...customers, ...vendors, ...items, ...transactions];
  const counts = ENTITY_TYPES.reduce((acc, t) => {
    acc[t] = records.filter((r) => r.entityType === t).length;
    return acc;
  }, {});

  return {
    since: sinceDate,
    generatedAt: new Date(),
    counts,
    warnings,
    records,
  };
};

/**
 * Store what the desktop app did with each record.
 * results: [{ entityType, localId, status, peachtreeId?, method?, message?,
 *             amount?, fileName? }]
 */
const saveResults = async (results) => {
  if (!Array.isArray(results) || results.length === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'results must be a list');
  }
  if (results.length > 2000) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'At most 2000 results a call');
  }
  const statuses = ['SENT', 'EXPORTED', 'FAILED', 'SKIPPED'];
  results.forEach((r, i) => {
    if (!ENTITY_TYPES.includes(r?.entityType)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `results[${i}].entityType must be one of ${ENTITY_TYPES.join(', ')}`,
      );
    }
    if (!r.localId || String(r.localId).length > 80) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `results[${i}].localId is missing or too long`,
      );
    }
    if (!statuses.includes(r.status)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `results[${i}].status must be one of ${statuses.join(', ')}`,
      );
    }
  });

  const now = new Date();
  await prisma.$transaction(
    results.map((r) => {
      const failed = r.status === 'FAILED';
      const common = {
        status: r.status,
        method: r.method ? String(r.method).slice(0, 16) : null,
        fileName: r.fileName ? String(r.fileName).slice(0, 255) : null,
        lastError: failed ? String(r.message || 'Failed').slice(0, 5000) : null,
      };
      const peachtreeId = r.peachtreeId
        ? String(r.peachtreeId).slice(0, 40)
        : undefined;
      const amount =
        r.amount === null || r.amount === undefined
          ? undefined
          : round2(r.amount);
      return prisma.peachtreeLink.upsert({
        where: {
          entityType_localId: {
            entityType: r.entityType,
            localId: String(r.localId),
          },
        },
        create: {
          entityType: r.entityType,
          localId: String(r.localId),
          peachtreeId: peachtreeId ?? null,
          amount: amount ?? null,
          attempts: 1,
          syncedAt: failed ? null : now,
          ...common,
        },
        update: {
          ...common,
          ...(peachtreeId !== undefined ? { peachtreeId } : {}),
          ...(amount !== undefined ? { amount } : {}),
          attempts: { increment: 1 },
          ...(failed ? {} : { syncedAt: now }),
        },
      });
    }),
  );
  return { saved: results.length };
};

/** Forget the sync state of records so they are offered again. */
const resetRecords = async (records) => {
  if (!Array.isArray(records) || records.length === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'records must be a list');
  }
  const result = await prisma.peachtreeLink.deleteMany({
    where: {
      OR: records.map((r) => ({
        entityType: String(r.entityType),
        localId: String(r.localId),
      })),
    },
  });
  return { reset: result.count };
};

/** Records already handled, newest first (for the app's History tab). */
const getHistory = async ({
  entityType,
  status,
  search,
  page = 1,
  limit = 100,
}) => {
  const take = Math.min(Math.max(Number(limit) || 100, 1), 500);
  const skip = (Math.max(Number(page) || 1, 1) - 1) * take;
  const where = {
    ...(entityType ? { entityType: String(entityType) } : {}),
    ...(status ? { status: String(status) } : {}),
    ...(search
      ? {
          OR: [
            { peachtreeId: { contains: String(search) } },
            { localId: { contains: String(search) } },
            { fileName: { contains: String(search) } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.peachtreeLink.count({ where }),
    prisma.peachtreeLink.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      skip,
      take,
    }),
  ]);
  return {
    total,
    page: Math.max(Number(page) || 1, 1),
    rows: rows.map((r) => ({
      ...r,
      amount: r.amount === null ? null : num(r.amount),
    })),
  };
};

module.exports = {
  ENTITY_TYPES,
  getPending,
  saveResults,
  resetRecords,
  getHistory,
  toPeachtreeCode,
};
