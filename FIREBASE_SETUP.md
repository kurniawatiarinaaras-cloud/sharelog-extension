# 🚀 ShareLog — Panduan Setup Firebase

## Langkah 1: Buat Project Firebase

1. Buka [https://console.firebase.google.com](https://console.firebase.google.com)
2. Klik **"Add project"** (Tambah proyek)
3. Beri nama project, misalnya: `session-share-pro`
4. Nonaktifkan Google Analytics (opsional) → klik **"Create project"**

---

## Langkah 2: Aktifkan Authentication (Email/Password)

1. Di sidebar kiri → **Build** → **Authentication**
2. Klik **"Get started"**
3. Tab **"Sign-in method"** → klik **Email/Password**
4. Toggle **Enable** → **Save**

---

## Langkah 3: Buat Realtime Database

1. Di sidebar kiri → **Build** → **Realtime Database**
2. Klik **"Create database"**
3. Pilih lokasi server (misal: `us-central1` atau `asia-southeast1`)
4. Pilih **"Start in test mode"** → **Next** → **Done**

---

## Langkah 4: Set Database Security Rules

1. Di Realtime Database → tab **"Rules"**
2. **Ganti** semua rules dengan yang berikut:

```json
{
  "rules": {
    "users": {
      "$uid": {
        ".read":  "auth != null",
        ".write": "auth != null && auth.uid == $uid"
      }
    },
    "email_index": {
      ".read":  "auth != null",
      ".write": "auth != null"
    },
    "username_index": {
      ".read":  "auth != null",
      ".write": "auth != null"
    },
    "incoming_sessions": {
      "$uid": {
        ".read":  "auth != null && auth.uid == $uid",
        ".write": "auth != null"
      }
    }
  }
}
```

3. Klik **"Publish"**

---

## Langkah 5: Dapatkan Kredensial Firebase

1. Di Firebase Console → klik ikon ⚙️ → **"Project settings"**
2. Scroll ke bawah ke bagian **"Your apps"**
3. Klik **"Add app"** → pilih ikon **Web (</>) **
4. Beri nama app: `session-share-pro-ext`
5. Klik **"Register app"**
6. Salin konfigurasi yang muncul:

```javascript
// Contoh config Firebase Anda:
const firebaseConfig = {
  apiKey: "AIzaSy...",              // ← ini FIREBASE_API_KEY
  authDomain: "project.firebaseapp.com",
  databaseURL: "https://project-default-rtdb.firebaseio.com",  // ← FIREBASE_DATABASE_URL
  projectId: "project-id",         // ← FIREBASE_PROJECT_ID
  ...
};
```

---

## Langkah 6: Edit firebase-config.js

Buka file `firebase-config.js` di folder extension dan isi:

```javascript
const FIREBASE_API_KEY      = "AIzaSy...";          // apiKey dari Firebase
const FIREBASE_PROJECT_ID   = "project-id";          // projectId
const FIREBASE_DATABASE_URL = "https://project-id-default-rtdb.firebaseio.com";
```

---

## Langkah 7: Reload Extension di Chrome

1. Buka `chrome://extensions/`
2. Aktifkan **"Developer mode"** (pojok kanan atas)
3. Klik **"Load unpacked"** → pilih folder extension ini
4. (Jika sudah ter-load) klik tombol 🔄 reload

---

## ✅ Selesai! Cara Penggunaan

### Mengirim Sesi:
1. Login ke website yang ingin dibagikan (misal Netflix, Spotify)
2. Buka popup extension
3. Login/daftar akun ShareLog
4. Di tab **📤 Kirim**, masukkan email teman
5. Klik 🔍 → pastikan teman ditemukan
6. Klik **📤 Kirim Sesi Sekarang**

### Menerima Sesi:
1. Teman Anda akan dapat notifikasi Chrome otomatis
2. Klik **✅ Terapkan Sekarang** di notifikasi
3. ATAU buka popup → tab **📥 Kotak Masuk** → klik **✅ Terapkan**
4. Browser otomatis redirect ke website dengan sesi aktif!

---

## 🔐 Keamanan

| Fitur | Keterangan |
|-------|-----------|
| **Enkripsi AES** | Setiap sesi dienkripsi dengan kunci acak 32 karakter |
| **Kunci per-sesi** | Setiap pengiriman menggunakan kunci berbeda |
| **Akses terbatas** | Hanya penerima yang bisa baca sesi masuknya (Firebase Rules) |
| **Auto-expired** | Sesi kadaluarsa otomatis setelah 24 jam |
| **Auth wajib** | Semua operasi membutuhkan autentikasi Firebase |

---

## ❓ Troubleshooting

| Masalah | Solusi |
|---------|--------|
| "Firebase belum dikonfigurasi" | Isi `firebase-config.js` dengan benar |
| "Email tidak ditemukan" | Pastikan target sudah daftar di extension |
| "Tidak ada cookies" | Pastikan sudah login di website tersebut |
| "Gagal dekripsi" | Sesi mungkin sudah expired atau rusak |
| Extension tidak ter-load | Periksa Developer Console di `chrome://extensions/` |
