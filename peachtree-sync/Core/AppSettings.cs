using System;
using System.ComponentModel;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;

namespace PeachtreeSync.Core
{
    public enum WriteMethod
    {
        /// <summary>CSV files for Peachtree's File > Select Import/Export (supported by Sage).</summary>
        CsvImportFiles,
        /// <summary>Straight into Peachtree through its internal library (experimental).</summary>
        DirectExperimental,
    }

    /// <summary>
    /// Everything the app needs to know. Stored in
    /// %APPDATA%\PeachtreeSync\settings.json; the integration key and the
    /// Peachtree password are encrypted for the current Windows user (DPAPI).
    ///
    /// Defaults follow the recommendations in docs/PEACHTREE_INTEGRATION_PLAN.md.
    /// </summary>
    public class AppSettings
    {
        public static string DataFolder =>
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PeachtreeSync");

        /// <summary>settings.json in DataFolder, or the file named by PEACHTREE_SYNC_SETTINGS (for testing).</summary>
        public static string FilePath =>
            Environment.GetEnvironmentVariable("PEACHTREE_SYNC_SETTINGS") is string custom && custom.Length > 0
                ? custom
                : Path.Combine(DataFolder, "settings.json");

        // ---- 1. Stock system ----------------------------------------------------

        [Category("1. Stock system"), DisplayName("Backend URL"),
         Description("Address of the stock system backend, e.g. http://localhost:5050 or http://192.168.1.3:5050")]
        public string BackendUrl { get; set; } = "http://localhost:5050";

        [Category("1. Stock system"), DisplayName("Integration key"), PasswordPropertyText(true),
         Description("The INTEGRATION_KEY value from the backend's .env file.")]
        [ScriptIgnore]
        public string IntegrationKey { get; set; } = "";

        [Browsable(false)]
        public string IntegrationKeyProtected { get; set; }

        // ---- 2. What to send --------------------------------------------------------

        [Category("2. What to send"), DisplayName("Start date"),
         Description("Only transactions on or after this date are sent. Everything earlier is treated as already in Peachtree.")]
        public DateTime StartDate { get; set; } = new DateTime(DateTime.Today.Year, DateTime.Today.Month, 1);

        [Category("2. What to send"), DisplayName("Send customers")]
        public bool SendCustomers { get; set; } = true;

        [Category("2. What to send"), DisplayName("Send vendors (suppliers)")]
        public bool SendVendors { get; set; } = true;

        [Category("2. What to send"), DisplayName("Send items (products)")]
        public bool SendItems { get; set; } = true;

        [Category("2. What to send"), DisplayName("Send sales invoices")]
        public bool SendSales { get; set; } = true;

        [Category("2. What to send"), DisplayName("Send credit memos (cancelled/returned sales)")]
        public bool SendSaleCredits { get; set; } = true;

        [Category("2. What to send"), DisplayName("Send purchases")]
        public bool SendPurchases { get; set; } = true;

        [Category("2. What to send"), DisplayName("Send supplier payments")]
        public bool SendPurchasePayments { get; set; } = true;

        [Category("2. What to send"), DisplayName("Most records per type per run")]
        public int BatchLimit { get; set; } = 500;

        // ---- 3. Automatic mode ------------------------------------------------------------

        [Category("3. Automatic mode"), DisplayName("Start in automatic mode"),
         Description("When on, the app sends waiting records every few minutes without anyone clicking.")]
        public bool AutoMode { get; set; } = false;

        [Category("3. Automatic mode"), DisplayName("Minutes between runs")]
        public int AutoIntervalMinutes { get; set; } = 5;

        [Category("3. Automatic mode"), DisplayName("Give up after this many failures"),
         Description("A record that failed this many times is no longer sent automatically. You can still send it by hand.")]
        public int MaxAutoAttempts { get; set; } = 5;

        // ---- 4. How to write to Peachtree -------------------------------------------------

