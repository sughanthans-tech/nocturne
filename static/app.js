const $ = (id) => document.getElementById(id);
const state = { source: "youtube", spotify: [], queue: [], index: -1, shuffle: false, repeat: "off", seeking: false, pending: false };
const STORE = "nocturne.queue";

const fmt = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const current = () => state.queue[state.index];
function setStatus(msg, err = false) { $("status").textContent = msg; $("status").classList.toggle("err", err); }
function save() { try { localStorage.setItem(STORE, JSON.stringify(state.queue)); } catch {} }

/* ---------- adding links ---------- */
function addTracks(tracks) {
  const fresh = tracks.filter((t) => !state.queue.some((q) => q.id === t.id));
  state.queue.push(...fresh);
  renderList();
  return fresh;
}
// Read the video IDs of a playlist/Mix with a temporary, cue-only official player (nothing plays).
function readPlaylist(listId) {
  return new Promise((resolve, reject) => {
    if (!(window.YT && YT.Player)) return reject(new Error("player-not-ready"));
    const holder = el("div");
    holder.style.cssText = "position:fixed;left:-9999px;top:0;width:200px;height:200px";
    const inner = el("div");
    holder.append(inner); document.body.append(holder);
    let done = false, poll = null, p = null;
    const finish = (ids, err) => {
      if (done) return; done = true; clearInterval(poll); clearTimeout(timer);
      try { p && p.destroy(); } catch {}
      holder.remove();
      err ? reject(err) : resolve(ids);
    };
    const timer = setTimeout(() => finish(null, new Error("timeout")), 12000);
    p = new YT.Player(inner, {
      width: 200, height: 200,
      playerVars: { listType: "playlist", list: listId, origin: location.origin },
      events: {
        onReady: () => {
          poll = setInterval(() => {
            const ids = p.getPlaylist && p.getPlaylist();
            if (ids && ids.length) finish(ids);
          }, 300);
        },
        onError: () => finish(null, new Error("refused")),
      },
    });
  });
}
async function fetchMeta(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    const res = await fetch("/api/meta", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: ids.slice(i, i + 50) }),
    });
    if (res.ok) out.push(...(await res.json()).tracks);
  }
  return out;
}
// returns a note for the status line ("" when everything went fine)
async function addLink(link) {
  const res = await fetch(`/api/resolve?url=${encodeURIComponent(link)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || "Could not add link");
  let firstNew = null, note = "";
  if (data.kind === "video") {
    firstNew = addTracks([data])[0];
  } else {
    const label = data.mix ? "Mix" : "Playlist";
    try {
      const ids = await readPlaylist(data.list);
      const tracks = await fetchMeta(ids);
      if (!tracks.length) throw new Error("empty");
      const fresh = addTracks(tracks);
      firstNew = fresh.find((t) => t.id === data.start?.id) || fresh[0];
      const skipped = ids.length - tracks.length;
      note = `${label} added: ${fresh.length} songs.` + (skipped > 0 ? ` ${skipped} unavailable video(s) skipped.` : "");
    } catch {
      if (data.start) {
        firstNew = addTracks([data.start])[0];
        note = data.mix
          ? "YouTube wouldn't let this Mix load in an embedded player, so only its first song was added."
          : "Couldn't read that playlist (it may be private), so only the linked video was added.";
      } else {
        throw new Error(data.mix ? "This Mix can't be loaded in an embedded player." : "Couldn't read that playlist (it may be private or empty).");
      }
    }
  }
  if (state.index === -1 && firstNew) { state.index = state.queue.indexOf(firstNew); startTrack(); }
  return note;
}
$("addForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const links = $("linkInput").value.split(/[\s,]+/).filter(Boolean);
  if (!links.length) return;
  $("linkInput").value = "";
  const notes = [];
  setStatus(`Adding ${links.length} link${links.length > 1 ? "s" : ""}…`);
  for (const link of links) {
    try { const n = await addLink(link); if (n) notes.push(n); }
    catch (err) { notes.push(err.message === "player-not-ready" ? "The player is still loading. Try again in a moment." : err.message); }
  }
  save();
  setStatus([...new Set(notes)].join(" "), notes.some((n) => /couldn|can't|wouldn|private|loading|look like/i.test(n)));
});

/* ---------- list ---------- */
function renderList() {
  const grid = $("results");
  grid.replaceChildren();
  $("empty").hidden = state.queue.length > 0;
  state.queue.forEach((t, i) => {
    const row = el("div", "track");
    row.dataset.id = t.id;
    row.style.setProperty("--i", Math.min(i, 20));
    row.tabIndex = 0;
    const img = el("img"); img.src = t.image || ""; img.alt = ""; img.loading = "lazy";
    const meta = el("div", "t-meta");
    meta.append(el("div", "t-name", t.name), el("div", "t-artist", t.artist));
    const rm = el("button", "add", "Remove");
    rm.setAttribute("aria-label", `Remove ${t.name}`);
    rm.addEventListener("click", (e) => { e.stopPropagation(); removeFromQueue(i); });
    row.append(img, meta, rm);
    const play = () => { state.index = i; startTrack(); };
    row.addEventListener("click", play);
    row.addEventListener("keydown", (e) => { if (e.key === "Enter") play(); });
    grid.append(row);
  });
  markNow();
}
function markNow() {
  const id = current()?.id;
  document.querySelectorAll(".track").forEach((r) => r.classList.toggle("now", r.dataset.id === id));
}
function stopAll() {
  if (ytReady) yt.stopVideo();
  state.index = -1; state.pending = false;
  $("player").hidden = true; $("videoDock").hidden = true; setBig(false);
}
function removeFromQueue(i) {
  const wasCurrent = i === state.index;
  state.queue.splice(i, 1);
  if (i < state.index) state.index--;
  save();
  if (wasCurrent) {
    if (!state.queue.length) stopAll();
    else { state.index = Math.min(state.index, state.queue.length - 1); renderList(); startTrack(); return; }
  }
  renderList();
}

/* ---------- YouTube player (official IFrame API) ---------- */
let yt = null, ytReady = false, errorStreak = 0;
window.onYouTubeIframeAPIReady = () => {
  yt = new YT.Player("ytPlayer", {
    width: "100%", height: "100%",
    playerVars: { playsinline: 1, rel: 0, modestbranding: 1, origin: location.origin },
    events: {
      onReady: () => { ytReady = true; if (state.pending && current()) yt.loadVideoById(current().id); state.pending = false; },
      onStateChange: (e) => {
        if (e.data === YT.PlayerState.PLAYING) { errorStreak = 0; setPlayIcon(true); }
        else if (e.data === YT.PlayerState.PAUSED) setPlayIcon(false);
        else if (e.data === YT.PlayerState.ENDED) { setPlayIcon(false); next(true); }
      },
      onError: () => {
        setStatus("A video couldn't be played here. Skipping…", true);
        if (++errorStreak >= state.queue.length) { errorStreak = 0; return; }
        setTimeout(() => next(true), 800);
      },
    },
  });
};

/* ---------- playback ---------- */
function startTrack() {
  const t = current();
  if (!t) return;
  $("player").hidden = false; $("videoDock").hidden = false;
  $("pArt").src = t.image || "";
  $("pTitle").textContent = t.name; $("pArtist").textContent = t.artist;
  $("seek").value = 0; paintSeek(); $("tCur").textContent = "0:00"; $("tDur").textContent = "0:00";
  if (ytReady) yt.loadVideoById(t.id); else state.pending = true;
  markNow(); updateMediaSession(t);
}
function next(auto = false) {
  const n = state.queue.length;
  if (!n) return;
  if (auto && state.repeat === "one" && ytReady) { yt.seekTo(0, true); yt.playVideo(); return; }
  if (state.shuffle && n > 1) {
    let r; do { r = Math.floor(Math.random() * n); } while (r === state.index);
    state.index = r;
  } else if (state.index + 1 < n) state.index++;
  else if (state.repeat === "all" || !auto) state.index = 0;
  else return;
  startTrack();
}
function prev() {
  if (ytReady && yt.getCurrentTime() > 3) { yt.seekTo(0, true); return; }
  state.index = state.index > 0 ? state.index - 1 : state.queue.length - 1;
  startTrack();
}
function toggle() {
  if (!ytReady || state.index < 0) return;
  yt.getPlayerState() === YT.PlayerState.PLAYING ? yt.pauseVideo() : yt.playVideo();
}
$("playBtn").addEventListener("click", toggle);
$("nextBtn").addEventListener("click", () => next(false));
$("prevBtn").addEventListener("click", prev);
$("shuffleBtn").addEventListener("click", (e) => {
  state.shuffle = !state.shuffle;
  e.currentTarget.setAttribute("aria-pressed", state.shuffle);
});
$("repeatBtn").addEventListener("click", (e) => {
  const order = ["off", "all", "one"];
  state.repeat = order[(order.indexOf(state.repeat) + 1) % 3];
  const b = e.currentTarget;
  b.setAttribute("aria-pressed", state.repeat !== "off");
  b.setAttribute("aria-label", `Repeat ${state.repeat}`);
  b.classList.toggle("one", state.repeat === "one");
});
function setPlayIcon(playing) {
  $("playIcon").innerHTML = playing ? '<path d="M7 5h3v14H7zM14 5h3v14h-3z"/>' : '<path d="M8 5v14l11-7z"/>';
  $("playBtn").setAttribute("aria-label", playing ? "Pause" : "Play");
}

/* ---------- seek bar ---------- */
const seek = $("seek");
function paintSeek() { seek.style.setProperty("--p", `${(seek.value / (seek.max || 1)) * 100}%`); }
setInterval(() => {
  if (!ytReady || state.seeking || state.index < 0 || !yt.getDuration) return;
  const dur = yt.getDuration(), cur = yt.getCurrentTime();
  if (dur) { seek.max = dur; $("tDur").textContent = fmt(dur); }
  seek.value = cur; $("tCur").textContent = fmt(cur); paintSeek();
}, 500);
seek.addEventListener("input", () => { state.seeking = true; $("tCur").textContent = fmt(seek.value); paintSeek(); });
seek.addEventListener("change", () => { if (ytReady) yt.seekTo(+seek.value, true); state.seeking = false; });

/* ---------- expand / collapse video ---------- */
function setBig(on) {
  $("videoDock").classList.toggle("big", on);
  $("backdrop").hidden = !on;
  $("player").setAttribute("aria-expanded", String(on));
}
const isBig = () => $("videoDock").classList.contains("big");
$("player").addEventListener("click", (e) => { if (!e.target.closest("button,input")) setBig(!isBig()); });
$("player").addEventListener("keydown", (e) => { if (e.target === $("player") && e.key === "Enter") setBig(!isBig()); });
$("backdrop").addEventListener("click", () => setBig(false));
new ResizeObserver(() => {
  document.documentElement.style.setProperty("--bar-h", `${$("player").offsetHeight}px`);
}).observe($("player"));

/* ---------- system integration ---------- */
function updateMediaSession(t) {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: t.name, artist: t.artist, artwork: t.image ? [{ src: t.image, sizes: "320x180" }] : [],
  });
  navigator.mediaSession.setActionHandler("play", toggle);
  navigator.mediaSession.setActionHandler("pause", toggle);
  navigator.mediaSession.setActionHandler("nexttrack", () => next(false));
  navigator.mediaSession.setActionHandler("previoustrack", prev);
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") setBig(false);
  if (state.source === "spotify" || e.target.matches("input")) return;
  if (e.code === "Space" && e.target.tagName !== "BUTTON") { e.preventDefault(); toggle(); }
  if (e.shiftKey && e.key === "ArrowRight") next(false);
  if (e.shiftKey && e.key === "ArrowLeft") prev();
});

/* ---------- source dropdown + Spotify view ---------- */
const SP_STORE = "nocturne.spotify", SRC_STORE = "nocturne.source";
const SP_TYPES = ["track", "album", "playlist", "episode", "show", "artist"];
function parseSpotify(raw) {
  raw = raw.trim();
  let m = raw.match(/^spotify:(\w+):([A-Za-z0-9]{22})$/);
  if (m && SP_TYPES.includes(m[1])) return { type: m[1], id: m[2] };
  try {
    const u = new URL(raw.includes("://") ? raw : "https://" + raw);
    if (u.hostname !== "open.spotify.com") return null;
    const parts = u.pathname.split("/").filter(Boolean).filter((p) => !/^intl-/.test(p));
    if (parts[0] === "embed") parts.shift();
    const [type, id] = parts;
    if (SP_TYPES.includes(type) && /^[A-Za-z0-9]{22}$/.test(id || "")) return { type, id };
  } catch {}
  return null;
}
function renderSpotify() {
  const grid = $("spGrid");
  grid.replaceChildren();
  $("spEmpty").hidden = state.spotify.length > 0;
  state.spotify.forEach((it, i) => {
    const card = el("div", "sp-card");
    card.style.setProperty("--i", Math.min(i, 8));
    const f = el("iframe");
    f.src = `https://open.spotify.com/embed/${it.type}/${it.id}?utm_source=generator&theme=0`;
    f.height = ["track", "episode"].includes(it.type) ? 152 : 352;
    f.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
    f.loading = "lazy";
    f.title = `Spotify ${it.type}`;
    const rm = el("button", "sp-rm", "✕");
    rm.setAttribute("aria-label", "Remove this Spotify item");
    rm.addEventListener("click", () => {
      state.spotify.splice(i, 1);
      try { localStorage.setItem(SP_STORE, JSON.stringify(state.spotify)); } catch {}
      renderSpotify();
    });
    card.append(f, rm);
    grid.append(card);
  });
}
$("spForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const links = $("spInput").value.split(/[\s,]+/).filter(Boolean);
  if (!links.length) return;
  $("spInput").value = "";
  let bad = 0, added = 0;
  for (const l of links) {
    const item = parseSpotify(l);
    if (!item) { bad++; continue; }
    if (state.spotify.some((x) => x.id === item.id)) continue;
    state.spotify.unshift(item); added++;
  }
  try { localStorage.setItem(SP_STORE, JSON.stringify(state.spotify)); } catch {}
  renderSpotify();
  const s = $("spStatus");
  s.textContent = bad ? `${bad} link(s) weren't recognised. Use a full open.spotify.com link (short spotify.link links aren't supported).` : "";
  s.classList.toggle("err", bad > 0);
});

