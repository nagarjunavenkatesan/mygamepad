using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;

namespace MyGamePadLauncher
{
    public class MainForm : Form
    {
        private Process serverProc;
        private Label statusLbl;
        private string appDir;
        private const string DashboardUrl = "http://127.0.0.1:37890/dashboard";
        private const string EmbeddedResourceName = "MyGamePadPayload.zip";

        public MainForm()
        {
            appDir = ResolveAppDirectory();
            Text = "My Game Pad — Windows PC App";
            ClientSize = new Size(470, 300);
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(6, 15, 13);
            ForeColor = Color.FromArgb(236, 253, 245);

            var title = new Label
            {
                Text = "MY GAME PAD",
                Font = new Font("Segoe UI", 20, FontStyle.Bold),
                ForeColor = Color.FromArgb(52, 211, 153),
                Location = new Point(24, 22),
                AutoSize = true
            };
            Controls.Add(title);

            var sub = new Label
            {
                Text = "Windows PC Receiver • Ad-Free • Auto-Discovery Enabled",
                Font = new Font("Segoe UI", 9.5f),
                ForeColor = Color.FromArgb(143, 179, 168),
                Location = new Point(26, 62),
                AutoSize = true
            };
            Controls.Add(sub);

            statusLbl = new Label
            {
                Text = "Preparing local receiver...",
                Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                ForeColor = Color.FromArgb(251, 191, 36),
                Location = new Point(26, 98),
                Size = new Size(420, 34)
            };
            Controls.Add(statusLbl);

            var openBtn = MakeButton("Open Dashboard Window", 26, 144, 205, 42,
                Color.FromArgb(16, 185, 129), Color.FromArgb(5, 17, 14));
            openBtn.Click += (s, e) => OpenDashboard();
            Controls.Add(openBtn);

            var usbBtn = MakeButton("USB Quick Connect", 241, 144, 203, 42,
                Color.FromArgb(17, 46, 38), Color.FromArgb(236, 253, 245));
            usbBtn.Click += (s, e) => RunUsbTunnel();
            Controls.Add(usbBtn);

            var fwBtn = MakeButton("Allow Wi-Fi Firewall", 26, 200, 205, 40,
                Color.FromArgb(17, 46, 38), Color.FromArgb(251, 191, 36));
            fwBtn.Click += (s, e) => AllowFirewall();
            Controls.Add(fwBtn);

            var exitBtn = MakeButton("Stop Server && Exit", 241, 200, 203, 40,
                Color.FromArgb(60, 18, 26), Color.FromArgb(254, 205, 211));
            exitBtn.Click += (s, e) => Close();
            Controls.Add(exitBtn);

            var tip = new Label
            {
                Text = "Keep your phone on the same Wi-Fi and open the My Game Pad app — it finds this PC automatically!",
                Font = new Font("Segoe UI", 8.5f),
                ForeColor = Color.FromArgb(143, 179, 168),
                Location = new Point(26, 252),
                Size = new Size(420, 34)
            };
            Controls.Add(tip);

            Shown += (s, e) => StartServer();
            FormClosing += (s, e) => StopServer();
        }

        private string ResolveAppDirectory()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            if (File.Exists(Path.Combine(baseDir, "server", "index.js")))
            {
                return baseDir;
            }

