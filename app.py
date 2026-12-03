"""Nocturne: paste YouTube links, play them in the official embedded player. No API key."""
import re
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import httpx
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

BASE = Path(__file__).parent
OEMBED = "https://www.youtube.com/oembed"
YT_HOSTS = {"youtube.com", "music.youtube.com", "youtube-nocookie.com"}

app = FastAPI(title="Nocturne")


def extract_id(raw: str) -> str | None:
    raw = raw.strip()
    if "://" not in raw:
        raw = "https://" + raw
    u = urlparse(raw)
    host = (u.hostname or "").removeprefix("www.").removeprefix("m.")
    cand = ""
    if host == "youtu.be":
        cand = u.path.lstrip("/").split("/")[0]
    elif host in YT_HOSTS:
        if u.path == "/watch":
            cand = parse_qs(u.query).get("v", [""])[0]
        else:
            parts = [p for p in u.path.split("/") if p]
            if len(parts) > 1 and parts[0] in ("shorts", "embed", "live", "v"):
                cand = parts[1]
    return cand if re.fullmatch(r"[A-Za-z0-9_-]{11}", cand) else None


@app.get("/api/resolve")
async def resolve(url: str = Query(..., min_length=1)):
    vid = extract_id(url)
    if not vid:
        if "list=" in url:
            raise HTTPException(400, "Playlist links aren't supported. Paste individual video links.")
        raise HTTPException(400, "That doesn't look like a YouTube video link.")
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            r = await client.get(OEMBED, params={"url": f"https://www.youtube.com/watch?v={vid}", "format": "json"})
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"Could not reach YouTube: {exc}") from exc
    if r.status_code != 200:
        raise HTTPException(404, "That video is private, removed, or can't be embedded.")
    d = r.json()
    return {
        "id": vid,
        "name": d.get("title", "Untitled"),
        "artist": (d.get("author_name") or "").removesuffix(" - Topic"),
        "image": f"https://i.ytimg.com/vi/{vid}/mqdefault.jpg",
    }


@app.get("/")
async def index():
    return FileResponse(BASE / "static" / "index.html")


app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")
