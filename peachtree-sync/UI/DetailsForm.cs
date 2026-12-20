using System.Drawing;
using System.Windows.Forms;

namespace PeachtreeSync.UI
{
    /// <summary>Shows one record exactly as the stock system sent it.</summary>
    public class DetailsForm : Form
    {
        public DetailsForm(string title, string text)
        {
            Text = title;
            Width = 720;
            Height = 640;
            StartPosition = FormStartPosition.CenterParent;
            ShowIcon = false;
            var box = new TextBox
            {
                Multiline = true,
                ReadOnly = true,
                ScrollBars = ScrollBars.Both,
                WordWrap = false,
                Dock = DockStyle.Fill,
                Font = new Font("Consolas", 9.5f),
                BackColor = Color.White,
                Text = text.Replace("\n", "\r\n"),
            };
            Controls.Add(box);
        }
    }
}
