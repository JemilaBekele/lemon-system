using System.Drawing;
using System.Windows.Forms;
using PeachtreeSync.Core;

namespace PeachtreeSync.UI
{
    /// <summary>All settings in one property grid, grouped and explained.</summary>
    public class SettingsForm : Form
    {
        public AppSettings Result { get; private set; }

        public SettingsForm(AppSettings current)
        {
            Result = current.Clone();
            Text = "Peachtree Sync - Settings";
            Width = 720;
            Height = 760;
            StartPosition = FormStartPosition.CenterParent;
            Font = new Font("Segoe UI", 9f);
            MinimizeBox = false;
            MaximizeBox = false;
            ShowIcon = false;

            var grid = new PropertyGrid
            {
                Dock = DockStyle.Fill,
                SelectedObject = Result,
                PropertySort = PropertySort.Categorized,
                ToolbarVisible = false,
                HelpVisible = true,
            };

            var intro = new Label
            {
                Dock = DockStyle.Top,
                Height = 48,
                Padding = new Padding(10, 8, 10, 0),
                Text = "Defaults follow the plan's recommendations. G/L account IDs come from the Peachtree chart of accounts. " +
                       "Keep direct mode off until it has been tested on a COPY of the company.",
            };

            var buttons = new FlowLayoutPanel { Dock = DockStyle.Bottom, FlowDirection = FlowDirection.RightToLeft, Height = 44, Padding = new Padding(8) };
            var ok = new Button { Text = "Save", DialogResult = DialogResult.OK, Width = 90 };
            var cancel = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel, Width = 90 };
            buttons.Controls.Add(cancel);
            buttons.Controls.Add(ok);
            AcceptButton = ok;
            CancelButton = cancel;

            Controls.Add(grid);
            Controls.Add(intro);
            Controls.Add(buttons);
        }
    }
}
