# God Sim — Autonomous Civilization & War

Game simulasi 2D berbahasa Indonesia yang dibangun dengan **HTML5 Canvas + TypeScript + Vite**. Seluruh visual adalah **pixel-art prosedural** yang digambar langsung lewat Canvas — tanpa file gambar eksternal.

## Menjalankan

```bash
npm install
npm run dev      # buka http://localhost:5173 di browser HP (landscape)
npm run build    # build produksi ke folder dist/
npm run preview  # pratinjau hasil build
```

Untuk HP Android, buka alamat IP komputer (Vite sudah memakai `--host 0.0.0.0`) lalu miringkan layar.

## Build Android (Capacitor)

Proyek sudah terintegrasi dengan Capacitor Android:

- **appId**: `com.godsim.game`
- **appName**: `God Sim`
- **webDir**: `dist`
- **Orientasi**: terkunci `landscape`
- **Tampilan**: fullscreen (status/navigation bar Android disembunyikan)

Build APK debug secara lokal:

```bash
npm ci
npm run build
npx cap sync android
cd android
chmod +x gradlew && ./gradlew assembleDebug
# Hasil: android/app/build/outputs/apk/debug/app-debug.apk
```

Workflow GitHub Actions **Build Android APK** (`.github/workflows/build-apk.yml`) otomatis menjalankan langkah di atas pada setiap push ke `main`/`master` atau lewat **Actions → Build Android APK → Run workflow**. APK diunduh dari artifact **god-sim-debug-apk**.

## Kontrol

- **Geser Peta** — geser 1 jari untuk menggeser kamera ke segala arah (termasuk diagonal) dengan efek luncur. Cubit 2 jari untuk zoom.
- **Tombol +/-** — zoom masuk/keluar. **⌖** — kembali ke tengah pulau. **⛶** — masuk/keluar mode layar penuh.
- **Peta** — pilih medan (Laut, Pasir, Rumput, Hutan, Gunung, Emas) lalu tarik jari untuk melukis. Tersedia kuas Kecil/Sedang/Besar.
- **Spawn Manusia** — ketuk daratan kosong mana pun untuk mendirikan kerajaan baru dengan warna dan nama unik.
- **Dewa** — pilih Orc, Naga, Meteor, Petir, atau Gempa lalu ketuk peta.
- **⏸ / 1x / 2x / 5x** — kontrol kecepatan simulasi.
- **Pulau Acak / Hapus** — buat kepulauan baru secara instan atau kosongkan peta.

Panel kanan menampilkan **Daftar Kerajaan** berisi persentase wilayah dan populasi tiap kerajaan. Jika hanya satu kerajaan tersisa, simulasi otomatis berhenti dan muncul layar **SIMULASI SELESAI** dengan tombol **Main Lagi / Reset Peta**.

## Sistem

1. **Map Editor** — grid 100×68 petak, kuas 3 ukuran, enam jenis medan, generator pulau acak.
2. **Peradaban Otonom** — warga AI menebang hutan, menambang batu/emas, bertani, membangun rumah dan pelabuhan. Wilayah melebar petak demi petak; kota pesisir mengirim perahu untuk mendirikan koloni di pulau lain.
3. **Perang & Dewa** — perbatasan yang bersentuhan otomatis memicu perang. Kota melatih prajurit yang menyerang unit/bangunan dan merebut wilayah. Dewa dapat menurunkan Orc/Naga, meteor, petir, dan gempa bumi.

Event log kecil di kiri bawah mencatat kelahiran kerajaan, ekspansi, perang, koloni, dan bencana.
