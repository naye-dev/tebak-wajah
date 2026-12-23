# Tebak Wajah Multiplayer

## Frogs Play: Kick Off 2027

Beranda berada di `index.html`. Game Tebak Wajah berada di `tebak-wajah.html`. Dua kartu lain menunggu game berikutnya.

### Cloudflare Workers

Gunakan build command `npm run build`, deploy command `npx wrangler deploy`, dan root directory `/` jika repository berisi file proyek ini di root. Konfigurasi `wrangler.jsonc` melayani folder hasil build `site`. Jalankan `npm run build` setelah mengubah file agar pratinjau lokal memakai versi terbaru.

## Menyiapkan Supabase

1. Buat project Supabase.
2. Jalankan seluruh isi `supabase-setup.sql` melalui **SQL Editor** project. Jika setup lama sudah pernah dijalankan, jalankan kembali file terbaru sebelum memakai versi aplikasi ini. Pembaruan menambahkan sinkronisasi waktu, pengaturan meme room, dan pengiriman gambar per soal.
3. Ambil Project URL dan publishable key (`sb_publishable_...`) dari **Project Settings → API Keys** atau dialog **Connect**, lalu isi `url` dan `anonKey` di `supabase-config.js`. Legacy `anon` key juga didukung.
4. Jangan pernah memasukkan `secret` atau `service_role` key ke dalam file browser.
5. Jalankan `index.html` melalui VS Code Live Server. Jangan membagikan URL `file://`; peserta harus membuka URL Live Server yang sama.

Jika Supabase belum dikonfigurasi, tombol Mulai Bermain tetap menjalankan demo lokal satu perangkat. Room multiplayer memerlukan Supabase dan koneksi internet.

## Alur permainan bersama

- Host mengelola soal, membuat lobby, lalu membagikan kode atau tautan room.
- Peserta bergabung dengan nama mereka dan dapat melihat daftar peserta, mengirim chat, serta reaksi emoji selama lobby.
- Host memulai permainan. Halaman proyektor menampilkan pertanyaan dan timer tanpa kotak pilihan.
- Setiap peserta melihat pertanyaan dan empat pilihan pada perangkatnya sendiri. Host dapat memilih saat membuat lobby apakah potongan foto soal juga ditampilkan di perangkat peserta; secara default foto hanya tampil di proyektor.
- Meme dapat diunggah sebagai kategori umum, jawaban benar, jawaban salah, atau waktu habis. Meme kategori hasil tampil saat reveal, dan meme Host dikirim ke peserta saat room dibuat.
- Setiap kartu meme dapat diberi suara opsional MP3/WAV/OGG/M4A hingga 8 detik dan 250 KB. Tombol pratinjau dan hapus suara tersedia di kartu; suara reveal mengikuti tombol Suara ON/OFF. Batas gabungan koleksi meme dan suara untuk multiplayer adalah 5 MB.
- Saat reveal multiplayer, foto penuh dan jawaban benar hanya dikirim ke layar Host. Peserta melihat meme yang cocok dengan hasil jawabannya.
- Host mengontrol reveal dan perpindahan soal; skor dan hasil peserta dihitung oleh RPC Supabase.

Pembaruan room, chat, dan reaksi diambil berkala melalui Supabase RPC tanpa framework atau library tambahan. Polling berjalan setiap satu detik. Gambar soal disimpan sementara di perangkat selama soal aktif agar tidak dikirim ulang pada setiap pembaruan.

Sesi Host dapat dipulihkan setelah refresh pada tab yang sama selama sessionStorage masih tersedia. Room berstatus closed dapat digunakan kembali dengan kode yang sama. Data room lama dihapus saat kode tersebut digunakan kembali.

## Terbitkan gratis dengan GitHub Pages

1. Buat repository GitHub publik dan unggah **isi folder ini** ke root repository. Pastikan `index.html` dan folder tersembunyi `.github` ikut terunggah.
2. Di repository, buka **Settings → Pages → Build and deployment → Source**, lalu pilih **GitHub Actions**.
3. Buka tab **Actions**, jalankan workflow **Deploy Tebak Wajah to GitHub Pages** melalui **Run workflow**. Workflow juga berjalan saat ada push ke branch `main`.
4. Setelah berhasil, buka alamat yang ditampilkan di **Settings → Pages**.
5. Jalankan `supabase-setup.sql` terbaru di SQL Editor Supabase untuk mengaktifkan RPC multiplayer.

Workflow hanya menerbitkan file website dan gambar di folder `karakter`. Gunakan publishable key atau legacy anon key di `supabase-config.js`. Jangan unggah secret key atau service role key. Foto karakter yang disertakan akan dapat diakses publik melalui website.