        [Category("4. How to write to Peachtree"), DisplayName("Customers, vendors, items"),
         Description("CsvImportFiles = files for Peachtree's import (supported). DirectExperimental = straight into Peachtree; only after testing on a COPY of the company.")]
        public WriteMethod MasterDataMethod { get; set; } = WriteMethod.CsvImportFiles;

        [Category("4. How to write to Peachtree"), DisplayName("Transactions"),
         Description("Sales, credit memos, purchases and payments always go through CSV import files for now. Direct writing of transactions is not built until it has been tested on a copy of the company.")]
        [ScriptIgnore]
        public WriteMethod TransactionMethod => WriteMethod.CsvImportFiles;

        // ---- 5. CSV import files ----------------------------------------------------------

        [Category("5. CSV import files"), DisplayName("Export folder"),
         Description("Where the import files are written. Import them in Peachtree in the order of their number (01, 02, ...).")]
        public string ExportFolder { get; set; } =
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Peachtree Sync", "Exports");

        [Category("5. CSV import files"), DisplayName("Date format"),
         Description("Must match what Peachtree expects on this PC (usually MM/dd/yyyy).")]
        public string DateFormat { get; set; } = "MM/dd/yyyy";

        [Category("5. CSV import files"), DisplayName("First row has column names"),
         Description("Tick 'First Row Contains Headings' in the Peachtree import template if this is on.")]
        public bool IncludeHeadings { get; set; } = true;

        [Category("5. CSV import files"), DisplayName("Item class value"),
         Description("Value written in the 'Item Class' column. Plan decision 1a: items are non-stock in Peachtree; the stock system keeps the stock. Check the value against a Peachtree export.")]
        public string ItemClassValue { get; set; } = "0";

        // ---- 6. Peachtree G/L accounts ----------------------------------------------------

        [Category("6. Peachtree G/L accounts"), DisplayName("Accounts Receivable"),
         Description("Account ID from the Peachtree chart of accounts. Required for sales.")]
        public string AccountReceivable { get; set; } = "";

        [Category("6. Peachtree G/L accounts"), DisplayName("Sales income"),
         Description("Required for sales and items.")]
        public string AccountSales { get; set; } = "";

        [Category("6. Peachtree G/L accounts"), DisplayName("Sales discounts"),
         Description("Needed only when a sale has a discount.")]
        public string AccountSalesDiscount { get; set; } = "";

        [Category("6. Peachtree G/L accounts"), DisplayName("VAT payable"),
         Description("Needed only when a sale has VAT. VAT is sent as its own invoice line to this account.")]
        public string AccountVatPayable { get; set; } = "";

        [Category("6. Peachtree G/L accounts"), DisplayName("Accounts Payable"),
         Description("Required for purchases and supplier payments.")]
        public string AccountPayable { get; set; } = "";

        [Category("6. Peachtree G/L accounts"), DisplayName("Purchases / inventory"),
         Description("Account the purchase lines go to. Required for purchases.")]
        public string AccountPurchases { get; set; } = "";

        [Category("6. Peachtree G/L accounts"), DisplayName("Inventory (items)"),
         Description("Optional: G/L Inventory Account on items.")]
        public string AccountInventory { get; set; } = "";

        [Category("6. Peachtree G/L accounts"), DisplayName("Cost of sales (items)"),
         Description("Optional: G/L Cost of Sales Account on items.")]
        public string AccountCostOfSales { get; set; } = "";

        [Category("6. Peachtree G/L accounts"), DisplayName("Cash / bank (payments)"),
         Description("Account supplier payments are paid from. Required for payments.")]
        public string AccountCash { get; set; } = "";

        // ---- 7. Peachtree company (direct mode) ----------------------------------------

        [Category("7. Peachtree company (direct mode)"), DisplayName("Peachtree program folder")]
        public string PeachtreeProgramFolder { get; set; } = @"C:\Program Files (x86)\Sage Software\Peachtree";

