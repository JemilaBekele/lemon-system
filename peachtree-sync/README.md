# Peachtree Sync

Desktop app that takes transactions from the stock system and gets them into Peachtree 2010.

It finds everything not yet in Peachtree: sales invoices, credit memos (cancelled or returned sales that were already sent), purchases, supplier payments, and the customers, vendors and items they use. It then writes them to Peachtree:

- **CSV import files** (default, supported by Sage): one numbered file per type, imported with Peachtree's **File → Select Import/Export**.
- **Direct mode** (experimental, off by default): customers, vendors and items go straight into Peachtree through its internal library. Transactions always use import files for now.

You can run it by hand (choose rows, click **Send selected**) or in **automatic mode**, which sends waiting records every few minutes.

Developers: [docs/PEACHTREE_DEVELOPER_GUIDE.md](../docs/PEACHTREE_DEVELOPER_GUIDE.md) explains how to add direct, automatic posting of transactions (proven on a test copy, not yet in this app).

Background and decisions: [docs/PEACHTREE_INTEGRATION_PLAN.md](../docs/PEACHTREE_INTEGRATION_PLAN.md).

---

## How it works

```
Stock system (MySQL)  ──►  backend /api/integration/peachtree/*  ──►  Peachtree Sync  ──►  import files  ──►  Peachtree
                           (what is waiting, what was sent)            (this app)          or direct
```

- The backend works out what is waiting. A record waits until it has a row in the `peachtree_links` table that says it was sent, exported or skipped.
- After each run the app stores the result for every record, so nothing is sent twice. Failed records stay waiting.
- Order is always: customers → vendors → items → sales → credit memos → purchases → payments. Sending a sale brings along its customer and items if they are still waiting. A sale is held back while its customer or items have not made it.

What counts as waiting:

| Type | When |
|---|---|
| Sales invoice | sale is Approved, Partially delivered or Delivered, dated on/after the start date |
| Credit memo | a sale already sent was later Cancelled or Returned (cancelled before sending: nothing is sent) |
| Purchase | purchase is Received, dated on/after the start date |
| Supplier payment | "amount paid" on a sent purchase went up; the increase is sent as one payment |
| Customer / vendor / item | used by a waiting transaction, or created/changed since the start date |

---

## Build

Needs the .NET SDK (8 or later) and the .NET Framework 4.8 targeting pack (comes with Visual Studio).

```
cd peachtree-sync
dotnet build -c Release
```

The program is `bin\Release\net48\PeachtreeSync.exe`. Copy the whole `net48` folder to the PC where it will run (`layouts.json` must stay next to the .exe). It is 32-bit on purpose, because Peachtree's libraries are 32-bit.

---

## First-time setup

1. **Backend:** set `INTEGRATION_KEY` in `backend/.env` (any long random text) and restart the backend. Apply the migration with `npx prisma migrate deploy`.
2. Start **PeachtreeSync.exe** and click **Settings...**:
   - **1. Stock system:** backend URL (for example `http://192.168.1.3:5050`) and the same integration key.
   - **2. What to send:** start date (everything earlier is treated as already in Peachtree) and which types to send.
   - **5. CSV import files:** export folder and date format (Peachtree on this PC normally uses `MM/dd/yyyy`).
   - **6. Peachtree G/L accounts:** account IDs from the Peachtree chart of accounts. Until they are set, records that need them stay waiting (they do not count as failures).
3. **Make the column layouts match Peachtree, once per type.** Peachtree imports columns *by position*, so the files must have exactly the columns of your import template, in Peachtree's order:
   1. In Peachtree: **File → Select Import/Export**, pick for example *Accounts Receivable → Sales Journal*, and create a template. On the **Fields** tab, show the fields the app writes (see `layouts.json`). On **Options**, tick *First Row Contains Headings*. Save the template.
   2. **Export** with that template to a file.
   3. In Peachtree Sync: **Tools → Check CSV layout against a Peachtree export...**, choose the type and the exported file. If the columns differ, click **Use the export's headings**.
   4. Repeat for Customer List, Vendor List, Item List, Sales Journal, Purchase Journal and Payments Journal.
4. **Test on a copy of the company.** Back up the company (or copy the company folder), import a first batch into the copy, and check invoices, journals and the general ledger before going live.

---

## Daily use

