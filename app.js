/* CAD Saku — aplikasi gambar 2D sederhana untuk HP. Satuan: mm, sumbu Y ke atas. */
(function () {
  'use strict';
  const G = window.CadGeo;
  const $ = id => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d');
  const KEY = 'cadsaku.v1';
  const ACI = { 1: '#ff4d4d', 2: '#ffe14d', 3: '#4dff6a', 4: '#4de1ff', 5: '#5c8dff', 6: '#ff6bff', 7: '#ffffff', 8: '#8a8f98', 9: '#c4c7cc', 30: '#ff8c3a' };
  const ACCENT = '#ff9f0a';
  const CHAIN = { wall: 1, line: 1, site: 1 };
  const TWO_PT = { wall: 1, line: 1, site: 1, rect: 1, grid: 1, dim: 1 };

  /* ---------- dokumen ---------- */
  function newDoc() {
    return {
      sheets: [{ id: 's1', name: 'Denah', ents: [] }, { id: 's2', name: 'Tampak', ents: [] }, { id: 's3', name: 'Potongan', ents: [] }],
      cur: 's1',
      layers: [
        { key: 'wall', name: 'DINDING', aci: 7, visible: true },
        { key: 'door', name: 'PINTU', aci: 2, visible: true },
        { key: 'window', name: 'JENDELA', aci: 4, visible: true },
        { key: 'column', name: 'KOLOM', aci: 6, visible: true },
        { key: 'grid', name: 'AS', aci: 1, visible: true },
        { key: 'dim', name: 'DIMENSI', aci: 3, visible: true },
        { key: 'text', name: 'TEKS', aci: 7, visible: true },
        { key: 'line', name: 'GARIS', aci: 9, visible: true },
        { key: 'level', name: 'LEVEL', aci: 3, visible: true },
        { key: 'site', name: 'SITE', aci: 30, visible: true }
      ],
      set: { snap: 100, ortho: true, wallT: 150, doorW: 800, winW: 1200, colW: 150, colH: 150, textH: 200 }
    };
  }
  let doc = newDoc();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) { const d = JSON.parse(raw); if (d && d.sheets && d.layers) doc = Object.assign(newDoc(), d); }
  } catch (e) { /* mulai dari kosong */ }
  for (const l of newDoc().layers) if (!doc.layers.find(x => x.key === l.key)) doc.layers.push(l);   // layer baru untuk gambar lama
  const sheet = () => doc.sheets.find(s => s.id === doc.cur) || doc.sheets[0];
  const layer = k => doc.layers.find(l => l.key === k);
  function save() { try { localStorage.setItem(KEY, JSON.stringify(doc)); } catch (e) { toast('Gagal menyimpan: memori browser penuh'); } }

  /* ---------- undo ---------- */
  let undo = [], redo = [];
  function mutate(fn) {
    undo.push(JSON.stringify(doc.sheets)); if (undo.length > 80) undo.shift();
    redo = []; fn(); save(); draw();
  }
  function step(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(doc.sheets));
    doc.sheets = JSON.parse(from.pop());
    if (!doc.sheets.find(s => s.id === doc.cur)) doc.cur = doc.sheets[0].id;
    sel = null; pend = []; cand = null; cur = null; chainW = null; save(); fillSheets(); draw();
  }

  /* ---------- tampilan ---------- */
  const view = { x: 3000, y: 2000, s: 0.05 };
  let W = 0, H = 0, DPR = 1;
  const toScr = p => [(p[0] - view.x) * view.s + W / 2, H / 2 - (p[1] - view.y) * view.s];
  const toWorld = s => [(s[0] - W / 2) / view.s + view.x, (H / 2 - s[1]) / view.s + view.y];
  function resize() {
    const r = cv.getBoundingClientRect();
    DPR = window.devicePixelRatio || 1; W = r.width; H = r.height;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    draw();
  }
  function fit() {
    const pts = G.sheetPrims(sheet().ents).flatMap(G.primPts);
    if (!pts.length) { view.x = 3000; view.y = 2000; view.s = Math.min(W, H) / 9000; return draw(); }
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    view.x = (x0 + x1) / 2; view.y = (y0 + y1) / 2;
    view.s = Math.min(W / ((x1 - x0) * 1.25 + 600), H / ((y1 - y0) * 1.25 + 600));
    draw();
  }

  /* ---------- keadaan alat ---------- */
  let tool = 'wall', pend = [], cur = null, sel = null, down = null, drag = null;
  // cand = titik calon (belum dipasang), aim = posisi jari di layar selama menyentuh (untuk kaca pembesar)
  let chainW = null, chainRef = null;   // dinding terakhir dalam rantai + garis yang ditarik user (untuk merapikan sudut)
  let cand = null, aim = null, lastTap = null, tapT = 0, holdT = 0, hinted = false;
  const isDraw = () => tool !== 'select' && tool !== 'erase';
  const ptrs = new Map(); let gest = null, gestLock = false;

  function setTool(t) {
    tool = t; pend = []; cur = null; sel = null; chainW = null; cand = null; aim = null; lastTap = null; hinted = false; clearTimeout(tapT); clearTimeout(holdT);
    document.querySelectorAll('#tools button').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
    $('wallJLab').hidden = t !== 'wall'; $('siteLockLab').hidden = t !== 'site';
    draw();
  }

  /* ---------- snap ---------- */
  function snapPts() {
    const out = [];
    for (const e of sheet().ents) {
      if (e.a) out.push(e.a); if (e.b) out.push(e.b); if (e.p) out.push(e.p);
      if (e.t === 'rect') out.push([e.a[0], e.b[1]], [e.b[0], e.a[1]]);
    }
    return out;
  }
  function snapWorld(wp) {
    let best = null, bd = 16 / view.s;
    for (const q of snapPts()) { const d = Math.hypot(q[0] - wp[0], q[1] - wp[1]); if (d < bd) { bd = d; best = q; } }
    if (best) return best.slice();
    const g = doc.set.snap;
    return [Math.round(wp[0] / g) * g, Math.round(wp[1] / g) * g];
  }
  function constrain(start, wp) {
    let p = snapWorld(wp);
    if (tool === 'rect') return p;
    let d = [p[0] - start[0], p[1] - start[1]];
    if (Math.hypot(d[0], d[1]) < 1e-6) d = [wp[0] - start[0], wp[1] - start[1]];
    if (doc.set.ortho) d = Math.abs(d[0]) >= Math.abs(d[1]) ? [d[0], 0] : [0, d[1]];
    const fl = +$('fixLen').value, L = Math.hypot(d[0], d[1]);
    if (fl > 0 && L > 1e-6) d = [d[0] / L * fl, d[1] / L * fl];
    return [start[0] + d[0], start[1] + d[1]];
  }

  /* ---------- hit test ---------- */
  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
  }
  function primDist(p, wp) {
    if (p.k === 'line') return segDist(wp, p.a, p.b);
    if (p.k === 'poly' || p.k === 'arc') {
      const pts = p.k === 'arc' ? G.arcPts(p, 10) : p.pts; let d = Infinity;
      for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, segDist(wp, pts[i], pts[i + 1]));
      if (p.k === 'poly' && p.closed) d = Math.min(d, segDist(wp, pts[pts.length - 1], pts[0]));
      return d;
    }
    if (p.k === 'circle') return Math.max(0, Math.hypot(wp[0] - p.c[0], wp[1] - p.c[1]) - p.r);
    if (p.k === 'text') {
      const w = Math.max(1, String(p.s).length) * p.h * 0.6;
      const cx = p.mid ? p.p[0] : p.p[0] + w / 2, cy = p.mid ? p.p[1] : p.p[1] + p.h / 2;
      return Math.max(0, Math.abs(wp[0] - cx) - w / 2, Math.abs(wp[1] - cy) - p.h / 2);
    }
    return Infinity;
  }
  function entDist(e, wp) {
    if (e.t === 'wall') return Math.max(0, segDist(wp, e.a, e.b) - e.th / 2);
    return Math.min(...G.entPrims(e).map(p => primDist(p, wp)), Infinity);
  }
  function hitTest(wp) {
    let best = null, bd = 18 / view.s;
    for (const e of sheet().ents) {
      const ly = layer(e.t === 'rect' ? 'line' : e.t); if (ly && !ly.visible) continue;
      const d = entDist(e, wp) + (e.t === 'wall' ? 4 / view.s : 0); // objek kecil di atas dinding menang
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  function nearestWall(wp) {
    let best = null, bd = Infinity;
    for (const e of sheet().ents) {
      if (e.t !== 'wall') continue;
      const d = segDist(wp, e.a, e.b);
      if (d < bd && d < e.th / 2 + 24 / view.s) { bd = d; best = e; }
    }
    return best;
  }

  /* ---------- membuat objek ---------- */
  const add = e => mutate(() => { sheet().ents.push(e); });
  function nextGridLabel(vertical) {
    const labs = sheet().ents.filter(e => e.t === 'grid').map(e => String(e.label));
    if (vertical) { let n = 1; while (labs.includes(String(n))) n++; return String(n); }
    let c = 65; while (labs.includes(String.fromCharCode(c)) && c < 90) c++; return String.fromCharCode(c);
  }
  /* garis yang ditarik = as dinding. wallJ: 0 tengah, 1 kiri, -1 kanan (dilihat dari arah menggambar) */
  function wallFrom(a, b) {
    const th = doc.set.wallT, off = -(doc.set.wallJ || 0) * th / 2, n = G.axis(a, b).n;
    return { t: 'wall', a: [a[0] + n[0] * off, a[1] + n[1] * off], b: [b[0] + n[0] * off, b[1] + n[1] * off], th };
  }
  function commitTwo(a, b) {
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1) return false;
    if (tool === 'wall') {
      const w = wallFrom(a, b);
      mutate(() => {
        // as kiri/kanan dalam rantai: sudut dinding dipertemukan di perpotongan garis as-nya
        if (doc.set.wallJ && chainW && sheet().ents.includes(chainW)) {
          const pu = G.axis(chainRef.a, chainRef.b).u, nu = G.axis(a, b).u, cr = pu[0] * nu[1] - pu[1] * nu[0];
          if (Math.abs(cr) > 1e-6) {
            const t = ((w.a[0] - chainW.a[0]) * nu[1] - (w.a[1] - chainW.a[1]) * nu[0]) / cr;
            const X = [chainW.a[0] + pu[0] * t, chainW.a[1] + pu[1] * t];
            chainW.b = X; w.a = X.slice();
          }
        }
        sheet().ents.push(w);
      });
      chainW = w; chainRef = { a, b };
    }
    else if (tool === 'line') add({ t: 'line', a, b });
    else if (tool === 'site') add({ t: 'site', a, b });
    else if (tool === 'rect') { if (a[0] === b[0] || a[1] === b[1]) return false; add({ t: 'rect', a, b }); }
    else if (tool === 'grid') add({ t: 'grid', a, b, label: nextGridLabel(Math.abs(b[0] - a[0]) < Math.abs(b[1] - a[1])) });
    return true;
  }
  function placePoint(wp) {
    const s = doc.set;
    if (tool === 'door' || tool === 'window') {
      const w = nearestWall(wp);
      if (!w) return toast('Ketuk tepat di atas dinding');
      const ax = G.axis(w.a, w.b), wd = tool === 'door' ? s.doorW : s.winW;
      if (ax.L < wd) return toast('Dinding terlalu pendek untuk bukaan ' + wd + ' mm');
      let al = (wp[0] - w.a[0]) * ax.u[0] + (wp[1] - w.a[1]) * ax.u[1];
      al = Math.round(al / s.snap) * s.snap; al = Math.max(wd / 2, Math.min(ax.L - wd / 2, al));
      const p = [w.a[0] + ax.u[0] * al, w.a[1] + ax.u[1] * al], ang = Math.atan2(ax.u[1], ax.u[0]);
      add(tool === 'door' ? { t: 'door', p, ang, w: wd, th: w.th, flip: 0 } : { t: 'window', p, ang, w: wd, th: w.th });
      return;
    }
    const p = snapWorld(wp);
    if (tool === 'column') add({ t: 'column', p, w: s.colW, h: s.colH });
    else if (tool === 'text') { const v = prompt('Teks:', ''); if (v) add({ t: 'text', p, s: v, h: s.textH }); }
    else if (tool === 'level') { const v = prompt('Level (contoh: ±0.00 atau +3.50):', '±0.00'); if (v) add({ t: 'level', p, s: v }); }
  }

  /* ---------- pilih / ubah ---------- */
  const NAMES = { site: 'Garis site', wall: 'Dinding', line: 'Garis', rect: 'Kotak', door: 'Pintu', window: 'Jendela', column: 'Kolom', grid: 'As', dim: 'Dimensi', text: 'Teks', level: 'Level' };
  /* garis site: kuncinya berlaku untuk semua garis site di lembar ini. Terkunci = tidak bisa digeser, diubah, dihapus, ditambah. */
  const locked = e => !!(e && e.t === 'site' && sheet().siteLock);
  const LOCK_MSG = 'Garis site terkunci. Buka kuncinya dulu.';
  function setSiteLock(on) {
    if (!!sheet().siteLock === !!on) return;
    mutate(() => { sheet().siteLock = !!on; });
    toast(on ? 'Garis site dikunci' : 'Kunci garis site dibuka');
  }
  function moveEnt(e, o, d) {
    for (const k of ['a', 'b', 'p']) if (o[k]) e[k] = [o[k][0] + d[0], o[k][1] + d[1]];
  }
  function editSel() {
    const e = sel; if (!e) return;
    if (locked(e)) return toast(LOCK_MSG);
    const num = (msg, cur) => { const v = prompt(msg, cur); const n = parseFloat(v); return v !== null && n > 0 ? n : null; };
    let fn = null;
    if (e.t === 'wall') { const n = num('Tebal dinding (mm):', e.th); if (n) fn = () => { e.th = n; doc.set.wallT = n; $('wallT').value = n; }; }
    else if (e.t === 'door' || e.t === 'window') { const n = num('Lebar bukaan (mm):', e.w); if (n) fn = () => { e.w = n; doc.set[e.t === 'door' ? 'doorW' : 'winW'] = n; }; }
    else if (e.t === 'column') {
      const v = prompt('Ukuran kolom, lebar x tinggi (mm):', e.w + 'x' + e.h);
      const m = v && v.match(/([\d.]+)\s*[x×*, ]\s*([\d.]+)/i);
      if (m) fn = () => { e.w = +m[1]; e.h = +m[2]; doc.set.colW = e.w; doc.set.colH = e.h; };
      else if (v) return toast('Tulis seperti: 150x300');
    }
    else if (e.t === 'grid') { const v = prompt('Nama as:', e.label); if (v) fn = () => { e.label = v; }; }
    else if (e.t === 'text') {
      const v = prompt('Teks:', e.s); if (v === null) return;
      const n = num('Tinggi huruf (mm):', e.h); if (v) fn = () => { e.s = v; if (n) { e.h = n; doc.set.textH = n; } };
    }
    else if (e.t === 'level') { const v = prompt('Level:', e.s); if (v) fn = () => { e.s = v; }; }
    else if (e.t === 'dim') { const v = prompt('Jarak garis dimensi dari objek (mm):', Math.abs(e.off)); const n = parseFloat(v); if (n > 0) fn = () => { e.off = n * (e.off < 0 ? -1 : 1); }; }
    else return toast('Garis & kotak: geser saja, atau hapus lalu gambar ulang');
    if (fn) mutate(fn);
  }
  function flipSel() {
    const e = sel; if (!e) return;
    if (e.t === 'door') mutate(() => { e.flip = ((e.flip || 0) + 1) % 4; });
    else if (e.t === 'dim') mutate(() => { e.off = -e.off; });
    else toast('Balik hanya untuk pintu & dimensi');
  }
  function delSel() {
    const e = sel; if (!e) return;
    if (locked(e)) return toast(LOCK_MSG);
    mutate(() => { const a = sheet().ents; a.splice(a.indexOf(e), 1); }); sel = null; draw();
  }

  /* ---------- pointer ---------- */
  const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function startGest() {
    const [a, b] = [...ptrs.values()];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    gest = { w0: toWorld(mid), d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, s0: view.s };
    gestLock = true;
    if (down && isDraw()) { cand = down.cand0; cur = pend.length ? cand : null; }   // batal geseran titik calon
    clearTimeout(tapT); clearTimeout(holdT); aim = null; lastTap = null;
    if (drag && drag.moved) { Object.assign(sel, JSON.parse(drag.orig)); undo.pop(); }
    down = null; drag = null; cur = null;
  }
  function doGest() {
    const [a, b] = [...ptrs.values()];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
    view.s = Math.max(0.002, Math.min(5, gest.s0 * d / gest.d0));
    view.x = gest.w0[0] - (mid[0] - W / 2) / view.s; view.y = gest.w0[1] + (mid[1] - H / 2) / view.s;
    draw();
  }

  function calcCand(wp) {
    if (tool === 'door' || tool === 'window') return wp.slice();
    if (tool === 'dim' && pend.length === 2) return snapWorld(wp);
    if (TWO_PT[tool] && pend.length) return constrain(pend[pend.length - 1], wp);
    return snapWorld(wp);
  }
  function setCand(s, showLoupe) {
    aim = showLoupe ? s : null;
    cand = calcCand(toWorld(s)); cur = pend.length ? cand : null;
    draw();
  }
  function confirmCand() {
    const p = cand; cand = null; cur = null;
    if (!p) return;
    if (!TWO_PT[tool]) return placePoint(p);
    if (!pend.length) { pend = [p]; return; }
    if (tool === 'dim') {
      if (pend.length === 1) {
        if (Math.hypot(p[0] - pend[0][0], p[1] - pend[0][1]) > 1) { pend.push(p); toast('Sekarang tentukan posisi garis dimensi'); }
      } else {
        const ax = G.axis(pend[0], pend[1]);
        let off = (p[0] - pend[0][0]) * ax.n[0] + (p[1] - pend[0][1]) * ax.n[1];
        if (Math.abs(off) < 50) off = off < 0 ? -500 : 500;
        const a = pend[0], b = pend[1]; pend = [];
        add({ t: 'dim', a, b, off });
      }
      return;
    }
    if (commitTwo(pend[0], p)) pend = CHAIN[tool] ? [p] : [];
  }

  function toolDown(s) {
    const wp = toWorld(s);
    down = { s, last: s, moved: false, live: false, cand0: cand };
    clearTimeout(tapT); clearTimeout(holdT);
    if (tool === 'select') {
      const h = hitTest(wp);
      if (h && h === sel) { if (locked(h)) down.lockHit = true; else drag = { orig: JSON.stringify(sel), w0: wp, moved: false }; }
      return;
    }
    if (tool === 'erase') return;
    if (tool === 'site' && sheet().siteLock) { down = null; return toast(LOCK_MSG); }
    // menyentuh titik yang sudah terpasang: titik itu bisa digeser
    for (let i = 0; i < pend.length; i++) { const q = toScr(pend[i]); if (Math.hypot(q[0] - s[0], q[1] - s[1]) < 26) { down.grab = i; return; } }
    // belum ada titik calon: langsung ikuti jari. Sudah ada: tunggu digeser/ditahan, supaya ketuk 2x tidak menggeser titik.
    if (!cand) { down.live = true; setCand(s, true); }
    else holdT = setTimeout(() => { if (down && !down.live) { down.live = true; setCand(down.last, true); } }, 230);
  }
  function toolMove(s) {
    if (!down) return;
    const wp = toWorld(s);
    down.last = s;
    if (Math.hypot(s[0] - down.s[0], s[1] - down.s[1]) > 8) down.moved = true;
    if (tool === 'select') {
      if (drag && down.moved) {
        if (!drag.moved) { undo.push(JSON.stringify(doc.sheets)); redo = []; drag.moved = true; }
        const g = doc.set.snap, d = [Math.round((wp[0] - drag.w0[0]) / g) * g, Math.round((wp[1] - drag.w0[1]) / g) * g];
        moveEnt(sel, JSON.parse(drag.orig), d); draw();
      }
      return;
    }
    if (tool === 'erase') return;
    if (down.grab != null) {
      if (down.moved) {
        down.grabbed = true; chainW = null; aim = s; pend[down.grab] = snapWorld(wp);
        if (cand) { cand = null; cur = null; }       // titik calon lama tidak berlaku lagi
        draw();
      }
      return;
    }
    if (down.moved) down.live = true;
    if (down.live) setCand(s, true);
  }
  function toolUp(s) {
    const wp = toWorld(s), d = down; down = null;
    clearTimeout(holdT); aim = null;
    if (!d) return draw();
    if (tool === 'select') {
      if (d.lockHit && d.moved) toast(LOCK_MSG);
      else if (drag && drag.moved) save(); else sel = hitTest(wp);
      drag = null; return draw();
    }
    if (tool === 'erase') {
      if (!d.moved) { const h = hitTest(wp); if (locked(h)) toast(LOCK_MSG); else if (h) mutate(() => { const a = sheet().ents; a.splice(a.indexOf(h), 1); }); }
      return;
    }
    if (d.grabbed) { lastTap = null; return draw(); }
    const now = performance.now();
    const tap = !d.moved && !(d.live && d.cand0);      // ketukan singkat, bukan geser/tahan
    if (tap && lastTap && now - lastTap.t < 420 && Math.hypot(s[0] - lastTap.s[0], s[1] - lastTap.s[1]) < 45) {
      cand = lastTap.cand; lastTap = null;            // ketuk 2x: pasang titik calon
      confirmCand();
      return draw();
    }
    if (tap) {
      lastTap = { t: now, s, cand: d.cand0 || cand };
      // ketuk sekali di tempat lain: pindahkan titik calon ke sana (ditunda sebentar, menunggu ketukan kedua)
      if (d.cand0) tapT = setTimeout(() => { lastTap = null; setCand(s, false); }, 330);
    } else lastTap = null;
    if (cand && !hinted) { hinted = true; toast('Geser untuk atur posisi, ketuk 2x untuk pasang'); }
    draw();
  }

  cv.addEventListener('pointerdown', e => {
    try { cv.setPointerCapture(e.pointerId); } catch (_) {}
    ptrs.set(e.pointerId, pos(e));
    if (ptrs.size === 2) startGest();
    else if (ptrs.size === 1 && !gestLock) toolDown(pos(e));
  });
  cv.addEventListener('pointermove', e => {
    const s = pos(e);
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, s);
    if (gest && ptrs.size >= 2) return doGest();
    if (gestLock) return;
    if (ptrs.size === 1) toolMove(s);
  });
  function ptrEnd(e) {
    const had = ptrs.delete(e.pointerId);
    if (ptrs.size < 2) gest = null;
    if (gestLock) { if (ptrs.size === 0) gestLock = false; return; }
    if (had && e.type === 'pointerup') toolUp(pos(e));
    else { down = null; drag = null; aim = null; clearTimeout(holdT); draw(); }
  }
  cv.addEventListener('pointerup', ptrEnd);
  cv.addEventListener('pointercancel', ptrEnd);
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    const s = pos(e), w0 = toWorld(s);
    view.s = Math.max(0.002, Math.min(5, view.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    view.x = w0[0] - (s[0] - W / 2) / view.s; view.y = w0[1] + (s[1] - H / 2) / view.s;
    draw();
  }, { passive: false });

  /* ---------- menggambar ke layar ---------- */
  function path(p) {
    if (p.k === 'line') { const a = toScr(p.a), b = toScr(p.b); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    else if (p.k === 'poly' || p.k === 'arc') {
      const pts = (p.k === 'arc' ? G.arcPts(p, 18) : p.pts).map(toScr);
      ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      if (p.k === 'poly' && p.closed) ctx.closePath();
    } else if (p.k === 'circle') { const c = toScr(p.c); ctx.moveTo(c[0] + p.r * view.s, c[1]); ctx.arc(c[0], c[1], p.r * view.s, 0, Math.PI * 2); }
  }
  function drawText(p, color) {
    const px = p.h * view.s; if (px < 4) return;
    const s = toScr(p.p);
    ctx.save(); ctx.translate(s[0], s[1]); ctx.rotate(-(p.rot || 0));
    ctx.font = px + 'px system-ui, sans-serif'; ctx.fillStyle = color;
    ctx.textAlign = p.mid ? 'center' : 'left'; ctx.textBaseline = p.mid ? 'middle' : 'alphabetic';
    ctx.fillText(p.s, 0, 0); ctx.restore();
  }
  function drawPrims(prims, color, lw) {
    ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineJoin = 'round';
    for (const dashed of [false, true]) {
      ctx.setLineDash(dashed ? [14, 4, 3, 4] : []);
      ctx.beginPath();
      for (const p of prims) if (p.k !== 'text' && !!p.lt === dashed) path(p);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const p of prims) if (p.k === 'text') drawText(p, color);
  }
  function drawGrid() {
    let g = doc.set.snap, k = 0;
    while (g * view.s < 14) { g *= (k++ % 2 ? 2 : 5); }
    const a = toWorld([0, H]), b = toWorld([W, 0]);
    ctx.lineWidth = 1; ctx.strokeStyle = '#23262c'; ctx.beginPath();
    for (let x = Math.ceil(a[0] / g) * g; x <= b[0]; x += g) { const sx = Math.round(toScr([x, 0])[0]) + .5; ctx.moveTo(sx, 0); ctx.lineTo(sx, H); }
    for (let y = Math.ceil(a[1] / g) * g; y <= b[1]; y += g) { const sy = Math.round(toScr([0, y])[1]) + .5; ctx.moveTo(0, sy); ctx.lineTo(W, sy); }
    ctx.stroke();
    const o = toScr([0, 0]); ctx.strokeStyle = '#3d4350'; ctx.beginPath();
    ctx.moveTo(o[0] + .5, 0); ctx.lineTo(o[0] + .5, H); ctx.moveTo(0, o[1] + .5); ctx.lineTo(W, o[1] + .5); ctx.stroke();
  }
  function previewEnts() {
    if (!pend.length || !cur) return [];
    const a = pend[0], b = cur;
    if (tool === 'dim') {
      if (pend.length === 1) return [{ t: 'line', a, b }];
      const ax = G.axis(pend[0], pend[1]);
      return [{ t: 'dim', a: pend[0], b: pend[1], off: (cur[0] - a[0]) * ax.n[0] + (cur[1] - a[1]) * ax.n[1] }];
    }
    if (tool === 'wall') return Math.hypot(b[0] - a[0], b[1] - a[1]) < 1 ? [] : [wallFrom(a, b), { t: 'line', a, b }];
    if (tool === 'rect') return [{ t: 'rect', a, b }];
    if (tool === 'grid') return [{ t: 'grid', a, b, label: '?' }];
    return [{ t: 'line', a, b }];
  }
  function scene() {
    drawGrid();
    const ents = sheet().ents, all = G.sheetPrims(ents);
    const vis = k => { const l = layer(k); return !l || l.visible; };
    // dinding & kolom: garis dulu lalu isi, supaya sambungan sudut terlihat menyatu
    for (const key of ['wall', 'column']) {
      const ps = all.filter(p => p.fill && p.layer === key); if (!ps.length || !vis(key)) continue;
      const col = ACI[layer(key).aci];
      ctx.strokeStyle = col; ctx.lineWidth = 2.4; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.beginPath(); ps.filter(p => !p.mask).forEach(path); all.filter(p => p.edge && p.layer === key).forEach(path); ctx.stroke(); ctx.lineCap = 'butt';
      ctx.fillStyle = key === 'wall' ? '#2c3038' : '#3a3340'; ctx.beginPath(); ps.forEach(path); ctx.fill();
    }
    for (const ly of doc.layers) {
      if (!ly.visible) continue;
      const ps = all.filter(p => !p.fill && !p.edge && p.layer === ly.key);
      if (ps.length) drawPrims(ps, ACI[ly.aci], 1.3);
    }
    if (sel && ents.includes(sel)) {
      const ps = sel.t === 'wall' ? G.wallPrims([sel]) : G.entPrims(sel);
      drawPrims(ps, ACCENT, 2.6);
    }
    const pv = previewEnts();
    if (pv.length) { ctx.globalAlpha = 0.85; drawPrims(G.sheetPrims(pv), ACCENT, 1.6); ctx.globalAlpha = 1; }
    for (const p of pend) { const s = toScr(p); ctx.fillStyle = ACCENT; ctx.beginPath(); ctx.arc(s[0], s[1], 5, 0, 7); ctx.fill(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.stroke(); }
    if (cand) {                                        // titik calon: tanda silang + lingkaran
      const s = toScr(cand);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.beginPath();
      ctx.moveTo(s[0] - 18, s[1]); ctx.lineTo(s[0] - 5, s[1]); ctx.moveTo(s[0] + 5, s[1]); ctx.lineTo(s[0] + 18, s[1]);
      ctx.moveTo(s[0], s[1] - 18); ctx.lineTo(s[0], s[1] - 5); ctx.moveTo(s[0], s[1] + 5); ctx.lineTo(s[0], s[1] + 18);
      ctx.stroke();
      ctx.strokeStyle = ACCENT; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(s[0], s[1], 7, 0, 7); ctx.stroke();
    }
  }
  /* kaca pembesar: muncul di atas jari selama menyentuh, supaya titik yang tertutup jari tetap kelihatan */
  function loupe() {
    const R = 64, Z = 2;
    let c = [aim[0], aim[1] - 130];
    if (c[1] - R < 6) c = [aim[0] + (aim[0] < W / 2 ? 140 : -140), aim[1] - 10];
    c[0] = Math.max(R + 6, Math.min(W - R - 6, c[0])); c[1] = Math.max(R + 6, Math.min(H - R - 6, c[1]));
    ctx.save();
    ctx.beginPath(); ctx.arc(c[0], c[1], R, 0, 7); ctx.clip();
    ctx.fillStyle = '#16181c'; ctx.fillRect(c[0] - R, c[1] - R, R * 2, R * 2);
    ctx.translate(c[0], c[1]); ctx.scale(Z, Z); ctx.translate(-aim[0], -aim[1]);
    scene();
    ctx.restore();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(c[0], c[1], R, 0, 7); ctx.stroke();
  }
  function draw() {
    if (!W) return;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#16181c'; ctx.fillRect(0, 0, W, H);
    scene();
    if (aim) loupe();
    ui();
  }

  /* ---------- UI ---------- */
  function ui() {
    $('btnDone').hidden = !pend.length && !cand; $('btnDone').textContent = pend.length ? '✓ Selesai' : '✕ Batal';
    $('selbar').hidden = !sel;
    if (sel) $('selInfo').textContent = (NAMES[sel.t] || '') + (locked(sel) ? ' 🔒' : '');
    $('btnLock').hidden = !sel || sel.t !== 'site'; $('btnLock').textContent = sheet().siteLock ? 'Buka kunci' : 'Kunci';
    $('siteLock').checked = !!sheet().siteLock;
    let r = '';
    if (pend.length && cur && !(tool === 'dim' && pend.length === 2)) {
      const a = pend[0], dx = Math.abs(cur[0] - a[0]), dy = Math.abs(cur[1] - a[1]);
      r = tool === 'rect' ? Math.round(dx) + ' × ' + Math.round(dy) : 'L ' + Math.round(Math.hypot(dx, dy));
    } else if (sel && sel.a && sel.b && sel.t !== 'rect') r = 'L ' + Math.round(Math.hypot(sel.b[0] - sel.a[0], sel.b[1] - sel.a[1]));
    else if (cand && isDraw()) r = 'X ' + Math.round(cand[0]) + '  Y ' + Math.round(cand[1]);
    $('readout').textContent = r;
  }
  let toastT = 0;
  function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }
  function fillSheets() {
    const s = $('sheetSel'); s.innerHTML = '';
    for (const sh of doc.sheets) { const o = document.createElement('option'); o.value = sh.id; o.textContent = sh.name; s.appendChild(o); }
    s.value = doc.cur;
  }
  function fillLayers() {
    const box = $('layerList'); box.innerHTML = '';
    for (const ly of doc.layers) {
      const row = document.createElement('div'); row.className = 'layer';
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = ly.visible; cb.title = 'Tampilkan';
      cb.onchange = () => { ly.visible = cb.checked; save(); draw(); };
      const sw = document.createElement('button'); sw.className = 'sw'; sw.style.background = ACI[ly.aci]; sw.title = 'Warna';
      sw.onclick = () => { ly.aci = ly.aci % 9 + 1; sw.style.background = ACI[ly.aci]; save(); draw(); };
      const nm = document.createElement('input'); nm.type = 'text'; nm.value = ly.name; nm.maxLength = 31;
      nm.onchange = () => { ly.name = nm.value.trim() || ly.key.toUpperCase(); nm.value = ly.name; save(); };
      row.append(cb, sw, nm); box.appendChild(row);
    }
  }
  function download(name, text, type) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function exportDXF(share) {
    const sh = sheet();
    if (!sh.ents.length) return toast('Lembar ini masih kosong');
    const text = G.buildDXF(sh, doc.layers), name = (sh.name.replace(/[^\w-]+/g, '_') || 'gambar') + '.dxf';
    if (share && navigator.canShare) {
      const file = new File([text], name, { type: 'application/dxf' });
      if (navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); return; }
        catch (e) { if (e.name === 'AbortError') return; }
      }
      toast('HP ini tidak bisa membagikan DXF langsung, file diunduh');
    }
    download(name, text, 'application/dxf');
  }

  document.querySelectorAll('#tools button').forEach(b => { b.onclick = () => setTool(b.dataset.tool); });
  $('btnDone').onclick = () => { chainW = null; pend = []; cur = null; cand = null; lastTap = null; clearTimeout(tapT); draw(); };
  $('btnUndo').onclick = () => step(undo, redo);
  $('btnRedo').onclick = () => step(redo, undo);
  $('btnFit').onclick = fit;
  $('btnMenu').onclick = () => { fillLayers(); $('drawer').hidden = false; };
  $('btnClose').onclick = () => { $('drawer').hidden = true; };
  $('selbar').onclick = e => { const a = e.target.dataset.act; if (a === 'lock') setSiteLock(!sheet().siteLock); else if (a === 'edit') editSel(); else if (a === 'flip') flipSel(); else if (a === 'del') delSel(); };
  $('sheetSel').onchange = e => { doc.cur = e.target.value; pend = []; sel = null; save(); fit(); };
  $('snapSel').onchange = e => { doc.set.snap = +e.target.value; save(); draw(); };
  $('ortho').onchange = e => { doc.set.ortho = e.target.checked; save(); };
  $('siteLock').onchange = e => { pend = []; cand = null; cur = null; setSiteLock(e.target.checked); };
  $('wallJ').onchange = e => { doc.set.wallJ = +e.target.value; save(); draw(); };
  $('wallT').onchange = e => { const n = +e.target.value; if (n > 0) { doc.set.wallT = n; save(); draw(); } };
  $('sheetAdd').onclick = () => { const v = prompt('Nama lembar baru:', 'Lembar ' + (doc.sheets.length + 1)); if (!v) return; mutate(() => { const id = 's' + Date.now(); doc.sheets.push({ id, name: v, ents: [] }); doc.cur = id; }); fillSheets(); fit(); };
  $('sheetRen').onclick = () => { const v = prompt('Nama lembar:', sheet().name); if (!v) return; mutate(() => { sheet().name = v; }); fillSheets(); };
  $('sheetDel').onclick = () => {
    if (doc.sheets.length < 2) return toast('Minimal harus ada satu lembar');
    if (!confirm('Hapus lembar "' + sheet().name + '" beserta isinya?')) return;
    mutate(() => { doc.sheets = doc.sheets.filter(s => s.id !== doc.cur); doc.cur = doc.sheets[0].id; }); fillSheets(); fit();
  };
  $('clearSheet').onclick = () => { if (confirm('Kosongkan lembar "' + sheet().name + '"? (masih bisa di-undo)')) mutate(() => { sheet().ents = []; }); };
  $('dxfShare').onclick = () => exportDXF(true);
  $('dxfDown').onclick = () => exportDXF(false);
  $('bkSave').onclick = () => download('cad-saku-cadangan.json', JSON.stringify(doc), 'application/json');
  $('bkLoad').onclick = () => $('fileIn').click();
  $('fileIn').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d.sheets || !d.layers) throw new Error('bukan cadangan');
      if (!confirm('Ganti semua gambar sekarang dengan isi cadangan ini?')) return;
      undo.push(JSON.stringify(doc.sheets)); doc = Object.assign(newDoc(), d); save(); init(); toast('Cadangan dibuka');
    } catch (err) { toast('File cadangan tidak bisa dibaca'); }
  };

  function init() {
    $('snapSel').value = String(doc.set.snap); $('ortho').checked = !!doc.set.ortho; $('wallT').value = doc.set.wallT; $('wallJ').value = String(doc.set.wallJ || 0);
    fillSheets(); setTool(tool); fit();
  }
  window.addEventListener('resize', resize);
  new ResizeObserver(resize).observe($('stage'));
  resize(); init();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  window.__cad = { get doc() { return doc; }, setTool, draw, fit, view, toScr };
})();
