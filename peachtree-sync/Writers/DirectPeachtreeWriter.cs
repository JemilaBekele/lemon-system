using System;
using System.Collections.Generic;
using PeachtreeSync.Core;

namespace PeachtreeSync.Writers
{
    /// <summary>
    /// EXPERIMENTAL: writes customers, vendors and items straight into
    /// Peachtree through its internal library, following the same steps as
    /// Sage's own Integration Services adapter (login, company-in-use flag,
    /// LoadDefaults / Load, Validate, Save). Transactions are not written this
    /// way (they go through CSV import files) until direct posting has been
    /// tested on a copy of the company.
    /// </summary>
    public class DirectPeachtreeWriter : IPeachtreeWriter
    {
        public const string AuditDescription = "Peachtree Sync";
        public const string TestCustomerId = "PTSYNC-TEST";

        private readonly AppSettings _s;

        public string Method => "DIRECT";

        public DirectPeachtreeWriter(AppSettings settings)
        {
            if (!settings.DirectModeTested)
                throw new InvalidOperationException(
                    "Direct mode is off. Test it on a COPY of the company first, then tick 'Direct mode tested on a copy' in Settings.");
            _s = settings;
        }

        /// <summary>Log in and read the company name. Writes nothing.</summary>
        public static string TestConnection(AppSettings s)
        {
            var report = Probe(s, write: false);
            return string.Join(Environment.NewLine, report);
        }

        /// <summary>
        /// Phase 0 check (plan section 6). Read-only unless <paramref name="write"/>
        /// is set; then it also creates or updates one test customer,
        /// PTSYNC-TEST, and reads it back. Use write only on a COPY.
        /// </summary>
        public static List<string> Probe(AppSettings s, bool write)
        {
            return PeachtreeLibrary.RunSta(() =>
            {
                var report = new List<string>();
                var lib = PeachtreeLibrary.Load(s.PeachtreeProgramFolder);
                report.Add("Library: Sage.Peachtree.BusinessLogic " + lib.Version);
                report.Add("Company folder: " + s.CompanyFolder);
                report.Add("Database name: " + (PeachtreeLibrary.DatabaseNameFor(s) ?? "(not found)") +
                           (string.IsNullOrWhiteSpace(s.DatabaseName) ? " (read from the folder)" : ""));
                report.Add("User security: " + (lib.IsUserSecurityEnabled(s) ? "on" : "off"));
                lib.Login(s);
                try
                {
                    report.Add($"Logged in: '{lib.CompanyName()}' (database name inside the company: {lib.CompanyDatabaseName()})");
                    var anyCustomer = (bool)PeachtreeLibrary.Unwrap(() =>
                        lib.Type("Customer").GetMethod("DoesAnyExist", Type.EmptyTypes).Invoke(null, null));
                    report.Add("Customers on file: " + (anyCustomer ? "yes" : "none"));
                    bool testExists = lib.Exists("Customer", "DoesCustomerExist", TestCustomerId);
                    report.Add($"Test customer {TestCustomerId}: " + (testExists ? "exists" : "not there"));
                    if (testExists)
                    {
                        var c = lib.Open("Customer", TestCustomerId, true);
                        report.Add($"  name: {PeachtreeLibrary.Get(c, "Description")}");
                    }
                    if (write)
                    {
                        using (lib.FlagCompanyInUse())
                        {
                            var c = lib.Open("Customer", TestCustomerId, testExists);
                            var testName = "Peachtree Sync test " + DateTime.Now.ToString("yyyy-MM-dd HH:mm");
                            PeachtreeLibrary.Set(c, "Description", testName);
                            lib.EnsurePrimaryContact(c, testName);
                            ValidateAndSave(lib, c);
                        }
                        var back = lib.Open("Customer", TestCustomerId, true);
                        report.Add($"Saved {TestCustomerId}; read back name: {PeachtreeLibrary.Get(back, "Description")}");
                        report.Add("Now open the company in Peachtree: Maintain > Customers/Prospects > " + TestCustomerId + ", and check Reports > Audit Trail.");
                    }
                }
                finally
                {
                    lib.Logout();
                }
                return report;
            });
        }

        public List<SyncResult> Write(IList<SyncRecord> records)
        {
            return PeachtreeLibrary.RunSta(() =>
            {
                var results = new List<SyncResult>();
                var lib = PeachtreeLibrary.Load(_s.PeachtreeProgramFolder);
                lib.Login(_s);
                try
                {
                    using (lib.FlagCompanyInUse())
                    {
                        foreach (var r in records)
                        {
                            try
                            {
                                switch (r.EntityType)
                                {
                                    case EntityTypes.Customer: WriteCustomer(lib, r); break;
                                    case EntityTypes.Vendor: WriteVendor(lib, r); break;
                                    case EntityTypes.Item: WriteItem(lib, r); break;
                                    default:
                                        throw new NotSupportedException("Direct mode writes customers, vendors and items only.");
                                }
                                results.Add(SyncResult.For(r, SyncResult.Sent, Method));
                                Log.Info($"Direct: saved {EntityTypes.Label(r.EntityType)} {r.PeachtreeId}");
                            }
                            catch (Exception ex)
                            {
                                results.Add(SyncResult.For(r, SyncResult.Failed, Method, Explain(ex, r)));
                                Log.Error($"Direct: {EntityTypes.Label(r.EntityType)} {r.PeachtreeId} failed: {Explain(ex, r)}");
                            }
                        }
                    }
                }
                finally
                {
                    lib.Logout();
                }
                return results;
            });
        }

