# Peachtree Integration Plan

How sales, purchases, customers, suppliers and products from the stock system (lemon-system, MySQL) get into Peachtree automatically.

Status: **first version built** (section 9); **automatic posting of transactions proven on a test copy** (section 11). Last updated 2026-12-20.

**Developers: start with [PEACHTREE_DEVELOPER_GUIDE.md](PEACHTREE_DEVELOPER_GUIDE.md).** This plan is the history of how we got there; where they differ, follow the guide.

---

## 0. Summary

- **Yes, automatic loading looks possible**, even without a Sage developer key.
- The official Peachtree SDK (COM) is installed, but it needs an application name and key issued by Sage, and **we expect we can't get one**.
- Inside **Sage Integration Services** we found that Sage's own adapter talks to Peachtree through Peachtree's **internal .NET library** (`Sage.Peachtree.BusinessLogic.dll`). That library logs in with a **normal Peachtree user and password** and has `SalesInvoice`, `PurchaseInvoice`, `CashReceipt`, `Customer`, `Vendor` and `InventoryItem` objects with `Validate()` and `Save()`.
- **Plan:** test that library on a **copy** of the company. If it posts correctly, it becomes the fully automatic route. A **CSV export + manual import** is built as well, as the supported fallback.
- **Never** write directly into the Pervasive database files.

---

## 1. What is installed on this PC

All checked on this machine:

