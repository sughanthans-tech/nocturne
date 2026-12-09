/* Nocturne: YouTube (official embed) + Spotify (official embed). All data stays in this browser. */
const $ = (id) => document.getElementById(id);
const REG = /^[A-Za-z0-9_-]{11}$/;
const K = { queue: "nocturne.queue", lists: "nocturne.playlists", resume: "nocturne.resume", vol: "nocturne.volume",
  muted: "nocturne.muted", speed: "nocturne.speed", source: "nocturne.source", spotify: "nocturne.spotify", recent: "nocturne.recent" };
const DEFAULT_ACCENT = "#8b5cf6";
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const thumb = (id) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
const slim = (t) => ({ id: t.id, name: t.name, artist: t.artist });
const full = (t) => ({ ...slim(t), image: thumb(t.id) });
const state = { page: "home", source: "youtube", queue: [], index: -1, shuffle: false, repeat: "off", seeking: false,
  pending: null, spotify: [], lists: [], recent: [], playing: false, vol: 80, muted: false, speed: 1, shared: null };
let yt = null, ytReady = false, errorStreak = 0, dragFrom = -1, tick = 0;

const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const current = () => state.queue[state.index];
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
function setStatus(msg, err = false, id = "status") { const s = $(id); s.textContent = msg; s.classList.toggle("err", err); }
let toastTimer;
function toast(msg) { const t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 2600); }
function paintRange(input) { input.style.setProperty("--p", `${((input.value - input.min) / ((input.max - input.min) || 1)) * 100}%`); }
const saveQueue = () => store.set(K.queue, state.queue.map(slim));
const savePlaylists = () => store.set(K.lists, state.lists);

/* ---------- views ---------- */
function applyView() {
  const home = state.page === "home", sp = state.source === "spotify";
  $("pageHome").hidden = !home; $("pagePlaylists").hidden = state.page !== "playlists"; $("pageSettings").hidden = state.page !== "settings";
  $("ytView").hidden = sp; $("spView").hidden = !sp;
  $("addForm").hidden = !(home && !sp); $("spForm").hidden = !(home && sp);
  document.querySelectorAll(".rbtn").forEach((b) => b.classList.toggle("on", b.dataset.page === state.page));
  const showYT = state.source === "youtube" && state.index >= 0;
  $("player").hidden = !showYT; $("stage").hidden = !showYT;
  if (!showYT) setBig(false);
}
function goPage(p) { state.page = p; applyView(); if (p === "playlists") renderPlaylists(); window.scrollTo({ top: 0 }); }
document.querySelectorAll(".rbtn").forEach((b) => b.addEventListener("click", () => goPage(b.dataset.page)));
function goQueue() { if (state.source !== "youtube") setSource("youtube"); goPage("home"); }

