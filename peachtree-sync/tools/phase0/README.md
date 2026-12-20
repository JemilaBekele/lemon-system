# Phase 0 research tools

Small one-file C# programs used to work out how Peachtree 2010's internal library
behaves. They are not part of the app. Build each one with the .NET Framework compiler, as 32-bit:

```
C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe -nologo -platform:x86 -out:Dump.exe Dump.cs
copy Inspect.exe.config Dump.exe.config   (each exe needs it: Peachtree's libraries are .NET 2.0 mixed mode)
```

| Tool | What it does | Writes? |
|---|---|---|
| `Inspect` | Lists types/members of a Peachtree assembly by regex | no |
| `Members` | Lists all members (incl. inherited) of one type | no |
| `Calls` | Lists the methods/strings a compiled method calls (used on Sage's AIS adapter) | no |
| `Dump` | Logs in and dumps invoices, accounts, customers, periods | no |
| `NewInv` | (Has no folder check: be careful.) Builds the test sales invoice: `defaults`, `save <ref>`, `delete <journal guid>`, `balances` | **yes, on a COPY only** |
| `Post` | Runs Peachtree's own SmartPosting engine on one company: `Post.exe <folder>`. Hard-coded to refuse any folder except `ptsyncts` | **yes, on the COPY only** |
| `PurPay` | Test vendor, purchase and supplier payment: `vendor`, `purchase <ref> <amount>`, `pay <ref> <amount> <bill ref>`, `show`. Refuses any folder except `ptsyncts`; run `Post` afterwards | **yes, on the COPY only** |
| `ItemTest` | Test items and item lines: `items`, `sale <ref>`, `purchase <ref>`, `credit <ref>`, `show`. Needs the customer `PTSYNC-TEST` and vendor `PTSYNC-VEND` first. Refuses any folder except `ptsyncts`; run `Post` afterwards | **yes, on the COPY only** |
| `CsvTest` | Makes a small set of import files with the app's CSV writer (compile with `-r:PeachtreeSync.exe`, run next to it) | files only |
| `Dbn` | Pervasive database names: `list`, `create`, `drop` | `create`/`drop` change Pervasive's DBN list |

`Dump` and `NewInv` take `<DBN> <company folder> <command> [args]` and log in with no user
(user security off). Use them only against a copy of a company.

The folder check does **not** check the database name. Make sure the DBN you pass belongs to the copy, not to a live company
(see section 3 of [the developer guide](../../../docs/PEACHTREE_DEVELOPER_GUIDE.md)).
