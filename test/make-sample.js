// Membuat DXF contoh tanpa browser, untuk mengecek hasil export.
// Jalankan: node test/make-sample.js <file-keluaran.dxf>
const fs = require('fs');
const path = require('path');
const G = require(path.join(__dirname, '..', 'dxf.js'));

const layers = [
  ['wall', 'DINDING', 7], ['door', 'PINTU', 2], ['window', 'JENDELA', 4], ['column', 'KOLOM', 6],
  ['grid', 'AS', 1], ['dim', 'DIMENSI', 3], ['text', 'TEKS', 7], ['line', 'GARIS', 9], ['level', 'LEVEL', 3], ['site', 'SITE', 30]
].map(([key, name, aci]) => ({ key, name, aci, visible: true }));

// Ruangan 4000 x 3000, dinding 150, satu pintu, satu jendela.
const ents = [
  { t: 'wall', a: [0, 0], b: [4000, 0], th: 150 },
  { t: 'wall', a: [4000, 0], b: [4000, 3000], th: 150 },
  { t: 'wall', a: [4000, 3000], b: [0, 3000], th: 150 },
  { t: 'wall', a: [0, 3000], b: [0, 0], th: 150 },
  { t: 'door', p: [1000, 0], ang: 0, w: 800, th: 150, flip: 0 },
  { t: 'window', p: [4000, 1500], ang: Math.PI / 2, w: 1200, th: 150 },
  { t: 'column', p: [0, 0], w: 150, h: 150 },
  { t: 'grid', a: [0, -1500], b: [0, 4500], label: '1' },
  { t: 'grid', a: [-1500, 0], b: [5500, 0], label: 'A' },
  { t: 'dim', a: [0, 0], b: [4000, 0], off: -800 },
  { t: 'dim', a: [4000, 0], b: [4000, 3000], off: -800 },
  { t: 'text', p: [1300, 1400], s: 'R. TIDUR', h: 200 },
  { t: 'level', p: [2000, 500], s: '±0.00' },
  { t: 'line', a: [0, -2500], b: [4000, -2500] },
  { t: 'rect', a: [500, 2000], b: [1500, 2800] },
  { t: 'site', a: [-3000, -3000], b: [8000, -3000] },
  { t: 'site', a: [8000, -3000], b: [7000, 7000] }
];

const out = process.argv[2] || path.join(__dirname, 'contoh.dxf');
fs.writeFileSync(out, G.buildDXF({ name: 'Denah', ents }, layers));
const walls = G.wallPrims(ents);
console.log('wall pieces:', walls.length, '| prims:', G.sheetPrims(ents).length, '| file:', out);
