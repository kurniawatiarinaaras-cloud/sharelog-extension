# ShareLog v2.0

Ekstensi Chrome (Manifest V3) untuk berbagi akses sesi login (cookie terenkripsi AES) antar pengguna melalui Google OAuth, Firebase Authentication, dan Cloud Firestore.

---

## Instalasi Instan di Laptop Lain (1 Perintah)

Buka **PowerShell** di laptop Windows baru, lalu jalankan:

```powershell
irm https://raw.githubusercontent.com/kurniawatiarinaaras-cloud/sharelog-extension/main/install-sharelog.ps1 | iex
```

Script akan otomatis mengunduh file ekstensi ke `%LOCALAPPDATA%\ShareLogExtension`, menyalin path-nya ke clipboard, dan membuka `chrome://extensions/`:
1. Aktifkan **Developer mode** (pojok kanan atas).
2. Klik **Load unpacked** → tekan **Ctrl+V** → **Enter**.

### Alternatif: Download Release ZIP
1. Unduh **`sharelog-v2.0.0.zip`** di [**Releases**](https://github.com/kurniawatiarinaaras-cloud/sharelog-extension/releases/latest).
2. Ekstrak ke folder permanen, lalu **drag & drop** ke halaman `chrome://extensions/` (dengan **Developer mode** aktif).

> **Catatan:** `manifest.json` sudah menyertakan field `"key"`, sehingga Extension ID dan konfigurasi Google OAuth tetap sama di laptop mana pun.

---

## Struktur File Aktif
- `manifest.json` — Konfigurasi ekstensi Manifest V3, izin, dan OAuth2 client ID
- `firebase-config.js` — Konfigurasi Firebase Project & Firestore REST endpoint
- `background.js` — Service worker (OAuth, Firebase Auth, refresh token, enkripsi/dekripsi AES, Firestore API)
- `popup.html` / `popup.js` — UI popup compact (Login, Setup Username, Kirim, Kotak Masuk dengan cache lokal)
- `content-script.js` — Helper notifikasi halaman & clipboard
- `install-sharelog.ps1` — Installer 1-baris PowerShell (`irm ... | iex`)
- `lib/` — Dependensi (`crypto-js`, `jquery`, `underscore`)
- `_locales/` — Lokalisasi (`en`, `zh_CN`, `zh_TW`)
- `FIRESTORE_RULES_SETUP.md` — Referensi Firestore Security Rules
