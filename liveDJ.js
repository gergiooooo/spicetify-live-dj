// NAME: Live DJ
// AUTHOR: gergiooooo
// DESCRIPTION: An animated DJ stage for Spotify: beat-synced lights, album-colour walls, lyrics, smooth transitions and an optional announcer (system voice).
// VERSION: 10.0
// LICENSE: MIT
// Runs fully in Spotify. Lyrics come from Spotify itself. When Spotify is not in front (second screen) it keeps running at 30 fps, so games keep most of their frame time.
(function LiveDJ() {
  if (!(window.Spicetify?.Player && Spicetify?.Platform && document.body)) {
    setTimeout(LiveDJ, 300);
    return;
  }
  if (window.__liveDJLoaded) return;
  window.__liveDJLoaded = true;

  const log = (...a) => console.log("[LiveDJ]", ...a);
  const notify = (msg, isError = false) => {
    log(msg);
    try { Spicetify.showNotification("Live DJ: " + msg, isError); } catch (_) {}
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (x) => x * x * (3 - 2 * x);
  const rnd = (a, b) => a + Math.random() * (b - a);

  const KEY = "live-dj-v2";
  const DEFAULTS = {
    scene: "club",
    show: true, size: "medium", corner: "right",
    bgMode: "slow",
    autoMix: true, fadeMode: "dj", mixBars: 8, skipIntro: true, cutOutro: true,
    lyrics: "chorus",
    wallFx: "auto",
    lights: 100, strobe: true, pyro: true, crowd: true,
    quality: "auto",
    winter: false,
    cam: true, camAmt: 100,
    persp: "mix",
    talk: "normal", talkOn: "normal",
    voice: "win", voiceVol: 100,
    speaker: "scene",
    spk_club: "man", spk_walk: "soft", spk_car: "radio", spk_band: "woman", spk_cook: "calm", spk_roof: "man", spk_beach: "soft",
    writer: "bricks", llm: "auto",
    vfx: true, vfxAmt: 70, vfxKind: "scene",
    offsetMs: 0, v: 5,
  };
  let S = { ...DEFAULTS };
  try { S = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || localStorage.getItem("live-dj-v1") || "{}") }; } catch (_) {}

  for (const k in DEFAULTS) if (DEFAULTS[k] !== null && typeof S[k] !== typeof DEFAULTS[k]) S[k] = DEFAULTS[k];
  for (const k in S) if (typeof S[k] === "number" && !Number.isFinite(S[k])) S[k] = DEFAULTS[k] ?? 0;
  if (!["slow", "full", "off"].includes(S.bgMode)) S.bgMode = DEFAULTS.bgMode;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) {} };

  if (!(S.v >= 4)) { S.fadeMode = "dj"; S.v = 4; save(); }

  if (S.v < 5) { S.speaker = "scene"; S.v = 5; save(); }

  if (S.scene === "rain") { S.scene = "band"; save(); }

  const RESTORE_KEY = "live-dj-restore-vol";
  {
    const rv = parseFloat(localStorage.getItem(RESTORE_KEY));
    if (rv > 0 && rv <= 1) {
      setTimeout(() => {
        try { Spicetify.Player.setVolume(rv); } catch (_) {}
        localStorage.removeItem(RESTORE_KEY);
      }, 1500);
    }
  }

  const isPlaying = () => { try { return !!Spicetify.Player.isPlaying(); } catch (_) { return false; } };
  const getProg = () => { try { return Spicetify.Player.getProgress() || 0; } catch (_) { return 0; } };
  const getVol = () => { try { return Spicetify.Player.getVolume(); } catch (_) { return 1; } };
  const getDur = () => { try { return Spicetify.Player.getDuration() || 0; } catch (_) { return 0; } };
  let lastSetVol = -1, lastSetAt = 0;
  function setVol(v, force = false) {
    v = clamp(v, 0, 1);
    const now = performance.now();
    if (!force && (Math.abs(v - lastSetVol) < 0.01 || now - lastSetAt < 90)) return;
    lastSetVol = v;
    lastSetAt = now;
    try { Spicetify.Player.setVolume(v); } catch (_) {}
  }
  const curItem = () => Spicetify.Player.data?.item || Spicetify.Player.data?.track || null;

  function toHttp(u) {
    if (!u || typeof u !== "string") return null;
    if (u.startsWith("spotify:image:")) return "https://i.scdn.co/image/" + u.split(":")[2];
    if (u.startsWith("http") || u.startsWith("data:image")) return u;
    return null;
  }
  function coverOf(item) {
    if (!item) return null;
    const m = item.metadata || {};
    const imgs = item.images || item.album?.images;
    const fromImgs = Array.isArray(imgs) && imgs.length
      ? [...imgs].sort((a, b) => (b.width || 0) - (a.width || 0))[0]?.url : null;
    return toHttp(m.image_xlarge_url) || toHttp(m.image_large_url) || toHttp(fromImgs) || toHttp(m.image_url);
  }
  const titleOf = (item) => item?.metadata?.title || item?.name || "";

  function nextTrack() {
    const list = Spicetify.Queue?.nextTracks || [];
    for (const t of list) {
      const ct = t?.contextTrack;
      const uri = ct?.uri || "";
      if (!uri || uri.startsWith("spotify:delimiter") || t.removed?.length) continue;
      if (!uri.startsWith("spotify:track:")) return null;
      return { uri, cover: coverOf(ct), title: titleOf(ct), item: ct };
    }
    return null;
  }

  const visCache = new Map();
  function visOf(url, uri) {
    if (!url) return { img: null, blur: null, px: null, pal: FALLBACK_PAL };
    let v = visCache.get(url);
    if (!v) {
      v = { img: null, blur: null, px: null, pal: FALLBACK_PAL };
      visCache.set(url, v);
      if (visCache.size > 12) visCache.delete(visCache.keys().next().value);
      loadVis(v, url, uri).catch((e) => log("Cover:", e?.message || e));
    }
    return v;
  }
  const loadImg = (src, cors) => new Promise((ok, no) => {
    const i = new Image();
    if (cors) i.crossOrigin = "anonymous";
    i.onload = () => ok(i);
    i.onerror = () => no(new Error("Bild lädt nicht"));
    i.src = src;
  });

  const calm = (ms = 300) => new Promise((ok) => (window.requestIdleCallback ? requestIdleCallback(() => ok(), { timeout: ms }) : setTimeout(ok, 20)));

  async function loadVis(v, url, uri) {
    const img = await loadImg(url, true).catch(() => loadImg(url, false)).catch(() => null);
    if (img) {
      const k = Math.min(img.width, img.height);
      const bm = await createImageBitmap(img, (img.width - k) / 2, (img.height - k) / 2, k, k, { resizeWidth: 256, resizeHeight: 256, resizeQuality: "medium" }).catch(() => null);
      await calm();
      const c = mk(256, 256);
      took("Cover", () => {
        if (bm) c.getContext("2d").drawImage(bm, 0, 0); else c.getContext("2d").drawImage(img, (img.width - k) / 2, (img.height - k) / 2, k, k, 0, 0, 256, 256);
        const bl = mk(96, 96), g = bl.getContext("2d");
        g.filter = "blur(9px)";
        g.drawImage(c, -16, -16, 128, 128);
        v.img = c; v.blur = bl;
      });
      bm?.close();
      await calm();
      if (took("Cover", () => {
        try {
          const s = mk(48, 16), x = s.getContext("2d", { willReadFrequently: true });
          x.drawImage(c, 0, 50, 256, 150, 0, 0, 48, 16);
          const d = x.getImageData(0, 0, 48, 16).data, px = [];
          for (let i = 0; i < d.length; i += 4) px.push(`rgb(${d[i]},${d[i + 1]},${d[i + 2]})`);
          setPal(v, coverPalette(c));
          v.px = px;
          return true;
        } catch (_) { return false; }
      })) return;
    }
    setPal(v, await extractorPalette(uri));
  }

  function setPal(v, pal) { v.from = palNow(v); v.pal = pal; v.palAt = performance.now(); }
  function palNow(v) {
    const q = v.from ? (performance.now() - v.palAt) / 700 : 1;
    if (q >= 1) return v.pal;
    const k = smooth(q);
    return v.pal.map((c, i) => mixCol(v.from[i], c, k));
  }

  const cache = new Map();
  function getInfo(uri) {
    if (!uri || !uri.startsWith("spotify:track:")) return Promise.resolve(null);
    if (typeof Spicetify.getAudioData !== "function") return Promise.resolve(null);
    if (!cache.has(uri)) {
      const p = Spicetify.getAudioData(uri)
        .then((a) => (a && (a.beats?.length || a.bars?.length) ? took("Beat analysis", () => buildInfo(a)) : null))
        .catch((e) => { log("Analyse fehlgeschlagen:", uri, e); cache.delete(uri); return null; });
      cache.set(uri, p);
      if (cache.size > 24) cache.delete(cache.keys().next().value);
    }
    return cache.get(uri);
  }

  function buildInfo(a) {
    const ms = (x) => x * 1000;
    const tr = a.track || {};
    let beats = (a.beats || []).map((b) => ms(b.start));
    let bars = (a.bars || []).map((b) => ms(b.start));
    if (!beats.length) beats = bars.slice();
    if (!bars.length) bars = beats.filter((_, i) => i % 4 === 0);
    const segsRaw = (a.segments || []).filter((s) => Number.isFinite(s?.loudness_max));
    const lastSeg = segsRaw[segsRaw.length - 1];
    const dur = ms(tr.duration || 0) || (lastSeg ? ms(lastSeg.start + lastSeg.duration) : 0) || getDur();
    const tempo = tr.tempo || (beats.length > 1 ? 60000 / ((beats[beats.length - 1] - beats[0]) / (beats.length - 1)) : 120);

    const secs = (a.sections || [])
      .filter((s) => Number.isFinite(s?.loudness))
      .map((s) => ({ t: ms(s.start), d: ms(s.duration), loud: s.loudness, e: 0.5 }));
    let avg = -10;
    if (secs.length) {
      const total = secs.reduce((n, s) => n + s.d, 0) || 1;
      avg = secs.reduce((n, s) => n + s.loud * s.d, 0) / total;
      let lo = Math.min(...secs.map((s) => s.loud));
      const hi = Math.max(...secs.map((s) => s.loud));
      if (hi - lo < 3) lo = hi - 3;
      secs.forEach((s) => { s.e = clamp((s.loud - lo) / (hi - lo), 0, 1); });
    }
    let lo = -40, hi = -5;
    if (segsRaw.length) {
      const v = segsRaw.map((s) => s.loudness_max).sort((x, y) => x - y);
      lo = v[Math.floor(v.length * 0.1)];
      hi = v[Math.floor(v.length * 0.98)];
      if (hi - lo < 3) lo = hi - 3;
    }
    const ones = new Set(bars.map((b) => locate(beats, b + 60)));
    return {
      acc: beats.map((_, i) => (ones.has(i) ? 1 : 0.7)),
      raw: a, beats, bars, dur, tempo, beatMs: 60000 / tempo,
      secs, secT: secs.map((s) => s.t), avg, drops: findDrops({ beats, bars, secs, avg, beatMs: 60000 / tempo }, segsRaw),
      segT: segsRaw.map((s) => ms(s.start)),
      segE: segsRaw.map((s) => clamp((s.loudness_max - lo) / (hi - lo), 0, 1)),
      fadeIn: ms(tr.end_of_fade_in || 0),
      fadeOut: ms(tr.start_of_fade_out || 0) || dur,
    };
  }

  function locate(arr, t) {
    let lo = 0, hi = arr.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (arr[m] <= t) lo = m + 1;
      else hi = m;
    }
    return lo - 1;
  }

  const median = (a) => { const v = [...a].sort((x, y) => x - y), m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  const mean = (a) => a.reduce((n, x) => n + x, 0) / a.length;
  function findDrops({ beats, bars, secs, avg, beatMs }, segs) {
    const make = (t, i, s, long) => ({ t, s: clamp(s, 0.5, 1), from: bars[Math.max(0, i - (long ? 4 : 2))], hush: t - beatMs * Math.ceil(380 / beatMs) });
    const n = bars.length, out = [];
    if (segs.length < n * 2 || n < 12) {
      for (let i = 1; i < secs.length; i++) if (secs[i].loud - secs[i - 1].loud >= 2 && secs[i].loud >= avg - 0.5) {
        const k = clamp(locate(bars, secs[i].t + beatMs), 0, n - 1);
        if (k >= 2) out.push(make(bars[k], k, (secs[i].loud - secs[i - 1].loud) / 6, true));
      }
      return out;
    }

    const bright = segs.map((s) => s.timbre?.[1]).filter(Number.isFinite), dark = bright.length ? median(bright) : null;
    const rows = (grid) => {
      const r = grid.map(() => ({ L: 0, A: 0, K: 0, N: 0, d: 0 }));
      for (const s of segs) {
        const o = r[locate(grid, s.start * 1000 + 30)], d = s.duration || 0.25, hit = Math.max(0, s.loudness_max - (s.loudness_start ?? s.loudness_max));
        if (!o) continue;
        o.L += s.loudness_max * d; o.A += hit * d; o.N++; o.d += d;
        if (hit >= 6 && (dark === null || s.timbre?.[1] <= dark)) o.K++;
      }
      r.forEach((o, i) => { if (o.d) { o.L /= o.d; o.A /= o.d; } else Object.assign(o, i ? r[i - 1] : { L: -30 }); });
      return r;
    };
    const R = rows(bars), part = (k, a, b) => R.slice(Math.max(0, a), b).map((o) => o[k]);
    const mid = median(part("L", 0, n)), dens = mean(part("N", 0, n)) || 1, kicks = Math.max(1, ...part("K", 0, n));
    const wobble = (k) => 1.05 * mean(R.slice(1).map((o, i) => Math.abs(o[k] - R[i][k])).sort((a, b) => a - b).slice(0, Math.ceil(n * 0.8)));
    const noise = wobble("L"), noiseK = wobble("K") / kicks;

    const diff = (k, i) => mean(part(k, i, i + 4)) - mean(part(k, i - 4, i));
    const clear = (i) => diff("L", i) / Math.max(noise, 0.2) + diff("K", i) / kicks / Math.max(noiseK, 0.08);
    const onSec = (i) => secs.some((s) => Math.abs(s.t - bars[i]) < beatMs * 2.5);
    const cand = [];
    for (let i = 4; i < n - 3; i++) {
      const before = median(part("L", i - 4, i)), after = median(part("L", i, i + 4)), jump = Math.min(after - before, diff("L", i) + 0.3), kick = diff("K", i) / kicks;
      const sure = jump / Math.max(noise, 0.2) + kick / Math.max(noiseK, 0.08);

      if (after < mid - 0.3 || jump < 0.5 || sure < (onSec(i) ? 3.9 : 5.2) || (kick < 0.08 && jump < 2)) continue;
      const rise = i < 8 ? 0 : clamp((mean(part("N", i - 2, i)) - mean(part("N", i - 8, i - 4))) / dens, 0, 1) + clamp((mean(part("L", i - 2, i)) - mean(part("L", i - 8, i - 4))) / 4, 0, 1);
      const calm = clamp((mid - before) / 3, 0, 1);
      cand.push({ i, calm, rise, score: Math.min(jump, 3) / (kick < 0.15 ? 3.2 : 2.5) + Math.max(0, kick) * 1.6 + clamp(diff("A", i) / 5, 0, 1) * 0.5 + rise * 0.4 + calm * 0.3 + (onSec(i) ? 0.35 : 0) });
    }
    cand.sort((a, b) => b.score - a.score);
    const gap = Math.max(8, Math.ceil(14000 / (beatMs * 4))), top = cand[0]?.score || 0, picked = [];
    for (const c of cand) if (picked.length < 6 && c.score >= Math.max(0.9, top * 0.35) && picked.every((p) => Math.abs(p.i - c.i) > gap)) picked.push(c);

    const fit = (i) => clear(i) + (onSec(i) ? 1.2 : 0);
    for (const c of picked) c.i = [c.i - 2, c.i - 1, c.i + 1, c.i + 2].filter((i) => i >= 4 && i < n - 3).reduce((a, i) => (fit(i) > fit(a) ? i : a), c.i);

    const B = rows(beats).map((o) => o.L);
    for (const c of picked) {
      const k0 = locate(beats, bars[c.i] + 60), step = (k) => mean(B.slice(k, k + 4)) - mean(B.slice(Math.max(0, k - 2), k));
      let k = k0;
      for (const q of [k0 - 2, k0 - 1, k0 + 1, k0 + 2]) if (q > 1 && q < beats.length - 4 && step(q) > step(k) + (k === k0 ? 1.5 : 0)) k = q;
      out.push(make(beats[k], c.i, c.score / 3, c.rise > 0.15 || c.calm > 0.4));
    }
    return out.sort((a, b) => a.t - b.t);
  }

  let infoDone = false, spare = { ly: null, uri: null, list: [] };
  function dropsNow() {
    if (curInfo) return curInfo.drops;
    if (!infoDone) return [];
    if (spare.ly !== LY || spare.uri !== curUri) {
      const make = (t, s) => ({ t, s, from: t - 4000, hush: t - 500 }), blocks = LY?.blocks || [];
      const times = blocks.length ? blocks.map((b) => Math.round(b.s / 500) * 500) : Array.from({ length: Math.max(0, Math.floor(getDur() / 32000 - 0.4)) }, (_, i) => (i + 1) * 32000);
      spare = { ly: LY, uri: curUri, list: times.filter((t, i) => t > 8000 && (!i || t - times[i - 1] > 14000)).map((t) => make(t, blocks.length ? 0.8 : 0.5)) };
    }
    return spare.list;
  }

  const nearestBar = (info, t) => {
    const i = clamp(locate(info.bars, t), 0, info.bars.length - 1);
    return info.bars[i + 1] - t < t - info.bars[i] ? i + 1 : i;
  };

  function planExit(info) {
    if (!info || info.bars.length < 16) return null;

    const real = getDur();
    const dur = real > 10000 ? Math.min(info.dur, real) : info.dur;
    let out = Math.min(info.fadeOut || dur, dur);
    if (S.cutOutro) {
      for (let i = info.secs.length - 1; i >= 2; i--) {
        const s = info.secs[i];
        if (s.loud >= info.avg - 3 || dur - s.t > 60000) break;
        out = Math.min(out, s.t);
      }
    }
    out = Math.min(out, dur - 1500);
    const iOut = locate(info.bars, out + 60);
    const sec = info.secs[locate(info.secT, out + 60)];
    const a = Math.min(iOut, nearestBar(info, sec?.t || 0));
    const end = a + Math.floor((iOut - a) / 4) * 4;

    const sung = (i) => LY?.lines.some((l) => l.t < info.bars[i] - 400 && (l.words[l.words.length - 1]?.t1 ?? l.e) > info.bars[i] + 300);
    const iE = [end, end - 4, end - 8].find((i) => i - S.mixBars >= 8 && !sung(i)) ?? end;
    const iM = iE - S.mixBars;
    if (iM < 8) return null;
    return { M: info.bars[iM], F: info.bars[iE - S.mixBars / 4], E: info.bars[iE], bar: info.bars[iE] - info.bars[iE - 1],
      cue: info.bars[Math.max(0, iM - 4)], cued: false, used: false };
  }

  function entryPoint(info) {
    if (!info) return 0;
    let entry = info.fadeIn || 0;
    if (S.skipIntro && info.secs.length >= 3) {
      const s = info.secs.find((x) => x.loud >= info.avg - 2);
      if (s && s.t <= 45000) entry = Math.max(entry, s.t);
    }
    return entry < 1000 || entry > info.dur * 0.35 ? 0 : Math.round(info.bars[nearestBar(info, entry)]);
  }

  let curUri = null, curInfo = null, plan = null;
  let mix = { state: "idle" };
  let nextPrep = { uri: null, entry: 0, beatMs: 500 };
  let token = 0;
  let djMode = "groove";
  const decks = [{ cover: null, uri: null }, { cover: null, uri: null }];
  const setDeck = (d, cover, uri) => { decks[d] = { cover, uri }; };
  const deckVis = (d) => visOf(decks[d].cover, decks[d].uri);
  let activeDeck = 0;
  let nextTitle = "";

  function eligible() {
    const uri = curItem()?.uri || "";
    if (!uri.startsWith("spotify:track:")) return false;
    try { if (Spicetify.Player.getRepeat() === 2) return false; } catch (_) {}
    return !!nextTrack();
  }
  function replan() { plan = S.autoMix && S.fadeMode === "dj" && curInfo && eligible() ? planExit(curInfo) : null; }

  function prepareNext() {
    const nt = nextTrack();
    if (!nt) return null;
    setDeck(1 - activeDeck, nt.cover, nt.uri);
    nextTitle = nt.title;
    if (nextPrep.uri !== nt.uri) {
      nextPrep = { uri: nt.uri, entry: 0, beatMs: 500 };
      getInfo(nt.uri).then((info) => {
        if (nextPrep.uri !== nt.uri) return;
        nextPrep.info = info;
        nextPrep.entry = entryPoint(info);
        nextPrep.beatMs = info?.beatMs || 500;
      });
    }
    return nt;
  }

  const lat = { next: 250, seek: 150 }, LAT_KEY = "live-dj-lat";
  try { for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(LAT_KEY) || "{}"))) if (v >= 20 && v <= 900) lat[k] = v; } catch (_) {}
  const buffering = () => { try { return !!Spicetify.Player.origin._state.isBuffering; } catch (_) { return false; } };

  function startMix({ M, F, E, bar }) {
    if (mix.state !== "idle") return false;
    if (!eligible()) { plan = null; return false; }
    const nt = prepareNext();

    const base = songVol();
    if (!nt || base < 0.02) return false;
    if (settle) reportMix(getVol());
    settle = null;
    if (plan) plan.used = true;
    mix = { state: "mixing", M, F, E, bar, base, next: nt, p: 0, startedAt: performance.now(), report: { von: titleOf(curItem()), nach: nt.title, lautVorher: base } };
    if (!duck) lastSetVol = base;
    try { localStorage.setItem(RESTORE_KEY, String(base)); } catch (_) {}
    djMode = "mix";
    beginWipe();
    log("Transition starts", { M, F, E, base, next: nt.title });
    return true;
  }

  function tickMixing(now, prog) {
    if (!mix.fading && !duck && now - Math.max(mix.startedAt, duckEnd) > 1000 && getVol() > 0.02 && Math.abs(getVol() - mix.base) > 0.02) {
      mix.base = mix.report.lautVorher = getVol();
      try { localStorage.setItem(RESTORE_KEY, String(mix.base)); } catch (_) {}
    }
    mix.p = clamp((prog - mix.M) / Math.max(1, mix.E - mix.M), 0, 1);
    const q = clamp((prog - mix.F) / Math.max(1, mix.E - mix.F), 0, 1);
    if (q > 0) { mix.fading = true; setVol(mix.base * (1 - 0.85 * q * q) * duckK()); }

    const lead = entryOf() > 0 ? 30 : Math.min(lat.next, 400);
    const d = getDur();
    if (prog >= mix.E - lead || (d > 0 && prog > d - 1200)) doSwitch(now, prog);
  }

  const quiet = () => Math.max(0.005, mix.base * 0.03);
  function aimAtNext() {
    const known = nextPrep.uri === curUri || nextPrep.uri === mix.next.uri;
    mix.entry = known ? entryOf() : 0;
    mix.beatMs = known ? nextPrep.beatMs : 500;
  }

  function doSwitch(now, prog) {
    mix.state = "switching";
    mix.switchAt = now;
    mix.one = now + (mix.E - prog);
    mix.report.ausstieg = Math.round(prog);
    mix.report.ziel = Math.round(mix.E);
    setVol(quiet(), true);
    try { Spicetify.Player.next(); } catch (e) { log("next() failed", e); finishMix("next() failed"); }
  }

  function handleArrival() {
    const now = performance.now();
    if (mix.state === "switching") {
      const took = now - mix.switchAt;
      mix.report.weiterMs = Math.round(took);
      lat.next = lerp(lat.next, clamp(took, 50, 900), 0.4);
    } else { mix.one = now; setVol(quiet(), true); }
    aimAtNext();
    if (curUri !== mix.next.uri) mix.entry = 0;
    newCover(700);
    Object.assign(mix, { state: "entering", at: now, from: null, seekAt: 0, tries: 0, stopped: 0 });
    djMode = "groove";
  }

  function tickEntering(now, playing, prog) {
    const since = now - mix.at;
    if (since > 8000) return finishMix("took too long");
    if (!playing) {
      mix.stopped = mix.stopped || now;
      if (now - mix.stopped > 800) finishMix("Pause");
      return;
    }
    mix.stopped = 0;
    if (mix.from === null) {
      const loading = buffering() && since < 1500;
      const go = (to) => { mix.from = prog; mix.to = to; };
      if (!mix.entry) { if (!loading) go(prog + mix.beatMs * 2); return; }
      if (mix.seekAt && prog > mix.target - 100 && !loading) {
        const took = now - mix.seekAt - (prog - mix.target);
        lat.seek = lerp(lat.seek, clamp(took, 20, 700), 0.4);
        mix.report.spulMs = Math.round(took);
        return go(Math.max(mix.entry, prog + mix.beatMs));
      }
      if (since > 3000) { mix.entry = 0; return; }
      if (!loading && now - mix.seekAt > 600) {
        let one = mix.one;
        while (one - now < lat.seek + 400) one += mix.bar;
        mix.target = Math.max(0, Math.round(mix.entry - (one - now - lat.seek)));
        if (mix.target < prog + 150) return go(Math.max(mix.entry, prog + mix.beatMs));
        mix.seekAt = now;
        mix.tries++;
        try { Spicetify.Player.seek(mix.target); } catch (_) {}
      }
      return;
    }
    const q = clamp((prog - mix.from) / Math.max(1, mix.to - mix.from), 0, 1);
    setVol(mix.base * (0.3 + 0.7 * Math.sin(q * Math.PI / 2)) * duckK());
    if (q < 1) return;
    const beat = (((now - mix.one - (prog - mix.to)) % mix.bar) + mix.bar) % mix.bar;
    if (mix.entry && mix.to === mix.entry && mix.report.ziel) mix.report.nebenTakt = Math.round(Math.min(beat, mix.bar - beat));
    finishMix();
    dropFx(true);
  }

  let settle = null;
  function finishMix(why) {
    const { base, report, entry, tries } = mix;
    if (mix.arrivedAt) mix = { state: "show", quick: true, p: 0, p0: mix.p0, arrivedAt: mix.arrivedAt, len: mix.len, then: mix.then };
    else { wipeBack(); mix = { state: "idle" }; }
    djMode = "groove";
    try { localStorage.setItem(LAT_KEY, JSON.stringify(lat)); } catch (_) {}
    if (!base) return;
    setVol(base * duckK(), true);
    settle = { base, tries: 0, at: performance.now(), seen: -1, report: { ...report, einstieg: entry || 0, spulVersuche: tries || 0, ende: why || "clean" } };
  }
  function reportMix(v) {
    if (settle.report) protocol({ ...settle.report, lautNachher: v });
    if (settle.note) settle.note.lautNachher = v;
  }
  function tickSettle(now) {
    if (now - settle.at < 450) return;
    const v = getVol();

    const user = settle.tries > 0 && Math.abs(v - settle.seen) > 0.02;
    if (Math.abs(v - settle.base) < 0.02 || user || settle.tries >= 4) {
      try { localStorage.removeItem(RESTORE_KEY); } catch (_) {}
      reportMix(v);
      settle = null;
      return;
    }
    settle.seen = v;
    settle.tries++;
    settle.at = now;
    setVol(settle.base, true);
  }

  const LOG_KEY = "live-dj-log";
  let mixLog = [];
  try { const j = JSON.parse(localStorage.getItem(LOG_KEY) || "[]"); mixLog = Array.isArray(j) ? j.slice(-20) : []; } catch (_) {}
  const errors = [];

  let swap = null, swaps = [];
  const took = (name, f) => { const t = performance.now(); try { return f(); } finally { if (swap) swap.steps[name] = (swap.steps[name] || 0) + performance.now() - t; } };
  function swapFrame(now, gapMs, cost) {
    if (now - swap.at < 3000) { swap.max = Math.max(swap.max, gapMs); swap.cost = Math.max(swap.cost, cost); if (gapMs > 34) swap.slow++; return; }
    const top = Object.entries(swap.steps).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${v.toFixed(1)} ms`);
    swaps = [...swaps, { laengsteBildpauseMs: Math.round(swap.max), langsameBilder: swap.slow, teuerstesBildMs: +swap.cost.toFixed(1), blockadeMs: Math.round(swap.long), schritte: top }].slice(-8);
    swap = null;
  }
  try { new PerformanceObserver((l) => { if (swap) for (const e of l.getEntries()) swap.long = Math.max(swap.long, e.duration); }).observe({ type: "longtask" }); } catch (_) {}
  window.addEventListener("error", (e) => { if (/liveDJ/.test(e.filename || "")) errors.push(`${e.message} (line ${e.lineno})`); });
  function protocol(m) {
    mixLog = [...mixLog, { zeit: new Date().toLocaleString("en-US"), ...m, szene: scene, fps: Math.round(fps), qualitaet: quality }].slice(-20);
    try { localStorage.setItem(LOG_KEY, JSON.stringify(mixLog)); } catch (_) {}
    log("Übergang fertig", m);
    syncFade();
  }
  const pct = (v) => Math.round(v * 100) + " %";
  function lastMixText() {
    const m = mixLog[mixLog.length - 1];
    if (!m) return "No transition recorded yet.";
    return `Last transition: ${m.ende}, volume ${pct(m.lautVorher)} → ${pct(m.lautNachher)}${m.nebenTakt == null ? "" : `, ${m.nebenTakt} ms off the beat`}.`;
  }

  function abortMix(why) {
    log("Übergang abgebrochen:", why);
    if (plan) plan.used = false;
    finishMix(why);
  }

  let xfade = { on: null, auto: null, ms: 8000 };
  async function readXfade() {
    try {
      const p = Spicetify.Platform.SettingsAPI.playback;
      const on = !!(await p.audioCrossfade.getValue());
      const auto = await p.autoMix?.getValue().catch(() => null);
      xfade = { on, auto: auto == null ? null : !!auto, ms: clamp(Number(await p.audioCrossfadeMs.getValue()) || 5000, 1500, 12000) };
    } catch (_) { xfade = { on: null, auto: null, ms: 8000 }; }
    syncFade();
  }
  const showMs = () => (xfade.on === false ? 4000 : xfade.ms);
  const spotifyFades = () => S.autoMix && S.fadeMode === "spotify";
  function fadeHint() {
    const where = " (Settings > Playback)";
    if (S.fadeMode === "dj") {
      if (xfade.on === false && xfade.auto === false) return "All good: “Crossfade songs” and “Automix” are off in Spotify.";
      const bad = [xfade.on !== false && "“Crossfade songs”", xfade.auto !== false && "“Automix”"].filter(Boolean).join(" and ");
      return `Please turn off in Spotify${where}: ${bad}.`;
    }
    if (xfade.on === null) return `Please turn on “Crossfade songs” in Spotify${where}.`;
    return xfade.on ? `All good: Spotify crossfades for ${Math.round(xfade.ms / 1000)} seconds.` : `“Crossfade songs” is off in Spotify. Please turn it on${where}.`;
  }

  let back = null;
  function visP() {
    const now = performance.now();
    if (mix.arrivedAt) return clamp(mix.p0 + (now - mix.arrivedAt) / mix.len, 0, 1);
    const p = mix.state === "mixing" || mix.state === "show" ? mix.p : mix.state === "switching" ? 1 : 0;
    return back ? Math.max(p, clamp(back.p - (now - back.at) / 400, 0, 1)) : p;
  }
  function wipeBack() { back = { p: visP(), at: performance.now() }; }

  function newCover(len) {
    const p = visP(), cover = coverOf(curItem());
    const busy = p > 0.02 && decks[1 - activeDeck].uri !== curUri;
    if (!busy) setDeck(1 - activeDeck, cover, curUri);
    Object.assign(mix, { then: busy ? { cover, uri: curUri } : null, p0: p, arrivedAt: performance.now(), len: busy ? 300 : len });
    back = null;
  }

  function landCover() {
    const t = mix.then;
    activeDeck = 1 - activeDeck;
    commitFx();
    Object.assign(mix, { arrivedAt: 0, p: 0, then: null });
    if (!t || t.uri === decks[activeDeck].uri) return true;
    beginWipe();
    setDeck(1 - activeDeck, t.cover, t.uri);
    Object.assign(mix, { arrivedAt: performance.now(), p0: 0, len: 900 });
    return false;
  }

  let showBlocked = false, lastLeft = Infinity;
  function startShow(len, quick) {
    if (visP() === 0) beginWipe();
    mix = { state: "show", p: 0, len, quick, arrivedAt: 0, p0: 0, fullAt: 0 };
    djMode = "mix";
  }
  function endShow(drop) {
    wipeBack();
    mix = { state: "idle" };
    djMode = "groove";
    if (drop) dropFx(true);
  }
  function tickShow(now, playing, prog, jumped) {
    const left = getDur() - prog, len = mix.len || showMs();
    if (mix.arrivedAt) return;
    if (mix.state === "show") {
      if ((!playing && left > 600) || (jumped && left > len + 500)) return endShow(false);
      mix.p = Math.max(mix.p, clamp(1 - left / len, 0, 1));
      if (mix.p >= 0.999) {
        mix.fullAt = mix.fullAt || now;
        if (now - mix.fullAt > 4000) { showBlocked = true; endShow(false); }
      }
    } else if (playing && !showBlocked && spotifyFades() && getDur() > len * 2 && left < len + 8000) {
      if (djMode !== "cue" && eligible() && prepareNext()) djMode = "cue";
      if (left <= len && left > 0 && djMode === "cue") startShow(len, false);
    } else if (djMode === "cue" && !plan?.cued) djMode = "groove";
  }

  let lastTickProg = 0, lastTickAt = performance.now(), sameAt = performance.now();

  function tick() {
    try { tickSafe(); } catch (e) {
      log("Fehler im Takt:", e?.message || e);
      try { if (mix.state !== "idle") finishMix("error"); if (talking) endTalk("error"); } catch (_) {}
    }
  }
  function tickSafe() {
    const now = performance.now();
    tickTalk(now);
    if (settle && !duck) tickSettle(now);
    if (mix.arrivedAt && visP() >= 1 && landCover() && mix.state === "show") endShow(!mix.quick && isPlaying());

    const uri = curItem()?.uri || null;
    if (uri === curUri) sameAt = now;
    else if (mix.state === "show" || mix.state === "idle") {
      if (uri && now - sameAt > 500) onSongChange();
      return;
    }
    const playing = isPlaying();
    const prog = getProg();
    const expected = lastTickProg + (playing ? now - lastTickAt : 0);
    const jumped = Math.abs(prog - expected) > 2500;
    lastTickProg = prog;
    lastTickAt = now;
    lastLeft = getDur() - prog;
    if (mix.state === "show" || (mix.state === "idle" && S.fadeMode === "spotify")) return tickShow(now, playing, prog, jumped);

    if (mix.state === "mixing") {
      if (!playing) return abortMix("Pause");
      if (jumped) return abortMix("seek");
      tickMixing(now, prog);
    } else if (mix.state === "switching") {
      if (now - mix.switchAt > 4000) finishMix("no song change detected");
    } else if (mix.state === "entering") {
      tickEntering(now, playing, prog);
    } else if (plan && !plan.used && playing && S.autoMix && !jumped) {
      if (prog < plan.cue - 500) plan.cued = false;
      if (prog >= plan.cue && prog < plan.E && !plan.cued) {
        plan.cued = true;
        if (prepareNext()) djMode = "cue";
      }
      if (djMode === "cue" && (!plan.cued || prog >= plan.E)) djMode = "groove";
      if (prog >= plan.M && prog < plan.E - 1000) startMix({ ...plan, M: Math.max(plan.M, prog - 50), F: Math.max(plan.F, prog - 50) });
    } else if (djMode === "cue" && playing && !jumped) djMode = "groove";
  }

  function mixNow() {
    if (mix.state !== "idle") return notify("I'm already mixing!");
    if (!curInfo) return notify("No beat data for this song", true);
    if (!nextTrack()) return notify("No next song in the queue", true);
    const t = getProg();
    const i = locate(curInfo.bars, t) + 1;
    const iE = Math.min(curInfo.bars.length - 1, i + 4);
    let E = curInfo.bars[iE];
    const d = getDur() || curInfo.dur;
    const bar = curInfo.beatMs * 4;
    if (!(E > t + 2000) || E > d - 1500) E = Math.min(d - 1500, t + 8000);
    if (!startMix({ M: t, F: Math.max(t, E - bar), E, bar })) notify("Can't mix right now", true);
  }

  async function onSongChange() {
    const item = curItem();
    const prevUri = curUri;

    if (prevUri && item?.uri === prevUri && mix.state !== "switching") return;
    const tok = ++token;
    swap = swap || { at: performance.now(), max: 0, cost: 0, slow: 0, long: 0, steps: {} };
    const h0 = performance.now();
    endTalk("song change");
    lastUri = prevUri; vocals = "wait";
    curUri = item?.uri || null;

    hypeUntil = jumpsLeft = sparkUntil = 0;
    dr.test = null;
    infoDone = false;
    flying.length = 0; lastWord = "";
    frozenT = getProg();
    curInfo = null;
    plan = null;
    LY = null;
    showBlocked = false;
    const now = performance.now();

    if (mix.state === "mixing") {

      if (curUri && curUri === mix.next?.uri) {
        handleArrival();
      } else abortMix("different song");
    } else if (mix.state === "switching") handleArrival();
    else if (mix.state === "entering") {
      Object.assign(mix, { at: now, from: null, entry: 0 });
      if (!mix.arrivedAt) beginWipe();
      newCover(1200);
    } else if (mix.state === "show") newCover(mix.len);
    if (mix.state === "idle" && prevUri) {

      const full = spotifyFades() && xfade.on !== false && Math.abs(lastLeft - showMs()) < 1500;
      startShow(full ? showMs() : 1200, !full);
      newCover(mix.len);
    }
    lastLeft = Infinity;
    lastTickProg = getProg();
    lastTickAt = now;

    if (!mix.arrivedAt) setDeck(activeDeck, coverOf(item), curUri);
    nextTitle = "";
    readXfade();
    loadLyrics(tok, item);

    if (swap) swap.steps["Switch itself"] = (swap.steps["Switch itself"] || 0) + performance.now() - h0;
    const info = await getInfo(curUri);
    if (tok !== token) return;
    curInfo = info;
    infoDone = true;
    beatIdx = -2;
    took("Scene and plan", () => { pickScene(); replan(); });

    const nt = nextTrack();
    if (nt) setTimeout(() => calm(2000).then(() => { if (tok === token) took("Prefetch", () => { getInfo(nt.uri); visOf(nt.cover, nt.uri); lyricsFor(nt.item); }); }), 4000);
    if (!info && curUri?.startsWith("spotify:track:")) setStatus("No beat data – dancing by feel", true);
    else if (info) setStatus(`${Math.round(info.tempo)} BPM · ${info.bars.length} bars`);
    else setStatus("Not a music track");
  }

  const normLine = (s) => s.toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/[^\p{L}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ").trim();
  const cleanTitle = (t) => t
    .replace(/\s*[-–]\s*(\d{4}\s*)?(remaster|live|radio edit|single|mono|stereo|version|edit|remix|acoustic|bonus).*$/i, "")
    .replace(/\s*[([](feat\.?|ft\.?|with)\s[^)\]]*[)\]]/gi, "")
    .trim();

  const lrcTime = (mm, ss) => (Number(mm) * 60 + parseFloat(String(ss).replace(":", "."))) * 1000;
  function parseLRC(text) {
    const out = [];
    for (const raw of String(text).split(/\r?\n/)) {
      const tags = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
      if (!tags.length) continue;
      let body = raw.replace(/\[[^\]]*\]/g, "");

      let pieces = null;
      if (/<\d+:\d+(?:[.:]\d+)?>/.test(body)) {
        pieces = [];
        for (const m of body.matchAll(/<(\d+):(\d+(?:[.:]\d+)?)>([^<]*)/g)) if (m[3]) pieces.push({ t: lrcTime(m[1], m[2]), s: m[3] });
        body = body.replace(/<[^>]*>/g, "");
      }
      const lead = body.length - body.trimStart().length;
      const txt = body.trim();
      if (pieces && lead) {

        let cut = lead;
        for (const p of pieces) { const k = Math.min(cut, p.s.length - p.s.trimStart().length); p.s = p.s.slice(k); cut -= k; if (!cut) break; }
      }
      for (const m of tags) out.push({ t: lrcTime(m[1], m[2]), text: txt, pieces });
    }
    return out.sort((a, b) => a.t - b.t);
  }

  async function getJSON(url) {
    try {
      const r = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(8000) });
      return r.ok ? await r.json() : null;
    } catch (_) {}
    try { return await Spicetify.CosmosAsync.get(url); } catch (_) { return null; }
  }

  async function fetchLyrics(item, own) {
    const m = item.metadata || {};
    const id = String(item.uri || "").split(":")[2];

    if (id && Spicetify.CosmosAsync?.get) {
      try {
        const r = await Spicetify.CosmosAsync.get(
          `https://spclient.wg.spotify.com/color-lyrics/v2/track/${id}?format=json&vocalRemoval=false&market=from_token`);
        const L = r?.lyrics;
        if (L && L.syncType && L.syncType !== "UNSYNCED" && Array.isArray(L.lines)) {
          const lines = L.lines.map((l) => {
            const text = String(l.words || "").trim();
            let pieces = null;
            if (Array.isArray(l.syllables) && l.syllables.length) {
              let pos = 0;
              pieces = l.syllables.map((sy) => {
                const n = Number(sy.numChars) || 0, piece = { t: Number(sy.startTimeMs), s: text.slice(pos, pos + n) };
                pos += n;
                return piece;
              }).filter((p) => Number.isFinite(p.t) && p.s);
              if (!pieces.length) pieces = null;
            }
            return { t: Number(l.startTimeMs), text, pieces };
          }).filter((l) => Number.isFinite(l.t));
          if (lines.some((l) => l.text && l.text !== "♪")) return { lines, src: "SPOTIFY" };
        }
      } catch (_) {}
    }
    if (own) return null;

    const title = cleanTitle(m.title || item.name || "");
    const artist = String(m.artist_name || (item.artists || [])[0]?.name || "").split(/,\s*/)[0];
    if (!title) return null;
    const dur = Math.round((Number(m.duration) || getDur()) / 1000);
    const q = new URLSearchParams({ track_name: title, artist_name: artist });
    if (m.album_title) q.set("album_name", m.album_title);
    if (dur) q.set("duration", String(dur));
    let j = await getJSON("https://lrclib.net/api/get?" + q);
    if (!j?.syncedLyrics) {
      const s = await getJSON("https://lrclib.net/api/search?" + new URLSearchParams({ track_name: title, artist_name: artist }));

      if (Array.isArray(s)) j = s.filter((x) => x?.syncedLyrics && (!dur || Math.abs((x.duration || 0) - dur) <= 3))
        .sort((a, b) => Math.abs((a.duration || 0) - dur) - Math.abs((b.duration || 0) - dur))[0];
    }
    if (j?.syncedLyrics) return { lines: parseLRC(j.syncedLyrics), src: "LRCLIB" };
    if (j?.instrumental) return { lines: [], instrumental: true };
    return null;
  }

  function syllables(word) {
    const w = word.toLowerCase();
    if (/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(w)) return Math.max(1, [...w].length);
    const groups = w.match(/[aeiouyäöüáéíóúàèìòùâêîôûãõåæøœ]+/g);
    let n = groups ? groups.length : 1;
    if (n > 1 && /[^l]e$/.test(w) && /[a-z]/.test(w) && !/[äöü]/.test(w)) n--;
    return Math.max(1, n);
  }

  function timeWords(l, nextT, onsets) {
    const toks = [...l.text.matchAll(/\S+/g)];
    if (!toks.length) return [];
    const words = toks.map((m) => ({ i: m.index, t0: 0, t1: 0 }));
    const lineEnd = Math.max(l.t + 300, nextT - 80);

    if (l.pieces && l.pieces.length) {

      const charT = [];
      for (const p of l.pieces) for (const _ of p.s) charT.push(p.t);
      words.forEach((w) => { w.t0 = charT[w.i] ?? l.t; });
      for (let k = 0; k < words.length; k++) {
        const nx = words[k + 1];
        const len = toks[k][0].length;
        words[k].t1 = nx ? nx.t0 : Math.min(lineEnd, words[k].t0 + 250 + len * 90);
        if (words[k].t1 <= words[k].t0) words[k].t1 = words[k].t0 + 120;
      }
      return words;
    }

    const syl = toks.map((m) => syllables(m[0]));
    const pause = toks.map((m) => (/[,;:–-]$/.test(m[0]) ? 0.6 : /[.!?…]$/.test(m[0]) ? 0.9 : 0));
    const S = syl.reduce((a, b) => a + b, 0) + pause.reduce((a, b) => a + b, 0);
    const gap = lineEnd - l.t;
    let sing = gap * 0.9;
    const per = sing / S;
    if (per > 420) sing = S * 340 + 300;
    else if (per < 120) sing = gap;
    const unit = sing / S;
    let cum = 0;
    words.forEach((w, k) => {
      w.t0 = l.t + cum * unit;
      w.t1 = w.t0 + syl[k] * unit;
      cum += syl[k] + pause[k];
    });

    if (onsets && onsets.length) {
      let oi = 0;
      for (let k = 1; k < words.length; k++) {
        const t = words[k].t0;
        while (oi < onsets.length - 1 && onsets[oi + 1] <= t) oi++;
        let best = null;
        for (const o of [onsets[oi], onsets[oi + 1]]) if (o != null && Math.abs(o - t) <= 140 && (best == null || Math.abs(o - t) < Math.abs(best - t))) best = o;
        if (best != null && best > words[k - 1].t0 + 70 && best < lineEnd - 60) {
          const d = best - t;
          for (let j = k; j < words.length; j++) { words[j].t0 += d; words[j].t1 += d; }
        }
      }
    }
    for (let k = 0; k < words.length; k++) {
      words[k].t0 = Math.min(words[k].t0, lineEnd - 80);
      const nx = words[k + 1];
      if (nx) words[k].t1 = Math.min(words[k].t1, Math.min(nx.t0, lineEnd - 80));
      words[k].t1 = Math.min(Math.max(words[k].t1, words[k].t0 + 90), lineEnd + 400);
    }
    return words;
  }

  const toks = (n) => n.split(" ").filter(Boolean);
  function lineSim(a, b) {
    if (a.n === b.n) return 1;
    const A = new Set(toks(a.n)), B = new Set(toks(b.n));
    if (!A.size || !B.size) return 0;
    let inter = 0;
    A.forEach((x) => { if (B.has(x)) inter++; });
    return (2 * inter) / (A.size + B.size);
  }
  function lineLoudness(l, segs) {
    let sum = 0, n = 0;
    for (const sg of segs) {
      const t = sg.start * 1000;
      if (t < l.t) continue;
      if (t > l.e) break;
      sum += sg.loudness_max; n++;
    }
    return n ? sum / n : null;
  }
  function detectChorus(lines, data, item) {
    const N = lines.length;
    if (N < 5) return [];

    const cid = [], reps = [];
    for (const l of lines) {
      let g = reps.findIndex((r) => lineSim(r, l) >= 0.7);
      if (g < 0) { g = reps.length; reps.push(l); }
      cid.push(g);
    }
    const gapOK = (k) => k === 0 || lines[k].t - lines[k - 1].e < 9000;

    const runCache = new Map();
    function run(i, j) {
      const key = i * 1000 + j;
      if (runCache.has(key)) return runCache.get(key);
      let k = 0, miss = 0;
      while (i + k < j && j + k < N) {
        if (k > 0 && (!gapOK(i + k) || !gapOK(j + k))) break;
        if (cid[i + k] === cid[j + k]) { k++; continue; }
        if (miss === 0 && k >= 2 && i + k + 1 < j && j + k + 1 < N && cid[i + k + 1] === cid[j + k + 1]) { miss++; k++; continue; }
        break;
      }
      runCache.set(key, k);
      return k;
    }

    const titleN = normLine(cleanTitle(item?.metadata?.title || item?.name || ""));
    const hasTitle = (l) => titleN.length >= 3 && (` ${l.n} `).includes(` ${titleN} `);

    let best = null;
    for (let i = 0; i < N; i++) {
      let maxK = 0;
      for (let j = i + 1; j < N; j++) maxK = Math.max(maxK, run(i, j));
      for (let k = 2; k <= Math.min(maxK, 12); k++) {
        let occ = 1;
        for (let j = i + k; j < N; j++) if (run(i, j) >= Math.ceil(k * 0.75)) { occ++; j += k - 1; }
        if (occ < 2) continue;

        if (lines.slice(0, i).some((_, h) => run(h, i) >= k)) continue;
        let score = k * Math.pow(occ, 1.4);
        const block = lines.slice(i, i + k);
        if (block.some(hasTitle)) score *= 1.6;
        if (block.every((l) => toks(l.n).length <= 2)) score *= 0.5;
        if (!best || score > best.score) best = { i, k, occ, score };
      }
    }
    if (!best) return [];

    const segs = (data?.segments || []).filter((sg) => Number.isFinite(sg?.start) && Number.isFinite(sg?.loudness_max));
    let tmpl = cid.slice(best.i, best.i + best.k);
    if (segs.length && tmpl.length >= 3) {
      const starts = [best.i];
      for (let j = best.i + best.k; j < N; j++) if (run(best.i, j) >= Math.ceil(best.k * 0.75)) { starts.push(j); j += best.k - 1; }
      const loud = tmpl.map((_, k) => {
        const v = starts.map((st) => lines[st + k] && lineLoudness(lines[st + k], segs)).filter((x) => x != null);
        return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
      });
      const valid = loud.filter((x) => x != null);
      if (valid.length >= 3) {
        const top = [...valid].sort((a, b) => b - a).slice(0, Math.ceil(valid.length / 2));
        const ref = top.reduce((a, b) => a + b, 0) / top.length;
        let cut = 0;
        while (cut < tmpl.length - 2 && loud[cut] != null && loud[cut] < ref - 2.5) cut++;
        if (cut) { tmpl = tmpl.slice(cut); best.i += cut; best.k -= cut; }
      }
    }

    const minRun = Math.max(2, Math.ceil(best.k * 0.5));
    const marked = new Array(N).fill(false);
    const mark = (st, len) => { for (let k = 0; k < len && st + k < N; k++) marked[st + k] = true; };
    mark(best.i, best.k);
    for (let j = 0; j < N; j++) {
      if (j >= best.i && j < best.i + best.k) continue;

      for (let off = 0; off < best.k; off++) {
        let k = 0;
        while (off + k < best.k && j + k < N && cid[j + k] === tmpl[off + k] && (k === 0 || gapOK(j + k))) k++;
        if (k >= minRun || (off === 0 && k >= 2)) { mark(j, k); break; }
      }
    }

    const blocks = [];
    for (let k = 0; k < N; k++) {
      if (!marked[k]) continue;
      const last = blocks[blocks.length - 1];
      if (last && last.to === k - 1 && gapOK(k)) { last.to = k; last.e = lines[k].e; }
      else blocks.push({ from: k, to: k, s: lines[k].t, e: lines[k].e });
    }
    log(`Refrain: ${best.k} Zeilen, ${blocks.length}x im Song`);
    return blocks.map((b) => ({ s: b.s, e: b.e }));
  }

  function buildLyrics(raw, data, item, dur = 0) {
    const sections = data?.sections;
    const onsets = (data?.segments || [])
      .filter((sg) => Number.isFinite(sg?.start) && (sg.confidence ?? 1) > 0.25 && (sg.loudness_max - (sg.loudness_start ?? sg.loudness_max)) >= 4)
      .map((sg) => sg.start * 1000);
    const durMs = dur || getDur();
    const all = raw.lines.map((l) => ({ t: l.t, text: l.text === "♪" ? "" : l.text, pieces: l.text === "♪" ? null : l.pieces }));
    for (let i = 0; i < all.length; i++) {
      const nx = all[i + 1];
      let e = nx ? nx.t : all[i].t + 5000;
      if (all[i].text) e = Math.min(e, all[i].t + 1500 + all[i].text.length * 160);
      if (durMs) e = Math.min(e, durMs);
      all[i].e = Math.max(all[i].t + 400, e);
      all[i].n = normLine(all[i].text);
      all[i].chorus = false;
      all[i].words = all[i].text ? timeWords(all[i], nx ? nx.t : all[i].t + 6000, onsets) : [];
      if (all[i].words.length) all[i].e = Math.max(all[i].e, all[i].words[all[i].words.length - 1].t1);
      all[i].exact = !!(all[i].pieces && all[i].pieces.length);
    }
    const lines = all.filter((l) => l.text);
    let blocks = detectChorus(lines, data, item);

    if (!blocks.length && Array.isArray(sections) && sections.length > 2) {
      const loud = Math.max(...sections.map((s) => s.loudness ?? -60));
      blocks = sections.filter((s) => (s.loudness ?? -60) >= loud - 1.5 && s.duration >= 8)
        .map((s) => ({ s: s.start * 1000, e: (s.start + s.duration) * 1000 }))
        .filter((b) => lines.some((l) => l.t >= b.s && l.t < b.e));
    }
    blocks.sort((a, b) => a.s - b.s);
    const merged = [];
    for (const b of blocks) {
      const last = merged[merged.length - 1];
      if (last && b.s - last.e < 2500) last.e = Math.max(last.e, b.e);
      else merged.push({ ...b });
    }
    lines.forEach((l) => { l.chorus = merged.some((b) => l.t >= b.s - 50 && l.t < b.e); });
    return { lines, blocks: merged, src: raw.src };
  }

  let LY = null;

  const lyCache = new Map();
  function lyricsFor(item) {
    const uri = item?.uri || "", own = S.lyrics === "off", key = uri + (own ? "|eigene" : "");
    if (!lyCache.has(key)) {
      lyCache.set(key, (async () => {
        const raw = await fetchLyrics(item, own).catch((e) => { log("Lyrics:", e?.message || e); return null; });
        const info = await getInfo(uri);
        if (!raw?.lines.some((l) => l.text && l.text !== "♪")) {
          if (!raw?.instrumental) lyCache.delete(key);
          return { vocals: raw?.instrumental ? "none" : "unknown", L: null };
        }
        await calm();
        const L = took("Lyrics", () => buildLyrics(raw, info?.raw, item, Number(item?.metadata?.duration) || info?.dur || 0));
        const set = (l) => ({ l, t: l.map((x) => x.t) });
        L.sets = { all: set(L.lines), chorus: set(L.lines.filter((l) => l.chorus)) };
        return { vocals: "known", L };
      })());
      if (lyCache.size > 6) lyCache.delete(lyCache.keys().next().value);
    }
    return lyCache.get(key);
  }
  async function loadLyrics(tok, item) {
    const uri = item?.uri || "";
    if ((S.lyrics === "off" && S.talk === "off") || !uri.startsWith("spotify:track:")) return;
    const r = await lyricsFor(item);
    if (tok !== token) return;
    vocals = r.vocals;
    if (!r.L) return;
    const L = r.L;
    LY = L;
    if (mix.state === "idle" && !plan?.cued && !plan?.used) replan();
    log(`Lyrics von ${L.src}: ${L.lines.length} Zeilen, ${L.blocks.length} Refrain-Blöcke`);
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }
  function hueOfHex(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || "").trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    const [h, s] = rgbToHsl((v >> 16) & 255, (v >> 8) & 255, v & 255);
    return s < 0.12 ? null : h;
  }
  const FALLBACK_PAL = [0.78, 0.52, 0.92].map((h) => ({ h, s: 0.95, dl: 0 }));
  let PAL = FALLBACK_PAL;

  const col = (i, a = 1, l = 58) => {
    const c = PAL[i % 3];
    return `hsla(${Math.round(c.h * 360)},${Math.round(c.s * 100)}%,${Math.round(clamp(l + c.dl, 8, 96))}%,${a})`;
  };

  function coverPalette(cover) {
    const c = mk(32, 32), g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(cover, 0, 0, 32, 32);
    const px = g.getImageData(0, 0, 32, 32).data;
    const bins = Array.from({ length: 14 }, () => ({ w: 0, x: 0, y: 0, s: 0 }));
    let chroma = 0;
    for (let i = 0; i < px.length; i += 4) {
      const [h, s, l] = rgbToHsl(px[i], px[i + 1], px[i + 2]);
      const w = s * (1 - Math.abs(2 * l - 1));
      chroma += w;
      const b = bins[Math.floor(h * 14) % 14];
      b.w += w; b.s += s * w;
      b.x += Math.cos(h * Math.PI * 2) * w; b.y += Math.sin(h * Math.PI * 2) * w;
    }
    if (chroma / 1024 < 0.06) return [12, 28, -4].map((dl) => ({ h: 0, s: 0, dl }));
    const out = [];
    for (const b of bins.filter((x) => x.w > chroma * 0.03).sort((x, y) => y.w - x.w)) {
      const h = (Math.atan2(b.y, b.x) / (Math.PI * 2) + 1) % 1;
      if (out.every((o) => hueDist(o.h, h) > 0.07)) out.push({ h, s: clamp(b.s / b.w, 0.45, 0.95), dl: 0 });
      if (out.length === 3) break;
    }
    while (out.length < 3) out.push({ ...out[0], dl: out.length === 1 ? 20 : -14 });
    return out;
  }
  const hueDist = (a, b) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));

  async function extractorPalette(uri) {
    let hs = [];
    try {
      const pal = uri && (await Spicetify.colorExtractor(uri));
      if (pal) hs = [pal.VIBRANT, pal.LIGHT_VIBRANT, pal.PROMINENT, pal.DARK_VIBRANT, pal.DESATURATED].map(hueOfHex).filter((h) => h !== null);
    } catch (_) {}
    const out = [];
    for (const h of hs) if (!out.some((o) => hueDist(o, h) < 0.06)) out.push(h);
    if (out.length === 1) out.push((out[0] + 0.33) % 1, (out[0] + 0.66) % 1);
    if (out.length === 2) out.push((out[0] + out[1]) / 2 + 0.5);
    return out.length >= 3 ? out.slice(0, 3).map((h) => ({ h: h % 1, s: 0.95, dl: 0 })) : FALLBACK_PAL;
  }

  const palRgb = (c) => [0, 8, 4].map((n) => {
    const k = (n + c.h * 12) % 12, l = 0.58;
    return l - c.s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  });

  function mixCol(a, b, t) {
    if (t <= 0) return a;
    if (t >= 1) return b;
    const A = palRgb(a), B = palRgb(b);
    const [h, s, l] = rgbToHsl(...A.map((v, i) => lerp(v, B[i], t) * 255));
    return { h, s, dl: lerp(a.dl, b.dl, t) + (l - 0.58) * 100 };
  }

  function rolePal(pal, tt) {
    const r = tt / 8, ri = Math.floor(r), rf = smooth(clamp((r % 1 - 0.6) / 0.4, 0, 1));
    return [0, 1, 2].map((i) => mixCol(pal[(i + ri) % 3], pal[(i + ri + 1) % 3], rf));
  }

  const W = 480, H = 300;
  const DECK = [{ x: 172, y: 197 }, { x: 308, y: 197 }];
  const HEADS = [36, 110, 185, 295, 370, 444];
  const SHOULDER = [{ x: 225, y: 129 }, { x: 255, y: 129 }];
  const UPPER = 44, FORE = 42;
  const WALL = { x: 24, y: 12, w: 432, h: 148 };

  const style = document.createElement("style");
  style.id = "dj-style";
  style.textContent = `
    #dj-stage { --dj-glow: hsl(280,90%,60%); position: fixed; bottom: 104px; z-index: 2147483640;
      border-radius: 14px; overflow: hidden; background: #000; border: 1px solid rgba(255,255,255,.08);
      box-shadow: 0 14px 44px rgba(0,0,0,.6), 0 0 26px -8px var(--dj-glow); cursor: pointer; user-select: none; }
    #dj-stage.right { right: 18px; } #dj-stage.left { left: 18px; }
    #dj-stage.small { width: 300px; height: 188px; }
    #dj-stage.medium { width: 420px; height: 263px; }
    #dj-stage.large { width: 560px; height: 350px; }
    #dj-stage.hidden { display: none; }
    #dj-stage.club { inset: 0 !important; width: 100vw !important; height: 100vh !important; border-radius: 0; border: 0; z-index: 2147483645; }
    #dj-stage canvas { width: 100%; height: 100%; display: block; }
    #dj-stage.club:not(.awake) { cursor: none; }
    .dj-bar { position: absolute; left: 50%; bottom: 8px; transform: translate(-50%, 6px); display: flex; align-items: center; gap: 1px; padding: 3px 5px;
      border-radius: 999px; background: rgba(14,14,18,.72); border: 1px solid rgba(255,255,255,.09); opacity: 0; visibility: hidden; pointer-events: none; cursor: default;
      transition: opacity .25s, transform .25s, visibility .25s; }
    .awake > .dj-bar, .dj-bar:focus-within { opacity: 1; visibility: visible; transform: translate(-50%, 0); pointer-events: auto; }
    .dj-bar button { width: 27px; height: 27px; margin: 0; padding: 0; border: 0; border-radius: 50%; background: none; color: #d6d6de; cursor: pointer; display: grid; place-items: center; }
    .dj-bar button:hover { background: rgba(255,255,255,.13); color: #fff; }
    .dj-bar button:focus-visible { outline: 2px solid #9a8cff; outline-offset: -2px; }
    .dj-bar button.on { color: #b5aaff; }
    .dj-bar button.off { color: #77777f; }
    .dj-bar svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
    .dj-bar i { width: 1px; height: 15px; margin: 0 3px; background: rgba(255,255,255,.15); }
    .dj-tip { position: absolute; left: 50%; bottom: 47px; transform: translateX(-50%); padding: 3px 10px; border-radius: 999px; background: rgba(14,14,18,.8); color: #eee;
      font: 600 11px/1.4 var(--font-family, system-ui, sans-serif); white-space: nowrap; opacity: 0; transition: opacity .2s; pointer-events: none; }
    .dj-tip.show { opacity: 1; }
    .small > .dj-bar button { width: 23px; } 
    .club > .dj-bar { bottom: 22px; padding: 5px 9px; gap: 3px; }
    .club > .dj-bar button { width: 38px; height: 38px; } .club > .dj-bar svg { width: 20px; height: 20px; } .club > .dj-bar i { height: 20px; margin: 0 5px; }
    .club > .dj-tip { bottom: 82px; font-size: 14px; padding: 5px 14px; }

    #dj-panel { position: fixed; right: 24px; bottom: 110px; width: 310px; max-height: 74vh; overflow: auto;
      z-index: 2147483647; display: none; background: rgba(16,16,20,.95); backdrop-filter: blur(14px);
      border: 1px solid rgba(255,255,255,.08); border-radius: 14px; padding: 14px 16px; color: #eee;
      font: 13px/1.4 var(--font-family, system-ui, sans-serif); box-shadow: 0 14px 44px rgba(0,0,0,.65); }
    #dj-panel.open { display: block; }
    #dj-panel * { box-sizing: border-box; }
    .dj-head { display: flex; align-items: center; gap: 8px; font-size: 15px; margin-bottom: 4px; }
    .dj-x { margin-left: auto; background: none; border: 0; color: #999; cursor: pointer; font-size: 15px; }
    .dj-x:hover { color: #fff; }
    .dj-status { font-size: 12px; color: #9a9a9a; margin-bottom: 6px; min-height: 17px; }
    .dj-status.err { color: #ff8a7a; }
    .dj-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 9px 0; cursor: pointer; }
    .dj-row[hidden] { display: none; }
    .dj-col { flex-direction: column; align-items: stretch; gap: 4px; }
    .dj-col > span { display: flex; justify-content: space-between; }
    .dj-each { margin-left: 12px; font-size: 12px; }
    .dj-row em { font-style: normal; color: #b9b9ff; font-variant-numeric: tabular-nums; }
    .dj-sec { font-size: 11px; text-transform: uppercase; letter-spacing: .08em; color: #777; margin-top: 12px; }
    #dj-panel select { background: #26262c; color: #eee; border: 1px solid #3a3a42; border-radius: 6px; padding: 4px 6px; font: inherit; cursor: pointer; }
    #dj-panel input[type=range] { width: 100%; accent-color: #9a8cff; cursor: pointer; }
    #dj-panel input[type=checkbox] { accent-color: #9a8cff; width: 18px; height: 18px; cursor: pointer; }
    .dj-last { margin-top: 12px; }
    .dj-sub { font-size: 11px; color: #777; }
    .dj-btns { display: flex; gap: 8px; margin-top: 14px; }
    .dj-btns button { flex: 1; padding: 8px; border-radius: 999px; border: 0; cursor: pointer; font: inherit; font-weight: 700; }
    .dj-btns [data-a=mix] { background: #9a8cff; color: #000; }
    .dj-btns [data-a=club], .dj-btns [data-a=drop], .dj-btns [data-a=say], .dj-btns [data-a=reset], .dj-btns [data-a=log] { background: #26262c; color: #ddd; }
    .dj-hint { font-size: 11px; color: #666; margin-top: 10px; text-align: center; }
    #dj-fab { position: fixed; left: 16px; bottom: 146px; width: 36px; height: 36px; border-radius: 50%; border: 0;
      background: #9a8cff; color: #000; z-index: 2147483647; cursor: pointer; display: grid; place-items: center; }
  `;
  document.head.appendChild(style);
  document.getElementById("dj-stage")?.remove();

  const stage = document.createElement("div");
  stage.id = "dj-stage";
  const cv = document.createElement("canvas");
  stage.appendChild(cv);
  document.body.appendChild(stage);
  const ctx = cv.getContext("2d", { alpha: false });

  let club = false;
  let scale = 1, offX = 0, offY = 0;
  let awake = false, sleepTimer = 0, barHover = false;
  function applyLayout() {
    stage.className = awake ? "awake" : "";
    stage.classList.add(S.size, S.corner);
    if (!S.show && !club) stage.classList.add("hidden");
    if (club) stage.classList.add("club");
    resize();
  }
  function setClub(on) { club = on; applyLayout(); }
  stage.addEventListener("dblclick", () => setClub(!club));

  function mk(w, h) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }
  function radialSprite(stops, size = 64) {
    const c = mk(size, size), g = c.getContext("2d");
    const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    stops.forEach(([o, s]) => gr.addColorStop(o, s));
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
    return c;
  }
  const SPR = {
    glow: radialSprite([[0, "rgba(255,255,255,1)"], [0.25, "rgba(255,255,255,.55)"], [1, "rgba(255,255,255,0)"]]),
    puff: radialSprite([[0, "rgba(240,246,255,.85)"], [0.55, "rgba(225,232,245,.35)"], [1, "rgba(220,230,240,0)"]]),
    flame: radialSprite([[0, "rgba(255,250,210,1)"], [0.3, "rgba(255,180,60,.9)"], [0.65, "rgba(255,80,10,.45)"], [1, "rgba(200,30,0,0)"]]),
    warm: radialSprite([[0, "rgba(255,246,220,1)"], [0.3, "rgba(255,220,160,.5)"], [1, "rgba(255,200,120,0)"]]),
  };

  let layerBg = null, layerTop = null, layerBoothTop = null, layerFront = null, layerGrid = null;

  function withLayer(draw) {
    const c = mk(W * scale, H * scale), g = c.getContext("2d");
    g.setTransform(scale, 0, 0, scale, 0, 0);
    draw(g);
    c.draw = draw;
    return c;
  }

  function buildLayers() {
    layerBg = withLayer((g) => {
      const gr = g.createRadialGradient(240, 100, 10, 240, 120, 330);
      gr.addColorStop(0, "#1b1428"); gr.addColorStop(1, "#030305");
      g.fillStyle = gr; g.fillRect(0, 0, W, H);

      g.strokeStyle = "rgba(255,255,255,.03)"; g.lineWidth = 1;
      for (let x = 0; x < W; x += 24) { g.beginPath(); g.moveTo(x, 12); g.lineTo(x, 190); g.stroke(); }

      g.fillStyle = "#050507"; g.fillRect(WALL.x - 3, WALL.y - 3, WALL.w + 6, WALL.h + 6);
    });

    layerTop = withLayer((g) => {
      g.fillStyle = "#1b1c22"; g.fillRect(0, 4, W, 6);
      g.strokeStyle = "#2e2f38"; g.beginPath();
      for (let i = 0; i < 40; i++) { g.moveTo(i * 12, 4); g.lineTo(i * 12 + 6, 10); g.lineTo(i * 12 + 12, 4); }
      g.stroke();
      for (const x of HEADS) {
        g.fillStyle = "#24252d"; g.fillRect(x - 7, 9, 14, 9);
        g.strokeStyle = "#3a3b46"; g.strokeRect(x - 6.5, 9.5, 13, 8);
      }
      if (S.winter) { snowCap(g, 0, 4, W, 3.4); icicles(g, 3, 10, W, 11); }

      g.strokeStyle = "#444"; g.beginPath(); g.moveTo(240, 10); g.lineTo(240, 16); g.stroke();
    });

    layerGrid = withLayer((g) => {
      g.strokeStyle = "rgba(0,0,0,.42)"; g.lineWidth = 0.7;
      g.beginPath();
      for (let x = WALL.x; x <= WALL.x + WALL.w; x += 3) { g.moveTo(x, WALL.y); g.lineTo(x, WALL.y + WALL.h); }
      for (let y = WALL.y; y <= WALL.y + WALL.h; y += 3) { g.moveTo(WALL.x, y); g.lineTo(WALL.x + WALL.w, y); }
      g.stroke();
    });

    layerBoothTop = withLayer((g) => {
      g.fillStyle = "#101117"; g.strokeStyle = "#22232c";
      g.beginPath(); g.moveTo(104, 187); g.lineTo(376, 187); g.lineTo(386, 206); g.lineTo(94, 206); g.closePath(); g.fill(); g.stroke();
      for (const d of DECK) {
        g.fillStyle = "#1a1b22"; g.strokeStyle = "#2c2e3a";
        g.beginPath(); g.moveTo(d.x - 38, 189); g.lineTo(d.x + 38, 189); g.lineTo(d.x + 42, 205); g.lineTo(d.x - 42, 205); g.closePath(); g.fill(); g.stroke();
        g.save(); g.translate(d.x, d.y); g.scale(1, 0.3);
        g.fillStyle = "#0b0b0e"; g.beginPath(); g.arc(0, 0, 31, 0, 7); g.fill();
        g.strokeStyle = "#3a3c48"; g.lineWidth = 2; g.stroke();
        g.restore();
      }
      g.fillStyle = "#1c1d25"; g.strokeStyle = "#2c2e3a"; g.lineWidth = 1;
      g.beginPath(); g.moveTo(216, 189); g.lineTo(264, 189); g.lineTo(266, 205); g.lineTo(214, 205); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = "#8f939e";
      for (const y of [192, 195.6, 199]) for (const x of [229, 251]) { g.beginPath(); g.ellipse(x, y, 2.3, 1.2, 0, 0, 7); g.fill(); }
      g.strokeStyle = "#05050a"; g.lineWidth = 1.6; g.beginPath(); g.moveTo(230, 202.6); g.lineTo(250, 202.6); g.stroke();
    });

    layerFront = withLayer((g) => {
      const gr = g.createLinearGradient(0, 206, 0, 290);
      gr.addColorStop(0, "#17181f"); gr.addColorStop(1, "#060608");
      g.fillStyle = gr; g.fillRect(94, 206, 292, 90);
      g.strokeStyle = "rgba(255,255,255,.04)";
      for (let x = 100; x < 386; x += 16) { g.beginPath(); g.moveTo(x, 212); g.lineTo(x, 290); g.stroke(); }
      if (S.winter) { snowCap(g, 92, 210, 296, 5); icicles(g, 96, 212, 288, 12); }
    });
  }

  function resize() {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = r.width * dpr, h = r.height * dpr;
    const maxPx = quality >= 2 ? (club ? 2.2e6 : 1.0e6) : quality === 1 ? (club ? 1.2e6 : 0.6e6) : (club ? 0.6e6 : 0.3e6);
    const k = Math.min(1, Math.sqrt(maxPx / (w * h)));
    w = Math.round(w * k); h = Math.round(h * k);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    scale = Math.min(w / W, h / H);
    offX = (w - W * scale) / 2;
    offY = (h - H * scale) / 2;
    buildLayers();
    art = treeTile = hatTile = null;
  }
  try { new ResizeObserver(() => resize()).observe(stage); } catch (_) { window.addEventListener("resize", resize); }

  const STYLES = ["short", "short", "bun", "cap", "long", "curly"];
  const crowd = [];
  function makeCrowd() {
    crowd.length = 0;
    const rows = [
      { n: 17, y: 256, s: 0.72, back: true },
      { n: 13, y: 280, s: 1.0, back: false },
    ];
    for (const row of rows) {
      for (let i = 0; i < row.n; i++) {
        const s = row.s * rnd(0.88, 1.12);
        crowd.push({
          x: (i + 0.5) * (W / row.n) + rnd(-8, 8),
          y: row.y + rnd(-4, 5),
          s, back: row.back,
          hair: STYLES[Math.floor(Math.random() * STYLES.length)],
          hat: i % 5 !== 2, ph: rnd(0, 0.2), amp: rnd(0.6, 1.4),
          jumper: Math.random() < 0.6, stick: Math.random() < 0.25,
          off: Math.floor(Math.random() * 4), len: [1, 2, 2, 4][Math.floor(Math.random() * 4)], half: Math.random() < 0.35,
          stickHue: Math.random(),
          mode: "down",
          hl: { x: -13, y: 24 }, hr: { x: 13, y: 24 },
        });
      }
    }
  }
  makeCrowd();

  function crowdModes(inten, hype, build) {
    for (const p of crowd) {
      if (!hype && ((barIdx + p.off) % p.len + p.len) % p.len) continue;
      const r = Math.random();
      if (hype) p.mode = r < 0.35 ? "up" : r < 0.55 ? "jump" : r < 0.78 ? "pump" : "wave";
      else if (build) p.mode = r < 0.55 ? "clap" : r < 0.8 ? "up" : "point";
      else if (inten > 0.7) p.mode = r < 0.2 ? "up" : r < 0.35 ? "pump" : r < 0.48 ? "wave" : r < 0.6 ? "jump" : r < 0.7 ? "heart" : r < 0.8 ? "point" : p.stick ? "stick" : "clap";
      else if (inten > 0.45) p.mode = r < 0.12 ? "pump" : r < 0.24 ? "wave" : r < 0.36 ? "clap" : r < 0.44 ? "point" : p.stick && r < 0.6 ? "stick" : r < 0.7 ? "phone" : "down";
      else p.mode = r < 0.2 ? "phone" : p.stick && r < 0.5 ? "stick" : r < 0.6 ? "heart" : "down";
    }
  }

  let hypeUntil = 0, hypeLen = 1, jumpAt = -1e9, jumpsLeft = 0;
  let strobeE = 0, blinderE = 0, laserBoost = 0, flameE = 0;
  const parts = [];
  const MAX_PARTS = 420;

  function addPart(p) { if (parts.length < MAX_PARTS * (quality >= 2 ? 1 : quality === 1 ? 0.55 : 0.25)) parts.push(p); }

  const dr = { up: 0, hush: 0, hit: 0, at: -1e9, age: 1e6, s: 1, test: null };
  function updateDrop(now, t, dt, playing) {
    let d = dr.test, at = now;
    if (d && now >= d.t) { d = dr.test = null; dropFx(true); }
    else if (!d && playing && mix.state === "idle") { at = t; d = dropsNow().find((x) => x.t > t); }
    const u = d ? clamp((at - d.from) / (d.hush - d.from), 0, 1) : 0, h = d ? clamp((at - d.hush) / 90, 0, 1) : 0;
    dr.up += (u * u * (d?.s ?? 1) - dr.up) * (1 - Math.exp(-dt * 10));
    dr.hush += (h - dr.hush) * (1 - Math.exp(-dt * 25));
    dr.age = (now - dr.at) / 1000;
    dr.hit = Math.exp(-dr.age / 0.4) * dr.s;
  }
  function testDrop() {
    const now = performance.now();
    if (dr.test) return;
    dr.test = { from: now, hush: now + 1700, t: now + 2200, s: 1 };
  }

  const hop = (late = 0) => { const q = (dr.age - late) * 1000 / (beatMs * 0.9); return q > 0 && q < 1 ? Math.sin(Math.PI * q) * dr.s : 0; };

  function boom(x, y, n = 30) {
    const c = Math.floor(rnd(0, 3)), v = rnd(62, 92);
    addPart({ k: "flash", x, y, size: 70, life: 0.4, t: 0 });
    for (let i = 0; i < n; i++) { const a = i / n * 6.283, q = v * (i % 3 ? 1 : 0.55); addPart({ k: "spark", c: i % 3 ? c : 3, drag: 1.7, x, y, vx: Math.cos(a) * q, vy: Math.sin(a) * q, life: rnd(0.9, 1.5), t: 0 }); }
  }

  function dropFx(big, s = 1) {
    const now = performance.now();
    Object.assign(dr, { up: 0, hush: 0, hit: 1, at: now, age: 0, s: big ? 1 : clamp(s, 0.5, 1) });
    hypeLen = beatMs * (big ? 8 : 6);
    hypeUntil = now + hypeLen;
    jumpsLeft = big ? 6 : 3;
    laserBoost = 1;
    if (S.strobe) strobeE = Math.max(strobeE, big ? 0.6 : 0.35);
    blinderE = 1;
    gesture = "handsup";
    crowdModes(1, true, false);
    figBar(true);
    camDrop();
    if (fxBars > 0 && visP() === 0 && S.wallFx === "auto") setFx(pickFx(2));

    if (scene === "club" || scene === "band" || scene === "roof") for (let i = 0; i < (big ? 80 : 50); i++) {
      addPart({ k: "conf", x: rnd(10, W - 10), y: rnd(-60, -5), vx: rnd(-15, 15), vy: rnd(30, 80), r: rnd(0, 6.3), vr: rnd(-6, 6), c: Math.floor(rnd(0, 3)), life: 9 });
    }
    if (scene === "walk") { for (const k of visibleLamps()) lampAt.set(k, now - 1000); boom(150, 62); boom(258, 44); boom(420, 88); }
    if (scene === "roof") { boom(66, 64); boom(414, 58); }
    if (scene === "beach") for (let i = 0; i < 30; i++) bits.push({ k: "oil", x: FIRE[0] + rnd(-14, 14), y: FIRE[1] - 20, vx: rnd(-60, 60), vy: -rnd(120, 260), s: 0, t: 0, life: rnd(0.8, 1.6) });
    if (scene === "cook") for (let i = 0; i < 26; i++) bits.push({ k: "oil", x: 273 + rnd(-30, 30), y: 182, vx: rnd(-70, 70), vy: -rnd(90, 190), s: 0, t: 0, life: rnd(0.5, 1) });
    if (S.pyro) flameE = big ? 1 : 0.8 * dr.s;
    if (S.pyro && scene === "club") {
      for (const x of [104, 376]) {
        for (let i = 0; i < 36; i++) addPart({ k: "puff", x: x + rnd(-6, 6), y: 186, vx: rnd(-14, 14), vy: rnd(-120, -60), size: rnd(14, 26), life: rnd(1.2, 2.2), t: 0 });
      }
    }
    if (S.pyro) sparkUntil = now + (big ? 1600 : 900);
  }
  let sparkUntil = 0;

  let gesture = "decks";
  let beatIdx = -2, barIdx = -1, segIdx = -1, secIdx = -1, fbIdx = -1, fbMs = 500;
  let beatMs = 500, phase = 0, barBeat = 0, beatCount = 0;
  let energy = 0.4, secE = 0.5, dance = 0;
  let lastT = 0, frozenT = 0;
  let cf = -1;
  const platAng = [0, 0];
  const beamAng = HEADS.map(() => 0);
  let beamPattern = 0;
  const eqH = new Float32Array(22).fill(0.1), eqT = new Float32Array(22).fill(0.1);
  const hands = [{ x: 206, y: 199, vx: 0, vy: 0 }, { x: 274, y: 199, vx: 0, vy: 0 }];

  const still = () => dance * (1 - 0.8 * dr.hush);
  const bt = { src: undefined, idx: 0, k: 0, since: 0, left: 500, a: 0.7, an: 0.7, ap: 0.7, bb: 0, q: 0, barMs: 2000, flip: 1, cut: false, db: 0, ds: 0 };
  const LEAD = 55;
  const fall = (x) => Math.exp(-4.5 * x);
  const rise = (left) => smooth(clamp(1 - left / LEAD, 0, 1));

  function pulse(late = 0) {
    const ms = bt.since - late * beatMs, now = ms >= 0;
    const v = now ? bt.a * fall(ms / beatMs) : bt.ap * fall(ms / beatMs + 1);
    return clamp(Math.max(v, now ? bt.an * rise(bt.left + late * beatMs) : bt.a * rise(-ms)) + bt.db, 0, 1.1) * still();
  }

  function sway(late = 0) {
    const ms = bt.since - late * beatMs, left = ms >= 0 ? bt.left + late * beatMs : -ms, next = left < LEAD;
    const k = bt.k + (next ? 1 : 0) - (ms < 0 ? 1 : 0), y = (next ? LEAD - left : ms + LEAD + (ms < 0 ? beatMs : 0)) / beatMs;
    const go = 1 - Math.exp(-6 * y) * (Math.cos(8 * y) + 0.75 * Math.sin(8 * y));
    return ((k % 2 ? 1 : -1) * bt.flip * (2 * go - 1) + bt.ds) * still();
  }

  const hitOn = (f) => still() * Math.max(f(bt.bb) * fall(bt.since / beatMs), f((bt.bb + 1) % 4) * rise(bt.left));
  const ONE = (i) => (i ? 0 : 1), ODD = (i) => (i % 2 ? 0 : 1), EVEN = (i) => (i % 2 ? 1 : 0), HALF = (i) => (i % 2 ? 0.25 : 1);

  let heat = 0.4;

  const fig = (pools, len, off) => ({ m: pools[0][0], p: pools[0][0], k: 1, s: 1, pools, len, off });
  const mv = (f, n) => (f.m === n ? f.s : 0) + (f.p === n ? 1 - f.s : 0);
  const FIG = {
    singer: fig([["low", "low", "sway"], ["up", "point", "low", "sway"], ["up", "fist", "point"]], 2, 1),
    guitar: fig([["strum", "strum", "neck"], ["strum", "riff", "neck", "bang"], ["riff", "jump", "bang"]], 2, 0),
    drums: fig([["groove", "ride"], ["groove", "ride", "nod"], ["nod", "ride"]], 4, 2),
    walker: fig([["swing", "swing", "bob"], ["swing", "pump", "drum", "bob"], ["pump", "drum", "pump"]], 2, 1),
    cook: fig([["spoon", "spoon", "tap"], ["tap", "wave", "spoon"], ["wave", "tap"]], 2, 0),

    d0: fig([["groove", "side"], ["groove", "clap", "side"], ["arms", "jump", "clap"]], 2, 0),
    d1: fig([["side", "groove"], ["clap", "arms", "groove"], ["jump", "arms"]], 2, 1),
    d2: fig([["groove", "side"], ["side", "arms", "groove"], ["arms", "clap", "jump"]], 4, 2),
    f0: fig([["nod", "nod", "side"], ["side", "bounce", "sing"], ["bounce", "sing", "side"]], 2, 0),
    f1: fig([["nod", "lean"], ["bounce", "side", "lean"], ["bounce", "side"]], 4, 1),
    f2: fig([["nod", "side"], ["sing", "nod", "bounce"], ["sing", "bounce"]], 2, 1),
    f3: fig([["lean", "nod"], ["side", "bounce", "nod"], ["bounce", "side"]], 4, 3),
    a1: fig([["rest", "wave"], ["wave", "pump", "rest"], ["pump", "wave"]], 2, 0),
    a3: fig([["rest"], ["wave", "rest"], ["pump", "wave"]], 4, 2),
  };
  function figBar(all) {
    const lv = performance.now() < hypeUntil ? 2 : heat < 0.4 ? 0 : heat < 0.75 ? 1 : 2;
    for (const key in FIG) {
      const f = FIG[key];
      if (!all && ((barIdx + f.off) % f.len + f.len) % f.len) continue;
      let n = pickOf(f.pools[lv]);
      if (n === f.m) n = pickOf(f.pools[lv]);
      if (n !== f.m) { f.p = f.s > 0.5 ? f.m : f.p; f.m = n; f.k = f.s = 0; }
    }
  }
  function figTick(dt) { for (const key in FIG) { const f = FIG[key]; if (f.k < 1) { f.k = Math.min(1, f.k + dt * 2.2); f.s = smooth(f.k); } } }

  const softs = {};
  let softDt = 0;
  function soft(key, v, tau = 0.1) {
    const o = (softs[key] ??= { off: 0, last: v });
    o.off = bt.cut ? o.last - v : o.off * Math.exp(-softDt / tau);
    return (o.last = v + o.off);
  }
  function beatClock(src, jumped, dt) {
    const ph = clamp(bt.since / beatMs, 0, 1);
    softDt = dt;
    bt.cut = jumped || src !== bt.src;
    if (bt.cut) bt.k = Math.ceil(travel - ph - 0.001); else bt.k += beatIdx - bt.idx;
    bt.src = src; bt.idx = beatIdx;
    travel = soft("travel", bt.k + ph, 0.25);
    const d = still() || 1;
    bt.db = bt.ds = 0;
    const p = pulse() / d, b = soft("b", p);
    let w = sway() / d;
    if (bt.cut && softs.w && Math.abs(softs.w.last + w) < Math.abs(softs.w.last - w)) { bt.flip = -bt.flip; w = -w; }
    bt.db = b - p; bt.ds = soft("w", w) - w;
  }

  const DJ_POOLS = [["decks", "knobs", "ear", "fader", "look", "decks"], ["decks", "scratch", "knobs", "point", "fader", "dance", "ear"], ["pump", "fist", "scratch", "wave", "handsup", "point", "dance"]];
  let djBars = 0, djAmp = 1, djLook = 0;
  function chooseGesture() {
    if (--djBars > 0) return;
    djBars = Math.random() < 0.5 ? 1 : 2;
    const pool = DJ_POOLS[heat < 0.4 ? 0 : heat < 0.72 ? 1 : 2];
    let g = pickOf(pool);
    if (g === gesture) g = pickOf(pool);
    gesture = g;
  }

  function onBeat(isBar) {
    beatCount++;
    const now = performance.now();
    const inten = clamp(0.35 * secE + 0.65 * energy, 0, 1);
    const hype = now < hypeUntil;
    const build = (visP() > 0.5 && !mix.quick) || dr.up > 0.1;
    if (isBar) {
      camBar();
      figBar(false);
      if (!hype) chooseGesture();
      if (beatCount % 8 < 4) beamPattern = (beamPattern + 1 + Math.floor(Math.random() * 4)) % 5;
      if (++fxBars >= 8 && visP() === 0 && S.wallFx === "auto") setFx(pickFx(hype ? 2 : levelOf(inten)));
      crowdModes(heat, hype, build);
    }
    sceneBeat(now, isBar, inten);
    if (jumpsLeft > 0) { jumpAt = now; jumpsLeft--; }
    if (S.strobe && build && visP() > 0.85) strobeE = Math.max(strobeE, 0.2 + 0.2 * visP());
    if (hype && S.strobe && Math.random() < 0.5) strobeE = Math.max(strobeE, 0.25);
    if (hype && scene === "walk" && now - dr.at > 300) boom(rnd(150, 450), rnd(34, 100), 22);
    const e = 0.25 + 0.75 * energy;
    for (let i = 0; i < eqT.length; i++) {
      const bass = 1 - i / eqT.length;
      eqT[i] = clamp(e * (0.35 + 0.65 * Math.random()) * (0.55 + 0.45 * bass), 0.05, 1);
      eqH[i] = Math.max(eqH[i], eqT[i]);
    }
  }

  function ik(sx, sy, tx, ty, outward) {
    const dx = tx - sx, dy = ty - sy;
    let d = Math.hypot(dx, dy);
    const maxD = UPPER + FORE - 0.5, minD = Math.abs(UPPER - FORE) + 4;
    if (d > maxD) { tx = sx + (dx / d) * maxD; ty = sy + (dy / d) * maxD; d = maxD; }
    if (d < minD) d = minD;
    const base = Math.atan2(ty - sy, tx - sx);
    const a = Math.acos(clamp((UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d), -1, 1));
    const e1x = sx + UPPER * Math.cos(base + a), e1y = sy + UPPER * Math.sin(base + a);
    const e2x = sx + UPPER * Math.cos(base - a), e2y = sy + UPPER * Math.sin(base - a);
    const pick1 = outward < 0 ? e1x < e2x : e1x > e2x;
    return pick1 ? [e1x, e1y, tx, ty] : [e2x, e2y, tx, ty];
  }

  function handTargets(now, bx, by, b, playing) {
    const A = activeDeck, O = 1 - A;
    const t = now / 1000;
    const jog = (d) => ({ x: DECK[d].x + (d === 0 ? 17 : -17) + Math.sin(t * 7.5) * 4, y: 195 + Math.cos(t * 7.5) });
    const knob = (d, fast) => ({ x: (d === 0 ? 229 : 251) + Math.sin(t * (fast ? 14 : 9)) * 1.6, y: 193.5 + Math.cos(t * (fast ? 14 : 9)) * 1.2 });
    const ear = (side) => ({ x: bx + (side === 0 ? 219 : 261), y: by + 98 });
    if (!playing) return [{ x: 206, y: 199 }, { x: 274, y: 199 }];
    const res = [];
    if (djMode === "mix") { res[A] = knob(A, true); res[O] = { x: 240 + cf * 9, y: 201.5 }; return res; }
    if (djMode === "cue") { res[A] = ear(A); res[O] = jog(O); return res; }
    if (now < hypeUntil) {
      const since = 1 - (hypeUntil - now) / hypeLen;
      if (since < 0.4) {
        const w = Math.sin(t * 9) * 3;
        return [{ x: 208 + bx + w, y: 58 + by }, { x: 272 + bx - w, y: 58 + by }];
      }
      return [knob(0, false), { x: 266 + bx, y: by + 60 + 28 * (1 - b) }];
    }
    if (dr.up > 0.15) {
      res[A] = knob(A, true); res[O] = { x: (O === 1 ? 270 : 210) + bx, y: by + lerp(170, 54, smooth(clamp((dr.up - 0.15) / 0.7, 0, 1))) }; return res;
    }
    switch (gesture) {
      case "knobs": return [knob(0, false), knob(1, false)];
      case "scratch": res[A] = { x: DECK[A].x + (A === 0 ? 17 : -17) + Math.sin(phase * Math.PI * 4) * 7, y: 195 + Math.cos(phase * Math.PI * 4) }; res[O] = { x: 240 + cf * 9, y: 201.5 }; return res;
      case "ear": res[A] = ear(A); res[O] = jog(O); return res;
      case "fader": res[A] = { x: 240 + 8 * sway(), y: 201.5 }; res[O] = knob(O, true); return res;
      case "look": res[A] = jog(A); res[O] = { x: O === 1 ? 300 : 180, y: 190 }; return res;
      case "dance": return [jog(0), jog(1)];
      case "fist": res[A] = knob(A, false); res[O] = { x: (O === 1 ? 262 : 218) + bx, y: by + 96 - 14 * b }; return res;
      case "wave": res[A] = jog(A); res[O] = { x: (O === 1 ? 272 : 208) + bx + 14 * sway(), y: by + 54 }; return res;
      case "point": res[A] = jog(A); res[O] = { x: (O === 1 ? 278 : 202) + bx, y: 58 + by + Math.sin(t * 3) * 2 }; return res;
      case "pump": res[A] = knob(A, false); res[O] = { x: (O === 1 ? 266 : 214) + bx, y: by + 60 + 28 * (1 - b) }; return res;
      case "handsup": return [{ x: 208 + bx, y: 60 + by }, { x: 272 + bx, y: 60 + by }];
      default: res[A] = jog(A); res[O] = knob(O, false); return res;
    }
  }

  const WX = WALL.x, WY = WALL.y, WW = WALL.w, WH = WALL.h, MX = WX + WW / 2, MY = WY + WH / 2;
  const FONT_LED = "Bahnschrift, 'Arial Narrow', sans-serif";
  const FONT_LIST = "'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif";

  const FX = {
    kacheln: { name: "Cover tiles", ly: "line", draw(v, F) {
      if (!v.img) return;
      const nx = 24, ny = 8, tw = WW / nx, th = WH / ny;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        ctx.globalAlpha = 0.22 + 0.5 * (0.5 + 0.5 * Math.sin(i * 0.5 + j * 0.7 - F.tt * 3)) * (0.4 + 0.6 * F.b);
        ctx.drawImage(v.img, i * 256 / nx, 58 + j * 140 / ny, 256 / nx, 140 / ny, WX + i * tw, WY + j * th, tw, th);
      }
      ctx.globalAlpha = 1;
    } },
    welt: { name: "Cover world", ly: "list", draw(v, F) {
      if (!v.img) return;
      for (let k = 0; k < (quality ? 3 : 1); k++) {
        ctx.save();
        ctx.translate(MX + Math.sin(F.tt * 0.3 + k * 2) * 60, MY + Math.cos(F.tt * 0.23 + k * 2) * 30);
        ctx.rotate(F.tt * (k % 2 ? -0.12 : 0.09) + k * 2);
        ctx.globalAlpha = k ? 0.5 : 1;
        const z = 620 - k * 70;
        ctx.drawImage(v.blur, -z / 2, -z / 2, z, z);
        ctx.restore();
      }
      ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.fillRect(WX, WY, WW, WH);
      const cx = 362, cy = 84, R = 52 + 3 * F.b;
      for (let k = 0; k < 4; k++) {
        const q = (F.tt / 2 + k / 4) % 1;
        ctx.strokeStyle = col(k, (1 - q) * 0.7, 74); ctx.lineWidth = 3 * (1 - q) + 0.4;
        ctx.beginPath(); ctx.arc(cx, cy, 54 + q * 120, 0, 7); ctx.stroke();
      }
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(F.tt * 0.5);
      ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.clip();
      ctx.drawImage(v.img, -R, -R, R * 2, R * 2); ctx.restore();
    } },
    tunnel: { name: "Light tunnel", ly: "word", draw(v, F) {
      ctx.globalCompositeOperation = "lighter";
      const n = quality >= 2 ? 18 : 11;
      for (let i = 0; i < n; i++) {
        const q = (i / n + F.zoom) % 1, z = Math.pow(q, 2.2), w = 16 + z * 620, h = 7 + z * 250;
        ctx.save();
        ctx.translate(MX + Math.sin(F.tt * 0.6) * 14 * (1 - q), MY);
        ctx.rotate(Math.sin(F.tt * 0.4) * 0.22 * (1 - q) + i * 0.02);
        ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, w * 0.06);
        ctx.strokeStyle = col(i, (0.15 + 0.5 * q) * (0.5 + 0.5 * F.b), 60); ctx.lineWidth = 1 + z * 10; ctx.stroke();
        ctx.strokeStyle = col(i, 0.3 + 0.7 * q, 82); ctx.lineWidth = 0.6 + z * 2.4; ctx.stroke();
        ctx.restore();
      }
      ctx.globalCompositeOperation = "source-over";
    } },
    kaleido: { name: "Kaleidoscope", ly: "line", draw(v, F) {
      if (!v.img) return;
      const n = quality >= 2 ? 12 : 8, z = 600 + 24 * F.b;
      for (let i = 0; i < n; i++) {
        ctx.save();
        ctx.translate(MX, MY); ctx.rotate(i * Math.PI * 2 / n + F.tt * 0.12);
        if (i % 2) ctx.scale(1, -1);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 240, -Math.PI / n - 0.004, Math.PI / n + 0.004); ctx.clip();
        ctx.rotate(Math.sin(F.tt * 0.35) * 1.2);
        ctx.globalAlpha = 0.85;
        ctx.drawImage(v.img, -z / 2 + Math.sin(F.tt * 0.3) * 45, -z / 2 + Math.cos(F.tt * 0.5) * 45, z, z);
        ctx.restore();
      }
    } },
    eq: { name: "Equalizer", ly: "word", draw(v) {
      const n = 36, w = WW / n, rows = 18, h = WH / rows;
      for (let i = 0; i < n; i++) {
        const m = Math.abs(i - 17.5) / 18;
        const up = Math.round(clamp((1 - m * 0.5) * eqH[(i * 7) % eqH.length] * 1.15, 0.06, 1) * rows);
        for (let k = 0; k < up; k++) {
          ctx.fillStyle = k === up - 1 ? "#fff" : v.px ? v.px[(15 - Math.floor(k * 15 / rows)) * 48 + Math.floor(i * 47 / n)] : col(Math.floor(i / 12));
          ctx.fillRect(WX + i * w + 0.8, WY + WH - (k + 1) * h + 0.8, w - 1.6, h - 1.6);
        }
      }
    } },
    regen: { name: "Pixel rain", ly: "list", draw(v, F) {
      const w = WW / 48, h = WH / 16;
      for (let x = 0; x < 48; x++) {
        const head = ((F.tt * (0.35 + (x * 7 % 11) / 14) + (x * 37 % 48) / 48) % 1) * 24;
        for (let y = 0; y < 16; y++) {
          const d = head - y;
          if (quality === 0 && (d < 0 || d > 8)) continue;
          ctx.globalAlpha = (d < 0 ? 0.07 : Math.max(0.07, 1 - d / 11)) * (0.7 + 0.3 * F.b);
          ctx.fillStyle = d >= 0 && d < 1 ? "#fff" : v.px ? v.px[y * 48 + x] : col(x % 3);
          ctx.fillRect(WX + x * w + 0.6, WY + y * h + 0.6, w - 1.2, h - 1.2);
        }
      }
      ctx.globalAlpha = 1;
    } },
  };
  const FX_LEVELS = [["welt", "regen"], ["kacheln", "kaleido"], ["tunnel", "eq"]];

  const WIPES = [
    (q) => {
      const p = new Path2D();
      for (let j = 0; j < 8; j++) for (let i = 0; i < 24; i++) {
        const s = clamp((q * 1.5 - Math.hypot(i - 11.5, (j - 3.5) * 1.6) / 13) / 0.5, 0, 1), w = 18 * s, h = 18.5 * s;
        if (s) p.rect(WX + (i + 0.5) * 18 - w / 2, WY + (j + 0.5) * 18.5 - h / 2, w + 0.2, h + 0.2);
      }
      return p;
    },
    (q) => { const p = new Path2D(); p.arc(MX, MY, q * 235, 0, 7); return p; },
    (q) => { const p = new Path2D(), z = q * q; p.roundRect(MX - z * 225, MY - z * 80, z * 450, z * 160, 12 * z); return p; },
    (q) => {
      const p = new Path2D();
      for (let i = 0; i < 18; i++) { const s = clamp(q * 1.8 - i / 18 * 0.8, 0, 1); p.rect(WX + i * 24, i % 2 ? WY : WY + WH * (1 - s), 24.2, WH * s); }
      return p;
    },
  ];

  let fx = FX[S.wallFx] ? S.wallFx : "kacheln", fxOld = null, fxT = 1, mixFx = "welt", wipe = 0, mixWipe = 1, fxBars = 0, fxZoom = 0;
  const pickOf = (a) => a[Math.floor(Math.random() * a.length)];
  const pickFx = (level) => (FX[S.wallFx] ? S.wallFx : pickOf(FX_LEVELS[level].filter((k) => k !== fx)));
  const levelOf = (inten) => (inten < 0.45 ? 0 : inten < 0.72 ? 1 : 2);
  function setFx(k) {
    fxBars = 0;
    mixFx = k;
    if (k === fx) return;
    fxOld = fx; fx = k; fxT = 0;
    wipe = (wipe + 1) % WIPES.length;
  }
  function beginWipe() { mixFx = pickFx(Math.random() < 0.5 ? 1 : 2); mixWipe = (mixWipe + 1) % WIPES.length; }
  function commitFx() { fx = mixFx; fxOld = null; fxT = 1; fxBars = 0; }

  let palShow = null, palShowAt = 0;
  function mixPal(tt) {
    const q = visP(), pA = rolePal(palNow(deckVis(activeDeck)), tt), pB = q > 0 ? rolePal(palNow(deckVis(1 - activeDeck)), tt) : pA;
    PAL = q > 0 ? pA.map((c, i) => mixCol(c, pB[i], smooth(q))) : pA;
    const now = performance.now(), k = palShow?.length === PAL.length ? 1 - Math.exp(-(now - palShowAt) / 120) : 1;
    palShowAt = now;
    PAL = palShow = k >= 1 ? PAL : PAL.map((c, i) => mixCol(palShow[i], c, k));
    return [pA, pB];
  }
  function drawWall(F, lightK, ly) {
    const q = visP(), A = deckVis(activeDeck), B = deckVis(1 - activeDeck), [pA, pB] = mixPal(F.tt), mixed = PAL;
    const layer = (k, v, pal) => { PAL = pal; ctx.fillStyle = "#020204"; ctx.fillRect(WX, WY, WW, WH); FX[k].draw(v, F); };
    const over = (p, shape, k, v, pal) => { ctx.save(); ctx.clip(WIPES[shape](smooth(p))); layer(k, v, pal); ctx.restore(); };
    ctx.save();
    ctx.beginPath(); ctx.rect(WX, WY, WW, WH); ctx.clip();
    if (q < 1) {
      if (fxT < 1 && fxOld) { layer(fxOld, A, pA); over(fxT, wipe, fx, A, pA); } else layer(fx, A, pA);
      if (q > 0) over(q, mixWipe, mixFx, B, pB);
    } else layer(mixFx, B, pB);
    mixPal(F.tt);
    const dark = clamp(1 - (0.8 + 0.2 * F.b) * clamp(lightK, 0.4, 1), 0, 0.7);
    if (dark > 0.01) { ctx.fillStyle = `rgba(0,0,0,${dark.toFixed(3)})`; ctx.fillRect(WX, WY, WW, WH); }
    if (ly) { ctx.globalAlpha = ly.a ?? 1; LYR[S.size === "small" && !club ? "word" : FX[fx].ly](ly, F); ctx.globalAlpha = 1; }
    ctx.restore();
    PAL = mixed;
    ctx.drawImage(layerGrid, 0, 0, W, H);
  }

  const layouts = new Map();
  function layout(kind, text, make) {
    const key = kind + text;
    if (!layouts.has(key)) {
      if (layouts.size > 60) layouts.clear();
      ctx.save();
      layouts.set(key, make());
      ctx.restore();
    }
    return layouts.get(key);
  }
  const widest = (rows) => Math.max(1, ...rows.map((r) => ctx.measureText(r).width));
  const layoutLine = (words) => layout("line", words.join(" "), () => {
    const T = words.map((x) => x.toUpperCase()), cut = Math.ceil(T.length / 2);
    const rows = T.length > 3 ? [T.slice(0, cut), T.slice(cut)] : [T];
    const max = rows.length > 1 ? 33 : 44;
    ctx.font = `700 ${max}px ${FONT_LED}`;
    const w = widest(rows.map((r) => r.join(" "))), size = Math.min(max, max * (WW - 24) / w / 1.03);
    return { rows, size, width: w * size / max * 1.03 };
  });
  const layoutList = (text, sizes = [21, 18, 15, 12], maxRows = 4, width = 172) => layout("list" + sizes[0] + "/" + width, text, () => {
    let rows, size, w;
    for (size of sizes) {
      ctx.font = `800 ${size}px ${FONT_LIST}`;
      rows = [""];
      for (const word of text.split(/\s+/)) {
        const t = (rows[rows.length - 1] + " " + word).trim();
        if (rows[0] && ctx.measureText(t).width > width) rows.push(word); else rows[rows.length - 1] = t;
      }
      w = widest(rows);
      if (w <= width && rows.length <= maxRows) break;
    }

    const k = Math.min(1, width / w, (maxRows + 1) / rows.length);
    return { rows, size: size * k, step: size * k * 1.15, width: w * k };
  });
  const layoutWord = (word) => layout("word", word, () => {
    ctx.font = `700 62px ${FONT_LED}`;
    const w = widest([word]), size = Math.min(62, 62 * 390 / w);
    return { size, width: w * size / 62 * 1.03 };
  });

  function fillPart(w, x, y, on, style) {
    if (on <= 0) return;
    ctx.fillStyle = style;
    if (on >= 1) return ctx.fillText(w, x, y);
    ctx.save(); ctx.beginPath(); ctx.rect(x - 3, y - 300, ctx.measureText(w).width * on + 3, 600); ctx.clip(); ctx.fillText(w, x, y); ctx.restore();
  }
  const glow = (blur) => { if (quality >= 2) { ctx.shadowColor = col(0, 1); ctx.shadowBlur = blur * scale / 2; } };

  const flying = [];
  let lastWord = "";
  const LYR = {
    line(L, F) {
      const { rows, size } = layoutLine(L.words);
      const g = ctx.createLinearGradient(0, WY, 0, 100);
      g.addColorStop(0, "rgba(0,0,0,.8)"); g.addColorStop(0.6, "rgba(0,0,0,.6)"); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.fillRect(WX, WY, WW, 92);
      const small = S.winter ? 0.82 : 1;
      ctx.font = `700 ${size * small * (1 + 0.03 * F.b)}px ${FONT_LED}`;
      let k = 0;
      rows.forEach((r, ri) => {
        let x = MX - ctx.measureText(r.join(" ")).width / 2;
        for (const w of r) {
          const on = clamp(L.at - k++, 0, 1), y = rows.length > 1 ? 43 - 4 * (1 - small) / 0.18 + ri * 31 * small : 56;
          if (on < 1) { ctx.fillStyle = "rgba(255,255,255,.25)"; ctx.fillText(w, x, y); }
          if (on > 0) { glow(on < 1 ? 17 : 6); fillPart(w, x, y, on, on < 1 ? "#fff" : col(0, 1, 76)); ctx.shadowBlur = 0; }
          x += ctx.measureText(w + " ").width;
        }
      });
    },
    list(L) {
      const g = ctx.createLinearGradient(WX, 0, 250, 0);
      g.addColorStop(0, "rgba(0,0,0,.72)"); g.addColorStop(0.7, "rgba(0,0,0,.5)"); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.fillRect(WX, WY, 230, WH);
      const cur = layoutList(L.text);
      const side = (text) => (text ? layoutList(text, [11.5], 3) : { rows: [], size: 11.5 });
      const pv = side(L.prev), nx = side(L.next);
      let y = 62 + (1 - smooth(clamp(L.age / 350, 0, 1))) * 20, k = 0;
      ctx.fillStyle = "rgba(255,255,255,.4)";
      ctx.font = `800 ${pv.size}px ${FONT_LIST}`;
      pv.rows.slice(-2).reverse().forEach((r, i) => ctx.fillText(r, 36, y - 25 - i * 13));
      ctx.font = `800 ${cur.size}px ${FONT_LIST}`;
      for (const r of cur.rows) {
        let x = 36;
        for (const w of r.split(" ")) {
          const on = clamp(L.at - k++, 0, 1), yy = y - 2 * Math.sin(on * Math.PI);
          if (on < 1) { ctx.fillStyle = "rgba(255,255,255,.4)"; ctx.fillText(w, x, yy); }
          fillPart(w, x, yy, on, "#fff");
          x += ctx.measureText(w + " ").width;
        }
        y += cur.step;
      }
      ctx.fillStyle = "rgba(255,255,255,.4)";
      ctx.font = `800 ${nx.size}px ${FONT_LIST}`;
      nx.rows.forEach((r, i) => { if (y + i * 13 < WY + WH - 4) ctx.fillText(r, 36, y + i * 13); });
    },
    word(L, F) {
      const now = performance.now(), k = Math.floor(L.at);
      const word = L.at >= 0 && k < L.words.length ? L.words[k].toUpperCase() : "", id = word && `${L.i}/${k}`;
      if (id !== lastWord) { if (word) flying.push({ word, born: now }); lastWord = id; }
      while (flying.length && now - flying[0].born > 1500) flying.shift();

      const g = ctx.createLinearGradient(0, WY, 0, 78);
      g.addColorStop(0, "rgba(0,0,0,.7)"); g.addColorStop(0.6, "rgba(0,0,0,.45)"); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.fillRect(WX, WY, WW, 66);
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
      flying.forEach((f, i) => {
        const age = (now - f.born) / 1000, cur = i === flying.length - 1 && word;
        const out = cur ? 0 : clamp((age - 0.12) / 0.45, 0, 1);
        if (out >= 1) return;
        const z = cur ? 0.82 + 0.18 * (1 - Math.pow(1 - clamp(age / 0.14, 0, 1), 3)) + 0.03 * F.b : 1 - 0.25 * out;
        ctx.save();
        ctx.translate(MX, 38 - out * 16); ctx.scale(z, z);
        ctx.globalAlpha = (cur ? 1 : (1 - out) * 0.45) * (L.a ?? 1);
        ctx.font = `700 ${layoutWord(f.word).size * 0.6}px ${FONT_LED}`;
        ctx.strokeStyle = "rgba(0,0,0,.8)"; ctx.lineWidth = 6; ctx.strokeText(f.word, 0, 0);
        if (cur) glow(14);
        ctx.fillStyle = cur ? "#fff" : col(0, 1, 80); ctx.fillText(f.word, 0, 0);
        ctx.shadowBlur = 0;
        ctx.restore();
      });
      ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    },
  };

  function lyricNow(t) {
    if (!LY || S.lyrics === "off" || visP() > 0.35 || mix.arrivedAt) return null;
    const set = LY.sets[S.lyrics] || LY.sets.all;
    const i = locate(set.t, t + 80), l = set.l[i];
    if (!l || t > l.e + 900) return null;
    const near = (o) => (o && Math.abs(o.t - l.t) < 12000 ? o.text : "");
    let k = -1;
    while (k + 1 < l.words.length && l.words[k + 1].t0 <= t) k++;
    const w = l.words[k];
    return {
      i, text: l.text, words: l.text.split(/\s+/), age: t - l.t,
      at: w ? k + clamp((t - w.t0) / Math.max(1, w.t1 - w.t0), 0, 0.999) + (k === l.words.length - 1 && t > w.t1 ? 1 : 0) : -1,
      prev: near(set.l[i - 1]), next: near(set.l[i + 1]),
    };
  }

  let lyHold = null, lyA = 0;
  function lyricFade(L, dt) {
    lyA = clamp(lyA + (L ? dt : -dt) / 0.35, 0, 1);
    if (L) { L.a = lyA; return (lyHold = L); }
    if (lyA <= 0 || !lyHold) return (lyHold = null);
    lyHold.a = lyA;
    return lyHold;
  }

  const PERSP_NAMES = { mix: "Varied", calm: "Calm", off: "Off" };
  const SCENE_NAMES = { club: "DJ club", walk: "Walking home at night", car: "Car ride with friends", band: "Band on stage", cook: "Cooking with headphones", roof: "Rooftop party", beach: "Beach campfire" };
  let scene = "club", sceneNext = "club", sceneDim = 0, art = null;
  const snapCv = document.createElement("canvas"), snapX = snapCv.getContext("2d");
  let travel = 0;
  const bits = [];

  function autoScene(info) {
    const e = 0.65 * clamp((info.avg + 14) / 9, 0, 1) + 0.35 * clamp((info.tempo - 70) / 70, 0, 1);
    return e < 0.2 ? "cook" : e < 0.34 ? "beach" : e < 0.46 ? "walk" : e < 0.6 ? "band" : e < 0.72 ? "car" : e < 0.84 ? "roof" : "club";
  }
  function pickScene() {
    if (S.scene !== "auto") sceneNext = SCENE_NAMES[S.scene] ? S.scene : "club";
    else if (curInfo) sceneNext = autoScene(curInfo);
    if (S.speaker === "scene") revoice();
  }

  function tile(w, h, draw) {
    const c = mk(w * scale, h * scale), g = c.getContext("2d");
    g.setTransform(scale, 0, 0, scale, 0, 0);
    draw(g);
    return { c, w, h, draw };
  }
  function strip(t, off, y) {
    for (let x = -(((off % t.w) + t.w) % t.w); x < W; x += t.w) ctx.drawImage(t.c, x, y, t.w, t.h);
  }

  const seeded = (n) => () => { n = (n * 16807) % 2147483647; return n / 2147483647; };
  function sky(g, stops) {
    const gr = g.createLinearGradient(0, 0, 0, H);
    stops.forEach(([o, c]) => gr.addColorStop(o, c));
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
  }
  function houses(g, w, h, seed, { min, max, wall, roof, lit, size }) {
    const r = seeded(seed);
    for (let x = 0; x < w - 20;) {
      const bw = Math.min(w - x, 46 + r() * 50), bh = min + r() * (max - min), top = h - bh;
      g.fillStyle = wall; g.fillRect(x, top, bw - 1, bh);
      g.fillStyle = roof;
      if (r() < 0.5) {
        g.beginPath(); g.moveTo(x - 2, top); g.lineTo(x + bw / 2, top - 14); g.lineTo(x + bw + 1, top); g.fill();
        if (S.winter) { g.strokeStyle = "#c9d8ee"; g.lineWidth = size > 4 ? 4 : 2.4; g.lineCap = g.lineJoin = "round"; g.beginPath(); g.moveTo(x, top - 1); g.lineTo(x + bw / 2, top - 14.5); g.lineTo(x + bw - 1, top - 1); g.stroke(); }
      } else {
        g.fillRect(x - 1, top - 3, bw + 1, 4);
        if (S.winter) { g.fillStyle = "#c9d8ee"; g.beginPath(); g.roundRect(x - 1, top - 5.5, bw + 1, size > 4 ? 5 : 3, 2); g.fill(); }
      }
      for (let yy = top + 9; yy < h - size * 2; yy += size * 2.4) for (let xx = x + 7; xx < x + bw - size - 4; xx += size * 1.9) {
        g.fillStyle = r() < lit ? (r() < 0.7 ? "rgba(255,206,130,.75)" : "rgba(170,205,255,.55)") : "rgba(0,0,0,.3)";
        g.fillRect(xx, yy, size, size * 1.35);
        if (S.winter && size > 4) { g.fillStyle = "#c9d8ee"; g.fillRect(xx - 1, yy + size * 1.35, size + 2, 1.6); }
      }
      x += bw;
    }
  }
  function halo(x, y, r, a, spr = SPR.glow) {
    if (a <= 0.01) return;
    ctx.globalAlpha = Math.min(1, a);
    ctx.drawImage(spr, x - r, y - r, r * 2, r * 2);
  }
  function limb(pts, w, c) {
    ctx.strokeStyle = c; ctx.lineWidth = w; ctx.lineCap = ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.stroke();
  }

  const BULBS = ["#ff5244", "#ffd25a", "#53e07e", "#62b0ff", "#ff8fe0"], SNOW = "#eaf2fc";

  const BULB_SPR = BULBS.map((c) => radialSprite([[0, "#fff"], [0.14, "#fff"], [0.24, c], [0.3, c + "99"], [0.55, c + "33"], [1, c + "00"]], 48));
  const bulb = (x, y, r, i, a) => { ctx.globalAlpha = a; ctx.drawImage(BULB_SPR[i % 5], x - r, y - r, r * 2, r * 2); };
  let treeTile = null, hatTile = null;

  function snowCap(g, x, y, w, h = 4) {
    g.fillStyle = SNOW; g.beginPath(); g.roundRect(x, y - h * 0.6, w, h, h * 0.5); g.fill();
    for (let i = 0, n = Math.max(1, Math.round(w / (h * 4))); i < n; i++) { g.beginPath(); g.ellipse(x + (i + 0.5) * w / n, y - h * 0.5, w / n * 0.46, h * (0.5 + 0.25 * ((i * 7) % 3)), 0, 0, 7); g.fill(); }
  }
  function icicles(g, x, y, w, step = 9) {
    g.fillStyle = "rgba(215,232,250,.8)"; g.beginPath();
    for (let i = 0; i * step < w; i++) { const l = 3 + ((i * 37) % 7); g.moveTo(x + i * step, y); g.lineTo(x + i * step + 3, y); g.lineTo(x + i * step + 1.5, y + l); }
    g.fill();
  }
  const frostAt = (g, x, y, r, a) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(228,241,255,${a})`); q.addColorStop(0.6, `rgba(220,236,255,${a * 0.35})`); q.addColorStop(1, "rgba(220,236,255,0)"); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); };

  function chain(x0, y0, x1, y1, sag, n, off = 0, always = false) {
    if (!S.winter && !always) return;
    ctx.strokeStyle = "#16241b"; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + sag * 2, x1, y1); ctx.stroke();
    const b = pulse();
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, on = clamp(((i + off + bt.k) % 2 ? 0.5 : 0.55 + 0.45 * b) * (1 - 0.8 * dr.hush) + dr.hit, 0.12, 1), x = lerp(x0, x1, u), y = lerp(y0, y1, u) + 4 * sag * u * (1 - u) + 1.6;
      bulb(x, y, 7.5, i + off, on);
    }
    ctx.globalAlpha = 1;
  }

  function hat(x, y, r, tilt = 0, side = 1) {
    if (!S.winter) return;
    const tx = side * r * 1.5 + sway(0.12) * r * 0.22, ty = -r * 0.75 - pulse(0.1) * r * 0.2;
    ctx.save(); ctx.translate(x, y); ctx.rotate(tilt);
    ctx.fillStyle = "#c9222f"; ctx.beginPath(); ctx.moveTo(-side * r, -r * 0.55); ctx.quadraticCurveTo(-side * r * 0.7, -r * 2, side * r * 0.3, -r * 1.95);
    ctx.quadraticCurveTo(side * r * 1.3, -r * 1.85, tx, ty); ctx.quadraticCurveTo(side * r * 1.1, -r * 1.3, side * r, -r * 0.55); ctx.fill();
    ctx.fillStyle = "#f4f6fa"; ctx.beginPath(); ctx.roundRect(-r * 1.13, -r * 0.86, r * 2.26, r * 0.44, r * 0.22); ctx.fill();
    disc(tx, ty, r * 0.28, "#fff");
    ctx.restore();
  }

  function tree(x, y, h) {
    if (!S.winter) return;
    treeTile = treeTile || tile(70, 100, (g) => {
      g.fillStyle = "#4a2d1a"; g.fillRect(31, 88, 8, 12);
      for (const [top, bottom, w] of [[46, 90, 33], [26, 66, 26], [8, 42, 18]]) {
        const c = g.createLinearGradient(35 - w, 0, 35 + w, 0); c.addColorStop(0, "#1f6b3c"); c.addColorStop(1, "#0e3f25");
        g.fillStyle = c; g.beginPath(); g.moveTo(35, top); g.quadraticCurveTo(35 + w * 0.45, lerp(top, bottom, 0.65), 35 + w, bottom); g.quadraticCurveTo(35, bottom + 7, 35 - w, bottom); g.quadraticCurveTo(35 - w * 0.45, lerp(top, bottom, 0.65), 35, top); g.fill();
        g.strokeStyle = "rgba(234,242,252,.85)"; g.lineWidth = 2.2; g.lineCap = "round"; g.beginPath(); g.moveTo(35 - w + 1, bottom - 1); g.quadraticCurveTo(35 - w * 0.55, bottom - 5, 35 - w * 0.3, bottom - 12); g.stroke();
      }
      g.fillStyle = "#ffd84d"; g.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? 2.8 : 7; g.lineTo(35 + Math.cos(a) * r, 8 + Math.sin(a) * r); } g.fill();
    });
    const k = h / 100, b = pulse();
    ctx.drawImage(treeTile.c, x - 35 * k, y - h, 70 * k, h);
    halo(x, y - 92 * k, 16 * k + 5 * b, 0.5);
    for (let i = 0; i < 13; i++) {
      const v = 0.24 + i * 0.05, bx = x + Math.sin(i * 2.3) * 27 * v * k, by = y - h + v * 98 * k, on = clamp(((i + bt.k) % 2 ? 0.5 : 0.6 + 0.4 * b) * (1 - 0.8 * dr.hush) + dr.hit, 0.15, 1);
      bulb(bx, by, 7.5 * k + 1, i, on);
    }
    ctx.globalAlpha = 1;
  }

  const flakes = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), r: 0.7 + Math.random() ** 2 * 1.7, ph: rnd(0, 6.3) }));
  function snow(dt, wind, n, x0 = 0, y0 = 0, w = W, h = H) {
    if (!S.winter) return;
    ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, w, h); ctx.clip();
    ctx.fillStyle = "rgba(240,246,255,.85)"; ctx.beginPath();
    for (let i = 0, m = Math.round(n * [0.35, 0.65, 1][quality]); i < m; i++) {
      const f = flakes[i], v = (14 + f.r * 15) * (1 - 0.8 * dr.hush) - 170 * dr.hit * f.r * 0.5;
      f.y = (f.y + v * dt / h + 1) % 1; f.x = (f.x + (wind * (0.5 + f.r * 0.4) + Math.sin(lastFrame / 900 + f.ph) * 9) * dt / w + 2) % 1;
      const x = x0 + f.x * w, y = y0 + f.y * h;
      ctx.moveTo(x + f.r, y); ctx.arc(x, y, f.r, 0, 7);
    }
    ctx.fill(); ctx.restore();
  }

  const disc = (x, y, r, c) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };

  const FIRE = [240, 252];

  const TOWERS = [64, 104, 82, 120, 96, 70, 92, 124, 88, 108, 76].map((h, i) => ({ x: i * 43.8, w: 41, y: 208 - h, rows: Math.floor((h - 12) / 8), cw: 8 }));
  const ART = {
    walk: () => ({
      bg: withLayer((g) => {
        sky(g, [[0, "#060a1c"], [0.55, "#16204a"], [0.8, "#2b2c5c"]]);
        const r = seeded(7);
        for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,255,255,${0.2 + r() * 0.6})`; const s = 0.5 + r(); g.fillRect(r() * W, r() * 150, s, s); }
      }),
      far: tile(480, 90, (g) => houses(g, 480, 90, 11, { min: 30, max: 76, wall: "#141a3a", roof: "#10152f", lit: 0.16, size: 3.5 })),
      near: tile(720, 150, (g) => houses(g, 720, 150, 23, { min: 64, max: 118, wall: "#0d1024", roof: "#090b1a", lit: 0.2, size: 9 })),
      moon: tile(60, 60, (g) => {
        g.fillStyle = "#f6f1dc"; g.beginPath(); g.arc(30, 30, 22, 0, 7); g.fill();
        g.fillStyle = "rgba(170,165,150,.35)";
        for (const [x, y, q] of [[22, 24, 5], [36, 36, 6.5], [38, 20, 3], [25, 40, 3.5]]) { g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); }
      }),
      ground: withLayer((g) => {
        g.fillStyle = "#1a1c2e"; g.fillRect(0, 232, W, 26);
        g.fillStyle = "#2b2e45"; g.fillRect(0, 256, W, 3);
        const gr = g.createLinearGradient(0, 259, 0, H);
        gr.addColorStop(0, "#10121f"); gr.addColorStop(1, "#080910");
        g.fillStyle = gr; g.fillRect(0, 259, W, 41);
        if (S.winter) {
          const s = g.createLinearGradient(0, 228, 0, 260); s.addColorStop(0, "#8fa5cc"); s.addColorStop(0.4, "#b4c6e4"); s.addColorStop(1, "#8398c0");
          g.fillStyle = s; g.beginPath(); g.moveTo(0, 232); for (let x = 0; x <= W; x += 40) g.quadraticCurveTo(x + 20, x % 80 ? 227 : 230, x + 40, 231); g.lineTo(W, 262); for (let x = W; x >= 0; x -= 30) g.quadraticCurveTo(x - 15, x % 60 ? 268 : 263, x - 30, 262); g.fill();
          g.fillStyle = "rgba(190,208,236,.16)"; g.fillRect(0, 276, W, 3); g.fillRect(0, 289, W, 5);
        }
      }),
      cone: tile(170, 130, (g) => {
        const gr = g.createLinearGradient(0, 0, 0, 130);
        gr.addColorStop(0, "rgba(255,214,140,.55)"); gr.addColorStop(1, "rgba(255,200,120,.05)");
        g.fillStyle = gr; g.beginPath(); g.moveTo(80, 0); g.lineTo(90, 0); g.lineTo(150, 130); g.lineTo(20, 130); g.fill();
      }),
    }),
    car: () => ({
      bg: withLayer((g) => sky(g, [[0, "#0a0620"], [0.5, "#2a1148"], [0.75, "#572153"], [0.76, "#15121f"], [1, "#0a0910"]])),
      far: tile(480, 120, (g) => houses(g, 480, 120, 31, { min: 34, max: 104, wall: "#1b1038", roof: "#170d30", lit: 0.3, size: 3.5 })),
      near: tile(640, 110, (g) => houses(g, 640, 110, 47, { min: 30, max: 84, wall: "#100b22", roof: "#0c081b", lit: 0.34, size: 6 })),
      body: tile(380, 150, (g) => {
        const gr = g.createLinearGradient(0, 10, 0, 140);
        gr.addColorStop(0, "#4a5070"); gr.addColorStop(0.55, "#2b3048"); gr.addColorStop(1, "#131522");
        g.fillStyle = gr;
        g.beginPath();
        g.moveTo(6, 122); g.lineTo(8, 92); g.quadraticCurveTo(12, 76, 52, 72); g.lineTo(92, 18); g.quadraticCurveTo(100, 7, 120, 6); g.lineTo(232, 6);
        g.quadraticCurveTo(250, 7, 260, 18); g.lineTo(304, 70); g.quadraticCurveTo(356, 74, 370, 92); g.lineTo(374, 122); g.quadraticCurveTo(374, 134, 362, 134);
        g.lineTo(18, 134); g.quadraticCurveTo(6, 134, 6, 122); g.closePath();

        g.moveTo(102, 70); g.lineTo(126, 18); g.lineTo(178, 18); g.lineTo(178, 70); g.closePath();
        g.moveTo(188, 70); g.lineTo(188, 18); g.lineTo(238, 18); g.lineTo(282, 70); g.closePath();
        g.fill("evenodd");
        g.strokeStyle = "rgba(0,0,0,.45)"; g.lineWidth = 1.2;
        for (const x of [104, 183, 284]) { g.beginPath(); g.moveTo(x, 74); g.lineTo(x + (x === 104 ? 14 : 0), 128); g.stroke(); }
        g.strokeStyle = "rgba(255,255,255,.18)"; g.beginPath(); g.moveTo(14, 88); g.lineTo(366, 88); g.stroke();
        g.fillStyle = "rgba(255,255,255,.35)"; g.fillRect(162, 82, 13, 2.4); g.fillRect(262, 82, 13, 2.4);
        g.fillStyle = "#ff3b3b"; g.fillRect(6, 92, 5, 12);
        g.fillStyle = "#fff3c8"; g.beginPath(); g.ellipse(367, 98, 5, 8, 0, 0, 7); g.fill();
        g.fillStyle = "#08080d"; for (const x of [76, 304]) { g.beginPath(); g.arc(x, 130, 31, Math.PI, 0); g.fill(); }
        if (S.winter) {
          g.save(); g.beginPath(); g.moveTo(102, 70); g.lineTo(126, 18); g.lineTo(178, 18); g.lineTo(178, 70); g.closePath(); g.moveTo(188, 70); g.lineTo(188, 18); g.lineTo(238, 18); g.lineTo(282, 70); g.closePath(); g.clip();
          for (const [x, y, r] of [[104, 70, 22], [128, 18, 16], [178, 18, 17], [178, 70, 17], [188, 18, 17], [188, 70, 17], [238, 18, 16], [280, 70, 24]]) frostAt(g, x, y, r, 0.85);
          g.restore();
          snowCap(g, 112, 6, 128, 6); snowCap(g, 18, 78, 42, 5); snowCap(g, 300, 73, 46, 5); snowCap(g, 4, 121, 20, 4);
        }
      }),
      frost: withLayer((g) => {
        for (const [x, y, r] of [[0, 0, 120], [W, 0, 120], [0, 240, 95], [W, 240, 95]]) frostAt(g, x, y, r, 0.5);
        const r = seeded(5); g.strokeStyle = "rgba(235,245,255,.4)"; g.lineWidth = 0.7;
        for (const [x, y] of [[0, 0], [W, 0], [0, 236], [W, 236]]) for (let i = 0; i < 12; i++) {
          const a = Math.atan2(120 - y, 240 - x) + (r() - 0.5) * 1.9, l = 18 + r() * 34; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
          for (const q of [0.45, 0.7]) for (const d of [-0.7, 0.7]) { const bx = x + Math.cos(a) * l * q, by = y + Math.sin(a) * l * q; g.moveTo(bx, by); g.lineTo(bx + Math.cos(a + d) * l * 0.22, by + Math.sin(a + d) * l * 0.22); }
          g.stroke();
        }
      }),
      wheel: tile(54, 54, (g) => {
        g.translate(27, 27); g.fillStyle = "#0b0b10"; g.beginPath(); g.arc(0, 0, 26, 0, 7); g.fill();
        g.fillStyle = "#9aa0b4"; g.beginPath(); g.arc(0, 0, 16, 0, 7); g.fill();
        g.fillStyle = "#20222e"; for (let i = 0; i < 5; i++) { g.rotate(Math.PI * 0.4); g.beginPath(); g.ellipse(0, -9.5, 2.6, 4.6, 0, 0, 7); g.fill(); }
      }),
      dash: withLayer((g) => {
        const d = g.createLinearGradient(0, 236, 0, H); d.addColorStop(0, "#34323f"); d.addColorStop(0.15, "#1d1c25"); d.addColorStop(1, "#0b0b10");
        g.fillStyle = d; g.beginPath(); g.moveTo(0, 250); g.quadraticCurveTo(240, 226, W, 250); g.lineTo(W, H); g.lineTo(0, H); g.fill();
        g.strokeStyle = "rgba(255,255,255,.14)"; g.lineWidth = 1; g.beginPath(); g.moveTo(0, 250.5); g.quadraticCurveTo(240, 226.5, W, 250.5); g.stroke();
        for (const x of [10, 426]) for (let i = 0; i < 4; i++) { g.fillStyle = "#060609"; g.beginPath(); g.roundRect(x, 261 + i * 8, 44, 4.5, 2); g.fill(); }
        g.fillStyle = "#101016"; g.beginPath(); g.roundRect(64, 243, 352, 54, 8); g.fill(); g.strokeStyle = "#3b3a47"; g.stroke();
        g.fillStyle = "#030406"; g.beginPath(); g.roundRect(114, 247, 252, 47, 4); g.fill();
        for (const x of [88, 392]) { g.fillStyle = "#26252f"; g.beginPath(); g.arc(x, 270, 15, 0, 7); g.fill(); }
      }),
    }),

    band: () => ({
      bg: withLayer((g) => {
        sky(g, [[0, "#2b1420"], [0.6, "#4a2226"], [1, "#1a0c10"]]);
        const r = seeded(17);
        for (let y = 0; y < 212; y += 9) for (let x = (y / 9) % 2 ? -11 : 0; x < W; x += 22) {
          g.fillStyle = `rgba(${r() < 0.5 ? "255,170,130" : "0,0,0"},${(0.03 + r() * 0.08).toFixed(3)})`; g.fillRect(x + 0.6, y + 0.6, 20.6, 7.8);
        }
        for (const [x, d] of [[0, 1], [W, -1]]) for (let i = 0; i < 6; i++) {
          g.fillStyle = i % 2 ? "#571326" : "#741a33";
          g.beginPath(); g.moveTo(x + d * i * 12, 0); g.lineTo(x + d * (i + 1) * 12, 0); g.quadraticCurveTo(x + d * (i + 1) * 11, 130, x + d * (i + 1) * 12.5, 222); g.lineTo(x + d * i * 12.5, 222); g.fill();
        }
        g.fillStyle = "#07060a"; g.beginPath(); g.roundRect(91, 15, 298, 92, 4); g.fill();
        const f = g.createLinearGradient(0, 206, 0, 246);
        f.addColorStop(0, "#6d4329"); f.addColorStop(1, "#3b2116");
        g.fillStyle = f; g.beginPath(); g.moveTo(34, 206); g.lineTo(W - 34, 206); g.lineTo(W, 246); g.lineTo(0, 246); g.fill();
        g.strokeStyle = "rgba(0,0,0,.28)"; g.lineWidth = 0.8;
        for (let i = -9; i <= 9; i++) { g.beginPath(); g.moveTo(240 + i * 22, 206); g.lineTo(240 + i * 27, 246); g.stroke(); }
        g.fillStyle = "#1c0f0c"; g.fillRect(0, 246, W, 54);
        g.fillStyle = "#2a1713"; g.beginPath(); g.roundRect(290, 206, 128, 17, 3); g.fill();
        g.fillStyle = "#3d231b"; g.fillRect(290, 206, 128, 3);
        for (const x of [62, 432]) {
          g.fillStyle = "#0e0d11"; g.beginPath(); g.roundRect(x - 19, 168, 38, 46, 3); g.fill();
          g.fillStyle = "#232027"; g.fillRect(x - 15, 181, 30, 29);
          g.fillStyle = "#121015"; g.beginPath(); g.arc(x, 195, 11, 0, 7); g.fill();
          g.fillStyle = "#b99a5b"; for (let i = 0; i < 5; i++) g.fillRect(x - 13 + i * 6, 173, 2.4, 2.4);
          if (S.winter) snowCap(g, x - 20, 168, 40, 5);
        }
        if (S.winter) { snowCap(g, 90, 15, 300, 4); snowCap(g, 290, 206, 128, 3); g.fillStyle = "rgba(234,242,252,.28)"; g.beginPath(); g.moveTo(20, 222); g.lineTo(W - 20, 222); g.lineTo(W, 246); g.lineTo(0, 246); g.fill(); snowCap(g, 0, 247, W, 5); }
      }),
      top: withLayer((g) => {
        g.fillStyle = "#0b0a0e"; g.fillRect(0, 3, W, 5);
        for (const x of SPOTS) { g.fillStyle = "#1d1b22"; g.beginPath(); g.roundRect(x - 7, 6, 14, 11, 2); g.fill(); }
        if (S.winter) { snowCap(g, 0, 3, W, 3); icicles(g, 4, 8, W, 13); }
      }),

      kit: tile(124, 70, (g) => {
        const drum = (x, y, w, h) => {
          const m = g.createLinearGradient(x - w, 0, x + w, 0);
          m.addColorStop(0, "#3a0f18"); m.addColorStop(0.35, "#c0364c"); m.addColorStop(1, "#4d1420");
          g.fillStyle = m; g.beginPath(); g.roundRect(x - w, y, w * 2, h, 3); g.fill();
          g.fillStyle = "#e9e4da"; g.beginPath(); g.ellipse(x, y, w, w * 0.24, 0, 0, 7); g.fill();
          g.strokeStyle = "#b9b9c2"; g.lineWidth = 1.2; g.stroke();
        };
        g.strokeStyle = "#8d8f9a"; g.lineWidth = 1.5;
        for (const [x, y] of [[12, 12], [112, 4]]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, 60); g.moveTo(x - 7, 66); g.lineTo(x, 56); g.lineTo(x + 7, 66); g.stroke(); }
        drum(46, 18, 13, 13); drum(78, 18, 13, 13); drum(28, 34, 13, 10); drum(98, 36, 14, 26);
        g.fillStyle = "#8b2033"; g.beginPath(); g.arc(62, 48, 21.5, 0, 7); g.fill();
        g.fillStyle = "#efe9dd"; g.beginPath(); g.arc(62, 48, 18.5, 0, 7); g.fill();
      }),
      cymbal: tile(34, 10, (g) => {
        const m = g.createLinearGradient(0, 0, 34, 0);
        m.addColorStop(0, "#8f6a24"); m.addColorStop(0.4, "#ffe39a"); m.addColorStop(1, "#8a6420");
        g.fillStyle = m; g.beginPath(); g.ellipse(17, 5, 16, 2.6, 0, 0, 7); g.fill(); g.beginPath(); g.arc(17, 4, 2.6, Math.PI, 0); g.fill();
      }),

      guitar: tile(96, 60, (g) => {
        g.translate(24, 30);
        g.fillStyle = "#4b2a18"; g.beginPath(); g.roundRect(6, -3, 52, 5.4, 1); g.fill();
        g.fillStyle = "#24130b"; g.beginPath(); g.moveTo(57, -5); g.lineTo(69, -7); g.lineTo(68, 4); g.lineTo(57, 4); g.fill();
        g.fillStyle = "#d8d8de"; for (let i = 0; i < 7; i++) g.fillRect(16 + i * 6, -3, 0.8, 5.4);
        const m = g.createRadialGradient(0, 0, 2, 0, 0, 22);
        m.addColorStop(0, "#ffce6a"); m.addColorStop(0.55, "#e2702a"); m.addColorStop(1, "#5b1a10");
        g.fillStyle = m; g.beginPath(); g.moveTo(-18, -9); g.bezierCurveTo(-12, -19, 0, -10, 10, -17); g.bezierCurveTo(20, -18, 14, -6, 11, -2); g.bezierCurveTo(12, 8, 19, 15, 9, 15); g.bezierCurveTo(-2, 10, -14, 22, -20, 10); g.bezierCurveTo(-23, 2, -22, -4, -18, -9); g.fill();
        g.fillStyle = "#f4efe2"; g.beginPath(); g.ellipse(1, 1, 9, 6.5, 0.2, 0, 7); g.fill();
        g.fillStyle = "#1a1a1e"; g.fillRect(-4, -4, 2.6, 9); g.fillRect(3, -4, 2.6, 9); g.fillRect(-13, -4, 2, 9);
      }),
    }),

    cook: () => ({
      bg: withLayer((g) => {
        sky(g, [[0, "#3f5750"], [0.5, "#58736a"], [1, "#30453f"]]);
        const w = g.createRadialGradient(262, 70, 10, 262, 90, 250);
        w.addColorStop(0, "rgba(255,214,140,.62)"); w.addColorStop(0.5, "rgba(255,190,110,.2)"); w.addColorStop(1, "rgba(0,0,0,.28)");
        g.fillStyle = w; g.fillRect(0, 0, W, H);
        const r = seeded(29);
        for (let y = 0; y < 4; y++) for (let x = 0; x < 31; x++) { g.fillStyle = `hsl(40,${30 + r() * 14}%,${66 + r() * 10}%)`; g.fillRect(x * 16 + (y % 2 ? -8 : 0), 146 + y * 15, 15, 14); }
        g.fillStyle = "rgba(60,36,20,.28)"; g.fillRect(0, 146, W, 60);
        const l = g.createRadialGradient(262, 150, 10, 262, 160, 150); l.addColorStop(0, "rgba(255,226,160,.5)"); l.addColorStop(1, "rgba(255,200,120,0)");
        g.fillStyle = l; g.fillRect(60, 140, 400, 70);

        const n = g.createLinearGradient(0, 18, 0, 100); n.addColorStop(0, "#101a3c"); n.addColorStop(1, "#4a4678");
        g.fillStyle = n; g.fillRect(340, 20, 118, 80);
        for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(255,255,255,${(0.3 + r() * 0.6).toFixed(2)})`; g.fillRect(342 + r() * 114, 22 + r() * 46, 1, 1); }
        g.fillStyle = "#f6f1dc"; g.beginPath(); g.arc(434, 40, 8, 0, 7); g.fill();
        g.save(); g.beginPath(); g.rect(340, 20, 118, 80); g.clip(); g.translate(330, 60); houses(g, 140, 40, 77, { min: 10, max: 28, wall: "#171a35", roof: "#11142a", lit: 0.45, size: 3 }); g.restore();
        g.strokeStyle = "#e9ddc6"; g.lineWidth = 5; g.strokeRect(338, 18, 122, 84); g.lineWidth = 3; g.beginPath(); g.moveTo(399, 20); g.lineTo(399, 100); g.stroke();
        g.fillStyle = "#efe4cf"; g.fillRect(330, 101, 138, 6);
        if (S.winter) {
          g.save(); g.beginPath(); g.rect(340, 20, 118, 80); g.clip();
          for (const [x, y] of [[340, 20], [397, 20], [401, 20], [458, 20], [340, 100], [397, 100], [401, 100], [458, 100]]) frostAt(g, x, y, 21, 0.75);
          snowCap(g, 341, 98, 56, 6); snowCap(g, 401, 98, 56, 6); g.restore();
          g.strokeStyle = "#1f6b3c"; g.lineWidth = 6; g.beginPath(); g.arc(300, 112, 13, 0, 7); g.stroke();
          for (let i = 0; i < 7; i++) { g.fillStyle = i % 2 ? "#ffd25a" : "#d8303a"; g.beginPath(); g.arc(300 + Math.cos(i * 0.9) * 13, 112 + Math.sin(i * 0.9) * 13, 2, 0, 7); g.fill(); }
          g.fillStyle = "#d8303a"; g.beginPath(); g.moveTo(300, 125); g.lineTo(292, 121); g.lineTo(292, 130); g.lineTo(300, 125); g.lineTo(308, 121); g.lineTo(308, 130); g.fill();
        }

        for (const y of [62, 112]) { g.fillStyle = "#8a5a35"; g.fillRect(14, y, 118, 6); g.fillStyle = "rgba(0,0,0,.25)"; g.fillRect(14, y + 6, 118, 3); }
        const jar = (x, y, w2, h, c) => { g.fillStyle = "rgba(225,240,240,.35)"; g.beginPath(); g.roundRect(x, y - h, w2, h, 3); g.fill(); g.fillStyle = c; g.beginPath(); g.roundRect(x + 1.5, y - h * 0.68, w2 - 3, h * 0.64, 2); g.fill(); g.fillStyle = "#b98a55"; g.fillRect(x + 1, y - h - 3, w2 - 2, 4); };
        jar(20, 62, 16, 26, "#c8502e"); jar(40, 62, 16, 22, "#e2b04a"); jar(60, 62, 16, 28, "#7c9a4b"); jar(22, 112, 18, 24, "#e8ddc2"); jar(44, 112, 14, 19, "#6b3b22"); jar(98, 112, 20, 27, "#d88a3a");
        g.fillStyle = "#c7653c"; g.beginPath(); g.moveTo(90, 46); g.lineTo(114, 46); g.lineTo(111, 62); g.lineTo(93, 62); g.fill();
        g.strokeStyle = "#4f8f4a"; g.lineWidth = 3; g.lineCap = "round";
        for (let i = 0; i < 9; i++) { const a = -2.7 + i * 0.28; g.beginPath(); g.moveTo(102, 46); g.quadraticCurveTo(102 + Math.cos(a) * 12, 46 + Math.sin(a) * 20, 102 + Math.cos(a) * 24, 48 + Math.sin(a) * 17 + Math.abs(i - 4) * 2); g.stroke(); }
        g.fillStyle = "#7d4f9c"; g.fillRect(66, 88, 7, 24); g.fillStyle = "#3f8a8a"; g.fillRect(74, 91, 8, 21); g.fillStyle = "#d9a441"; g.fillRect(83, 86, 6, 26);

        const c = g.createLinearGradient(0, 204, 0, 216); c.addColorStop(0, "#c99560"); c.addColorStop(1, "#8d5e36");
        g.fillStyle = "#28443f"; g.fillRect(0, 214, W, 86);
        for (const [x, w2] of [[4, 106], [114, 100], [334, 142]]) { g.strokeStyle = "rgba(255,235,200,.16)"; g.lineWidth = 1.5; g.strokeRect(x + 5, 223, w2 - 10, 80); g.fillStyle = "#c9a566"; g.fillRect(x + w2 / 2 - 9, 230, 18, 3); }
        g.fillStyle = c; g.fillRect(0, 204, W, 11);
        g.fillStyle = "#1a1c20"; g.fillRect(220, 214, 112, 86); g.fillStyle = "#26292f"; g.fillRect(220, 214, 112, 15);
        g.fillStyle = "#c8cad2"; for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(234 + i * 21, 221.5, 4, 0, 7); g.fill(); }
        g.fillStyle = "#0b0c0f"; g.beginPath(); g.roundRect(230, 238, 92, 70, 5); g.fill(); g.fillStyle = "rgba(255,160,70,.32)"; g.beginPath(); g.roundRect(235, 243, 82, 62, 4); g.fill();
        g.fillStyle = "#101216"; g.fillRect(222, 201, 108, 5);
        g.strokeStyle = "#1d1f25"; g.lineWidth = 2; g.beginPath(); g.moveTo(262, 0); g.lineTo(262, 30); g.stroke();
        g.fillStyle = "#d9a441"; g.beginPath(); g.moveTo(252, 30); g.lineTo(272, 30); g.quadraticCurveTo(290, 38, 292, 52); g.lineTo(232, 52); g.quadraticCurveTo(234, 38, 252, 30); g.fill();
        g.fillStyle = "#fff4d0"; g.beginPath(); g.ellipse(262, 52, 12, 4, 0, 0, Math.PI); g.fill();
        g.fillStyle = "#b98552"; g.beginPath(); g.roundRect(20, 196, 70, 8, 3); g.fill();
        if (S.winter) {
          g.fillStyle = "#7d8290"; g.beginPath(); g.roundRect(18, 192, 76, 5, 2); g.fill();
          for (let i = 0; i < 5; i++) { g.fillStyle = "#c98a45"; g.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5 - Math.PI / 2, r2 = k % 2 || i % 2 ? 5 : 7; g.lineTo(28 + i * 14 + Math.cos(a) * r2, 187 + Math.sin(a) * r2 * 0.75); } g.fill(); g.fillStyle = i % 2 ? "#fff" : "#d8303a"; g.beginPath(); g.ellipse(28 + i * 14, 186, 2.6, 1.9, 0, 0, 7); g.fill(); }
          g.strokeStyle = "#b3202c"; g.lineWidth = 2.4; g.beginPath(); g.arc(125, 197, 4, -1.5, 1.5); g.stroke();
          g.fillStyle = "#b3202c"; g.beginPath(); g.roundRect(108, 189, 16, 15, 3); g.fill(); g.fillStyle = "#4a0d18"; g.beginPath(); g.ellipse(116, 190, 7, 1.8, 0, 0, 7); g.fill(); g.fillStyle = "#fff"; g.fillRect(108, 199, 16, 1.6); for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(110.5 + i * 3.7, 195.5, 1, 0, 7); g.fill(); }
        } else for (const [x, q, k] of [[34, 6, "#d8402f"], [48, 5, "#e25a38"], [62, 5.5, "#d8402f"]]) { g.fillStyle = k; g.beginPath(); g.arc(x, 192 - q * 0.2, q, 0, 7); g.fill(); g.fillStyle = "#4f8f4a"; g.fillRect(x - 1.5, 186 - q * 0.3, 3, 3); }
      }),
      pan: tile(110, 24, (g) => {
        g.fillStyle = "#15161a"; g.beginPath(); g.roundRect(2, 5, 40, 5, 2.5); g.fill();
        const m = g.createLinearGradient(0, 4, 0, 18); m.addColorStop(0, "#4a4d57"); m.addColorStop(1, "#17181d");
        g.fillStyle = m; g.beginPath(); g.moveTo(34, 5); g.lineTo(106, 5); g.quadraticCurveTo(100, 18, 92, 18); g.lineTo(48, 18); g.quadraticCurveTo(40, 18, 34, 5); g.fill();
        g.fillStyle = "#8a8e9a"; g.fillRect(34, 4, 72, 1.8);
      }),
      cake: tile(46, 12, (g) => {
        g.fillStyle = "#b86b24"; g.beginPath(); g.ellipse(23, 7, 22, 4.6, 0, 0, 7); g.fill();
        g.fillStyle = "#f3bf62"; g.beginPath(); g.ellipse(23, 5.4, 21.5, 4, 0, 0, 7); g.fill();
        g.fillStyle = "#d98e38"; g.beginPath(); g.ellipse(23, 5, 15, 2.5, 0, 0, 7); g.fill();
      }),

      radio: tile(136, 92, (g) => {
        const m = g.createLinearGradient(0, 0, 0, 92); m.addColorStop(0, "#b7713c"); m.addColorStop(1, "#70401f");
        g.fillStyle = m; g.beginPath(); g.roundRect(0, 4, 136, 84, 13); g.fill();
        g.strokeStyle = "rgba(255,230,180,.35)"; g.lineWidth = 1.5; g.stroke();
        g.fillStyle = "#3a2213"; g.fillRect(14, 87, 14, 5); g.fillRect(108, 87, 14, 5);
        g.fillStyle = "#0a0d10"; g.beginPath(); g.roundRect(8, 11, 120, 54, 6); g.fill();
        g.fillStyle = "#2c1a0f"; g.beginPath(); g.roundRect(40, 70, 56, 12, 4); g.fill();
        g.fillStyle = "#a88456"; for (let i = 0; i < 9; i++) g.fillRect(44 + i * 5.6, 72, 2, 8);
      }),
    }),

    roof: () => ({
      bg: withLayer((g) => {
        sky(g, [[0, "#0a0a24"], [0.35, "#2a1848"], [0.62, "#7a2f5e"], [0.74, "#d8684f"]]);
        const r = seeded(41);
        for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(255,255,255,${(0.15 + r() * 0.55).toFixed(2)})`; const q = 0.5 + r() * 0.9; g.fillRect(r() * W, r() * 90, q, q); }
        g.save(); g.translate(0, 130); houses(g, W, 80, 53, { min: 26, max: 64, wall: "#3a1d47", roof: "#33193f", lit: 0.25, size: 3 }); g.restore();
        for (const t of TOWERS) {
          const m = g.createLinearGradient(t.x, 0, t.x + t.w, 0); m.addColorStop(0, "#1a1430"); m.addColorStop(1, "#0d0a1c");
          g.fillStyle = m; g.fillRect(t.x, t.y, t.w, 210 - t.y); g.fillRect(t.x + t.w * 0.3, t.y - 6, t.w * 0.4, 7);
          g.fillStyle = "rgba(255,255,255,.055)"; for (let q = 0; q < t.rows; q++) for (let c = 0; c < 4; c++) g.fillRect(t.x + 5 + c * t.cw, 201 - q * 8, t.cw - 3, 5);
          if (S.winter) snowCap(g, t.x, t.y, t.w, 4);
        }
      }),
      front: withLayer((g) => {

        g.strokeStyle = "#15111f"; g.lineWidth = 4; for (const x of [146, 334]) { g.beginPath(); g.moveTo(x, 90); g.lineTo(x, 212); g.stroke(); }
        g.lineWidth = 1.5; g.beginPath(); g.moveTo(146, 122); g.lineTo(334, 200); g.moveTo(334, 122); g.lineTo(146, 200); g.stroke();
        g.fillStyle = "#0c0913"; g.beginPath(); g.roundRect(114, 18, 252, 82, 6); g.fill();

        const f = g.createLinearGradient(0, 208, 0, H); f.addColorStop(0, "#3b2c46"); f.addColorStop(1, "#15101d");
        g.fillStyle = f; g.fillRect(0, 208, W, 92);
        g.strokeStyle = "rgba(0,0,0,.25)"; g.lineWidth = 0.8; for (let x = -8; x <= 8; x++) { g.beginPath(); g.moveTo(240 + x * 32, 214); g.lineTo(240 + x * 52, H); g.stroke(); }
        g.fillStyle = "#54405f"; g.fillRect(0, 202, W, 5); g.fillStyle = "#2a2034"; g.fillRect(0, 207, W, 8);

        g.fillStyle = "#1b1424"; for (const x of [16, 34, 52]) g.fillRect(x, 178, 3, 32);
        g.fillStyle = "#4a2f2c"; g.fillRect(10, 142, 50, 40); g.fillStyle = "#33201f"; for (let x = 0; x < 6; x++) g.fillRect(10 + x * 9, 142, 1.5, 40);
        g.fillStyle = "#2a1a1b"; g.beginPath(); g.moveTo(6, 143); g.lineTo(35, 124); g.lineTo(64, 143); g.fill();
        for (const x of [92, 388]) { g.fillStyle = "#0b0a10"; g.beginPath(); g.roundRect(x - 17, 170, 34, 72, 3); g.fill(); for (const [y, r2] of [[186, 8], [216, 13]]) { g.fillStyle = "#1f1c28"; g.beginPath(); g.arc(x, y, r2, 0, 7); g.fill(); } if (S.winter) snowCap(g, x - 18, 170, 36, 4); }
        if (S.winter) { snowCap(g, 0, 202, W, 4); snowCap(g, 112, 18, 256, 4); icicles(g, 118, 100, 244, 13); snowCap(g, 6, 141, 58, 4); }
      }),
    }),

    beach: () => ({
      bg: withLayer((g) => {
        sky(g, [[0, "#050a22"], [0.3, "#142052"], [0.48, "#4a3a78"], [0.53, "#8f5a86"]]);
        const r = seeded(17);
        for (let i = 0; i < 150; i++) { g.fillStyle = `rgba(255,255,255,${(0.15 + r() * 0.7).toFixed(2)})`; const q = 0.4 + r() * 1.1; g.fillRect(r() * W, r() * 138, q, q); }
        const m = g.createRadialGradient(410, 46, 8, 410, 46, 70); m.addColorStop(0, "rgba(255,244,214,.55)"); m.addColorStop(1, "rgba(255,244,214,0)"); g.fillStyle = m; g.fillRect(330, 0, 150, 130);
        g.fillStyle = "#fbf3d9"; g.beginPath(); g.arc(410, 46, 17, 0, 7); g.fill(); g.fillStyle = "rgba(190,178,150,.35)"; for (const [x, y, q] of [[404, 42, 4], [415, 51, 3], [412, 38, 2]]) { g.beginPath(); g.arc(x, y, q, 0, 7); g.fill(); }
        g.fillStyle = "#1a1c40"; g.beginPath(); g.moveTo(0, 156); g.quadraticCurveTo(60, 128, 130, 150); g.lineTo(150, 158); g.lineTo(0, 158); g.fill();
        const w = g.createLinearGradient(0, 156, 0, 212); w.addColorStop(0, "#3a3468"); w.addColorStop(1, "#0c1c3c"); g.fillStyle = w; g.fillRect(0, 156, W, 60);
      }),
      sand: withLayer((g) => {
        const f = g.createLinearGradient(0, 204, 0, H); f.addColorStop(0, "#7b6350"); f.addColorStop(0.4, "#5a4639"); f.addColorStop(1, "#2a201d");
        g.fillStyle = f; g.beginPath(); g.moveTo(0, 212); g.quadraticCurveTo(120, 200, 260, 208); g.quadraticCurveTo(390, 216, W, 204); g.lineTo(W, H); g.lineTo(0, H); g.fill();
        const r = seeded(5); for (let i = 0; i < 160; i++) { g.fillStyle = r() < 0.5 ? "rgba(255,230,190,.12)" : "rgba(0,0,0,.14)"; g.fillRect(r() * W, 214 + r() * 84, 1 + r() * 2, 0.9); }
        if (S.winter) { g.fillStyle = "rgba(234,242,252,.75)"; for (const [x, y, w] of [[60, 226, 70], [410, 222, 84], [180, 292, 110], [370, 290, 90]]) { g.beginPath(); g.ellipse(x, y, w, 5, 0, 0, 7); g.fill(); } }
        g.fillStyle = "#2d1b12"; for (const [x, w] of [[104, 74], [302, 78]]) { g.beginPath(); g.roundRect(x, 246, w, 13, 6); g.fill(); g.fillStyle = "#5b3a25"; g.beginPath(); g.roundRect(x + 2, 246, w - 4, 4, 2); g.fill(); g.fillStyle = "#2d1b12"; }
        g.fillStyle = "rgba(20,14,14,.6)"; g.beginPath(); g.ellipse(FIRE[0], FIRE[1] + 4, 34, 7, 0, 0, 7); g.fill();
        for (let i = 0; i < 9; i++) { const a = i * 0.7; g.fillStyle = i % 2 ? "#6d6770" : "#57525c"; g.beginPath(); g.ellipse(FIRE[0] + Math.cos(a) * 30, FIRE[1] + 5 + Math.sin(a) * 6, 6, 4, 0, 0, 7); g.fill(); }
        g.strokeStyle = "#3b2215"; g.lineWidth = 6; g.lineCap = "round"; for (const d of [-1, 1]) { g.beginPath(); g.moveTo(FIRE[0] - 18 * d, FIRE[1] + 4); g.lineTo(FIRE[0] + 14 * d, FIRE[1] - 9); g.stroke(); }
      }),

      palm: tile(130, 200, (g) => {
        g.strokeStyle = "#17121c"; g.lineWidth = 9; g.lineCap = "round"; g.beginPath(); g.moveTo(60, 196); g.quadraticCurveTo(44, 110, 70, 46); g.stroke();
        g.fillStyle = "#121a1c";
        for (const a of [-2.95, -2.45, -1.95, -1.4, -0.85, -0.35, 0.1]) { const ex = 70 + Math.cos(a) * 56, ey = 50 + Math.sin(a) * 34 + 16, mx = 70 + Math.cos(a) * 32, my = 28 + Math.sin(a) * 26; g.beginPath(); g.moveTo(70, 46); g.quadraticCurveTo(mx, my - 6, ex, ey); g.quadraticCurveTo(mx, my + 10, 70, 46); g.fill(); }
        g.fillStyle = "#2b1a14"; for (const x of [64, 73]) { g.beginPath(); g.arc(x, 51, 4.5, 0, 7); g.fill(); }
      }),
      guitar: ART.band().guitar,
    }),
  };

  function lyricBox(L, x, y, w, h, sizes, maxRows, { align = "left", color = "#fff", a = 1, sub = false } = {}) {
    const la = L?.a ?? 1;
    if (la < 1 && !sub) lyricBox(null, x, y, w, h, sizes, maxRows, { align, color, a: a * (1 - la) });
    a *= la;
    const item = curItem(), artist = L ? "" : short(String(item?.metadata?.artist_name || item?.artists?.[0]?.name || ""));
    const lay = layoutList(L ? L.text : titleOf(item) || "♪", sizes, maxRows, w), small = Math.max(7.5, lay.size * 0.6);
    const nx = L?.next && h - lay.rows.length * lay.step >= small * 1.6 ? layoutList(L.next, [small], 1, w) : null;
    let yy = y + (h - lay.rows.length * lay.step - (artist || nx ? small * 1.4 : 0)) / 2 + lay.size * 0.92, k = 0;
    const come = L ? smooth(clamp(L.age / 260, 0, 1)) : 1;
    ctx.save(); ctx.beginPath(); ctx.rect(x - 2, y, w + 4, h); ctx.clip();
    const left = (r) => (align === "center" ? x + (w - ctx.measureText(r).width) / 2 : x);
    ctx.lineJoin = "round"; ctx.strokeStyle = "rgba(0,0,0,.6)"; ctx.lineWidth = Math.max(1.5, lay.size * 0.16); ctx.fillStyle = color;
    if (L?.prev && come < 1) {
      const pv = layoutList(L.prev, sizes, maxRows, w), r = pv.rows[pv.rows.length - 1];
      ctx.font = `800 ${pv.size}px ${FONT_LIST}`; ctx.globalAlpha = a * 0.45 * (1 - come);
      ctx.fillText(r, left(r), yy - lay.step * (0.4 + come));
    }
    yy += (1 - come) * lay.step * 0.5;
    ctx.font = `800 ${lay.size}px ${FONT_LIST}`;
    for (const r of lay.rows) {
      let xx = left(r);
      for (const word of r.split(" ")) {
        const on = L ? clamp(L.at - k++, 0, 1) : 1;
        ctx.globalAlpha = a * come; ctx.strokeText(word, xx, yy);
        if (on < 1) { ctx.globalAlpha = a * come * 0.42; ctx.fillStyle = color; ctx.fillText(word, xx, yy); }
        ctx.globalAlpha = a * come * (L ? 1 : 0.92); fillPart(word, xx, yy, on, color);
        xx += ctx.measureText(word + " ").width;
      }
      yy += lay.step;
    }
    ctx.font = `600 ${small}px ${FONT_LIST}`; ctx.fillStyle = color;
    if (artist) { ctx.globalAlpha = a * 0.6; ctx.fillText(artist, left(artist), yy - lay.size * 0.2, w); }
    else if (nx) { const r = nx.rows[0] + (nx.rows.length > 1 ? " …" : ""); ctx.globalAlpha = a * 0.4 * come; ctx.fillText(r, left(r), yy - lay.size * 0.2 + small * 0.3, w); }
    ctx.restore();
  }

  let subA = 0;
  function drawSubs(L, dt) {
    subA += ((L && cam.zoom > 1.05 && !textSeen() ? 1 : 0) - subA) * Math.min(1, dt * 7);
    if (subA < 0.02 || !L) return;
    const top = !!bubbleBox && bubbleBox[3] > 228, y0 = top ? 0 : 236;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + 64);
    g.addColorStop(top ? 1 : 0, "rgba(0,0,0,0)"); g.addColorStop(top ? 0 : 1, `rgba(0,0,0,${(0.55 * subA).toFixed(3)})`);
    ctx.fillStyle = g; ctx.fillRect(0, y0, W, 64);
    lyricBox(L, 50, top ? 6 : 244, 380, 50, [21, 18, 15, 12.5], 2, { align: "center", a: subA, sub: true });
  }

  function drawCover(x, y, w, h, key, a = 1) {
    const q = visP();
    for (const [d, al] of [[activeDeck, 1], [1 - activeDeck, smooth(q)]]) {
      const im = al > 0 && deckVis(d)[key];
      if (!im) continue;
      const k = Math.min(im.width / w, im.height / h), sw = w * k, sh = h * k;
      ctx.globalAlpha = a * al;
      ctx.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, x, y, w, h);
    }
    ctx.globalAlpha = 1;
  }

  const singing = (L, tt, playing) => (!playing ? 0 : L ? (L.at >= 0 ? Math.sin(Math.PI * (L.at % 1)) * 0.9 : 0) : (0.2 + 0.5 * energy) * Math.abs(Math.sin(tt * 6.5)));

  const STRIDE = 24, LAMPS = 124;
  const lampAt = new Map();

  function visibleLamps() {
    const dist = travel * STRIDE, out = [];
    for (let k = Math.ceil((dist - 60) / LAMPS); k * LAMPS - dist < W + 20; k++) out.push(k);
    return out;
  }
  function walkBeat(now) {
    const dist = travel * STRIDE;
    for (const k of lampAt.keys()) if (k * LAMPS - dist < -120 || k * LAMPS - dist > 700) lampAt.delete(k);

    for (let k = Math.ceil((dist - 60) / LAMPS); k * LAMPS - dist < 400; k++) if (!lampAt.has(k)) { lampAt.set(k, now); break; }
  }
  function drawWalk({ now, tt, dt, b, inten, hype, lightK, L }) {
    const dist = travel * STRIDE;
    camLayer(0.25);
    ctx.drawImage(art.bg, 0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    halo(352, 58, 62 + 10 * b, 0.35 + 0.2 * b * inten);
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;

    ctx.drawImage(art.moon.c, 322, 28 - b * 2.5, 60, 60);
    if (hype) { const q = (now % 1600) / 1600; limb([90 + q * 200, 24 + q * 50, 64 + q * 200, 17.5 + q * 50], 1.4, `rgba(255,255,255,${(1 - q).toFixed(2)})`); }
    drawParts(tt, dt);
    camLayer(0.45);
    strip(art.far, dist * 0.18, 146);
    camLayer(0.75);
    strip(art.near, dist * 0.55, 84);
    if (dr.hit > 0.03) { ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.8 * dr.hit; strip(art.near, dist * 0.55, 84); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; }
    camLayer(1);
    ctx.drawImage(art.ground, 0, 0, W, H);
    ctx.fillStyle = S.winter ? "rgba(40,60,110,.16)" : "rgba(0,0,0,.25)";
    for (let x = -(dist % 40); x < W; x += 40) ctx.fillRect(x, 232, 1.2, 24);

    for (let k = Math.floor((dist - 40) / LAMPS); k * LAMPS - dist < W + 20; k++) {
      const x = k * LAMPS - dist;
      limb([x, 246, x, 122], 3, "#05060c"); limb([x, 122, x + 4, 112, x + 18, 112], 2.4, "#05060c");
      ctx.fillStyle = "#05060c"; ctx.fillRect(x + 11, 110, 14, 4);
      if (S.winter) { snowCap(ctx, x + 10, 110, 16, 4); snowCap(ctx, x - 8, 246, 18, 4); chain(x + 4, 118, x + LAMPS, 121, 11, quality ? 8 : 5, k & 1); if (k % 3 === 0) tree(x + 62, 247, 72); }
    }
    let near = 0;
    ctx.globalCompositeOperation = "lighter";
    for (const [k, at] of lampAt) {
      const x = k * LAMPS - dist, age = now - at;

      const on = (age < 260 ? (Math.floor(age / 55) % 2 ? 0.9 : 0.15) : 1) * lightK * (0.72 + 0.28 * b * inten + (hype ? 0.25 * b : 0));
      near = Math.max(near, on * clamp(1 - Math.abs(x - 205) / 90, 0, 1));
      ctx.globalAlpha = Math.min(1, on * 0.8); ctx.drawImage(art.cone.c, x - 67, 118, 170, 130);
      halo(x + 18, 116, 26, on, SPR.warm); halo(x + 18, 150, 95, on * 0.2, SPR.warm);
      ctx.globalAlpha = Math.min(1, on * 0.5); ctx.drawImage(SPR.warm, x - 52, 238, 140, 20);
      ctx.globalAlpha = Math.min(1, on * 0.3); ctx.drawImage(SPR.warm, x + 8, 256, 20, 52);
    }
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;

    const a = (travel - 0.11 * Math.sin(travel * Math.PI * 2) + 0.5) * Math.PI, x = 205, y = 250, up = Math.abs(Math.cos(a)) * 4 * dance + 24 * hop(), lean = 2 + inten * 2, top = y - up;
    const dark = "#12162c", rim = `rgba(255,214,150,${(0.15 + 0.75 * Math.min(1, near)).toFixed(2)})`;
    ctx.fillStyle = "rgba(0,0,0,.4)"; ctx.beginPath(); ctx.ellipse(x, y + 1, 24 - 8 * hop(), 4, 0, 0, 7); ctx.fill();
    const leg = (p, c) => {
      const th = Math.sin(p) * 0.5 * dance, kn = Math.max(0, Math.cos(p)) * 0.85 * dance, hy = top - 46;
      const kx = x + Math.sin(th) * 23, ky = hy + Math.cos(th) * 23, fx = kx + Math.sin(th - kn) * 22, fy = Math.min(y - 1 - 24 * hop(), ky + Math.cos(th - kn) * 22);
      limb([x, hy, kx, ky, fx, fy], 8, c); limb([fx, fy, fx + 7, fy], 5, "#e8e8ee");
    };

    const Wk = FIG.walker, raise = mv(Wk, "pump") * dance, drum = mv(Wk, "drum") * dance, swing = 1 - raise - drum;
    const arm = (p, c) => {
      const s = Math.sin(p) * 0.55 * dance * swing + (Math.PI * 0.95 - 0.25 * b) * raise + 1.1 * drum, e = 0.7 * swing + 0.3 * raise + (0.4 - 0.9 * hitOn(EVEN)) * drum;
      const sx = x + lean, sy = top - 84, ex = sx + Math.sin(s) * 18, ey = sy + Math.cos(s) * 18;
      limb([sx, sy, ex, ey, ex + Math.sin(s + e) * 15, ey + Math.cos(s + e) * 15], 7, c);
    };
    arm(a, dark); leg(a + Math.PI, dark); leg(a, "#1b2040");
    ctx.fillStyle = "#232a4d"; ctx.beginPath(); ctx.moveTo(x - 11, top - 40); ctx.quadraticCurveTo(x - 15, top - 72, x - 7 + lean, top - 92); ctx.lineTo(x + 8 + lean, top - 92); ctx.quadraticCurveTo(x + 15, top - 70, x + 11, top - 40); ctx.fill();
    ctx.strokeStyle = rim; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x + 9 + lean, top - 91); ctx.quadraticCurveTo(x + 15, top - 70, x + 11, top - 41); ctx.stroke();
    limb([x + lean, top - 84, x + lean + 9, top - 64, x + lean + 25, top - 76], 7, "#2c355f");
    limb([x + lean + 26, top - 74, x + lean + 29, top - 85], 4.5, "#08090e");
    const hx = x + lean + 2 + b * 1.6, hy = top - 106 + b * (2.2 + 3 * mv(Wk, "bob"));
    limb([x - 5 + lean, top - 91, x - 18 + lean, top - 84 + Math.sin(tt * 5) * 3], 5, col(0, 1, 40));
    limb([x - 5 + lean, top - 92, x + 9 + lean, top - 91], 7, col(0, 1, 46));
    disc(hx, hy, 12, "#c98f6b"); disc(hx + 11.5, hy + 2, 2.4, "#c98f6b");
    ctx.fillStyle = "#1a1216"; ctx.beginPath(); ctx.arc(hx - 1, hy - 1, 13, Math.PI * 0.72, Math.PI * 1.82); ctx.quadraticCurveTo(hx + 2, hy - 5, hx - 4, hy + 3); ctx.fill();
    ctx.fillStyle = "#2a1a16"; ctx.fillRect(hx + 6, hy - 1, 3, 1.3);
    ctx.strokeStyle = "#0b0b10"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(hx - 1, hy - 1, 14, Math.PI * 1.08, Math.PI * 1.75); ctx.stroke();
    ctx.fillStyle = "#0b0b10"; ctx.beginPath(); ctx.ellipse(hx - 1, hy + 1, 5, 7, 0, 0, 7); ctx.fill();
    disc(hx - 1, hy + 1, 2.6, col(0, 0.6 + 0.4 * b, 60));
    hat(hx - 1, hy, 13, -0.1, -1);
    if (S.winter) {
      const q = (travel / 2) % 1; halo(hx + 16 + q * 16, hy + 5 - q * 9, 5 + q * 11, 0.5 * Math.sin(Math.PI * q) * dance, SPR.puff); ctx.globalAlpha = 1;
    }
    ctx.globalCompositeOperation = "lighter";
    halo(hx - 1, hy + 1, 10 + 9 * b, (0.25 + 0.5 * b) * lightK);
    ctx.globalAlpha = 1;
    for (let i = 0; i < 2; i++) {
      ctx.strokeStyle = col(i, (1 - phase) * 0.6 * inten * dance, 65); ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(hx - 1, hy, 15 + i * 6 + phase * 13, Math.PI * 0.8, Math.PI * 1.35); ctx.stroke();
    }
    halo(x + lean + 27, top - 80, 15, 0.45 * lightK);
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
    snow(dt, -26 * dance, 90);
    camLayer(0.3 + 0.7 * cam.fix);
    drawPhone(L, b);
  }

  function drawPhone(L, b) {
    ctx.save(); ctx.translate(78, 196 - b * 2); ctx.rotate(-0.06 + sway() * 0.012);
    ctx.globalCompositeOperation = "lighter"; halo(0, 0, 130, 0.16); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
    ctx.fillStyle = "#b97f5d"; ctx.beginPath(); ctx.roundRect(-70, 46, 60, 90, 24); ctx.fill();
    ctx.fillStyle = "#05060a"; ctx.beginPath(); ctx.roundRect(-61, -98, 122, 224, 17); ctx.fill();
    ctx.strokeStyle = "#4b5068"; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.save(); ctx.beginPath(); ctx.roundRect(-56, -93, 112, 214, 13); ctx.clip();
    ctx.fillStyle = "#12131c"; ctx.fillRect(-56, -93, 112, 214);
    drawCover(-56, -93, 112, 214, "blur", 0.75);
    ctx.fillStyle = "rgba(0,0,0,.42)"; ctx.fillRect(-56, -93, 112, 214);
    const c = L ? 28 : 96;
    ctx.save(); ctx.beginPath(); ctx.roundRect(-48, -78, c, c, 4); ctx.clip(); ctx.fillStyle = "rgba(255,255,255,.08)"; ctx.fillRect(-48, -78, c, c); drawCover(-48, -78, c, c, "img"); ctx.restore();
    ctx.restore();
    if (L) {
      const item = curItem();
      ctx.fillStyle = "#fff"; ctx.font = `700 8.5px ${FONT_LIST}`; ctx.fillText(short(titleOf(item)), -15, -66, 64);
      ctx.globalAlpha = 0.65; ctx.font = `500 7.5px ${FONT_LIST}`; ctx.fillText(short(String(item?.metadata?.artist_name || "")), -15, -55, 64); ctx.globalAlpha = 1;
      lyricBox(L, -48, -42, 96, 104, [17, 14.5, 12.5, 10.5], 5);
    } else lyricBox(null, -48, 22, 96, 44, [13, 11.5, 10], 2);
    ctx.fillStyle = "rgba(255,255,255,.25)"; ctx.fillRect(-48, 72, 96, 2.4);
    ctx.fillStyle = "#fff"; ctx.fillRect(-48, 72, 96 * clamp(getProg() / Math.max(1, getDur()), 0, 1), 2.4);
    ctx.fillStyle = "#c98f6b"; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.roundRect(51, 24 + i * 19, 16, 14, 7); ctx.fill(); }
    ctx.beginPath(); ctx.roundRect(-70, 62, 20, 60, 9); ctx.fill();
    ctx.restore();
  }

  const FRIENDS = [
    { x: 163, y: 49, r: 11.5, skin: "#a86f4c", hair: "#2b1a14", long: true, top: 2, ph: 1.1 },
    { x: 133, y: 47, r: 12.5, skin: "#e0aa86", hair: "#b5632f", long: false, top: 1, ph: 0.2 },
    { x: 243, y: 49, r: 11.5, skin: "#7b4f37", hair: "#15100e", long: false, top: 0, ph: 2.3 },
    { x: 213, y: 47, r: 12.5, skin: "#d69c78", hair: "#3a2419", long: true, top: 2, ph: 3.2 },
  ];
  const FRIEND_FIG = [FIG.f0, FIG.f1, FIG.f2, FIG.f3], WINDOW_ARMS = [[120, FRIENDS[1], 1, FIG.a1], [199, FRIENDS[3], 0.6, FIG.a3]];
  const streaks = Array.from({ length: 18 }, (_, i) => ({ x: rnd(0, W), y: i < 11 ? rnd(112, 196) : rnd(252, 292), l: rnd(26, 90), v: rnd(0.8, 1.7) }));
  function drawCar({ tt, dt, b, inten, hype, playing, lightK, L }) {
    const dist = travel * 60, speed = (dt * 60000 / beatMs) * dance * 4.2 * (1 - 0.8 * dr.hush) * (1 + 3 * dr.hit);
    const depth = (d) => { camLayer(d); ctx.translate(0, -34); };
    ctx.save(); depth(0.25);
    ctx.drawImage(art.bg, 0, 0, W, H);
    depth(0.45);
    strip(art.far, dist * 0.12, 108);
    depth(0.75);
    strip(art.near, dist * 0.5, 118);
    ctx.globalCompositeOperation = "lighter";
    if (dr.hit > 0.03) { ctx.globalAlpha = 0.8 * dr.hit; strip(art.near, dist * 0.5, 118); ctx.globalAlpha = 1; }
    depth(1);

    for (let i = 0; i < (quality >= 2 ? streaks.length : 14); i++) {
      const s = streaks[i], len = s.l * (0.6 + inten) * (hype ? 1.5 : 1) * (1 + 2.5 * dr.hit), road = s.y > 250;
      s.x -= speed * s.v;
      if (s.x < -len) { s.x = W + rnd(0, 120); s.l = rnd(26, 90); }
      ctx.fillStyle = col(i % 3, (0.22 + 0.5 * b * inten) * lightK * (road ? 0.35 : 1), 64);
      ctx.fillRect(s.x, s.y, len, road ? 1.4 : 2.4);
    }
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
    if (S.winter) { ctx.fillStyle = "#93a6ca"; ctx.fillRect(0, 226, W, 9); ctx.fillStyle = "rgba(190,208,236,.18)"; ctx.fillRect(0, 256, W, 4); ctx.fillRect(0, 290, W, 12); }
    ctx.fillStyle = "rgba(235,235,245,.5)";
    for (let x = -((dist * 3) % 90); x < W; x += 90) ctx.fillRect(x, 278, 42, 3);

    const jump = hop() * 26, cx = 52 + 10 * hop(), cy = 110 + Math.sin(tt * 9) * 0.5 * dance - b * 2.2 * (0.4 + inten) - jump;
    if (hype) { ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = Math.min(1, (0.35 + 0.5 * b) * lightK); ctx.fillStyle = col(1, 0.55, 58); ctx.beginPath(); ctx.ellipse(242, 268, 180, 8, 0, 0, 7); ctx.fill(); ctx.drawImage(SPR.glow, 60, 244, 360, 46); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; }
    if (S.pyro && (dr.hit > 0.05 || hype)) {
      ctx.globalCompositeOperation = "lighter";
      const l = 70 * dr.hit + 22 * b * (hype ? 1 : 0);
      for (let k = 0; k < 6; k++) { const z = (30 - k * 3) * (0.75 + 0.25 * Math.sin(tt * 45 + k)); ctx.globalAlpha = clamp(l / 30, 0, 1) * (1 - k / 8); ctx.drawImage(SPR.flame, cx + 6 - k / 6 * l - z / 2, cy + 126 - z / 2, z, z); }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    }
    ctx.fillStyle = "rgba(0,0,0,.55)"; ctx.beginPath(); ctx.ellipse(242, 268, 188, 9, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "rgba(12,9,20,.72)"; ctx.beginPath(); ctx.moveTo(cx + 100, cy + 72); ctx.lineTo(cx + 124, cy + 16); ctx.lineTo(cx + 238, cy + 16); ctx.lineTo(cx + 284, cy + 72); ctx.fill();
    ctx.globalCompositeOperation = "lighter"; halo(cx + 262, cy + 66, 42, (0.35 + 0.4 * b) * lightK, SPR.warm); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = "#08080c"; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(cx + 264, cy + 66, 4, 12, -0.35, 0, 7); ctx.stroke();
    const sing = playing ? 0.35 + 0.65 * energy : 0, voice = L && singing(L, tt, playing);
    for (let i = 0; i < FRIENDS.length; i++) {

      const f = FRIENDS[i], F = FRIEND_FIG[i], sg = mv(F, "sing");
      const x = cx + f.x + sway(f.ph * 0.04) * (1.5 + 3 * inten) * (1 + 1.6 * mv(F, "side")) + mv(F, "lean") * (i % 2 ? 4 : -4);
      const y = cy + f.y - pulse(f.ph * 0.04) * (2 + 3 * inten + (hype ? 3 : 0)) * (1 + 1.2 * mv(F, "bounce")) - 2 * sg, r = f.r;
      ctx.fillStyle = col(f.top, 1, 34); ctx.beginPath(); ctx.ellipse(cx + f.x - 1, cy + 76, 17, 18, 0, Math.PI, 0); ctx.fill();
      if (f.long) {
        ctx.fillStyle = f.hair; ctx.beginPath(); ctx.moveTo(x + 2, y - r);
        ctx.quadraticCurveTo(x - r * 2.3, y - 4 + Math.sin(tt * 11 + f.ph) * 3, x - r * 1.9, y + 13 + Math.sin(tt * 8 + f.ph) * 3);
        ctx.quadraticCurveTo(x - 4, y + 10, x, y + 4); ctx.fill();
      }
      disc(x, y, r, f.skin); disc(x + r * 0.97, y + 1.5, 2.1, f.skin);
      ctx.fillStyle = f.hair; ctx.beginPath(); ctx.arc(x - 1, y - 1.5, r + 0.6, Math.PI * 0.85, Math.PI * 1.85); ctx.quadraticCurveTo(x, y - 3, x - 5, y + 3); ctx.fill();
      ctx.strokeStyle = "#20120e"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x + r * 0.5, y - 0.5, 1.7, Math.PI, 0); ctx.stroke();
      const open = (L ? voice : sing * (0.45 + 0.55 * Math.abs(Math.sin(tt * 6.5 + f.ph * 0.6)))) * (0.55 + 0.6 * sg);
      ctx.fillStyle = "#4a1218"; ctx.beginPath(); ctx.ellipse(x + r * 0.58, y + r * 0.46, 2.8, 0.7 + 3.6 * open, -0.1, 0, 7); ctx.fill();
      hat(x, y + 1, r * 0.95, -0.12, -1);
    }
    put(art.body, cx, cy, 380, 150);
    if (S.winter) {
      ctx.save(); ctx.translate(cx + 122, cy - 20); ctx.rotate(1.52 + sway(0.1) * 0.012); tree(0, 0, 100); ctx.restore();
      limb([cx + 141, cy + 5, cx + 144, cy - 48], 1.4, "#c9a25a"); limb([cx + 186, cy + 5, cx + 188, cy - 34], 1.4, "#c9a25a");
      chain(cx + 48, cy + 77, cx + 183, cy + 79, 4, 9); chain(cx + 183, cy + 79, cx + 318, cy + 78, 4, 9, 1);
    }

    const wave = sway() * 12, high = hype ? 1 : 0.25 + 0.4 * inten;
    for (const [dx, f, k, A] of WINDOW_ARMS) {
      const rest = mv(A, "rest"), pump = mv(A, "pump"), wv = mv(A, "wave"), h = high * wv + pump;
      const x = cx + dx, ex = x - 14 * k, ey = cy + 62 - 14 * h, hx = ex + (wave * k - 4) * wv - 4 * pump + 6 * rest, hy = ey - 12 * (1 - rest) - 32 * h + b * 4 * wv - 10 * b * pump + 6 * rest;
      limb([x, cy + 72, ex, ey], 7, col(f.top, 1, 36)); limb([ex, ey, hx, hy], 5.5, f.skin); disc(hx, hy - 2, 4, f.skin);
    }
    for (const x of [76, 304]) { ctx.save(); ctx.translate(cx + x, 244 - jump * 0.75); ctx.rotate(dist * 0.12); ctx.drawImage(art.wheel.c, -27, -27, 54, 54); ctx.restore(); }

    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = Math.min(1, 0.5 * lightK); ctx.drawImage(SPR.warm, cx + 356, cy + 72, 120, 52);
    halo(cx + 8, cy + 98, 16 + 8 * b, 0.35 * lightK, SPR.flame);

    const q = (travel / 2) % 1, lx = W + 60 - q * (W + 120);
    halo(lx, 84, 30, 0.8 * lightK * dance, SPR.warm); halo(lx, 150, 88, (0.2 + 0.2 * inten) * lightK * dance, SPR.warm);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    drawBits(dt);
    snow(dt, -190 * dance * (1 + 2 * dr.hit), 80, 0, 0, W, 300);
    ctx.restore();

    camLayer(cam.fix);
    if (S.winter) ctx.drawImage(art.frost, 0, 0, W, H);
    put(art.dash);
    if (S.winter) snowCap(ctx, 2, 250, 44, 4), snowCap(ctx, W - 46, 250, 44, 4);
    ctx.globalAlpha = 0.14 + 0.1 * b; ctx.fillStyle = col(0, 1, 58); ctx.fillRect(116, 249, 248, 43); ctx.globalAlpha = 1;
    for (let i = 0; i < 7; i++) {
      eqH[i] += (eqT[i] * (0.35 + 0.65 * b) - eqH[i]) * Math.min(1, dt * 12);
      ctx.fillStyle = col(0, 0.9, 64); ctx.fillRect(122 + i * 4.6, 287 - 30 * eqH[i] * dance, 3.2, 1 + 30 * eqH[i] * dance);
    }
    lyricBox(L, 162, 249, 196, 43, [17, 14.5, 12, 10], 2, { align: "center", color: col(0, 1, 78) });
    for (const [x, t2] of [[88, travel * 0.3], [392, 2 - 4 * inten]]) { ctx.strokeStyle = col(1, 0.5 + 0.5 * b, 60); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, 270, 17, 0, 7); ctx.stroke(); limb([x + Math.cos(t2) * 5, 270 + Math.sin(t2) * 5, x + Math.cos(t2) * 11, 270 + Math.sin(t2) * 11], 2.4, "#fff"); }
  }

  const SPOTS = [70, 155, 240, 325, 410];

  function head(x, y, r, { skin, hair, long }, mouth, tilt) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(tilt);
    if (long) { ctx.fillStyle = hair; ctx.beginPath(); ctx.ellipse(0, r * 0.55, r * 1.3, r * 1.75, 0, 0, 7); ctx.fill(); }
    ctx.fillStyle = skin; ctx.fillRect(-r * 0.36, r * 0.5, r * 0.72, r);
    disc(0, 0, r, skin);
    ctx.fillStyle = hair; ctx.beginPath(); ctx.arc(0, -r * 0.12, r * 1.06, Math.PI * 0.94, Math.PI * 2.06); ctx.quadraticCurveTo(r * 0.5, -r * 0.45, -r * 0.1, -r * 0.5); ctx.quadraticCurveTo(-r * 0.7, -r * 0.4, -r * 1.04, r * 0.1); ctx.fill();
    ctx.strokeStyle = "#20120e"; ctx.lineWidth = r * 0.13; ctx.lineCap = "round";
    for (const d of [-1, 1]) { ctx.beginPath(); ctx.arc(d * r * 0.38, r * 0.05, r * 0.17, Math.PI, 0); ctx.stroke(); }
    ctx.fillStyle = "#4a1218"; ctx.beginPath(); ctx.ellipse(0, r * 0.52, r * 0.27, r * (0.06 + 0.26 * mouth), 0, 0, 7); ctx.fill();
    hat(0, 0, r, 0, x < 240 ? -1 : 1);
    ctx.restore();
  }
  const SINGER = { skin: "#c98f6b", hair: "#1d1214", long: true }, GUITARIST = { skin: "#e3b08c", hair: "#8e4a22", long: true }, DRUMMER = { skin: "#8a5a3f", hair: "#120d0c", long: false };
  function drawBand({ now, tt, b, inten, hype, playing, lightK, L }) {
    camLayer(0.75);
    ctx.drawImage(art.bg, 0, 0, W, H);

    ctx.save(); ctx.beginPath(); ctx.rect(96, 20, 288, 82); ctx.clip();
    ctx.fillStyle = "#08070b"; ctx.fillRect(96, 20, 288, 82);
    drawCover(96 - 6 * b, 20 - 2 * b, 288 + 12 * b, 82 + 4 * b, "blur", 0.9);
    ctx.fillStyle = `rgba(0,0,0,${(0.5 - 0.12 * b).toFixed(3)})`; ctx.fillRect(96, 20, 288, 82);
    ctx.restore();
    lyricBox(L, 106, 22, 268, 78, [23, 19, 15, 12], 3, { align: "center" });

    ctx.globalCompositeOperation = "lighter";
    const op = clamp((0.16 + 0.4 * b * (0.3 + inten) + (hype ? 0.25 : 0)) * lightK, 0, 1);
    SPOTS.forEach((x, i) => {
      const a = Math.sin(tt * (0.5 + inten) + i * 1.3) * 0.22 + (240 - x) / 900 * (beamPattern % 2 ? 1 : -1);
      ctx.save(); ctx.translate(x, 15); ctx.rotate(a);
      const g = ctx.createLinearGradient(0, 0, 0, 250);
      g.addColorStop(0, col(i % 3, 0.75 * op)); g.addColorStop(0.6, col(i % 3, 0.2 * op)); g.addColorStop(1, col(i % 3, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(3, 0); ctx.lineTo(36, 250); ctx.lineTo(-36, 250); ctx.fill();
      ctx.restore();
      halo(x, 16, 9 + 4 * b, 0.4 + op);
    });
    halo(232, 160, 120, 0.2 * lightK, SPR.warm);
    ctx.globalAlpha = Math.min(1, 0.35 * lightK); ctx.drawImage(SPR.warm, 150, 214, 170, 34);
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
    ctx.drawImage(art.top, 0, 0, W, H);
    for (const [x0, x1, y0, y1] of [[0, 91, 30, 18], [389, W, 18, 30]]) chain(x0, y0, x1, y1, 12, 6);
    chain(91, 106, 240, 107, 5, 10); chain(240, 107, 389, 106, 5, 10, 1);
    tree(28, 240, 104); tree(W - 22, 240, 104);

    camLayer(1);
    if (S.pyro) for (const x of [52, 196, 284, 428]) flames(x, 238, 105 * flameE + (hype ? 16 * b : 0), 34, tt);
    const sw = sway(), sing = singing(L, tt, playing);

    const D = FIG.drums, ph4 = ((barIdx % 4) + 4) % 4, nodK = mv(D, "nod");
    const fill = heat > 0.35 ? (ph4 === 3 ? smooth(clamp((bt.q - 0.5) * 6, 0, 1)) : ph4 === 0 && barIdx > 0 ? 1 - smooth(clamp(bt.q * 8, 0, 1)) : 0) : 0;
    const snare = hitOn(EVEN), crash = Math.max(hitOn(ONE), dr.hit, mv(D, "ride") * (0.55 + 0.45 * b) * (1 - fill));
    const dx = 350 + sw * 1.5, dy = b * (2.5 + 2.5 * nodK) - 6 * hop();
    limb([dx, 190, dx, 152 + dy], 24, "#23262f");
    head(dx, 133 + dy, 9.5, DRUMMER, hype ? 0.7 : 0.15, sw * 0.12 + nodK * b * 0.15);
    const cym = (x, y, hit, w) => { ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(tt * 26) * 0.2 * hit + 0.06); ctx.drawImage(art.cymbal.c, -w, -5, w * 2, 10); ctx.restore(); };
    cym(300, 166, b * 0.5, 14); cym(400, 156, crash, 18);
    put(art.kit, 288, 154 + b * 0.6, 124, 70);
    ctx.save(); ctx.beginPath(); ctx.arc(350, 202 + b * 0.6, 18.5, 0, 7); ctx.clip(); drawCover(331, 183, 38, 38, "img", 0.95); ctx.restore();
    ctx.strokeStyle = col(0, 0.5 + 0.5 * b, 66); ctx.lineWidth = 2 + b * 1.5; ctx.beginPath(); ctx.arc(350, 202 + b * 0.6, 20 + b, 0, 7); ctx.stroke();
    const stick = (sx, ex, ey, tx, ty) => { limb([sx, 154 + dy, (sx + ex) / 2 + (sx < dx ? -7 : 7), 170, ex, ey], 7, "#2d313d"); disc(ex, ey, 3.4, DRUMMER.skin); limb([ex, ey, tx, ty], 1.6, "#e8cf9c"); };
    const tom = lerp(320, 378, bt.q), lL = Math.abs(Math.sin(Math.PI * bt.q * 8)), lR = Math.abs(Math.cos(Math.PI * bt.q * 8));
    stick(dx - 11, lerp(317, tom - 10, fill), lerp(168 - 7 * (1 - b), 168 - 6 * lL, fill), lerp(301, tom - 4, fill), lerp(165 - 22 * (1 - b), 177 - 12 * lL, fill));
    stick(dx + 11, lerp(lerp(344, 384, crash), tom + 10, fill), lerp(176 - 12 * (1 - snare) - 10 * crash, 168 - 6 * lR, fill), lerp(lerp(322, 398, crash), tom + 4, fill), lerp(lerp(187 - 26 * (1 - snare), 155, crash), 177 - 12 * lR, fill));

    const G = FIG.guitar, riff = mv(G, "riff"), neck = mv(G, "neck"), bang = mv(G, "bang");
    const up = hop() * 20 + mv(G, "jump") * hitOn(ONE) * 16;
    ctx.save(); ctx.translate(0, -up);
    const gx = 130 + sw * 4, gy = b * 4, na = -0.36 + sw * 0.07 - 0.32 * neck;
    limb([gx - 3, 188 + gy * 0.6, gx - 14, 212, gx - 17, 234], 10, "#1d2233"); limb([gx + 5, 188 + gy * 0.6, gx + 13, 212, gx + 15, 234 - 5 * (1 - b) * inten], 10, "#252b40");
    limb([gx - 17, 235, gx - 23, 236], 6, "#e9e4da"); limb([gx + 15, 236 - 5 * (1 - b) * inten, gx + 22, 236], 6, "#e9e4da");
    ctx.fillStyle = "#15161d"; ctx.beginPath(); ctx.moveTo(gx - 15, 146 + gy); ctx.quadraticCurveTo(gx, 140 + gy, gx + 15, 146 + gy); ctx.lineTo(gx + 11, 192 + gy * 0.6); ctx.lineTo(gx - 11, 192 + gy * 0.6); ctx.fill();
    head(gx + 1 + sw * 2, 130 + gy + b * (3 + 4 * bang), 10, GUITARIST, 0.1 + 0.3 * b, 0.1 + b * (0.16 + 0.3 * bang) + sw * 0.08);
    const strum = lerp(b, Math.abs(Math.sin(phase * Math.PI * 2)), riff);
    ctx.save(); ctx.translate(gx - 2, 176 + gy); ctx.rotate(na); put(art.guitar, -24, -30, 96, 60);
    if (sharp()) { ctx.strokeStyle = "rgba(240,232,210,.6)"; ctx.lineWidth = 0.3; ctx.beginPath(); for (let i = 0; i < 4; i++) { const v = Math.sin(tt * 90 + i) * 0.25 * strum; ctx.moveTo(-13, -2.1 + i * 1.4); ctx.quadraticCurveTo(22, -2.1 + i * 1.4 + v, 58, -2.1 + i * 1.4); } ctx.stroke(); }
    ctx.restore();
    const fret = 36 + 8 * Math.sin(Math.floor(travel / (riff > 0.5 ? 1 : 4)) * 2.1), fx = gx - 2 + Math.cos(na) * fret, fy = 176 + gy + Math.sin(na) * fret;
    limb([gx + 13, 149 + gy, gx + 29, 170 + gy, fx, fy + 2], 7.5, "#20222c"); disc(fx, fy, 3.8, GUITARIST.skin);
    const py = 170 + gy + 12 * strum;
    limb([gx - 13, 149 + gy, gx - 24, 168 + gy, gx - 3, py], 7.5, "#20222c"); disc(gx - 2, py, 3.8, GUITARIST.skin);
    ctx.restore();

    const Sg = FIG.singer, wP = mv(Sg, "point"), wF = mv(Sg, "fist");
    const x = 232 + sw * (3 + 3 * inten) * (1 + mv(Sg, "sway")), y = b * 3 - 13 * hop(0.05), ms = sw * 0.05;
    armUp += ((hype ? 1 : mv(Sg, "up")) - armUp) * (1 - Math.exp(-softDt * 6));
    limb([x - 4, 188 + y, 224, 212, 222, 234], 10, "#191b26"); limb([x + 4, 188 + y, 241, 212, 244, 234], 10, "#20232f");
    limb([222, 235, 217, 236], 6, "#f2ede2"); limb([244, 235, 250, 236], 6, "#f2ede2");
    const mx = 244 + ms * 90, my = 145;
    limb([254, 237, mx + 2, my + 4], 2, "#9b9ca6"); limb([244, 238, 264, 238], 2.4, "#5d5e68");
    head(x, 130 + y, 10.5, SINGER, Math.max(sing, mouth(now)), sw * 0.13);
    ctx.fillStyle = col(0, 1, 44); ctx.beginPath(); ctx.moveTo(x - 14, 147 + y); ctx.quadraticCurveTo(x, 141 + y, x + 14, 147 + y); ctx.lineTo(x + 10, 170 + y); ctx.lineTo(x + 14, 196 + y * 0.6); ctx.lineTo(x - 14, 196 + y * 0.6); ctx.lineTo(x - 10, 170 + y); ctx.fill();
    ctx.strokeStyle = col(1, 0.7, 74); ctx.lineWidth = 1.2; ctx.stroke();
    const free = (1 - armUp) * (1 - armUp), hy0 = lerp(184 + y, 112 - b * 9, armUp);
    const hx = x - 24 - 6 * armUp + sw * 7 - 22 * wP * free + 4 * wF * free, hy = hy0 + (142 + y - 3 * b - hy0) * wP * free + (118 + y - 14 * hitOn(ODD) - hy0) * wF * free;
    limb([x - 12, 149 + y, x - 26, lerp(168, 142, Math.max(armUp, (wP + wF) * free)) + y, hx, hy], 7, col(0, 1, 38)); disc(hx, hy, 3.8, SINGER.skin);
    limb([x + 12, 149 + y, x + 25, 163 + y, mx + 2, my + 7], 7, col(0, 1, 38)); disc(mx + 2, my + 6, 3.8, SINGER.skin);
    limb([mx - 2, my - 3, mx + 2, my + 5], 4, "#24252c"); disc(mx - 3, my - 5, 4, "#b9bac4");
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 12; i++) halo(26 + i * 39, 245, 10 + 6 * b, (0.22 + 0.4 * b * ((i + bt.k) % 2 ? 1 : 0.4)) * lightK, SPR.warm);
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
    camLayer(1.4);
    drawCrowd(tt, b, hype, inten, (now - jumpAt) / (beatMs * 0.85));
    camLayer(1);
    snow(softDt, 5, 55);
    drawBits(softDt);
  }
  let armUp = 0;

  function drawCook({ tt, dt, b, inten, hype, playing, lightK, L }) {
    camLayer(0.8);
    ctx.drawImage(art.bg, 0, 0, W, H);
    const sw = sway(), sing = singing(L, tt, playing);
    ctx.globalCompositeOperation = "lighter";
    halo(262, 66, 120 + 10 * b, (0.24 + 0.12 * b) * lightK, SPR.warm); halo(262, 52, 26, 0.8 * lightK, SPR.warm);
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;

    snow(dt, 4, 34, 340, 20, 118, 79);
    if (S.winter) { ctx.strokeStyle = "#e9ddc6"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(399, 20); ctx.lineTo(399, 100); ctx.stroke(); }
    chain(338, 17, 399, 17, 7, 6); chain(399, 17, 460, 17, 7, 6, 1); chain(14, 68, 132, 68, 5, 9);

    const scare = hop(0.08), cy = 101 - b * 1.6 - 20 * scare;
    limb([359, 98 - 20 * scare, 352, lerp(106, 70, scare), 351 + sw * 5, lerp(117, 56, scare), 356 + sw * 9, lerp(122, 46, scare)], 3.4, "#16131b");
    ctx.fillStyle = "#16131b"; ctx.beginPath(); ctx.ellipse(366, cy - 9, 9, 11, 0, 0, 7); ctx.fill();
    disc(368 + sw * 1.5, cy - 23, 6.6, "#16131b");
    for (const d of [-1, 1]) { const ex = 368 + sw * 1.5 + d * 4; ctx.beginPath(); ctx.moveTo(ex - 2.6, cy - 27); ctx.lineTo(ex + d, cy - 34); ctx.lineTo(ex + 2.6, cy - 26); ctx.fill(); }
    hat(368 + sw * 1.5, cy - 23, 6, 0, 1);
    tree(438, 298, 88);

    put(art.radio, 336, 114 - b * 1.2, 136, 92);
    const ry = 114 - b * 1.2;
    ctx.globalAlpha = 0.16 + 0.08 * b; ctx.fillStyle = col(0, 1, 60); ctx.beginPath(); ctx.roundRect(344, ry + 11, 120, 54, 6); ctx.fill(); ctx.globalAlpha = 1;
    lyricBox(L, 349, ry + 12, 110, 52, [15, 13, 11.5, 10], 3, { align: "center", color: col(0, 1, 80) });
    for (const [x, a] of [[356, travel * 0.4], [452, -travel * 0.25]]) { disc(x, ry + 76, 7, "#e8d3a6"); limb([x, ry + 76, x + Math.cos(a) * 5, ry + 76 + Math.sin(a) * 5], 1.6, "#5a3517"); }

    const lid = clamp(dr.age / 0.95, 0, 1), rattle = dr.up * Math.sin(tt * 60) * 2.2;
    ctx.fillStyle = "#b8453a"; ctx.beginPath(); ctx.roundRect(302, 180, 30, 21, [2, 2, 5, 5]); ctx.fill(); ctx.fillRect(299, 184, 36, 3);
    ctx.save(); ctx.translate(317 + rattle, 179 - 3.5 * b - Math.abs(rattle) - 400 * lid * (1 - lid) * dr.s * 0.75); ctx.rotate(sw * 0.07 * (0.4 + inten) + lid * 12.566); ctx.fillStyle = "#d6584a"; ctx.beginPath(); ctx.ellipse(0, 0, 16, 5, 0, Math.PI, 0); ctx.fill(); disc(0, -6, 2.2, "#2a1512"); ctx.restore();

    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 9; i++) { const h = (4 + 3.5 * b + Math.sin(tt * 17 + i * 2) * 1.2 + 5 * dr.up) * (1 - 0.85 * dr.hush); ctx.fillStyle = "rgba(70,130,255,.75)"; ctx.beginPath(); ctx.ellipse(236 + i * 6, 201 - h / 2, 2, h, 0, 0, 7); ctx.fill(); }
    halo(260, 200, 34, (0.25 + 0.25 * b) * lightK);
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;

    camLayer(1);

    const air = Math.min(0.5, 950 / bt.barMs), u = clamp((bt.q - 1 + air) / air, 0, 1), throwIt = Math.exp(-Math.pow((bt.q - 1 + air) / 0.05, 2)) * dance;
    const py = 184 + 1.5 * b - 10 * throwIt, px = 203 + sw * 2 + 3 * throwIt;
    const fly = soft("cakeY", 4 * u * (1 - u) * (58 + 22 * inten) * dance, 0.12), turn = soft("cakeR", u * Math.PI * 2 * (dance > 0.5 ? 1 : 0), 0.12);
    ctx.save(); ctx.translate(px + 70, py + 3 - Math.max(0, fly)); ctx.rotate(turn); ctx.drawImage(art.cake.c, -23, -6, 46, 12); ctx.restore();
    if (S.pyro) flames(px + 70, py + 2, 120 * flameE + (hype ? 22 * b : 0), 52, tt);
    put(art.pan, px, py, 110, 24);

    const x = 172 + sw * 4.5 * (0.7 + 0.6 * heat), y = 5 * b - 12 * hop(), lean = 4 + 2 * inten, hipX = 170 - sw * 3 * (0.7 + 0.6 * heat);
    ctx.fillStyle = "#39466b"; ctx.beginPath(); ctx.moveTo(hipX - 20, 206 + y); ctx.lineTo(hipX + 20, 206 + y); ctx.lineTo(hipX + 18, H); ctx.lineTo(hipX - 18, H); ctx.fill();
    const spoon = hype || L ? 1 : 0; armUp += (spoon - armUp) * (1 - Math.exp(-dt * 6));
    const wool = "#ead9bd", wool2 = "#d3be9d", skin = "#d39c78";

    const Ck = FIG.cook, tap = mv(Ck, "tap") * (1 - armUp), wave = mv(Ck, "wave") * (1 - armUp);
    let lx = x + lerp(52, 35, armUp), ly2 = lerp(150 - 13 * b, 113 - 3 * b, armUp) + y;
    lx += (x + 62 - lx) * tap + (x + 30 + 10 * sw - lx) * wave;
    ly2 += (172 + y - 9 * hitOn(EVEN) - ly2) * tap + (86 + y + 4 * b - ly2) * wave;
    const A = ik(x + 10, 128 + y, lx, ly2, 1); limb([x + 10, 128 + y, A[0], A[1], A[2], A[3]], 12, wool2); disc(A[2], A[3], 5.5, skin);
    const sx = A[2] + lerp(9, -3, armUp), sy = A[3] - lerp(26, 17, armUp);
    limb([A[2] - 2, A[3] + 9, sx, sy], 3, "#b27b45"); ctx.fillStyle = "#c48d55"; ctx.beginPath(); ctx.ellipse(sx, sy - 4, 4.6, 7, 0.2, 0, 7); ctx.fill();

    ctx.fillStyle = wool; ctx.beginPath(); ctx.moveTo(hipX - 21, 216 + y); ctx.quadraticCurveTo(x - 29, 150 + y, x - 17 + lean, 118 + y); ctx.quadraticCurveTo(x + lean, 109 + y, x + 14 + lean, 118 + y); ctx.quadraticCurveTo(x + 25, 160 + y, hipX + 21, 216 + y); ctx.fill();
    ctx.fillStyle = col(0, 1, 42); ctx.beginPath(); ctx.moveTo(x + 2 + lean, 136 + y); ctx.lineTo(x + 17 + lean, 135 + y); ctx.quadraticCurveTo(x + 25, 165 + y, hipX + 23, 182 + y); ctx.lineTo(hipX + 21, 270); ctx.lineTo(hipX - 9, 270); ctx.lineTo(hipX - 7, 184 + y); ctx.quadraticCurveTo(x - 2, 160 + y, x + 2 + lean, 136 + y); ctx.fill();
    ctx.strokeStyle = col(0, 1, 34); ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(x + 4 + lean, 136 + y); ctx.lineTo(x - 2 + lean, 115 + y); ctx.moveTo(hipX - 6, 186 + y); ctx.lineTo(hipX - 24, 188 + y); ctx.stroke();
    limb([hipX - 24, 188 + y, hipX - 33 - sw * 3, 200 + y + 2 * b], 3, col(0, 1, 34)); limb([hipX - 24, 188 + y, hipX - 30 - sw * 4, 208 + y], 3, col(0, 1, 34));

    const hx = x + 4 + lean + b * 2, hy = 91 + y + b * 3;
    limb([x - 1 + lean, 118 + y, hx - 2, hy + 8], 11, skin);
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(0.05 + b * 0.13 + sw * 0.06);
    disc(-15, -13, 8.5, "#4a2717"); disc(0, 0, 17, skin); disc(16.6, 2.5, 3, skin);
    ctx.fillStyle = "#4a2717"; ctx.beginPath(); ctx.arc(-1.4, -2, 18, Math.PI * 0.72, Math.PI * 1.85); ctx.quadraticCurveTo(4, -8, -6, 4); ctx.fill();
    ctx.strokeStyle = "#20120e"; ctx.lineWidth = 2; ctx.lineCap = "round"; ctx.beginPath(); ctx.arc(9, 0, 2.6, Math.PI, 0); ctx.stroke();
    ctx.globalAlpha = 0.35; disc(8, 7, 3.6, "#e2604e"); ctx.globalAlpha = 1;
    ctx.fillStyle = "#4a1218"; ctx.beginPath(); ctx.ellipse(12, 8.5, 3.6, 1 + 4 * sing, -0.15, 0, 7); ctx.fill();
    ctx.strokeStyle = "#17181d"; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(-1, -1, 19.5, Math.PI * 1.06, Math.PI * 1.78); ctx.stroke();
    ctx.fillStyle = "#17181d"; ctx.beginPath(); ctx.ellipse(-3, 2, 6.5, 9, 0, 0, 7); ctx.fill(); disc(-3, 2, 3.6, col(0, 0.6 + 0.4 * b, 62));
    hat(-1, -1, 18, -0.08, -1);
    ctx.restore();

    const R = ik(x - 6, 130 + y, px + 8, py + 8, -1); limb([x - 6, 130 + y, R[0], R[1], R[2], R[3]], 13, wool); disc(R[2], R[3], 6, skin);

    if (Math.random() < dt * (4 + 6 * inten) * dance && bits.length < 28) bits.push({ k: "steam", x: Math.random() < 0.6 ? px + 70 + rnd(-24, 24) : S.winter && Math.random() < 0.6 ? 116 : 317, y: 176, vx: rnd(-3, 5), vy: -rnd(16, 28), s: rnd(9, 15), t: 0, life: 3 });
    drawBits(dt);
  }

  function dancer(x, y, k, f, look, top, late = 0, mouthK = 0) {
    const sw = sway(late), b = pulse(late), arms = mv(f, "arms"), clap = mv(f, "clap"), side = mv(f, "side"), jump = mv(f, "jump"), low = 1 - arms - clap - jump;
    const up = 26 * hop(late) + jump * 13 * hitOn(ODD), hx = sw * (4 + 7 * side), hip = -44 + 4 * b, sh = -80 + 6 * b, tx = sw * (7 + 4 * side);
    ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
    ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.beginPath(); ctx.ellipse(0, 1, 22 - up * 0.25, 4, 0, 0, 7); ctx.fill();
    ctx.translate(0, -up);
    for (const d of [-1, 1]) { const fx = d * 11 + side * 9 * Math.max(0, d * sw) * d; limb([hx + d * 5, hip, hx * 0.5 + d * (10 + 3 * b), hip / 2, fx, -2], 9, "#20233a"); limb([fx, -1, fx + d * 6, -1], 5.5, "#efe9dd"); }
    for (const d of [-1, 1]) {
      const ax = tx + d * 13, gx = tx + d * (22 + 5 * b) * low + (d * 19 + sw * 8) * arms + d * (3 + 11 * (1 - b)) * clap + d * 17 * jump, gy = sh + (32 - 9 * b) * low + (-40 - 7 * b) * arms - 8 * clap + (-34 - 8 * b) * jump;
      limb([ax, sh + 5, (ax + gx) / 2 + d * (9 - 4 * arms), (sh + 5 + gy) / 2 + 5 * low, gx, gy], 7, top[1]); disc(gx, gy, 4, look.skin);
    }
    ctx.fillStyle = top[0]; ctx.beginPath(); ctx.moveTo(tx - 15, sh + 2); ctx.quadraticCurveTo(tx, sh - 5, tx + 15, sh + 2); ctx.lineTo(hx + 11, hip + 4); ctx.lineTo(hx - 11, hip + 4); ctx.fill();
    head(tx + sw * 2, sh - 16 + 2 * b, 11, look, mouthK, sw * 0.13);
    ctx.restore();
  }

  function sitter(x, y, look, top, d, hands, mouthK, late = 0) {
    const sw = sway(late), b = pulse(late), up = 14 * hop(late), sy = y - 40 + 3 * b - up, hx = x + sw * 3 + d * 3;
    limb([x, y - up, x + d * 20, y - 4 - up, x + d * 23, y + 19 - 4 * hitOn(EVEN) - up], 9, "#252a44"); limb([x - 2, y - up, x + d * 15, y - up, x + d * 16, y + 21 - up], 9, "#1c2036");
    limb([x + d * 23, y + 20 - 4 * hitOn(EVEN) - up, x + d * 30, y + 20 - 4 * hitOn(EVEN) - up], 5, "#efe9dd"); limb([x + d * 16, y + 22 - up, x + d * 23, y + 22 - up], 5, "#efe9dd");
    ctx.fillStyle = top[0]; ctx.beginPath(); ctx.moveTo(hx - 14, sy + 2); ctx.quadraticCurveTo(hx, sy - 5, hx + 14, sy + 2); ctx.lineTo(x + 12, y + 3 - up); ctx.lineTo(x - 12, y + 3 - up); ctx.fill();
    head(hx + sw * 2, sy - 15 + 2 * b, 10.5, look, mouthK, sw * 0.12 + d * 0.05);
    return () => hands.forEach(([gx, gy], i) => { const ax = hx + (i ? 12 : -12); limb([ax, sy + 5, (ax + gx) / 2 + (i ? 6 : -6), (sy + gy) / 2 + 9, gx, gy - up], 7, top[1]); disc(gx, gy - up, 3.8, look.skin); });
  }

  function drawRoof({ now, tt, dt, b, inten, hype, playing, lightK, L }) {
    camLayer(0.35);
    ctx.drawImage(art.bg, 0, 0, W, H);

    ctx.globalCompositeOperation = "lighter";
    for (const [x, i] of [[84, 0], [404, 1], [250, 2]]) {
      if (i === 2 && !hype) continue;
      ctx.save(); ctx.translate(x, 196); ctx.rotate(Math.sin(tt * (0.35 + 0.3 * inten) + i * 2.4) * 0.6);
      const g = ctx.createLinearGradient(0, 0, 0, -210), a = clamp((0.2 + 0.25 * b * inten + (hype ? 0.2 : 0)) * lightK, 0, 1); g.addColorStop(0, col(i, a)); g.addColorStop(1, col(i, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(3, 0); ctx.lineTo(24, -210); ctx.lineTo(-24, -210); ctx.fill(); ctx.restore();
    }
    ctx.globalCompositeOperation = "source-over";

    for (let i = 0; i < eqH.length; i++) eqH[i] += (eqT[i] * (0.4 + 0.6 * b) - eqH[i]) * Math.min(1, dt * 9);
    for (let c = 0; c < 3; c++) {
      ctx.fillStyle = col(c, 0.92, 64); ctx.beginPath();
      TOWERS.forEach((t, i) => {
        if (i % 3 !== c) return;
        const n = Math.max(1, Math.round(clamp(eqH[i * 2] * 1.9 * Math.max(dance, 0.15) * (1 - 0.8 * dr.hush) + dr.hit, 0, 1) * t.rows));
        for (let q = 0; q < n; q++) for (let k = 0; k < 4; k++) if (q < n - 1 || (k * 5 + i + bt.k) % 3) ctx.rect(t.x + 5 + k * t.cw, 201 - q * 8, t.cw - 3, 5);
      });
      ctx.fill();
    }
    snow(dt, 6, 30, 0, 0, W, 206);

    camLayer(0.6);
    ctx.drawImage(art.front, 0, 0, W, H);
    ctx.save(); ctx.beginPath(); ctx.roundRect(118, 22, 244, 74, 4); ctx.clip();
    drawCover(118 - 5 * b, 22 - 2 * b, 244 + 10 * b, 74 + 4 * b, "blur", 0.75); ctx.fillStyle = `rgba(4,2,10,${(0.56 - 0.12 * b).toFixed(3)})`; ctx.fillRect(118, 22, 244, 74); ctx.restore();
    lyricBox(L, 126, 24, 228, 70, [22, 18, 15, 12], 3, { align: "center" });
    ctx.strokeStyle = col(0, 0.35 + 0.65 * b, 66); ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(115.5, 19.5, 249, 79, 6); ctx.stroke();
    ctx.globalCompositeOperation = "lighter"; for (const x of [130, 240, 350]) halo(x, 20, 34, (0.1 + 0.25 * b) * lightK);
    for (const x of [92, 388]) { halo(x, 216, 13 + 8 * b, (0.12 + 0.35 * b) * lightK); }
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
    for (const x of [92, 388]) for (const [y, r] of [[186, 5], [216, 8.5]]) { disc(x, y, r + 1.6 * b, "#2e2a3a"); disc(x, y, r * 0.4, "#0d0b12"); }

    camLayer(1);
    for (const [x0, y0, x1, y1] of [[-6, 104, 146, 112], [146, 112, 334, 112], [334, 112, 486, 104]]) chain(x0, y0, x1, y1, 9, 9, 0, true);
    tree(448, 246, 96);
    ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = Math.min(1, (0.16 + 0.24 * b) * lightK); for (const x of [150, 240, 330]) ctx.drawImage(SPR.warm, x - 60, 226, 120, 28);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    const sing = singing(L, tt, playing);
    dancer(160, 244, 0.84, FIG.d1, GUITARIST, [col(1, 1, 46), col(1, 1, 38)], 0.06);
    dancer(320, 244, 0.84, FIG.d2, DRUMMER, [col(2, 1, 46), col(2, 1, 38)], 0.1);
    dancer(240, 248, 0.92, FIG.d0, SINGER, [col(0, 1, 46), col(0, 1, 38)], 0, Math.max(sing, mouth(now)));
    camLayer(1.4);
    drawCrowd(tt, b, hype, inten, (now - jumpAt) / (beatMs * 0.85));
    camLayer(1);
    drawBits(dt);
  }

  function drawBeach({ now, tt, dt, b, inten, hype, playing, lightK, L }) {
    camLayer(0.2);
    ctx.drawImage(art.bg, 0, 0, W, H);

    const st = ((travel / 32) % 1) * 32; if (st < 1.4) { const u = st / 1.4, x = 60 + 190 * u, y = 14 + 54 * u; ctx.strokeStyle = `rgba(255,255,255,${(0.9 * Math.sin(Math.PI * u) * dance).toFixed(3)})`; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 26, y - 7.4); ctx.stroke(); }
    lyricBox(L, 104, 20, 244, 92, [24, 20, 16, 13], 3, { align: "center" });
    camLayer(0.45);

    ctx.globalCompositeOperation = "lighter"; ctx.lineCap = "round";
    const sea = clamp((0.16 + 0.5 * b * (0.4 + 0.6 * inten) + 0.4 * dr.hit + (hype ? 0.15 : 0)) * lightK, 0, 1);
    for (let i = 0; i < 7; i++) {
      const y = 162 + i * i * 0.95 + i * 1.6, amp = 0.7 + i * 0.42, len = 9 + i * 5;
      ctx.strokeStyle = col(i % 3, sea * (0.35 + i * 0.09), 62); ctx.lineWidth = 0.9 + i * 0.42; ctx.beginPath();
      for (let x = -10; x <= W + 10; x += 12) { const v = y + Math.sin(x / len + tt * (0.7 + i * 0.12) + i * 1.7) * amp * (1 + 1.3 * b); x < 0 ? ctx.moveTo(x, v) : ctx.lineTo(x, v); }
      ctx.stroke();
      ctx.fillStyle = "rgba(255,240,205,.4)"; const w = 26 - i * 1.5 + Math.sin(tt * 2.1 + i * 2) * 8; ctx.fillRect(410 - w / 2 + Math.sin(tt * 1.3 + i) * 4, y, w, 1 + i * 0.16);
    }
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;

    camLayer(1);
    ctx.drawImage(art.sand, 0, 0, W, H);
    for (const [x, y, k, d] of [[30, 236, 1, 1], [462, 232, 0.86, -1]]) { ctx.save(); ctx.translate(x, y); ctx.scale(k * d, k); ctx.rotate(sway(0.3) * 0.014 + Math.sin(tt * 0.6 + x) * 0.012); put(art.palm, -60, -196, 130, 200); ctx.restore(); }
    chain(44, 94, 446, 108, 30, 22); tree(436, 262, 84);

    const [fx, fy] = FIRE, flick = Math.sin(tt * 11) * 0.04 + Math.sin(tt * 17.3) * 0.03, heatK = 1 - 0.75 * dr.hush;
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = clamp((0.42 + 0.22 * b + flick) * lightK * heatK, 0, 1); ctx.drawImage(SPR.warm, fx - 190, fy - 38, 380, 84);
    halo(fx, fy - 22, 96 + 16 * b, (0.3 + 0.2 * b + flick) * lightK * heatK, SPR.flame);
    ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
    const sing = singing(L, tt, playing);
    dancer(72, 256, 0.8, FIG.d1, DRUMMER, [col(1, 1, 44), col(1, 1, 36)], 0.08);
    dancer(414, 256, 0.8, FIG.d2, SINGER, [col(2, 1, 44), col(2, 1, 36)], 0.05, sing * 0.7);

    const gy = 224 + 3 * b, up = 14 * hop(), strum = b;
    const g1 = sitter(150, 246, GUITARIST, ["#2b3350", "#363f60"], 1, [[148, gy - 6 + 10 * strum], [186, gy - 16]], Math.max(sing, mouth(now)));
    ctx.save(); ctx.translate(150, gy - up); ctx.rotate(-0.34 + sway() * 0.04); put(art.guitar, -21, -26, 84, 52.5); ctx.restore(); g1();
    const cl = 10 * (1 - hitOn(EVEN)), g2 = sitter(332, 246, SINGER, [col(0, 1, 44), col(0, 1, 36)], -1, [[318 - cl, 212 + 2 * b], [324 + cl * 0.6, 212 + 2 * b]], sing, 0.06); g2();

    flames(fx - 9, fy - 4, (26 + 20 * b) * heatK, 24, tt * 0.36); flames(fx + 9, fy - 4, (24 + 18 * b) * heatK, 22, tt * 0.41 + 2);
    flames(fx, fy - 4, (42 + 30 * b + 20 * inten) * heatK + 95 * flameE + 30 * dr.hit, 34, tt * 0.33);
    if (Math.random() < dt * (9 + 14 * inten) * dance && bits.length < 40) bits.push({ k: "oil", x: fx + rnd(-12, 12), y: fy - 34, vx: rnd(-9, 9), vy: -rnd(75, 150), s: rnd(0, 6), t: 0, life: rnd(0.9, 1.7) });
    snow(dt, 7, 55);
    drawBits(dt);
  }

  function drawBits(dt) {
    let w = 0;
    for (const p of bits) {
      p.t += dt;
      if (p.t >= p.life) continue;
      if (p.k === "oil") p.vy += 260 * dt;
      p.x += (p.vx + Math.sin(p.t * 2.4 + p.s) * 7) * dt; p.y += p.vy * dt;
      const a = Math.sin(Math.PI * p.t / p.life);
      if (p.k === "steam") halo(p.x, p.y, p.s * (1 + p.t * 0.7), a * 0.3, SPR.puff);
      else if (p.k === "oil") { ctx.globalAlpha = a; ctx.fillStyle = "#ffe2a0"; ctx.fillRect(p.x, p.y, 1.5, 1.5); }
      else { ctx.globalAlpha = a; ctx.fillStyle = col(p.c, 1, 70); ctx.font = `700 ${p.s}px ${FONT_LIST}`; ctx.fillText(p.c % 2 ? "♪" : "♫", p.x, p.y); }
      bits[w++] = p;
    }
    bits.length = w;
    ctx.globalAlpha = 1;
  }

  const DRAW = { walk: drawWalk, car: drawCar, band: drawBand, cook: drawCook, roof: drawRoof, beach: drawBeach };
  function sceneBeat(now, isBar, inten) {
    if (scene === "walk") return walkBeat(now);
    const note = (x, y) => bits.push({ k: "note", x, y, vx: rnd(-44, -22), vy: -rnd(16, 30), s: Math.round(rnd(11, 18)), c: Math.floor(rnd(0, 3)), t: 0, life: 2.2 });
    if ((isBar || inten > 0.6) && bits.length < 24) {
      if (scene === "car") note(rnd(180, 310), 124);
      else if (scene === "band") note(rnd(150, 300), 150);
      else if (scene === "cook") note(150, 88);
      else if (scene === "roof") note(rnd(150, 330), 150);
      else if (scene === "beach") note(176, 200);
    }
    if (scene === "roof" && isBar && now < hypeUntil) boom(pickOf([60, 110, 380, 430]), rnd(36, 80), 22);
    if (scene === "cook") for (let i = 0; i < (isBar ? 12 : 4); i++) bits.push({ k: "oil", x: 273 + rnd(-26, 26), y: 184, vx: rnd(-30, 30), vy: -rnd(40, isBar ? 105 : 70), s: 0, t: 0, life: rnd(0.3, 0.6) });
  }

  let quality = S.quality === "low" ? 0 : 2;
  let fps = 60, frameCost = 4, qualityCheckAt = 0, qualityHold = 0;

  function drawDJ(now, bx, by, b, hype, playing) {
    const torso = () => {
      ctx.beginPath();
      ctx.moveTo(211 + bx, 142 + by);
      ctx.quadraticCurveTo(213 + bx, 124 + by, 229 + bx, 121 + by);
      ctx.lineTo(251 + bx, 121 + by);
      ctx.quadraticCurveTo(267 + bx, 124 + by, 269 + bx, 142 + by);
      ctx.lineTo(273 + bx, 214 + by);
      ctx.lineTo(207 + bx, 214 + by);
      ctx.closePath();
    };

    torso();
    ctx.strokeStyle = col(0, 0.75); ctx.lineWidth = 4; ctx.stroke();
    const hood = ctx.createLinearGradient(0, 121 + by, 0, 214 + by);
    hood.addColorStop(0, "#2a2d38"); hood.addColorStop(1, "#121319");
    ctx.fillStyle = hood; ctx.fill();
    ctx.strokeStyle = "#343745"; ctx.lineWidth = 5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(226 + bx, 122 + by); ctx.quadraticCurveTo(240 + bx, 133 + by, 254 + bx, 122 + by); ctx.stroke();
    ctx.strokeStyle = "rgba(201,201,207,.6)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(237 + bx, 128 + by); ctx.lineTo(236 + bx, 146 + by); ctx.moveTo(243 + bx, 128 + by); ctx.lineTo(244 + bx, 146 + by); ctx.stroke();
    ctx.fillStyle = "#a87154"; ctx.fillRect(235 + bx, 107 + by, 10, 17);

    const lookDown = djMode === "groove" && !hype ? 5 : djMode === "cue" ? 9 : 2;
    const swing = sway();
    const nod = (lookDown + djLook + b * (5 + 7 * energy) * (0.6 + 0.6 * heat) + swing * 2) * Math.PI / 180;
    ctx.save();
    ctx.translate(240 + bx, 112 + by); ctx.rotate(nod); ctx.translate(-240, -112);
    ctx.strokeStyle = col(0, 0.75); ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(240, 95, 13.5, 16, 0, 0, 7); ctx.stroke();
    ctx.fillStyle = "#b67c5c";
    ctx.beginPath(); ctx.ellipse(226.6, 97, 2.6, 4, 0, 0, 7); ctx.ellipse(253.4, 97, 2.6, 4, 0, 0, 7); ctx.fill();
    const skin = ctx.createLinearGradient(0, 79, 0, 111);
    skin.addColorStop(0, "#d79b74"); skin.addColorStop(1, "#9c6a4e");
    ctx.fillStyle = skin; ctx.beginPath(); ctx.ellipse(240, 95, 13.5, 16, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "#1b1411";
    ctx.beginPath(); ctx.moveTo(226.3, 93); ctx.quadraticCurveTo(225, 76, 240, 75); ctx.quadraticCurveTo(255, 76, 253.7, 93);
    ctx.quadraticCurveTo(251, 84, 240, 83.5); ctx.quadraticCurveTo(229, 84, 226.3, 93); ctx.fill();
    ctx.strokeStyle = "#1b1411"; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(231.5, 92.6); ctx.lineTo(237.4, 92.2); ctx.moveTo(242.6, 92.2); ctx.lineTo(248.5, 92.6); ctx.stroke();
    ctx.fillStyle = "#1a1210";
    ctx.beginPath(); ctx.ellipse(234.6, 96.6, 1.6, 1.1, 0, 0, 7); ctx.ellipse(245.4, 96.6, 1.6, 1.1, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = "#8a5a40"; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(240, 97.5); ctx.lineTo(239, 102.2); ctx.lineTo(241.2, 102.2); ctx.stroke();
    const talk = mouth(now);
    if (talk) {
      ctx.fillStyle = "#5a2a22"; ctx.beginPath(); ctx.ellipse(240, 106.5, 3.4, 0.7 + 3 * talk, 0, 0, 7); ctx.fill();
    } else if (hype) {
      ctx.fillStyle = "#5a2a22"; ctx.beginPath(); ctx.moveTo(236, 105.5); ctx.quadraticCurveTo(240, 110.5, 244, 105.5); ctx.closePath(); ctx.fill();
    } else {
      ctx.strokeStyle = "#6e3f30"; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo(236.5, 106); ctx.quadraticCurveTo(240, 107.6, 243.5, 106); ctx.stroke();
    }
    ctx.strokeStyle = "#2b2b31"; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(225, 95); ctx.quadraticCurveTo(223.5, 69, 240, 68.5); ctx.quadraticCurveTo(256.5, 69, 255, 95); ctx.stroke();
    ctx.fillStyle = "#1c1c21";
    ctx.fillRect(220.5, 89, 7.5, 14); ctx.fillRect(252, 89, 7.5, 14);
    ctx.fillStyle = col(0, 0.6 + 0.4 * b);
    ctx.fillRect(222.3, 93, 1.6, 6); ctx.fillRect(256.1, 93, 1.6, 6);
    hat(240, 93, 13.6, 0, 1);
    ctx.restore();
  }

  function drawArms(bx, by) {
    const sl = SHOULDER[0], sr = SHOULDER[1];
    const L = ik(sl.x + bx, sl.y + by, hands[0].x, hands[0].y, -1);
    const R = ik(sr.x + bx, sr.y + by, hands[1].x, hands[1].y, 1);
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const [s, a] of [[sl, L], [sr, R]]) {
      ctx.beginPath(); ctx.moveTo(s.x + bx, s.y + by); ctx.lineTo(a[0], a[1]); ctx.lineTo(a[2], a[3]);
      ctx.strokeStyle = col(0, 0.55); ctx.lineWidth = 12; ctx.stroke();
      ctx.strokeStyle = "#1d1f28"; ctx.lineWidth = 9.5; ctx.stroke();
      ctx.fillStyle = "#c48a66"; ctx.beginPath(); ctx.arc(a[2], a[3], 4.6, 0, 7); ctx.fill();
    }
  }

  function drawDecks(now, b, playing, mixP) {
    for (let d = 0; d < 2; d++) {
      const { x, y } = DECK[d];
      const spinning = playing && (d === activeDeck || djMode !== "groove");
      const img = deckVis(d).img;
      ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.3);
      ctx.rotate(platAng[d]);
      ctx.fillStyle = "#22232b"; ctx.beginPath(); ctx.arc(0, 0, 25, 0, 7); ctx.fill();
      if (img) { ctx.save(); ctx.clip(); ctx.drawImage(img, -25, -25, 50, 50); ctx.restore(); }
      ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.fillRect(-1.6, -25, 3.2, 10);
      ctx.fillStyle = "#ccc"; ctx.beginPath(); ctx.arc(0, 0, 2.6, 0, 7); ctx.fill();
      const ring = d === activeDeck ? 0.45 + 0.5 * b : spinning ? 0.35 : 0;
      if (ring > 0) { ctx.strokeStyle = col(0, ring); ctx.lineWidth = 2.6; ctx.beginPath(); ctx.arc(0, 0, 29, 0, 7); ctx.stroke(); }
      ctx.restore();
    }
    ctx.fillStyle = col(1, 1); ctx.fillRect(238.6, 191, 2.8, 1.6);
    ctx.fillStyle = "#e6e6ea"; ctx.fillRect(238 + cf * 9, 201, 4, 3.2);
    if (!sharp()) return;
    for (let d = 0; d < 2; d++) {
      const x = DECK[d].x, s = d ? -1 : 1;
      ctx.strokeStyle = "#9aa0ad"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x + 35 * s, 190.5); ctx.lineTo(x + 30 * s, 196); ctx.lineTo(x + 12 * s, 197.6); ctx.stroke();
      ctx.fillStyle = "#cfd3dc"; ctx.fillRect(x + 11 * s - 1.5, 196.8, 3, 1.6);
      const lv = (d ? eqH[9] : eqH[2]) * (0.4 + 0.6 * b) * dance, lx = d ? 245 : 233.6;
      for (let i = 0; i < 6; i++) { ctx.fillStyle = i / 6 < lv ? (i > 4 ? "#ff4a3a" : i > 3 ? "#ffd23a" : "#3aff7a") : "#1b2420"; ctx.fillRect(lx, 199.6 - i * 1.4, 1.5, 0.9); }
    }
  }

  function drawPerson(p, t, b, hype, inten, jt, rimCol) {
    const s = p.s;
    let y = p.y;
    y += (p.half ? hitOn(HALF) : pulse(p.ph)) * p.amp * (1.5 + 2.5 * inten) * s;
    if (hype && p.jumper && jt >= 0 && jt < 1) y -= Math.sin(Math.PI * jt) * 9 * s;
    else if (p.mode === "jump") y -= hitOn(ODD) * (5 + 5 * heat) * s;
    const x = p.x;

    let tl = { x: -13, y: 24 }, tr = { x: 13, y: 24 };
    const w = sway(p.ph) * 10;
    switch (p.mode) {
      case "up": tl = { x: -16 + w * 0.3, y: -34 }; tr = { x: 16 + w * 0.3, y: -34 }; break;
      case "clap": { const c = b; tl = { x: -3 - 10 * (1 - c), y: -30 }; tr = { x: 3 + 10 * (1 - c), y: -30 }; break; }
      case "pump": tr = { x: 12, y: -36 + 16 * (1 - b) }; break;
      case "wave": tl = { x: -14 + w, y: -32 }; tr = { x: 14 + w, y: -32 }; break;
      case "phone": tr = { x: 6, y: -26 }; break;
      case "stick": tr = { x: 14 + w, y: -30 }; break;
      case "point": tr = { x: 11, y: -31 + 4 * b }; break;
      case "heart": tl = { x: -5 + w * 0.3, y: -37 }; tr = { x: 5 + w * 0.3, y: -37 }; break;
      case "jump": tl = { x: -15, y: -27 - 6 * b }; tr = { x: 15, y: -27 - 6 * b }; break;
    }
    const k = 1 - Math.exp(-softDt * 18);
    p.hl.x += (tl.x - p.hl.x) * k; p.hl.y += (tl.y - p.hl.y) * k;
    p.hr.x += (tr.x - p.hr.x) * k; p.hr.y += (tr.y - p.hr.y) * k;

    const fill = p.back ? "#0c0c13" : "#050508";
    ctx.fillStyle = fill;
    ctx.strokeStyle = fill;
    ctx.lineCap = "round";
    ctx.lineWidth = 5 * s;

    for (const [sx, h] of [[-10, p.hl], [10, p.hr]]) {
      if (h.y > 10) continue;
      const hx = x + h.x * s, hy = y + h.y * s;
      const ax = x + sx * s, ay = y + 5 * s;
      const ex = (ax + hx) / 2 + Math.sign(sx) * 5 * s, ey = (ay + hy) / 2 + 2 * s;
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ex, ey); ctx.lineTo(hx, hy); ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(x - 15 * s, y + 42 * s);
    ctx.quadraticCurveTo(x - 15 * s, y + 4 * s, x - 9 * s, y + 2 * s);
    ctx.lineTo(x + 9 * s, y + 2 * s);
    ctx.quadraticCurveTo(x + 15 * s, y + 4 * s, x + 15 * s, y + 42 * s);
    ctx.closePath();
    ctx.fill();

    const hy = y - 9 * s, r = 7 * s;
    ctx.beginPath(); ctx.arc(x, hy, r, 0, 7); ctx.fill();
    if (p.hair === "bun") { ctx.beginPath(); ctx.arc(x, hy - r * 1.05, r * 0.45, 0, 7); ctx.fill(); }
    else if (p.hair === "cap") { ctx.fillRect(x - r, hy - r * 0.55, r * 2.5, r * 0.35); }
    else if (p.hair === "long") { ctx.fillRect(x - r * 1.05, hy - r * 0.2, r * 2.1, r * 1.9); }
    else if (p.hair === "curly") { ctx.beginPath(); ctx.arc(x, hy - r * 0.15, r * 1.25, 0, 7); ctx.fill(); }
    if (p.hat && S.winter) {
      hatTile = hatTile || tile(24, 18, (g) => {
        g.translate(9.5, 16.5); g.fillStyle = "#c9222f"; g.beginPath(); g.moveTo(-7, -4); g.quadraticCurveTo(-5, -14, 2, -13.6); g.quadraticCurveTo(9, -13, 11, -6); g.quadraticCurveTo(8, -9, 7, -4); g.fill();
        g.fillStyle = "#f4f6fa"; g.beginPath(); g.roundRect(-8, -6, 16, 3.2, 1.6); g.fill(); g.beginPath(); g.arc(11, -5.4, 2.1, 0, 7); g.fill();
      });
      ctx.drawImage(hatTile.c, x - 9.5 * s, hy - 16.5 * s, 24 * s, 18 * s);
    }

    ctx.strokeStyle = rimCol; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.arc(x, hy, p.hair === "curly" ? r * 1.25 : r, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 15 * s, y + 12 * s); ctx.quadraticCurveTo(x - 15 * s, y + 4 * s, x - 9 * s, y + 2 * s);
    ctx.lineTo(x + 9 * s, y + 2 * s); ctx.quadraticCurveTo(x + 15 * s, y + 4 * s, x + 15 * s, y + 12 * s); ctx.stroke();

    if (p.mode === "phone" && p.hr.y < -15) {
      const px = x + p.hr.x * s, py = y + p.hr.y * s;
      ctx.fillStyle = "#cfe6ff"; ctx.fillRect(px - 2 * s, py - 6 * s, 4 * s, 7 * s);
      glows.push([px, py - 5 * s, 9 * s, 0.55]);
    }
    if (p.mode === "stick" && p.hr.y < -15) {
      const px = x + p.hr.x * s, py = y + p.hr.y * s;
      const a = Math.sin(t * 6 + p.x) * 0.5;
      const ex = px + Math.sin(a) * 11 * s, ey = py - Math.cos(a) * 11 * s;
      const c = `hsl(${Math.round(p.stickHue * 360)},100%,62%)`;
      ctx.strokeStyle = c; ctx.lineWidth = 2.2 * s;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(ex, ey); ctx.stroke();
      sticks.push([px, py, ex, ey, c, s]);
    }
  }
  const glows = [], sticks = [];
  function drawCrowd(tt, b, hype, inten, jt) {
    glows.length = 0; sticks.length = 0;
    if (S.crowd) {
      for (const p of crowd) {
        if (p.back && quality === 0) continue;
        const ci = Math.min(2, Math.floor((p.x / W) * 3));
        drawPerson(p, tt, b, hype, inten, jt, col(ci, p.back ? 0.35 : 0.55, 65));
      }
      ctx.globalCompositeOperation = "lighter";
      for (const [x, y, r, a] of glows) { ctx.globalAlpha = a; ctx.drawImage(SPR.glow, x - r, y - r, r * 2, r * 2); }
      for (const [x1, y1, x2, y2, c, s] of sticks) {
        ctx.globalAlpha = 0.35; ctx.strokeStyle = c; ctx.lineWidth = 6 * s;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }
  }

  function glide(o, p, to, w, dt) {
    const v = "v" + p, k = Math.exp(-w * dt), e = o[p] - to, c = o[v] + w * e;
    o[p] = to + (e + c * dt) * k;
    o[v] = (o[v] - w * c * dt) * k;
  }

  const SHOTS = {
    club: [[240, 118, 1.04], [130, 150, 1.08], [350, 150, 1.08], [240, 215, 1.07]],
    walk: [[205, 165, 1.05], [350, 90, 1.09], [215, 215, 1.1]],
    car: [[190, 150, 1.04], [310, 130, 1.09], [120, 150, 1.09]],
    band: [[232, 140, 1.05], [130, 165, 1.1], [350, 170, 1.1], [232, 120, 1.09]],
    cook: [[190, 130, 1.04], [270, 185, 1.1], [180, 90, 1.09], [400, 130, 1.07]],
    roof: [[240, 160, 1.05], [240, 90, 1.09], [160, 190, 1.1], [320, 190, 1.1]],
    beach: [[240, 200, 1.05], [160, 200, 1.1], [330, 170, 1.09], [240, 110, 1.06]],
  };

  const TEXT_AT = { club: [34, 14, 446, 158, 0.6], band: [104, 22, 376, 100, 0.75], cook: [344, 122, 464, 182, 0.8], roof: [124, 24, 356, 94, 0.6], beach: [102, 20, 350, 112, 0.2] };

  const VIEWS = {
    club: [{ n: "Totale", c: [240, 150], z: 1, k: "wide" }, { n: "DJ halbnah", c: [240, 136], z: 1.4, k: "mid" }, { n: "LED-Wand", c: [240, 84], z: 1.25, k: "mid" },
      { n: "Aus dem Publikum", c: [240, 178], z: 1.22, k: "mid", r: 1 }, { n: "Pult", c: [240, 194], z: 2.5, k: "close", r: -1.5 },
      { n: "Plattenteller", c: [184, 194], z: 2.9, k: "close", r: 1.2 }, { n: "DJ nah", c: [240, 112], z: 2.3, k: "close" }],
    walk: [{ n: "Totale", c: [240, 150], z: 1, k: "wide" }, { n: "Läufer halbnah", c: [212, 190], z: 1.5, k: "mid" }, { n: "Himmel", c: [320, 84], z: 1.5, k: "mid", r: -1 },
      { n: "Kopfhörer", c: [212, 146], z: 2.6, k: "close", r: 1.5 }, { n: "Füße", c: [214, 232], z: 2.5, k: "close" }, { n: "Handy", c: [96, 196], z: 1.9, k: "close", r: -1, fix: 1 }],
    car: [{ n: "Totale", c: [240, 150], z: 1, k: "wide" }, { n: "Freunde", c: [236, 124], z: 1.6, k: "mid" }, { n: "Fahrer", c: [306, 128], z: 2.3, k: "close", r: 1.2 },
      { n: "Rücksitz", c: [176, 112], z: 2.4, k: "close", r: -1 }, { n: "Radio", c: [240, 266], z: 2, k: "close", fix: 1 }],
    band: [{ n: "Totale", c: [240, 150], z: 1, k: "wide" }, { n: "Sängerin halbnah", c: [232, 152], z: 1.6, k: "mid" }, { n: "Aus dem Publikum", c: [240, 140], z: 1.2, k: "mid", r: -1 },
      { n: "Mikro", c: [240, 140], z: 2.8, k: "close", r: 1 }, { n: "Gitarre", c: [128, 182], z: 2.2, k: "close", r: -1.5 }, { n: "Schlagzeug", c: [352, 178], z: 2, k: "close", r: 1.2 }],
    cook: [{ n: "Totale", c: [240, 150], z: 1, k: "wide" }, { n: "Koch halbnah", c: [204, 150], z: 1.5, k: "mid" }, { n: "Pfanne", c: [256, 190], z: 2.5, k: "close", r: -1.2 },
      { n: "Radio", c: [404, 160], z: 2.3, k: "close" }, { n: "Kopfhörer", c: [184, 104], z: 2.4, k: "close", r: 1.5 }, { n: "Katze", c: [372, 84], z: 2.2, k: "close", r: -1 }],
    roof: [{ n: "Totale", c: [240, 150], z: 1, k: "wide" }, { n: "Dancers medium", c: [240, 180], z: 1.6, k: "mid" }, { n: "Skyline", c: [240, 100], z: 1.3, k: "mid", r: -1 },
      { n: "Dancer close", c: [240, 176], z: 2.4, k: "close", r: 1.2 }, { n: "Box", c: [110, 206], z: 2, k: "close", r: -1.2 }],
    beach: [{ n: "Totale", c: [240, 150], z: 1, k: "wide" }, { n: "Fire medium", c: [240, 216], z: 1.6, k: "mid" }, { n: "Sea", c: [330, 130], z: 1.4, k: "mid", r: -1 },
      { n: "Gitarre", c: [156, 214], z: 2.5, k: "close", r: 1.2 }, { n: "Flames", c: [240, 226], z: 2.6, k: "close" }],
  };

  const TEXT_BOX = { club: [40, 20, 440, 96, 0.6], walk: [26, 146, 132, 266, 0.3], car: [162, 249, 358, 292, 0], band: [104, 22, 376, 100, 0.75], cook: [344, 122, 464, 182, 0.8], roof: [124, 24, 356, 94, 0.6], beach: [102, 20, 350, 112, 0.2] };
  const cam = { x: 240, y: 150, z: 1, zoom: 1, vx: 0, vy: 0, vz: 0, on: 1, slow: false, shot: 0, bars: 0, sec: -2,
    cx: 240, cy: 150, vcx: 0, vcy: 0, r: 0, vr: 0, fix: 0, vfix: 0, rot: 0, vi: 0, lock: null, cut: true, cutAt: 0, sub: 0, away: 0 };
  const views = () => S.persp !== "off" && VIEWS[scene];
  const viewNow = () => { const l = views(); return l ? l[(cam.lock ?? cam.vi) % l.length] : null; };
  const inChorus = () => !!LY?.blocks.some((b) => lastT >= b.s && lastT < b.e);

  const mood = () => (performance.now() < hypeUntil ? "wide" : dr.up > 0.15 ? "mid" : inChorus() || secE > 0.72 ? "close" : secE < 0.42 ? "wide" : "mid");
  function cutTo(want, hard) {
    const l = views(), c = [];
    for (let i = 0; i < l.length; i++) if (i !== cam.vi && l[i].k === want) c.push(i);
    if (!c.length) for (let i = 0; i < l.length; i++) if (i !== cam.vi && (quality || l[i].k !== "close")) c.push(i);
    cam.vi = pickOf(c); cam.bars = 0;
    cam.away = l[cam.vi].k === "wide" ? 0 : cam.away + 1;
    if (hard) cam.cut = true;
  }

  function camBar() {
    if (!views()) {
      if (secIdx === cam.sec && ++cam.bars < 16) return;
      cam.sec = secIdx; cam.bars = 0; cam.shot++;
      return;
    }
    if (cam.lock != null) return;
    const calm = S.persp === "calm", cur = viewNow(), must = !quality && cur.k === "close";
    let want = mood();
    if (want === "close" && (!quality || (calm && Math.random() < 0.5))) want = "mid";
    if (!must && (++cam.bars < (calm ? 4 : 2) || (cur.k === want && cam.bars < (calm ? 8 : 4)))) return;
    if (cam.away >= 2) want = "wide";
    cutTo(want, Math.random() < (calm ? 0.25 : 0.5));
  }

  function camDrop() { if (views() && cam.lock == null && viewNow().k !== "wide") { cam.vi = 0; cam.bars = cam.away = 0; cam.cut = true; } }

  const sharp = () => quality >= 1 && !cam.slow && cam.zoom > 1.45;
  function put(t, x = 0, y = 0, w = t.w ?? W, h = t.h ?? H) {
    if (!sharp() || !t.draw) return ctx.drawImage(t.c || t, x, y, w, h);
    ctx.save(); ctx.translate(x, y); ctx.scale(w / (t.w ?? W), h / (t.h ?? H)); t.draw(ctx); ctx.restore();
  }
  function moveView(v, dt) {
    const hero = views()[1], amt = S.camAmt / 100, now = performance.now();
    const up = dr.up * 0.6, drift = Math.sin(travel * Math.PI / 16) * 8 / v.z;
    const tx = lerp(v.c[0], hero.c[0], up) + drift, ty = lerp(v.c[1], hero.c[1], up), tz = v.z + 0.25 * dr.up, tr = (v.r || 0) * (1 - up), tf = v.fix || 0;
    if (cam.cut) {
      Object.assign(cam, { cx: tx, cy: ty, z: tz, r: tr, fix: tf, vcx: 0, vcy: 0, vz: 0, vr: 0, vfix: 0, cut: false, cutAt: now });
    } else {
      glide(cam, "cx", tx, 2.4, dt); glide(cam, "cy", ty, 2.4, dt); glide(cam, "z", tz, 2.4, dt); glide(cam, "r", tr, 2.4, dt); glide(cam, "fix", tf, 2.4, dt);
    }
    const zoom = clamp(1 + (cam.z - 1) * cam.on * amt, 1, 3.2), half = W / (2 * zoom), halfY = H / (2 * zoom);
    const left = clamp(cam.cx, half, W - half) - half, top = clamp(cam.cy, halfY, H - halfY) - halfY;

    cam.x = zoom > 1.0005 ? clamp(left * zoom / (zoom - 1), 0, W) : 240;
    cam.y = zoom > 1.0005 ? clamp(top * zoom / (zoom - 1), 0, H) : 150;
    cam.zoom = zoom; cam.rot = cam.r * cam.on * Math.PI / 180;
  }
  function moveCam(dt) {
    cam.slow = fps < (cam.slow ? 26 : 19);
    cam.on += ((S.cam && !cam.slow ? 1 : 0) - cam.on) * Math.min(1, dt * 1.5);
    const v = viewNow();
    if (v) return moveView(v, dt);
    cam.rot = 0; cam.fix = 0;
    const list = SHOTS[scene], hero = list[0], [sx, sy, sz] = list[cam.shot % list.length];
    const calm = clamp((0.5 - secE) * 4, 0, 1), back = dr.age < 0.3;
    glide(cam, "x", lerp(sx + Math.sin(travel * Math.PI / 16) * 110 * calm, hero[0], dr.up), 1.5, dt);
    glide(cam, "y", lerp(sy, hero[1], dr.up), 1.5, dt);

    glide(cam, "z", back ? 1 : sz + 0.02 * calm + 0.07 * dr.up, back ? 13 : 1.6, dt);
    let max = 1.16;
    const box = TEXT_AT[scene];
    if (box) {
      const [x0, y0, x1, y1, d] = box, room = (f, a, b, size) => Math.min(f > a ? (f - 4) / (f - a) : 9, b > f ? (size - 4 - f) / (b - f) : 9);
      max = Math.min(max, 1 + Math.max(0, Math.min(room(cam.x, x0, x1, W), room(cam.y, y0, y1, H)) - 1) / d);
    }
    cam.zoom = clamp(1 + (cam.z - 1) * cam.on * S.camAmt / 100, 1, max);
  }

  function camLayer(d, flat) {
    const z = 1 + (cam.zoom - 1) * d, r = flat ? 0 : cam.rot * Math.min(1, d);
    ctx.setTransform(scale * z, 0, 0, scale * z, offX + scale * cam.x * (1 - z), offY + scale * cam.y * (1 - z));
    if (r) {
      const k = 1 + Math.abs(r) * 1.7;
      ctx.setTransform(scale, 0, 0, scale, offX, offY);
      ctx.translate(W / 2, H / 2); ctx.rotate(r); ctx.scale(k, k); ctx.translate(-W / 2, -H / 2);
      ctx.translate(cam.x * (1 - z), cam.y * (1 - z)); ctx.scale(z, z);
    }
  }

  function textSeen() {
    const b = TEXT_BOX[scene], d = b[4] + (1 - b[4]) * cam.fix, z = 1 + (cam.zoom - 1) * d, m = 4 + Math.abs(cam.rot) * 300;
    const sx = (x) => (x - cam.x) * z + cam.x, sy = (y) => (y - cam.y) * z + cam.y;
    return sx(b[0]) >= m && sx(b[2]) <= W - m && sy(b[1]) >= m && sy(b[3]) <= H - m;
  }

  function drawDrop() {
    const [hx, hy] = SHOTS[scene][0];
    if (dr.up > 0.02) {
      const g = ctx.createRadialGradient(hx, hy, lerp(260, 110, dr.up), hx, hy, lerp(430, 300, dr.up));
      g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${(0.6 * dr.up).toFixed(3)})`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (dr.hush > 0.02) { ctx.fillStyle = `rgba(0,0,0,${(0.62 * dr.hush).toFixed(3)})`; ctx.fillRect(0, 0, W, H); }
    if (dr.age > 1) return;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    ctx.globalCompositeOperation = "lighter";

    ctx.fillStyle = `rgba(255,244,225,${((S.strobe ? 0.6 : 0.22) * dr.s * Math.exp(-dr.age / 0.11)).toFixed(3)})`; ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 2; i++) {
      const q = clamp((dr.age - i * 0.09) / 0.75, 0, 1), r = 20 + 420 * (1 - Math.pow(1 - q, 2));
      if (q <= 0 || q >= 1) continue;
      ctx.beginPath(); ctx.ellipse(hx, hy + 30, r, r * 0.62, 0, 0, 7);
      for (const [w, a] of [[34, 0.12], [16, 0.16], [2.2, 0.55]]) { ctx.strokeStyle = col(i, (1 - q) * a * dr.s, 74); ctx.lineWidth = 0.6 + w * (1 - q); ctx.stroke(); }
    }
    ctx.restore();
  }

  function flames(x, y, h, w, tt) {
    if (h < 3) return;
    ctx.globalCompositeOperation = "lighter";
    for (let k = 0; k < 7; k++) {
      const size = w * (1 - k * 0.1) * (0.7 + 0.3 * Math.sin(tt * 40 + k + x));
      ctx.globalAlpha = clamp(h / 45, 0, 1) * (1 - k / 9);
      ctx.drawImage(SPR.flame, x - size / 2 + Math.sin(tt * 25 + k) * 3, y - (k / 7) * h - size / 2, size, size);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  }

  let lastFrame = performance.now();
  let hudAt = 0, hudStr = "";
  let mirrorRot = 0;

  function drawClub({ now, tt, dt, b, inten, hype, playing, lightK, mixP, L }) {

    const swing = sway();
    djAmp += ((gesture === "dance" ? 2.2 : 0.8 + 0.5 * heat) - djAmp) * Math.min(1, dt * 3);
    djLook += ((gesture === "look" || gesture === "wave" || gesture === "point" ? -8 : gesture === "ear" ? 4 : 0) - djLook) * Math.min(1, dt * 4);
    const bx = swing * (2 + 3 * inten) * djAmp;
    const jt = (now - jumpAt) / (beatMs * 0.85);
    const jump = jt >= 0 && jt < 1 ? Math.sin(Math.PI * jt) * 13 : 0;
    const by = b * (2 + 4 * inten) - jump + Math.sin(now / 900) * 0.6;
    const tg = handTargets(now, bx, by, b, playing);
    for (let i = 0; i < 2; i++) { glide(hands[i], "x", tg[i].x, 20, dt); glide(hands[i], "y", tg[i].y, 20, dt); }
    const aSide = activeDeck === 0 ? -1 : 1;
    const cfT = lerp(aSide, -aSide, smooth(mixP));
    cf += (cfT - cf) * Math.min(1, dt * 8);
    for (let d = 0; d < 2; d++) if (playing && (d === activeDeck || djMode !== "groove")) platAng[d] = (platAng[d] + dt * 3.5) % (Math.PI * 2);

    camLayer(0.6);
    ctx.drawImage(layerBg, 0, 0, W, H);

    fxZoom = (fxZoom + dt * (0.06 + 0.14 * inten + 0.1 * b + mixP * 0.4 + (hype ? 0.25 : 0))) % 1;
    const ly = subA > 0.5 ? null : L;
    drawWall({ tt, b, zoom: fxZoom }, lightK, ly);
    put(layerTop);
    for (let i = 0; i < 5; i++) chain(HEADS[i] + 7, 13, HEADS[i + 1] - 7, 13, 5, 5, i);

    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = clamp((0.08 + 0.1 * inten + 0.15 * mixP + 0.1 * (hype ? 1 : 0)) * lightK, 0, 0.4);
    ctx.drawImage(SPR.glow, -40, 110, 560, 200);
    ctx.globalAlpha = 1;

    const speed = 0.7 + 1.6 * inten + 2.5 * mixP + (hype ? 1.5 : 0);
    const beamOp = clamp((0.16 + 0.45 * b * (0.3 + inten) + 0.25 * mixP + (hype ? 0.3 : 0)) * lightK * (ly ? 0.6 : 1), 0, 1);
    for (let i = 0; i < HEADS.length; i++) {
      const side = HEADS[i] < 240 ? -1 : 1;
      let target;
      switch (beamPattern) {
        case 0: target = Math.sin(tt * speed + i * 0.9) * 32; break;
        case 1: target = -side * (14 + Math.abs(HEADS[i] - 240) / 9) + Math.sin(tt * speed) * 5; break;
        case 2: target = side * (18 + Math.sin(tt * speed + i) * 14); break;
        case 3: target = (HEADS[i] - 240) / 7 + Math.sin(tt * speed * 1.4 + i) * 5; break;
        default: target = Math.sin(tt * speed * 0.7) * 40 * (i % 2 ? 1 : -1);
      }
      beamAng[i] += (target - beamAng[i]) * Math.min(1, dt * 5);
      if (beamOp < 0.01) continue;
      const a = beamAng[i] * Math.PI / 180;
      const ci = i % 3;
      ctx.save();
      ctx.translate(HEADS[i], 19); ctx.rotate(a);
      const g = ctx.createLinearGradient(0, 0, 0, 320);
      g.addColorStop(0, col(ci, 0.9 * beamOp)); g.addColorStop(0.5, col(ci, 0.22 * beamOp)); g.addColorStop(1, col(ci, 0));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(3, 0); ctx.lineTo(30, 320); ctx.lineTo(-30, 320); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.globalAlpha = clamp(0.4 + beamOp, 0, 1);
      ctx.drawImage(SPR.glow, HEADS[i] - 7, 12, 14, 14);
      ctx.globalAlpha = 1;
    }

    const ballOn = clamp((0.55 - secE) * 3, 0, 1) * (mixP > 0 || hype || ly ? 0 : 1) * dance;
    mirrorRot += dt * 0.35;
    if (ballOn > 0.02 && quality >= 1) {
      ctx.fillStyle = "#cfd2da"; ctx.beginPath(); ctx.arc(240, 22, 6, 0, 7); ctx.fill();
      ctx.globalAlpha = ballOn * 0.9; ctx.drawImage(SPR.glow, 228, 10, 24, 24);
      const n = quality >= 2 ? 70 : 35;
      for (let i = 0; i < n; i++) {
        const ang = i * 2.399 + mirrorRot;
        const el = ((i * 0.618) % 1);
        const px = 240 + Math.cos(ang) * (80 + el * 260);
        const py = 40 + el * 220 + Math.sin(ang * 2) * 8;
        if (px < 0 || px > W) continue;
        ctx.globalAlpha = ballOn * (0.35 + 0.4 * Math.abs(Math.sin(ang)));
        ctx.fillStyle = i % 4 === 0 ? col(i % 3, 1, 75) : "#fff";
        ctx.fillRect(px, py, 1.6, 1.6);
      }
      ctx.globalAlpha = 1;
    }

    laserBoost = Math.max(0, laserBoost - dt / ((beatMs * 8) / 1000));
    const lOp = clamp(((secE > 0.8 ? 0.55 : 0) + laserBoost * 0.8 + (mixP > 0.5 ? (mixP - 0.5) * 0.8 : 0)) * lightK * (ly ? 0.5 : 1) * (0.6 + 0.4 * b), 0, 1) * dance;
    if (lOp > 0.01) {
      const n = quality >= 2 ? 11 : 7;
      const spread = (70 / n) + Math.sin(tt * 1.3) * 3;
      const sweep = Math.sin(tt * 2.2) * 12;
      for (let i = 0; i < n; i++) {
        const a = ((i - (n - 1) / 2) * spread + sweep) * Math.PI / 180;
        const ex = 240 + Math.sin(a) * 360, ey = 22 + Math.cos(a) * 360;
        ctx.strokeStyle = col(1, lOp * 0.25, 60); ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(240, 22); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.strokeStyle = col(1, lOp, 70); ctx.lineWidth = 0.9; ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = "source-over";

    camLayer(1);
    tree(34, 250, 92); tree(W - 34, 250, 92);
    drawDJ(now, bx, by, b, hype, playing);

    put(layerBoothTop);
    drawDecks(now, b, playing, mixP);
    drawArms(bx, by);
    put(layerFront);
    ctx.fillStyle = col(0, 0.35 + 0.6 * b); ctx.fillRect(94, 206, 292, 2.2);
    for (let i = 0; i < eqH.length; i++) {
      eqH[i] += (eqT[i] * (0.4 + 0.6 * b) - eqH[i]) * Math.min(1, dt * 9);
      const h = 2 + eqH[i] * 40 * dance;
      ctx.fillStyle = col(i < 8 ? 0 : i < 15 ? 1 : 2, 0.85);
      ctx.fillRect(112 + i * 11.8, 258 - h, 8, h);
    }

    if (flameE > 0) {
      flameE = Math.max(0, flameE - dt / 1.1);
      for (const fx of [64, 416]) flames(fx, 200, 120 * flameE, 42, tt);
    }

    if (S.pyro && now < sparkUntil) {
      for (const sx of [104, 376]) for (let k = 0; k < (quality >= 2 ? 6 : 3); k++) {
        addPart({ k: "spark", x: sx + rnd(-2, 2), y: 186, vx: rnd(-25, 25), vy: rnd(-170, -110), life: rnd(0.6, 1.1), t: 0 });
      }
    }

    camLayer(1.4);
    drawCrowd(tt, b, hype, inten, jt);
    camLayer(1);
    snow(dt, 6, 60);
    drawParts(tt, dt);

    blinderE = Math.max(0, blinderE - dt / 0.45);
    if (blinderE > 0.01) {
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = Math.min(1, blinderE * lightK);
      for (const x of [60, 150, 330, 420]) ctx.drawImage(SPR.warm, x - 45, 140, 90, 90);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }
    strobeE *= Math.exp(-dt / 0.05);
    if (S.strobe && strobeE > 0.01) {
      ctx.fillStyle = `rgba(255,255,255,${(strobeE * lightK).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function drawParts(tt, dt) {
    let w = 0;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0 || p.y > H + 20) continue;
      if (p.k === "conf") {
        p.vy = Math.min(p.vy + 25 * dt, 85);
        p.x += (p.vx + Math.sin(tt * 3 + i) * 12) * dt; p.y += p.vy * dt; p.r += p.vr * dt;
        ctx.fillStyle = S.winter && p.vx > 0 ? "#f6f9ff" : col(p.c, 0.95, 62);
        const sy = Math.abs(Math.cos(p.r)) * 5 + 0.8;
        ctx.fillRect(p.x - 1.6, p.y - sy / 2, 3.2, sy);
      } else if (p.k === "spark") {
        const k = p.drag ? Math.exp(-p.drag * dt) : 1;
        p.vx *= k; p.vy = p.vy * k + (p.drag ? 34 : 260) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.t += dt;
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = p.c < 3 ? col(p.c, 1, 68) : p.t < 0.3 ? "#fff6d0" : "#ffb340";
        ctx.globalAlpha = clamp(p.life * 1.5, 0, 1);
        if (p.drag) ctx.fillRect(p.x - 1.1, p.y - 1.1, 2.2, 2.2); else ctx.fillRect(p.x, p.y, 1.4, 2.2);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
      } else if (p.k === "puff") {
        p.t += dt; p.vy *= Math.exp(-dt * 1.5); p.vx *= Math.exp(-dt * 1.5);
        p.x += p.vx * dt; p.y += p.vy * dt;
        const sz = p.size * (1 + p.t * 2.2);
        ctx.globalAlpha = clamp(p.life * 0.5, 0, 0.55);
        ctx.drawImage(SPR.puff, p.x - sz / 2, p.y - sz / 2, sz, sz);
        ctx.globalAlpha = 1;
      } else if (p.k === "flash") {
        ctx.globalCompositeOperation = "lighter"; halo(p.x, p.y, p.size * (1.2 - p.life), p.life * 2); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
      }
      parts[w++] = p;
    }
    parts.length = w;
  }

  function frame(now) {
    requestAnimationFrame(frame);

    const slow = S.bgMode === "slow" && !document.hasFocus();
    if (slow && now - lastFrame < 31) return;
    const gap = (now - lastFrame) / 1000, dt = Math.min(0.05, gap);
    lastFrame = now;
    if (!slow && gap > 0 && gap < 2) fps += (1 / gap - fps) * Math.min(1, gap * 1.5);
    const playing = isPlaying();

    const t = (playing ? getProg() : frozenT) - S.offsetMs;
    if (playing) frozenT = t + S.offsetMs;
    const jumped = t < lastT - 80 || t - lastT > 1000 || beatIdx === -2;
    let newBeat = false;
    const info = curInfo;
    if (info && info.beats.length) {
      if (jumped) {
        beatIdx = locate(info.beats, t); barIdx = locate(info.bars, t);
        segIdx = locate(info.segT, t); secIdx = locate(info.secT, t);
      } else {
        while (beatIdx + 1 < info.beats.length && info.beats[beatIdx + 1] <= t) { beatIdx++; newBeat = true; }
        while (barIdx + 1 < info.bars.length && info.bars[barIdx + 1] <= t) barIdx++;
        while (segIdx + 1 < info.segT.length && info.segT[segIdx + 1] <= t) segIdx++;
        while (secIdx + 1 < info.secT.length && info.secT[secIdx + 1] <= t) secIdx++;
      }
      const bs = beatIdx >= 0 ? info.beats[beatIdx] : 0;
      const bn = info.beats[beatIdx + 1] ?? bs + info.beatMs;
      beatMs = clamp(bn - bs, 250, 1500);
      phase = clamp((t - bs) / beatMs, 0, 1);
      barBeat = barIdx >= 0 ? Math.round((bs - info.bars[barIdx]) / beatMs) : beatIdx;
      const b0 = info.bars[barIdx] ?? 0, b1 = info.bars[barIdx + 1] ?? b0 + beatMs * 4, acc = (i) => info.acc[i] ?? 0;
      Object.assign(bt, { since: Math.max(0, t - bs), left: Math.max(0, bn - t), a: acc(beatIdx), an: acc(beatIdx + 1), ap: acc(beatIdx - 1),
        bb: ((barBeat % 4) + 4) % 4, q: clamp((t - b0) / (b1 - b0), 0, 1), barMs: b1 - b0 });
      fbMs = clamp(info.beatMs, 250, 1500);
      if (segIdx >= 0) energy += (info.segE[segIdx] - energy) * Math.min(1, dt * 4);
      if (secIdx >= 0) secE += (info.secs[secIdx].e - secE) * Math.min(1, dt * 2);
    } else {
      beatMs = fbMs;
      const idx = Math.floor(t / fbMs);
      if (idx !== fbIdx && !jumped && playing) newBeat = true;
      fbIdx = idx; beatIdx = idx;
      phase = (((t % fbMs) + fbMs) % fbMs) / fbMs;
      barBeat = ((idx % 4) + 4) % 4;
      const acc = (i) => ((i + 4) % 4 ? 0.7 : 1);
      Object.assign(bt, { since: phase * fbMs, left: fbMs - phase * fbMs, a: acc(barBeat), an: acc(barBeat + 1), ap: acc(barBeat - 1), bb: barBeat, q: (barBeat + phase) / 4, barMs: fbMs * 4 });
      energy += (0.55 - energy) * Math.min(1, dt * 2);
      secE += (0.5 - secE) * Math.min(1, dt * 2);
    }
    if (!jumped && playing && mix.state === "idle") for (const d of dropsNow()) if (d.t > lastT && d.t <= t) dropFx(false, d.s);
    updateDrop(now, t, dt, playing);
    lastT = t;
    beatClock(info, jumped, dt);
    if (newBeat && playing) onBeat(barBeat === 0);
    dance += ((playing ? 1 : 0) - dance) * Math.min(1, dt * 3);
    heat += ((now < hypeUntil ? 1 : clamp(0.05 + 0.5 * secE + 0.3 * energy + (inChorus() ? 0.15 : 0) + 0.5 * dr.up, 0, 1)) - heat) * Math.min(1, dt * 1.5);
    figTick(dt);

    if ((!S.show && !club) || document.hidden || (S.bgMode === "off" && !document.hasFocus())) return;
    const t0 = performance.now();

    const lightK = S.lights / 100 * (1 - 0.35 * dr.up) * (1 - 0.85 * dr.hush) * (1 + 0.3 * dr.hit);
    const inten = clamp(0.35 * secE + 0.65 * energy, 0, 1);
    const hype = now < hypeUntil;
    const b = pulse();
    const mixP = visP();
    const tt = now / 1000;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (offX > 0 || offY > 0) { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, cv.width, cv.height); }
    ctx.setTransform(scale, 0, 0, scale, offX, offY);
    fxT = Math.min(1, fxT + dt / 1.1);
    moveCam(dt);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    const L = lyricFade(lyricNow(t), dt);
    if (scene === "club") drawClub({ now, tt, dt, b, inten, hype, playing, lightK, mixP, L });
    else {
      art = art || took("Draw scene", () => ART[scene]());
      mixPal(tt);
      DRAW[scene]({ now, tt, dt, b, inten, hype, playing, lightK, L });
      camLayer(1);
      flameE = Math.max(0, flameE - dt / 1.1);
      if (scene !== "walk") drawParts(tt, dt);
      blinderE = strobeE = 0;
    }
    ctx.restore();

    if (sceneDim > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = smooth(sceneDim); ctx.drawImage(snapCv, 0, 0); ctx.globalAlpha = 1;
      ctx.setTransform(scale, 0, 0, scale, offX, offY);
      sceneDim = Math.max(0, sceneDim - dt / 0.6);
    }
    if (sceneNext !== scene) {
      if (snapCv.width !== cv.width || snapCv.height !== cv.height) { snapCv.width = cv.width; snapCv.height = cv.height; }
      snapX.clearRect(0, 0, cv.width, cv.height); snapX.drawImage(cv, 0, 0);
      sceneDim = 1;
      scene = sceneNext; art = null; bits.length = parts.length = 0; lampAt.clear(); laserBoost = armUp = flameE = 0; cam.shot = cam.vi = 0; cam.lock = null; cam.cut = true;
    }

    drawDrop();
    drawBubble(now);
    ctx.setTransform(scale, 0, 0, scale, offX, offY);
    drawSubs(L, dt);

    if (now - hudAt > 250) { hudAt = now; hudStr = hudText(); syncBar(); stage.style.setProperty("--dj-glow", col(0)); }
    ctx.font = "600 9px system-ui, sans-serif";
    ctx.fillStyle = "rgba(255,255,255,.85)";
    const hudY = scene === "club" ? 173 : 14;
    ctx.fillText(hudStr, WX, hudY);

    const cost = performance.now() - t0;
    frameCost += (cost - frameCost) * 0.05;
    if (swap && !slow) swapFrame(now, gap * 1000, cost);

    if (S.quality === "auto" && !slow && now - qualityCheckAt > 2500) {
      qualityCheckAt = now;
      const old = quality;
      if ((frameCost > 9 || fps < 45) && quality > 0) { quality--; qualityHold = now + 30000; }
      else if (frameCost < 3 && fps > 55 && quality < 2 && now > qualityHold) quality++;
      if (old !== quality) { log("Qualität", old, "->", quality, "(", frameCost.toFixed(1), "ms,", Math.round(fps), "fps )"); resize(); }
    }
  }

  function hudText() {
    if (!isPlaying()) return "Pause";
    if (mix.state === "mixing" || (mix.state === "show" && !mix.arrivedAt)) return "Mixing to: " + short(mix.next?.title || nextTitle);
    if (mix.state !== "idle") return "▶ " + short(titleOf(curItem()));
    if (!S.autoMix) return "";
    if (S.fadeMode === "spotify") {
      const left = Math.ceil((getDur() - getProg() - showMs()) / 1000);
      return left > 0 && left <= 30 && eligible() ? `Transition in ${left} s` : "";
    }
    if (plan && !plan.used && curInfo) {
      const left = locate(curInfo.bars, plan.M) - locate(curInfo.bars, getProg());
      if (left > 0) return `Transition in ${left} bars`;
    }
    if (curInfo && !plan) return eligible() ? "Song too short for AutoMix" : "No next song";
    return "";
  }
  const short = (s) => (s.length > 34 ? s.slice(0, 33) + "…" : s);

  const FREQ = { rare: { name: "Rarely", end: 0.35, start: 0.15, more: 0.15 }, normal: { name: "Normal", end: 0.75, start: 0.35, more: 0.3 }, often: { name: "Often", end: 1, start: 0.9, more: 0.3 } };

  const SPEAKERS = {
    man: { name: "Young man", instruct: "male, young adult, moderate pitch", seed: 21, win: /stefan|conrad|killian/i },
    radio: { name: "Radio host", instruct: "male, middle-aged, low pitch", seed: 7, win: /stefan|conrad|killian/i },
    old: { name: "Older man", instruct: "male, elderly, low pitch", seed: 21, win: /stefan|conrad|killian/i },
    woman: { name: "Young woman", instruct: "female, young adult, moderate pitch", seed: 21, win: /katja|amala|hedda/i },
    soft: { name: "Soft young woman", instruct: "female, young adult, low pitch", seed: 42, win: /katja|amala|hedda/i },
    calm: { name: "Calm woman", instruct: "female, middle-aged, low pitch", seed: 7, win: /hedda/i },
  };
  for (const p of Object.values(SPEAKERS)) p.win = /^female/.test(p.instruct) ? /zira|aria|jenny|hazel|susan|samantha|female/i : /david|mark|guy|george|daniel|alex|male/i;

  function whoIs(sc = sceneNext) {
    let k = S.speaker === "scene" ? S["spk_" + sc] : S.speaker;
    const own = local.voices.find((v) => v.id === k);
    if (own) return { key: k, name: own.name, body: { voice: k } };
    if (!SPEAKERS[k]) k = DEFAULTS["spk_" + sc];
    const { name, instruct, seed, win } = SPEAKERS[k];
    return { key: k, name, win, body: { voice: "default", instruct, seed } };
  }

  const BRICKS = {
    end: ["Up next: {t} by {a}.", "Coming right up: {t} by {a}.", "Stay tuned: {a} with {t} is next.", "And right after that: {a} with {t}.", "The next song is ready: {t} by {a}.",
      "On with the show: {a} and {t}.", "{t} by {a} is already on the other turntable.", "After {T} comes {t} by {a}.", "From the album {l}, here's {t}.", "Next, a song from the album {l}: {t} by {a}.",
      "{t} by {a} is next, at {b} beats per minute.", "Get ready for {t}.", "Next stop: {t}.", "Headphones on, {t} is coming.", "The music keeps going. Next: {a} with {t}.", "One more from me: {t} by {a}.",
      "Mixing it over now.", "Heads up, transition!", "And over to the next song.", "A clean switch over to {t}.", "Faders up for {a}.", "Time to switch, here comes {t}.", "Hands on the faders, {t} is about to play.", "From {T} over to {t}."],
    same: ["And {a} once more, this time with {t}.", "We're staying with {a}. Here comes {t}.", "Twice is nice: another song by {a}."],
    other: ["From {A} to {a}: {t} is about to play.", "After {A}, it's {a}."],
    faster: ["Picking up the pace: {t} runs at {b} beats per minute.", "Getting faster, from {B} to {b} beats per minute."],
    slower: ["Slowing it down: {t} runs at {b} beats per minute.", "Getting slower, from {B} to {b} beats per minute."],
    review: ["That was {P} by {PA}.", "You just heard {P} by {PA}.", "Just played: {P} by {PA}.", "That was {PA} with {P}.", "{P}, that was {PA}.", "That was {P} from the album {PL}.", "And that was {P}, at {PB} beats per minute."],
    now: ["Now playing: {T} by {A}.", "Here's {A} with {T}.", "And now: {T}.", "On we go with {T} by {A}.", "Now playing {T}, from the album {L}.", "{A}. {T}. Here we go.", "{B} beats per minute, that's {T} by {A}.", "You're listening to {T} by {A}."],
    both: ["That was {P}. Now playing {T} by {A}.", "After {P}, it's {A} with {T}.", "A moment ago {PA}, now {A} with {T}.", "{P} is done, on with {T}.", "That was {PA}. And now: {A}."],
  };
  const say = (s) => String(s || "").replace(/&/g, " and ").replace(/[*_~|<>#"„“{}[\]]/g, " ").replace(/\s+/g, " ").trim();
  function artistOf(item) {
    const m = item?.metadata || {}, names = [];
    for (let i = 0; i < 6; i++) { const n = m[i ? "artist_name:" + i : "artist_name"]; if (n) names.push(n); }
    const all = [...new Set((names.length ? names : (item?.artists || []).map((a) => a?.name)).filter(Boolean).map(say))];
    return all.length > 3 ? all[0] + " and others" : all.length > 1 ? all.slice(0, -1).join(", ") + " and " + all[all.length - 1] : all[0] || "";
  }

  function factsOf(item, info) {
    const title = say(cleanTitle(titleOf(item))), album = say(cleanTitle(item?.metadata?.album_title || item?.album?.name || ""));
    return { uri: item?.uri || "", title, artist: artistOf(item), album: album.toLowerCase() === title.toLowerCase() ? "" : album, bpm: info ? Math.round(info.tempo) : 0 };
  }

  const plural = (b, F) => b.replace(/(komm|folg)t( jetzt)? \{(a|A)\}/, (s, v, j = "", h) => (/ und /.test(F[h]) ? `${v}en${j} {${h}}` : s));
  const holes = (f, k) => (f ? Object.fromEntries(Object.entries(k).map(([h, p]) => [h, f[p] || ""])) : {});
  const said = [];
  function pickText(kinds, { prev, cur, next }, maxMs) {
    const F = { ...holes(next, { t: "title", a: "artist", l: "album", b: "bpm" }), ...holes(cur, { T: "title", A: "artist", L: "album", B: "bpm" }), ...holes(prev, { P: "title", PA: "artist", PL: "album", PB: "bpm" }) };
    let list = kinds.flatMap((k) => BRICKS[k]).filter((b) => [...b.matchAll(/\{(\w+)\}/g)].every((m) => F[m[1]]) && !(F.PA === F.A && b.includes("{PA}") && b.includes("{A}")))
      .map((b) => ({ b, text: plural(b, F).replace(/\{(\w+)\}/g, (_, h) => F[h]).replace(/([.!?])\./g, "$1") })).filter((o) => guessMs(o.text) <= maxMs);
    if (!list.length) return null;
    const fresh = list.filter((o) => !said.includes(o.b));
    if (fresh.length) list = fresh; else list = [list.sort((x, y) => said.indexOf(x.b) - said.indexOf(y.b))[0]];
    const o = pickOf(list);
    if (said.includes(o.b)) said.splice(said.indexOf(o.b), 1);
    said.push(o.b); if (said.length > 24) said.shift();
    return o.text;
  }

  const PACE_KEY = "live-dj-pace";
  let pace = clamp(Number(localStorage.getItem(PACE_KEY)) || 70, 45, 130);
  const signs = (text) => text.length + 6 * (text.match(/\d/g) || []).length + 8 * (text.match(/[.!?:]/g) || []).length;
  const guessMs = (text) => signs(text) * pace * 1.08 + 350;
  let winDead = 0;
  function winVoice() {
    let list = [];
    if (winDead > 1) return null;
    try { list = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang) && v.localService); } catch (_) {}
    const want = whoIs().win;
    return list.find((v) => want?.test(v.name)) || list[0] || null;
  }
  try { speechSynthesis.getVoices(); speechSynthesis.addEventListener("voiceschanged", () => syncVoice()); } catch (_) {}

  const local = { voices: [] };
  function checkLocal() { syncVoice(); }
  function voiceHint() {
    const win = winVoice(), none = winDead > 1 ? "Windows voice does not respond in Spotify, speech bubble only" : "no English Windows voice found, speech bubble only", other = win ? "Windows voice is speaking" : none, out = [];
    if (S.voice === "win") out.push(win ? `${win.name} is speaking.` : none[0].toUpperCase() + none.slice(1) + ".");
    if (S.voice === "off") out.push("No sound, speech bubble only.");
    if (S.talk !== "off" && S.lyrics === "off") out.push("With lyrics off, the announcer only knows where the vocals are for songs with Spotify lyrics.");
    return out.join(" ");
  }

  function fillList(sel, list) {
    const k = sel.dataset.k, all = list.some(([v]) => v === S[k]) ? list : [...list, [S[k], "Not available right now"]];
    if (sel.dataset.have !== JSON.stringify(all)) { sel.dataset.have = JSON.stringify(all); sel.replaceChildren(...all.map(([v, name]) => new Option(name, v))); }
    sel.value = S[k];
  }
  function syncVoice() {
    const voices = [...Object.entries(SPEAKERS).map(([k, p]) => [k, p.name]), ...local.voices.map((v) => [v.id, v.name + " (yours)"])];
    panel.querySelectorAll(".dj-spk select").forEach((e) => fillList(e, e.dataset.k === "speaker" ? [["scene", "Changes with the scene"], ...voices] : voices));
    panel.querySelector(".dj-voice").textContent = voiceHint();
    panel.querySelectorAll(".dj-spk").forEach((e) => { e.hidden = S.voice === "off" || (e.matches(".dj-each") && S.speaker !== "scene"); }); panel.querySelector(".dj-vol").hidden = S.voice === "off";
  }

  let AC = null;
  const touched = () => navigator.userActivation?.hasBeenActive !== false;
  function audio() {
    if (!AC && touched()) AC = new AudioContext();
    if (AC?.state === "suspended") AC.resume().catch(() => {});
    return AC;
  }

  const VOICE_FX = {}, SCENE_FX = {}, makeVfx = null, tuneVfx = null, fxKind = () => "", vfx = null, voiceIn = () => null;

  const clips = new Map();

  const fitsFacts = () => false;
  async function write() { return null; }

  let vocals = "wait";
  const sungTo = (l) => l.words[l.words.length - 1]?.t1 ?? l.e;
  const loudSecs = () => (curInfo?.secs || []).filter((s) => s.loud >= curInfo.avg - 2);

  function free(a, b) {
    if (vocals === "known") return !LY.lines.some((l) => l.t < b + 350 && sungTo(l) > a - 300);
    if (vocals === "none") return true;
    const loud = loudSecs(), last = loud[loud.length - 1];
    return !!last && loud.length < curInfo.secs.length && (b <= Math.min(loud[0].t, 12000) - 200 || a >= last.t + last.d + 200);
  }
  const songEnd = () => (mix.state === "mixing" ? mix.E - 200 : plan && !plan.used ? plan.E - 200 : getDur() - (xfade.on === false ? 400 : xfade.ms));

  function place(kind, ms, prog) {
    const start = kind === "start", soon = prog + 480;
    const hi = start ? Math.min(prog + 20000, getDur() * 0.4) : songEnd(), lo = Math.max(soon, start ? 0 : hi - 45000);
    const raster = (curInfo ? curInfo.bars : start ? [soon + 250] : [hi - ms]).filter((b) => b >= lo && b + ms <= hi);
    if (!start) raster.reverse();
    const at = raster.find((b) => free(b, b + ms));
    if (at === undefined) return null;
    const next = vocals === "known" ? LY.lines.find((l) => l.t >= at + ms) : null;
    return { at, limit: Math.min(hi + 150, next ? next.t - 80 : Infinity) };
  }
  const lenOf = (it) => (it.clip?.buf ? it.clip.buf.duration * 1000 + 60 : guessMs(it.text));

  let show = { uri: null, items: [], nextUri: null }, ahead = null, before = null, silent = 0, brainAt = 0, talkEnd = -1e9, heardMs = 0;
  let lastUri = null;
  const talkLog = [];
  const note = (it, o) => { talkLog.push({ zeit: new Date().toLocaleTimeString("en-US"), art: it.kind, text: it.text, ...o }); if (talkLog.length > 15) talkLog.shift(); return talkLog[talkLog.length - 1]; };
  const clipFor = () => null;
  const makeItem = (kind, text, sc) => (text ? { kind, text, sc, clip: clipFor(text, sc), done: false } : null);

  function revoice() { for (const it of [...show.items, ahead?.item]) if (it && !it.done) it.clip = clipFor(it.text, it.sc); }
  const roomFor = (kind, prog) => [7500, 6500, 5600, 4800, 4200, 3700, 3200, 2700, 2200].find((ms) => place(kind, ms, prog)) || 0;
  function newShow() {
    for (const it of show.items) if (!it.done && it.uri === show.uri) note(it, { ende: "no suitable spot" });
    checkLocal();
    const cur = factsOf(curItem(), curInfo), F = FREQ[S.talk], prev = before && before.uri === lastUri && before.uri !== cur.uri && heardMs > 20000 ? before : null;
    const spoke = show.items.some((it) => it.kind === "end" && it.said);
    show = { uri: curUri, from: getProg(), items: [], nextUri: null, cur, dice: Math.random() < F.end + silent * F.more };
    silent++; heardMs = 0; before = cur;

    const ready = ahead?.uri === curUri && ahead.prev === prev?.uri ? ahead.item : null;
    if (ready) { ready.sc = undefined; ready.clip = clipFor(ready.text); }
    const at = getProg() + (mix.state === "idle" ? 0 : (curInfo?.beatMs || 500) * 2 + 600);
    const room = roomFor("start", at);
    let it = ready && place("start", lenOf(ready), at) ? ready : null;
    if (!it && room && show.from < 20000 && (ready || (!spoke && Math.random() < F.start))) it = makeItem("start", pickText(prev ? ["both", "review", "now"] : ["now"], { prev, cur }, Math.min(5200, room)));
    if (it) show.items.push(it);
    ahead = null;
    show.items = show.items.filter(Boolean); show.items.forEach((x) => { x.uri = curUri; });
  }

  const introStart = (info) => { const i = locate(info.bars, entryPoint(info) + 60); return i > 5 ? Math.round(info.bars[i - 4]) : 0; };

  const introRoom = (info) => (info && S.autoMix && S.fadeMode === "dj" && entryPoint(info) ? Math.min(5200, entryPoint(info) - introStart(info) - info.beatMs * 8 - 200) : 5200);

  async function prepareAhead(nt, prog) {
    const tag = show, uri = (show.nextUri = nt.uri);
    show.items = show.items.filter((it) => it.kind !== "end" || it.said); ahead = null;
    const info = await Promise.race([getInfo(uri), new Promise((ok) => setTimeout(ok, 8000))]);
    if (show !== tag || show.nextUri !== uri) return;
    const cur = { ...show.cur, bpm: curInfo ? Math.round(curInfo.tempo) : 0 }, next = factsOf(nt.item, info);
    if (!next.title) return;
    const room = show.dice ? roomFor("end", prog) : 0;
    if (room) {
      const d = cur.bpm && next.bpm ? next.bpm - cur.bpm : 0;
      const it = makeItem("end", pickText(["end", cur.artist === next.artist ? "same" : "other", ...(d > 8 ? ["faster", "faster"] : d < -8 ? ["slower", "slower"] : [])], { cur, next }, room));
      if (it) {
        it.uri = show.uri; show.items.push(it);
        write({ cur, next }, room).then((text) => { if (text && show === tag && show.nextUri === uri && it !== talking?.it && !it.done) { it.text = text; it.clip = clipFor(text); it.ai = true; } });
      }
    } else if (show.dice) note({ kind: "end", text: "" }, { ende: "no gap before the song ends" });

    if (room ? S.talk === "often" : show.dice || Math.random() < FREQ[S.talk].start) ahead = { uri, prev: cur.uri, item: makeItem("start", pickText(room ? ["review"] : ["both", "review", "now"], { prev: cur, cur: next }, introRoom(info)), S.scene === "auto" && info ? autoScene(info) : undefined) };
  }

  function entryOf() {
    const e = nextPrep.entry;
    return e && S.talk !== "off" && ahead?.item && ahead.uri === nextPrep.uri ? introStart(nextPrep.info) : e;
  }

  function brain(now, prog) {
    if (now - brainAt < 200) return;
    brainAt = now;
    if (!infoDone || vocals === "wait" || !curUri?.startsWith("spotify:track:")) return;
    if (show.uri !== curUri) newShow();
    const nt = mix.state === "idle" && prog > 5000 && eligible() ? nextTrack() : null;
    if (nt && nt.uri !== show.nextUri) prepareAhead(nt, prog);
    if (now - talkEnd < (S.talk === "often" ? 3500 : 7000) || songVol() < 0.05) return;
    for (const it of show.items) {
      if (it.done || !(mix.state === "idle" || (mix.state === "mixing" && it.kind === "end"))) continue;
      const p = place(it.kind, lenOf(it), prog);
      if (p && p.at - prog <= 800) return begin(it, p);
      if (it.kind === "start" && prog > show.from + 30000) { it.done = true; note(it, { ende: "no suitable spot" }); }
    }
  }

  let talking = null;
  function begin(it, p) {
    it.done = true;
    audio();
    talking = { it, ...p, said: 0, log: note(it, { lautVorher: songVol() }) };
    if (S.voice !== "off") duckDown();
  }
  function speak(now, prog) {
    const k = talking, gain = clamp(S.voiceVol / 100 * Math.max(0.1, songVol()) ** 2, 0, 1), win = S.voice === "off" ? null : winVoice();
    const done = () => { if (talking === k) endTalk("clean"); };
    k.said = now; k.it.said = true; k.hold = now + guessMs(k.it.text) * 1.6 + 2500;
    if (win && touched() && prog + guessMs(k.it.text) * 0.85 <= k.limit) {
      const u = (k.utter = new SpeechSynthesisUtterance(k.it.text));
      u.voice = win; u.lang = win.lang; u.volume = gain;
      u.onstart = () => { k.t0 = performance.now(); winDead = 0; };
      u.onend = () => { if (talking === k && k.t0) { const v = (performance.now() - k.t0) / signs(k.it.text); if (v > 40 && v < 140) { pace = lerp(pace, v, 0.3); try { localStorage.setItem(PACE_KEY, pace.toFixed(1)); } catch (_) {} } } done(); };
      u.onerror = (e) => { if (talking === k) endTalk("Windows voice: " + e.error); };
      if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
      speechSynthesis.speak(u);
      k.voice = win.name;
    } else if (S.voice === "off" || !win || !touched()) { k.voice = "speech bubble only"; k.until = now + guessMs(k.it.text); if (duck) duck.to = 1; }
    else return endTalk("voice not ready in time", false);
    k.log.stimme = k.voice; k.log.ab = (prog / 1000).toFixed(1) + " s"; if (k.it.ai) k.log.text = k.it.text;
    silent = 0;
    bubble = { text: k.it.text, on: now, off: 0, ms: lenOf(k.it) };
  }

  function endTalk(why, spoke = true) {
    const k = talking;
    if (!k) return;
    talking = null; talkEnd = performance.now();
    k.log.ende = why; if (k.said && spoke) k.log.dauerMs = Math.round(talkEnd - k.said);
    if (bubble && !bubble.off) bubble.off = talkEnd;
    if (duck) { duck.to = 1; duck.log = k.log; } else k.log.lautNachher = getVol();
    try { if (k.src) { k.src.onended = null; if (why !== "clean") { k.gain.gain.setTargetAtTime(0, AC.currentTime, 0.03); k.src.stop(AC.currentTime + 0.15); if (vfx) vfx.out.gain.setTargetAtTime(0, AC.currentTime + 0.05, 0.06); } } } catch (_) {}
    try { if (k.utter && why !== "clean") speechSynthesis.cancel(); } catch (_) {}
  }
  async function testTalk() {
    if (talking) return endTalk("cancelled");
    if (!isPlaying()) return notify("Start a song first");
    winDead = 0;
    if (S.voice === "vs") await Promise.race([checkLocal(true), new Promise((ok) => setTimeout(ok, 2500))]);
    const it = makeItem("test", pickText(["now"], { cur: factsOf(curItem(), curInfo) }, 1e9) || "Hello, this is your DJ.");
    const t0 = performance.now(), go = () => {
      if (it.clip && !it.clip.buf && local.vs === "ok" && performance.now() - t0 < 8000) return setTimeout(go, 150);
      if ((mix.state !== "idle" && mix.state !== "mixing")) return setTimeout(go, 150);
      if (!talking && isPlaying()) begin(it, { at: getProg() + 500, limit: Infinity });
    };
    go();
  }

  const DUCK = 0.8;
  let duck = null, duckEnd = -1e9;
  const duckK = () => (duck ? duck.k : 1);
  const mixOwnsVol = () => mix.fading || mix.state === "switching" || mix.state === "entering";
  const songVol = () => (mix.base && mix.state !== "idle" ? mix.base : duck ? duck.base : settle ? settle.base : getVol());
  function duckDown() {
    if (duck) { duck.to = DUCK; return; }
    duck = { base: songVol(), k: 1, to: DUCK, log: null };
    if (!mixOwnsVol()) lastSetVol = duck.base;
    try { localStorage.setItem(RESTORE_KEY, String(duck.base)); } catch (_) {}
  }

  function tickDuck(now, dt) {
    const down = duck.to < duck.k, step = (1 - DUCK) * dt / (down ? 450 : 800);
    duck.k = down ? Math.max(duck.to, duck.k - step) : Math.min(duck.to, duck.k + step);
    if (!mixOwnsVol()) {
      const v = getVol();
      if (duck.k === DUCK && now - lastSetAt > 700 && Math.abs(v - lastSetVol) > 0.03) {
        duck = null; duckEnd = now;
        if (mix.state === "mixing") mix.base = v;
        if (settle) settle.base = v;
        try { mix.state === "mixing" ? localStorage.setItem(RESTORE_KEY, String(v)) : localStorage.removeItem(RESTORE_KEY); } catch (_) {}
        if (v < 0.02) endTalk("muted");
        return;
      }
      setVol(duck.base * duck.k);
    }
    if (duck.to < 1 || duck.k < 1) return;
    const { base, log: entry } = duck;
    duck = null; duckEnd = now;
    if (mixOwnsVol()) return;
    setVol(base, true);
    if (mix.state === "mixing") return;
    settle = { base, seen: -1, report: settle?.report, note: entry, tries: 0, at: now };
  }

  let talkAt = performance.now(), talkProg = 0;
  function tickTalk(now) {
    const dt = now - talkAt, playing = isPlaying(), prog = getProg(), moved = prog - talkProg;
    const jumped = (curItem()?.uri || null) !== curUri || Math.abs(moved - (playing ? dt : 0)) > 1200;
    talkAt = now; talkProg = prog;
    if (playing && !jumped) heardMs += Math.max(0, moved);
    if (playing) { if (S.voice === "vs" && S.talk !== "off") audio(); }
    else if (AC?.state === "running" && !talking) AC.suspend().catch(() => {});
    const k = talking;
    try {
      if (k) {
        if (!playing) endTalk("Pause");
        else if (jumped) endTalk("seek or song change");
        else if (k.said && prog > k.limit) endTalk("ran out of room");
        else if (k.said && now > (k.until ?? k.hold)) endTalk(k.until ? "clean" : "voice did not respond");
        else if (k.utter && !k.t0 && !k.until && now - k.said > 2500) {
          winDead++; k.voice = k.log.stimme = "Windows voice silent"; k.until = k.said + guessMs(k.it.text); syncVoice();
          if (duck) duck.to = 1;
        } else if (!k.said && prog >= k.at) speak(now, prog);
      } else if (S.talk !== "off" && playing && !jumped) brain(now, prog);
    } catch (e) { const m = "Announcer: " + (e?.message || e); if (!errors.includes(m)) errors.push(m); endTalk("error"); }
    if (duck) tickDuck(now, dt);
  }

  const BUBBLE = {
    club: { x: 350, y: 88, w: 136, to: [258, 104], look: "talk" },
    walk: { x: 290, y: 112, w: 136, to: [224, 142], look: "ear" },
    car: { x: 372, y: 222, w: 136, to: [330, 250], look: "radio" },
    band: { x: 336, y: 100, w: 136, to: [246, 130], look: "talk" },
    cook: { x: 396, y: 88, w: 124, to: [404, 124], look: "radio" },
    roof: { x: 362, y: 146, w: 130, to: [258, 160], look: "talk" },
    beach: { x: 108, y: 168, w: 136, to: [152, 184], look: "talk" },
  };
  let bubble = null, bubbleBox = null;

  const mouth = (now) => (talking?.said ? Math.abs(Math.sin(now / 75) * Math.sin(now / 190 + 1)) : 0);
  function drawBubble(now) {
    const n = bubble;
    bubbleBox = null;
    if (!n) return;
    const a = n.off ? 1 - (now - n.off - 350) / 250 : Math.min(1, (now - n.on) / 180);
    if (n.off && a <= 0) { bubble = null; return; }
    const P = BUBBLE[scene], lay = layoutList(n.text, [S.size === "small" && !club ? 15 : 12], 99, P.w);

    const all = lay.rows.join("").length, at = clamp((now - n.on) / n.ms, 0, 1) * all;
    let page = 0;
    for (let i = 2, gone = 0; i < lay.rows.length; i += 2) { gone += (lay.rows[i - 2] + lay.rows[i - 1]).length; if (at >= gone) page = i; }
    const rows = lay.rows.slice(page, page + 2), w = lay.width + 16, h = Math.min(2, lay.rows.length) * lay.step + 9;

    const z = cam.zoom, vx = cam.x * (1 - 1 / z), vy = cam.y * (1 - 1 / z);
    const x = clamp(P.x - w / 2, vx + 12, vx + W / z - 12 - w), y = clamp(P.y - h, vy + 10, vy + H / z - 12 - h), [tx, ty] = P.to, q = clamp(a, 0, 1), pop = n.off ? 1 : 0.85 + 0.15 * smooth(q);
    bubbleBox = [(x - cam.x) * z + cam.x, (y - cam.y) * z + cam.y, (x + w - cam.x) * z + cam.x, (y + h - cam.y) * z + cam.y];
    camLayer(1, true);
    ctx.save();
    ctx.translate(tx, ty); ctx.scale(pop, pop); ctx.translate(-tx, -ty); ctx.globalAlpha = q;
    ctx.fillStyle = "rgba(13,12,20,0.74)";
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    if (P.look === "talk") { const e = y + h * 0.6; ctx.moveTo(x, e - 6); ctx.lineTo(x, e + 6); ctx.lineTo(tx, ty); ctx.closePath(); }
    else if (P.look === "radio") { const e = clamp(tx, x + 18, x + w - 18); ctx.moveTo(e + 6, y + h); ctx.lineTo(tx, ty); ctx.lineTo(e - 6, y + h); ctx.closePath(); }
    else for (const [u, r] of [[0.35, 4.4], [0.68, 2.8]]) { const px = lerp(x + 22, tx, u), py = lerp(y + h + 2, ty, u); ctx.moveTo(px + r, py); ctx.arc(px, py, r, 0, 7); }
    ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = `800 ${lay.size}px ${FONT_LIST}`;
    rows.forEach((r, i) => ctx.fillText(r, x + w / 2 - ctx.measureText(r).width / 2, y + (h - rows.length * lay.step) / 2 + lay.size * 0.93 + i * lay.step));
    ctx.restore();
  }

  let statusText = "Loading…", statusErr = false;
  const panel = document.createElement("div");
  panel.id = "dj-panel";
  panel.innerHTML = `
    <div class="dj-head"><span>🎧</span><b>Live DJ</b><button class="dj-x" title="Close">✕</button></div>
    <div class="dj-status"></div>

    <div class="dj-sec">Stage</div>
    <label class="dj-row"><span>Scene</span>
      <select data-k="scene">${Object.entries(SCENE_NAMES).map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}<option value="auto">Automatic by song</option></select></label>
    <label class="dj-row"><span>Show stage</span><input type="checkbox" data-k="show"></label>
    <label class="dj-row"><span>Size</span>
      <select data-k="size"><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select></label>
    <label class="dj-row"><span>Corner</span>
      <select data-k="corner"><option value="right">Bottom right</option><option value="left">Bottom left</option></select></label>
    <label class="dj-row"><span>Quality</span>
      <select data-k="quality"><option value="auto">Automatic</option><option value="high">High</option><option value="low">Low (no lag)</option></select></label>
    <label class="dj-row"><span>When Spotify is not in front</span>
      <select data-k="bgMode"><option value="slow">Keep running, saver mode (30 fps)</option><option value="full">Keep running, full speed</option><option value="off">Pause</option></select></label>
    <label class="dj-row"><span>Crowd</span><input type="checkbox" data-k="crowd"></label>
    <label class="dj-row"><span>Winter and Christmas</span><input type="checkbox" data-k="winter"></label>
    <label class="dj-row"><span>Camera moves</span><input type="checkbox" data-k="cam"></label>
    <label class="dj-row dj-col dj-cam"><span>Camera strength <em data-v="camAmt"></em></span>
      <input type="range" min="20" max="150" step="10" data-k="camAmt"></label>
    <label class="dj-row dj-cam"><span>Camera angles</span>
      <select data-k="persp">${Object.entries(PERSP_NAMES).map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select></label>

    <label class="dj-row"><span>Lyrics</span>
      <select data-k="lyrics"><option value="chorus">Chorus only</option><option value="all">Full lyrics</option><option value="off">Off</option></select></label>
    <label class="dj-row"><span>LED wall effect (club)</span>
      <select data-k="wallFx"><option value="auto">Switch automatically</option>${Object.entries(FX).map(([k, f]) => `<option value="${k}">${f.name}</option>`).join("")}</select></label>

    <div class="dj-sec">Transitions</div>
    <label class="dj-row"><span>Show during transitions</span><input type="checkbox" data-k="autoMix"></label>
    <label class="dj-row"><span>Who crossfades?</span>
      <select data-k="fadeMode"><option value="dj">DJ (on the beat)</option><option value="spotify">Spotify (songs overlap)</option></select></label>
    <div class="dj-sub dj-fade"></div>
    <label class="dj-row dj-own"><span>Length</span>
      <select data-k="mixBars"><option value="4">4 bars (fast)</option><option value="8">8 bars</option><option value="16">16 bars (long)</option></select></label>
    <label class="dj-row dj-own"><span>Skip intro</span><input type="checkbox" data-k="skipIntro"></label>
    <label class="dj-row dj-own"><span>Cut quiet outro</span><input type="checkbox" data-k="cutOutro"></label>

    <div class="dj-sec">Announcer</div>
    <label class="dj-row"><span>Announcements</span>
      <select data-k="talk"><option value="off">Off</option>${Object.entries(FREQ).map(([k, f]) => `<option value="${k}">${f.name}</option>`).join("")}</select></label>
    <label class="dj-row"><span>Voice</span>
      <select data-k="voice"><option value="off">Off (speech bubble only)</option><option value="win">Windows voice</option>
      </select></label>
    <label class="dj-row dj-spk"><span>Speaker</span>
      <select data-k="speaker"></select></label>
    ${Object.entries(SCENE_NAMES).map(([k, n]) => `<label class="dj-row dj-spk dj-each"><span>${n}</span><select data-k="spk_${k}"></select></label>`).join("")}
    <label class="dj-row dj-col dj-vol"><span>Voice volume <em data-v="voiceVol"></em></span>
      <input type="range" min="20" max="150" step="5" data-k="voiceVol"></label>
    <div class="dj-sub dj-voice" role="status"></div>
    <div class="dj-btns"><button data-a="say">Test announcement</button></div>

    <div class="dj-sec">Effects</div>
    <label class="dj-row dj-col"><span>Light intensity <em data-v="lights"></em></span>
      <input type="range" min="0" max="150" step="5" data-k="lights"></label>
    <label class="dj-row"><span>Strobe</span><input type="checkbox" data-k="strobe"></label>
    <label class="dj-row"><span>Pyro (sparks, flames, CO2)</span><input type="checkbox" data-k="pyro"></label>
    <label class="dj-row dj-col"><span>Timing <em data-v="offsetMs"></em></span>
      <input type="range" min="-300" max="300" step="5" data-k="offsetMs">
      <span class="dj-sub">DJ nods before the sound → move right. After it → move left.</span></label>

    <div class="dj-btns"><button data-a="mix">Mix now</button><button data-a="club">Club mode</button></div>
    <div class="dj-btns"><button data-a="drop">Test drop</button><button data-a="reset">Reset</button></div>
    <div class="dj-sub dj-last"></div>
    <div class="dj-btns"><button data-a="log">Copy log</button></div>
    <div class="dj-hint">Mouse over the stage = control bar · Ctrl+Alt+D = this window · Double-click = club mode · Esc = exit<br>In club mode or after clicking the stage: Space = play/pause, arrows = back/next</div>
  `;
  document.body.appendChild(panel);

  const FMT = {
    lights: (v) => v + " %", camAmt: (v) => v + " %", voiceVol: (v) => v + " %", vfxAmt: (v) => v + " %",
    offsetMs: (v) => (v === 0 ? "0 ms" : `${v > 0 ? "+" : ""}${v} ms`),
  };
  function setStatus(text, err = false) {
    statusText = text; statusErr = err;
    const s = panel.querySelector(".dj-status");
    s.textContent = text;
    s.classList.toggle("err", err);
  }
  function syncFade() {
    panel.querySelector(".dj-fade").textContent = fadeHint();
    panel.querySelector(".dj-last").textContent = lastMixText();
    panel.querySelectorAll(".dj-own").forEach((e) => { e.hidden = S.fadeMode !== "dj"; });
    panel.querySelectorAll(".dj-cam").forEach((e) => { e.hidden = !S.cam; });
  }
  function syncUI() {
    panel.querySelectorAll("[data-k]").forEach((e) => {
      const k = e.dataset.k;
      if (e.type === "checkbox") e.checked = !!S[k];
      else e.value = S[k];
    });
    panel.querySelectorAll("[data-v]").forEach((e) => { e.textContent = FMT[e.dataset.v](S[e.dataset.v]); });
    setStatus(statusText, statusErr);
    syncFade();
    syncVoice();
    syncBar();
  }

  function applyOpt(k) {
    save();
    if (["show", "size", "corner"].includes(k)) applyLayout();
    if (k === "scene") pickScene();
    if (k === "quality") { quality = S.quality === "low" ? 0 : 2; resize(); }
    if (k === "winter") { art = null; buildLayers(); }
    if (k === "persp" || k === "scene") Object.assign(cam, { vi: 0, bars: 0, lock: null, cut: true });
    if (k === "wallFx" && FX[S.wallFx]) setFx(S.wallFx);
    if ((k === "lyrics" || (k === "talk" && S.lyrics === "off")) && !LY) loadLyrics(token, curItem());
    if (k === "talk") { if (S.talk !== "off") S.talkOn = S.talk; else if (talking?.it.kind !== "test") endTalk("turned off"); save(); }
    if (k === "voice" || k === "speaker" || k.startsWith("spk_")) { winDead = 0; endTalk("voice changed"); revoice(); }
    if (k === "voice" || k === "writer" || k === "llm") checkLocal(true);
    if (["autoMix", "fadeMode", "mixBars", "skipIntro", "cutOutro"].includes(k) && mix.state === "idle") {
      replan();
      if (nextPrep.info) nextPrep.entry = entryPoint(nextPrep.info);
    }
    syncUI();
  }
  panel.querySelectorAll("[data-k]").forEach((e) => {
    const k = e.dataset.k;
    e.addEventListener(e.type === "range" ? "input" : "change", () => {
      if (e.type === "checkbox") S[k] = e.checked;
      else if (e.type === "range" || k === "mixBars") S[k] = Number(e.value);
      else S[k] = e.value;
      applyOpt(k);
    });
  });
  panel.querySelector('[data-a="mix"]').addEventListener("click", mixNow);
  panel.querySelector('[data-a="drop"]').addEventListener("click", testDrop);
  panel.querySelector('[data-a="say"]').addEventListener("click", testTalk);
  panel.querySelector('[data-a="club"]').addEventListener("click", () => { setClub(!club); closePanel(); });
  panel.querySelector('[data-a="reset"]').addEventListener("click", () => {
    Object.assign(S, DEFAULTS); save(); endTalk("reset"); revoice(); quality = 2; pickScene(); applyLayout(); replan(); syncUI();
    if (!LY) loadLyrics(token, curItem());
  });

  panel.querySelector('[data-a="log"]').addEventListener("click", async () => {
    const text = JSON.stringify({ version: 9.1, perspektiven: S.persp, ueberblenden: xfade, bildzeitMs: +frameCost.toFixed(1), songwechsel: swaps, fps: Math.round(fps), qualitaet: quality, szene: scene, winter: S.winter, kamera: S.cam ? S.camAmt : 0, drops: dropsNow().map((d) => `${(d.t / 1000).toFixed(1)} s (${d.s.toFixed(2)})`), analyse: !!curInfo, ansager: { haeufigkeit: S.talk, stimme: S.voice, effekt: S.vfx && VOICE_FX[fxKind()] ? `${VOICE_FX[fxKind()].name}, ${S.vfxAmt} %` : "aus", hinweis: voiceHint(), adresse: location.origin, erlaubnis: local.perm, letzteErzeugungMs: local.ms, tonausgabe: AC?.state || "aus", gesang: vocals, ansagen: talkLog }, fehler: errors, uebergaenge: mixLog }, null, 1);
    try {
      await (Spicetify.Platform.ClipboardAPI ? Spicetify.Platform.ClipboardAPI.copy(text) : navigator.clipboard.writeText(text));
      notify("Log copied");
    } catch (_) { notify("Copy failed", true); }
  });

  const LYRIC_NAMES = { chorus: "Chorus only", all: "Full lyrics", off: "Off" };
  const sceneName = () => (S.scene === "auto" ? "Automatic by song" : SCENE_NAMES[S.scene] || SCENE_NAMES.club);
  const nextOf = (list, v) => list[(list.indexOf(v) + 1) % list.length];

  const playPause = () => { const p = Spicetify.Player; isPlaying() ? p.pause() : p.play(); };
  const skip = (dir) => { try { dir < 0 ? Spicetify.Player.back() : Spicetify.Player.next(); } catch (e) { log("Skip failed", e); } };
  const svg = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
  const BAR = {
    back: ["Back", svg("M13 3.2v9.6L5.5 8zM3.2 3.2v9.6"), () => skip(-1)],
    play: ["Play/Pause", "", playPause],
    next: ["Next", svg("M3 3.2v9.6L10.5 8zM12.8 3.2v9.6"), () => skip(1)],
    scene: ["Scene", svg("M2 3.5h12v9H2zM2 10l3.2-3 2.6 2.4L10.2 7 14 10.5"), () => { S.scene = nextOf([...Object.keys(SCENE_NAMES), "auto"], S.scene); applyOpt("scene"); tip("Scene: " + sceneName()); }],
    lyrics: ["Lyrics", svg("M2.5 4h11M2.5 8h7.5M2.5 12h5"), () => { S.lyrics = nextOf(Object.keys(LYRIC_NAMES), S.lyrics); applyOpt("lyrics"); tip("Lyrics: " + LYRIC_NAMES[S.lyrics]); }],
    persp: ["Camera angles", svg("M1.8 5h2.8l1.3-1.8h4.2L11.4 5h2.8v7.8H1.8zM8 6.4a2.6 2.6 0 1 0 .01 0"), () => { S.persp = nextOf(Object.keys(PERSP_NAMES), S.persp); applyOpt("persp"); tip("Camera angles: " + PERSP_NAMES[S.persp]); }],
    winter: ["Winter", svg("M8 1.5v13M2.4 4.75l11.2 6.5M13.6 4.75l-11.2 6.5M6.3 2.6L8 4.2l1.7-1.6M6.3 13.4L8 11.8l1.7 1.6"), () => { S.winter = !S.winter; applyOpt("winter"); tip(S.winter ? "Winter on" : "Winter off"); }],
    talk: ["Announcer", svg("M8 1.8a2.2 2.2 0 0 1 2.2 2.2v3.6a2.2 2.2 0 0 1-4.4 0V4A2.2 2.2 0 0 1 8 1.8M3.4 7.4a4.6 4.6 0 0 0 9.2 0M8 12v2.4M5.6 14.4h4.8"), () => { S.talk = S.talk === "off" ? S.talkOn : "off"; applyOpt("talk"); tip(S.talk === "off" ? "Announcer off" : "Announcer on: " + FREQ[S.talk].name); }],
    mix: ["Mix now", svg("M1.8 4.5h2.4c3.6 0 4 7 7.6 7h2M1.8 11.5h2.4c3.6 0 4-7 7.6-7h2M12 2.6l2 1.9-2 1.9M12 9.6l2 1.9-2 1.9"), () => mixNow()],
    set: ["Settings", svg("M2 4.5h6M12 4.5h2M2 11.5h2M8 11.5h6M10 2.8a1.7 1.7 0 1 0 .01 0M6 9.8a1.7 1.7 0 1 0 .01 0"), () => togglePanel()],
    club: ["Club mode", "", () => setClub(!club)],
  };
  const bar = document.createElement("div"), tipEl = document.createElement("div");
  bar.className = "dj-bar"; tipEl.className = "dj-tip";
  bar.setAttribute("role", "toolbar"); bar.setAttribute("aria-label", "Live DJ controls"); tipEl.setAttribute("role", "status");
  bar.innerHTML = Object.entries(BAR).map(([k, [n, icon]]) => `${k === "scene" || k === "set" ? "<i></i>" : ""}<button type="button" data-b="${k}" title="${n}" aria-label="${n}">${icon}</button>`).join("");
  stage.append(bar, tipEl);
  const barBtn = (k) => bar.querySelector(`[data-b="${k}"]`);
  let tipTimer = 0;
  function tip(text) { tipEl.textContent = text; tipEl.classList.add("show"); clearTimeout(tipTimer); tipTimer = setTimeout(() => tipEl.classList.remove("show"), 1500); }
  let barState = "";
  function syncBar() {
    const playing = isPlaying(), state = [playing, club, S.scene, S.lyrics, S.winter, S.talk, S.persp].join();
    if (state === barState) return;
    barState = state;
    const set = (k, label, icon) => { const e = barBtn(k); e.title = label; e.setAttribute("aria-label", label); if (icon) e.innerHTML = icon; };
    set("play", playing ? "Pause" : "Play", svg(playing ? "M5 3v10M11 3v10" : "M4.5 2.8v10.4L13 8z"));
    set("club", club ? "Exit club mode" : "Club mode", svg(club ? "M6.5 2.5v4h-4M9.5 13.5v-4h4M6.5 6.5L2 2M9.5 9.5L14 14" : "M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5L9 7M2.5 13.5L7 9"));
    set("scene", "Change scene (" + sceneName() + ")"); set("lyrics", "Lyrics: " + LYRIC_NAMES[S.lyrics]); set("winter", S.winter ? "Turn winter off" : "Turn winter on");
    const on = S.talk !== "off"; set("talk", on ? "Turn announcer off" : "Turn announcer on"); barBtn("talk").classList.toggle("on", on); barBtn("talk").setAttribute("aria-pressed", String(on));
    set("persp", "Camera angles: " + PERSP_NAMES[S.persp]); barBtn("persp").classList.toggle("off", S.persp === "off");
    barBtn("lyrics").classList.toggle("off", S.lyrics === "off"); barBtn("winter").classList.toggle("on", S.winter); barBtn("winter").setAttribute("aria-pressed", String(!!S.winter));
  }
  function sleep() { awake = false; stage.classList.remove("awake"); }
  function wake(ms = 2600) {
    if (!awake) { awake = true; stage.classList.add("awake"); syncBar(); }
    clearTimeout(sleepTimer);
    sleepTimer = setTimeout(() => (barHover ? wake() : sleep()), ms);
  }
  let mouseAt = "";
  stage.addEventListener("pointermove", (e) => {
    const at = e.clientX + "/" + e.clientY;
    if (at !== mouseAt) { mouseAt = at; wake(); }
  });
  stage.addEventListener("pointerdown", () => wake());
  stage.addEventListener("pointerleave", () => { barHover = false; if (awake) wake(500); });
  bar.addEventListener("pointerenter", () => { barHover = true; });
  bar.addEventListener("pointerleave", () => { barHover = false; });
  bar.addEventListener("dblclick", (e) => e.stopPropagation());
  bar.addEventListener("click", (e) => {
    e.stopPropagation();
    const btn = e.target.closest("[data-b]");
    if (!btn) return;
    if (e.detail) btn.blur();
    BAR[btn.dataset.b][2]();
    wake();
    syncBar();
  });

  let openedAt = 0, closedAt = 0;
  const isLauncher = (t) => !!t?.closest?.('#dj-fab, [data-b="set"], [aria-label="Live DJ"], [title="Live DJ"]');
  function openPanel() { syncUI(); readXfade(); checkLocal(true); panel.classList.add("open"); openedAt = Date.now(); }
  function closePanel() { panel.classList.remove("open"); closedAt = Date.now(); }
  function togglePanel() {
    if (panel.classList.contains("open")) return closePanel();
    if (Date.now() - closedAt < 350) return;
    openPanel();
  }
  panel.querySelector(".dj-x").addEventListener("click", closePanel);
  document.addEventListener("pointerdown", (e) => {
    if (!panel.classList.contains("open")) return;
    if (panel.contains(e.target) || isLauncher(e.target)) return;
    if (Date.now() - openedAt < 250) return;
    closePanel();
  }, true);

  let stageFront = false;
  document.addEventListener("pointerdown", (e) => { stageFront = stage.contains(e.target); }, true);
  const typing = (e) => !!(e.target?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="textbox"], [role="slider"], [role="combobox"], [role="spinbutton"]'));
  window.addEventListener("keydown", (e) => {
    if (!(club || (stageFront && S.show)) || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || typing(e)) return;
    const act = { Space: playPause, ArrowLeft: () => skip(-1), ArrowRight: () => skip(1) }[e.code];
    if (!act || (e.code === "Space" && e.target?.closest?.(".dj-bar button, #dj-panel button"))) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) { act(); syncBar(); }
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.altKey && e.code === "KeyD") { e.preventDefault(); togglePanel(); }
    else if (e.key === "Escape") {
      if (panel.classList.contains("open")) closePanel();
      else if (club) setClub(false);
    }
  }, true);

  const ICON = `<svg role="img" height="16" width="16" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5a6 6 0 0 0-6 6v3.2A2.3 2.3 0 0 0 4.3 13H5V8.5H3.5v-1a4.5 4.5 0 0 1 9 0v1H11V13h.7A2.3 2.3 0 0 0 14 10.7V7.5a6 6 0 0 0-6-6z"/></svg>`;
  function addFab() {
    if (document.getElementById("dj-fab")) return;
    const fab = document.createElement("button");
    fab.id = "dj-fab"; fab.title = "Live DJ"; fab.innerHTML = ICON;
    fab.addEventListener("click", togglePanel);
    document.body.appendChild(fab);
  }
  function addLauncher(tries = 0) {
    let made = false;
    try {
      if (Spicetify.Playbar?.Button) { new Spicetify.Playbar.Button("Live DJ", ICON, () => togglePanel(), false, false, true); made = true; }
    } catch (e) { log("Playbar-Knopf ging nicht:", e); }
    if (!made) {
      try { if (Spicetify.Topbar?.Button) { new Spicetify.Topbar.Button("Live DJ", ICON, () => togglePanel()); made = true; } }
      catch (e) { log("Topbar-Knopf ging nicht:", e); }
    }
    if (!made && tries < 20) { setTimeout(() => addLauncher(tries + 1), 250); return; }
    setTimeout(() => { if (!document.querySelector('[aria-label="Live DJ"], [title="Live DJ"]')) addFab(); }, 2000);
  }

  Spicetify.Player.addEventListener("songchange", onSongChange);
  pickScene();
  scene = sceneNext;
  applyLayout();
  addLauncher();
  syncUI();
  onSongChange();

  const timer = setInterval(tick, 50);
  try {
    const w = new Worker(URL.createObjectURL(new Blob(["setInterval(() => postMessage(0), 50)"], { type: "text/javascript" })));
    w.onmessage = () => { clearInterval(timer); tick(); };
    w.onerror = (e) => { e.preventDefault(); log("Worker gesperrt, normaler Timer bleibt"); };
  } catch (_) {}
  requestAnimationFrame(frame);
  checkLocal();
  window.__liveDJ = {
    mixNow, dropFx, testDrop, state: () => ({ mix, plan, djMode, quality, frameCost, fx, activeDeck }),
    test: { probe: () => ({ sway: sway(), pulse: pulse(), t: lastT, travel, p: visP(), uris: [decks[activeDeck].uri, decks[1 - activeDeck].uri], hands: hands.map((h) => [h.x, h.y]), pal: PAL.map((c) => +c.h.toFixed(2)), rgb: PAL.map(palRgb), plan, bt, dr: { ...dr }, cam: { ...cam } }), planExit, dropsNow, S, pickScene, autoScene, scene: () => scene, log: () => mixLog, errors, visP, visOf, lyricNow, lyrics: () => LY, pickFx, setFx, layoutLine, layoutList, layoutWord, fadeHint, state: () => ({ mix, activeDeck, decks }), setQuality: (q) => { quality = q; resize(); }, setClub, textSeen, heat: () => heat, figs: () => FIG, swaps: () => swaps, lyA: () => lyA, vfx: { VOICE_FX, SCENE_FX, makeVfx, tuneVfx, fxKind, now: () => vfx },

      shot: (n) => { const l = VIEWS[scene], i = l.findIndex((v) => v.n === n); cam.lock = i < 0 ? null : i; if (i >= 0) { cam.vi = i; cam.cut = true; } return l.map((v) => v.n); },
      talk: { log: () => talkLog, now: () => talking, duck: () => duck, settle: () => settle, show: () => show, ahead: () => ahead, vocals: () => vocals, local, clips, voiceHint, testTalk, pickText, factsOf, fitsFacts, free, place, bubble: (text) => { bubble = text ? { text, on: performance.now(), off: 0, ms: guessMs(text) } : null; }, songVol, guessMs, winVoice, whoIs, checkLocal, BRICKS, entryOf, said } },
  };
  log("v9.1 geladen");
})();
