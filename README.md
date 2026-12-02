# Win-Omarchy (`awesome-os/win-omarchy`)

**Native `< 400 KB` Windows 11 Omarchy / Hyprland Desktop** powered by **AwesomeOs `lo` + `B8G-SI` + `BlastTriplet` CAS** — zero Electron, zero Chromium, zero Docker, zero WSL required.

[![Download Win-Omarchy (Win64 ZIP)](https://img.shields.io/badge/Download-Win--Omarchy%20Win64%20ZIP-7aa2f7?style=for-the-badge)](https://github.com/awesome-os/win-omarchy/releases/latest/download/win-omarchy-win64.zip)

---

## 1-Click Install (Windows 11 PowerShell)

```powershell
irm https://raw.githubusercontent.com/awesome-os/win-omarchy/main/install.ps1 | iex
```

Or download [`win-omarchy-win64.zip`](https://github.com/awesome-os/win-omarchy/releases/latest/download/win-omarchy-win64.zip), unzip anywhere, and double-click **`Launch-Win-Omarchy.cmd`**.

---

## What's Inside (`< 400 KB` compressed)

- **`b8g-display-win32.exe` (`195 KB`)** — Native Win32 1024×640 24-bit TrueColor RGBA Hyprland/Omarchy Desktop Compositor:
  - 5 built-in Omarchy themes (`Tokyo Night`, `Catppuccin`, `Gruvbox`, `Nord`, `Rose Pine`)
  - Clickable Hyprland Waybar (`WS1` / `WS2` / `WS3` + Theme Pill + `F1` Menu)
  - Floating Walker Launcher (`F1` or `Alt+Space`)
  - `< 1 ms` lossless `.bmp` screenshot (`F12`)
- **`lo-win64.exe` + 5 B8G VirtIO DLLs** (`b8g-display-win32.dll`, `whp-linux.dll`, `vk-probe.dll`, `b8g-wasi.dll`, `b8g-web-slab.dll`)
- **`BlastTriplet` Content-Addressed Provenance** (`b695c79c6fbc.8d5617aa68d7.76e8b25766b6`) — backed by [`awesome-os/awesome-oci`](https://github.com/awesome-os/awesome-oci) planetary CAS (`cas-00..ff`).

## Controls

| Key / Action | Effect |
| :--- | :--- |
| `F1` / `Alt+Space` | Toggle Walker Launcher Menu |
| Click `WS1` / `WS2` / `WS3` | Switch Hyprland workspace |
| Click Theme Pill | Cycle 5 Omarchy themes |
| `F12` | Save lossless `.bmp` screenshot |

## License

SPDX-License-Identifier: `BSD-3-Clause`
