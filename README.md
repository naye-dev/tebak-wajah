# Frogs Play · Kick Off 2027

Beranda event berada di `index.html`. Game 01, Tebak Wajah, berada di
`tebak-wajah.html`. Game 02 dan 03 masih berupa kartu persiapan.

## Cara bermain

1. Host mengunggah foto, mengatur potongan, dan menyimpan nama target.
2. Host membuat lobby dan membagikan kode atau tautan kepada peserta.
3. Setelah permainan dimulai, Host membagikan layar petunjuk. Peserta menekan
   tombol Acungkan Jari pada perangkat masing-masing.
4. Host memanggil peserta sesuai antrean untuk memperagakan gaya target.
   Setelah memperagakan, peserta menebak nama target secara lisan.
5. Jika salah, giliran pindah ke peserta berikutnya. Jika benar, foto lengkap
   ditampilkan dan Host mencatat nilai sesuai mode. Ranking live diperbarui
   sebelum Host melanjutkan ronde.
   Mode proyektor menyembunyikan kontrol Host pada layar tersebut.

Mode hybrid memberi 100 poin untuk tebakan benar dan 20–100 poin untuk gaya.
Mode binary memberi 100 poin untuk tebakan benar. Mode boss memakai nilai gaya
50, 100, 150, atau 200 dari Host. Foto tie-breaker dapat dipilih di lobby.
Timer misi diatur Host. Tebakan lisan tidak menggunakan hitung mundur.

## Menjalankan proyek

Gunakan Node.js untuk build dan tes.

```sh
npm test
npm run build
```

Folder `site` berisi hasil build. Untuk pengembangan, sajikan folder proyek
atau `site` melalui server HTTP lokal. Demo satu perangkat tersedia tanpa
konfigurasi Supabase. Multiplayer memerlukan Supabase dan koneksi internet.

## Supabase

1. Jalankan `supabase-setup.sql` di SQL Editor, lalu `frogs-rounds.sql`.
   Untuk proyek yang sudah berjalan, jalankan ulang kedua file dalam urutan
   yang sama agar aturan lobby dan pembaruan ronde ikut diterapkan.
2. Isi URL project dan publishable key atau anon key di
   `supabase-config.js`. Jangan gunakan secret key atau service role key
   pada file website.
3. Uji lobby dan satu ronde dengan beberapa perangkat sebelum event.

Realtime memberi sinyal perubahan. Jika koneksi Realtime terputus, aplikasi
memeriksa state melalui RPC setiap dua detik. Foto petunjuk diberikan ke Host
untuk dibagikan melalui layar. Sesi Host dapat dipulihkan pada tab yang sama
selama token sesi masih tersedia.

Meme dan suara bersifat opsional. Audio per meme dibatasi 8 detik dan 250 KB.
Gabungan meme dan audio untuk satu room dibatasi 5 MB.

## Cloudflare Workers

Gunakan `npm run build` sebagai build command dan `npx wrangler deploy`
sebagai deploy command. Root directory adalah `/` jika file proyek berada di
root repository. `wrangler.jsonc` melayani aset dari `site`.

Workflow GitHub Pages tersedia di `.github/workflows`. Periksa pengaturan
Pages dan akses repository sebelum menggunakannya. Aset yang diterbitkan
dapat diakses oleh pengunjung website.

## Pemeriksaan tambahan

### QA room 20 peserta

Jalankan `npm install` lalu `npm run qa:room`. Buka
http://127.0.0.1:4174/ di komputer yang menjalankan perintah tersebut.
Dashboard menyediakan room Host, 20 peserta simulasi, hasil pemeriksaan otomatis,
serta tombol untuk mengirim acungan satu per satu atau sekaligus.

Setelah membuka room Host, mulai permainan dan buka Acungan Jari. Kembali ke dashboard
untuk mengirim acungan, lalu nilai peserta di layar Host. Reset simulasi tersedia
di dashboard. Data QA berada di PostgreSQL lokal dalam memori dan hilang ketika
proses dihentikan. Mode ini tidak menghubungi Supabase live dan tidak diterbitkan
sebagai bagian dari build website.

Simulasi memeriksa logika aplikasi dengan 20 peserta. Pengujian perangkat nyata
dan jaringan acara tetap diperlukan untuk mengukur pengalaman koneksi langsung.

`tests/rounds-smoke.sql` menyediakan simulasi database dalam transaksi
yang diakhiri rollback. Fungsi SQL lama dipertahankan untuk kompatibilitas
data dan RPC yang masih digunakan saat membuat atau memulihkan room.
`tests/flow-smoke.sql` menguji antrean, penilaian, seri, dan masuk kembali
dalam transaksi yang juga diakhiri rollback.