            // Self-contained mode: extract embedded server/public payload to %LOCALAPPDATA%\MyGamePad\app
            string targetDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "MyGamePad",
                "app"
            );
            string marker = Path.Combine(targetDir, ".payload_stamp");
            string exeStamp = File.GetLastWriteTimeUtc(Assembly.GetExecutingAssembly().Location).Ticks.ToString();

            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(EmbeddedResourceName))
            {
                if (stream != null)
                {
                    bool needsExtract = !File.Exists(Path.Combine(targetDir, "server", "index.js"))
                        || !File.Exists(marker)
                        || File.ReadAllText(marker).Trim() != exeStamp;

                    if (needsExtract)
                    {
                        Directory.CreateDirectory(targetDir);
                        string tempZip = Path.Combine(Path.GetTempPath(), "MyGamePadPayload_" + Guid.NewGuid().ToString("N") + ".zip");
                        try
                        {
                            using (var fs = File.Create(tempZip))
                            {
                                stream.CopyTo(fs);
                            }
                            // Preserve data/ folder if user has saved layouts/config
                            using (var archive = ZipFile.OpenRead(tempZip))
                            {
                                foreach (var entry in archive.Entries)
                                {
                                    if (string.IsNullOrEmpty(entry.Name)) continue;
                                    string destPath = Path.GetFullPath(Path.Combine(targetDir, entry.FullName));
                                    if (!destPath.StartsWith(Path.GetFullPath(targetDir), StringComparison.OrdinalIgnoreCase)) continue;
                                    Directory.CreateDirectory(Path.GetDirectoryName(destPath));
                                    entry.ExtractToFile(destPath, true);
                                }
                            }
                            File.WriteAllText(marker, exeStamp);
                        }
                        finally
                        {
                            try { if (File.Exists(tempZip)) File.Delete(tempZip); } catch { }
                        }
                    }
                    return targetDir;
                }
            }
            return baseDir;
        }

        private Button MakeButton(string text, int x, int y, int w, int h, Color bg, Color fg)
        {
            var b = new Button
            {
                Text = text,
                Location = new Point(x, y),
                Size = new Size(w, h),
                BackColor = bg,
                ForeColor = fg,
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                Cursor = Cursors.Hand
            };
            b.FlatAppearance.BorderColor = Color.FromArgb(52, 211, 153);
            b.FlatAppearance.BorderSize = 1;
            return b;
        }

        private void StartServer()
        {
            var serverScript = Path.Combine(appDir, "server", "index.js");
            if (!File.Exists(serverScript))
            {
                statusLbl.Text = "Error: Download MyGamePad-Windows.zip or re-download the latest MyGamePad.exe.";
                statusLbl.ForeColor = Color.FromArgb(251, 113, 133);
                return;
            }

            try
            {
                var psi = new ProcessStartInfo("node", "server/index.js")
                {
                    WorkingDirectory = appDir,
                    UseShellExecute = false,
                    CreateNoWindow = true
                };
                serverProc = Process.Start(psi);
                statusLbl.Text = "ONLINE • Auto-Discovery active (TCP 37890 / UDP 37891)";
                statusLbl.ForeColor = Color.FromArgb(52, 211, 153);
                var t = new Timer { Interval = 1200 };
                t.Tick += (s, e) => { t.Stop(); OpenDashboard(); };
                t.Start();
            }
            catch
            {
                statusLbl.Text = "Node.js not found — install Node.js 20+ from nodejs.org";
                statusLbl.ForeColor = Color.FromArgb(251, 113, 133);
                Process.Start("https://nodejs.org/");
            }
        }

        private void StopServer()
        {
            try
            {
                if (serverProc != null && !serverProc.HasExited)
                {
                    serverProc.Kill();
                }
            }
            catch { }
        }

        private void OpenDashboard()
        {
            string[] candidates = { "msedge", "chrome" };
            foreach (var browser in candidates)
            {
                try
                {
                    Process.Start(new ProcessStartInfo(browser, "--app=" + DashboardUrl + " --window-size=1280,820")
                    {
                        UseShellExecute = true
                    });
                    return;
                }
                catch { }
            }
            try { Process.Start(new ProcessStartInfo(DashboardUrl) { UseShellExecute = true }); } catch { }
        }

        private void RunUsbTunnel()
        {
            try
            {
                var p = Process.Start(new ProcessStartInfo("adb", "reverse tcp:37890 tcp:37890")
                {
                    UseShellExecute = false,
                    CreateNoWindow = true
                });
                p.WaitForExit(4000);
                MessageBox.Show("USB tunnel attempted! On your phone app, tap USB Connect.",
                    "My Game Pad", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
            catch
            {
                MessageBox.Show("ADB not found in PATH. Use Wi-Fi Auto-Discovery or install Android Platform Tools.",
                    "My Game Pad", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }

        private void AllowFirewall()
        {
            try
            {
                var cmd = "/c netsh advfirewall firewall delete rule name=\"My Game Pad TCP\" >nul 2>&1 & "
                        + "netsh advfirewall firewall delete rule name=\"My Game Pad UDP\" >nul 2>&1 & "
                        + "netsh advfirewall firewall add rule name=\"My Game Pad TCP\" dir=in action=allow protocol=TCP localport=37890 & "
                        + "netsh advfirewall firewall add rule name=\"My Game Pad UDP\" dir=in action=allow protocol=UDP localport=37891";
                Process.Start(new ProcessStartInfo("cmd.exe", cmd)
                {
                    Verb = "runas",
                    UseShellExecute = true
                });
            }
            catch
            {
                MessageBox.Show("Firewall rule cancelled.", "My Game Pad", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }

        [STAThread]
        public static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm());
        }
    }
}
