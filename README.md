# Nocturne

Dark, glassy music player. Paste YouTube links (videos, playlists, Mixes) and play them in YouTube's
official embedded player, or switch the dropdown to Spotify to play Spotify links in Spotify's own player.
No API key or account needed. Any ads YouTube serves will play; Nocturne doesn't block ads or download media.

## Run locally
1. `python -m venv venv && source venv/bin/activate` (Windows: `venv\Scripts\activate`)
2. `pip install -r requirements.txt`
3. `uvicorn app:app --reload`
4. Open http://127.0.0.1:8000

## Features
- Left rail: Home, Playlists, Settings. Source dropdown (YouTube / Spotify) at the top left.
- Welcome screen with a time-of-day greeting and quick-start cards; a "Recently played" row (saved in this browser).
- Aurora background: slowly drifting color blobs that take on each song's main color.
- Hero card with animated bars, a pulsing glow, artwork that tilts toward the mouse, and a light that follows the cursor.
- Featured "now playing" card with an Up next list; the page background keeps drifting and tints itself
  with each song's main color, read from its thumbnail by the server (falls back to violet).
- Bottom glass bar: shuffle, repeat, previous/next, back/forward 10 s, seek, volume, speed (0.5x-2x).
  Album art spins while playing. Click the bar (or press F) to expand the video into a full now-playing view.
- Queue: drag to reorder (or use the arrows on touch screens), "Play next", remove, clear.
- Playlists: save the queue under a name, play, add, export/import as a .json file, delete.
- Share links: "Share link" copies a URL containing the song IDs (first 100); opening it offers to replace or add to your queue.
- Resume: the current song and position are remembered; after a refresh it is cued, press play to continue.
- Keys: Space/K play-pause, J/L -10/+10 s, Shift+Left/Right previous/next, Up/Down volume, M mute, F expand, Esc collapse.

Everything is stored in your browser (localStorage). Playlist and Mix links need the playlist to be public;
Mixes may be refused by YouTube's embed, in which case only the first song is added.

## Deploy on Render (free)
Upload the contents of this folder (app.py at the top level) to a GitHub repo, then on render.com choose
New + > Blueprint (or Web Service) and select the repo.
Build: `pip install -r requirements.txt`   Start: `uvicorn app:app --host 0.0.0.0 --port $PORT`
