# YouTube Transcript Studio

Generate, edit, search, and export YouTube transcripts. This repository contains the web app, the Windows launcher and packaging scripts, and the Chrome extension.

## Web app

Use Node.js 24 and run:

```sh
npm ci
npm run dev
```

Open http://localhost:3000. For direct caption retrieval, install `yt-dlp` and put it on your PATH. To enable account sign-in and cloud storage, apply the migration in `supabase/migrations` to your Supabase project and set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in your local `.env`.

## Chrome extension

Run `npm run build:extension`. In Chrome, open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `dist-extension`. The extension stores its library in Chrome.

## Windows

On Windows x64, run `npm run package:windows` to create the portable ZIP in `release`. Extract the full ZIP before opening **YouTube Transcript Studio.exe**.

## Tests

Run `npm test`.
