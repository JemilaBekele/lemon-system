# Peachtree Integration: Developer Guide

For the developer who builds the final Peachtree integration into lemon-system. It covers what already exists, how Peachtree 2010 accepts and posts transactions, what is left to build, and how to test it safely.

Last updated 2026-12-20. Every result here comes from tests on a **copy of Peachtree's sample company** (Bellwether Garden Supply). Nothing has been written to a real company yet.

## 1. Summary

- **Goal:** sales, credit memos, purchases and supplier payments from lemon-system appear in Peachtree automatically, posted, with the right customer, vendor and account balances.
- **It works on the test copy.** A C# program saves the transaction through Peachtree's own internal library, then runs Peachtree's own SmartPosting engine to post it.
- **What exists:** the backend API, a Windows app (`peachtree-sync/`) that writes customers, vendors and items directly and puts transactions in CSV files, and small test tools that write and post every transaction type.
- **What you build:** move the transaction code from the test tools into the app, add posting, make retries safe, and let several systems connect, each with its own company (section 8).
- **Recommended form:** a Windows desktop app that works as a **bridge**. Several systems can connect to it, and each system has its own Peachtree company selected. lemon-system is the first. Build on `peachtree-sync/`, which is already a desktop app but handles one system and one company today.
- **The risk:** the internal library and the posting engine are undocumented, and Sage does not support outside programs using them. Work on a copy, and keep CSV import as the fallback.

### The four rules that matter most

1. **Test only on a copy** of a company, and prove that your login points at the copy (section 3).
2. **Save with `TrxIsPosted = 0`, then post.** `Save()` alone does not update account or customer balances. Saving with `1` means "already posted", so it never gets posted and the books go out of balance.
3. **Before saving, check whether the transaction is already in Peachtree.** Otherwise a crash between saving and reporting creates a duplicate.
4. **Never write to the Pervasive/Btrieve data files directly.**

## 2. How the parts fit together

This shows one system. With several, each has its own backend and its own company, and they share one bridge (section 8, step 5).

```
lemon-system backend (Node, MySQL)
   GET  /api/integration/peachtree/pending     what is waiting
   POST /api/integration/peachtree/results     what happened to each record
        │
        ▼
PeachtreeSync.exe (C#, 32-bit, on a PC with Peachtree installed)
   1. save    Sage.Peachtree.BusinessLogic.dll       customers, vendors, items, transactions
   2. post    Sage.Peachtree.SmartPostingInterop.dll updates account and party balances
        │
        ▼
Peachtree 2010 company (Pervasive database)
```

The writer is in C# because Peachtree's libraries are 32-bit .NET and can't be loaded from Node. It is a desktop app, not a web page, because it must run on a PC that has Peachtree and can reach the company files. The accountant can also see what is waiting, send by hand, or turn on automatic mode.

| Path | What it is | State |
|---|---|---|
| `backend/src/services/peachtree.service.js` | Works out what is waiting, stores results | Done |
| `backend/src/routes/peachtree.route.js` | `pending`, `results`, `reset`, `history` | Done |
| `PeachtreeLink` in `backend/prisma/schema.prisma` | One row per record sent (table `peachtree_links`) | Done |
| `peachtree-sync/Core/SyncEngine.cs` | One run: choose, order, write, report | Done for CSV and master data |
| `peachtree-sync/Writers/PeachtreeLibrary.cs` | Loads Peachtree's library, login, save, error messages | Done. Reuse it |
| `peachtree-sync/Writers/DirectPeachtreeWriter.cs` | Customers, vendors, items | Works. Items need section 5 changes |
| `peachtree-sync/Writers/CsvExportWriter.cs` | CSV import files | Built. Import into Peachtree not tried yet |
| Direct transaction writer and posting in the app | | **To build** |
| `peachtree-sync/tools/phase0/` | Test programs; working reference code | `ItemTest.cs`, `PurPay.cs` and `Post.cs` matter most |

[PEACHTREE_INTEGRATION_PLAN.md](PEACHTREE_INTEGRATION_PLAN.md) is the history, including routes that did not work. Its section 10 says transactions must use CSV; section 11 replaced that.

