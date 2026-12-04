"""Nocturne: paste YouTube links, play them in the official embedded player. No API key."""
import asyncio
import re
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import httpx
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

BASE = Path(__file__).parent
OEMBED = "https://www.youtube.com/oembed"
YT_HOSTS = {"youtube.com", "music.youtube.com", "youtube-nocookie.com"}

app = FastAPI(title="Nocturne")


ID_RE = r"[A-Za-z0-9_-]{11}"
LIST_RE = r"[A-Za-z0-9_-]{10,64}"


def parse_link(raw: str) -> tuple[str | None, str | None]:
    """Return (video_id, list_id) found in a YouTube link; either may be None."""
    raw = raw.strip()
    if "://" not in raw:
        raw = "https://" + raw
    u = urlparse(raw)
    host = (u.hostname or "").removeprefix("www.").removeprefix("m.")
    q = parse_qs(u.query)
    vid = lst = ""
    if host == "youtu.be":
        vid = u.path.lstrip("/").split("/")[0]
        lst = q.get("list", [""])[0]
    elif host in YT_HOSTS:
        lst = q.get("list", [""])[0]
        if u.path == "/watch":
            vid = q.get("v", [""])[0]
        else:
            parts = [p for p in u.path.split("/") if p]
            if len(parts) > 1 and parts[0] in ("shorts", "embed", "live", "v"):
                vid = parts[1]
    return (
        vid if re.fullmatch(ID_RE, vid) else None,
        lst if re.fullmatch(LIST_RE, lst) else None,
    )


async def fetch_meta(client: httpx.AsyncClient, vid: str) -> dict | None:
    try:
        r = await client.get(OEMBED, params={"url": f"https://www.youtube.com/watch?v={vid}", "format": "json"})
    except httpx.HTTPError:
        return None
    if r.status_code != 200:
        return None
    d = r.json()
    return {
        "id": vid,
        "name": d.get("title", "Untitled"),
        "artist": (d.get("author_name") or "").removesuffix(" - Topic"),
        "image": f"https://i.ytimg.com/vi/{vid}/mqdefault.jpg",
    }


@app.get("/api/resolve")
async def resolve(url: str = Query(..., min_length=1)):
    vid, lst = parse_link(url)
    if not vid and not lst:
        raise HTTPException(400, "That doesn't look like a YouTube video or playlist link.")
    start = None
    if vid:
        async with httpx.AsyncClient(timeout=10) as client:
            start = await fetch_meta(client, vid)
        if not start and not lst:
            raise HTTPException(404, "That video is private, removed, or can't be embedded.")
    if lst:
        return {"kind": "list", "list": lst, "mix": lst.startswith("RD"), "start": start}
    return {"kind": "video", **start}


class Ids(BaseModel):
    ids: list[str]


@app.post("/api/meta")
async def meta(body: Ids):
    """Titles/thumbnails for many video IDs (used when expanding a playlist)."""
    ids = [i for i in dict.fromkeys(body.ids) if re.fullmatch(ID_RE, i)][:100]
    sem = asyncio.Semaphore(10)
    async with httpx.AsyncClient(timeout=10) as client:
        async def one(i: str):
            async with sem:
                return await fetch_meta(client, i)
        results = await asyncio.gather(*[one(i) for i in ids])
    return {"tracks": [r for r in results if r]}


@app.get("/")
async def index():
    return FileResponse(BASE / "static" / "index.html")


app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")
