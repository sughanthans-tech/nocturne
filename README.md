# Nocturne

Dark, animated player. Paste YouTube video links; they play in YouTube's official embedded
player (ads that YouTube serves will play; they are not blocked). No API key needed.

## Run
1. `python -m venv venv && source venv/bin/activate` (Windows: `venv\Scripts\activate`)
2. `pip install -r requirements.txt`
3. `uvicorn app:app --reload`
4. Open http://127.0.0.1:8000

Paste one or many links (separated by spaces, commas or new lines) and press Add.
Click the bottom bar to expand the video; click it again, the backdrop, or press Esc to collapse.
Keys: Space = play/pause, Shift+Right/Left = next/previous. Your list is saved in this browser.

## Deploy on Render (free)
Upload the contents of this folder (app.py at the top level, not inside another folder) to a GitHub
repository, then on render.com choose New + > Blueprint (or Web Service) and select the repo.
Build: `pip install -r requirements.txt`   Start: `uvicorn app:app --host 0.0.0.0 --port $PORT`