## 3. Set up your PC

You need Peachtree Quantum 2010 (we used release 17, 32-bit), its Pervasive engine running, the .NET SDK 8 or later, and the .NET Framework 4.8 targeting pack.

### Backend and app

1. In `backend/.env`, set `INTEGRATION_KEY` to a long random text. The e-commerce integration uses the same key.
2. In `backend/`, run `npx prisma migrate deploy`, then start the backend.
3. In `peachtree-sync/`, run `dotnet build -c Release`. The program is `bin\Release\net48\PeachtreeSync.exe`.
4. Enter the backend URL and key in the app's **Settings**.

### A test company

1. In `C:\Program Files (x86)\Sage Software\Peachtree\Company\`, copy the sample company folder `BCS` to `ptsyncts`. The test tools expect that name.
2. **Open the copy once in Peachtree, then close Peachtree.** This registers its Pervasive database name (DBN) on the PC. Until then, login fails with Btrieve error 2301 or 51.
3. Find the DBN in `CrystalReports.udl` inside the company folder, after `Data Source=`. Ours was `BellwetherGardenSupp`.
4. **Check that this DBN points at the copy:** build `tools/phase0/Dbn.cs` and run `Dbn.exe <PC name> list`. The `data=` path for your DBN must be the `ptsyncts` folder.

> **Why step 4 matters.** Login takes both a DBN and a folder. A copied folder can still contain the original company's `CrystalReports.udl`. The test tools check the folder name only, and `NewInv` checks nothing. We have not tested what happens when DBN and folder disagree, so assume it could write to the original.

5. Log in without writing anything:
   ```
   PeachtreeSync.exe --probe --company "C:\Program Files (x86)\Sage Software\Peachtree\Company\ptsyncts"
   ```

### Build the test tools

```
C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe -nologo -platform:x86 -out:ItemTest.exe ItemTest.cs
copy Inspect.exe.config ItemTest.exe.config
```

Every tool needs its own copy of the config file. This compiler supports C# 5 only.

### Run the whole chain once

Use `PTSYNC-` references you have not used before. Run `Post.exe` after each step and compare `show` before and after.

```
set CO=C:\Program Files (x86)\Sage Software\Peachtree\Company\ptsyncts
set DBN=BellwetherGardenSupp
PeachtreeSync.exe --probe --company "%CO%" --write --confirm-copy   (customer PTSYNC-TEST)
PurPay.exe   %DBN% "%CO%" vendor
ItemTest.exe %DBN% "%CO%" items
ItemTest.exe %DBN% "%CO%" show
ItemTest.exe %DBN% "%CO%" sale PTSYNC-I-INV-1
Post.exe "%CO%"
ItemTest.exe %DBN% "%CO%" show
PurPay.exe   %DBN% "%CO%" purchase PTSYNC-PUR-1 200
Post.exe "%CO%"
PurPay.exe   %DBN% "%CO%" pay PTSYNC-PAY-1 80 PTSYNC-PUR-1
Post.exe "%CO%"
```

Create the vendor and items only once. The tools use fixed dates in March 2010, the sample company's current period.

## 4. Log in to Peachtree

`PeachtreeLibrary.cs` already does all of this:

- Run as a **32-bit** process, with Peachtree calls on an **STA thread** (`PeachtreeLibrary.RunSta`).
- Set `useLegacyV2RuntimeActivationPolicy="true"` in the exe's config (already in `App.config`).
- Resolve assemblies from Peachtree's program folder, and add that folder to `PATH`.

```csharp
var results = PeachtreeLibrary.RunSta(() =>
{
    var lib = PeachtreeLibrary.Load(settings.PeachtreeProgramFolder);
    lib.Login(settings);                  // CompanySession.LoginExternalUser(server, dbn, user, password, folder)
    try
    {
        using (lib.FlagCompanyInUse())    // makes backup and year-end wait for us
        {
            // save records here
        }
    }
    finally { lib.Logout(); }
    return 0;
});
```

No Sage developer key is needed. When the company has no user security, user and password must be `null`. Login **with** a Peachtree user is coded but not tested.

## 5. Customers, vendors and items

Steps for a new record: static `RefreshDefaults()`, `LoadDefaults()`, set the fields, `Save()`. For an existing one: `Load("ID")`, change, `Save()`. `PeachtreeLibrary.Open` handles both.

- The name goes in **`Description`**. There is no `Name` property.
- A new customer needs a primary contact, or `Save()` fails. Use `EnsurePrimaryContact`.
- **Don't call `Validate()`**; it crashes. `Save()` validates and throws `ValidationException` with a `ProblemList`.
- IDs hold at most 20 characters.

**Items must be non-stock.** Only lemon-system tracks stock (the owner's decision). A new item needs these properties, as in `ItemTest.Item()`. `DirectPeachtreeWriter.WriteItem` does not set the class or the accounts yet:

| Property | Value |
|---|---|
| `Class` | `0` = non-stock (`1` is a stock item) |
| `SaleAcctRecordNumber` | sales account |
| `COGSAcctRecordNumber` | cost of sales account |
| `InvAcctRecordNumber` | inventory account |

Set the class only when creating an item. If an existing Peachtree item has another class, refuse the transaction and report it: we tested item lines with class 0 only.

## 6. Write a transaction

### Accounts are record numbers

Transactions store the account's internal record number, not the ID people see. Load it once per run:

```csharp
var account = lib.Open("Account", "11000-00", exists: true);
uint ar = Convert.ToUInt32(PeachtreeLibrary.Get(account, "RecordNumber"));
```

Customers, vendors and items are also referred to by `RecordNumber`.

### Header

Create the object, call `LoadDefaults()`, then set:

| Property | Value |
|---|---|
| `LedgerKey.Date` | transaction date |
| `LedgerKey.RecordNumber` | customer or vendor record number |
| `LedgerKey.Module` | read-only. Check it: `R` for sales and credit memos, `P` for purchases and payments |
| `JournalKey.Period` | `GLPeriods.Instance.GetPeriodForDate(date)`. **0 means the date is outside the open years: refuse it** |
| `TrxIsPosted` | **0** |
| `Reference` | invoice or payment number, at most 20 characters |
| `Description` | customer or vendor name |
| `GLAcntNumber` | A/R, A/P or cash account (record number) |
| `MainAmount` | total, with the sign below |
| `DateDue` | due date (invoices, credit memos, purchases) |
| `LastUsedDistNumber` | number of the last line |

`Save()` assigns `JournalKey.TrxNumber` and `PostOrder`. Keep `PostOrder`: payments need it.

### Classes and signs

All rows of a transaction must add up to **exactly 0**. Check this before saving.

| Pending type | Class | Line list | Line class | Row 0 (header account) | Other rows |
|---|---|---|---|---|---|
| `sale` | `SalesInvoice` | `SalesInvoiceDetails` | `SalesInvoiceDetail` | A/R **+** total | sales −, discount +, VAT − |
| `saleCredit` | `CreditMemo` | `CreditMemoDetails` | `CustomerCreditMemoDetail` | A/R **−** total | all reversed, quantities negative |
| `purchase` | `PurchaseInvoice` | `PurchaseInvoiceDetails` | `PurchaseInvoiceDetail` | A/P **−** total | purchases + |
| `purchasePayment` | `CashDisbursement` | `CashDisbursementDetails` | `CashDisbursementDetail` | cash **−** amount | A/P + |

### Rows

Row 0 repeats the header account and `MainAmount`. Real lines start at 1. On every row set `Amount`, `GLAcntNumber`, `RowNumber`, `DistNumber` (same as `RowNumber`), `RowDate`, `RowDescription`, `IncludeinGL = true`, `InvNumForThisTrx`, and `CustomerRecordNumber` or `VendorRecordNumber`.

Discount and VAT are ordinary single rows without an item. (Peachtree's own tax lines use `RowType` 5 and a tax code; we don't use them.)

**A line with an item is three rows** that share `RowNumber` and `DistNumber`:

| `RowType` | Account | `Amount` | `StockingUnitCost` | Extra |
|---|---|---|---|---|
| 0 | sales or purchases | line amount | unit price | |
| 1 | item's cost of sales | 0 | unit price | |
| 2 | item's inventory | 0 | 0 | `IncludeininvLedger = true` |

All three also have `ItemRecordNumber`, `Quantity`, `StockingQuantity` and `UnitCost` (the unit price).

### Example: the invoice we tested

3 × 50 + 2 × 25 − 20 discount + 27 VAT = 207.00. Condensed from `ItemTest.Sale()`:

```csharp
// Row(x, list, class, amount, account, rowNumber, distNumber, rowType, text, reference, partyProperty, party, item, qty, price)
Row(x, list, cls,  207m, ar,       0, 0, 0, customerName, reference, "CustomerRecordNumber", customer, null, 0, 0);
ItemRows(x, list, cls, -150m, sales, 1, reference, "CustomerRecordNumber", customer, itemA, 3, 50m);  // three rows
ItemRows(x, list, cls,  -50m, sales, 2, reference, "CustomerRecordNumber", customer, itemB, 2, 25m);  // three rows
Row(x, list, cls,   20m, discount, 3, 3, 0, "Discount", reference, "CustomerRecordNumber", customer, null, 0, 0);
Row(x, list, cls,  -27m, vat,      4, 4, 0, "VAT",      reference, "CustomerRecordNumber", customer, null, 0, 0);
Save(x);
```

### Supplier payments

Find the bill in `PurchaseInvoiceList` by vendor and `Reference`. Then:

- On the A/P row: `LinkToAnotherTrx` = the bill's `PostOrder`, `InvNumForThisTrx` = the bill's reference, account = the bill's own `GLAcntNumber`.
- On the header: `TotalInvoicePaid` = the amount.
- Refuse a payment larger than what is open. A bill stores both numbers as negatives, so open = `-MainAmount + AmountPaid`. A 200 bill with 80 paid: `200 + (-80) = 120`.

Posting updates the bill's `AmountPaid` and, when fully paid, its `CompletedDate`.

### Credit memos

Ours posts as an **open credit** on the customer. Balances are right, but the invoice and the credit memo both stay open until someone applies one to the other in Peachtree. Applying it from code is not solved. Start with `LinkToAnotherTrx` and `LinkToAnotherTrxIndex`: a vendor credit memo in the sample company uses them.

Credit memos also show up in `SalesInvoiceList`, so check the sign or `CreditMemoList` when you look for existing records.

## 7. Post what you saved

Saving writes a journal entry. Posting updates the account totals, the party's balance and the paid status. Peachtree's Windows service "Peachtree SmartPosting 2010" did not pick up records saved this way, so we call the same engine ourselves. Full code: `tools/phase0/Post.cs`.

All methods are static, on `Sage.Peachtree.SmartPostingInterop.SmartPostingInterop`:

```
main thread:  SetupConfig(true, true) → StoreDBEngineThreadData()
STA thread:   SetDBEngineThreadData() → InitializePAW() → InitializeGlobalDB()
              → OpenCompany(folder) → PostAll(info) → CloseCompany()
