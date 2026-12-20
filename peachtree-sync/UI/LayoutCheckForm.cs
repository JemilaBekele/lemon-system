using System;
using System.Collections.Generic;
using System.Drawing;
using System.Linq;
using System.Text;
using System.Windows.Forms;
using PeachtreeSync.Core;
using PeachtreeSync.Writers;

namespace PeachtreeSync.UI
{
    /// <summary>
    /// Compares a layout in layouts.json with the headings of a file exported
    /// from Peachtree using the same import/export template, and can copy those
    /// headings into layouts.json. This is how the column order is made to
    /// match Peachtree exactly.
    /// </summary>
    public class LayoutCheckForm : Form
    {
        private readonly ComboBox _type = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 220 };
        private readonly TextBox _report = new TextBox { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Both, WordWrap = false, Dock = DockStyle.Fill, Font = new Font("Consolas", 9f), BackColor = Color.White };
        private readonly Button _use = new Button { Text = "Use the export's headings", Width = 190, Enabled = false };
        private List<string> _exportHeadings;
        private CsvLayouts _layouts;

        public LayoutCheckForm()
        {
            Text = "Check CSV layout against a Peachtree export";
            Width = 860;
            Height = 620;
            StartPosition = FormStartPosition.CenterParent;
            Font = new Font("Segoe UI", 9f);
            ShowIcon = false;

            foreach (var t in EntityTypes.Order) _type.Items.Add(EntityTypes.PluralLabel(t));
            _type.SelectedIndex = 0;

            var pick = new Button { Text = "Choose exported CSV...", Width = 170 };
            pick.Click += (s, e) => PickFile();
            _use.Click += (s, e) => UseHeadings();
            _type.SelectedIndexChanged += (s, e) => { _exportHeadings = null; _use.Enabled = false; ShowLayout(); };

            var top = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 40, Padding = new Padding(8, 6, 8, 0) };
            top.Controls.Add(new Label { Text = "Record type:", AutoSize = true, Padding = new Padding(0, 6, 0, 0) });
            top.Controls.Add(_type);
            top.Controls.Add(pick);
            top.Controls.Add(_use);

            var help = new Label
            {
                Dock = DockStyle.Top,
                Height = 58,
                Padding = new Padding(10, 4, 10, 0),
                Text = "In Peachtree: File > Select Import/Export, pick the same item (e.g. Sales Journal), open your template, " +
                       "tick 'Include Headings' on the Options tab and EXPORT to a file. Choose that file here. " +
                       "Peachtree imports columns by position, so the app's columns must be in the same order.",
            };

            Controls.Add(_report);
            Controls.Add(help);
            Controls.Add(top);

            try { _layouts = CsvLayouts.Load(); ShowLayout(); }
            catch (Exception ex) { _report.Text = ex.Message; }
        }

        private string SelectedType => EntityTypes.Order[_type.SelectedIndex];

        private void ShowLayout()
        {
            if (_layouts == null) return;
            var layout = _layouts.For(SelectedType);
            var sb = new StringBuilder();
            sb.AppendLine($"Peachtree import: {layout.PeachtreeImport}");
            sb.AppendLine($"File: {layout.File}.csv");
            sb.AppendLine();
            sb.AppendLine("Columns the app writes, in order:");
            for (int i = 0; i < layout.Columns.Count; i++) sb.AppendLine($"  {i + 1,3}. {layout.Columns[i]}");
            _report.Text = sb.ToString().Replace("\n", "\r\n").Replace("\r\r", "\r");
        }

        private void PickFile()
        {
            using (var dlg = new OpenFileDialog { Filter = "CSV files (*.csv)|*.csv|All files|*.*", Title = "File exported from Peachtree" })
            {
                if (dlg.ShowDialog(this) != DialogResult.OK) return;
                _exportHeadings = CsvLayouts.ReadHeadings(dlg.FileName);
                Compare();
            }
        }

        private void Compare()
        {
            var ours = _layouts.For(SelectedType).Columns;
            var theirs = _exportHeadings;
            var sb = new StringBuilder();
            sb.AppendLine($"Export has {theirs.Count} columns, the app's layout has {ours.Count}.");
            sb.AppendLine();
            int n = Math.Max(ours.Count, theirs.Count);
            int mismatches = 0;
            sb.AppendLine($"  {"#",3}  {"Peachtree export",-40} {"App layout",-40}");
            for (int i = 0; i < n; i++)
            {
                var a = i < theirs.Count ? theirs[i] : "";
                var b = i < ours.Count ? ours[i] : "";
                bool same = string.Equals(a.Trim(), b.Trim(), StringComparison.OrdinalIgnoreCase);
                if (!same) mismatches++;
                sb.AppendLine($"{(same ? "  " : "! ")}{i + 1,3}  {a,-40} {b,-40}");
            }
            sb.AppendLine();
            var unknown = theirs.Where(h => !ours.Any(o => string.Equals(o, h, StringComparison.OrdinalIgnoreCase))).ToList();
            var missing = ours.Where(o => !theirs.Any(h => string.Equals(o, h, StringComparison.OrdinalIgnoreCase))).ToList();
            if (mismatches == 0) sb.AppendLine("OK: the columns match.");
            else
            {
                sb.AppendLine($"{mismatches} position(s) differ.");
                if (missing.Count > 0) sb.AppendLine("The app fills these, but the export does not have them: " + string.Join(", ", missing));
                if (unknown.Count > 0) sb.AppendLine("The export has these, the app will leave them empty: " + string.Join(", ", unknown));
                sb.AppendLine();
                sb.AppendLine("'Use the export's headings' makes the app write exactly the export's columns, in its order.");
            }
            _report.Text = sb.ToString().Replace("\n", "\r\n").Replace("\r\r", "\r");
            _use.Enabled = mismatches > 0;
        }

        private void UseHeadings()
        {
            if (_exportHeadings == null || _exportHeadings.Count == 0) return;
            if (MessageBox.Show(this, $"Replace the {EntityTypes.PluralLabel(SelectedType)} layout in layouts.json with the {_exportHeadings.Count} columns of the export?",
                    "Check CSV layout", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) != DialogResult.OK) return;
            try
            {
                _layouts.SetColumns(SelectedType, _exportHeadings);
                Log.Info($"Layout for {SelectedType} replaced with the headings of a Peachtree export ({_exportHeadings.Count} columns).");
                Compare();
            }
            catch (Exception ex)
            {
                MessageBox.Show(this, ex.Message, "Check CSV layout", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }
    }
}
