"""Nocturne: paste YouTube links, play them in the official embedded player. No API key."""
import asyncio
import colorsys
import io
import re
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import httpx
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, JSONResponse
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


def dominant_color(data: bytes) -> str | None:
    """Pick a vivid, readable accent color from image bytes (None if the image is dull)."""
    from PIL import Image

    im = Image.open(io.BytesIO(data)).convert("RGB").resize((48, 27))
    weight: dict[int, float] = {}
    sat: dict[int, list[float]] = {}
    for r, g, b in im.getdata():
        h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
        if v < 0.2 or s < 0.18:
            continue
        k = int(h * 24) % 24
        weight[k] = weight.get(k, 0) + s * v
        sat.setdefault(k, []).append(s)
    if not weight:
        return None
    k = max(weight, key=weight.get)
    s = min(1.0, max(0.5, sum(sat[k]) / len(sat[k])))
    r, g, b = colorsys.hsv_to_rgb((k + 0.5) / 24, s, 0.92)
    return "#{:02x}{:02x}{:02x}".format(int(r * 255), int(g * 255), int(b * 255))


_colors: dict[str, str | None] = {}


@app.get("/api/color")
async def color(id: str = Query(..., min_length=11, max_length=11)):
    """Accent color for a video's thumbnail, used to tint the page."""
    if not re.fullmatch(ID_RE, id):
        raise HTTPException(400, "Bad video id")
    if id not in _colors:
        try:
            async with httpx.AsyncClient(timeout=8) as client:
                r = await client.get(f"https://i.ytimg.com/vi/{id}/mqdefault.jpg")
            _colors[id] = dominant_color(r.content) if r.status_code == 200 else None
        except Exception:
            return JSONResponse({"color": None})  # not cached, try again later
        if len(_colors) > 2000:
            _colors.pop(next(iter(_colors)))
    return JSONResponse({"color": _colors[id]}, headers={"Cache-Control": "public, max-age=86400"})


@app.get("/")
async def index():
    return FileResponse(BASE / "static" / "index.html")


app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")
