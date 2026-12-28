# OpenCode Telegram Controller

Kontrol OpenCode v2 dari Telegram. Tanpa dependency, cukup Node 18.17 ke atas.

## Pasang

1. Pasang OpenCode v2: `npm i -g @opencode/cli`
2. Login atau atur provider model di OpenCode seperti biasa
3. Buat bot di @BotFather, salin tokennya
4. Isi `settings.js`: `telegram.token` dan `opencode.directory`
5. `npm start`
6. Kirim pesan ke bot, salin ID yang muncul ke `telegram.allowedIds`, lalu jalankan ulang

## Perintah

Ketik `/help` di bot untuk daftar lengkap. Teks biasa, foto, video, audio, dan file (maks 20 MB, atau lebih dengan Local Bot API Server) diproses sebagai tugas. File disimpan di folder sementara dan agent diberi tahu lokasinya.

## Kirim file dari agent

Minta saja, misalnya "kirim hasil zip-nya". Agent menyalin file ke folder outbox sesi, lalu bot mengirimnya sebagai foto, video, audio, atau dokumen (maks 50 MB, atau sampai `maxFileMb` dengan Local Bot API Server). `/get path` mengirim file proyek tanpa lewat agent. Fitur ini butuh server OpenCode dan bot di mesin yang sama.

## File besar sampai 1 GB

Server resmi Telegram membatasi bot pada 50 MB kirim dan 20 MB terima. Untuk file besar, jalankan [Local Bot API Server](https://github.com/tdlib/telegram-bot-api) di mesin yang sama dengan bot.

1. Ambil `api_id` dan `api_hash` di https://my.telegram.org
2. Build server mengikuti https://tdlib.github.io/telegram-bot-api/build.html
3. Keluarkan bot dari server resmi, sekali saja: buka `https://api.telegram.org/bot<token>/logOut`
4. Jalankan `telegram-bot-api --api-id=ID --api-hash=HASH --local`
5. Di `settings.js` set `baseUrl: "http://127.0.0.1:8081"` dan `localApi: true`

## Fitur lanjutan

- **Mesin waktu** (`/timeline`): kembali ke titik sebelum tugas tertentu, atau bercabang dari sana
- **Adu model** (`/duel tugas`): dua model mengerjakan tugas yang sama di git worktree terpisah, lalu pilih hasilnya. Butuh repo bersih, dan salinannya tidak memuat `node_modules`
- **Penjaga tes** (`/guard npm test`): tes berjalan otomatis setelah perubahan, dengan tombol Perbaiki jika gagal

## Izin agent

Baca, tulis, edit, shell, web, dan subagent berjalan otomatis, termasuk membaca file `.env`. Perintah yang menghapus data (`rm`, `rmdir`, `unlink`, `shred`, `find -delete`, `git clean`, `git rm`, `git reset --hard`, `git push --force`, dan sejenisnya) minta konfirmasi lewat tombol. Set `opencode.deletePolicy` ke `"deny"` untuk menolaknya langsung.

Penyaringan ini berdasarkan pola perintah, bukan sandbox. Penghapusan lewat skrip (misalnya Python atau Node) atau lewat penulisan ulang isi file tidak terdeteksi. Pastikan proyek punya git atau backup. Mode `plan` tetap tidak bisa memakai tool edit dan write.

## Sesi dan riwayat chat

`/new` menghapus pesan di chat lalu membuat sesi baru. Membuka sesi lama menampilkan kembali riwayatnya dalam bentuk kartu ringkasan, dibangun dari data OpenCode (bukan pesan Telegram asli, file dari agent dikirim ulang, lampiran milik sendiri tidak). Telegram hanya mengizinkan bot menghapus pesan berumur kurang dari 48 jam.

## Alur untuk proyek besar

- **Antrean**: pesan yang dikirim saat agent bekerja masuk antrean. Tombol di kartu tugas bisa membuatnya menyela atau membuangnya
- **Pembatalan**: tombol di kartu yang selesai mengembalikan file dan percakapan, masih bisa dipulihkan sebelum diterapkan. Butuh folder git
- **Paralel**: aktifkan mode topik untuk bot lewat @BotFather, lalu pakai /worktree atau /topic. Tiap topik punya folder dan sesi sendiri
- **Commit**: balas draf commit untuk mengganti pesannya. File yang tampak berisi rahasia diberi peringatan, tetap periksa daftarnya
- **Konteks**: menu dan kartu tugas menampilkan pemakaian konteks sesi

## Pengaturan

| Kunci | Arti |
|---|---|
| telegram.liveMode | `draft` memakai animasi thinking asli Telegram dengan tombol stop bawaan, hasilnya jadi satu pesan. `edit` memakai satu pesan yang terus diedit. Grup selalu memakai `edit` |
| telegram.editIntervalMs | Jeda minimum antar edit pesan |
| telegram.notifyAfterSeconds | Tugas selama ini atau lebih dikirimi notifikasi selesai, 0 untuk mematikan |
| opencode.busyDelivery | `queue` mengantre, `steer` langsung menyela |
| opencode.contextWarnPercent | Batas peringatan konteks penuh |
| opencode.autoStart | Bot menyalakan `opencode serve` sendiri |
| opencode.password | Isi hanya jika server dijalankan terpisah |
| telegram.localApi | `true` jika memakai Local Bot API Server di mesin yang sama |
| telegram.maxFileMb | Batas ukuran file saat `localApi` aktif, maksimal 2000 |
| opencode.testCommand | Perintah penjaga tes bawaan |
| opencode.testTimeoutSeconds | Batas waktu tes |
| opencode.deletePolicy | `ask` minta konfirmasi, `deny` tolak langsung |
| telegram.historyLimit | Jumlah aktivitas yang dimuat saat membuka sesi |

## Keamanan

Siapa pun yang ID-nya ada di `allowedIds` bisa menjalankan perintah apa saja di mesin ini lewat `/sh`. Isi hanya ID milik sendiri dan jangan bagikan token bot.
