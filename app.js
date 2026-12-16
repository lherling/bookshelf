{
const $ = s => document.querySelector(s);
const KEY = 'bookshelf.v1';
const OL = 'https://openlibrary.org';
const COV = 'https://covers.openlibrary.org/b';

// ---------- state
let state;
try { state = JSON.parse(localStorage.getItem(KEY)); } catch { state = null; }
if (!state || !Array.isArray(state.books)) state = { books: structuredClone(window.SEED || []) };
const books = () => state.books;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { toast("Couldn't save: this browser's storage is full. Export a backup."); }
}

// ---------- helpers
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hash = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const surname = a => (a || '').trim().split(/\s+/).pop() || '';
const AUTO = 'nncsumy'; // typefaces for typeset spines, picked per book (serif a little more often)
const PAL = [['#2f4858', '#e9dcc3'], ['#7b3f3a', '#f3e3cf'], ['#3e5a47', '#efe6d2'], ['#d8c7a3', '#3a2a1a'], ['#4a4063', '#ead9b8'], ['#1f2a36', '#d9b77a'], ['#b4553d', '#f6eadb'], ['#e9e2d3', '#7b3f3a']];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// tidy any date into YYYY-MM (or YYYY) so the shelf sorts properly
function normDate(s) {
  s = String(s || '').trim(); if (!s) return '';
  let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, '0')}`;
  if ((m = s.match(/^(\d{1,2})[-/.](\d{4})$/))) return `${m[2]}-${m[1].padStart(2, '0')}`;
  if ((m = s.match(/^(\d{1,2})[-/.]\d{1,2}[-/.](\d{4})$/))) return `${m[2]}-${m[1].padStart(2, '0')}`; // month/day/year
  if ((m = s.match(/([a-z]{3,})\.?\s*,?\s*(\d{4})/i))) { const i = MON.findIndex(x => x.slice(0, 3).toLowerCase() === m[1].slice(0, 3).toLowerCase()); if (i >= 0) return `${m[2]}-${String(i + 1).padStart(2, '0')}`; }
  if ((m = s.match(/^(\d{4})$/))) return m[1];
  return s; // leave anything unrecognisable as it was
}
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const uid = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let toastT = 0;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 3200); }

function coverUrl(b, size = 'M') {
  if (b.cover) return b.cover;
  if (b.coverId) return `${COV}/id/${b.coverId}-${size}.jpg`;
  if (b.isbn) return `${COV}/isbn/${b.isbn}-${size}.jpg?default=false`;
  return '';
}
function coverHTML(b, size) {
  const u = !b.noCover && coverUrl(b, size);
  const gc = `<div class="gc" style="--bg:${esc(b.bg || '#3a2516')};--fg:${esc(b.fg || '#f2e4cc')}">${esc(b.title)}<small>${esc(b.author)}</small></div>`;
  return u ? `<img src="${esc(u)}" alt="Cover of ${esc(b.title)}" loading="lazy" crossorigin="anonymous">` : gc;
}

// ---------- spine colours, taken from the cover itself
function loadImg(src) {
  return new Promise(res => {
    if (!src) return res(null);
    const i = new Image(); i.crossOrigin = 'anonymous';
    const t = setTimeout(() => res(null), 12000);
    i.onload = () => { clearTimeout(t); res(i.naturalWidth > 2 ? i : null); }; i.onerror = () => { clearTimeout(t); res(null); }; i.src = src;
  });
}
const lin = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; };
const L = c => .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2]);
const contrast = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const sat = c => { const mx = Math.max(...c), mn = Math.min(...c); return mx ? (mx - mn) / mx : 0; };
const lumHex = h => L([1, 3, 5].map(i => parseInt(String(h).slice(i, i + 2), 16) || 0));
const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
function palette(img) {
  const W = 60, H = 90, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, W, H);
  let d; try { d = x.getImageData(0, 0, W, H).data; } catch { return null; }
  const bins = (from, to, shift) => {
    const m = new Map();
    for (let y = 0; y < H; y++) for (let xx = from; xx < to; xx++) {
      const i = (y * W + xx) * 4, k = (d[i] >> shift) << 16 | (d[i + 1] >> shift) << 8 | (d[i + 2] >> shift);
      const e = m.get(k) || [0, 0, 0, 0]; e[0]++; e[1] += d[i]; e[2] += d[i + 1]; e[3] += d[i + 2]; m.set(k, e);
    }
    return [...m.values()].map(e => ({ n: e[0], c: [e[1] / e[0], e[2] / e[0], e[3] / e[0]] })).sort((a, b) => b.n - a.n);
  };
  let bg = bins(0, 9, 4)[0].c;
  if (L(bg) > .9) bg = [244, 240, 232]; // pure white reads as harsh under warm light
  const all = bins(0, W, 5), tot = W * H;
  let best = null;
  for (const e of all) {
    if (e.n / tot < .015) continue;
    const s = contrast(e.c, bg) * (1 + .6 * sat(e.c));
    if (!best || s > best.s) best = { s, c: e.c };
  }
  let fg = best ? best.c : [246, 241, 232];
  if (contrast(fg, bg) < 3.2) fg = L(bg) < .25 ? [246, 241, 232] : [28, 24, 20];
  // a third colour for the head cap and the thin bands: the most vivid one that stands apart from the spine
  let ac = null;
  for (const e of all) {
    if (e.n / tot < .006 || contrast(e.c, bg) < 1.6) continue;
    const s = sat(e.c) * Math.min(3, contrast(e.c, bg));
    if (sat(e.c) > .35 && (!ac || s > ac.s)) ac = { s, c: e.c };
  }
  return { bg: hex(bg), fg: hex(fg), ac: hex(ac ? ac.c : fg) };
}
function fallbackColours(b) { const [bg, fg] = PAL[hash(b.title) % PAL.length]; return { bg, fg }; }

// Look up anything a book is missing (cover, colours) in the background, one at a time.
const queue = []; let busy = false;
function need(b) { if ((!b.bg || (!('ac' in b) && !b.noCover)) && !b.pending) { b.pending = true; queue.push(b.id); pump(); } }
async function pump() {
  if (busy) return; busy = true;
  while (queue.length) {
    const id = queue.shift(), b = books().find(x => x.id === id); if (!b) continue;
    try { await fill(b); } catch (e) { console.warn('lookup failed', b.title, e); Object.assign(b, fallbackColours(b)); }
    delete b.pending; save(); soon();
    await new Promise(r => setTimeout(r, 120));
  }
  busy = false;
}
async function fill(b) {
    if (b.bg) { // colours already set: only the accent is missing
      const img = await loadImg(coverUrl(b, 'M')); const p = img && palette(img);
      b.ac = p ? p.ac : null; return;
    }
    let img = await loadImg(coverUrl(b, 'M'));
    if (!img && !b.cover && !b.coverTried) {
      b.coverTried = true;
      const doc = (await search(`${b.title} ${b.author || ''}`, 5)).find(d => d.cover_i);
      if (doc) { b.coverId = doc.cover_i; b.year ??= doc.first_publish_year; if (!b.pages && doc.number_of_pages_median) b.pages = doc.number_of_pages_median; img = await loadImg(coverUrl(b, 'M')); }
    }
    Object.assign(b, (img && palette(img)) || fallbackColours(b));
    if (img) { delete b.retry; delete b.noCover; }
    else if (coverUrl(b, 'M')) b.retry = true; // probably a network hiccup: try again next visit
    else b.noCover = true;
}
// ---------- spine lettering cut from the cover (see lettering.js)
const lq = []; let lbusy = false;
function needLetter(b) {
  if (b.letterTried || b.lpending || !b.bg || b.noCover || !coverUrl(b, 'L') || !window.Lettering) return;
  b.lpending = true; lq.push(b.id); lpump();
}
async function lpump() {
  if (lbusy) return; lbusy = true;
  while (lq.length) {
    progress();
    const id = lq.shift(), b = books().find(x => x.id === id); if (!b) continue;
    try {
      const img = await loadImg(coverUrl(b, 'L'));
      if (img) { const r = await Lettering.auto(img, b); if (r) { b.letter = r; if (!b.letterPick && b.useLetter !== false) b.useLetter = !r.weak; } else if (b.letter) b.letter.v = 3; b.letterTried = true; }
    } catch (e) { console.warn('lettering failed', b.title, e); b.letterTried = true; }
    delete b.lpending; save(); soon();
    if (cur === b) fontPicker();
  }
  lbusy = false; progress();
}
function progress() { const n = lq.length + (lbusy ? 1 : 0); $('#lprog').textContent = n ? `Matching spine lettering to covers: ${n} to go. You can keep using the shelf.` : ''; }
// background updates redraw the shelf, but not under a book you're pointing at or a shelf you're dragging
let rT = 0; const soon = () => { clearTimeout(rT); rT = setTimeout(() => (document.querySelector('#case .bk:hover') || drag) ? soon() : render(), 250); };

// ---------- Open Library search
async function search(q, limit = 12, signal) {
  const fields = 'key,title,author_name,first_publish_year,number_of_pages_median,cover_i,isbn,publisher';
  const isbn = q.replace(/[-\s]/g, '');
  const param = /^\d{9}[\dX]$|^\d{13}$/i.test(isbn) ? `isbn=${isbn}` : `q=${encodeURIComponent(q)}`;
  try {
    const r = await fetch(`${OL}/search.json?${param}&limit=${limit}&fields=${fields}`, { signal });
    if (!r.ok) return [];
    return (await r.json()).docs || [];
  } catch (e) { if (e.name === 'AbortError') throw e; return []; }
}

const fontOf = b => (b.font && AUTO.includes(b.font) ? b.font : AUTO[hash(b.title) % AUTO.length]);
// ---------- shelves
let S = 1;
function item(b) {
  const tip = `${b.title}${b.author ? ' by ' + b.author : ''}${b.rating ? ' · ' + b.rating + '/5' : ''}`;
  const nw = b.id === flash ? ' new' : '', hh = hash(b.id + b.title);
  // the button is the still target; the book inside it is what lifts
  const btn = (cls, w, h, vars, inner, label = true) => `<button class="bk${cls}" data-id="${esc(b.id)}" title="${esc(tip)}"${label ? ` aria-label="${esc(tip)}"` : ''} style="width:${w}px;height:${h}px;${vars}">${inner}</button>`;
  if (b.status === 'reading') {
    const w = Math.round(150 * S), h = Math.round(225 * S);
    return btn(' fo-w', w, h, '', `<span class="fo${nw}">${coverHTML(b, 'M')}</span>`, false);
  }
  const c = b.bg ? b : fallbackColours(b), lean = hh % 11 === 4 ? ' lean' : '';
  const w = Math.round(Math.min(58, Math.max(32, 24 + (b.pages || 300) / 22)) * S), h = Math.round((176 + hh % 30) * S);
  const f = fontOf(b), fs = `font-size:${Math.round(Math.min(17, w * .42))}px`;
  if (b.useLetter && b.letter) {
    const lt = b.letter, afg = lumHex(lt.bg) > .45 ? '#1c1814' : '#f6f1e8';
    return btn(lean, w, h, `--bg:${esc(lt.bg)};--fg:${afg};${b.ac ? `--ac:${esc(b.ac)};` : ''}${fs}`, `<span class="sp lt f-${esc(f)}${nw}"><img class="lti" src="${esc(lt.title)}" alt="">${lt.author ? `<img class="lau" src="${esc(lt.author)}" alt="">` : `<span class="au">${esc(surname(b.author))}</span>`}</span>`);
  }
  const ac = c.ac ? `--ac:${esc(c.ac)};` : '';
  return btn(lean, w, h, `--bg:${esc(c.bg)};--fg:${esc(c.fg)};${ac}${fs}`, `<span class="sp pl f-${esc(f)}${nw}"><span class="tx"><span class="ti">${esc(b.title.split(':')[0])}</span>${b.author ? `<span class="au">${esc(b.author)}</span>` : ''}</span>${b.publisher ? `<span class="pub">${esc(b.publisher)}</span>` : ''}</span>`);
}
const SORTS = {
  finished: (a, b) => (b.finished || '').localeCompare(a.finished || ''),
  rating: (a, b) => (b.rating || 0) - (a.rating || 0) || (b.finished || '').localeCompare(a.finished || ''),
  author: (a, b) => surname(a.author).localeCompare(surname(b.author)),
  title: (a, b) => a.title.localeCompare(b.title)
};
const SECS = [['reading', 'Currently reading'], ['read', 'Read'], ['want', 'Want to read']];
let flash = null;

// Each spine is built and fitted once, then reused while it looks the same: sorting only moves books,
// and a background update only rebuilds the book it touched.
const made = new Map(); // book id → { html, el }
function render() {
  const cs = $('#case'), W = cs.clientWidth;
  S = W < 560 ? .78 : W < 860 ? .9 : W < 1200 ? 1 : 1.14;
  const keep = {}; for (const el of cs.querySelectorAll('.shelf')) keep[el.dataset.s] = el.scrollLeft;
  let html = '';
  for (const [st, name] of SECS) {
    const list = books().filter(b => b.status === st);
    if (st === 'read') list.sort(SORTS[$('#sort').value]); else list.sort((a, b) => (b.added || 0) - (a.added || 0));
    html += `<section class="sec"><h2>${name}</h2><p class="cap">${list.length === 1 ? '1 book' : list.length + ' books'}</p>
      <div class="shelf" data-s="${st}">${list.length ? `<div class="row" data-row="${st}"></div>` : '<p class="empty">Nothing on this shelf yet</p>'}</div>
      <div class="ledge"></div><div class="shade"></div></section>`;
  }
  cs.innerHTML = html;
  const tpl = document.createElement('template'), fresh = [], seen = new Set();
  for (const [st] of SECS) {
    const row = cs.querySelector(`[data-row="${st}"]`); if (!row) continue;
    const list = books().filter(b => b.status === st);
    if (st === 'read') list.sort(SORTS[$('#sort').value]); else list.sort((a, b) => (b.added || 0) - (a.added || 0));
    const frag = document.createDocumentFragment();
    for (const b of list) {
      const h = item(b); let m = made.get(b.id); seen.add(b.id);
      if (!m || m.html !== h) { tpl.innerHTML = h; m = { html: h, el: tpl.content.firstElementChild }; made.set(b.id, m); fresh.push(m.el); }
      frag.append(m.el);
    }
    row.append(frag);
  }
  for (const id of made.keys()) if (!seen.has(id)) made.delete(id);
  for (const el of cs.querySelectorAll('.shelf')) { el.scrollLeft = keep[el.dataset.s] || 0; edges(el); el.addEventListener('scroll', () => edges(el), { passive: true }); }
  if (flash) cs.querySelector(`[data-id="${CSS.escape(flash)}"]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  fit(fresh);
  const read = books().filter(b => b.status === 'read'), rated = read.filter(b => b.rating), yr = String(new Date().getFullYear());
  const avg = rated.length ? (rated.reduce((s, b) => s + b.rating, 0) / rated.length).toFixed(1) : '–';
  $('#stats').innerHTML = `<b>${read.length}</b> read · <b>${read.filter(b => (b.finished || '').startsWith(yr)).length}</b> this year · average <b>${avg}</b> ★ · <b>${books().filter(b => b.status === 'want').length}</b> to read`;
  $('#q').placeholder = `Search my ${books().length} books`;
  for (const p of document.querySelectorAll('[data-sort]')) p.setAttribute('aria-pressed', p.dataset.sort === $('#sort').value);
  $('#clr').hidden = !books().some(b => b.starter);
  filter();
  for (const b of books()) { need(b); needLetter(b); }
}
// fade the ends of a shelf that runs on past the screen
function edges(el) {
  el.classList.toggle('l', el.scrollLeft > 4);
  el.classList.toggle('r', el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
}
// drag a shelf sideways with the mouse (touch and trackpads scroll it natively)
let drag = null, dragged = false;
$('#case').addEventListener('pointerdown', e => {
  const sh = e.target.closest('.shelf'); if (!sh || e.pointerType !== 'mouse' || e.button !== 0) return;
  drag = { sh, x: e.clientX, left: sh.scrollLeft }; dragged = false;
});
addEventListener('pointermove', e => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  if (!dragged && Math.abs(dx) > 5) { dragged = true; drag.sh.classList.add('drag'); }
  if (dragged) drag.sh.scrollLeft = drag.left - dx;
});
addEventListener('pointerup', () => { if (drag) drag.sh.classList.remove('drag'); drag = null; });
// a drag is not a click on the book it ended over
$('#case').addEventListener('click', e => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
for (const p of document.querySelectorAll('[data-sort]')) p.addEventListener('click', () => { $('#sort').value = p.dataset.sort; render(); });
// shrink each spine's lettering until the whole title fits
function fit(els = document.querySelectorAll('#case .bk')) {
  const txs = [...els].flatMap(el => [...el.querySelectorAll('.sp.pl .tx')]); if (!txs.length) return;
  // glyph boxes run a little wider than their column, so sideways they get 2px of slack
  const spills = (el, box) => { const r = document.createRange(); r.selectNodeContents(el); const b = box.getBoundingClientRect();
    return [...r.getClientRects()].some(q => q.top < b.top - .5 || q.bottom > b.bottom + .5 || q.left < b.left - 2 || q.right > b.right + 2); };
  // measure books upright and at rest: a leaning or lifted book has a skewed outline
  // (with animation off, so putting a leaning book back doesn't swing it)
  document.body.classList.add('still', 'measuring');
  for (const tx of txs) {
    const sp = tx.parentNode, t = tx.querySelector('.ti'), au = tx.querySelector('.au'), pub = sp.querySelector('.pub');
    const H = tx.clientHeight, Wd = tx.clientWidth;
    // Try giving the author more or less of the spine and keep the split that reads best:
    // the title as large as possible, the author not too small. Each try: author first, then the title in what's left.
    const tryLayout = lim => {
      let auLen = 0, as = 0;
      if (au) {
        au.style.display = ''; const gap = Math.max(10, H * .06); let fits = false;
        as = Math.min(12.5, Math.max(8.5, Wd * .26));
        while (as >= 6.5) {
          au.style.fontSize = as + 'px'; au.style.whiteSpace = 'nowrap'; au.style.maxHeight = '';
          if (au.offsetHeight <= lim && au.offsetWidth <= Wd + 2) { fits = true; break; }
          au.style.whiteSpace = 'normal'; au.style.maxHeight = lim + 'px';
          if (au.scrollHeight <= lim + 1 && au.offsetWidth <= Math.min(Wd + 2, as * 1.3 * 2 + 2)) { fits = true; break; }
          as -= .5;
        }
        if (fits) auLen = au.offsetHeight + gap; else { au.style.display = 'none'; as = 0; }
      }
      const Ht = H - auLen; t.style.maxHeight = Ht + 'px';
      let fs = Math.min(30, Wd * .62);
      const ok = () => t.offsetWidth <= Wd + 2 && t.scrollHeight <= Ht + 1 && t.offsetWidth <= fs * 1.1 * 2 + 2 && !spills(t, tx);
      t.style.fontSize = fs + 'px';
      while (fs > 6 && !ok()) { fs -= .5; t.style.fontSize = fs + 'px'; }
      return { lim, fs, as, ok: ok(), score: fs + .8 * Math.min(as, 11) };
    };
    const tries = au ? [H * .42, H * .32, H * .24].map(tryLayout).filter(r => r.ok) : [tryLayout(0)].filter(r => r.ok);
    const best = tries.sort((p, q) => q.score - p.score)[0];
    if (best) { if (au) tryLayout(best.lim); }
    else {
      // a very thin book with a long title: the title gets the whole spine rather than anything overlapping
      if (au) au.style.display = 'none';
      t.style.maxHeight = H + 'px'; let fs = Math.min(30, Wd * .62); t.style.fontSize = fs + 'px';
      const ok2 = () => t.offsetWidth <= Wd + 2 && t.scrollHeight <= H + 1 && !spills(t, tx);
      while (fs > 5 && !ok2()) { fs -= .5; t.style.fontSize = fs + 'px'; }
    }
    if (pub) { let p = 7.5; pub.style.fontSize = p + 'px'; while (p > 5 && pub.scrollWidth > pub.clientWidth) { p -= .25; pub.style.fontSize = p + 'px'; } pub.style.visibility = pub.scrollWidth > pub.clientWidth ? 'hidden' : ''; }
  }
  document.body.classList.remove('measuring');
  void document.body.offsetWidth; // settle the books back in place before animation comes back on
  document.body.classList.remove('still');
}
// Search shortlists: each shelf shows only the books that match, from its start, and shelves with none step aside.
// Every word typed must appear in the title or author; accents and case are ignored ("marquez" finds Márquez).
const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function filter(fromTyping) {
  const words = fold($('#q').value).split(/\s+/).filter(Boolean);
  let total = 0; const byId = new Map(books().map(b => [b.id, b]));
  for (const sec of document.querySelectorAll('#case .sec')) {
    const sh = sec.querySelector('.shelf'), cap = sec.querySelector('.cap'), els = [...sh.querySelectorAll('[data-id]')];
    let n = 0;
    for (const el of els) {
      const b = byId.get(el.dataset.id), hay = fold(b.title + ' ' + b.author);
      const hit = words.every(w => hay.includes(w)); el.hidden = !hit; if (hit) n++;
    }
    total += n;
    cap.dataset.all ??= cap.textContent;
    cap.textContent = words.length ? `${n} of ${els.length}` : cap.dataset.all;
    sec.hidden = words.length > 0 && n === 0;
    if (fromTyping) sh.scrollLeft = 0;
    edges(sh);
  }
  $('#nomatch').hidden = !words.length || total > 0;
}
function change() { save(); render(); }

// ---------- book dialog
let cur = null;
function setStars(v) { const s = $('#stars'); s.querySelector('span').style.width = (v / 5 * 100) + '%'; s.setAttribute('aria-valuenow', v); s.setAttribute('aria-valuetext', v ? v + ' out of 5' : 'Not rated'); $('#rvt').textContent = v ? v + ' / 5' : 'Not rated'; }
function openBook(id) {
  cur = books().find(b => b.id === id); if (!cur) return;
  $('#bcov').innerHTML = coverHTML(cur, 'L'); $('#bt').textContent = cur.title;
  $('#bm').textContent = [cur.author, cur.year, cur.pages && cur.pages + ' pages'].filter(Boolean).join(' · ');
  $('#bn').value = cur.notes || ''; showFinished();
  syncStatus(); setStars(cur.rating || 0); fontPicker(); $('#bd').showModal();
}
// the spine as it stands, with one or two ways to change it
function fontPicker() {
  const b = cur, use = !!(b.useLetter && b.letter);
  const it = item({ ...b, status: 'read' }).replace(/ data-id="[^"]*"/, '').replace(' new"', '"').replace(' lean', '').replace(/^<button/, '<div').replace(/<\/button>$/, '</div>');
  $('#sprev').innerHTML = it; fit([$('#sprev')]);
  $('#lstat').textContent = use ? 'Lettering from the cover.' : b.lpending ? 'Looking for the title on the cover…' : b.letter?.weak && !b.letterPick ? "The cover lettering didn't come out cleanly, so this spine is typeset." : b.letter ? 'Typeset spine.' : "Couldn't find the title on this cover, so this spine is typeset.";
  $('#lmark').textContent = b.letter ? 'Redo from the cover' : 'Mark the title on the cover';
  $('#lmark').hidden = !coverUrl(b, 'L') || b.noCover;
  $('#lswap').hidden = !b.letter;
  $('#lswap').textContent = use ? 'Use a typeset spine' : b.letter?.weak ? 'Use the cover lettering anyway' : 'Use the cover lettering';
}
$('#lswap').addEventListener('click', () => { if (!cur) return; cur.useLetter = !(cur.useLetter && cur.letter); cur.letterPick = true; fontPicker(); change(); });

// ---------- marking the lettering by hand
let mk = null;
async function startMark() {
  const b = cur; if (!b) return;
  const img = await loadImg(coverUrl(b, 'L'));
  if (!img) return toast("Couldn't load this cover.");
  if (cur !== b) return;
  mk = { b, img, step: 'title', boxes: { title: [], author: [] } };
  $('.dlg').classList.add('marking'); $('#mark').hidden = false;
  $('#bcov').innerHTML = `<img src="${esc(img.src)}" alt="Cover of ${esc(b.title)}" crossorigin="anonymous"><div class="mk" id="mk"></div>`;
  markStep();
}
function markStep() {
  const n = mk.boxes[mk.step].length;
  $('#mstep').textContent = mk.step === 'title' ? 'Drag a box around the title. One box is fine if it runs over several lines: the spine puts it on one line.' : "Now drag a box around the author's name, or skip this.";
  $('#mnext').textContent = mk.step === 'title' ? 'Next: author' : n ? 'Done' : 'Skip';
  $('#mnext').disabled = mk.step === 'title' && !n;
  $('#mk').innerHTML = ['title', 'author'].flatMap(s => mk.boxes[s].map(r => `<div class="box${s === 'author' ? ' au' : ''}" style="left:${r.x0 * 100}%;top:${r.y0 * 100}%;width:${(r.x1 - r.x0) * 100}%;height:${(r.y1 - r.y0) * 100}%"></div>`)).join('');
}
function endMark() { mk = null; $('.dlg').classList.remove('marking'); $('#mark').hidden = true; if (cur) $('#bcov').innerHTML = coverHTML(cur, 'L'); }
$('#lmark').addEventListener('click', startMark);
$('#mcancel').addEventListener('click', endMark);
$('#mundo').addEventListener('click', () => { if (!mk) return; const s = mk.boxes[mk.step]; if (s.length) s.pop(); else if (mk.step === 'author') mk.step = 'title'; markStep(); });
$('#mnext').addEventListener('click', () => {
  if (!mk) return;
  if (mk.step === 'title') { mk.step = 'author'; return markStep(); }
  const { b, img, boxes } = mk;
  b.letter = Lettering.fromBoxes(img, boxes.title, boxes.author.length ? boxes.author : null, b);
  b.useLetter = true; b.letterPick = true; b.letterTried = true;
  endMark(); fontPicker(); change();
});
$('#bcov').addEventListener('pointerdown', e => {
  const area = e.target.closest('#mk'); if (!area || !mk) return;
  e.preventDefault(); area.setPointerCapture(e.pointerId);
  const rc = area.getBoundingClientRect(), fr = ev => ({ x: Math.min(1, Math.max(0, (ev.clientX - rc.left) / rc.width)), y: Math.min(1, Math.max(0, (ev.clientY - rc.top) / rc.height)) });
  const s = fr(e), el = document.createElement('div'); el.className = 'box' + (mk.step === 'author' ? ' au' : ''); area.append(el);
  let r = null;
  const move = ev => { const p = fr(ev); r = { x0: Math.min(s.x, p.x), y0: Math.min(s.y, p.y), x1: Math.max(s.x, p.x), y1: Math.max(s.y, p.y) }; Object.assign(el.style, { left: r.x0 * 100 + '%', top: r.y0 * 100 + '%', width: (r.x1 - r.x0) * 100 + '%', height: (r.y1 - r.y0) * 100 + '%' }); };
  const up = () => { area.removeEventListener('pointermove', move); area.removeEventListener('pointerup', up); area.removeEventListener('pointercancel', up); if (r && r.x1 - r.x0 > .02 && r.y1 - r.y0 > .01) mk.boxes[mk.step].push(r); markStep(); };
  area.addEventListener('pointermove', move); area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up);
});
function syncStatus() { for (const b of document.querySelectorAll('#bs button')) b.setAttribute('aria-pressed', b.dataset.v === cur.status); $('#rf').hidden = cur.status === 'want'; $('#ff').hidden = cur.status !== 'read'; }
$('#bs').addEventListener('click', e => { const v = e.target.dataset?.v; if (!v || !cur) return; cur.status = v; if (v === 'read' && !cur.finished) { cur.finished = thisMonth(); showFinished(); } syncStatus(); change(); });
const starsEl = $('#stars');
starsEl.addEventListener('click', e => { const r = starsEl.getBoundingClientRect(); const v = Math.min(5, Math.max(.5, Math.ceil((e.clientX - r.left) / r.width * 10) / 2)); cur.rating = v; setStars(v); change(); });
starsEl.addEventListener('keydown', e => { const d = { ArrowRight: .5, ArrowUp: .5, ArrowLeft: -.5, ArrowDown: -.5 }[e.key]; if (d === undefined) return; e.preventDefault(); cur.rating = Math.min(5, Math.max(0, (cur.rating || 0) + d)); setStars(cur.rating); change(); });
$('#rclr').addEventListener('click', () => { cur.rating = 0; setStars(0); change(); });
// month and year as two lists: works in every browser (Safari has no month picker)
{
  const y = new Date().getFullYear();
  $('#bfm').innerHTML = '<option value="">Month</option>' + MON.map((m, i) => `<option value="${String(i + 1).padStart(2, '0')}">${m}</option>`).join('');
  $('#bfy').innerHTML = '<option value="">Year</option>' + Array.from({ length: y - 1949 }, (_, i) => `<option>${y - i}</option>`).join('');
}
function showFinished() { const f = cur.finished || ''; $('#bfy').value = f.slice(0, 4); $('#bfm').value = f.slice(5, 7); }
function setFinished() {
  const yv = $('#bfy').value, mv = $('#bfm').value;
  cur.finished = yv ? (mv ? `${yv}-${mv}` : yv) : '';
  change();
}
$('#bfm').addEventListener('change', setFinished);
$('#bfy').addEventListener('change', setFinished);
$('#bn').addEventListener('input', e => { cur.notes = e.target.value; save(); });
$('#bok').addEventListener('click', () => $('#bd').close());
$('#bd').addEventListener('click', e => { if (e.target === $('#bd')) $('#bd').close(); });
$('#bd').addEventListener('close', () => { if (mk) endMark(); cur = null; });
$('#bdel').addEventListener('click', () => {
  if (!cur) return; const b = cur, btn = $('#bdel');
  if (btn.dataset.arm !== '1') { btn.dataset.arm = '1'; btn.textContent = 'Tap again to remove'; setTimeout(() => { btn.dataset.arm = ''; btn.textContent = 'Remove from shelf'; }, 3000); return; }
  btn.dataset.arm = ''; btn.textContent = 'Remove from shelf';
  state.books = books().filter(x => x !== b); $('#bd').close(); change();
});
// cycle through other editions' covers
$('#balt').addEventListener('click', async () => {
  if (!cur) return; const b = cur, btn = $('#balt'); btn.textContent = 'Looking…';
  if (!b.alts) b.alts = [...new Set((await search(`${b.title} ${b.author || ''}`, 20)).map(d => d.cover_i).filter(Boolean))];
  btn.textContent = 'Try another cover';
  if (!b.alts.length) return toast('No other covers found for this book.');
  const i = (b.alts.indexOf(b.coverId) + 1) % b.alts.length;
  b.coverId = b.alts[i]; delete b.cover; delete b.noCover; delete b.bg; delete b.letter; delete b.letterTried;
  if (cur === b) $('#bcov').innerHTML = coverHTML(b, 'L');
  change();
});
$('#bfile').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f || !cur) return;
  Object.assign(cur, await readCover(f)); delete cur.noCover; delete cur.letter; delete cur.letterTried;
  $('#bcov').innerHTML = coverHTML(cur, 'L'); e.target.value = ''; change();
});
// downscale an uploaded cover so it fits in browser storage
function readCover(file) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 360 / img.width, 540 / img.height), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      res({ cover: c.toDataURL('image/jpeg', .82), ...(palette(c) || {}) });
    };
    img.onerror = () => res({}); img.src = URL.createObjectURL(file);
  });
}

