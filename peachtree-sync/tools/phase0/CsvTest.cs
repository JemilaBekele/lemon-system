using System; using System.Collections.Generic; using System.IO; using PeachtreeSync.Core; using PeachtreeSync.Writers;
class C {
  static SyncRecord R(string type, string id, string json) { return new SyncRecord { EntityType = type, LocalId = id, PeachtreeId = id, State = "new", Date = new DateTime(2010,3,16), Data = (IDictionary<string,object>)Json.Parse(json) }; }
  static void Main(string[] a) {
    var s = new AppSettings { ExportFolder = a[0], AccountReceivable="11000-00", AccountSales="40000-00", AccountVatPayable="23100-00", AccountPayable="20000-00", AccountPurchases="12000-00", AccountInventory="12000-00", AccountCostOfSales=a[1], AccountCash="10200-00" };
    var w = new CsvExportWriter(s, CsvLayouts.Load());
    var recs = new List<SyncRecord> {
      R("customer","PTCSV-CUST","{\"name\":\"CSV Test Customer\",\"contactName\":\"Test Contact\",\"address\":\"1 Test Street\",\"phone1\":\"0911000000\",\"tinNumber\":\"0012345678\"}"),
      R("vendor","PTCSV-VEND","{\"name\":\"CSV Test Vendor\",\"contactName\":\"Test Contact\",\"address\":\"2 Test Street\",\"phone\":\"0911000001\"}"),
      R("item","PTCSV-ITEM","{\"name\":\"CSV Test Item\",\"productName\":\"CSV Test Item\",\"price\":50,\"isActive\":true,\"unit\":\"Each\",\"category\":\"TEST\"}"),
      R("sale","PTCSV-INV-1","{\"invoiceNo\":\"PTCSV-INV-1\",\"customerId\":\"PTCSV-CUST\",\"customerName\":\"CSV Test Customer\",\"date\":\"2010-03-16\",\"discount\":0,\"vat\":15,\"grandTotal\":115,\"lines\":[{\"itemId\":\"PTCSV-ITEM\",\"description\":\"CSV Test Item\",\"quantity\":2,\"unitPrice\":50,\"amount\":100}]}"),
      R("purchase","PTCSV-PUR-1","{\"invoiceNo\":\"PTCSV-PUR-1\",\"vendorId\":\"PTCSV-VEND\",\"vendorName\":\"CSV Test Vendor\",\"date\":\"2010-03-16\",\"grandTotal\":200,\"lines\":[{\"itemId\":\"PTCSV-ITEM\",\"description\":\"CSV Test Item\",\"quantity\":10,\"unitPrice\":20,\"amount\":200}]}"),
      R("purchasePayment","PTCSV-PAY-1","{\"reference\":\"PTCSV-PAY-1\",\"vendorId\":\"PTCSV-VEND\",\"vendorName\":\"CSV Test Vendor\",\"appliesToInvoiceNo\":\"PTCSV-PUR-1\",\"date\":\"2010-03-16\",\"amount\":80}") };
    foreach (var r in w.Write(recs)) Console.WriteLine(r.EntityType + " " + r.Status + " " + r.Message);
    foreach (var n in w.NotReady) Console.WriteLine("NOT READY " + n.Item2);
    Console.WriteLine(w.RunFolder);
  }
}
