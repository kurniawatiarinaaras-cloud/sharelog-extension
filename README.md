# ShareLog v2.0

Ekstensi Chrome (Manifest V3) untuk berbagi akses sesi login (cookie terenkripsi AES) antar pengguna melalui Google OAuth, Firebase Authentication, dan Cloud Firestore.

---

## Instalasi Instan di Laptop Lain (Windows)

Karena ekstensi ini didistribusikan secara privat (belum di Chrome Web Store), gunakan salah satu cara berikut:

### Cara 1 — Download Release ZIP (Tanpa Git / CLI)
1. Buka halaman [**Releases**](https://github.com/kurniawatiarinaaras-cloud/sharelog-extension/releases/latest) (pastikan login ke akun GitHub yang memiliki akses ke repo ini).
2. Unduh file **`sharelog-v2.0.0.zip`**.
3. Ekstrak ke folder permanen, misalnya `C:\Users\<NamaAnda>\ShareLog` *(jangan dihapus setelah dipasang)*.
4. Buka Chrome → ketik `chrome://extensions/` di address bar.
5. Aktifkan **Developer mode** (pojok kanan atas).
6. Klik **Load unpacked** dan pilih folder hasil ekstrak (atau langsung **drag & drop** folder tersebut ke halaman `chrome://extensions/`).

### Cara 2 — 1 Langkah via `install.ps1` (Dengan GitHub CLI `gh`)
Jika laptop sudah terpasang [GitHub CLI](https://cli.github.com/) dan sudah login (`gh auth login`), Anda bisa mengunduh `install.ps1` lalu menjalankannya di PowerShell:

```powershell
# Download & ekstrak otomatis ke %USERPROFILE%\ShareLog lalu buka chrome://extensions/
.\install.ps1
```

Atau sertakan `-Shortcut` untuk sekaligus membuat shortcut **Chrome (ShareLog)** di Desktop yang otomatis memuat ekstensi via `--load-extension`:

```powershell
.\install.ps1 -Shortcut
```

> **Catatan OAuth & Extension ID:** `manifest.json` sudah menyertakan field `"key"`, sehingga Extension ID dan konfigurasi Google OAuth tetap konsisten di laptop mana pun selama Anda login ke profil Chrome.

---

## Struktur File Aktif
- `manifest.json` — Konfigurasi ekstensi Manifest V3, izin, dan OAuth2 client ID
- `firebase-config.js` — Konfigurasi Firebase Project & Firestore REST endpoint
- `background.js` — Service worker (OAuth, Firebase Auth, refresh token, enkripsi/dekripsi AES, Firestore API)
- `popup.html` / `popup.js` — UI popup compact (Login, Setup Username, Kirim, Kotak Masuk dengan cache lokal)
- `content-script.js` — Helper notifikasi halaman & clipboard
- `lib/` — Dependensi (`crypto-js`, `jquery`, `underscore`)
- `_locales/` — Lokalisasi (`en`, `zh_CN`, `zh_TW`)
- `FIRESTORE_RULES_SETUP.md` — Referensi Firestore Security Rules