// ---------- add dialog
let addShelf = 'want', ctl = null, results = [];
function openAdd() { $('#sq').value = ''; $('#sres').innerHTML = ''; $('#sstat').textContent = ''; $('#manual').hidden = true; $('#ad').showModal(); $('#sq').focus(); }
$('#add').addEventListener('click', openAdd);
$('#acn').addEventListener('click', () => $('#ad').close());
$('#ashelf').addEventListener('click', e => { const v = e.target.dataset?.v; if (!v) return; addShelf = v; for (const b of document.querySelectorAll('#ashelf button')) b.setAttribute('aria-pressed', b.dataset.v === v); });
let sT = 0;
$('#sq').addEventListener('input', () => {
  clearTimeout(sT); const q = $('#sq').value.trim();
  if (q.length < 2) { $('#sres').innerHTML = ''; $('#sstat').textContent = ''; return; }
  sT = setTimeout(async () => {
    ctl?.abort(); ctl = new AbortController();
    $('#sstat').textContent = 'Searching…';
    try { results = await search(q, 12, ctl.signal); } catch { return; }
    $('#sstat').textContent = results.length ? '' : 'Nothing found. Try fewer words, or add it by hand below.';
    const have = new Set(books().map(b => b.olKey).filter(Boolean));
    $('#sres').innerHTML = results.map((d, i) => `<button data-i="${i}">${d.cover_i ? `<img src="${COV}/id/${d.cover_i}-S.jpg" alt="" loading="lazy">` : '<span class="ph"></span>'}<span><b>${esc(d.title)}</b><span>${esc((d.author_name || []).slice(0, 2).join(', '))}${d.first_publish_year ? ' · ' + d.first_publish_year : ''}</span></span><em class="${have.has(d.key) ? 'on' : ''}">${have.has(d.key) ? 'On a shelf' : 'Add'}</em></button>`).join('');
  }, 300);
});
$('#sres').addEventListener('click', e => {
  const el = e.target.closest('[data-i]'); if (!el) return; const d = results[+el.dataset.i];
  const ex = books().find(b => b.olKey && b.olKey === d.key);
  if (ex) { $('#ad').close(); openBook(ex.id); return; }
  addBook({ title: d.title, author: (d.author_name || [])[0] || '', year: d.first_publish_year || null, pages: d.number_of_pages_median || null, coverId: d.cover_i || null, olKey: d.key, noCover: !d.cover_i, publisher: imprint(d.publisher) });
});
// Open Library lists every edition's publisher; prefer a well-known imprint, named the way spines name it
const IMPRINTS = ['Penguin Press', 'Penguin', 'Knopf', 'Vintage', 'Scribner', 'HarperCollins', 'Harper', 'Random House', 'Doubleday', 'Crown', 'Farrar', 'FSG', 'Bloomsbury', 'Faber', 'Picador', 'Little, Brown', 'Norton', 'Simon & Schuster', 'Riverhead', 'Grove', 'Hogarth', 'Anchor', 'Tor', 'Orbit', 'Del Rey', 'Ballantine', 'Viking', 'Macmillan', "St. Martin's", 'Grand Central', 'Jonathan Cape', 'Chatto', 'Fourth Estate', 'Hamish Hamilton', 'Allen Lane', 'Bantam', 'Berkley', 'Mariner', 'Houghton Mifflin', 'Algonquin', 'Graywolf', 'New Directions', 'Oxford', 'Cambridge', 'Princeton', 'Yale', 'Portfolio', 'Currency', 'Ecco', 'Atria', 'Dutton', 'Putnam', 'Hachette', 'Pan', 'Virago', 'Canongate', 'Granta'];
const SHORT = { 'Farrar': 'FSG', 'Simon & Schuster': 'S&S', 'HarperCollins': 'Harper', 'Houghton Mifflin': 'HMH', 'Little, Brown': 'Little, Brown' };
function imprint(list) {
  if (!list?.length) return '';
  for (const p of list) for (const n of IMPRINTS) if (p.toLowerCase().includes(n.toLowerCase())) return SHORT[n] || n;
  return list[0].replace(/\b(books?|publish(ing|ers?)|press|inc\.?|ltd\.?|llc|group|& co(mpany)?\.?|co\.)\b/gi, '').replace(/[\s,]+$/, '').trim().split(/\s+/).slice(0, 2).join(' ');
}
function addBook(b) {
  b = { id: uid(), rating: 0, finished: '', notes: '', added: Date.now(), status: addShelf, ...b };
  if (b.status === 'read' && !b.finished) b.finished = thisMonth();
  state.books.push(b); flash = b.id; $('#ad').close(); change();
  toast(`Added ${b.title} to ${SECS.find(s => s[0] === b.status)[1]}`);
  setTimeout(() => { flash = null; }, 1600);
  if (b.status === 'read') openBook(b.id);
}
$('#mtog').addEventListener('click', () => { const m = $('#manual'); m.hidden = !m.hidden; if (!m.hidden) { $('#mt').value = $('#sq').value; $('#mt').focus(); } });
$('#manual').addEventListener('submit', async e => {
  e.preventDefault(); const t = $('#mt').value.trim(); if (!t) return;
  const b = { title: t, author: $('#ma').value.trim(), pages: +$('#mp').value || null };
  const f = $('#mc').files[0];
  if (f) Object.assign(b, await readCover(f)); else b.coverTried = false; // the background lookup will try to find a cover
  $('#manual').reset(); addBook(b);
});

