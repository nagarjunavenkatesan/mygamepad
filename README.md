<p align="center">
  <img src="public/icon.svg" alt="My Game Pad Logo" width="128" height="128" />
</p>

<h1 align="center">My Game Pad v2.0</h1>

An **ad-free, zero-tracker, zero-dependency** mobile-to-PC game controller built with pure Node.js, binary WebSockets, an installable mobile **PWA**, a native **Android WebView APK wrapper** (`android/`), and a live **PC Receiver Dashboard**.

## Direct Downloads (Android APK + Windows EXE & Bundle)

[![Download MyGamePad.apk](https://img.shields.io/badge/Android-MyGamePad.apk-10b981?style=for-the-badge&logo=android&logoColor=white)](https://github.com/nagarjunavenkatesan/mygamepad/releases/latest/download/MyGamePad.apk)
[![Download MyGamePad.exe](https://img.shields.io/badge/Windows-MyGamePad.exe-34d399?style=for-the-badge&logo=windows&logoColor=05110e)](https://github.com/nagarjunavenkatesan/mygamepad/releases/latest/download/MyGamePad.exe)
[![Download Windows PC Bundle](https://img.shields.io/badge/Windows-MyGamePad--Windows.zip-f59e0b?style=for-the-badge&logo=windows&logoColor=05110e)](https://github.com/nagarjunavenkatesan/mygamepad/releases/latest/download/MyGamePad-Windows.zip)

- **Android App (Direct APK):** https://github.com/nagarjunavenkatesan/mygamepad/releases/latest/download/MyGamePad.apk
- **Windows App (Standalone EXE — Recommended!):** https://github.com/nagarjunavenkatesan/mygamepad/releases/latest/download/MyGamePad.exe *(self-contained, works anywhere!)*
- **Windows PC App (Full Bundle ZIP):** https://github.com/nagarjunavenkatesan/mygamepad/releases/latest/download/MyGamePad-Windows.zip
- **Releases Page:** https://github.com/nagarjunavenkatesan/mygamepad/releases/latest

### Easiest Setup (1-Tap Auto-Connect — Zero IP Typing!)
1. **On Windows PC:** Download `MyGamePad-Windows.zip`, extract it, and double-click **`MyGamePad.exe`** *(or run `Start-MyGamePad.bat`)*. Click **Allow Wi-Fi Firewall** once if Windows blocks LAN connections.
2. **On Android Phone:** Install **`MyGamePad.apk`** on the **same Wi-Fi** and open it — it automatically finds your laptop and shows a glowing **`CONNECT ▶`** card!
3. Tap **CONNECT ▶** and start playing! *(Optional: run `windows/Create-Desktop-Shortcut.ps1` to put a shortcut on your Desktop.)*

GitHub Actions ([`.github/workflows/build-apk.yml`](.github/workflows/build-apk.yml)) automatically builds both `MyGamePad.apk` and `MyGamePad-Windows.zip` and publishes them to the **`latest`** Release on every push to `main`.

## What's New in v2.0

- **Rebranded to `My Game Pad`** across the server, dashboard, mobile controller, PWA manifest, and emblem graphic.
- **New UI Colors & 3 Switchable Themes** — **Cyber Emerald** (default), **Crimson Carbon**, and **Solar Gold** — switchable live on both laptop and phone.
- **Rich Custom Graphics** — glowing SVG emblem, hero wireless graphic banner, animated Phone ↔ Secure Tunnel ↔ Laptop link diagram, analog crosshair sticks, ambient watermark, and live **Hz / RTT ms sparkline graph**.
- **Full Sensitivity & Tuning Controls:**
  - Independent Left & Right Stick sensitivity (`0.3x – 2.5x`)
  - Response curves: `Linear`, `Smooth (Precision)`, `Aggressive (Fast Turn)`
  - Stick deadzone (`0.00 – 0.45`) and Trigger threshold (`0.10 – 0.90`)
  - Gyro steering sensitivity (`0.5x – 4.0x`), Gyro deadzone (`0° – 15°`), and Invert steering
  - Right-stick mouse sensitivity (`1 – 60`) and polling rate (`60–200 Hz`)
  - On-phone button scale (`0.75x – 1.25x`) and haptic vibration toggle
- **100% Ad-Free & Secure Network:**
  - **Zero ads, zero analytics, zero external CDN requests**
  - **HMAC-SHA256 challenge-response PIN pairing** (runs in pure JS in the browser too, so the PIN is never sent in plaintext even on `http://` LAN!)
  - **Secure QR pairing token** (rotatable anytime from the dashboard)
  - **Private local network guard** (blocks non-LAN/public IPs by default)
  - **Brute-force rate limiting** (5 failed attempts → 30s lockout per IP)
  - **Strict CSP & security HTTP headers** on every response
  - **Optional TLS (`HTTPS` / `WSS`)** if `data/tls/cert.pem` and `data/tls/key.pem` are provided
- **Wi-Fi, Bluetooth PAN, and USB Support:**
  - Dedicated **Wi-Fi**, **Bluetooth**, and **USB** tabs in the PC Dashboard with per-interface QR codes and live detection.

## Quick Start

Requires **Node.js 20+**. No `npm install` needed.

```powershell
npm start
```

Open **`http://127.0.0.1:37890/dashboard`** on your laptop.

### Connect via Wi-Fi
1. Connect phone and laptop to the same Wi-Fi network.
2. Select the **Wi-Fi** tab on the dashboard and scan the QR code with your phone.
3. Tap **Connect Securely** (then **Full** for fullscreen landscape).

### Connect via Bluetooth
1. Pair your phone and laptop in Windows/phone Bluetooth settings.
2. Enable **Bluetooth Tethering** on your phone (and on Windows, open *Devices and Printers* → right-click phone → *Connect using* → *Access point / PAN*).
3. Select the **Bluetooth** tab on the dashboard, scan the QR code (or copy the URL), and connect.
   - *Note:* Web browsers cannot open raw Classic Bluetooth RFCOMM/HID sockets directly to a PC; Bluetooth PAN creates an encrypted Bluetooth IP link that carries our low-latency binary WebSocket protocol.

### Connect via USB (Lowest Latency)
```powershell
npm run usb
```
Select the **USB** tab and open `http://127.0.0.1:37890/controller?transport=usb` on your Android phone.

## Running Tests

```powershell
npm test
```
