/* CAD Saku — geometri bersama + penulis DXF (R12, satuan mm).
   Dipakai oleh app.js (untuk menggambar di layar) dan untuk export DXF,
   supaya yang tampil di HP sama persis dengan yang masuk ke AutoCAD. */
(function (root) {
  'use strict';

  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const at = (p, u, k) => [p[0] + u[0] * k, p[1] + u[1] * k];
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1;
  function axis(a, b) {
    const d = sub(b, a), L = Math.hypot(d[0], d[1]);
    const u = L ? [d[0] / L, d[1] / L] : [1, 0];
    return { u, n: [-u[1], u[0]], L };
  }

  /* Dinding: tiap dinding jadi segi empat yang dipotong di bukaan pintu/jendela.
     Di sudut tempat tepat dua dinding bertemu (siku maupun miring), ujungnya dipotong serong (miter)
     sehingga garis luar dan dalam menyambung terus tanpa garis sambungan.
     Di pertemuan tiga dinding atau lebih, ujung diperpanjang setengah tebal seperti sebelumnya. */
  function wallPrims(ents) {
    const walls = ents.filter(e => e.t === 'wall' && axis(e.a, e.b).L >= 0.5);
    const ops = ents.filter(e => e.t === 'door' || e.t === 'window');
    const out = [];
    // potongan serong di satu ujung: p = titik sudut, d = arah dinding ini menjauhi p.
    // Hasil: jarak sepanjang d untuk sisi kiri dan kanan (dilihat searah d), atau null bila tidak bisa.
    function miter(w, p, d, o) {
      const od = near(o.a, p) ? axis(o.a, o.b).u : axis(o.b, o.a).u;
      const cr = d[0] * od[1] - d[1] * od[0];
      if (Math.abs(cr) < 0.05) return null;                         // hampir sejajar
      const hw = w.th / 2, ho = o.th / 2, nl = [-d[1], d[0]], on = [-od[1], od[0]];
      const hit = (sw, so) => {                                     // garis sisi dinding ini x garis sisi dinding lawan
        const A = at(p, nl, sw * hw), B = at(p, on, so * ho), v = sub(B, A);
        return (v[0] * od[1] - v[1] * od[0]) / cr;
      };
      const tl = hit(1, -1), tr = hit(-1, 1), lim = 6 * Math.max(hw, ho);
      if (Math.abs(tl) > lim || Math.abs(tr) > lim) return null;    // sudut terlalu lancip
      return [tl, tr];
    }
    for (const w of walls) {
      const { u, n, L } = axis(w.a, w.b), h = w.th / 2;
      // per ujung: posisi sisi kiri (+n) dan kanan (-n) sepanjang u, dan apakah ujungnya ditutup garis
      const end = [w.a, w.b].map((p, k) => {
        const others = walls.filter(o => o !== w && (near(o.a, p) || near(o.b, p)));
        const base = k ? L : 0, sg = k ? -1 : 1;
        if (others.length === 1) {
          const m = miter(w, p, k ? [-u[0], -u[1]] : u, others[0]);
          // di ujung b arah keluar berlawanan dengan u, jadi kiri/kanan tertukar
          if (m) return k ? { l: L - m[1], r: L - m[0], cap: false } : { l: m[0], r: m[1], cap: false };
        }
        let ext = 0;
        for (const o of others) {
          const g = axis(o.a, o.b);
          if (Math.abs(u[0] * g.u[1] - u[1] * g.u[0]) >= 0.05) ext = Math.max(ext, o.th / 2);
        }
        return { l: base - sg * ext, r: base - sg * ext, cap: true };
      });
      let segs = [[0, L]];
      const wang = Math.atan2(u[1], u[0]);
      for (const o of ops) {
        const v = sub(o.p, w.a), al = dot(v, u), pe = Math.abs(dot(v, n));
        if (pe > 1 || al < 0 || al > L) continue;
        if (Math.abs(Math.sin(o.ang - wang)) > 0.02) continue;
        const c0 = al - o.w / 2, c1 = al + o.w / 2;
        segs = segs.flatMap(([s, e]) =>
          (c1 <= s || c0 >= e) ? [[s, e]] : [[s, c0], [c1, e]].filter(x => x[1] - x[0] > 0.5));
      }
      for (const [s, e] of segs) {
        const s0 = s === 0 ? end[0] : { l: s, r: s, cap: true };
        const s1 = e === L ? end[1] : { l: e, r: e, cap: true };
        const pts = [at(at(w.a, u, s0.l), n, h), at(at(w.a, u, s1.l), n, h), at(at(w.a, u, s1.r), n, -h), at(at(w.a, u, s0.r), n, -h)];
        if (s0.cap && s1.cap) { out.push({ k: 'poly', closed: true, fill: true, layer: 'wall', pts }); continue; }
        // ada ujung yang menyambung: isi tanpa garis keliling + garis sisi saja
        out.push({ k: 'poly', closed: true, fill: true, mask: true, layer: 'wall', pts });
        out.push({ k: 'line', a: pts[0], b: pts[1], layer: 'wall', edge: true });
        out.push({ k: 'line', a: pts[3], b: pts[2], layer: 'wall', edge: true });
        if (s0.cap) out.push({ k: 'line', a: pts[0], b: pts[3], layer: 'wall', edge: true });
        if (s1.cap) out.push({ k: 'line', a: pts[1], b: pts[2], layer: 'wall', edge: true });
      }
    }
    return out;
  }

  function textRot(u) {
    let r = Math.atan2(u[1], u[0]);
    if (r > Math.PI / 2 + 1e-6) r -= Math.PI;
    if (r <= -Math.PI / 2 + 1e-6) r += Math.PI;
    return r;
  }

  /* Semua objek selain dinding diubah jadi bentuk dasar: line, poly, circle, arc, text. */
  function entPrims(e) {
    const P = [];
    switch (e.t) {
      case 'site':
        P.push({ k: 'line', a: e.a, b: e.b, layer: 'site', lt: 'PHANTOM' });
        break;
      case 'line':
        P.push({ k: 'line', a: e.a, b: e.b, layer: 'line' });
        break;
      case 'rect':
        P.push({ k: 'poly', closed: true, layer: 'line',
          pts: [e.a, [e.b[0], e.a[1]], e.b, [e.a[0], e.b[1]]] });
        break;
      case 'column': {
        const x = e.w / 2, y = e.h / 2, p = e.p;
        P.push({ k: 'poly', closed: true, fill: true, layer: 'column',
          pts: [[p[0] - x, p[1] - y], [p[0] + x, p[1] - y], [p[0] + x, p[1] + y], [p[0] - x, p[1] + y]] });
        break;
      }
      case 'door': {
        const u = [Math.cos(e.ang), Math.sin(e.ang)], n = [-u[1], u[0]];
        const s1 = (e.flip & 1) ? -1 : 1, s2 = (e.flip & 2) ? -1 : 1;
        const H = at(at(e.p, u, s1 * e.w / 2), n, s2 * e.th / 2);
        const a1 = Math.atan2(-s1 * u[1], -s1 * u[0]), a2 = Math.atan2(s2 * n[1], s2 * n[0]);
        const ccw = -s1 * s2 > 0;
        P.push({ k: 'line', a: H, b: at(H, n, s2 * e.w), layer: 'door' });
        P.push({ k: 'arc', c: H, r: e.w, a1: ccw ? a1 : a2, a2: ccw ? a2 : a1, layer: 'door' });
        break;
      }
      case 'window': {
        const u = [Math.cos(e.ang), Math.sin(e.ang)], n = [-u[1], u[0]];
        const p0 = at(e.p, u, -e.w / 2), p1 = at(e.p, u, e.w / 2), h = e.th / 2;
        P.push({ k: 'poly', closed: true, layer: 'window',
          pts: [at(p0, n, h), at(p1, n, h), at(p1, n, -h), at(p0, n, -h)] });
        P.push({ k: 'line', a: p0, b: p1, layer: 'window' });
        break;
      }
      case 'grid': {
        const { u, L } = axis(e.a, e.b);
        if (L < 0.5) break;
        const R = 300, c = at(e.b, u, R);
        P.push({ k: 'line', a: e.a, b: e.b, layer: 'grid', lt: 'CENTER' });
        P.push({ k: 'circle', c, r: R, layer: 'grid' });
        P.push({ k: 'text', p: c, s: String(e.label), h: 250, rot: 0, mid: true, layer: 'grid' });
        break;
      }
      case 'dim': {
        const { u, n, L } = axis(e.a, e.b);
        if (L < 0.5) break;
        const sg = e.off < 0 ? -1 : 1;
        const A = at(e.a, n, e.off), B = at(e.b, n, e.off);
        const t = [(u[0] + n[0]) * Math.SQRT1_2, (u[1] + n[1]) * Math.SQRT1_2];
        P.push({ k: 'line', a: A, b: B, layer: 'dim' });
        for (const [p, q] of [[e.a, A], [e.b, B]]) {
          if (Math.abs(e.off) > 60) P.push({ k: 'line', a: at(p, n, sg * 50), b: at(q, n, sg * 100), layer: 'dim' });
          P.push({ k: 'line', a: at(q, t, -90), b: at(q, t, 90), layer: 'dim' });
        }
        const rot = textRot(u), up = [-Math.sin(rot), Math.cos(rot)];
        const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
        P.push({ k: 'text', p: at(mid, up, 140), s: String(Math.round(L)), h: 150, rot, mid: true, layer: 'dim' });
        break;
      }
      case 'text':
        P.push({ k: 'text', p: e.p, s: e.s, h: e.h, rot: 0, mid: false, layer: 'text' });
        break;
      case 'level': {
        const p = e.p;
        P.push({ k: 'poly', closed: true, layer: 'level',
          pts: [p, [p[0] - 120, p[1] + 160], [p[0] + 120, p[1] + 160]] });
        P.push({ k: 'line', a: [p[0] - 120, p[1] + 160], b: [p[0] + 900, p[1] + 160], layer: 'level' });
        P.push({ k: 'text', p: [p[0] + 170, p[1] + 200], s: e.s, h: 150, rot: 0, mid: false, layer: 'level' });
        break;
      }
    }
    return P;
  }

  function sheetPrims(ents) {
    const out = wallPrims(ents);
    for (const e of ents) if (e.t !== 'wall') out.push(...entPrims(e));
    return out;
  }

  function arcPts(p, steps) {
    let a1 = p.a1, a2 = p.a2;
    while (a2 < a1) a2 += Math.PI * 2;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const a = a1 + (a2 - a1) * i / steps;
      pts.push([p.c[0] + Math.cos(a) * p.r, p.c[1] + Math.sin(a) * p.r]);
    }
    return pts;
  }

  function primPts(p) {
    if (p.k === 'line') return [p.a, p.b];
    if (p.k === 'poly') return p.pts;
    if (p.k === 'circle') return [[p.c[0] - p.r, p.c[1] - p.r], [p.c[0] + p.r, p.c[1] + p.r]];
    if (p.k === 'arc') return arcPts(p, 8);
    if (p.k === 'text') return [p.p];
    return [];
  }

  /* ---------- DXF R12 ---------- */
  function buildDXF(sheet, layers) {
    const L = [];
    const w = (c, v) => { L.push(String(c), String(v)); };
    const f = x => String(Math.round(x * 1000) / 1000);
    const deg = r => f(((r * 180 / Math.PI) % 360 + 360) % 360);
    const txt = s => String(s).replace(/±/g, '%%p').replace(/[^\x20-\x7e]/g,
      c => '\\U+' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'));

    const used = new Set(), lname = {};
    for (const ly of layers) {
      let nm = (ly.name || ly.key).toUpperCase().replace(/[^A-Z0-9_$-]/g, '_').slice(0, 31) || ly.key.toUpperCase();
      let base = nm, i = 2;
      while (used.has(nm) || nm === '0') nm = base.slice(0, 28) + '_' + i++;
      used.add(nm); lname[ly.key] = nm;
    }

    w(0, 'SECTION'); w(2, 'HEADER');
    w(9, '$ACADVER'); w(1, 'AC1009');
    w(0, 'ENDSEC');

    w(0, 'SECTION'); w(2, 'TABLES');
    w(0, 'TABLE'); w(2, 'LTYPE'); w(70, 3);
    w(0, 'LTYPE'); w(2, 'CONTINUOUS'); w(70, 0); w(3, 'Solid line'); w(72, 65); w(73, 0); w(40, '0.0');
    w(0, 'LTYPE'); w(2, 'CENTER'); w(70, 0); w(3, 'Center ____ _ ____ _'); w(72, 65); w(73, 4); w(40, '1000.0');
    w(49, '600.0'); w(49, '-125.0'); w(49, '150.0'); w(49, '-125.0');
    w(0, 'LTYPE'); w(2, 'PHANTOM'); w(70, 0); w(3, 'Phantom ____ _ _ ____ _ _'); w(72, 65); w(73, 6); w(40, '1250.0');
    w(49, '600.0'); w(49, '-125.0'); w(49, '150.0'); w(49, '-125.0'); w(49, '150.0'); w(49, '-100.0');
    w(0, 'ENDTAB');
    w(0, 'TABLE'); w(2, 'LAYER'); w(70, layers.length + 1);
    w(0, 'LAYER'); w(2, '0'); w(70, 0); w(62, 7); w(6, 'CONTINUOUS');
    for (const ly of layers) {
      w(0, 'LAYER'); w(2, lname[ly.key]); w(70, 0); w(62, ly.aci); w(6, 'CONTINUOUS');
    }
    w(0, 'ENDTAB');
    w(0, 'TABLE'); w(2, 'STYLE'); w(70, 1);
    w(0, 'STYLE'); w(2, 'STANDARD'); w(70, 0); w(40, '0.0'); w(41, '1.0'); w(50, '0.0'); w(71, 0); w(42, '200.0'); w(3, 'txt'); w(4, '');
    w(0, 'ENDTAB');
    w(0, 'ENDSEC');

    w(0, 'SECTION'); w(2, 'BLOCKS'); w(0, 'ENDSEC');

    w(0, 'SECTION'); w(2, 'ENTITIES');
    for (const p of sheetPrims(sheet.ents)) {
      if (p.mask) continue;                           // isi dinding saja, garisnya ditulis terpisah
      const ly = lname[p.layer] || '0';
      if (p.k === 'line') {
        w(0, 'LINE'); w(8, ly); if (p.lt) w(6, p.lt);
        w(10, f(p.a[0])); w(20, f(p.a[1])); w(30, '0.0');
        w(11, f(p.b[0])); w(21, f(p.b[1])); w(31, '0.0');
      } else if (p.k === 'poly') {
        w(0, 'POLYLINE'); w(8, ly); w(66, 1); w(10, '0.0'); w(20, '0.0'); w(30, '0.0'); w(70, p.closed ? 1 : 0);
        for (const q of p.pts) { w(0, 'VERTEX'); w(8, ly); w(10, f(q[0])); w(20, f(q[1])); w(30, '0.0'); }
        w(0, 'SEQEND'); w(8, ly);
      } else if (p.k === 'circle') {
        w(0, 'CIRCLE'); w(8, ly); w(10, f(p.c[0])); w(20, f(p.c[1])); w(30, '0.0'); w(40, f(p.r));
      } else if (p.k === 'arc') {
        w(0, 'ARC'); w(8, ly); w(10, f(p.c[0])); w(20, f(p.c[1])); w(30, '0.0'); w(40, f(p.r));
        w(50, deg(p.a1)); w(51, deg(p.a2));
      } else if (p.k === 'text') {
        if (!p.s) continue;
        w(0, 'TEXT'); w(8, ly); w(10, f(p.p[0])); w(20, f(p.p[1])); w(30, '0.0'); w(40, f(p.h)); w(1, txt(p.s));
        if (p.rot) w(50, deg(p.rot));
        w(7, 'STANDARD');
        if (p.mid) { w(72, 4); w(11, f(p.p[0])); w(21, f(p.p[1])); w(31, '0.0'); }
      }
    }
    w(0, 'ENDSEC');
    w(0, 'EOF');
    return L.join('\r\n') + '\r\n';
  }

  const api = { wallPrims, entPrims, sheetPrims, arcPts, primPts, axis, buildDXF };
  root.CadGeo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