function setSource(src) {
  state.source = src;
  const sp = src === "spotify";
  $("ytView").hidden = sp; $("spView").hidden = !sp;
  $("addForm").hidden = sp; $("spForm").hidden = !sp;
  $("sourceLabel").textContent = sp ? "Spotify" : "YouTube";
  $("sourceDot").dataset.s = src;
  document.querySelectorAll("#sourceMenu [data-source]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.source === src)));
  if (sp) {
    if (ytReady && state.index >= 0) yt.pauseVideo();
    $("player").hidden = true; $("videoDock").hidden = true; setBig(false);
    renderSpotify();
  } else {
    $("spGrid").replaceChildren();          // removing the embeds also stops Spotify playback
    if (state.index >= 0) { $("player").hidden = false; $("videoDock").hidden = false; }
  }
  try { localStorage.setItem(SRC_STORE, src); } catch {}
}
const srcBtn = $("sourceBtn"), srcMenu = $("sourceMenu");
function toggleMenu(open) {
  srcMenu.hidden = !open;
  srcBtn.setAttribute("aria-expanded", String(open));
  if (open) srcMenu.querySelector("[aria-checked=true]").focus();
}
srcBtn.addEventListener("click", () => toggleMenu(srcMenu.hidden));
srcMenu.addEventListener("click", (e) => {
  const b = e.target.closest("[data-source]");
  if (!b) return;
  setSource(b.dataset.source); toggleMenu(false); srcBtn.focus();
});
srcMenu.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  const items = [...srcMenu.querySelectorAll("button")];
  const i = items.indexOf(document.activeElement);
  items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
});
document.addEventListener("click", (e) => { if (!srcMenu.hidden && !e.target.closest(".source")) toggleMenu(false); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !srcMenu.hidden) { toggleMenu(false); srcBtn.focus(); } });

/* ---------- start ---------- */
try { state.queue = JSON.parse(localStorage.getItem(STORE) || "[]"); } catch { state.queue = []; }
renderList();
try { state.spotify = JSON.parse(localStorage.getItem(SP_STORE) || "[]"); } catch { state.spotify = []; }
try { if (localStorage.getItem(SRC_STORE) === "spotify") setSource("spotify"); } catch {}