/* ---------- adding links (videos, playlists, Mixes) ---------- */
function addTracks(tracks) {
  const fresh = tracks.filter((t) => REG.test(t.id) && !state.queue.some((q) => q.id === t.id)).map(full);
  state.queue.push(...fresh); saveQueue(); renderQueue();
  return fresh;
}
function readPlaylist(listId) { // temporary cue-only official player; nothing plays
  return new Promise((resolve, reject) => {
    if (!(window.YT && YT.Player)) return reject(new Error("player-not-ready"));
    const holder = el("div"); holder.style.cssText = "position:fixed;left:-9999px;top:0;width:200px;height:200px";
    const inner = el("div"); holder.append(inner); document.body.append(holder);
    let done = false, poll = null, p = null;
    const finish = (ids, err) => { if (done) return; done = true; clearInterval(poll); clearTimeout(timer);
      try { p && p.destroy(); } catch {} holder.remove(); err ? reject(err) : resolve(ids); };
    const timer = setTimeout(() => finish(null, new Error("timeout")), 12000);
    p = new YT.Player(inner, { width: 200, height: 200, playerVars: { listType: "playlist", list: listId, origin: location.origin },
      events: { onReady: () => { poll = setInterval(() => { const ids = p.getPlaylist && p.getPlaylist(); if (ids && ids.length) finish(ids); }, 300); },
        onError: () => finish(null, new Error("refused")) } });
  });
}
async function fetchMeta(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    try {
      const res = await fetch("/api/meta", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: ids.slice(i, i + 50) }) });
      if (res.ok) out.push(...(await res.json()).tracks);
    } catch {}
  }
  return out;
}
async function addLink(link) { // returns a note for the status line ("" when all is well)
  const res = await fetch(`/api/resolve?url=${encodeURIComponent(link)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || "Could not add link");
  let firstNew = null, note = "";
  if (data.kind === "video") firstNew = addTracks([data])[0];
  else {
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
        note = data.mix ? "YouTube wouldn't let this Mix load in an embedded player, so only its first song was added."
          : "Couldn't read that playlist (it may be private), so only the linked video was added.";
      } else throw new Error(data.mix ? "This Mix can't be loaded in an embedded player." : "Couldn't read that playlist (it may be private or empty).");
    }
  }
  if (state.index === -1 && firstNew) { state.index = state.queue.findIndex((q) => q.id === firstNew.id); startTrack(); }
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
  setStatus([...new Set(notes)].join(" "), notes.some((n) => /couldn|can't|wouldn|private|loading|look like/i.test(n)));
});

/* ---------- queue ---------- */
function mini(label, path, fn, cls = "") {
  const b = el("button", "mini " + cls);
  b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
  b.setAttribute("aria-label", label); b.title = label;
  b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
  return b;
}
function trackRow(t, i) {
  const row = el("div", "track spot"); row.dataset.id = t.id; row.style.setProperty("--i", Math.min(i, 20)); row.tabIndex = 0; row.draggable = true;
  const grip = el("span", "grip", "⋮⋮"); grip.setAttribute("aria-hidden", "true");
  const img = el("img"); img.src = t.image; img.alt = ""; img.loading = "lazy";
  const meta = el("div", "t-meta"); meta.append(el("div", "t-name", t.name), el("div", "t-artist", t.artist));
  const acts = el("div", "t-acts");
  acts.append(mini("Move up", "m18 15-6-6-6 6", () => moveTrack(i, i - 1), "mv"), mini("Move down", "m6 9 6 6 6-6", () => moveTrack(i, i + 1), "mv"),
    mini("Play next", "M3 6h12M3 12h8M3 18h8M15 14l6 4-6 4z", () => playNext(i)), mini("Remove", "M6 6l12 12M18 6 6 18", () => removeFromQueue(i)));
  row.append(grip, img, meta, acts);
  const play = () => { state.index = i; startTrack(); };
  row.addEventListener("click", play);
  row.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === row) play(); });
  row.addEventListener("dragstart", (e) => { dragFrom = i; row.classList.add("drag"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i)); });
  row.addEventListener("dragend", () => { dragFrom = -1; document.querySelectorAll(".track").forEach((r) => r.classList.remove("drag", "over")); });
  row.addEventListener("dragover", (e) => { if (dragFrom < 0) return; e.preventDefault(); row.classList.add("over"); });
  row.addEventListener("dragleave", () => row.classList.remove("over"));
  row.addEventListener("drop", (e) => { e.preventDefault(); const from = dragFrom; dragFrom = -1; if (from >= 0 && from !== i) moveTrack(from, i); });
  return row;
}
function renderQueue() {
  const grid = $("results"); grid.replaceChildren();
  const n = state.queue.length;
  $("welcome").hidden = n > 0; document.querySelector("#ytView .sec-head").hidden = n === 0;
  state.queue.forEach((t, i) => grid.append(trackRow(t, i)));
  markNow(); renderHero();
}
function markNow() { const id = current()?.id; document.querySelectorAll(".track").forEach((r) => r.classList.toggle("now", r.dataset.id === id)); }
function renderHero() {
  const n = state.queue.length; $("hero").hidden = n === 0;
  if (!n) return;
  const t = current() || state.queue[0];
  $("heroArt").src = t.image; $("heroTitle").textContent = t.name; $("heroArtist").textContent = t.artist;
  $("heroKick").textContent = state.index < 0 ? "UP FIRST · YOUTUBE" : "NOW PLAYING · YOUTUBE";
  $("heroPlay").textContent = state.playing ? "❚❚ Pause" : "▶ Play";
  $("heroShuffle").setAttribute("aria-pressed", String(state.shuffle));
  $("heroExpand").hidden = state.index < 0;
  const list = $("nextList"); list.replaceChildren();
  const base = state.index < 0 ? 0 : state.index;
  for (let k = 1; k <= 3; k++) {
    let j = base + k; if (j >= n) { if (state.repeat === "all") j %= n; else break; } if (j === base) break;
    const q = state.queue[j], row = el("div", "nrow"), d = el("div");
    const im = el("img"); im.src = q.image; im.alt = ""; im.loading = "lazy";
    d.append(el("b", null, q.name), el("small", null, q.artist)); row.append(im, d);
    row.addEventListener("click", () => { state.index = j; startTrack(); });
    list.append(row);
  }
}
function moveTrack(from, to) {
  const n = state.queue.length; if (to < 0 || to >= n || from === to) return;
  const id = current()?.id, [t] = state.queue.splice(from, 1); state.queue.splice(to, 0, t);
  state.index = id ? state.queue.findIndex((q) => q.id === id) : -1;
  saveQueue(); renderQueue(); updateNowUI();
}
function playNext(i) {
  if (state.index < 0) { moveTrack(i, 0); toast("Moved to the front"); return; }
  if (i === state.index) return;
  moveTrack(i, i < state.index ? state.index : state.index + 1); toast("Plays next");
}
function removeFromQueue(i) {
  const was = i === state.index;
  state.queue.splice(i, 1); if (i < state.index) state.index--;
  saveQueue();
  if (was) {
    if (!state.queue.length) { stopAll(); return; }
    state.index = Math.min(state.index, state.queue.length - 1); renderQueue(); startTrack(); return;
  }
  renderQueue(); updateNowUI();
}
function stopAll() {
  if (ytReady) try { yt.stopVideo(); } catch {}
  state.index = -1; state.pending = null; store.del(K.resume);
  setPlayIcon(false); setAccent(DEFAULT_ACCENT); $("ambient").classList.remove("on"); document.title = "Nocturne";
  renderQueue(); applyView();
}
function replaceQueue(tracks, autoplay) {
  state.queue = tracks.map(full); state.index = -1; saveQueue(); renderQueue(); applyView();
  if (autoplay && state.queue.length) { state.index = 0; startTrack(); }
}
$("clearQ").addEventListener("click", () => { state.queue = []; saveQueue(); stopAll(); });

/* ---------- recently played ---------- */
function addRecent(t) {
  state.recent = [slim(t), ...state.recent.filter((r) => r.id !== t.id)].slice(0, 12);
  store.set(K.recent, state.recent); renderRecent();
}
function renderRecent() {
  const row = $("recentRow"); row.replaceChildren();
  $("recent").hidden = state.recent.length === 0;
  state.recent.forEach((t) => {
    const c = el("button", "rcard glass spot"), im = el("img");
    im.src = thumb(t.id); im.alt = ""; im.loading = "lazy";
    c.append(im, el("b", null, t.name), el("small", null, t.artist));
    c.addEventListener("click", () => {
      let i = state.queue.findIndex((q) => q.id === t.id);
      if (i < 0) { state.queue.push(full(t)); saveQueue(); renderQueue(); i = state.queue.length - 1; }
      state.index = i; startTrack();
    });
    row.append(c);
  });
}

/* ---------- welcome screen, cursor light, artwork tilt ---------- */
function greeting() {
  const h = new Date().getHours();
  $("greet").textContent = h < 5 ? "GOOD NIGHT" : h < 12 ? "GOOD MORNING" : h < 18 ? "GOOD AFTERNOON" : "GOOD EVENING";
}
$("qsPaste").addEventListener("click", () => { $("linkInput").focus(); });
$("qsSpotify").addEventListener("click", () => { setSource("spotify"); $("spInput").focus(); });
$("qsImport").addEventListener("click", () => { goPage("playlists"); $("plFile").click(); });
const fineMouse = matchMedia("(pointer:fine)").matches, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
if (fineMouse) {
  document.addEventListener("pointermove", (e) => {
    const s = e.target.closest && e.target.closest(".spot"); if (!s) return;
    const r = s.getBoundingClientRect(); s.style.setProperty("--mx", `${e.clientX - r.left}px`); s.style.setProperty("--my", `${e.clientY - r.top}px`);
  }, { passive: true });
  if (!calm) {
    const art = $("heroArt");
    art.addEventListener("pointermove", (e) => {
      const r = art.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      art.style.setProperty("--ry", `${x * 16}deg`); art.style.setProperty("--rx", `${-y * 16}deg`); art.style.setProperty("--sc", "1.04");
    });
    art.addEventListener("pointerleave", () => { art.style.setProperty("--rx", "0deg"); art.style.setProperty("--ry", "0deg"); art.style.setProperty("--sc", "1"); });
  }
}

/* ---------- accent color + ambient backdrop ---------- */
function setAccent(c) { document.documentElement.style.setProperty("--accent", c || DEFAULT_ACCENT); }
async function loadAccent(t) {
  try {
    const d = await (await fetch(`/api/color?id=${t.id}`)).json();
    if (current()?.id === t.id) setAccent(d.color);
  } catch { if (current()?.id === t.id) setAccent(DEFAULT_ACCENT); }
}

/* ---------- YouTube player (official IFrame API) ---------- */
window.onYouTubeIframeAPIReady = () => {
  yt = new YT.Player("ytPlayer", { width: "100%", height: "100%",
    playerVars: { playsinline: 1, rel: 0, modestbranding: 1, origin: location.origin },
    events: {
      onReady: () => {
        ytReady = true; applyAudio();
        if (state.pending) { const p = state.pending; state.pending = null; loadVideo(p.id, p.start, p.cue); }
      },
      onStateChange: (e) => {
        if (e.data === YT.PlayerState.PLAYING) { errorStreak = 0; setPlayIcon(true); setStatus(""); applyAudio(); }
        else if (e.data === YT.PlayerState.PAUSED) { setPlayIcon(false); persistResume(); }
        else if (e.data === YT.PlayerState.ENDED) { setPlayIcon(false); next(true); }
      },
      onError: () => {
        setStatus("A video couldn't be played here. Skipping…", true);
        if (++errorStreak >= state.queue.length) { errorStreak = 0; return; }
        setTimeout(() => next(true), 800);
      },
    } });
};
function loadVideo(id, start, cue) { const o = { videoId: id, startSeconds: start || 0 }; cue ? yt.cueVideoById(o) : yt.loadVideoById(o); }
function applyAudio() {
  if (!ytReady) return;
  try { yt.setVolume(state.vol); state.muted ? yt.mute() : yt.unMute(); yt.setPlaybackRate(state.speed); } catch {}
}
function persistResume() {
  const t = current(); if (!t || !ytReady) return;
  let pos = 0; try { pos = yt.getCurrentTime() || 0; } catch {}
  store.set(K.resume, { id: t.id, pos: Math.floor(pos) });
}

/* ---------- playback ---------- */
function startTrack(opts = {}) {
  const t = current(); if (!t) return;
  const { cue = false, start = 0 } = opts;
  const sk = $("seek"); sk.value = start; paintRange(sk); $("tCur").textContent = fmt(start); $("tDur").textContent = "0:00";
  if (ytReady) loadVideo(t.id, start, cue); else state.pending = { id: t.id, start, cue };
  if (!cue) { store.set(K.resume, { id: t.id, pos: 0 }); addRecent(t); }
  applyView(); updateNowUI(); updateMediaSession(t); loadAccent(t);
}
function updateNowUI() {
  const t = current(); if (!t) { renderHero(); return; }
  $("pArt").src = t.image; $("pTitle").textContent = t.name; $("pArtist").textContent = t.artist;
  $("npTitle").textContent = t.name; $("npArtist").textContent = t.artist;
  const nx = !state.shuffle && state.queue[state.index + 1];
  $("npNext").hidden = !nx; if (nx) $("npNext").textContent = `UP NEXT · ${nx.name}`;
  const a = $("ambient"); a.style.backgroundImage = `url("${t.image}")`; a.classList.add("on");
  document.title = `${t.name} · Nocturne`;
  markNow(); renderHero();
}
function next(auto = false) {
  const n = state.queue.length; if (!n) return;
  if (auto && state.repeat === "one" && ytReady) { yt.seekTo(0, true); yt.playVideo(); return; }
  if (state.shuffle && n > 1) { let r; do { r = Math.floor(Math.random() * n); } while (r === state.index); state.index = r; }
  else if (state.index + 1 < n) state.index++;
  else if (state.repeat === "all" || !auto) state.index = 0;
  else return;
  startTrack();
}
function prev() {
  if (ytReady && yt.getCurrentTime() > 3) { yt.seekTo(0, true); return; }
  state.index = state.index > 0 ? state.index - 1 : state.queue.length - 1; startTrack();
}
function toggle() {
  if (!ytReady || state.index < 0) return;
  yt.getPlayerState() === YT.PlayerState.PLAYING ? yt.pauseVideo() : yt.playVideo();
}
function seekBy(d) { if (!ytReady || state.index < 0) return; yt.seekTo(Math.max(0, yt.getCurrentTime() + d), true); }
function setShuffle(on) {
  state.shuffle = on; $("shuffleBtn").setAttribute("aria-pressed", String(on)); renderHero(); updateNowUI();
}
function setPlayIcon(playing) {
  state.playing = playing;
  $("playIcon").innerHTML = playing ? '<path d="M7 5h3v14H7zM14 5h3v14h-3z"/>' : '<path d="M8 5v14l11-7z"/>';
  $("playBtn").setAttribute("aria-label", playing ? "Pause" : "Play");
  $("player").classList.toggle("playing", playing);
  $("heroPlay").textContent = playing ? "❚❚ Pause" : "▶ Play";
  $("hero").classList.toggle("playing", playing);
}
$("playBtn").addEventListener("click", toggle);
$("nextBtn").addEventListener("click", () => next(false));
$("prevBtn").addEventListener("click", prev);
$("backBtn").addEventListener("click", () => seekBy(-10));
$("fwdBtn").addEventListener("click", () => seekBy(10));
$("shuffleBtn").addEventListener("click", () => setShuffle(!state.shuffle));
$("repeatBtn").addEventListener("click", (e) => {
  const order = ["off", "all", "one"]; state.repeat = order[(order.indexOf(state.repeat) + 1) % 3];
  const b = e.currentTarget; b.setAttribute("aria-pressed", String(state.repeat !== "off")); b.setAttribute("aria-label", `Repeat ${state.repeat}`);
  b.classList.toggle("one", state.repeat === "one"); renderHero();
});
$("heroPlay").addEventListener("click", () => { if (state.index < 0) { state.index = 0; startTrack(); } else toggle(); });
$("heroShuffle").addEventListener("click", () => setShuffle(!state.shuffle));
$("heroExpand").addEventListener("click", () => setBig(!isBig()));

/* ---------- volume + speed ---------- */
function paintVolume() {
  const v = $("vol"); v.value = state.muted ? 0 : state.vol; paintRange(v);
  $("volIcon").innerHTML = state.muted || state.vol === 0 ? '<path d="M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6"/>' : '<path d="M11 5 6 9H3v6h3l5 4zM15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12"/>';
  $("muteBtn").setAttribute("aria-label", state.muted ? "Unmute" : "Mute");
}
function setVol(v) { state.vol = Math.min(100, Math.max(0, Math.round(v))); state.muted = state.vol === 0; store.set(K.vol, state.vol); store.set(K.muted, state.muted); paintVolume(); applyAudio(); }
function toggleMute() { state.muted = !state.muted; if (!state.muted && state.vol === 0) state.vol = 50; store.set(K.vol, state.vol); store.set(K.muted, state.muted); paintVolume(); applyAudio(); }
$("vol").addEventListener("input", (e) => setVol(+e.target.value));
$("muteBtn").addEventListener("click", toggleMute);
$("speedBtn").addEventListener("click", () => {
  const i = SPEEDS.indexOf(state.speed); state.speed = SPEEDS[(i + 1) % SPEEDS.length];
  $("speedBtn").textContent = `${state.speed}×`; store.set(K.speed, state.speed); applyAudio();
});

/* ---------- seek bar + resume ---------- */
const seek = $("seek");
setInterval(() => {
  if (!ytReady || state.index < 0 || !yt.getDuration) return;
  if (!state.seeking) {
    const dur = yt.getDuration(), cur = yt.getCurrentTime();
    if (dur) { seek.max = dur; $("tDur").textContent = fmt(dur); }
    seek.value = cur; $("tCur").textContent = fmt(cur); paintRange(seek);
  }
  if (state.playing && ++tick % 10 === 0) persistResume();
}, 500);
seek.addEventListener("input", () => { state.seeking = true; $("tCur").textContent = fmt(seek.value); paintRange(seek); });
seek.addEventListener("change", () => { if (ytReady) yt.seekTo(+seek.value, true); state.seeking = false; });
document.addEventListener("visibilitychange", () => { if (document.hidden) persistResume(); });
window.addEventListener("pagehide", persistResume);

/* ---------- expand / collapse video ---------- */
function setBig(on) {
  $("stage").classList.toggle("big", on); $("backdrop").hidden = !on; $("player").setAttribute("aria-expanded", String(on));
}
const isBig = () => $("stage").classList.contains("big");
$("player").addEventListener("click", (e) => { if (!e.target.closest("button,input")) setBig(!isBig()); });
$("player").addEventListener("keydown", (e) => { if (e.target === $("player") && e.key === "Enter") setBig(!isBig()); });
$("backdrop").addEventListener("click", () => setBig(false));
new ResizeObserver(() => document.documentElement.style.setProperty("--bar-h", `${$("player").offsetHeight || 96}px`)).observe($("player"));

/* ---------- sharing ---------- */
function shareUrl(tracks) { return `${location.origin}${location.pathname}#q=${tracks.slice(0, 100).map((t) => t.id).join(",")}`; }
async function share(tracks) {
  if (!tracks.length) { toast("Nothing to share yet"); return; }
  const url = shareUrl(tracks);
  try { await navigator.clipboard.writeText(url); toast(tracks.length > 100 ? "Link copied (first 100 songs)" : "Share link copied"); }
  catch { window.prompt("Copy this link:", url); }
}
$("shareQ").addEventListener("click", () => share(state.queue));
async function checkSharedLink() {
  const m = location.hash.match(/^#q=([A-Za-z0-9_,-]+)$/); if (!m) return;
  const ids = [...new Set(m[1].split(",").filter((x) => REG.test(x)))].slice(0, 100);
  history.replaceState(null, "", location.pathname + location.search);
  if (!ids.length) return;
  const tracks = (await fetchMeta(ids)).map(full);
  if (!tracks.length) { toast("That shared queue couldn't be loaded"); return; }
  state.shared = tracks;
  $("shareText").textContent = `Someone shared a queue with ${tracks.length} song${tracks.length > 1 ? "s" : ""}.`;
  $("shareBanner").hidden = false;
}
$("shareReplace").addEventListener("click", () => { replaceQueue(state.shared, true); $("shareBanner").hidden = true; });
$("shareAdd").addEventListener("click", () => { addTracks(state.shared); $("shareBanner").hidden = true; if (state.index < 0 && state.queue.length) { state.index = 0; startTrack(); } });
$("shareDismiss").addEventListener("click", () => { $("shareBanner").hidden = true; });

/* ---------- saved playlists ---------- */
function renderPlaylists() {
  const grid = $("plList"); grid.replaceChildren(); $("plEmpty").hidden = state.lists.length > 0;
  state.lists.forEach((pl, i) => {
    const card = el("div", "pl glass spot"); card.style.setProperty("--i", Math.min(i, 10));
    const top = el("div", "pl-top"), col = el("div", "collage");
    pl.tracks.slice(0, 4).forEach((t) => { const im = el("img"); im.src = thumb(t.id); im.alt = ""; im.loading = "lazy"; col.append(im); });
    const info = el("div"); info.append(el("h3", null, pl.name), el("small", null, `${pl.tracks.length} song${pl.tracks.length === 1 ? "" : "s"}`));
    top.append(col, info);
    const acts = el("div", "pl-acts");
    const b = (label, fn, cls = "g") => { const x = el("button", `btn ${cls} small`, label); x.addEventListener("click", fn); acts.append(x); return x; };
    b("Play", () => { goQueue(); replaceQueue(pl.tracks, true); }, "p");
    b("Add to queue", () => { addTracks(pl.tracks); toast("Added to your queue"); if (state.index < 0 && state.queue.length) { state.index = 0; startTrack(); } });
    b("Share", () => share(pl.tracks));
    b("Export", () => exportList(pl));
    const del = b("Delete", () => {
      if (del.dataset.arm) { state.lists.splice(state.lists.indexOf(pl), 1); savePlaylists(); renderPlaylists(); return; }
      del.dataset.arm = "1"; del.textContent = "Sure?"; setTimeout(() => { del.textContent = "Delete"; delete del.dataset.arm; }, 3000);
    });
    card.append(top, acts); grid.append(card);
  });
}
$("saveQ").addEventListener("click", () => { goPage("playlists"); $("plName").focus(); });
$("plSave").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!state.queue.length) { setStatus("Your queue is empty. Add some songs first.", true, "plStatus"); return; }
  const name = ($("plName").value.trim() || `Queue ${new Date().toLocaleDateString()}`).slice(0, 60);
  state.lists.unshift({ id: uid(), name, tracks: state.queue.map(slim), created: Date.now() });
  savePlaylists(); $("plName").value = ""; renderPlaylists(); setStatus(`Saved “${name}”.`, false, "plStatus");
});
function exportList(pl) {
  const blob = new Blob([JSON.stringify({ nocturne: 1, name: pl.name, tracks: pl.tracks }, null, 2)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
  a.download = `${pl.name.replace(/[^\w\- ]+/g, "").trim() || "playlist"}.json`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function cleanList(o) {
  if (!o || !Array.isArray(o.tracks)) return null;
  const tracks = o.tracks.filter((t) => t && REG.test(t.id)).slice(0, 500)
    .map((t) => ({ id: t.id, name: String(t.name || "Untitled").slice(0, 200), artist: String(t.artist || "").slice(0, 200) }));
  return tracks.length ? { id: uid(), name: String(o.name || "Imported playlist").slice(0, 60), tracks, created: Date.now() } : null;
}
$("plImportBtn").addEventListener("click", () => $("plFile").click());
$("plFile").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    const lists = (Array.isArray(data) ? data : [data]).map(cleanList).filter(Boolean);
    if (!lists.length) throw new Error("bad");
    state.lists.unshift(...lists); savePlaylists(); renderPlaylists();
    setStatus(`Imported ${lists.length} playlist${lists.length > 1 ? "s" : ""}.`, false, "plStatus");
  } catch { setStatus("That file isn't a Nocturne playlist.", true, "plStatus"); }
});

