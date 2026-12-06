# 🛡️ Panduan Setup Firestore Rules — Admin Dashboard

## Langkah 1: Temukan UID Admin Anda

### Cara 1 — Lewat Extension (Paling Mudah)
1. Buka Chrome → klik icon extension ShareLog
2. Login seperti biasa
3. Buka **DevTools** → klik kanan popup → **Inspect**
4. Pilih tab **Console**
5. Ketik perintah ini lalu tekan Enter:
   ```js
   chrome.storage.local.get(null, console.log)
   ```
6. Cari field `uid` di output yang muncul
7. **Copy nilai uid tersebut** — itulah UID admin Anda

### Cara 2 — Lewat Firebase Console
1. Buka: https://console.firebase.google.com/project/share-b63e1/authentication/users
2. Login dengan akun Google Anda
3. Cari email Anda di daftar user
4. Kolom **User UID** → copy nilainya

---

## Langkah 2: Buka Firestore Rules

1. Buka: https://console.firebase.google.com/project/share-b63e1/firestore/rules
2. Anda akan melihat editor rules

---

## Langkah 3: Ganti Rules dengan Kode Berikut

> ⚠️ **PENTING**: Ganti `GANTI_DENGAN_UID_ADMIN_ANDA` dengan UID yang Anda temukan di Langkah 1

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // ── HELPER FUNCTIONS ────────────────────────────────────────
    function isLoggedIn() {
      return request.auth != null;
    }

    function isSelf(uid) {
      return request.auth != null && request.auth.uid == uid;
    }

    // ⚠️ GANTI dengan UID admin Anda yang sebenarnya:
    function isAdmin() {
      return request.auth != null
          && request.auth.uid == "GANTI_DENGAN_UID_ADMIN_ANDA";
    }

    // ── USERS COLLECTION ────────────────────────────────────────
    // User bisa baca/tulis data sendiri. Admin bisa baca & update semua user.
    match /users/{userId} {
      allow read:  if isSelf(userId) || isLoggedIn() || isAdmin();
      allow write: if isSelf(userId) || isAdmin();
    }

    // ── USERNAME INDEX ──────────────────────────────────────────
    // Siapapun yang login bisa cari username (untuk fitur search)
    match /username_index/{username} {
      allow read:  if isLoggedIn();
      allow write: if isLoggedIn();
    }

    // ── EMAIL INDEX ─────────────────────────────────────────────
    match /email_index/{emailKey} {
      allow read:  if isLoggedIn();
      allow write: if isLoggedIn();
    }

    // ── INCOMING SESSIONS / AKSES ────────────────────────────────
    // Isi sesi berisi kredensial; hanya pemilik yang boleh membacanya.
    match /incoming_sessions/{userId}/items/{sessionId} {
      allow read:  if isSelf(userId);
      allow create: if isLoggedIn()
                    && request.resource.data.fromUid == request.auth.uid
                    && request.resource.data.targetUid == userId;
      allow update, delete: if isSelf(userId);
    }

    // ── ACTIVITY LOG ─────────────────────────────────────────────
    // Semua user yang login bisa MENULIS log (untuk tracking aktivitas).
    // Hanya admin yang bisa MEMBACA log.
    match /activity_log/{logId} {
      allow read:  if isAdmin();
      allow write: if isLoggedIn();
    }

    // ── ADMIN CONFIG ─────────────────────────────────────────────
    // Hanya admin yang bisa baca/tulis koleksi admin
    match /admin/{document} {
      allow read, write: if isAdmin();
    }

    // ── DEFAULT: TOLAK SEMUA ─────────────────────────────────────
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

---

## Langkah 4: Publish Rules

1. Paste kode di atas ke editor Firestore Rules
2. Pastikan sudah mengganti `GANTI_DENGAN_UID_ADMIN_ANDA`
3. Klik tombol **"Publish"** (biru, kanan atas)
4. Tunggu beberapa detik hingga muncul konfirmasi ✅

---

## Langkah 5: Buat Index Firestore (Opsional tapi Direkomendasikan)

Agar query log aktivitas berjalan cepat, buat composite index:

1. Buka: https://console.firebase.google.com/project/share-b63e1/firestore/indexes
2. Klik **"Add index"**
3. Isi:
   - **Collection ID**: `activity_log`
   - **Field 1**: `timestamp` → Descending
   - **Field 2**: `type` → Ascending
4. Klik **"Create index"**

---

## Langkah 6: Test Rules

Setelah publish, test di Firebase Console:

1. Di halaman Firestore Rules → klik **"Rules playground"**
2. Test skenario:

| Test | Collection | Path | Operation | Auth UID | Expected |
|------|-----------|------|-----------|----------|---------|
| User baca sendiri | `users` | `users/UID_USER` | read | UID_USER | ✅ Allow |
| User baca orang lain | `users` | `users/UID_LAIN` | read | UID_USER | ✅ Allow (untuk search) |
| User tulis sendiri | `users` | `users/UID_USER` | write | UID_USER | ✅ Allow |
| User tulis orang lain | `users` | `users/UID_LAIN` | write | UID_USER | ❌ Deny |
| Tulis activity_log | `activity_log` | `activity_log/log1` | write | UID_USER | ✅ Allow |
| Baca activity_log (user) | `activity_log` | `activity_log/log1` | read | UID_USER | ❌ Deny |
| Baca activity_log (admin) | `activity_log` | `activity_log/log1` | read | ADMIN_UID | ✅ Allow |
| Admin ban user | `users` | `users/UID_USER` | write | ADMIN_UID | ✅ Allow |

---

## Verifikasi Akhir

Setelah rules aktif dan admin dashboard sudah login via OTP:
- **Overview** → stats card akan terisi otomatis
- **Manajemen User** → daftar semua user muncul
- **Log Aktivitas** → setiap kali ada kiriman akses, log tercatat
- **Riwayat Sesi** → admin dapat melihat metadata pengiriman dan perubahan status dari `activity_log`; isi cookie/kunci sesi tetap hanya tersedia bagi penerima.

---

## Troubleshooting

| Error | Solusi |
|-------|--------|
| `PERMISSION_DENIED` di admin dashboard | UID di rules salah → periksa ulang |
| Log kosong padahal sudah kirim akses | Pastikan `isLoggedIn()` tidak strict — coba ubah jadi `if true` sementara untuk test |
| User tidak muncul di tabel | Token expired → logout & login ulang di extension |
| Rules tidak tersimpan | Cek sintaks — tidak boleh ada tanda kutip yang salah |