        private static void WriteCustomer(PeachtreeLibrary lib, SyncRecord r)
        {
            var d = r.Data;
            bool exists = lib.Exists("Customer", "DoesCustomerExist", r.PeachtreeId);
            var c = lib.Open("Customer", r.PeachtreeId, exists);
            // Peachtree keeps the customer name in Description (that is what
            // Sage's adapter fills in).
            PeachtreeLibrary.Set(c, "Description", Cut(Json.Str(d, "name"), 39));
            lib.EnsurePrimaryContact(c, Cut(Json.Str(d, "name"), 39));
            PeachtreeLibrary.Set(c, "ContactName", Cut(Json.Str(d, "contactName"), 20));
            PeachtreeLibrary.Set(c, "PhoneNumber", Cut(Json.Str(d, "phone1"), 20));
            PeachtreeLibrary.Set(c, "PhoneNumber2", Cut(Json.Str(d, "phone2"), 20));
            PeachtreeLibrary.Set(c, "Address1", Cut(Json.Str(d, "address"), 30));
            PeachtreeLibrary.Set(c, "SalesTaxResaleNumber", Cut(Json.Str(d, "tinNumber"), 13));
            ValidateAndSave(lib, c);
        }

        private static void WriteVendor(PeachtreeLibrary lib, SyncRecord r)
        {
            var d = r.Data;
            bool exists = lib.Exists("Vendor", "DoesVendorExist", r.PeachtreeId);
            var v = lib.Open("Vendor", r.PeachtreeId, exists);
            PeachtreeLibrary.Set(v, "Description", Cut(Json.Str(d, "name"), 39));
            PeachtreeLibrary.Set(v, "Contact", Cut(Json.Str(d, "contactName"), 20));
            PeachtreeLibrary.Set(v, "PhoneNumber", Cut(Json.Str(d, "phone"), 20));
            PeachtreeLibrary.Set(v, "Email", Cut(Json.Str(d, "email"), 64));
            PeachtreeLibrary.Set(v, "Address1", Cut(Json.Str(d, "address"), 30));
            PeachtreeLibrary.Set(v, "City", Cut(Json.Str(d, "city"), 20));
            PeachtreeLibrary.Set(v, "Country", Cut(Json.Str(d, "country"), 15));
            PeachtreeLibrary.Set(v, "FederalEIN", Cut(Json.Str(d, "tinNumber"), 11));
            ValidateAndSave(lib, v);
        }

        private static void WriteItem(PeachtreeLibrary lib, SyncRecord r)
        {
            var d = r.Data;
            bool exists = lib.Exists("InventoryItem", "DoesInventoryItemExist", r.PeachtreeId);
            var item = lib.Open("InventoryItem", r.PeachtreeId, exists);
            PeachtreeLibrary.Set(item, "Description", Cut(Json.Str(d, "name"), 30));
            PeachtreeLibrary.Set(item, "SalesDescription", Cut(Json.Str(d, "name"), 160));
            PeachtreeLibrary.Set(item, "Category", Cut(Json.Str(d, "category"), 8));
            PeachtreeLibrary.Set(item, "StockingUM", Cut(Json.Str(d, "unit"), 6));
            PeachtreeLibrary.Set(item, "IsInactive", !Json.Bool(d, "isActive"));
            // Item class and G/L accounts keep Peachtree's defaults for new items:
            // their codes are record numbers that must be checked on a copy first.
            ValidateAndSave(lib, item);
        }

        private static void ValidateAndSave(PeachtreeLibrary lib, object entity)
        {
            // Save() validates and reports Peachtree's problems itself.
            PeachtreeLibrary.Set(entity, "TransactionAuditDescription", AuditDescription);
            PeachtreeLibrary.Save(entity);
        }

        /// <summary>Turn the library's exceptions into the messages Sage's adapter uses.</summary>
        private static string Explain(Exception ex, SyncRecord r)
        {
            var name = (ex.InnerException ?? ex).GetType().Name;
            if (name == "DuplicateValueException")
                return $"Peachtree says ID {r.PeachtreeId} already exists.";
            if (name == "NullReferenceException")
                return $"{r.PeachtreeId} is probably open (locked) on another Peachtree station. It will be tried again.";
            return ex.Message;
        }

        private static string Cut(string s, int max) =>
            string.IsNullOrEmpty(s) ? s : (s.Length > max ? s.Substring(0, max).TrimEnd() : s);
    }
}