| Item | What we found |
|---|---|
| Peachtree edition | **Peachtree Quantum Accountants' Edition 2010** (release 17, `peachw.exe` 2010.0.00.0724), 32-bit |
| Database engine | **Pervasive PSQL Workgroup** (`psqlWGE` service, running) |
| Company folders | `C:\Program Files (x86)\Sage Software\Peachtree\Company\` → the live companies (plus sample companies) |
| Official SDK (COM) | COM server `PeachtreeAccounting.Login` registered, `Interop.PeachwServer.dll` present |
| Internal .NET libraries | `Sage.Peachtree.BusinessLogic.dll`, `Sage.Peachtree.DataAccess.dll`, `Sage.Peachtree.DataTypes.dll`, `Sage.SBD.ACS.Framework.*.dll` in the Peachtree folder |
| ODBC | Pervasive ODBC drivers plus a `demodata` DSN (32-bit) |
| Sage Integration Services (AIS 2.2) | `C:\Program Files (x86)\Sage Software\Integration Services\`. Installed for Outlook contact sync, services disabled. One empty collaboration named `test` (created 2026-12-16). |

---

## 2. Findings per route

### 2.1 Official SDK (COM): works, but needs a Sage key ❌ (for us)

Read from `Interop.PeachwServer.dll`:

- Login: `Login.GetApplication(sName, sPassword)`. `sName` is the name of the outside program, and `sPassword` is a key that **Sage generates for that name** (issued in the past through the Sage Developer Network).
- After login: `CreateImporter` / `CreateExporter` for XML or CSV, and `Import.ImportAndReturnGUIDs(...)`.
- Objects: customer, vendor and inventory item lists; sales, purchase, cash receipts, payments, adjustments and general journals; chart of accounts.
- **This is not** the Peachtree serial number or license key.
- **We expect we can't get a key** for a 2010 version. Borrowing another vendor's key, or one from the internet, is **not** an option: it is a licensing problem and can stop working at any time.
- A free test is still possible: call `GetApplication` with our own program name and see what Peachtree answers.

### 2.2 Sage Integration Services (AIS): not useful as a platform ❌

- AIS 2.2 is a 2006-era Sage integration server (.NET 2.0, Access/Jet files for logs, license-limited number of "collaborations").
- Its Peachtree adapter (`Sage.Ais.Adapter.Peachtree.V1_1.dll`) only handles **Customers, Vendors and Employees**, for Outlook contact sync. It handles **no invoices, purchases or payments**.
- Using AIS would mean writing two new adapters inside an old platform. That is more work than our own small program, with no gain.

### 2.3 Peachtree internal .NET library: **the key finding** ✅ (to be tested)

The AIS Peachtree adapter does **not** use the COM SDK. It references:

```
Sage.Peachtree.BusinessLogic        2010.0.0.724
Sage.Peachtree.DataTypes            2010.0.0.724
Sage.SBD.ACS.Framework.BusinessLogic / Common / DataTypes  3.3.1.17
Sage.Peachtree.OutlookSync.InteropWrapper
```

It shows a login form with **"Peachtree User"**, **"Peachtree Password"** and **"Pervasive Server"**. **No Sage key.**

Read from `Sage.Peachtree.BusinessLogic.dll`:

- **Login:**
  ```
  CompanySession.Instance.LoginExternalUser(server, database, peachtreeUser, password, dataPath)
  CompanySession.Instance.LoginExternalTrustedUser(server, database, peachtreeUser, dataPath)
  ```
- **Business objects** (730 types in total), among them:
  `Customer`, `Vendor`, `InventoryItem`, `SalesInvoice` / `SalesInvoiceDetail`, `PurchaseInvoice` / `PurchaseInvoiceDetail`, `CashReceipt` / `CashReceiptDetail`, `CustomerCreditMemoDetail`, `VendorCreditMemo`, `SalesOrder`, `PurchaseOrder`, `SalesTaxCode`, `SalesTaxAuthority`
- **`SalesInvoice`** (base class `AccountingInvoice`) has `LoadDefaults()`, `Validate()`, `Save()`, `Delete()`, `TrxIsPosted`, `PostOrder`, and the events `Validating`, `Saved` and `ValidationProblemEvent`.
- The adapter respects Peachtree's own security, with messages like *"The current Peachtree user does not have permission to edit Peachtree customer data"* and *"Unable to acquire single user lock"*. So user rights and locks still apply. That's good.

**What this means:** a small C# program on this PC can log in as a Peachtree user and create customers, items, sales invoices, purchases and receipts through the same objects Peachtree's own screens use. That would be **fully automatic, with no key**.

**Not yet confirmed (must test):**
1. That `Save()` on an invoice **posts** to the journals and the general ledger correctly, the same as entering it on screen.
2. Which fields are required and how lines, tax and GL accounts are set.
3. Whether it works while other users have the company open (Quantum is multi-user).
4. Which `server` / `database` values to pass (Pervasive Workgroup on this PC).

**Catches:**
- **Undocumented and unsupported by Sage.** Usage is worked out by testing, and Sage won't help with problems.
- **Tied to version 2010.0.0.724.** An upgrade can break it (unlikely to matter, since 2010 is no longer updated).
- **Licensing:** using your own licensed copy for your own data is reasonable, but check Sage's license terms on using internal components before go-live.
- Some of the classes in the `Sage.Peachtree.Import` library are only for importing QuickBooks files. They are not a general import we can call.

### 2.4 CSV file + manual import: supported fallback ✅

- The backend creates CSV files in Peachtree's import layout (customers, vendors, items, sales journal, purchase journal, receipts, payments).
- The accountant imports them through **File → Select Import/Export**, using a template saved once. About 2–5 minutes a day.
- It needs no key, is fully supported, and the accountant sees what goes in.
- It can later be made fully automatic with **screen automation** (a script that clicks the import screen), but that breaks easily: popups, logged-in desktop, updates. Last resort only.

### 2.5 Direct database writes: never ❌

Peachtree's ODBC access is read-only by design. Writing the Pervasive/Btrieve files directly skips posting, the GL, the audit trail and period checks, and can corrupt the company. **ODBC read-only** is fine for checks and reconciliation reports.

### Route overview

| Route | Automatic | Key needed | Supported by Sage | Status |
|---|---|---|---|---|
| Official SDK (COM) | Yes | **Yes** | Yes | Blocked (no key) |
| Integration Services | Partly (contacts only) | No | Yes | Not useful |
| **Internal .NET library** | **Yes** | **No** | No | **Main route, to test** |
| **CSV + manual import** | Half | No | Yes | **Fallback, build anyway** |
| Screen automation of import | Yes | No | n/a | Last resort |
| Direct DB writes | Yes | No | No | Never |

---

## 3. Target architecture

```
 ┌───────────────────────────┐        HTTPS + X-Integration-Key        ┌──────────────────────────────────┐
 │ Stock backend (Node, 5050)│  ◄────────── GET  pending jobs ───────  │  Peachtree Agent                 │
 │                           │  ◄────────── POST job result ─────────  │  (C# .NET Framework, x86,        │
 │  Sell / Purchase / ...    │                                          │   Windows service, this PC)      │
 │      │ same DB transaction │                                          │        │                         │
 │      ▼                    │                                          │        ▼ Sage.Peachtree.          │
 │  IntegrationOutbox        │                                          │          BusinessLogic.dll        │
 │  PeachtreeLink (id map)   │  ── CSV export (fallback, manual) ──►    │  Peachtree 2010 → Pervasive       │
 └───────────────────────────┘                                          └──────────────────────────────────┘
