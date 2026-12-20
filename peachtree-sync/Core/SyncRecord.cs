using System;
using System.Collections.Generic;

namespace PeachtreeSync.Core
{
    public static class EntityTypes
    {
        public const string Customer = "customer";
        public const string Vendor = "vendor";
        public const string Item = "item";
        public const string Sale = "sale";
        public const string SaleCredit = "saleCredit";
        public const string Purchase = "purchase";
        public const string PurchasePayment = "purchasePayment";

        /// <summary>The order records must reach Peachtree: master data before the transactions that use it.</summary>
        public static readonly string[] Order =
            { Customer, Vendor, Item, Sale, SaleCredit, Purchase, PurchasePayment };

        public static bool IsMasterData(string type) =>
            type == Customer || type == Vendor || type == Item;

        public static int Rank(string type)
        {
            int i = Array.IndexOf(Order, type);
            return i < 0 ? 99 : i;
        }

        public static string Label(string type)
        {
            switch (type)
            {
                case Customer: return "Customer";
                case Vendor: return "Vendor";
                case Item: return "Item";
                case Sale: return "Sales invoice";
                case SaleCredit: return "Credit memo";
                case Purchase: return "Purchase";
                case PurchasePayment: return "Supplier payment";
                default: return type;
            }
        }

        public static string PluralLabel(string type)
        {
            switch (type)
            {
                case Customer: return "Customers";
                case Vendor: return "Vendors";
                case Item: return "Items";
                case Sale: return "Sales invoices";
                case SaleCredit: return "Credit memos";
                case Purchase: return "Purchases";
                case PurchasePayment: return "Supplier payments";
                default: return type;
            }
        }
    }

    /// <summary>One record waiting for Peachtree, as the backend sends it.</summary>
    public class SyncRecord
    {
        public string EntityType { get; set; }
        public string LocalId { get; set; }
        public string PeachtreeId { get; set; }
        /// <summary>"new" or "changed" (master data changed after it was sent).</summary>
        public string State { get; set; }
        public string Reference { get; set; }
        public DateTime? Date { get; set; }
        public string Description { get; set; }
        public decimal? Amount { get; set; }
        /// <summary>Last result stored in the backend (null = never tried).</summary>
        public string LastStatus { get; set; }
        public string LastError { get; set; }
        public int Attempts { get; set; }
        public IDictionary<string, object> Data { get; set; }
        public IDictionary<string, object> Raw { get; set; }

        public bool IsChanged => State == "changed";

        public static SyncRecord FromJson(object o)
        {
            var sync = Json.Dict(o, "sync");
            return new SyncRecord
            {
                EntityType = Json.Str(o, "entityType"),
                LocalId = Json.Str(o, "localId"),
                PeachtreeId = Json.Str(o, "peachtreeId"),
                State = Json.Str(o, "state"),
                Reference = Json.Str(o, "reference"),
                Date = Json.Date(o, "date"),
                Description = Json.Str(o, "description"),
                Amount = Json.Dec(o, "amount"),
                LastStatus = Json.Str(sync, "status"),
                LastError = Json.Str(sync, "lastError"),
                Attempts = Json.Int(sync, "attempts"),
                Data = Json.Dict(o, "data") ?? new Dictionary<string, object>(),
                Raw = o as IDictionary<string, object>,
            };
        }
    }

    /// <summary>What happened to one record; sent back to the backend.</summary>
    public class SyncResult
    {
        public const string Sent = "SENT";
        public const string Exported = "EXPORTED";
        public const string Failed = "FAILED";
        public const string Skipped = "SKIPPED";

        public string EntityType { get; set; }
        public string LocalId { get; set; }
        public string Status { get; set; }
        public string PeachtreeId { get; set; }
        public string Method { get; set; }
        public string Message { get; set; }
        public decimal? Amount { get; set; }
        public string FileName { get; set; }

        public static SyncResult For(SyncRecord r, string status, string method, string message = null)
        {
            return new SyncResult
            {
                EntityType = r.EntityType,
                LocalId = r.LocalId,
                Status = status,
                PeachtreeId = r.PeachtreeId,
                Method = method,
                Message = message,
                // Payments: the backend adds up sent amounts to know what is left
                Amount = r.EntityType == EntityTypes.PurchasePayment ? r.Amount : null,
            };
        }

        public Dictionary<string, object> ToJson()
        {
            var d = new Dictionary<string, object>
            {
                ["entityType"] = EntityType,
                ["localId"] = LocalId,
                ["status"] = Status,
            };
            if (PeachtreeId != null) d["peachtreeId"] = PeachtreeId;
            if (Method != null) d["method"] = Method;
            if (Message != null) d["message"] = Message;
            if (Amount != null) d["amount"] = Amount.Value;
            if (FileName != null) d["fileName"] = FileName;
            return d;
        }
    }
}