        [Category("7. Peachtree company (direct mode)"), DisplayName("Company data folder"),
         Description(@"Folder of the company, e.g. C:\Program Files (x86)\Sage Software\Peachtree\Company\mycompany. Use a COPY while testing.")]
        public string CompanyFolder { get; set; } = "";

        [Category("7. Peachtree company (direct mode)"), DisplayName("Pervasive server"),
         Description("Computer running the Pervasive database (this PC's name for a single-PC setup).")]
        public string PervasiveServer { get; set; } = Environment.MachineName;

        [Category("7. Peachtree company (direct mode)"), DisplayName("Pervasive database name"),
         Description("The company's Pervasive database name (DBN). Leave empty to read it from the company folder (Peachtree writes it there when it opens the company).")]
        public string DatabaseName { get; set; } = "";

        [Category("7. Peachtree company (direct mode)"), DisplayName("Peachtree user"),
         Description("Needed only when the company has user security (Maintain > Users). Leave empty otherwise.")]
        public string PeachtreeUser { get; set; } = "";

        [Category("7. Peachtree company (direct mode)"), DisplayName("Peachtree password"), PasswordPropertyText(true)]
        [ScriptIgnore]
        public string PeachtreePassword { get; set; } = "";

        [Browsable(false)]
        public string PeachtreePasswordProtected { get; set; }

        [Category("7. Peachtree company (direct mode)"), DisplayName("Direct mode tested on a copy"),
         Description("Direct mode stays off until this is ticked, after testing on a COPY of the company and checking the results in Peachtree.")]
        public bool DirectModeTested { get; set; } = false;

        // ---- Load / save ---------------------------------------------------------------

        public static AppSettings Load()
        {
            try
            {
                if (File.Exists(FilePath))
                {
                    var s = Json.Parse<AppSettings>(File.ReadAllText(FilePath)) ?? new AppSettings();
                    s.IntegrationKey = Unprotect(s.IntegrationKeyProtected);
                    s.PeachtreePassword = Unprotect(s.PeachtreePasswordProtected);
                    return s;
                }
            }
            catch (Exception ex)
            {
                Log.Error("Could not read settings, using defaults: " + ex.Message);
            }
            return new AppSettings();
        }

        public void Save()
        {
            IntegrationKeyProtected = Protect(IntegrationKey);
            PeachtreePasswordProtected = Protect(PeachtreePassword);
            Directory.CreateDirectory(Path.GetDirectoryName(FilePath));
            File.WriteAllText(FilePath, Json.Pretty(Json.Parse(Json.Stringify(this))));
        }

        public AppSettings Clone()
        {
            var copy = Json.Parse<AppSettings>(Json.Stringify(this));
            copy.IntegrationKey = IntegrationKey;
            copy.PeachtreePassword = PeachtreePassword;
            return copy;
        }

        public bool IsTypeEnabled(string entityType)
        {
            switch (entityType)
            {
                case EntityTypes.Customer: return SendCustomers;
                case EntityTypes.Vendor: return SendVendors;
                case EntityTypes.Item: return SendItems;
                case EntityTypes.Sale: return SendSales;
                case EntityTypes.SaleCredit: return SendSaleCredits;
                case EntityTypes.Purchase: return SendPurchases;
                case EntityTypes.PurchasePayment: return SendPurchasePayments;
                default: return false;
            }
        }

        private static string Protect(string clear)
        {
            if (string.IsNullOrEmpty(clear)) return null;
            var bytes = ProtectedData.Protect(Encoding.UTF8.GetBytes(clear), null, DataProtectionScope.CurrentUser);
            return Convert.ToBase64String(bytes);
        }

        private static string Unprotect(string stored)
        {
            if (string.IsNullOrEmpty(stored)) return "";
            try
            {
                var bytes = ProtectedData.Unprotect(Convert.FromBase64String(stored), null, DataProtectionScope.CurrentUser);
                return Encoding.UTF8.GetString(bytes);
            }
            catch
            {
                Log.Warn("A saved secret could not be decrypted (saved by another Windows user?). Enter it again in Settings.");
                return "";
            }
        }
    }
}
