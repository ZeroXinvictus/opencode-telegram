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

| Perintah | Fungsi |
|---|---|
| /menu | Panel kontrol |
| /new | Sesi baru |
| /sessions | Pilih atau hapus sesi |
| /model | Ganti model |
| /agent | Ganti agent |
| /project path | Ganti folder kerja |
| /diff | Perubahan file dan unduh patch |
| /sh perintah | Jalankan shell di folder proyek |
| /cmd | Perintah bawaan OpenCode |
| /commit | Buat pesan commit, lalu commit atau push |
| /topic nama folder | Topik baru yang terikat ke folder lain |
| /worktree nama | git worktree dan branch baru, di topik sendiri |
| /compact | Ringkas konteks sesi |
| /stop | Hentikan proses |

Teks biasa menjadi tugas. Foto dan file (maks 10 MB) ikut dilampirkan.

## Alur untuk proyek besar

- **Antrean**: pesan yang dikirim saat agent bekerja masuk antrean. Tombol di kartu tugas bisa membuatnya menyela atau membuangnya
- **Undo**: tombol di kartu yang selesai mengembalikan file dan percakapan, masih bisa dipulihkan sebelum diterapkan. Butuh folder git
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
| opencode.permissions | Aturan izin OpenCode (`allow`/`ask`/`deny`) yang dipasang ke sesi baru buatan bot |

## Keamanan

Siapa pun yang ID-nya ada di `allowedIds` bisa menjalankan perintah apa saja di mesin ini lewat `/sh`. Isi hanya ID milik sendiri dan jangan bagikan token bot.
