using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using PeachtreeSync.Core;
using PeachtreeSync.Writers;

namespace PeachtreeSync.UI
{
    public class MainForm : Form
    {
        private AppSettings _settings;
        private List<SyncRecord> _pending = new List<SyncRecord>();
        private bool _busy;
        private DateTime? _nextAutoRun;
        private string _lastExportFolder;
        private int _historyPage = 1;
        private int _historyTotal;

        // Toolbar
        private readonly ToolStripButton _btnRefresh = new ToolStripButton("Refresh");
        private readonly ToolStripButton _btnSendSelected = new ToolStripButton("Send selected");
        private readonly ToolStripButton _btnSendAll = new ToolStripButton("Send all waiting");
        private readonly ToolStripButton _btnManual = new ToolStripButton("Entered by hand");
        private readonly ToolStripButton _btnSkip = new ToolStripButton("Skip");
        private readonly ToolStripButton _btnReset = new ToolStripButton("Send again");
        private readonly ToolStripButton _btnFolder = new ToolStripButton("Open import folder");
        private readonly ToolStripDropDownButton _btnTools = new ToolStripDropDownButton("Tools");
        private readonly ToolStripButton _btnSettings = new ToolStripButton("Settings...");
        private readonly CheckBox _chkAuto = new CheckBox { Text = "Automatic mode", AutoSize = true, BackColor = Color.Transparent, Padding = new Padding(6, 3, 0, 0) };

        // Filters
        private readonly ToolStripComboBox _cmbType = new ToolStripComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 190 };
        private readonly ToolStripTextBox _txtSearch = new ToolStripTextBox { Width = 220 };