```

### Why a separate C# agent and not Node

- Peachtree's libraries are **32-bit .NET Framework** (and COM). Node 26 cannot load them.
- A small **C# (.NET Framework 4.x, x86)** program runs from (or next to) the Peachtree folder and references the Peachtree DLLs directly.
- The agent runs **on a PC where Peachtree is installed** and can reach the company folder.
- The agent **pulls** work from the backend, so the Peachtree PC needs no open ports.

### Flow for one record

1. Something happens in the stock system, for example a sale is approved. **In the same database transaction**, the backend writes a row to `IntegrationOutbox` (`type = "peachtree.sale"`, `aggregateId = sell.id`, payload = everything Peachtree needs). The table already exists in `schema.prisma` and nothing uses it yet.
2. Every N minutes the agent calls `GET /api/integration/peachtree/jobs?limit=20` and gets `PENDING` rows with `nextAttemptAt <= now`, oldest first. **Master data (customer, vendor, item) always goes before transactions that use it.**
3. For each job, the agent:
   1. **checks first** whether Peachtree already has it (by invoice/reference number), so a retry never posts twice,
   2. creates the object (`SalesInvoice`, etc.), fills it, runs `Validate()`, then `Save()`,
   3. reports `POST /api/integration/peachtree/jobs/:id/result` with `{ ok, peachtreeId, error }`.
4. The backend marks the row `SENT` and stores the Peachtree id in `PeachtreeLink`, or keeps it `PENDING` with `attempts + 1` and a backoff. After 5 failures it becomes `FAILED` and shows on an admin screen with a **Retry** button.
5. Saving a sale in the stock system **never fails because Peachtree is closed or offline**. The job just waits.

### Backend work (Node)

- New table **`PeachtreeLink`** `{ entityType, localId, peachtreeId, syncedAt }`. Unique on `(entityType, localId)` and on `(entityType, peachtreeId)`.
- New **`PeachtreeSettings`**: GL account numbers, tax code, default "CASH" customer, company, on/off switch, start date.
- Write outbox rows at these points (all inside the existing transactions):

  | Event | Where in the code today | Outbox type |
  |---|---|---|
  | Sale approved / delivered | `Sell.service.js` → `updateSaleStatus`, `completeSaleDelivery`; `ecommerceOrder.service.js` (approves online orders) | `peachtree.sale` |
  | Sale cancelled / returned after it was sent | `Sell.service.js` → `cancelSale`; returns via `SellStockCorrect.service.js` | `peachtree.sale.credit` |
  | Purchase received | `purchase.service.js` → `acceptPurchase` (status `RECEIVED`) | `peachtree.purchase` |
  | Supplier payment | `purchase.service.js` → `recordPayment` | `peachtree.payment` |
  | Customer / supplier / product created or changed | matching services | `peachtree.customer`, `peachtree.vendor`, `peachtree.item` |
  | Stock correction approved | `StockCorrection.service.js` | `peachtree.adjustment` |

- New routes in `routes/integration.route.js` (they reuse `integrationAuth`): `GET /api/integration/peachtree/jobs`, `POST /api/integration/peachtree/jobs/:id/result`, `POST /api/integration/peachtree/resync` (admin).
- CSV export endpoint (fallback): "Peachtree export" for a date range, holding records not yet in `PeachtreeLink`.
- Admin page **Peachtree sync**: pending/failed jobs with error text, Retry, "Send everything from date X", agent last seen.
- `yearEndReset` / `factoryReset` already clear the outbox. They must **not** clear `PeachtreeLink`, or old records would be sent again.

### Agent work (C#)

- Windows service (tray app first, which is easier to debug). Settings: backend URL, integration key, Peachtree company path, Peachtree user/password (stored encrypted with Windows DPAPI), poll interval.
- Logs in once and keeps the session. Logs in again if Peachtree or the PC restarts.
- One record at a time, so a bad record never blocks the rest.
- Local log file, plus a JSON copy of every job it processed (for audit).
- **Dry-run mode:** loads, fills and validates objects, but does not `Save()`.
- A dedicated Peachtree user (for example `SYNC`) with only the rights it needs, so its entries are easy to spot in the audit trail.

---

## 4. Data mapping

Peachtree ID fields are **max 20 characters**. Uppercase is safest, and there must be no spaces at the edges.

| Stock system | Peachtree | Key used | Notes |
|---|---|---|---|
| `Customer` | Customer | `CUS-` + short code, stored in `PeachtreeLink` | name, phone1/2, address, TIN. Walk-in sales → one **"CASH"** customer |
| `Supplier` | Vendor | `VEN-` + short code | name, contact, phone, email, address, TIN |
| `Product` / `SubProduct` | Inventory item | `productCode` / `subProductCode` (check they fit in 20 chars) | description, unit, sell price, GL sales/inventory/COGS accounts |
| `Sell` (approved/delivered) | Sales invoice | `invoiceNo` → Invoice # | lines = `SellItem`, discount, VAT, A/R account. Date = `saleDate` |
| Sale cancelled/returned after sync | Credit memo | `CM-` + `invoiceNo` | cancellation **before** sync = nothing is sent |
| `Purchase` (received) | Purchase invoice | `invoiceNo` → Invoice # | lines = `PurchaseItem`, A/P account |
| Purchase `recordPayment` | Payment | `PAY-` + purchase invoice + seq | applied to the purchase invoice |
| Sale payments | Cash receipt | | ⚠ `Sell` has **no payment fields** today; see decision 3 |
| `StockCorrection` | Inventory adjustment | correction id | only if Peachtree tracks quantities (decision 1) |
| Online order delivery fee | extra invoice line to a "Delivery income" GL account | | |

---

## 5. Decisions the owner and accountant must make

1. **Who keeps the stock count?** The stock system already does FIFO by batch.
   - **(a) Recommended:** Peachtree items are set up as **non-stock** (or service) items. Peachtree records sales, purchases, A/R, A/P and VAT. Cost of goods sold comes from the stock system as one **General Journal** entry per day (from `SellItemBatch` costs).
   - **(b)** Peachtree items are **stock items** and Peachtree calculates COGS itself. Quantities and costs will drift from the stock system unless every adjustment is also sent.
2. **Detail or summary?** One Peachtree invoice per sale, or **one summary invoice per shop per day**.
3. **How are sales paid?** Cash, credit, or both? `Sell` has no payment fields. Credit sales need payment fields in the stock system before cash receipts can be sent.
4. **VAT:** rate(s), whether prices are VAT-inclusive, and which Peachtree sales tax code / GL account to use.
5. **GL accounts:** sales, A/R, A/P, inventory or purchases, COGS, VAT payable/receivable, discounts, delivery income, cash/bank per shop or branch.
6. **Which company?** There are several company folders: one per year, one per branch, or copies?
7. **Start date:** history from which date? Everything earlier is treated as already in Peachtree.
8. **Where does the agent run?** This PC, or the accountant's PC (Peachtree must be installed there).
9. **Peachtree user for the sync:** create a dedicated user (for example `SYNC`) with the right permissions.

---

## 6. Phases

### Phase 0: Test the internal library (about 1 day) ← **done, see sections 10 and 11**
Only on a **copy** of one company folder, never the live one.
- [ ] Copy one company folder (which one: decision 6).
- [ ] Small C# x86 console app referencing `Sage.Peachtree.BusinessLogic.dll` and friends. Log in with `LoginExternalUser` using a Peachtree user/password.
- [ ] **Read only:** list customers, items and a few sales invoices. This changes nothing.
- [ ] Create **one test customer** and **one test sales invoice** in the copy.
- [ ] Open the copy in Peachtree: check the invoice, the Sales Journal, the customer ledger and the GL, and that it shows as posted.
- [ ] Repeat for one purchase invoice and one cash receipt.
- [ ] Try it while another user has the company open.
- [ ] Side test (free): call the official SDK `GetApplication` with our own program name and note the answer.
- **Outcome:** if invoices post correctly → main route confirmed. If not → CSV becomes the main route.

### Phase 1: CSV export (fallback, useful right away)
- [ ] Backend "Peachtree export" for a date range → CSV in Peachtree's import layout.
- [ ] The accountant saves the import templates once in **File → Select Import/Export**.
- [ ] Exported records are marked in `PeachtreeLink`, so the next export holds only new ones.

### Phase 2: Outbox and API (backend)
- [ ] Prisma migration: `PeachtreeLink`, `PeachtreeSettings`.
- [ ] Outbox rows at the events in section 3.
- [ ] Jobs/result endpoints plus backoff, `FAILED` state and Retry.
- [ ] Admin sync page.

### Phase 3: Peachtree Agent (C#)
- [ ] Master data first (customer, vendor, item), then sales, purchases, payments.
- [ ] Duplicate check before every save.
- [ ] Dry-run mode, local log, JSON copy per job.
- [ ] Install as a Windows service that starts on boot.

### Phase 4: Pilot and go-live
- [ ] 1–2 weeks against a **copy** of the company. Compare daily totals (sales, VAT, A/R, A/P) between stock reports and Peachtree reports (ODBC read-only can automate this check).
- [ ] Back up the company, switch to live, set the start date.
- [ ] Runbook for the accountant: failed jobs, retry, pausing the sync at period end.

### Phase 5 (optional)
- Daily COGS General Journal entry from batch costs (decision 1a).
- Reconciliation report: stock system vs Peachtree per day.
- Read back customer balances from Peachtree to show in the stock system.

---

## 7. Risks and how we handle them

| Risk | Handling |
|---|---|
| Internal library doesn't post correctly, or behaves oddly | Found in Phase 0 on a copy. CSV route as fallback. |
| Undocumented API, no Sage support | Keep the agent small and well logged. Test every object type on a copy before using it live. |
| Peachtree upgrade breaks the internal library | Pin to 2010. Any upgrade includes re-testing the agent. The CSV route keeps working meanwhile. |
| Peachtree closed, PC off, or single-user lock | Jobs wait in the outbox. Admin page shows "agent offline since …" |
| Period closed / date outside Peachtree's two open years | Peachtree refuses. The job goes to `FAILED` with the message, and the accountant decides. |
| Same record sent twice (retry after timeout) | Duplicate check by invoice/reference number before save, plus unique keys in `PeachtreeLink` |
| Codes longer than 20 characters | Mapping table creates a short Peachtree ID |
| Edits after sync | Lock synced sales (`Sell.locked` exists). Corrections go through cancel/return, which creates a credit memo. |
| Damage to the books during testing | Always test on a **copy** of the company folder. Back up before go-live. |
| Peachtree password stored by the agent | Dedicated `SYNC` user with limited rights, password encrypted with Windows DPAPI |

---

## 8. Next step

1. Pick **which company** to copy for testing, and give a **Peachtree user and password** for it.
2. Run **Phase 0** on that copy.
3. In parallel, the owner and accountant answer the decisions in section 5 (above all GL accounts, VAT and payments).

---

## 9. Build status (2026-12-17)

### What was built

| Part | Where | What it does |
|---|---|---|
| Sync state table | `backend/prisma/schema.prisma` → `PeachtreeLink`, migration `20261216120000_peachtree_links` | One row per record sent / exported / failed / skipped. Never cleared by year-end or factory reset. |
| Backend API | `backend/src/services/peachtree.service.js`, `backend/src/routes/peachtree.route.js` | `GET /api/integration/peachtree/pending`, `POST .../results`, `POST .../reset`, `GET .../history`. Uses the existing `X-Integration-Key`. |
| Desktop app | `peachtree-sync/` (C#, .NET Framework 4.8, 32-bit, WinForms) | Waiting list, history, log; send selected / send all / entered by hand / skip / send again; automatic mode with tray icon; CSV import files; experimental direct mode; CSV layout check; `--run-once` for Task Scheduler. See `peachtree-sync/README.md`. |

### Changes from the plan while building

- **No outbox triggers in the services.** The backend works out what is waiting straight from the sales, purchases and `PeachtreeLink` (a record with no "done" row is waiting). This catches every transaction, including ones made by the e-commerce flow, without touching `Sell.service.js` or `purchase.service.js`. The `IntegrationOutbox` table stays unused.
- **Transactions go through CSV import files only.** The internal library is too low-level (GL record numbers, journal keys) to write invoices safely without testing on a copy first. Direct mode covers customers, vendors and items and is off until tested.
- **Supplier payments** are worked out as the increase of `Purchase.amountPaid` since the last payment sent, because the stock system stores only a running total. The payment date is the purchase's last change date (no payment date is stored).
- **Credit memos** are sent only for sales that were already sent and are later Cancelled or Returned. Partial returns (`SellStockCorrection`) are not sent yet.
- **Inventory adjustments** (stock corrections) are not sent, following decision 1a (items are non-stock in Peachtree).

### Decisions taken with the recommended defaults (change them in the app's Settings)

| Decision (section 5) | Default now | Where to change |
|---|---|---|
| 1. Who keeps stock | Stock system. Items are written with *Item Class* `0` (non-stock) | Settings → 5 → Item class value |
| 2. Detail or summary | One Peachtree invoice per sale | (code) |
| 3. How sales are paid | Invoices go to Accounts Receivable. Customer receipts are entered in Peachtree. | (needs payment fields in the stock system first) |
| 4. VAT | Separate invoice line to the VAT payable account | Settings → 6 |
| 5. GL accounts | Empty. Records that need them stay waiting until set. | Settings → 6 |
| 6. Which company | Not chosen. Needed only for direct mode. | Settings → 7 |
| 7. Start date | First day of the current month | Settings → 2 |
| 8. Where the agent runs | Any PC that reaches the backend. Direct mode needs Peachtree on that PC. | — |
| 9. Sync user | For direct mode: a dedicated Peachtree user | Settings → 7 |
| Walk-in sales | One customer `CASH` | (backend) |
| Customer / vendor IDs | `C` / `V` + 8 characters of the record id, kept in `PeachtreeLink` | (backend) |

### Tested on this PC (local dev database, test records removed afterwards)

- Backend endpoints: pending, results, reset, history, wrong key (401), bad input (400).
- First run: customers, vendor, 24 items, 2 invoices (with discount and VAT, and a walk-in sale) and 1 purchase written to files. Lines balance with the totals.
- Cancelled sale that was never sent: not offered. Supplier payment: offered only after its purchase was sent.
- Second run: only the 3,000 payment. Third run: nothing. No record was sent twice.
- After cancelling a sent sale and paying 4,000 more: one credit memo that reverses the invoice, and payment no. 2 of 4,000.
- Missing G/L accounts: records stay waiting with one message, and are not counted as failures. A sale whose items are not in Peachtree yet is held back.
- The desktop window starts (32-bit). Peachtree's internal library loads and all needed types are found (`--check-library`, no login).

### Not tested yet (needs Peachtree and the accountant)

1. **Importing the files into a copy of a company.** Check field order (use **Check CSV layout**), sign conventions, *Item Class* value and date format.
2. **Direct mode login and saving** on a copy of a company (needs a Peachtree user, password and database name).
3. GL account IDs from the real chart of accounts.

---

## 10. Phase 0 progress (2026-12-17)

Done on a copy of Peachtree's **sample company** (Bellwether Garden Supply, `Company\BCS` copied to `Company\ptsyncts`). None of the live companies were opened or touched.

### Confirmed

- **Login works without any Sage key.** `CompanySession.Instance.LoginExternalUser(server, DBN, user, password, folder)` returned `true` and the session read the company name. When the company has no user security, the user and password are passed as empty (`null`), the same way Sage's adapter does.
- **The database name (DBN) must be registered with Pervasive** on this PC, otherwise Btrieve error 2301. Peachtree registers it when it opens a company, and writes it into `CrystalReports.udl` in the company folder. The app now reads it from there. Server = this PC's name.
- **How Sage's adapter writes** (read from its compiled calls, not decompiled): `new Customer()` → `LoadDefaults()` → fill in → `TransactionAuditDescription = "..."` → `Save()`, with the company flagged in use (`CompanySession.FlagCompanyInUse(false)` … `End()`) and `DoesEntityExist` / `Load(Guid)` for existing records. `DuplicateValueException` = ID exists, `NullReferenceException` on save = record locked by another station. The app now follows the same steps.
- **Customer and vendor names live in `Description`** (there is no `Name` property). Fixed in the app.

### First write: done on the copy

The owner-name error (Btrieve 51) went away once Peachtree had opened the copy itself. Peachtree registered it as `BellwetherGardenSupp`, and the app found that name on its own.

- `--probe` (read-only): login, company name, customers on file. OK.
- `--probe --write --confirm-copy`: **created** test customer `PTSYNC-TEST` and read it back. A second run **updated** it. OK.
- Lessons, now in the code:
  - Don't call `Validate()` yourself (it crashes). `Save()` validates and throws `ValidationException` with the problem list, as in Sage's adapter.
  - Call the static `RefreshDefaults()` before `LoadDefaults()`.
  - A **new customer needs a primary contact** (`new Contact()` → `LoadDefaultValuesPrimaryContact()` → customer Guid and address → `Contacts.Add`), or `Save()` fails inside `Customer.OnValidating`.

**To check in Peachtree:** open the copy, look at Maintain → Customers/Prospects → `PTSYNC-TEST` and at the Audit Trail report (note "Peachtree Sync").

### Test sales invoice: saved, posting to be checked in Peachtree

Built by copying the structure of Bellwether's own invoices (read with `tools/phase0/Dump`), saved with `tools/phase0/NewInv`:

- `PTSYNC-INV-2`, customer `PTSYNC-TEST`, dated 3/15/2010 (period 17, the sample company's current period). Lines:
  - Accounts Receivable `11000-00`, +115.00
  - Sales `40000-00`, −100.00 (2 × 50.00)
  - Sales Tax Payable `23100-00`, −15.00 ("VAT 15%")
- Structure: header `LedgerKey` = customer record number, module R, date. `JournalKey` = Sales journal and **period** (from `GLPeriods.GetPeriodForDate`). `TrxIsPosted = 1` (company posts in real time, `PostingType 2`). Line 0 is the A/R line, then lines with `RowNumber`/`DistNumber`. G/L accounts are record numbers (`Account.Load("40000-00").RecordNumber`).
- `Save()` assigned transaction no. 71 (Peachtree's own last ones: 67, 68) and post order 755.
- A first attempt without the period was saved with period 0 and not posted. It was deleted with `SalesInvoice.DeleteSalesInvoice(guid)`.
- A date outside the two open years gives period 0. The app must refuse such dates.

**Open question:** after the save, the library still showed the **old** stored totals: the customer's `Balance`/`LastInvoiceAmount`, and `Account.GetPeriodEndingBalance(17)` for 11000-00 = 181,616.18, 40000-00 = −4,795.00, 23100-00 = −18,988.50. Peachtree's own posting may update those totals, and `Save()` may not. To check in Peachtree, on the copy:

1. Sales/Invoicing → List → open `PTSYNC-INV-2`: lines, total 115.00.
2. Customer `PTSYNC-TEST`: balance 115.00? Customer Ledgers report (March 2010).
3. Sales Journal report, March 2010: `PTSYNC-INV-2` present and balanced.
4. General Ledger Trial Balance, March 2010: A/R 11000-00 should read **181,731.18** if the invoice counts (181,616.18 if not). Sales 40000-00 and 23100-00 should move by 100.00 and 15.00.
5. File → Data Verification (on the copy): any errors?

If all is right, Peachtree reports from the journal and direct posting works. If totals are off, transactions stay on CSV import, or Peachtree's own posting routine must be found.

### Result (checked in Peachtree by the owner, 2026-12-17)

| Check | Result |
|---|---|
| Invoice opens in Sales/Invoicing with its lines | ✅ yes |
| Customer `PTSYNC-TEST` balance 115.00 | ❌ no (stays 0) |
| Sales Journal, March 2010 | ✅ listed |
| Data Verification | ❌ "Account 11000-00 / 23100-00 / 40000-00 does not foot in the General Ledger because of an imbalance in the chart of accounts". Peachtree repaired it with its Chart/Journal synchronisation. |

**Conclusion:** `Save()` writes a correct journal entry, but it **does not post**: the account totals in the chart of accounts and the customer's balance are not updated. Peachtree's screens do that separately. A transaction saved this way leaves the books out of balance until someone runs Data Verification, and even then the customer balance may stay wrong.

**Re-read on 2026-12-20, after Data Verification:** the account totals now include the invoice exactly: 11000-00 = 181,731.18 (+115), 40000-00 = −4,895.00 (−100), 23100-00 = −19,003.50 (−15). The owner also found all three amounts in Peachtree, with the receivable linked to the customer. So the entry itself (accounts, signs, customer link) is right, and the repair corrects the G/L totals. The customer's stored `Balance` and `LastInvoiceAmount` are **still 0**, so the repair does not replace posting. The decision below is unchanged.

**Decision (recommended), replaced by section 11 on 2026-12-20:**
- **Transactions (sales, credit memos, purchases, payments) stay on CSV import.** Peachtree's own import posts them properly. That is what the app does now.
- **Customers, vendors and items may use direct mode.** They carry no balances, and saving them worked and passed Data Verification apart from the invoice above. Turn it on with Settings → 4 = `DirectExperimental` and tick "Direct mode tested on a copy", once the owner is happy with the test customer.
- Finding Peachtree's internal posting routine and calling it would go deeper into undocumented internals with a real risk to the books. Not recommended.

Also learned: while Peachtree runs a single-user task (Data Verification), login fails with `TableLockedException` ("That company is locked"). The app now reports that clearly.


### Code changes

- `PeachtreeLibrary`: DBN read from the company folder, login without a user when security is off, `FlagCompanyInUse()` lock, `Logout()`, clear message for error 2301.
- `DirectPeachtreeWriter`: names in `Description`, company-in-use lock around a batch, audit note "Peachtree Sync", adapter-style error messages, `Probe()`.
- `PeachtreeSync.exe --probe [--company DIR] [--dbn NAME] [--write --confirm-copy]`.
- `PeachtreeLibrary.Save` reports Peachtree's validation problems; `EnsurePrimaryContact` for new customers; `--verbose` prints the full error.

---

## 11. Breakthrough: automatic posting works on the copy (2026-12-20)

**This replaces the section 10 decision that transactions must stay on CSV import.** `Save()` alone still does not post, but Peachtree's own **SmartPosting** engine will post what we save.

- `Company.PostingType` values: 0 = batch, 1 = real time, **2 = SmartPosting**. The test copy uses 2 (section 10 wrongly called that "real time").
- The earlier test invoice was saved with `TrxIsPosted = 1`, which says "already posted". Transactions must be saved with **`TrxIsPosted = 0`** and the right period.
- The Windows service "Peachtree SmartPosting 2010" did not pick the invoice up within a minute. It posts companies queued in the `SmartPostingStatus` table (`InsertTime` set, `Status = 'A'`), and the library's `Save()` does not appear to queue the company.
- So the test called the same public methods the service calls, in `Sage.Peachtree.SmartPostingInterop.dll`: `SetupConfig`, `StoreDBEngineThreadData`, then on an STA thread `SetDBEngineThreadData`, `InitializePAW`, `InitializeGlobalDB`, `OpenCompany(folder)`, `PostAll(info)`, `CloseCompany`.

Result for `PTSYNC-INV-3` (115.00):

| | Before | After |
|---|---|---|
| Posted flag | 0 | 1 |
| Accounts Receivable 11000-00 | 181,731.18 | 181,846.18 |
| Sales 40000-00 | −4,895.00 | −4,995.00 |
| Sales Tax Payable 23100-00 | −19,003.50 | −19,018.50 |
| Customer balance | 0.00 | 115.00 |

`PostedCount = 1`, `ReasonForFinish = ProcessedAll`. A second run must post 0 (checked the same day). `PTSYNC-INV-2` is still missing from the customer balance, because it was saved as already posted.

**Still to prove, on the copy:** Data Verification is clean after this; invoices with item lines and discount; credit memos; purchases; supplier payments applied to a purchase; posting while users have the company open; what a failed posting leaves behind; companies with `PostingType` 0 or 1 (the engine has a `NotSPCompany` result), including which type the real companies use. `PostAll` posts **everything** unposted in the company, not only our records. It is undocumented and unsupported by Sage. Back up before any first use on a real company.

Import files for the CSV route were also prepared (customer, vendor, item, invoice, purchase, payment, dated 3/16/2010). CSV stays as the fallback.

### Purchase and supplier payment: work on the copy (2026-12-20)

The owner ran Data Verification after the posted sales invoice: **no errors**. Then, with tools `PurPay` + `Post`, posting after each step:

| Step | Cash 10200-00 | A/P 20000-00 | Expense 75500-00 | Vendor balance | Bill paid |
|---|---|---|---|---|---|
| Start | 23,386.02 | −96,856.06 | 2,873.42 | – | – |
| Purchase `PTSYNC-PUR-1`, 200.00 | 23,386.02 | −97,056.06 | 3,073.42 | 200.00 | 0.00 |
| Payment `PTSYNC-PAY-1`, 80.00 | 23,306.02 | −96,976.06 | 3,073.42 | 120.00 | 80.00 |
| Payment `PTSYNC-PAY-2`, 120.00 | 23,186.02 | −96,856.06 | 3,073.42 | 0.00 | 200.00, completed 3/16/2010 |

- New vendor `PTSYNC-VEND` saved directly (first direct vendor test).
- Posting also sets the bill's `AmountPaid`, `CompletedDate` and `LastActivityDate`, and the vendor's last invoice/payment fields.
- A payment is tied to its bill by `LinkToAnotherTrx` = the bill's `PostOrder`, plus `InvNumForThisTrx` and the header's `TotalInvoicePaid`.
- Our tool refuses a payment larger than what is open. Whether Peachtree itself would refuse it is not known.
- Posting again posted 0. The main data files of the live companies did not change.

The purchase line was a plain expense line, **not an inventory item**. Still to prove: Data Verification after these purchases and payments, lines with items (sales and purchases), credit memos, discounts, posting while users are working, and recovery from a failed posting.

The owner ran Data Verification after the purchases and payments: **no errors**.

### Item lines, discount and credit memo: work on the copy (2026-12-20)

Two non-stock items (`Class` 0) were created directly, then used in transactions with tools `ItemTest` + `Post`, posting after each step:

| Step | A/R 11000-00 | Sales 40000-00 | Discounts 49000-00 | Sales tax 23100-00 | Purchases 50000-00 | A/P 20000-00 | Customer balance | Vendor balance |
|---|---|---|---|---|---|---|---|---|
| Start | 181,846.18 | −4,995.00 | 135.93 | −19,018.50 | −68.50 | −96,856.06 | 115.00 | 0.00 |
| Invoice `PTSYNC-I-INV-1`, 207.00 (3 × 50 + 2 × 25 − 20 discount + 27 VAT) | 182,053.18 | −5,195.00 | 155.93 | −19,045.50 | −68.50 | −96,856.06 | 322.00 | 0.00 |
| Purchase `PTSYNC-I-PUR-1`, 100.00 (5 × 20) | 182,053.18 | −5,195.00 | 155.93 | −19,045.50 | 31.50 | −96,956.06 | 322.00 | 100.00 |
| Credit memo `PTSYNC-I-CM-1`, −207.00 | 181,846.18 | −4,995.00 | 135.93 | −19,018.50 | 31.50 | −96,956.06 | 115.00 | 100.00 |

- Item quantity on hand stayed 0 and the inventory account 12000-00 stayed at 23,691.76, as wanted: only the stock system tracks stock.
- Each post: `PostedCount` 1, no error. Posting again posted 0.
- The credit memo is an open credit on the customer. It is not yet applied to the invoice.

**Data Verification after the item tests has not been run yet.**
