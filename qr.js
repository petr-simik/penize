/* ============================================================
   QR kód (ISO/IEC 18004) bez knihoven - jen to, co potřebuje
   QR platba: bajtový režim, oprava chyb M (15 %), verze 1 až 10
   (do 213 bajtů). Výsledek je matice true/false a SVG.

   Testy (app/test/qr.test.mjs) každý kód přečtou zpátky vlastní
   čtečkou: formát a verze (BCH), opravné kódy každého bloku
   (syndromy Reed-Solomon) a text, pro všechny délky a masky.
   ============================================================ */

// Úroveň M: [EC kódových slov na blok, [počet bloků, datových slov v bloku], …]
const BLOKY_M = [
  null,
  [10, [1, 16]],
  [16, [1, 28]],
  [26, [1, 44]],
  [18, [2, 32]],
  [24, [2, 43]],
  [16, [4, 27]],
  [18, [4, 31]],
  [22, [2, 38], [2, 39]],
  [22, [3, 36], [2, 37]],
  [26, [4, 43], [1, 44]],
];
const ZAROVNANI = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const FORMAT_M = 0; // dvoubitový kód úrovně M

const kapacita = (v) => BLOKY_M[v].slice(1).reduce((s, [n, k]) => s + n * k, 0);

/* ---------- Reed-Solomon nad GF(256), polynom 0x11D ---------- */
function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}
function rsDelitel(stupen) {
  const out = new Array(stupen).fill(0);
  out[stupen - 1] = 1;
  let root = 1;
  for (let i = 0; i < stupen; i++) {
    for (let j = 0; j < out.length; j++) {
      out[j] = gfMul(out[j], root);
      if (j + 1 < out.length) out[j] ^= out[j + 1];
    }
    root = gfMul(root, 0x02);
  }
  return out;
}
function rsZbytek(data, delitel) {
  const out = new Array(delitel.length).fill(0);
  for (const b of data) {
    const f = b ^ out.shift();
    out.push(0);
    delitel.forEach((c, i) => { out[i] ^= gfMul(c, f); });
  }
  return out;
}

/* ---------- Data → kódová slova ---------- */
function kodovaSlova(bytes, v) {
  const bits = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(0b0100, 4);                         // bajtový režim
  put(bytes.length, v <= 9 ? 8 : 16);     // počet znaků
  for (const b of bytes) put(b, 8);
  const cap = kapacita(v) * 8;
  put(0, Math.min(4, cap - bits.length)); // ukončení
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  for (let pad = 0xec; data.length < kapacita(v); pad ^= 0xec ^ 0x11) data.push(pad);

  // Bloky, opravné kódy a prokládání.
  const [ecLen, ...groups] = BLOKY_M[v];
  const div = rsDelitel(ecLen);
  const blocks = [];
  let k = 0;
  for (const [n, len] of groups) {
    for (let i = 0; i < n; i++) {
      const d = data.slice(k, k + len);
      k += len;
      blocks.push({ d, ec: rsZbytek(d, div) });
    }
  }
  const out = [];
  const maxD = Math.max(...blocks.map((b) => b.d.length));
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ecLen; i++) for (const b of blocks) out.push(b.ec[i]);
  return out;
}

/* ---------- Matice ---------- */
function postav(v, slova, maska) {
  const size = v * 4 + 17;
  const m = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { m[y][x] = dark; fn[y][x] = true; };

  // Časovací linky
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  // Vyhledávací vzory s okrajem
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(x, y, d !== 2 && d !== 4);
      }
    }
  }
  // Zarovnávací vzory
  const al = ZAROVNANI[v];
  const last = al.length - 1;
  al.forEach((ax, i) => al.forEach((ay, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  // Formát (zatím rezervace) a verze
  formatBity(m, fn, size, 0, set);
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bitsV = (v << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((bitsV >>> i) & 1) === 1;
      const a = size - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, dark); set(b, a, dark);
    }
  }

  // Data cik-cak zprava
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const up = ((right + 1) & 2) === 0;
        const y = up ? size - 1 - vert : vert;
        if (fn[y][x] || i >= slova.length * 8) continue;
        m[y][x] = ((slova[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
        i++;
      }
    }
  }
  // Maska
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (fn[y][x]) continue;
      let inv;
      switch (maska) {
        case 0: inv = (x + y) % 2 === 0; break;
        case 1: inv = y % 2 === 0; break;
        case 2: inv = x % 3 === 0; break;
        case 3: inv = (x + y) % 3 === 0; break;
        case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
        case 5: inv = ((x * y) % 2) + ((x * y) % 3) === 0; break;
        case 6: inv = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        default: inv = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
      }
      if (inv) m[y][x] = !m[y][x];
    }
  }
  formatBity(m, fn, size, maska, set);
  return m;
}

function formatBity(m, fn, size, maska, set) {
  const data = (FORMAT_M << 3) | maska;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = (i) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(8, i, bit(i));
  set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
  set(8, size - 8, true); // tmavý modul
}

/* ---------- Výběr masky (penalizace podle normy) ---------- */
function penalizace(m) {
  const size = m.length;
  let p = 0;
  const lines = [];
  for (let y = 0; y < size; y++) lines.push(m[y]);
  for (let x = 0; x < size; x++) lines.push(m.map((r) => r[x]));
  const vzor = [true, false, true, true, true, false, true];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && line[i] === line[i - 1]) run++;
      else { if (run >= 5) p += 3 + run - 5; run = 1; }
    }
    for (let i = 0; i + 7 <= size; i++) {
      if (!vzor.every((v, k) => line[i + k] === v)) continue;
      const pred = i >= 4 && [1, 2, 3, 4].every((k) => !line[i - k]);
      const za = i + 11 <= size && [7, 8, 9, 10].every((k) => !line[i + k]);
      if (pred || za) p += 40;
    }
  }
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = m[y][x];
      if (c === m[y][x + 1] && c === m[y + 1][x] && c === m[y + 1][x + 1]) p += 3;
    }
  }
  const dark = m.reduce((s, r) => s + r.filter(Boolean).length, 0);
  p += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
  return p;
}

/* Text → matice. Vyhodí chybu, když se nevejde (víc než 213 bajtů). */
export function qrMatice(text, { maska = null } = {}) {
  const bytes = [...new TextEncoder().encode(text)];
  let v = 1;
  while (v <= 10 && 4 + (v <= 9 ? 8 : 16) + bytes.length * 8 > kapacita(v) * 8) v++;
  if (v > 10) throw new Error('Text je na QR kód moc dlouhý.');
  const slova = kodovaSlova(bytes, v);
  if (maska != null) return postav(v, slova, maska);
  let best = null, bestP = Infinity;
  for (let k = 0; k < 8; k++) {
    const m = postav(v, slova, k);
    const p = penalizace(m);
    if (p < bestP) { best = m; bestP = p; }
  }
  return best;
}

/* SVG s tichou zónou 4 moduly (norma). */
export function qrSvg(text, { trida = 'qr' } = {}) {
  const m = qrMatice(text);
  const n = m.length + 8;
  let d = '';
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + 4} ${y + 4}h1v1h-1z`; }));
  return `<svg class="${trida}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR platba"><rect width="${n}" height="${n}" fill="#fff"/><path fill="#000" d="${d}"/></svg>`;
}