        // Tabs
        private readonly TabControl _tabs = new TabControl { Dock = DockStyle.Fill };
        private readonly DataGridView _gridWaiting = NewGrid();
        private readonly DataGridView _gridHistory = NewGrid();
        private readonly TextBox _txtLog = new TextBox { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Both, WordWrap = false, Dock = DockStyle.Fill, Font = new Font("Consolas", 9f), BackColor = Color.White };
        private readonly ToolStripComboBox _cmbHistoryStatus = new ToolStripComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 110 };
        private readonly ToolStripComboBox _cmbHistoryType = new ToolStripComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 150 };
        private readonly ToolStripTextBox _txtHistorySearch = new ToolStripTextBox { Width = 180 };
        private readonly ToolStripLabel _lblHistoryPage = new ToolStripLabel();

        // Status bar
        private readonly ToolStripStatusLabel _lblStatus = new ToolStripStatusLabel { Spring = true, TextAlign = ContentAlignment.MiddleLeft };
        private readonly ToolStripStatusLabel _lblCounts = new ToolStripStatusLabel();
        private readonly ToolStripStatusLabel _lblNext = new ToolStripStatusLabel();

        private readonly Timer _autoTimer = new Timer { Interval = 15000 };
        private readonly NotifyIcon _tray = new NotifyIcon();

        public MainForm()
        {
            _settings = AppSettings.Load();
            Text = "Peachtree Sync";
            Width = 1250;
            Height = 760;
            StartPosition = FormStartPosition.CenterScreen;
            Font = new Font("Segoe UI", 9f);
            Icon = SystemIcons.Application;

            BuildLayout();
            Log.Written += OnLogWritten;

            _tray.Icon = Icon;
            _tray.Text = "Peachtree Sync";
            _tray.Visible = true;
            _tray.DoubleClick += (s, e) => { Show(); WindowState = FormWindowState.Normal; Activate(); };
            _tray.ContextMenuStrip = new ContextMenuStrip();
            _tray.ContextMenuStrip.Items.Add("Open", null, (s, e) => { Show(); WindowState = FormWindowState.Normal; Activate(); });
            _tray.ContextMenuStrip.Items.Add("Send all waiting now", null, async (s, e) => await SendAllAsync(automatic: false));
            _tray.ContextMenuStrip.Items.Add("Exit", null, (s, e) => Close());

            _autoTimer.Tick += async (s, e) => await OnAutoTickAsync();
            _autoTimer.Start();

            Shown += async (s, e) =>
            {
                Log.Info($"Peachtree Sync {Application.ProductVersion} started. Settings: {AppSettings.FilePath}");
                if (string.IsNullOrWhiteSpace(_settings.IntegrationKey))
                {
                    SetStatus("Open Settings and enter the backend URL and integration key.");
                    return;
                }
                _chkAuto.Checked = _settings.AutoMode;
                await RefreshPendingAsync();
            };
            Resize += (s, e) =>
            {
                if (WindowState == FormWindowState.Minimized && _chkAuto.Checked)
                {
                    Hide();
                    _tray.ShowBalloonTip(3000, "Peachtree Sync", "Still running in automatic mode.", ToolTipIcon.Info);
                }
            };
            FormClosed += (s, e) => { _tray.Visible = false; _tray.Dispose(); };
        }

        // ---- Layout -------------------------------------------------------------------

        private void BuildLayout()
        {
            var toolbar = new ToolStrip { GripStyle = ToolStripGripStyle.Hidden, Padding = new Padding(6, 2, 6, 2), ImageScalingSize = new Size(16, 16) };
            _btnRefresh.ToolTipText = "Ask the stock system what is waiting for Peachtree";
            _btnSendSelected.ToolTipText = "Send the selected records now";
            _btnSendAll.ToolTipText = "Send everything waiting (switched-off types included when sent by hand)";
            _btnManual.ToolTipText = "Selected records were entered in Peachtree by hand: mark them done";
            _btnSkip.ToolTipText = "Never send the selected records";
            _btnReset.ToolTipText = "Offer the selected records again (e.g. after an import failed in Peachtree)";
            _btnFolder.ToolTipText = "Open the folder with the latest import files";
            _btnSendSelected.Font = new Font(Font, FontStyle.Bold);

            _btnTools.DropDownItems.Add("Check CSV layout against a Peachtree export...", null, (s, e) => new LayoutCheckForm().ShowDialog(this));
            _btnTools.DropDownItems.Add("Check Peachtree library (no login)", null, (s, e) => CheckLibrary());
            _btnTools.DropDownItems.Add("Test Peachtree login (direct mode, read only)", null, async (s, e) => await TestLoginAsync());
            _btnTools.DropDownItems.Add(new ToolStripSeparator());
            _btnTools.DropDownItems.Add("Open log folder", null, (s, e) => OpenFolder(Log.Folder));

            _btnRefresh.Click += async (s, e) => await RefreshPendingAsync();
            _btnSendSelected.Click += async (s, e) => await SendSelectedAsync();
            _btnSendAll.Click += async (s, e) => await SendAllAsync(automatic: false);
            _btnManual.Click += async (s, e) => await MarkSelectedAsync(SyncResult.Sent, "MANUAL", "Entered in Peachtree by hand");
            _btnSkip.Click += async (s, e) => await MarkSelectedAsync(SyncResult.Skipped, null, "Skipped");
            _btnReset.Click += async (s, e) => await ResetSelectedAsync();
            _btnFolder.Click += (s, e) => OpenFolder(_lastExportFolder ?? _settings.ExportFolder);
            _btnSettings.Click += async (s, e) => await OpenSettingsAsync();
            _chkAuto.CheckedChanged += (s, e) => OnAutoChanged();

            toolbar.Items.AddRange(new ToolStripItem[]
            {
                _btnRefresh, new ToolStripSeparator(),
                _btnSendSelected, _btnSendAll, new ToolStripSeparator(),
                _btnManual, _btnSkip, _btnReset, new ToolStripSeparator(),
                _btnFolder, _btnTools, _btnSettings,
            });
            var autoHost = new ToolStripControlHost(_chkAuto) { Alignment = ToolStripItemAlignment.Right };
            toolbar.Items.Add(autoHost);

            // Waiting tab
            var filter = new ToolStrip { GripStyle = ToolStripGripStyle.Hidden, Dock = DockStyle.Top, Padding = new Padding(4, 2, 4, 2) };
            _cmbType.Items.Add("All waiting");
            foreach (var t in EntityTypes.Order) _cmbType.Items.Add(EntityTypes.PluralLabel(t));
            _cmbType.Items.Add("Failed before");
            _cmbType.SelectedIndex = 0;
            _cmbType.SelectedIndexChanged += (s, e) => FillWaitingGrid();
            _txtSearch.TextChanged += (s, e) => FillWaitingGrid();
            filter.Items.AddRange(new ToolStripItem[]
            {
                new ToolStripLabel("Show:"), _cmbType, new ToolStripSeparator(),
                new ToolStripLabel("Search:"), _txtSearch,
            });

            SetupWaitingColumns();
            _gridWaiting.CellDoubleClick += (s, e) =>
            {
                if (e.RowIndex >= 0 && _gridWaiting.Rows[e.RowIndex].Tag is SyncRecord r)
                    new DetailsForm($"{EntityTypes.Label(r.EntityType)} {r.Reference}", Json.Pretty(r.Raw)).ShowDialog(this);
            };
            var waitingPage = new TabPage("Waiting for Peachtree");
            waitingPage.Controls.Add(_gridWaiting);
            waitingPage.Controls.Add(filter);

            // History tab
            var historyBar = new ToolStrip { GripStyle = ToolStripGripStyle.Hidden, Dock = DockStyle.Top, Padding = new Padding(4, 2, 4, 2) };
            _cmbHistoryStatus.Items.AddRange(new object[] { "All", SyncResult.Exported, SyncResult.Sent, SyncResult.Failed, SyncResult.Skipped });
            _cmbHistoryStatus.SelectedIndex = 0;
            _cmbHistoryType.Items.Add("All types");
            foreach (var t in EntityTypes.Order) _cmbHistoryType.Items.Add(EntityTypes.PluralLabel(t));
            _cmbHistoryType.SelectedIndex = 0;
            var btnHistoryRefresh = new ToolStripButton("Load");
            var btnPrev = new ToolStripButton("< Newer");
            var btnNext = new ToolStripButton("Older >");
            btnHistoryRefresh.Click += async (s, e) => { _historyPage = 1; await LoadHistoryAsync(); };
            btnPrev.Click += async (s, e) => { if (_historyPage > 1) { _historyPage--; await LoadHistoryAsync(); } };
            btnNext.Click += async (s, e) => { if (_historyPage * 100 < _historyTotal) { _historyPage++; await LoadHistoryAsync(); } };
            historyBar.Items.AddRange(new ToolStripItem[]
            {
                new ToolStripLabel("Result:"), _cmbHistoryStatus,
                new ToolStripLabel("Type:"), _cmbHistoryType,
                new ToolStripLabel("Search:"), _txtHistorySearch, btnHistoryRefresh,
                new ToolStripSeparator(), btnPrev, btnNext, _lblHistoryPage,
            });
            SetupHistoryColumns();
            var historyPage = new TabPage("History");
            historyPage.Controls.Add(_gridHistory);
            historyPage.Controls.Add(historyBar);

            var logPage = new TabPage("Log");
            logPage.Controls.Add(_txtLog);

            _tabs.TabPages.AddRange(new[] { waitingPage, historyPage, logPage });
            _tabs.SelectedIndexChanged += async (s, e) =>
            {
                if (_tabs.SelectedTab == historyPage && _gridHistory.Rows.Count == 0) await LoadHistoryAsync();
            };

            var status = new StatusStrip();
            status.Items.AddRange(new ToolStripItem[] { _lblStatus, _lblCounts, _lblNext });

            Controls.Add(_tabs);
            Controls.Add(toolbar);
            Controls.Add(status);
        }

        private static DataGridView NewGrid()
        {
            var g = new DataGridView
            {
                Dock = DockStyle.Fill,
                ReadOnly = true,
                AllowUserToAddRows = false,
                AllowUserToDeleteRows = false,
                AllowUserToResizeRows = false,
                SelectionMode = DataGridViewSelectionMode.FullRowSelect,
                MultiSelect = true,
                RowHeadersVisible = false,
                AutoGenerateColumns = false,
                BackgroundColor = Color.White,
                BorderStyle = BorderStyle.None,
                CellBorderStyle = DataGridViewCellBorderStyle.SingleHorizontal,
                ColumnHeadersHeightSizeMode = DataGridViewColumnHeadersHeightSizeMode.AutoSize,
            };
            g.DefaultCellStyle.SelectionBackColor = Color.FromArgb(204, 228, 247);
            g.DefaultCellStyle.SelectionForeColor = Color.Black;
            g.AlternatingRowsDefaultCellStyle.BackColor = Color.FromArgb(248, 249, 251);
            return g;
        }

        private static DataGridViewTextBoxColumn Col(string header, int width, bool right = false, bool fill = false)
        {
            var c = new DataGridViewTextBoxColumn { HeaderText = header, Width = width, SortMode = DataGridViewColumnSortMode.Automatic };
            if (right) c.DefaultCellStyle.Alignment = DataGridViewContentAlignment.MiddleRight;
            if (fill) c.AutoSizeMode = DataGridViewAutoSizeColumnMode.Fill;
            return c;
        }

        private void SetupWaitingColumns()
        {
            _gridWaiting.Columns.AddRange(
                Col("Type", 120), Col("Peachtree ID / No.", 150), Col("Date", 90),
                Col("Description", 260, fill: true), Col("Amount", 100, right: true),
                Col("State", 70), Col("Last result", 90), Col("Tries", 45, right: true),
                Col("Last error", 300));
        }

        private void SetupHistoryColumns()
        {
            _gridHistory.Columns.AddRange(
                Col("Type", 120), Col("Peachtree ID / No.", 150), Col("Result", 80),
                Col("How", 70), Col("Amount", 90, right: true), Col("Tries", 45, right: true),
                Col("When", 130), Col("File / error", 400, fill: true));
        }

        // ---- Waiting list -------------------------------------------------------------

        private async Task RefreshPendingAsync()
        {
            await RunBusyAsync("Asking the stock system what is waiting...", async () =>
            {
                var pending = await new SyncEngine(_settings).LoadPendingAsync();
                _pending = pending.Records;
                FillWaitingGrid();
                SetStatus($"{_pending.Count} record(s) waiting for Peachtree (checked {DateTime.Now:HH:mm}).");
                if (pending.Warnings.Count > 0) SetStatus($"{_pending.Count} waiting - {pending.Warnings.Count} warning(s), see the Log tab.");
            });
        }

        private void FillWaitingGrid()
        {
            IEnumerable<SyncRecord> rows = _pending;
            int sel = _cmbType.SelectedIndex;
            if (sel >= 1 && sel <= EntityTypes.Order.Length)
            {
                var type = EntityTypes.Order[sel - 1];
                rows = rows.Where(r => r.EntityType == type);
            }
            else if (sel == EntityTypes.Order.Length + 1)
            {
                rows = rows.Where(r => r.LastStatus == SyncResult.Failed);
            }
            var q = _txtSearch.Text.Trim();
            if (q.Length > 0)
                rows = rows.Where(r =>
                    (r.Reference ?? "").IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0 ||
                    (r.Description ?? "").IndexOf(q, StringComparison.OrdinalIgnoreCase) >= 0);

            _gridWaiting.SuspendLayout();
            _gridWaiting.Rows.Clear();
            foreach (var r in rows)
            {
                int i = _gridWaiting.Rows.Add(
                    EntityTypes.Label(r.EntityType) + (_settings.IsTypeEnabled(r.EntityType) ? "" : " (off)"),
                    r.Reference,
                    r.Date?.ToString("yyyy-MM-dd"),
                    r.Description,
                    r.Amount?.ToString("#,##0.00"),
                    r.IsChanged ? "changed" : "new",
                    r.LastStatus,
                    r.Attempts > 0 ? r.Attempts.ToString() : "",
                    r.LastError);
                var row = _gridWaiting.Rows[i];
                row.Tag = r;
                if (r.LastStatus == SyncResult.Failed) row.DefaultCellStyle.ForeColor = Color.Firebrick;
                else if (r.IsChanged) row.DefaultCellStyle.ForeColor = Color.DarkGoldenrod;
            }
            _gridWaiting.ResumeLayout();

            var counts = EntityTypes.Order
                .Select(t => (t, n: _pending.Count(r => r.EntityType == t)))
                .Where(x => x.n > 0)
                .Select(x => $"{EntityTypes.PluralLabel(x.t)}: {x.n}");
            _lblCounts.Text = string.Join("   ", counts);
        }

        private List<SyncRecord> SelectedWaiting() =>
            _gridWaiting.SelectedRows.Cast<DataGridViewRow>().Select(r => r.Tag as SyncRecord).Where(r => r != null).ToList();

        // ---- Actions ----------------------------------------------------------------------

        private async Task SendSelectedAsync()
        {
            var selected = SelectedWaiting();
            if (selected.Count == 0) { SetStatus("Select one or more rows in the Waiting tab first."); return; }
            await SendAsync(selected, automatic: false);
        }

        private async Task SendAllAsync(bool automatic)
        {
            if (!automatic)
                await RefreshPendingAsync();
            if (_pending.Count == 0) { SetStatus("Nothing is waiting."); return; }
            await SendAsync(_pending, automatic);
        }

        private async Task SendAsync(IList<SyncRecord> records, bool automatic)
        {
            if (!automatic && !ConfirmSend(records)) return;
            await RunBusyAsync($"Sending {records.Count} record(s)...", async () =>
            {
                var engine = new SyncEngine(_settings);
                var summary = await Task.Run(() => engine.SendAsync(records, automatic, allPending: _pending));
                if (summary.ExportFolder != null) _lastExportFolder = summary.ExportFolder;
                SetStatus(summary + (summary.ExportFolder != null ? " - import the files in Peachtree (Open import folder)." : "."));
                if (summary.Total > 0 && (automatic || WindowState == FormWindowState.Minimized || !Visible))
                {
                    _tray.ShowBalloonTip(5000, "Peachtree Sync", summary.ToString(),
                        summary.Failed > 0 ? ToolTipIcon.Warning : ToolTipIcon.Info);
                }
                var fresh = await engine.LoadPendingAsync();
                _pending = fresh.Records;
                FillWaitingGrid();
            });
        }

        private bool ConfirmSend(IList<SyncRecord> records)
        {
            var byType = records.GroupBy(r => r.EntityType).OrderBy(g => EntityTypes.Rank(g.Key))
                .Select(g => $"  {EntityTypes.PluralLabel(g.Key)}: {g.Count()}");
            bool direct = _settings.MasterDataMethod == WriteMethod.DirectExperimental &&
                          records.Any(r => EntityTypes.IsMasterData(r.EntityType));
            var how = direct
                ? "Customers, vendors and items are written straight into Peachtree (experimental). Transactions go into import files."
                : "Everything goes into CSV import files for Peachtree.";
            return MessageBox.Show(this,
                       $"Send these records?\n\n{string.Join("\n", byType)}\n\n{how}",
                       "Peachtree Sync", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) == DialogResult.OK;
        }

        private async Task MarkSelectedAsync(string status, string method, string message)
        {
            var selected = SelectedWaiting();
            if (selected.Count == 0) { SetStatus("Select one or more rows in the Waiting tab first."); return; }
            var what = status == SyncResult.Skipped ? "never be sent" : "be marked as already in Peachtree";
            if (MessageBox.Show(this, $"{selected.Count} record(s) will {what}. Continue?", "Peachtree Sync",
                    MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
            await RunBusyAsync("Saving...", async () =>
            {
                await new SyncEngine(_settings).MarkAsync(selected, status, method, message);
                await RefreshPendingInsideAsync();
            });
        }

        private async Task ResetSelectedAsync()
        {
            var keys = new List<(string, string)>();
            if (_tabs.SelectedIndex == 1)
                keys.AddRange(_gridHistory.SelectedRows.Cast<DataGridViewRow>().Select(r => r.Tag).OfType<HistoryRow>()
                    .Select(h => (h.EntityType, h.LocalId)));
            else
                keys.AddRange(SelectedWaiting().Where(r => r.LastStatus != null).Select(r => (r.EntityType, r.LocalId)));
            if (keys.Count == 0)
            {
                SetStatus("Select rows in the History tab (or failed rows in the Waiting tab) to send again.");
                return;
            }
            if (MessageBox.Show(this,
                    $"{keys.Count} record(s) will be offered again and sent on the next run.\n\nOnly do this when they are NOT in Peachtree (e.g. the import failed), or they will be entered twice.",
                    "Peachtree Sync", MessageBoxButtons.OKCancel, MessageBoxIcon.Warning) != DialogResult.OK) return;
            await RunBusyAsync("Saving...", async () =>
            {
                await new SyncEngine(_settings).ResetAsync(keys);
                await RefreshPendingInsideAsync();
                if (_tabs.SelectedIndex == 1) await LoadHistoryInsideAsync();
            });
        }

        private async Task RefreshPendingInsideAsync()
        {
            var pending = await new SyncEngine(_settings).LoadPendingAsync();
            _pending = pending.Records;
            FillWaitingGrid();
        }

        // ---- History ------------------------------------------------------------------------

        private async Task LoadHistoryAsync()
        {
            await RunBusyAsync("Loading history...", LoadHistoryInsideAsync);
        }

        private async Task LoadHistoryInsideAsync()
        {
            string status = _cmbHistoryStatus.SelectedIndex > 0 ? _cmbHistoryStatus.SelectedItem.ToString() : null;
            string type = _cmbHistoryType.SelectedIndex > 0 ? EntityTypes.Order[_cmbHistoryType.SelectedIndex - 1] : null;
            using (var api = new BackendClient(_settings))
            {
                var (total, rows) = await api.GetHistoryAsync(type, status, _txtHistorySearch.Text.Trim(), _historyPage, 100);
                _historyTotal = total;
                _gridHistory.Rows.Clear();
                foreach (var h in rows)
                {
                    int i = _gridHistory.Rows.Add(
                        EntityTypes.Label(h.EntityType), h.PeachtreeId, h.Status, h.Method,
                        h.Amount?.ToString("#,##0.00"), h.Attempts,
                        (h.SyncedAt ?? h.UpdatedAt)?.ToString("yyyy-MM-dd HH:mm"),
                        h.Status == SyncResult.Failed ? h.LastError : h.FileName);
                    _gridHistory.Rows[i].Tag = h;
                    if (h.Status == SyncResult.Failed) _gridHistory.Rows[i].DefaultCellStyle.ForeColor = Color.Firebrick;
                }
                int pages = Math.Max(1, (int)Math.Ceiling(total / 100.0));
                _lblHistoryPage.Text = $"Page {_historyPage} of {pages} ({total} records)";
            }
        }

        // ---- Automatic mode -------------------------------------------------------------------

        private void OnAutoChanged()
        {
            _settings.AutoMode = _chkAuto.Checked;
            try { _settings.Save(); } catch (Exception ex) { Log.Error("Could not save settings: " + ex.Message); }
            if (_chkAuto.Checked)
            {
                _nextAutoRun = DateTime.Now.AddSeconds(5);
                Log.Info($"Automatic mode on: every {_settings.AutoIntervalMinutes} minute(s).");
            }
            else
            {
                _nextAutoRun = null;
                Log.Info("Automatic mode off.");
            }
            UpdateNextRunLabel();
        }

        private async Task OnAutoTickAsync()
        {
            UpdateNextRunLabel();
            if (!_chkAuto.Checked || _busy || _nextAutoRun == null || DateTime.Now < _nextAutoRun) return;
            _nextAutoRun = DateTime.Now.AddMinutes(Math.Max(1, _settings.AutoIntervalMinutes));
            try
            {
                await RunBusyAsync("Automatic run...", async () =>
                {
                    var engine = new SyncEngine(_settings);
                    var pending = await engine.LoadPendingAsync();
                    _pending = pending.Records;
                    FillWaitingGrid();
                    if (_pending.Count == 0) { SetStatus($"Automatic run {DateTime.Now:HH:mm}: nothing waiting."); return; }
                    var summary = await Task.Run(() => engine.SendAsync(_pending, automatic: true, allPending: _pending));
                    if (summary.ExportFolder != null) _lastExportFolder = summary.ExportFolder;
                    SetStatus($"Automatic run {DateTime.Now:HH:mm}: {summary}.");
                    if (summary.Total > 0)
                        _tray.ShowBalloonTip(5000, "Peachtree Sync",
                            summary + (summary.ExportFolder != null ? ". New import files are ready." : "."),
                            summary.Failed > 0 ? ToolTipIcon.Warning : ToolTipIcon.Info);
                    var fresh = await engine.LoadPendingAsync();
                    _pending = fresh.Records;
                    FillWaitingGrid();
                });
            }
            finally
            {
                UpdateNextRunLabel();
            }
        }

        private void UpdateNextRunLabel()
        {
            _lblNext.Text = _chkAuto.Checked && _nextAutoRun != null
                ? $"Next automatic run: {_nextAutoRun:HH:mm:ss}"
                : "Automatic mode off";
        }

        // ---- Tools ------------------------------------------------------------------------------

        private async Task OpenSettingsAsync()
        {
            using (var form = new SettingsForm(_settings))
            {
                if (form.ShowDialog(this) != DialogResult.OK) return;
                _settings = form.Result;
                _settings.Save();
                Log.Info("Settings saved.");
                _chkAuto.Checked = _settings.AutoMode;
                UpdateNextRunLabel();
                if (!string.IsNullOrWhiteSpace(_settings.IntegrationKey)) await RefreshPendingAsync();
            }
        }

        private void CheckLibrary()
        {
            try
            {
                var lib = PeachtreeLibrary.Load(_settings.PeachtreeProgramFolder);
                var report = string.Join(Environment.NewLine, lib.CheckTypes());
                Log.Info(report);
                MessageBox.Show(this, report, "Peachtree library", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            catch (Exception ex)
            {
                Log.Error("Peachtree library: " + ex.Message);
                MessageBox.Show(this, ex.Message, "Peachtree library", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private async Task TestLoginAsync()
        {
            if (MessageBox.Show(this,
                    "This logs in to the Peachtree company in Settings and reads its name. It writes nothing.\n\nUse a COPY of the company while testing. Continue?",
                    "Test Peachtree login", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
            await RunBusyAsync("Logging in to Peachtree...", async () =>
            {
                var s = _settings.Clone();
                var message = await Task.Run(() => DirectPeachtreeWriter.TestConnection(s));
                Log.Info("Peachtree login: " + message);
                MessageBox.Show(this, message, "Test Peachtree login", MessageBoxButtons.OK, MessageBoxIcon.Information);
            });
        }

        private static void OpenFolder(string folder)
        {
            try
            {
                Directory.CreateDirectory(folder);
                Process.Start("explorer.exe", "\"" + folder + "\"");
            }
            catch (Exception ex)
            {
                Log.Error("Could not open folder: " + ex.Message);
            }
        }

        // ---- Helpers --------------------------------------------------------------------------

        private async Task RunBusyAsync(string message, Func<Task> work)
        {
            if (_busy) { SetStatus("Busy, try again in a moment."); return; }
            _busy = true;
            SetButtonsEnabled(false);
            SetStatus(message);
            UseWaitCursor = true;
            try
            {
                await work();
            }
            catch (Exception ex)
            {
                var msg = ex is AggregateException ae && ae.InnerException != null ? ae.InnerException.Message : ex.Message;
                Log.Error(msg);
                SetStatus("Error: " + msg);
            }
            finally
            {
                UseWaitCursor = false;
                SetButtonsEnabled(true);
                _busy = false;
            }
        }

        private void SetButtonsEnabled(bool enabled)
        {
            foreach (var b in new ToolStripItem[] { _btnRefresh, _btnSendSelected, _btnSendAll, _btnManual, _btnSkip, _btnReset, _btnSettings, _btnTools })
                b.Enabled = enabled;
        }

        private void SetStatus(string text) => _lblStatus.Text = text;

        private void OnLogWritten(DateTime when, LogLevel level, string message)
        {
            if (IsDisposed || !IsHandleCreated) return;
            void Append()
            {
                var prefix = level == LogLevel.Info ? "" : level.ToString().ToUpperInvariant() + ": ";
                _txtLog.AppendText($"{when:HH:mm:ss}  {prefix}{message.Replace("\n", Environment.NewLine + "          ")}{Environment.NewLine}");
            }
            if (InvokeRequired) BeginInvoke((Action)Append); else Append();
        }
    }
}
