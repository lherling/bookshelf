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
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  // A box can hold several lines of lettering (a hand-drawn box round a stacked title, say).
  // Rows with no ink split it into one box per line; specks such as the dot of an i stay with their line.
  function splitLines(c, b) {
    const W = c.width, d = c.data || (c.data = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, c.height).data);
    const [R, G, B] = rgb(edgeColour(c, b));
    const x0 = Math.max(0, Math.round(b.x0)), x1 = Math.min(W, Math.round(b.x1)), y0 = Math.max(0, Math.round(b.y0)), y1 = Math.min(c.height, Math.round(b.y1));
    const isInk = i => Math.abs(d[i] - R) + Math.abs(d[i + 1] - G) + Math.abs(d[i + 2] - B) > 90;
    const rowInk = y => { let n = 0; for (let x = x0; x < x1; x++) if (isInk((y * W + x) * 4)) n++; return n / Math.max(1, x1 - x0) > .012; };
    let runs = [], s = -1;
    for (let y = y0; y <= y1; y++) {
      const on = y < y1 && rowInk(y);
      if (on && s < 0) s = y; else if (!on && s >= 0) { runs.push([s, y]); s = -1; }
    }
    if (!runs.length) return [b];
    // close tiny gaps (anti-aliasing, thin strokes) and fold small runs into the nearest line
    const tall = Math.max(...runs.map(r => r[1] - r[0]));
    for (let i = runs.length - 1; i > 0; i--) if (runs[i][0] - runs[i - 1][1] < Math.max(2, tall * .06)) { runs[i - 1][1] = runs[i][1]; runs.splice(i, 1); }
    const big = () => Math.max(...runs.map(r => r[1] - r[0]));
    for (let i = 0; i < runs.length && runs.length > 1;) {
      const r = runs[i], up = runs[i - 1], dn = runs[i + 1], gUp = up ? r[0] - up[1] : 1e9, gDn = dn ? dn[0] - r[1] : 1e9;
      if (r[1] - r[0] >= big() * .4 || Math.min(gUp, gDn) > big() * .2) { i++; continue; }
      const into = gUp <= gDn ? i - 1 : i + 1;
      const t = runs[into]; t[0] = Math.min(t[0], r[0]); t[1] = Math.max(t[1], r[1]); runs.splice(i, 1); i = 0;
    }
    if (runs.length < 2) return [b];
    // each line trimmed to its own ink, with a little margin
    return runs.map(([a, z]) => {
      let l = x1, r = x0;
      for (let y = a; y < z; y++) for (let x = x0; x < x1; x++) if (isInk((y * W + x) * 4)) { if (x < l) l = x; if (x >= r) r = x + 1; }
      const h = z - a, m = h * .14;
      return { x0: Math.max(b.x0, l - m), y0: Math.max(b.y0, a - h * .18), x1: Math.min(b.x1, r + m), y1: Math.min(b.y1, z + h * .18) };
    });
  }
  // Drop what isn't lettering: bits of picture that reach in from the edge of the crop, and dust.
  // Faint pixels stay only right next to a letter, so their soft edges survive.
  // `inner` is the lettering's own box; anything that reaches the outer margin came from elsewhere on the cover
  function clean(d, w, h, inner, lineH) {
    const n = w * h, lab = new Int32Array(n).fill(-1), solid = i => d[i * 4 + 3] > 60, comps = [];
    for (let i = 0; i < n; i++) {
      if (lab[i] >= 0 || !solid(i)) continue;
      const id = comps.length, st = [i], c = { area: 0, edge: false, px: [] }; lab[i] = id;
      while (st.length) {
        const p = st.pop(), x = p % w, y = (p - x) / w; c.area++; c.px.push(p);
        if ((x === 0 && inner.x0 > 0) || (y === 0 && inner.y0 > 0) || (x === w - 1 && inner.x1 < w) || (y === h - 1 && inner.y1 < h)) c.edge = true;
        if (x >= inner.x0 && x < inner.x1 && y >= inner.y0 && y < inner.y1) { c.in = true; c.inArea = (c.inArea || 0) + 1; }
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx; if (lab[q] < 0 && solid(q)) { lab[q] = id; st.push(q); }
        }
      }
      comps.push(c);
    }
    const total = comps.filter(c => c.in).reduce((s, c) => s + c.area, 0), dust = Math.max(4, lineH * lineH * .002);
    const keep = new Uint8Array(n);
    for (const c of comps) if (c.in && !(c.area < dust || (c.edge && c.area < total * .3 && c.inArea < c.area * .6))) for (const p of c.px) keep[p] = 1;
    const near = new Uint8Array(n), r = 2;
    for (let p = 0; p < n; p++) if (keep[p]) { const x = p % w, y = (p - x) / w; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < w && ny < h) near[ny * w + nx] = 1; } }
    for (let p = 0; p < n; p++) if (!keep[p] && !(near[p] && !solid(p))) d[p * 4 + 3] = 0;
  }
  // Lay the cover's lines end to end on one line, as a spine has it, each at its size on the cover,
  // then turn it to run down the spine.
  function compose(c, boxes, spineW, spineL, doPad = true) {
    boxes = boxes.flatMap(b => splitLines(c, b));
    if (doPad) boxes = boxes.map(b => pad(grow(c, { ...b }), c));
    const H = Math.max(...boxes.map(b => b.y1 - b.y0)), gap = H * .3;
    const W = boxes.reduce((s, b) => s + (b.x1 - b.x0), 0) + gap * (boxes.length - 1);
    const k = Math.min(1, (spineL * 1.7) / W, (spineW * 1.7) / H); // extra pixels for sharp screens
    const out = document.createElement('canvas'); out.width = Math.max(1, Math.round(H * k)); out.height = Math.max(1, Math.round(W * k));
    const x = out.getContext('2d'); x.imageSmoothingQuality = 'high';
    x.translate(out.width, 0); x.rotate(Math.PI / 2); x.scale(k, k);
    let cx = 0;
    for (const b of boxes) {
      // lift each line off the cover: anything close to the colour around it becomes see-through,
      // so texture or photo behind the title doesn't show as a patch on the spine
      // worked on with a margin of cover round it, so a picture reaching in from outside can be told from a letter
      const bw = Math.max(1, Math.round(b.x1 - b.x0)), bh = Math.max(1, Math.round(b.y1 - b.y0)), m = Math.round(bh * .3);
      const e = { x0: Math.max(0, Math.round(b.x0) - m), y0: Math.max(0, Math.round(b.y0) - m) };
      e.x1 = Math.min(c.width, Math.round(b.x0) + bw + m); e.y1 = Math.min(c.height, Math.round(b.y0) + bh + m);
      const ew = e.x1 - e.x0, eh = e.y1 - e.y0;
      const t = document.createElement('canvas'); t.width = ew; t.height = eh;
      const tx = t.getContext('2d', { willReadFrequently: true }); tx.drawImage(c, e.x0, e.y0, ew, eh, 0, 0, ew, eh);
      const [R, G, B] = rgb(edgeColour(c, b)), id = tx.getImageData(0, 0, ew, eh), d = id.data;
      for (let i = 0; i < d.length; i += 4) { const dist = Math.abs(d[i] - R) + Math.abs(d[i + 1] - G) + Math.abs(d[i + 2] - B); d[i + 3] = Math.round(d[i + 3] * Math.min(1, Math.max(0, (dist - 45) / 70))); }
      const ix = Math.round(b.x0) - e.x0, iy = Math.round(b.y0) - e.y0;
      clean(d, ew, eh, { x0: ix, y0: iy, x1: ix + bw, y1: iy + bh }, bh);
      tx.putImageData(id, 0, 0);
      x.drawImage(t, ix, iy, bw, bh, cx, (H - bh) / 2, bw, bh); cx += bw + gap;
    }
    const fr = b => ({ x0: b.x0 / c.width, y0: b.y0 / c.height, x1: b.x1 / c.width, y1: b.y1 / c.height });
    const bg = edgeColour(c, boxes[0]);
    // how clearly the letters stand off the spine colour (1 = not at all, 21 = black on white)
    const od = out.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, out.width, out.height).data, cs = [];
    const lum = (r, g, b) => { const l = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; return .2126 * l(r) + .7152 * l(g) + .0722 * l(b); };
    const z = lum(...rgb(bg));
    for (let i = 0; i < od.length; i += 4) if (od[i + 3] > 200) { const a = lum(od[i], od[i + 1], od[i + 2]); cs.push((Math.max(a, z) + .05) / (Math.min(a, z) + .05)); }
    cs.sort((p, q) => p - q);
    const contrast = cs.length ? cs[Math.floor(cs.length * .75)] : 1, n = cs.length;
    // the lettering turned back to read left to right, on its spine colour, for checking what it says
    const row = document.createElement('canvas'); row.width = out.height; row.height = out.width;
    const rx = row.getContext('2d'); rx.fillStyle = bg; rx.fillRect(0, 0, row.width, row.height);
    rx.translate(0, row.height); rx.rotate(-Math.PI / 2); rx.drawImage(out, 0, 0);
    return { url: out.toDataURL('image/webp', .84), bg, boxes: boxes.map(fr), contrast, ink: n / (out.width * out.height), row };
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
    const r = build(c, t.boxes, a?.boxes, book, true, t.conf);
    // read the cut-out back and check it says the book's title
    const m = await matches(w, r._row, title);
    r.q.m = +m.toFixed(2); if (m < .75) r.weak = true;
    delete r._row; return r;
  }
  // boxes in the canvas's own pixels
  // `weak`: the cut-out is likely to look muddy or wrong, so the shelf should use a typeset spine instead
  function build(c, tBoxes, aBoxes, book, doPad = true, conf = null) {
    const sh = shape(book.pages);
    const ti = compose(c, tBoxes, sh.w, sh.l, doPad);
    const au = aBoxes?.length ? compose(c, aBoxes, sh.w * .8, sh.l * .38, doPad) : null;
    const weak = ti.contrast < 2.2 || ti.ink < .03 || (conf != null && conf < 55);
    return { _row: ti.row, title: ti.url, author: au?.url || null, bg: ti.bg, v: 3, tb: ti.boxes, ab: au?.boxes || null, weak, q: { c: +ti.contrast.toFixed(2), i: +ti.ink.toFixed(3), o: conf && Math.round(conf) } };
  }
  // share of the title's words found when the cut-out is read back (small words count only if present)
  async function matches(w, row, title) {
    const big = document.createElement('canvas'), k = Math.max(1, 90 / row.height);
    big.width = Math.round(row.width * k) + 40; big.height = Math.round(row.height * k) + 40;
    const bx = big.getContext('2d'); bx.fillStyle = row.getContext('2d').getImageData(0, 0, 1, 1).data.slice(0, 3).reduce((s, v) => s + v.toString(16).padStart(2, '0'), '#');
    bx.fillRect(0, 0, big.width, big.height); bx.drawImage(row, 20, 20, big.width - 40, big.height - 40);
    const toks = tokens(title), key = toks.filter(t => !STOP.has(t)).length ? toks.filter(t => !STOP.has(t)) : toks;
    let best = 0;
    for (const psm of ['7', '6']) {
      await w.setParameters({ tessedit_pageseg_mode: psm });
      const { data } = await w.recognize(big);
      const read = tokens(data.text), joined = read.join('');
      const found = key.filter(t => read.some(r => (t.length <= 2 ? r === t : sim(t, r) >= .72)) || (t.length > 3 && joined.includes(t)));
      best = Math.max(best, found.length / key.length); if (best >= 1) break;
    }
    return best;
  }
  // manual: a box, or a list of boxes (one per line of lettering), as fractions of the cover (0–1)
  function fromBoxes(img, tBox, aBox, book) {
    const c = canvasOf(img), f = b => b && [].concat(b).map(r => ({ x0: r.x0 * c.width, y0: r.y0 * c.height, x1: r.x1 * c.width, y1: r.y1 * c.height }));
    const r = build(c, f(tBox), f(aBox), book, false); // a hand-drawn box already has its margin
    delete r._row; return r;
  }
  return { auto, fromBoxes, ready: () => worker() };
})();
