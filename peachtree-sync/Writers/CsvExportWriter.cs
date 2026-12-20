using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using PeachtreeSync.Core;

namespace PeachtreeSync.Writers
{
    /// <summary>A setting needed for this record is empty: the record waits, it has not failed.</summary>
    public class SettingsMissingException : Exception
    {
        public SettingsMissingException(string message) : base(message) { }
    }

    public interface IPeachtreeWriter
    {
        /// <summary>Stored with each result: CSV or DIRECT.</summary>
        string Method { get; }
        List<SyncResult> Write(IList<SyncRecord> records);
    }

    /// <summary>
    /// Writes waiting records into CSV files for Peachtree's
    /// File > Select Import/Export. Each run gets its own folder with one file
    /// per record type, numbered in the order they must be imported.
    ///
    /// Amount signs follow Peachtree's journals:
    ///   Sales Journal invoice:   A/R amount +, item lines -, discount +, VAT -
    ///   Sales Journal credit:    all of the above reversed
    ///   Purchase Journal:        A/P amount -, lines +
    ///   Payments Journal:        cash amount -, line (A/P) +
    /// </summary>
    public class CsvExportWriter : IPeachtreeWriter
    {
        private readonly AppSettings _s;
        private readonly CsvLayouts _layouts;
        private readonly string _runFolder;

        public string Method => "CSV";
        public string RunFolder => _runFolder;
        public List<string> FilesWritten { get; } = new List<string>();

        /// <summary>Records left waiting because a setting is missing (not counted as failures).</summary>
        public List<(SyncRecord record, string reason)> NotReady { get; } = new List<(SyncRecord, string)>();

        // Peachtree field lengths (characters); longer text is cut
        private static readonly Dictionary<string, int> MaxLength = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase)
        {
            ["Customer ID"] = 20, ["Vendor ID"] = 20, ["Item ID"] = 20,
            ["Customer Name"] = 39, ["Vendor Name"] = 39,
            ["Contact"] = 20, ["Item Description"] = 30,
            ["Bill to Address-Line One"] = 30, ["Bill to Address-Line Two"] = 30,
            ["Address-Line One"] = 30, ["Address-Line Two"] = 30,
            ["Bill to City"] = 20, ["City"] = 20, ["Bill to Country"] = 15, ["Country"] = 15,
            ["Telephone 1"] = 20, ["Telephone 2"] = 20,
            ["Customer E-mail"] = 64, ["Vendor E-mail"] = 64,
            ["Resale Number"] = 13, ["Tax ID Number"] = 11,
            ["Invoice/CM #"] = 20, ["Invoice #"] = 20, ["Apply to Invoice Number"] = 20,
            ["Invoice Paid"] = 20, ["Check Number"] = 20,
            ["Customer PO"] = 20, ["Item Type"] = 8, ["Stocking U/M"] = 6,
            ["Description"] = 160, ["Description for Sales"] = 160, ["Memo"] = 30,
        };

        public CsvExportWriter(AppSettings settings, CsvLayouts layouts)
        {
            _s = settings;
            _layouts = layouts;
            _runFolder = Path.Combine(settings.ExportFolder, DateTime.Now.ToString("yyyy-MM-dd_HHmmss"));
        }

        public List<SyncResult> Write(IList<SyncRecord> records)
        {
            var results = new List<SyncResult>();
            foreach (var group in records.GroupBy(r => r.EntityType).OrderBy(g => EntityTypes.Rank(g.Key)))
            {
                var layout = _layouts.For(group.Key);
                var rows = new List<Dictionary<string, string>>();
                var exported = new List<SyncRecord>();
                foreach (var record in group)
                {
                    try
                    {
                        var recordRows = BuildRows(record);
                        rows.AddRange(recordRows);
                        exported.Add(record);
                    }
                    catch (SettingsMissingException ex)
                    {
                        NotReady.Add((record, ex.Message));
                    }
                    catch (Exception ex)
                    {
                        results.Add(SyncResult.For(record, SyncResult.Failed, Method, ex.Message));
                    }
                }
                if (rows.Count == 0) continue;

                var fileName = WriteFile(layout, rows);
                foreach (var record in exported)
                {
                    var r = SyncResult.For(record, SyncResult.Exported, Method,
                        record.IsChanged ? "Changed after it was sent: Peachtree's import does not update existing records; update it in Peachtree by hand." : null);
                    r.FileName = fileName;
                    results.Add(r);
                }
            }
            if (FilesWritten.Count > 0) WriteInstructions();
            return results;
        }