/* ---------- settings ---------- */
let wipeArm = false;
$("wipe").addEventListener("click", () => {
  if (!wipeArm) { wipeArm = true; $("wipe").textContent = "Click again to confirm"; setTimeout(() => { wipeArm = false; $("wipe").textContent = "Clear all saved data"; }, 4000); return; }
  wipeArm = false; $("wipe").textContent = "Clear all saved data";
  Object.values(K).forEach((k) => store.del(k));
  state.queue = []; state.lists = []; state.spotify = []; state.recent = []; stopAll(); renderPlaylists(); renderSpotify(); renderRecent();
  $("wipeStatus").textContent = "Cleared."; setTimeout(() => ($("wipeStatus").textContent = ""), 2500);
});

/* ---------- system integration ---------- */
function updateMediaSession(t) {
  if (!("mediaSession" in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: t.name, artist: t.artist, artwork: [{ src: t.image, sizes: "320x180" }] });
  navigator.mediaSession.setActionHandler("play", toggle); navigator.mediaSession.setActionHandler("pause", toggle);
  navigator.mediaSession.setActionHandler("nexttrack", () => next(false)); navigator.mediaSession.setActionHandler("previoustrack", prev);
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") setBig(false);
  if (state.source === "spotify" || e.target.matches("input,textarea,select") || e.ctrlKey || e.metaKey || e.altKey || state.index < 0) return;
  const k = e.key.toLowerCase();
  if (e.shiftKey && e.key === "ArrowRight") { next(false); return; }
  if (e.shiftKey && e.key === "ArrowLeft") { prev(); return; }
  if (e.target.tagName === "BUTTON" && (e.code === "Space" || e.key === "Enter")) return;
  if (e.code === "Space" || k === "k") { e.preventDefault(); toggle(); }
  else if (k === "j") seekBy(-10); else if (k === "l") seekBy(10); else if (k === "m") toggleMute();
  else if (k === "f") setBig(!isBig());
  else if (e.key === "ArrowUp") { e.preventDefault(); setVol(state.vol + 5); }
  else if (e.key === "ArrowDown") { e.preventDefault(); setVol(state.vol - 5); }
});

