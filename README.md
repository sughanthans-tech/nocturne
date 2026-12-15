# Nocturne

A dark, glassy music player for the web. Paste YouTube links (videos, playlists or Mixes) to build a queue, or open Spotify items in Spotify's own player. No accounts, no API keys, and everything you save stays in your browser.

![Nocturne home page](screenshots/homepage.jpeg)

![Nocturne demo](screenshots/Nocturn.gif)

Nocturne plays YouTube through YouTube's **official embedded player** and Spotify through Spotify's **official embeds**. It doesn't download media or block ads.

## Features

### Queue and playback
- Paste one or many YouTube links (separated by spaces or commas) and they are added to the queue.
- Supports videos, Shorts, `youtu.be` links, YouTube Music links, playlists and Mixes. Playlists and Mixes are expanded into individual songs.
- Drag and drop to reorder, or use the move up / move down buttons. You can also play a song next or remove it.
- Shuffle, repeat (off / all / one), previous / next, seek bar, 10 second skip back and forward, volume, mute and playback speed (0.5× to 2×).
- Your queue, volume, speed and playback position are saved, so you can pick up where you left off after a reload.
- A "Recently played" row, an "Up next" preview and a media session integration for system media keys and lock screen controls.
- Videos that can't be played (private, removed or not embeddable) are skipped automatically.

### Look and feel
- A slowly drifting aurora background that is tinted with an accent color taken from the current song's thumbnail.
- Blurred artwork ambience behind the page, a tilting hero artwork card, and a cursor spotlight on cards.
- Expandable video player: click the bottom player bar (or press `F`) to see the video.
- Respects `prefers-reduced-motion` and works on desktop and mobile.

### Playlists and sharing
- Save the current queue as a named playlist, then play it, add it to the queue, share it, export it or delete it.
- Export a playlist to a `.json` file and import it again later (or on another device).
- **Share link** copies a URL containing the first 100 songs of a queue. Whoever opens it can replace their queue, add to it, or dismiss it.

### Spotify
- Switch the source dropdown to Spotify and paste track, album, playlist, episode, show or artist links (`open.spotify.com` URLs or `spotify:` URIs).
- Items play in Spotify's own embedded player, separate from the YouTube queue. Whether you hear full songs or previews depends on Spotify and whether you're logged in to Spotify in that browser.
- Short `spotify.link` URLs are not supported. Use the full `open.spotify.com` link.

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Space` or `K` | Play / pause |
| `J` / `L` | Back / forward 10 seconds |
| `Shift` + `←` / `→` | Previous / next track |
| `↑` / `↓` | Volume up / down |
| `M` | Mute |
| `F` | Expand or collapse the video |
| `Esc` | Collapse the video |

Shortcuts are active when the YouTube source is selected and a song is loaded.

## Tech stack

- **Backend:** Python with [FastAPI](https://fastapi.tiangolo.com/), served by [Uvicorn](https://www.uvicorn.org/). [httpx](https://www.python-httpx.org/) talks to YouTube's oEmbed endpoint and thumbnail server, and [Pillow](https://python-pillow.org/) extracts the accent color from thumbnails.
- **Frontend:** plain HTML, CSS and JavaScript with no framework and no build step. It uses the YouTube IFrame Player API, Spotify embeds and the Outfit font from Google Fonts.
- **Hosting:** configured for [Render](https://render.com/) via `render.yaml`.

## Project structure

```
nocturne/
├── app.py              # FastAPI app: link parsing, metadata, accent color, static files
├── requirements.txt    # Python dependencies
├── render.yaml         # Render deployment config
└── static/
    ├── index.html      # App markup (home, playlists, settings, player)
    ├── app.js          # Queue, playback, playlists, sharing, Spotify, settings
    ├── style.css       # Styling and animations
    └── favicon.svg     # App icon
```

## Getting started

You need Python 3.10 or newer.

```bash
git clone https://github.com/sughanthans-tech/nocturne.git
cd nocturne

# optional but recommended
python -m venv .venv
source .venv/bin/activate        # on Windows: .venv\Scripts\activate

pip install -r requirements.txt
uvicorn app:app --reload
```

Then open <http://127.0.0.1:8000> in your browser.

## API

The frontend talks to a small JSON API. None of it needs a key.

| Endpoint | Description |
| --- | --- |
| `GET /api/resolve?url=<link>` | Parses a YouTube link. Returns a single video's title, artist and thumbnail, or a playlist / Mix ID (with the linked video as the starting track, if there is one). Responds with `400` for links that aren't YouTube videos or playlists and `404` for private, removed or non-embeddable videos. |
| `POST /api/meta` | Body: `{"ids": ["<video id>", ...]}`. Returns titles, artists and thumbnails for up to 100 unique video IDs. Used when expanding playlists. |
| `GET /api/color?id=<video id>` | Returns a vivid accent color (hex) picked from the video's thumbnail, or `null` if the image is too dull. Results are cached in memory and sent with a one day cache header. |
| `GET /` | Serves the app. Static files live under `/static`. |

Metadata comes from YouTube's public oEmbed endpoint, so no API key is needed. Playlist contents are read in the browser with a temporary, hidden, cue-only YouTube player (nothing plays), and the IDs are then sent to `/api/meta`.

## Deployment

The repo includes a `render.yaml` blueprint for a free Render web service:

- **Build command:** `pip install -r requirements.txt`
- **Start command:** `uvicorn app:app --host 0.0.0.0 --port $PORT`

To deploy your own copy, create a new Render Blueprint from your fork of this repo. Any host that can run a Python web app with Uvicorn will work too.

## Privacy

- The server stores nothing about you. The only thing it keeps is a small in-memory cache of accent colors.
- Your queue, saved playlists, recently played songs, Spotify items, volume, speed, selected source and playback position are stored in your browser's `localStorage`. **Settings → Clear all saved data** wipes all of it.
- YouTube and Spotify embeds are served by YouTube and Spotify, and are subject to their own terms and privacy policies.

## Known limitations

- YouTube still serves its own ads through the embedded player, and Nocturne doesn't block them.
- Some videos, playlists and Mixes can't be loaded in an embedded player. When a playlist or Mix can't be read, only the linked video is added.
- Playlists are limited to what the embedded player will expose, and share links carry at most 100 songs.
- Saved data lives in one browser. Use export, import or share links to move it elsewhere.