        private string WriteFile(CsvLayout layout, List<Dictionary<string, string>> rows)
        {
            Directory.CreateDirectory(_runFolder);
            var path = Path.Combine(_runFolder, layout.File + ".csv");
            var sb = new StringBuilder();
            if (_s.IncludeHeadings)
                sb.AppendLine(string.Join(",", layout.Columns.Select(CsvFile.Escape)));
            foreach (var row in rows)
            {
                sb.AppendLine(string.Join(",", layout.Columns.Select(col =>
                {
                    row.TryGetValue(col, out var v);
                    if (v != null && MaxLength.TryGetValue(col, out var max) && v.Length > max)
                        v = v.Substring(0, max).TrimEnd();
                    return CsvFile.Escape(v);
                })));
            }
            File.WriteAllText(path, sb.ToString(), CsvFile.PeachtreeEncoding);
            FilesWritten.Add(path);
            Log.Info($"Wrote {rows.Count} row(s) to {path}");
            return Path.Combine(Path.GetFileName(_runFolder), Path.GetFileName(path));
        }

        private void WriteInstructions()
        {
            var sb = new StringBuilder();
            sb.AppendLine("Peachtree Sync - import files");
            sb.AppendLine("Created " + DateTime.Now.ToString("yyyy-MM-dd HH:mm"));
            sb.AppendLine();
            sb.AppendLine("Import these files in Peachtree in this order (File > Select Import/Export):");
            sb.AppendLine();
            foreach (var path in FilesWritten.OrderBy(p => p))
            {
                var name = Path.GetFileNameWithoutExtension(path);
                var layout = _layouts.All.FirstOrDefault(l => l.File == name);
                sb.AppendLine($"  {Path.GetFileName(path),-28} -> {layout?.PeachtreeImport}");
            }
            sb.AppendLine();
            sb.AppendLine(_s.IncludeHeadings
                ? "The first row of each file holds the column names: tick 'First Row Contains Headings'."
                : "The files have no heading row.");
            sb.AppendLine("Use the saved import template whose Fields tab shows exactly the columns of the file, in that order.");
            sb.AppendLine("If a file fails to import, fix the cause, then in Peachtree Sync use 'Send again' on those records.");
            File.WriteAllText(Path.Combine(_runFolder, "README.txt"), sb.ToString());
        }

        // ---- Rows per record type --------------------------------------------------

        private List<Dictionary<string, string>> BuildRows(SyncRecord r)
        {
            switch (r.EntityType)
            {
                case EntityTypes.Customer: return new List<Dictionary<string, string>> { CustomerRow(r) };
                case EntityTypes.Vendor: return new List<Dictionary<string, string>> { VendorRow(r) };
                case EntityTypes.Item: return new List<Dictionary<string, string>> { ItemRow(r) };
                case EntityTypes.Sale:
                case EntityTypes.SaleCredit: return SaleRows(r);
                case EntityTypes.Purchase: return PurchaseRows(r);
                case EntityTypes.PurchasePayment: return PaymentRows(r);
                default: throw new InvalidOperationException($"Unknown record type '{r.EntityType}'.");
            }
        }

        private Dictionary<string, string> CustomerRow(SyncRecord r)
        {
            var d = r.Data;
            return new Dictionary<string, string>
            {
                ["Customer ID"] = r.PeachtreeId,
                ["Customer Name"] = Json.Str(d, "name"),
                ["Inactive"] = "FALSE",
                ["Contact"] = Json.Str(d, "contactName"),
                ["Bill to Address-Line One"] = Json.Str(d, "address"),
                ["Telephone 1"] = Json.Str(d, "phone1"),
                ["Telephone 2"] = Json.Str(d, "phone2"),
                ["Resale Number"] = Json.Str(d, "tinNumber"),
                ["G/L Sales Account"] = _s.AccountSales,
            };
        }

