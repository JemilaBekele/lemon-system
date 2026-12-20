using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Threading;
using PeachtreeSync.Core;

namespace PeachtreeSync.Writers
{
    /// <summary>
    /// Late-bound access to Peachtree 2010's internal .NET library
    /// (Sage.Peachtree.BusinessLogic.dll), the same library Sage's own
    /// Integration Services adapter uses. Undocumented and unsupported by Sage:
    /// see docs/PEACHTREE_INTEGRATION_PLAN.md section 2.3. Only use it on a
    /// COPY of the company until it has been checked.
    /// </summary>
    public sealed class PeachtreeLibrary
    {
        private const string Ns = "Sage.Peachtree.BusinessLogic.";
        private static readonly object LoadLock = new object();
        private static PeachtreeLibrary _loaded;
        private static string _folder;

        private readonly Assembly _businessLogic;

        private PeachtreeLibrary(Assembly businessLogic)
        {
            _businessLogic = businessLogic;
        }

        /// <summary>Load the libraries from the Peachtree program folder (once per process).</summary>
        public static PeachtreeLibrary Load(string programFolder)
        {
            lock (LoadLock)
            {
                if (_loaded != null)
                {
                    if (!string.Equals(_folder, programFolder, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidOperationException("Restart the app after changing the Peachtree program folder.");
                    return _loaded;
                }
                if (Environment.Is64BitProcess)
                    throw new InvalidOperationException("Peachtree's libraries need a 32-bit process.");
                var bl = Path.Combine(programFolder ?? "", "Sage.Peachtree.BusinessLogic.dll");
                if (!File.Exists(bl))
                    throw new FileNotFoundException("Sage.Peachtree.BusinessLogic.dll not found. Check the Peachtree program folder in Settings.", bl);

                _folder = programFolder;
                AppDomain.CurrentDomain.AssemblyResolve += ResolveFromPeachtreeFolder;
                // Native parts of Peachtree are found through PATH
                var path = Environment.GetEnvironmentVariable("PATH") ?? "";
                if (path.IndexOf(programFolder, StringComparison.OrdinalIgnoreCase) < 0)
                    Environment.SetEnvironmentVariable("PATH", programFolder + ";" + path);

                var businessLogic = Assembly.LoadFrom(bl);
                _loaded = new PeachtreeLibrary(businessLogic);
                return _loaded;
            }
        }

        private static Assembly ResolveFromPeachtreeFolder(object sender, ResolveEventArgs args)
        {
            var name = new AssemblyName(args.Name).Name;
            var candidate = Path.Combine(_folder ?? "", name + ".dll");
            return File.Exists(candidate) ? Assembly.LoadFrom(candidate) : null;
        }

        public Type Type(string shortName) =>
            _businessLogic.GetType(Ns + shortName, throwOnError: true);

        public string Version => _businessLogic.GetName().Version.ToString();

        /// <summary>Checks that the types the app uses are there. Touches no company data.</summary>
        public List<string> CheckTypes()
        {
            var report = new List<string> { "Sage.Peachtree.BusinessLogic " + Version };
            foreach (var t in new[] { "CompanySession", "Company", "Customer", "Vendor", "InventoryItem", "SalesInvoice", "PurchaseInvoice", "CashDisbursement" })
            {
                try { Type(t); report.Add("  found " + t); }
                catch (Exception ex) { report.Add($"  MISSING {t}: {ex.Message}"); }
            }
            return report;
        }

        // ---- Session -------------------------------------------------------------

        public object Session
        {
            get
            {
                var p = Type("CompanySession").GetProperty("Instance", BindingFlags.Public | BindingFlags.Static);
                return p.GetValue(null, null);
            }
        }

        /// <summary>
        /// The company's Pervasive database name (DBN). Peachtree writes it into
        /// CrystalReports.udl ("Data Source=...") in the company folder when it
        /// opens the company. Null when the file is not there.
        /// </summary>
        public static string DetectDatabaseName(string companyFolder)
        {
            var udl = Path.Combine(companyFolder ?? "", "CrystalReports.udl");
            if (!File.Exists(udl)) return null;
            foreach (var part in File.ReadAllText(udl).Split(';'))
            {
                var kv = part.Split(new[] { '=' }, 2);
                if (kv.Length == 2 && kv[0].Trim().Equals("Data Source", StringComparison.OrdinalIgnoreCase))
                    return kv[1].Trim();
            }
            return null;
        }

        /// <summary>The database name from Settings, or the one found in the company folder.</summary>
        public static string DatabaseNameFor(AppSettings s) =>
            string.IsNullOrWhiteSpace(s.DatabaseName) ? DetectDatabaseName(s.CompanyFolder) : s.DatabaseName.Trim();

        public bool IsUserSecurityEnabled(AppSettings s)
        {
            var session = Session;
            var m = session.GetType().GetMethod("IsUserSecurityEnabled", new[] { typeof(string), typeof(string) });
            try
            {
                return (bool)Unwrap(() => m.Invoke(session, new object[] { s.PervasiveServer, DatabaseNameFor(s) }));
            }
            catch (InvalidOperationException ex) when (ex.Message.Contains("2301"))
            {
                throw new InvalidOperationException(
                    $"Pervasive does not know the database name '{DatabaseNameFor(s)}' on {s.PervasiveServer}. " +
                    "Open this company once in Peachtree on this PC (that registers it), then try again.", ex);
            }
        }

        /// <summary>
        /// Logs in like Sage's own adapter: with the Peachtree user and password,
        /// or with no user when the company has no user security set up.
        /// </summary>
        public void Login(AppSettings s)
        {
            if (string.IsNullOrWhiteSpace(s.CompanyFolder) || !Directory.Exists(s.CompanyFolder))
                throw new InvalidOperationException("Set an existing company data folder in Settings.");
            var dbn = DatabaseNameFor(s);
            if (string.IsNullOrWhiteSpace(dbn))
                throw new InvalidOperationException(
                    "No Pervasive database name for this company. Open the company once in Peachtree (that registers it), or enter the name in Settings.");

            bool security = IsUserSecurityEnabled(s);
            if (security && string.IsNullOrWhiteSpace(s.PeachtreeUser))
                throw new InvalidOperationException("This company has user security: set the Peachtree user and password in Settings.");
            string user = security || !string.IsNullOrWhiteSpace(s.PeachtreeUser) ? s.PeachtreeUser : null;
            string password = user == null ? null : s.PeachtreePassword ?? "";

            var session = Session;
            var login = session.GetType().GetMethod("LoginExternalUser",
                new[] { typeof(string), typeof(string), typeof(string), typeof(string), typeof(string) });
            if (login == null) throw new MissingMethodException("CompanySession.LoginExternalUser not found.");
            bool ok;
            try
            {
                ok = (bool)Unwrap(() => login.Invoke(session, new object[] { s.PervasiveServer, dbn, user, password, s.CompanyFolder }));
            }
            catch (InvalidOperationException ex) when (ex.InnerException?.GetType().Name == "TableLockedException")
            {
                throw new InvalidOperationException(
                    "Peachtree has the company locked for a single-user task (Data Verification, backup, year-end...). Try again when it is finished.", ex);
            }
            if (!ok) throw new InvalidOperationException("Peachtree refused the login (user, password, database name or folder).");
        }

        public void Logout()
        {
            var session = Session;
            Unwrap(() => session.GetType().GetMethod("LogoutExternalUser", System.Type.EmptyTypes).Invoke(session, null));
        }

        /// <summary>
        /// Marks the company as in use, the way Sage's adapter does before it
        /// edits records, so Peachtree's single-user tasks (backup, close year,
        /// purge) wait until we are done. Dispose to release.
        /// </summary>
        public IDisposable FlagCompanyInUse()
        {
            var session = Session;
            var m = session.GetType().GetMethod("FlagCompanyInUse", new[] { typeof(bool) });
            var flag = Unwrap(() => m.Invoke(session, new object[] { false }));
            if (flag == null)
                throw new InvalidOperationException("Peachtree is busy with a single-user task (backup, year-end or similar). Try again later.");
            return new Release(() => Unwrap(() => flag.GetType().GetMethod("End", System.Type.EmptyTypes)?.Invoke(flag, null)));
        }

        private sealed class Release : IDisposable
        {
            private Action _action;
            public Release(Action action) { _action = action; }
            public void Dispose() { var a = _action; _action = null; a?.Invoke(); }
        }

        private object CompanyInstance =>
            Type("Company").GetProperty("Instance", BindingFlags.Public | BindingFlags.Static).GetValue(null, null);

        public string CompanyName() => Get(CompanyInstance, "CompanyName") as string;

        /// <summary>The database name stored inside the company's own files.</summary>
        public string CompanyDatabaseName() => Get(CompanyInstance, "DBN") as string;

        // ---- Business objects ------------------------------------------------------

        public bool Exists(string typeName, string existsMethod, string id)
        {
            var m = Type(typeName).GetMethod(existsMethod, BindingFlags.Public | BindingFlags.Static, null, new[] { typeof(string) }, null);
            if (m == null) throw new MissingMethodException($"{typeName}.{existsMethod}(string) not found.");
            return (bool)Unwrap(() => m.Invoke(null, new object[] { id }));
        }

        /// <summary>A loaded existing record, or a new one with Peachtree's defaults.</summary>
        public object Open(string typeName, string id, bool exists)
        {
            var obj = Activator.CreateInstance(Type(typeName));
            if (exists)
            {
                var load = obj.GetType().GetMethod("Load", new[] { typeof(string) });
                Unwrap(() => load.Invoke(obj, new object[] { id }));
            }
            else
            {
                // Sage's adapter refreshes the type's cached defaults (static) first.
                var refresh = obj.GetType().GetMethod("RefreshDefaults", BindingFlags.Public | BindingFlags.Static, null, System.Type.EmptyTypes, null);
                if (refresh != null) Unwrap(() => refresh.Invoke(null, null));
                var defaults = obj.GetType().GetMethod("LoadDefaults", System.Type.EmptyTypes);
                Unwrap(() => defaults?.Invoke(obj, null));
                Set(obj, "ID", id);
            }
            return obj;
        }

        /// <summary>Set a property when it exists and the value is not empty. Returns true when set.</summary>
        public static bool Set(object obj, string property, object value)
        {
            if (obj == null || value == null || (value is string s && s.Length == 0)) return false;
            var p = obj.GetType().GetProperty(property, BindingFlags.Public | BindingFlags.Instance);
            if (p == null || !p.CanWrite) return false;
            var target = Nullable.GetUnderlyingType(p.PropertyType) ?? p.PropertyType;
            var converted = target.IsEnum ? Enum.Parse(target, value.ToString()) : Convert.ChangeType(value, target);
            Unwrap(() => { p.SetValue(obj, converted, null); return null; });
            return true;
        }

        /// <summary>
        /// A new customer needs a primary contact before Save() (Customer.OnValidating
        /// reads it). Same steps as Sage's adapter: new Contact, primary-contact
        /// defaults, the customer's Guid, its first address, add to Contacts.
        /// </summary>
        public void EnsurePrimaryContact(object entity, string companyName)
        {
            var contacts = Get(entity, "Contacts");
            if (contacts == null) return;
            var getPrimary = contacts.GetType().GetMethod("GetPrimaryContact", System.Type.EmptyTypes);
            var primary = getPrimary == null ? null : Unwrap(() => getPrimary.Invoke(contacts, null));
            if (primary == null)
            {
                primary = Activator.CreateInstance(Type("Contact"));
                Unwrap(() => primary.GetType().GetMethod("LoadDefaultValuesPrimaryContact", System.Type.EmptyTypes).Invoke(primary, null));
                SetRaw(primary, "Guid", Get(entity, "Guid"));
                if (Get(entity, "Addresses") is IEnumerable addresses)
                {
                    var first = addresses.Cast<object>().FirstOrDefault();
                    if (first != null) SetRaw(primary, "ContactAddress", first);
                }
                var add = contacts.GetType().GetMethods(BindingFlags.Public | BindingFlags.Instance)
                    .First(m => m.Name == "Add" && m.GetParameters().Length == 1 && m.GetParameters()[0].ParameterType.IsInstanceOfType(primary));
                Unwrap(() => add.Invoke(contacts, new[] { primary }));
            }
            Set(primary, "CompanyName", companyName);
        }

        /// <summary>Set a property to an object value without conversion.</summary>
        public static void SetRaw(object obj, string property, object value)
        {
            var p = obj.GetType().GetProperty(property, BindingFlags.Public | BindingFlags.Instance);
            if (p == null || !p.CanWrite) return;
            Unwrap(() => { p.SetValue(obj, value, null); return null; });
        }

        public static object Get(object obj, string property) =>
            obj?.GetType().GetProperty(property, BindingFlags.Public | BindingFlags.Instance)?.GetValue(obj, null);

        /// <summary>
        /// Save like Sage's adapter: Save() runs Peachtree's own validation and
        /// throws a ValidationException with the problem list when the record
        /// is not accepted. (Calling Validate() yourself crashes inside
        /// Customer.OnValidating, so the adapter never does.)
        /// </summary>
        public static void Save(object obj)
        {
            // Pick the most derived parameterless Save()
            var save = obj.GetType().GetMethods(BindingFlags.Public | BindingFlags.Instance)
                .Where(m => m.Name == "Save" && m.GetParameters().Length == 0)
                .OrderByDescending(m => Depth(m.DeclaringType))
                .FirstOrDefault();
            if (save == null) throw new MissingMethodException("Save() not found.");
            try
            {
                save.Invoke(obj, null);
            }
            catch (TargetInvocationException ex) when (ex.InnerException?.GetType().Name == "ValidationException")
            {
                var messages = new List<string>();
                if (Get(ex.InnerException, "ProblemList") is IEnumerable problems)
                {
                    foreach (var p in problems)
                    {
                        if (Get(p, "HadAnError") is bool error && error)
                            messages.Add($"{Get(p, "PropertyName")}: {Get(p, "Message")}");
                    }
                }
                throw new InvalidOperationException("Peachtree did not accept it: " +
                    (messages.Count > 0 ? string.Join("; ", messages) : ex.InnerException.Message), ex.InnerException);
            }
            catch (TargetInvocationException ex) when (ex.InnerException != null)
            {
                throw new InvalidOperationException(ex.InnerException.GetType().Name + ": " + ex.InnerException.Message, ex.InnerException);
            }
        }

        private static int Depth(Type t)
        {
            int d = 0;
            for (; t != null; t = t.BaseType) d++;
            return d;
        }

        /// <summary>Call through reflection and surface Peachtree's own exception message.</summary>
        public static object Unwrap(Func<object> call)
        {
            try { return call(); }
            catch (TargetInvocationException ex) when (ex.InnerException != null)
            {
                throw new InvalidOperationException(ex.InnerException.GetType().Name + ": " + ex.InnerException.Message, ex.InnerException);
            }
        }

        /// <summary>Run work on a single-threaded apartment thread (Peachtree's COM parts expect STA).</summary>
        public static T RunSta<T>(Func<T> work)
        {
            T result = default(T);
            Exception error = null;
            var thread = new Thread(() =>
            {
                try { result = work(); }
                catch (Exception ex) { error = ex; }
            });
            thread.SetApartmentState(ApartmentState.STA);
            thread.IsBackground = true;
            thread.Start();
            thread.Join();
            if (error != null) throw new InvalidOperationException(error.Message, error);
            return result;
        }
    }
}