/* ---------- source dropdown + Spotify view ---------- */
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
  const grid = $("spGrid"); grid.replaceChildren();
  $("spEmpty").hidden = state.spotify.length > 0;
  if (state.source !== "spotify") return;
  state.spotify.forEach((it, i) => {
    const card = el("div", "sp-card"); card.style.setProperty("--i", Math.min(i, 8));
    const f = el("iframe");
    f.src = `https://open.spotify.com/embed/${it.type}/${it.id}?utm_source=generator&theme=0`;
    f.height = ["track", "episode"].includes(it.type) ? 152 : 352;
    f.allow = "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"; f.loading = "lazy"; f.title = `Spotify ${it.type}`;
    const rm = el("button", "sp-rm", "✕"); rm.setAttribute("aria-label", "Remove this Spotify item");
    rm.addEventListener("click", () => { state.spotify.splice(i, 1); store.set(K.spotify, state.spotify); renderSpotify(); });
    card.append(f, rm); grid.append(card);
  });
}
$("spForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const links = $("spInput").value.split(/[\s,]+/).filter(Boolean); if (!links.length) return;
  $("spInput").value = ""; let bad = 0;
  for (const l of links) {
    const item = parseSpotify(l);
    if (!item) { bad++; continue; }
    if (!state.spotify.some((x) => x.id === item.id)) state.spotify.unshift(item);
  }
  store.set(K.spotify, state.spotify); renderSpotify();
  setStatus(bad ? `${bad} link(s) weren't recognised. Use a full open.spotify.com link (short spotify.link links aren't supported).` : "", bad > 0, "spStatus");
});
function setSource(src) {
  state.source = src;
  $("sourceLabel").textContent = src === "spotify" ? "Spotify" : "YouTube"; $("sourceDot").dataset.s = src;
  document.querySelectorAll("#sourceMenu [data-source]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.source === src)));
  if (src === "spotify") { if (ytReady && state.index >= 0) try { yt.pauseVideo(); } catch {} state.page = "home"; }
  applyView(); renderSpotify();
  try { localStorage.setItem(K.source, src); } catch {}
}
const srcBtn = $("sourceBtn"), srcMenu = $("sourceMenu");
function toggleMenu(open) { srcMenu.hidden = !open; srcBtn.setAttribute("aria-expanded", String(open)); if (open) srcMenu.querySelector("[aria-checked=true]").focus(); }
srcBtn.addEventListener("click", () => toggleMenu(srcMenu.hidden));
srcMenu.addEventListener("click", (e) => { const b = e.target.closest("[data-source]"); if (!b) return; setSource(b.dataset.source); if (state.page !== "home") goPage("home"); toggleMenu(false); srcBtn.focus(); });
srcMenu.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return; e.preventDefault();
  const items = [...srcMenu.querySelectorAll("button")], i = items.indexOf(document.activeElement);
  items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
});
document.addEventListener("click", (e) => { if (!srcMenu.hidden && !e.target.closest(".source")) toggleMenu(false); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !srcMenu.hidden) { toggleMenu(false); srcBtn.focus(); } });