// ---------- backup, import, Goodreads
$('#exp').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ app: 'bookshelf', version: 1, exported: new Date().toISOString(), books: books() }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  const d = new Date(); a.download = `bookshelf-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(Boolean));
}
function fromGoodreads(text) {
  const [head, ...rows] = parseCSV(text);
  const ix = n => head.indexOf(n);
  if (ix('Exclusive Shelf') < 0 || ix('Title') < 0) return null;
  const g = (r, n) => (r[ix(n)] || '').trim();
  const SH = { read: 'read', 'currently-reading': 'reading', 'to-read': 'want' };
  return rows.map((r, k) => {
    const isbn = (g(r, 'ISBN13') || g(r, 'ISBN')).replace(/[^\dX]/gi, '');
    const dr = g(r, 'Date Read') || '';
    const status = SH[g(r, 'Exclusive Shelf')] || 'want';
    return {
      id: uid() + k, title: g(r, 'Title').replace(/\s*\([^)]*#[\d.]+\)\s*$/, ''), author: g(r, 'Author'),
      year: +g(r, 'Original Publication Year') || +g(r, 'Year Published') || null, pages: +g(r, 'Number of Pages') || null,
      status, rating: +g(r, 'My Rating') || 0, finished: status === 'read' && dr ? dr.slice(0, 7).replace('/', '-') : '',
      notes: g(r, 'My Review').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''), isbn: isbn || undefined,
      added: Date.parse((g(r, 'Date Added') || '').replace(/\//g, '-')) || Date.now() - k
    };
  }).filter(b => b.title);
}
$('#imp').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const text = await f.text(); let incoming = null, replace = false;
  try { const j = JSON.parse(text); if (Array.isArray(j.books)) { incoming = j.books; replace = true; } } catch { incoming = fromGoodreads(text); }
  if (!incoming) return toast("That file isn't a bookshelf backup or a Goodreads export.");
  if (replace) {
    state.books = incoming.map(b => ({ ...b, pending: undefined }));
    change(); return toast(`Restored ${incoming.length} books from your backup.`);
  }
  const key = b => (b.title + '|' + surname(b.author)).toLowerCase();
  const have = new Set(books().map(key)); const fresh = incoming.filter(b => !have.has(key(b)));
  state.books.push(...fresh); change();
  toast(`Imported ${fresh.length} books from Goodreads${incoming.length > fresh.length ? ` (${incoming.length - fresh.length} already here)` : ''}. Covers are filling in.`);
});
$('#clr').addEventListener('click', () => {
  const btn = $('#clr');
  if (btn.dataset.arm !== '1') { btn.dataset.arm = '1'; btn.textContent = 'Tap again to remove all starter books'; setTimeout(() => { btn.dataset.arm = ''; btn.textContent = 'Remove the starter books'; }, 3000); return; }
  btn.dataset.arm = ''; btn.textContent = 'Remove the starter books';
  state.books = books().filter(b => !b.starter); change();
});

// ---------- boot
$('#case').addEventListener('click', e => { const el = e.target.closest('[data-id]'); if (el) openBook(el.dataset.id); });
$('#q').addEventListener('input', () => filter(true));
$('#q').addEventListener('keydown', e => { if (e.key === 'Escape') { $('#q').value = ''; filter(true); } });
$('#sort').addEventListener('change', render);
for (const b of books()) {
  if (b.finished) b.finished = normDate(b.finished);
  delete b.pending; delete b.lpending; if (b.retry) { delete b.retry; delete b.bg; }
  if (b.useLetter === undefined && !b.letter) {
    const s = b.starter && (window.SEED || []).find(x => x.id === b.id);
    if (s) { b.letterTried = true; if (s.letter) { b.letter = s.letter; b.useLetter = (!b.font || b.font === s.font) && !s.letter.weak; } }
    else if (b.font) b.useLetter = false; // a typeface you picked yourself stays
  }
  // older lettering: redo it (one line, checked against the title); a failed redo keeps the old one
  if (b.letter && b.letter.v !== 3 && !b.letterPick) {
    const s = b.starter && (window.SEED || []).find(x => x.id === b.id);
    if (s?.letter) { b.letter = s.letter; if (!b.letterPick && b.useLetter) b.useLetter = !s.letter.weak; } else delete b.letterTried;
  }
}
save();
// a cover that fails to load is swapped for a typeset one
document.addEventListener('error', e => {
  const img = e.target; if (img.tagName !== 'IMG' || img.closest('.sp, #sprev')) return;
  if (img.closest('#sres')) { img.outerHTML = '<span class="ph"></span>'; return; }
  const host = img.closest('[data-id]') || (img.closest('#bcov') && cur ? { dataset: { id: cur.id } } : null); if (!host) return;
  const b = books().find(x => x.id === host.dataset.id); if (b) img.outerHTML = coverHTML({ ...b, cover: '', coverId: null, isbn: null });
}, true);
let lastW = 0;
// redraw only on a real change of width (a window resize or phone rotation), never for a scrollbar's worth,
// which could otherwise feed back: redraw → scrollbar appears → narrower → redraw …
let rzT = 0;
new ResizeObserver(() => { const w = $('#case').clientWidth; if (Math.abs(w - lastW) > 24) { lastW = w; clearTimeout(rzT); rzT = setTimeout(render, 120); } }).observe($('#case'));
document.fonts?.ready.then(() => fit()); // refit every spine once the real typefaces are in
}
