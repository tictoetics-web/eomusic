# eomusic — Listening Party Sirkel (YT & YT Music + Background Play)

Web app Listening Party mobile-first (PWA) bergaya *Korean teen magazine* & *scrapbook* pastel. Mendukung tempel link lagu maupun **playlist langsung** dari YouTube / YT Music, **room khusus pakai PIN**, **mode kontrol host**, **sefruit tutoriaal**, **Developer Mode** tersembunyi di footer, serta **background playback** di HP lewat HTML5 `<audio>` + Media Session API.

## Prasyarat

1. **Node.js** v18+
2. **`yt-dlp`** terpasang di sistem (`yt-dlp --version`).
   - macOS: `brew install yt-dlp`
   - Ubuntu/Debian: `sudo apt update && sudo apt install -y yt-dlp` atau `pip install -U yt-dlp`
   - Windows: `winget install yt-dlp`

## Cara Menjalankan di Lokal

```bash
cd backend
npm install
cp .env.example .env
npm start
```

Buka `http://localhost:3001` di browser. Untuk tes di HP satu Wi-Fi, buka `http://<IP-LAPTOP>:3001`.

## Cara Deploy (Sama seperti EOMNYMOUS)

- **Opsi 1 (Satu Server — Paling Praktis):**
  Deploy seluruh folder ke **Railway** atau **VPS Ubuntu** (pastikan `yt-dlp` terinstall di server/Dockerfile). Karena `backend/server.js` otomatis melayani folder `frontend/`, cukup satu domain HTTPS untuk semuanya.
- **Opsi 2 (Split Vercel + Backend):**
  1. Deploy `backend/` ke Railway/Render/VPS.
  2. Isi URL backend di `frontend/config.js` (`window.EOMUSIC_BACKEND_URL = 'https://...'`).
  3. Deploy `frontend/` ke **Vercel** (seperti `eomnymous.vercel.app`).

## Jika Kena Bot-Check YouTube

Login ke akun Google tumbal di browser, export cookies dari `music.youtube.com` pakai ekstensi *Get cookies.txt LOCALLY*, lalu simpan di `backend/cookies.txt`.