/* ---------- start ---------- */
(function boot() {
  state.vol = store.get(K.vol, 80); state.muted = store.get(K.muted, false); state.speed = SPEEDS.includes(store.get(K.speed, 1)) ? store.get(K.speed, 1) : 1;
  paintVolume(); $("speedBtn").textContent = `${state.speed}×`; paintRange(seek);
  const q = store.get(K.queue, []);
  state.queue = Array.isArray(q) ? q.filter((t) => t && REG.test(t.id)).map(full) : [];
  const l = store.get(K.lists, []);
  state.lists = Array.isArray(l) ? l.map((o) => { const c = cleanList(o); return c ? { ...c, id: o.id || c.id, created: o.created || c.created } : null; }).filter(Boolean) : [];
  state.spotify = store.get(K.spotify, []);
  let src = ""; try { src = (localStorage.getItem(K.source) || "").replace(/"/g, ""); } catch {}
  state.source = src === "spotify" ? "spotify" : "youtube";
  $("sourceLabel").textContent = state.source === "spotify" ? "Spotify" : "YouTube"; $("sourceDot").dataset.s = state.source;
  document.querySelectorAll("#sourceMenu [data-source]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.source === state.source)));
  const rc = store.get(K.recent, []);
  state.recent = Array.isArray(rc) ? rc.filter((t) => t && REG.test(t.id)).slice(0, 12).map(slim) : [];
  greeting(); renderQueue(); renderPlaylists(); renderSpotify(); renderRecent();
  const r = store.get(K.resume, null);
  if (r && state.source === "youtube") {
    const i = state.queue.findIndex((t) => t.id === r.id);
    if (i >= 0) { state.index = i; startTrack({ cue: true, start: Number(r.pos) || 0 }); }
  }
  applyView(); checkSharedLink();
})();
