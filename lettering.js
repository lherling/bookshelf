// Spine lettering taken from the book's own cover.
// Finds the title (and author) on the cover with in-browser text recognition,
// then cuts that lettering out and turns it to run down the spine.
window.Lettering = (() => {
  const BASE = new URL('vendor/tesseract/', document.currentScript?.src || location.href).href;
  let workerP = null;

  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.append(s); });
  }
  function worker() {
    workerP ??= (async () => {
      if (!window.Tesseract) await loadScript(BASE + 'tesseract.min.js');
      return Tesseract.createWorker('eng', 1, { workerPath: BASE + 'worker.min.js', corePath: BASE + 'core', langPath: BASE + 'lang', gzip: true });
    })();
    return workerP;
  }

  // ---------- text matching
  const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
  function lev(a, b) {
    const m = a.length, n = b.length; if (!m || !n) return m || n;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
    return prev[n];
  }
  const sim = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length);
  const tokens = s => String(s || '').split(/[\s\-–—/]+/).map(norm).filter(Boolean);
  const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'to', 'in', 'on', 'at', 'for', 'by', 'with']);

  function words(data) {
    const out = [];
    for (const bl of data.blocks || []) for (const p of bl.paragraphs) for (const ln of p.lines) for (const w of ln.words) {
      const t = norm(w.text); if (!t) continue;
      const prev = out[out.length - 1], h = w.bbox.y1 - w.bbox.y0;
      if (prev && prev.line === ln && prev.single && t.length === 1 && w.bbox.x0 - prev.b.x1 < h * 1.2) {
        prev.t += t; prev.b = { x0: prev.b.x0, y0: Math.min(prev.b.y0, w.bbox.y0), x1: w.bbox.x1, y1: Math.max(prev.b.y1, w.bbox.y1) }; prev.h = prev.b.y1 - prev.b.y0; continue;
      }
      out.push({ t, b: { ...w.bbox }, h, line: ln, conf: w.confidence, single: t.length === 1 });
    }
    return out;
  }
  // Find the lines of the cover that carry `text`, preferring the biggest lettering.
  function locate(ws, text, exclude = new Set()) {
    const toks = tokens(text); if (!toks.length) return null;
    const hits = [];
    for (const w of ws) {
      if (exclude.has(w)) continue;
      let best = -1, bs = 0;
      toks.forEach((t, i) => { const s = (t.length <= 2 || w.t.length <= 2) ? (t === w.t ? 1 : 0) : sim(t, w.t); if (s > bs) { bs = s; best = i; } });
      if (bs >= (toks[best]?.length > 4 ? .72 : .85) && w.t.length >= 2) hits.push({ ...w, tok: best, s: bs });
      // OCR sometimes glues two words together
      else if (w.t.length > 5) toks.forEach((t, i) => { const n = toks[i + 1]; if (n && sim(t + n, w.t) >= .8) hits.push({ ...w, tok: i, tok2: i + 1, s: .8 }); });
    }
    const stops = hits.filter(h => STOP.has(toks[h.tok]));
    const real = new Set(hits.filter(h => !STOP.has(toks[h.tok])).map(h => h.line));
    for (let i = hits.length - 1; i >= 0; i--) if (STOP.has(toks[hits[i].tok]) && !real.has(hits[i].line)) hits.splice(i, 1);
    if (!hits.some(h => !STOP.has(toks[h.tok]))) return null;
    const top = hits.filter(h => !STOP.has(toks[h.tok])).reduce((a, b) => (b.h * b.s > a.h * a.s ? b : a));
    const near = hits.filter(w => w.h >= top.h * .5 && w.h <= top.h * 1.9 && Math.abs((w.b.y0 + w.b.y1) / 2 - (top.b.y0 + top.b.y1) / 2) <= top.h * 4.5);
    const got = new Set(); for (const w of near) { got.add(w.tok); if (w.tok2 != null) got.add(w.tok2); }
    const key = i => !STOP.has(toks[i]) || toks.length === 1;
    const need = toks.filter((_, i) => key(i)).length;
    const meaningful = [...got].filter(key).length;
    if (meaningful / Math.max(1, need) < (need <= 2 ? .99 : .6)) return null;
    // one box per cover line, widened to the other words of similar size on that line
    const lines = new Map();
    for (const w of near) { const L = lines.get(w.line) || []; L.push(w); lines.set(w.line, L); }
    const used = new Set();
    const boxes = [...lines].map(([ln, ws2]) => {
      const h = Math.max(...ws2.map(w => w.h));
      const lw = ws.filter(w => w.line === ln && w.h >= h * .6 && !exclude.has(w));
      lw.forEach(w => used.add(w));
      const xs0 = lw.map(w => w.b.x0), xs1 = lw.map(w => w.b.x1), ys0 = lw.map(w => w.b.y0), ys1 = lw.map(w => w.b.y1);
      return { x0: Math.min(...xs0), y0: Math.min(...ys0), x1: Math.max(...xs1), y1: Math.max(...ys1) };
    });
    const U = { x0: Math.min(...boxes.map(b => b.x0)), y0: Math.min(...boxes.map(b => b.y0)), x1: Math.max(...boxes.map(b => b.x1)), y1: Math.max(...boxes.map(b => b.y1)) };
    for (const s of stops) {
      if (lines.has(s.line) || used.has(s) || s.h < top.h * .25) continue;
      const cy = (s.b.y0 + s.b.y1) / 2;
      if (cy > U.y0 - top.h * 2.2 && cy < U.y1 + top.h * 2.2 && s.b.x1 > U.x0 - top.h && s.b.x0 < U.x1 + top.h) { boxes.push({ ...s.b }); used.add(s); lines.set(s.line, [s]); }
    }
    boxes.sort((a, b) => a.y0 - b.y0);
    return { boxes, used, conf: near.reduce((s, w) => s + w.conf, 0) / near.length };
  }

  // ---------- image work
  function canvasOf(img, maxH = 1200) {
    const k = Math.min(3, maxH / (img.naturalHeight || img.height));
    const c = document.createElement('canvas'); c.width = Math.round((img.naturalWidth || img.width) * k); c.height = Math.round((img.naturalHeight || img.height) * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); c.k = k; return c;
  }
  function grow(c, b) {
    const W = c.width, H = c.height, d = c.data || (c.data = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data);
    const h = b.y1 - b.y0, bg = edgeColour(c, pad(b, c)), R = parseInt(bg.slice(1, 3), 16), G = parseInt(bg.slice(3, 5), 16), B = parseInt(bg.slice(5, 7), 16);
    const y0 = Math.max(0, Math.round(b.y0)), y1 = Math.min(H, Math.round(b.y1));
    const ink = x => { let n = 0; for (let y = y0; y < y1; y++) { const i = (y * W + x) * 4; if (Math.abs(d[i] - R) + Math.abs(d[i + 1] - G) + Math.abs(d[i + 2] - B) > 90) n++; } return n / Math.max(1, y1 - y0) > .05; };
    for (const dir of [1, -1]) {
      let x = Math.round(dir > 0 ? b.x1 : b.x0 - 1), empty = 0; const lim = h * 1.3, start = x;
      while (x >= 0 && x < W && Math.abs(x - start) < lim) {
        if (ink(x)) { empty = 0; if (dir > 0) b.x1 = x + 1; else b.x0 = x; } else if (++empty > h * .3) break;
        x += dir;
      }
    }
    return b;
  }
  function pad(b, c) {
    const h = b.y1 - b.y0, px = h * .14, py = h * .2;
    return { x0: Math.max(0, b.x0 - px), y0: Math.max(0, b.y0 - py), x1: Math.min(c.width, b.x1 + px), y1: Math.min(c.height, b.y1 + py) };
  }
  // the colour around the lettering, so the spine can be painted to match
  function edgeColour(c, b) {
    const x = c.getContext('2d', { willReadFrequently: true }), w = Math.max(1, Math.round(b.x1 - b.x0)), h = Math.max(1, Math.round(b.y1 - b.y0));
    const d = x.getImageData(Math.round(b.x0), Math.round(b.y0), w, h).data, ch = [[], [], []];
    const take = (px, py) => { const i = (py * w + px) * 4; ch[0].push(d[i]); ch[1].push(d[i + 1]); ch[2].push(d[i + 2]); };
    for (let px = 0; px < w; px++) { take(px, 0); take(px, h - 1); }
    for (let py = 0; py < h; py++) { take(0, py); take(w - 1, py); }
    const med = a => a.sort((p, q) => p - q)[a.length >> 1];
    return '#' + ch.map(a => med(a).toString(16).padStart(2, '0')).join('');
  }
  // Lay the cover's lines out either as they sit on the cover, or end to end on one line,
  // whichever gives bigger lettering on a spine of this shape; then turn it to run down the spine.
  function compose(c, boxes, spineW, spineL, doPad = true) {
    if (doPad) boxes = boxes.map(b => pad(grow(c, { ...b }), c));
    const u = { x0: Math.min(...boxes.map(b => b.x0)), y0: Math.min(...boxes.map(b => b.y0)), x1: Math.max(...boxes.map(b => b.x1)), y1: Math.max(...boxes.map(b => b.y1)) };
    const H = Math.max(...boxes.map(b => b.y1 - b.y0));
    const rowW = boxes.reduce((s, b) => s + (b.x1 - b.x0) * H / (b.y1 - b.y0), 0) + H * .35 * (boxes.length - 1);
    const fitScale = (w, h) => Math.min(spineW / h, spineL / w);
    const single = boxes.length > 1 && fitScale(rowW, H) > fitScale(u.x1 - u.x0, u.y1 - u.y0) * 1.15;
    const W = single ? rowW : u.x1 - u.x0, Ht = single ? H : u.y1 - u.y0;
    const k = Math.min(1, (spineL * 1.7) / W, (spineW * 1.7) / Ht); // extra pixels for sharp screens
    const out = document.createElement('canvas'); out.width = Math.max(1, Math.round(Ht * k)); out.height = Math.max(1, Math.round(W * k));
    const x = out.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high';
    x.translate(out.width, 0); x.rotate(Math.PI / 2); x.scale(k, k);
    if (single) {
      let cx = 0;
      for (const b of boxes) { const s = H / (b.y1 - b.y0), w = (b.x1 - b.x0) * s; x.drawImage(c, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0, cx, 0, w, H); cx += w + H * .35; }
    } else x.drawImage(c, u.x0, u.y0, W, Ht, 0, 0, W, Ht);
    // lift the letters off the cover: anything close to the surrounding colour becomes see-through,
    // so texture or photo behind the title doesn't show as a patch on the spine
    const bg = edgeColour(c, single ? boxes[0] : u), R = parseInt(bg.slice(1, 3), 16), G = parseInt(bg.slice(3, 5), 16), B = parseInt(bg.slice(5, 7), 16);
    const id = x.getImageData(0, 0, out.width, out.height), d = id.data;
    for (let i = 0; i < d.length; i += 4) { const dist = Math.abs(d[i] - R) + Math.abs(d[i + 1] - G) + Math.abs(d[i + 2] - B); d[i + 3] = Math.round(d[i + 3] * Math.min(1, Math.max(0, (dist - 45) / 70))); }
    x.putImageData(id, 0, 0);
    return { url: out.toDataURL('image/webp', .84), bg };
  }

  // Spine shape at full size, used to choose the layout
  const shape = pages => { const w = Math.min(58, Math.max(32, 24 + (pages || 300) / 22)); return { w: w - 10, l: 190 * .64 }; };

  async function auto(img, book) {
    const c = canvasOf(img), title = String(book.title).split(':')[0];
    const w = await worker();
    const neg = src => { const n = document.createElement('canvas'); n.width = src.width; n.height = src.height; const nx = n.getContext('2d'); nx.filter = 'invert(1) grayscale(1) contrast(1.4)'; nx.drawImage(src, 0, 0); return n; };
    const small = canvasOf(img, 560);
    // big covers' lettering is often too large for the reader, so also try a smaller copy
    const passes = [[c, '11', 1], [small, '11', c.width / small.width], [c, '3', 1], [neg(c), '11', 1]];
    let ws = [], t = null;
    for (const [src, psm, f] of passes) {
      await w.setParameters({ tessedit_pageseg_mode: psm });
      const { data } = await w.recognize(src, {}, { blocks: true });
      ws = words(data).map(x => f === 1 ? x : { ...x, b: { x0: x.b.x0 * f, y0: x.b.y0 * f, x1: x.b.x1 * f, y1: x.b.y1 * f }, h: x.h * f });
      t = locate(ws, title); if (t) break;
    }
    if (!t) return null;
    const a = book.author ? locate(ws, book.author, t.used) : null;
    return build(c, t.boxes, a?.boxes, book);
  }
  // boxes in the canvas's own pixels
  function build(c, tBoxes, aBoxes, book, doPad = true) {
    const sh = shape(book.pages);
    const ti = compose(c, tBoxes, sh.w, sh.l, doPad);
    const au = aBoxes?.length ? compose(c, aBoxes, sh.w * .8, sh.l * .38, doPad) : null;
    return { title: ti.url, author: au?.url || null, bg: ti.bg };
  }
  // manual: a box, or a list of boxes (one per line of lettering), as fractions of the cover (0–1)
  function fromBoxes(img, tBox, aBox, book) {
    const c = canvasOf(img), f = b => b && [].concat(b).map(r => ({ x0: r.x0 * c.width, y0: r.y0 * c.height, x1: r.x1 * c.width, y1: r.y1 * c.height }));
    return build(c, f(tBox), f(aBox), book, false); // a hand-drawn box already has its margin
  }
  return { auto, fromBoxes, ready: () => worker() };
})();