| Button | What it does |
|---|---|
| **Refresh** | Asks the stock system what is waiting |
| **Send selected** / **Send all waiting** | Writes the records (import files and/or direct) and stores the results |
| **Entered by hand** | The selected records are already in Peachtree: mark them done without sending |
| **Skip** | Never send the selected records |
| **Send again** | Offer records again, for example after an import failed in Peachtree. Only use it when they are **not** in Peachtree, or they will be entered twice. |
| **Open import folder** | Opens the folder of the latest run |
| **Automatic mode** | Sends waiting records every *N* minutes (Settings → 3). When minimized it keeps running in the tray. |

Each run writes a folder such as `Exports\2026-12-17_093000\` with numbered files and a `README.txt` that lists the import order:

```
01_customers.csv        -> Accounts Receivable > Customer List
02_vendors.csv          -> Accounts Payable > Vendor List
03_items.csv            -> Inventory > Item List
04_sales_invoices.csv   -> Accounts Receivable > Sales Journal
05_credit_memos.csv     -> Accounts Receivable > Sales Journal
06_purchases.csv        -> Accounts Payable > Purchase Journal
07_supplier_payments.csv-> Accounts Payable > Payments Journal
```

Import them in that order with the matching saved template.

### Automatic mode rules

- Only types switched on in Settings → 2 are sent.
- A record that failed *Settings → 3 → give up after* times (default 5) is no longer sent automatically. Send it by hand after fixing the cause.
- Customers, vendors or items changed after they were sent are not sent again automatically: Peachtree's import cannot update existing records. They show as **changed**; update them in Peachtree, then click **Entered by hand**.

### Without the window (Windows Task Scheduler)

```
PeachtreeSync.exe --run-once            one automatic run with the saved settings
PeachtreeSync.exe --run-once --all      send everything waiting
PeachtreeSync.exe --run-once --dry-run  write files but store nothing (testing)
PeachtreeSync.exe --check-library       check Peachtree's library loads (no login)
```

Exit code: 0 = ok, 1 = some records failed, 2 = error. The log is in `%APPDATA%\PeachtreeSync\logs\`.

---

## How amounts are written

| Peachtree journal | Header | Lines |
|---|---|---|
| Sales Journal, invoice | A/R amount = sale total (+) | items − (to Sales income), discount + (to Sales discounts), VAT − (to VAT payable) |
| Sales Journal, credit memo | A/R amount − | all lines reversed, quantities negative, *Apply to Invoice Number* = original invoice |
| Purchase Journal | A/P amount − | items + (to Purchases / inventory), batch number in the description |
| Payments Journal | cash amount − | one line + to A/P, *Invoice Paid* = purchase invoice |

Before writing, the app checks that the lines add up to the total, so an entry can never be unbalanced.

**Check against your Peachtree:** the sign conventions, the *Item Class* value (`0` is used for non-stock items) and the date format follow common Peachtree import practice. Confirm them with the layout check and a test import into a copy of the company.

---

## Direct mode (experimental)

Settings → 4 → *Customers, vendors, items* = `DirectExperimental`, plus Settings → 7 → *Company data folder*. The database name is read from the company folder when left empty. A Peachtree user and password are needed only when the company has user security.

- It uses Peachtree's internal library (`Sage.Peachtree.BusinessLogic.dll`), the same way Sage's own Integration Services adapter does: log in, mark the company in use (so backup and year-end wait), load or create the record, validate, save with the audit note "Peachtree Sync", log out. The library is undocumented and not supported by Sage for outside programs.
- It refuses to run until **Direct mode tested on a copy** is ticked.
- **Tools → Test Peachtree login** logs in and reads a few things. It writes nothing.
- This version of the app never writes transactions directly. They always go into import files.

### Phase 0 test on a copy

1. Copy a company folder (a sample such as `Company\BCS` is fine) to a new folder, e.g. `Company\ptsyncts`.
2. Open the copy **once in Peachtree** (File → Open Company → Browse → the new folder), then close Peachtree. That registers the copy's Pervasive database name on this PC; logging in fails with Btrieve error 2301 until then.
3. Read-only check:
   ```
   PeachtreeSync.exe --probe --company "C:\Program Files (x86)\Sage Software\Peachtree\Company\ptsyncts"
   ```
4. Write check (copy only): saves the test customer `PTSYNC-TEST` and reads it back.
   ```
   PeachtreeSync.exe --probe --company "...\Company\ptsyncts" --write --confirm-copy
   ```
5. Open the copy in Peachtree: Maintain → Customers/Prospects → `PTSYNC-TEST`, and Reports → Company → Audit Trail.

The Peachtree password and the integration key are stored encrypted for the current Windows user.
