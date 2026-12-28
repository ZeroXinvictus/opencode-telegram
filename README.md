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

Ketik `/help` di bot untuk daftar lengkap. Teks biasa, foto, dan file (maks `telegram.maxFileMB`, bawaannya 10 MB) diproses sebagai tugas.

## Izin agent

Baca, tulis, edit, shell, web, dan subagent berjalan otomatis, termasuk membaca file `.env`. Perintah yang menghapus data (`rm`, `rmdir`, `unlink`, `shred`, `find -delete`, `git clean`, `git rm`, `git reset --hard`, `git push --force`, dan sejenisnya) minta konfirmasi lewat tombol. Set `opencode.deletePolicy` ke `"deny"` untuk menolaknya langsung.

Penyaringan ini berdasarkan pola perintah, bukan sandbox. Penghapusan lewat skrip (misalnya Python atau Node) atau lewat penulisan ulang isi file tidak terdeteksi. Pastikan proyek punya git atau backup. Mode `plan` tetap tidak bisa memakai tool edit dan write.

## Sesi dan riwayat chat

`/new` menghapus pesan di chat lalu membuat sesi baru. Membuka sesi lama menampilkan kembali riwayatnya dalam bentuk kartu ringkasan, dibangun dari data OpenCode (bukan pesan Telegram asli, dan file lampiran tidak dikirim ulang). Telegram hanya mengizinkan bot menghapus pesan berumur kurang dari 48 jam.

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
| telegram.maxFileMB | Batas ukuran file yang dikirim ke bot dalam MB. Bot API cloud Telegram membatasi unduhan `getFile` ke 20 MB; lebih dari itu butuh server Bot API lokal |
| opencode.busyDelivery | `queue` mengantre, `steer` langsung menyela |
| opencode.contextWarnPercent | Batas peringatan konteks penuh |
| opencode.autoStart | Bot menyalakan `opencode serve` sendiri |
| opencode.password | Isi hanya jika server dijalankan terpisah |
| opencode.deletePolicy | `ask` minta konfirmasi, `deny` tolak langsung |
| telegram.historyLimit | Jumlah aktivitas yang dimuat saat membuka sesi |

## Keamanan

Siapa pun yang ID-nya ada di `allowedIds` bisa menjalankan perintah apa saja di mesin ini lewat `/sh`. Isi hanya ID milik sendiri dan jangan bagikan token bot.