```

`info` is a `PostingInfo`; we set `ThrottleLimit = 50` and `ThrottleBreakPoint = 100`. Afterwards read:

| Field | Good result |
|---|---|
| `HasError` | `false` |
| `ReasonForFinish` | `ProcessedAll` (0) |
| `PostedCount` | number of transactions posted |

Other finish reasons: 1 throttle reached, 2 bad record, 3 stopped, 4 not a SmartPosting company, −1 unknown, −2 could not open the company.

- **Run it in a separate process** with a timeout, after the saving session has logged out. That is the only way we tested it, and it keeps a hang out of the app.
- **`PostAll` posts everything unposted in the company**, not only our records. Tell the accountant before turning it on.
- It needs `Company.PostingType` = 2 (SmartPosting). 0 is batch and 1 is real time; we have not tested either. Check the real company first.

## 8. What to build, in order

### Step 1. Direct transaction writer

Add `Writers/DirectTransactionWriter.cs`, based on `ItemTest.cs` and `PurPay.cs`, using `PeachtreeLibrary`. `PeachtreeLibrary.Set` silently skips missing properties and empty values. For transactions, use a strict version that throws, as the tools do: a skipped `TrxIsPosted` or account would damage the books.

Mapping from the pending API (`record.data`):

| Field | Peachtree |
|---|---|
| `invoiceNo` (payments: `reference`) | `Reference` |
| `date` | `LedgerKey.Date`, as a local date without time |
| `customerId` / `vendorId` | `Load(id)`, then `RecordNumber` |
| `lines[].itemId`, `quantity`, `unitPrice`, `amount` | item line (three rows) |
| `discount`, `vat` | one row each, if not 0 |
| `grandTotal` (payments: `amount`) | `MainAmount` and row 0 |
| `appliesToInvoiceNo` | payment: the bill to find |

The G/L account IDs are already in the app's Settings, group 6. They are empty until the accountant fills them in.

### Step 2. Posting

Add a command such as `PeachtreeSync.exe --post <company folder>` that does what `Post.cs` does, and have the app start it and read the result.

### Step 3. Safe retries

For each transaction:

1. Look for the same type, party and `Reference` in Peachtree.
2. **Not there:** save it. **There but unposted:** don't save again. **There and posted:** skip to step 5.
3. After the batch is saved, log out and post.
4. Log in again and read each transaction back.
5. Report `SENT` only when `TrxIsPosted` is 1. Otherwise report `FAILED` with the reason; the next run starts at step 1 and finds it.

If a transaction is there with a different total, stop and report it. Never overwrite it.

The backend offers a payment only after its purchase was reported sent, so purchases are always posted before their payments.

### Step 4. Connect it

- In `AppSettings`, `TransactionMethod` is fixed to CSV. Make it a setting with CSV as the default.
- In `SyncEngine.SendAsync`, send transactions to the new writer when the setting is direct. Keep the existing rule that holds back a transaction whose customer, vendor or items failed.
- Keep the **Direct mode tested on a copy** switch, and log the company name, folder and DBN on every run.
- Never send the same transaction both directly and by CSV.

### Step 5. Several systems, each with its own company

```
lemon-system  ──┐                        ┌──► Peachtree company A
system 2      ──┼──►  PeachtreeSync.exe  ├──► Peachtree company B
system 3      ──┘       (the bridge)     └──► Peachtree company C
```

The system a record comes from decides the company. Nobody chooses a company for each record.

**Connections in the app**

Replace the single backend URL and company folder in Settings with a list of **connections**. Each has:

- system name, backend URL and its own integration key
- the Peachtree company, picked from the folders under Peachtree's `Company` folder or with **Browse**, plus its DBN and Peachtree user
- a **company key**: a short fixed name for the company, such as `MAIN`
- its own G/L accounts, start date, record types, automatic mode, and **Direct mode tested on a copy**

Show the system and the company name Peachtree reports (`PeachtreeLibrary.CompanyName()`) together in the main window, the log and the history.

**The system states its company**

Each system stores the company key it is meant for and returns it with `pending` as `companyKey` (a new field). The bridge compares it with the connection and **writes nothing if they differ**. This stops a wrong URL or setting from filling the wrong books. The system sends only the key, never a folder path; the folder is chosen on the bridge PC.

**What each system must provide**

The same four endpoints as lemon-system (`pending`, `results`, `reset`, `history`), the same record format, and its own table of what was sent. Use `peachtree.route.js` and `peachtree.service.js` as the reference. The bridge should contain no code for one particular system.

**Running**

- Work through one connection at a time: save, post, read back, report, log out. Then start the next.
- Start a new process for each connection's run. We have not tested switching companies inside one process, or running two at once.
- An error in one connection must not stop the others.
- Before writing, check that the DBN's data path is the connection's company folder, and refuse if it isn't. `tools/phase0/Dbn.cs` shows how to read the path.

**Changing a system's company**

`peachtree_links` does not store the company, so records sent to the old company would count as sent to the new one. Either block the change once records have been sent, or add the company key to `PeachtreeLink` and its unique index.

**Two systems using the same company**

Refuse this in the first version. Both systems could use the same invoice number, item code or the `CASH` customer, and the check for existing transactions (step 3) could match the wrong one. If it is needed later, give each system a prefix for its IDs and references, within the 20-character limit.

### Step 6. Other backend gaps

| Gap | Why it matters |
|---|---|
| `invoiceNo` can be longer than 20 characters, and `CM-` adds 3 | Peachtree's `Reference` would not fit. Refuse or shorten it uniquely |
| Payments have no date of their own; the purchase's `updatedAt` is used | A late edit can move a payment to the wrong month |
| A credit memo uses the sale's `updatedAt` as its date | Same problem |
| Partial returns are not offered, only fully cancelled or returned sales | Peachtree would show too much income |
| Sales have no payment fields | Customer receipts can't be sent |
| Purchases have no VAT amount | Recoverable VAT can't be separated |

### Step 7. Pilot

Run on a **copy of the real company** with the real accounts first. Then back up the real company and send one day of transactions with the accountant watching, before turning on automatic mode.

## 9. How to check a result

Never rely on "no error". After each change, on the copy:

1. Compare account balances (`GetPeriodEndingBalance(period)`), the party's balance and the bill's paid amount before and after. `ItemTest show` and `PurPay show` print them.
2. Post again: `PostedCount` must be 0.
3. Open the transaction in Peachtree and look at the journal report.
4. Run **File → Data Verification**. It must report no errors. Back up first, because it repairs what it finds.

### Tested

| Test | Amount | Balances | Data Verification |
|---|---|---|---|
| Sales invoice, plain lines with VAT | 115.00 | Correct | No errors |
| Purchase | 200.00 | Correct | No errors |
| Part payment, then the rest | 80.00 + 120.00 | Correct, bill closed | No errors |
| Invoice with 2 items, discount, VAT | 207.00 | Correct | **Not run yet** |
| Purchase with an item | 100.00 | Correct | **Not run yet** |
| Credit memo for the 207.00 invoice | −207.00 | Back to the starting values | **Not run yet** |

With non-stock items, quantity on hand stayed 0 and the inventory account did not change.

### Not tested yet

- Saving or posting while someone has the company open in Peachtree. **Do this first: it decides whether the sync can run during working hours.**
- What a failed or interrupted posting leaves behind.
- Companies with posting type 0 or 1, or with user security on.
- Applying a credit memo to its invoice.
- Large batches and large companies.
- Importing our CSV files into Peachtree.
- Any real company.

## 10. Errors you will meet

| Error | Cause and fix |
|---|---|
| Btrieve 2301 | DBN not registered. Open the company once in Peachtree on this PC |
| Btrieve 51 | Same fix: Peachtree has not opened this company on this PC yet |
| `TableLockedException` | A single-user task such as Data Verification or backup is running. Try again later |
| `NullReferenceException` in `Save()` for a customer | No primary contact, or the record is open on another station |
| `DuplicateValueException` | The ID already exists |
| `ValidationException` | Read `ProblemList` for the field and message |
| Saved, but balances did not change | It has not been posted: run the posting step |
| Saved with `TrxIsPosted = 1` | It will never post. Data Verification repairs the account totals but not the customer balance. On a test copy, start again from a fresh copy |
| Saved with period 0 | The date is outside the open years. It will not post. Delete it and refuse such dates |
| "does not foot in the General Ledger" | Account totals don't match the journal, usually from one of the two cases above |

## 11. Decisions to get from the owner and accountant

1. Account IDs for A/R, sales, discounts, VAT payable, A/P, purchases, inventory, cost of sales, and cash or bank.
2. Which Peachtree company each system writes to, and from which start date. Also whether two systems will ever need to share one company.
3. Whether automatic posting of everything unposted is acceptable (section 7).
4. How cost of goods sold gets into Peachtree, since non-stock items don't calculate it. The plan suggests one journal entry per day from lemon-system's batch costs. This is not built.
5. How cash sales and customer payments are recorded.

This repository is public. Don't commit real company names, database names, account lists, passwords or Peachtree data files.