        private Dictionary<string, string> VendorRow(SyncRecord r)
        {
            var d = r.Data;
            return new Dictionary<string, string>
            {
                ["Vendor ID"] = r.PeachtreeId,
                ["Vendor Name"] = Json.Str(d, "name"),
                ["Inactive"] = "FALSE",
                ["Contact"] = Json.Str(d, "contactName"),
                ["Address-Line One"] = Json.Str(d, "address"),
                ["City"] = Json.Str(d, "city"),
                ["Country"] = Json.Str(d, "country"),
                ["Telephone 1"] = Json.Str(d, "phone"),
                ["Vendor E-mail"] = Json.Str(d, "email"),
                ["Tax ID Number"] = Json.Str(d, "tinNumber"),
                ["Expense Account"] = _s.AccountPurchases,
            };
        }

        private Dictionary<string, string> ItemRow(SyncRecord r)
        {
            var d = r.Data;
            Require(_s.AccountSales, "Sales income account");
            var name = Json.Str(d, "name");
            var description = Json.Str(d, "description");
            return new Dictionary<string, string>
            {
                ["Item ID"] = r.PeachtreeId,
                ["Item Description"] = ShortItemName(Json.Str(d, "productName") ?? name, Json.Str(d, "variantName"), 30),
                ["Inactive"] = Json.Bool(d, "isActive") ? "FALSE" : "TRUE",
                ["Item Class"] = _s.ItemClassValue,
                ["Description for Sales"] = string.IsNullOrEmpty(description) ? name : $"{name} - {description}",
                ["Sales Price 1"] = Money(Json.Dec(d, "price")),
                ["G/L Sales Account"] = _s.AccountSales,
                ["G/L Inventory Account"] = _s.AccountInventory,
                ["G/L Cost of Sales Account"] = _s.AccountCostOfSales,
                ["Item Type"] = Json.Str(d, "category"),
                ["Stocking U/M"] = Json.Str(d, "unit"),
            };
        }

