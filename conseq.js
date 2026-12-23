/* ============================================================
   Přehled účtu z Můj Conseq (soubor XLSX)
   Conseq nemá napojení pro cizí aplikace, ale stav účtu umí stáhnout
   jako tabulku: fond, ISIN, počet kusů, cena, kurz a hodnota.
   Čte se přímo v prohlížeči, soubor nikam neodchází. Jeho název je
   číslo smlouvy, proto se neukládá ani neukazuje.
   ============================================================ */

const MAX = 5e6;   // rozbalená tabulka má pár kB, víc je špatný soubor
const spatny = (proc) => new Error(`Tohle není přehled účtu z Můj Conseq${proc ? ` (${proc})` : ''}.`);

async function rozbal(bytes) {
  const proud = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const casti = [];
  let celkem = 0;
  for (const r = proud.getReader(); ;) {
    const { done, value } = await r.read();
    if (done) break;
    celkem += value.length;
    if (celkem > MAX) { r.cancel(); throw spatny('moc velký'); }
    casti.push(value);
  }
  return new Blob(casti).text();
}

/* XLSX je ZIP. Velikosti se berou z rejstříku na konci, v hlavičkách
   u jednotlivých souborů je Conseq nevyplňuje. */
export async function souboryZip(buf, chci) {
  const b = new Uint8Array(buf);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let k = b.length - 22;
  while (k >= 0 && v.getUint32(k, true) !== 0x06054b50) k--;
  if (k < 0) throw spatny('není to XLSX');
  const out = {};
  let p = v.getUint32(k + 16, true);
  for (let n = v.getUint16(k + 10, true); n > 0; n--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw spatny('poškozený soubor');
    const metoda = v.getUint16(p + 10, true), delka = v.getUint32(p + 20, true);
    const nazev = v.getUint16(p + 28, true), navic = v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    const jmeno = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nazev));
    if (chci.includes(jmeno)) {
      const h = v.getUint32(p + 42, true);
      const od = h + 30 + v.getUint16(h + 26, true) + v.getUint16(h + 28, true);
      const data = b.subarray(od, od + delka);
      out[jmeno] = metoda === 0 ? new TextDecoder().decode(data) : await rozbal(data);
    }
    p += 46 + nazev + navic;
  }
  return out;
}

const ZNAKY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = (s) => s.replace(/<[^>]+>/g, '').replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (cele, x, d, j) => (x ? String.fromCodePoint(parseInt(x, 16)) : d ? String.fromCodePoint(+d) : ZNAKY[j] ?? cele)).trim();

function radky(list, texty) {
  return [...list.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map(([, radek]) => {
    const r = {};
    for (const [, atr, obsah = ''] of radek.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const sloupec = atr.match(/\br="([A-Z]+)\d+"/)?.[1];
      const typ = atr.match(/\bt="(\w+)"/)?.[1];
      const hodnota = obsah.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      r[sloupec] = typ === 's' ? texty[+hodnota] : typ === 'inlineStr' ? text(obsah) : hodnota == null ? '' : typ === 'str' ? text(hodnota) : Number(hodnota);
    }
    return r;
  });
}

/* Vrátí { fondy: [{ id, isin, nazev, kusy, cena, mena, kurz }], hotovost, celkem }.
   Každý řádek se přepočítá a musí sedět na hodnotu od Consequ. */
export async function ctiPrehled(buf) {
  const S = 'xl/sharedStrings.xml', L = 'xl/worksheets/sheet1.xml';
  const f = await souboryZip(buf, [S, L]);
  if (!f[L]) throw spatny('chybí tabulka');
  const texty = [...(f[S] || '').matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => text(m[1] || ''));
  const [hlava, ...data] = radky(f[L], texty);
  const kde = (nazev) => { const s = Object.keys(hlava || {}).find((k) => hlava[k] === nazev); if (!s) throw spatny(`chybí sloupec ${nazev}`); return s; };
  const [nazev, isin, pocet, cena, mena, kurz, hodnota] = ['Investiční nástroj', 'ISIN', 'Počet', 'Cena', 'Měna', 'Směnný kurz', 'Tržní hodnota'].map(kde);

  const fondy = new Map();
  let hotovost = 0, celkem = 0;
  for (const r of data) {
    if (!r[nazev]) continue;
    const [ks, c, k, hod] = [pocet, cena, kurz, hodnota].map((s) => r[s]);
    if (![ks, c, k, hod].every((x) => typeof x === 'number' && Number.isFinite(x))) throw spatny(`u řádku ${r[nazev]} chybí číslo`);
    // Kusy a cena jsou v tabulce zaokrouhlené, o tolik se výpočet smí lišit.
    if (Math.abs(ks * c * k - hod) > 0.02 + (0.0005 * c + 0.00005 * Math.abs(ks)) * k) throw spatny(`u řádku ${r[nazev]} nesedí hodnota`);
    celkem += hod;
    if (!r[isin]) { hotovost += hod; continue; }
    if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(r[isin])) throw spatny(`u řádku ${r[nazev]} nesedí ISIN`);
    const uz = fondy.get(r[isin]);
    if (uz) uz.kusy += ks;
    else fondy.set(r[isin], { id: r[isin], isin: r[isin], nazev: r[nazev], kusy: ks, cena: c, mena: r[mena] || 'CZK', kurz: k });
  }
  if (!fondy.size) throw spatny('není v něm žádný fond');
  const hal = (x) => Math.round(x * 100) / 100;
  return { fondy: [...fondy.values()], hotovost: hal(hotovost), celkem: hal(celkem) };
}

/* Kolik má účet teď: kusy krát poslední cena a hotovost. */
export function hodnotaUctu(t, kurz = () => 0) {
  const fondy = t.fondy.reduce((s, f) => s + f.kusy * f.cena * (f.mena === 'CZK' ? 1 : kurz(f.mena) || f.kurz || 0), 0);
  return Math.round((fondy + (t.hotovost || 0)) * 100) / 100;
}

/* Ke které investici soubor patří: nejdřív podle stejných fondů, pak podle
   podobné částky u investice, která ještě přehled nemá. Jinak je nová. */
export function komuPatri(tituly, prehled, hodnotaTitulu) {
  const jina = (t) => Math.abs((hodnotaTitulu(t) || 0) - prehled.celkem);
  const isiny = new Set(prehled.fondy.map((f) => f.isin));
  const stejne = tituly.filter((t) => t.fondy?.some((f) => isiny.has(f.isin)));
  if (stejne.length) return stejne.sort((a, b) => jina(a) - jina(b))[0];
  return tituly.filter((t) => t.rezim === 'hodnota' && !t.fondy && jina(t) <= Math.abs(prehled.celkem) * 0.05).sort((a, b) => jina(a) - jina(b))[0] || null;
}