        private List<Dictionary<string, string>> SaleRows(SyncRecord r)
        {
            var d = r.Data;
            bool credit = r.EntityType == EntityTypes.SaleCredit;
            decimal sign = credit ? -1 : 1;
            Require(_s.AccountReceivable, "Accounts Receivable account");
            Require(_s.AccountSales, "Sales income account");
            var discount = Json.Dec(d, "discount") ?? 0;
            var vat = Json.Dec(d, "vat") ?? 0;
            var grandTotal = Json.Dec(d, "grandTotal") ?? 0;
            if (discount != 0) Require(_s.AccountSalesDiscount, "Sales discounts account (the sale has a discount)");
            if (vat != 0) Require(_s.AccountVatPayable, "VAT payable account (the sale has VAT)");

            var lines = Json.List(d, "lines");
            if (lines.Count == 0) throw new InvalidOperationException("The sale has no lines.");

            // One row per distribution: item lines, then discount and VAT
            var dist = new List<(string qty, string item, string desc, string gl, string price, decimal amount)>();
            foreach (var line in lines)
            {
                var amount = Json.Dec(line, "amount") ?? 0;
                dist.Add((
                    Qty((Json.Dec(line, "quantity") ?? 0) * sign),
                    Json.Str(line, "itemId"),
                    Json.Str(line, "description"),
                    _s.AccountSales,
                    Money(Json.Dec(line, "unitPrice")),
                    -amount * sign));
            }
            if (discount != 0) dist.Add(("0", null, "Discount", _s.AccountSalesDiscount, null, discount * sign));
            if (vat != 0) dist.Add(("0", null, "VAT", _s.AccountVatPayable, null, -vat * sign));

            CheckSaleBalance(grandTotal * sign, dist.Sum(x => x.amount));

            var date = Json.Date(d, "date") ?? r.Date ?? DateTime.Today;
            var note = JoinNonEmpty(" | ",
                Json.Str(d, "branch") != null ? "Branch: " + Json.Str(d, "branch") : null,
                Json.Str(d, "source") == "ECOMMERCE" ? "Online order " + Json.Str(d, "onlineOrderNumber") : null,
                Json.Str(d, "notes"));

            var rows = new List<Dictionary<string, string>>();
            for (int i = 0; i < dist.Count; i++)
            {
                rows.Add(new Dictionary<string, string>
                {
                    ["Customer ID"] = Json.Str(d, "customerId"),
                    ["Customer Name"] = Json.Str(d, "customerName"),
                    ["Invoice/CM #"] = Json.Str(d, "invoiceNo"),
                    ["Apply to Invoice Number"] = credit ? Json.Str(d, "appliesToInvoiceNo") : null,
                    ["Credit Memo"] = credit ? "TRUE" : "FALSE",
                    ["Date"] = date.ToString(_s.DateFormat, CultureInfo.InvariantCulture),
                    ["Customer PO"] = Json.Str(d, "onlineOrderNumber"),
                    ["Date Due"] = date.ToString(_s.DateFormat, CultureInfo.InvariantCulture),
                    ["Accounts Receivable Account"] = _s.AccountReceivable,
                    ["Accounts Receivable Amount"] = Money(grandTotal * sign),
                    ["Invoice Note"] = note,
                    ["Number of Distributions"] = dist.Count.ToString(CultureInfo.InvariantCulture),
                    ["Invoice/CM Distribution"] = (i + 1).ToString(CultureInfo.InvariantCulture),
                    ["Quantity"] = dist[i].qty,
                    ["Item ID"] = dist[i].item,
                    ["Description"] = dist[i].desc,
                    ["G/L Account"] = dist[i].gl,
                    ["Unit Price"] = dist[i].price,
                    ["Amount"] = Money(dist[i].amount),
                });
            }
            return rows;
        }

        private List<Dictionary<string, string>> PurchaseRows(SyncRecord r)
        {
            var d = r.Data;
            Require(_s.AccountPayable, "Accounts Payable account");
            Require(_s.AccountPurchases, "Purchases / inventory account");
            var lines = Json.List(d, "lines");
            if (lines.Count == 0) throw new InvalidOperationException("The purchase has no lines.");
            var grandTotal = Json.Dec(d, "grandTotal") ?? 0;
            var total = lines.Sum(l => Json.Dec(l, "amount") ?? 0);
            CheckPurchaseBalance(grandTotal, total);

            var date = Json.Date(d, "date") ?? r.Date ?? DateTime.Today;
            var note = JoinNonEmpty(" | ",
                Json.Str(d, "store") != null ? "Store: " + Json.Str(d, "store") : null,
                Json.Str(d, "notes"));
            var rows = new List<Dictionary<string, string>>();
            for (int i = 0; i < lines.Count; i++)
            {
                var line = lines[i];
                var batch = Json.Str(line, "batchNumber");
                rows.Add(new Dictionary<string, string>
                {
                    ["Vendor ID"] = Json.Str(d, "vendorId"),
                    ["Vendor Name"] = Json.Str(d, "vendorName"),
                    ["Invoice #"] = Json.Str(d, "invoiceNo"),
                    ["Credit Memo"] = "FALSE",
                    ["Date"] = date.ToString(_s.DateFormat, CultureInfo.InvariantCulture),
                    ["Date Due"] = date.ToString(_s.DateFormat, CultureInfo.InvariantCulture),
                    ["Accounts Payable Account"] = _s.AccountPayable,
                    ["Accounts Payable Amount"] = Money(-grandTotal),
                    ["Note"] = note,
                    ["Number of Distributions"] = lines.Count.ToString(CultureInfo.InvariantCulture),
                    ["Invoice/CM Distribution"] = (i + 1).ToString(CultureInfo.InvariantCulture),
                    ["Quantity"] = Qty(Json.Dec(line, "quantity") ?? 0),
                    ["Item ID"] = Json.Str(line, "itemId"),
                    ["Description"] = Json.Str(line, "description") + (batch != null ? $" (batch {batch})" : ""),
                    ["G/L Account"] = _s.AccountPurchases,
                    ["Unit Price"] = Money(Json.Dec(line, "unitPrice")),
                    ["Amount"] = Money(Json.Dec(line, "amount") ?? 0),
                });
            }
            return rows;
        }

        private List<Dictionary<string, string>> PaymentRows(SyncRecord r)
        {
            var d = r.Data;
            Require(_s.AccountCash, "Cash / bank account");
            Require(_s.AccountPayable, "Accounts Payable account");
            var amount = Json.Dec(d, "amount") ?? 0;
            if (amount <= 0) throw new InvalidOperationException("Payment amount must be more than 0.");
            var date = Json.Date(d, "date") ?? r.Date ?? DateTime.Today;
            return new List<Dictionary<string, string>>
            {
                new Dictionary<string, string>
                {
                    ["Vendor ID"] = Json.Str(d, "vendorId"),
                    ["Vendor Name"] = Json.Str(d, "vendorName"),
                    ["Check Number"] = Json.Str(d, "reference"),
                    ["Date"] = date.ToString(_s.DateFormat, CultureInfo.InvariantCulture),
                    ["Memo"] = "Payment on " + Json.Str(d, "appliesToInvoiceNo"),
                    ["Cash Account"] = _s.AccountCash,
                    ["Cash Amount"] = Money(-amount),
                    ["Number of Distributions"] = "1",
                    ["Invoice Paid"] = Json.Str(d, "appliesToInvoiceNo"),
                    ["Quantity"] = "0",
                    ["Description"] = "Payment on " + Json.Str(d, "appliesToInvoiceNo"),
                    ["G/L Account"] = _s.AccountPayable,
                    ["Amount"] = Money(amount),
                },
            };
        }

        // ---- Helpers ----------------------------------------------------------------

        private static void Require(string value, string what)
        {
            if (string.IsNullOrWhiteSpace(value))
                throw new SettingsMissingException($"Set the {what} in Settings > Peachtree G/L accounts.");
        }

        // Lines must add up to the total, or Peachtree would post an unbalanced
        // entry (or refuse the import)
        private static void CheckSaleBalance(decimal receivable, decimal distributions)
        {
            if (Math.Abs(receivable + distributions) > 0.01m)
                throw new InvalidOperationException(
                    $"Lines, discount and VAT add up to {Math.Abs(distributions):0.00} but the total is {Math.Abs(receivable):0.00}.");
        }

        private static void CheckPurchaseBalance(decimal total, decimal lines)
        {
            if (Math.Abs(total - lines) > 0.01m)
                throw new InvalidOperationException($"Lines add up to {lines:0.00} but the total is {total:0.00}.");
        }

        /// <summary>"Product - Variant" in at most max characters, shortening the product part so the variant stays readable.</summary>
        public static string ShortItemName(string product, string variant, int max)
        {
            product = (product ?? "").Trim();
            if (string.IsNullOrWhiteSpace(variant))
                return product.Length > max ? product.Substring(0, max).TrimEnd() : product;
            variant = variant.Trim();
            var suffix = " - " + variant;
            if (product.Length + suffix.Length <= max) return product + suffix;
            int room = max - suffix.Length;
            if (room < 6) return (product + suffix).Substring(0, max).TrimEnd();
            return product.Substring(0, room).TrimEnd() + suffix;
        }

        private static string Money(decimal? v) =>
            v.HasValue ? v.Value.ToString("0.00", CultureInfo.InvariantCulture) : null;

        private static string Qty(decimal v) => v.ToString("0.####", CultureInfo.InvariantCulture);

        private static string JoinNonEmpty(string sep, params string[] parts) =>
            string.Join(sep, parts.Where(p => !string.IsNullOrWhiteSpace(p)));
    }
}
