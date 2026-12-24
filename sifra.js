/* ============================================================
   Šifrování dat, která opouštějí počítač

   Rozpočet a doklady jdou na GitHub zašifrované heslem, které zná jen
   majitel. V telefonu jsou zašifrované i uvnitř prohlížeče, spolu
   s tokenem. GitHub, cizí stránka ani nálezce telefonu z nich bez hesla
   nic nepřečte.

   AES-256-GCM (kdo soubor pozmění, toho dešifrování odhalí), klíč z hesla
   přes PBKDF2-SHA-256 s náhodnou solí. Všechno umí prohlížeč sám.
   Klíč nejde z prohlížeče vyvézt (extractable: false) a heslo se nikam
   neukládá.
   ============================================================ */

export const ITERACI = 600000;
export const MIN_HESLO = 12;
const MAX_ITERACI = 5000000;
const TYP = 'penize-sifra';
const HLAVICKA = new TextEncoder().encode('PENZ1');   // začátek zašifrovaného souboru
const IV = 12;

export class SifraError extends Error {}

const enc = new TextEncoder();
export const doB64 = (buf) => {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
export const zB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const jeObalka = (o) => !!o && typeof o === 'object' && o.typ === TYP;

/* Z hesla klíč. Sůl a počet kol jsou v každé obálce, ať ze stejného hesla
   vyjde na telefonu i v počítači stejný klíč. Mezera na konci (přilepí ji
   vložení ze schránky) se nepočítá. */
export async function klicZHesla(heslo, { sul = null, iter = ITERACI } = {}) {
  // Podstrčená obálka se slabým nastavením by usnadnila hádání hesla.
  if (!(iter >= ITERACI && iter <= MAX_ITERACI)) throw new SifraError('Zašifrovaný soubor má neplatné nastavení.');
  const sulBytes = sul ? zB64(sul) : crypto.getRandomValues(new Uint8Array(16));
  if (sulBytes.length < 16) throw new SifraError('Zašifrovaný soubor má neplatné nastavení.');
  const zaklad = await crypto.subtle.importKey('raw', enc.encode(String(heslo).trim().normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sulBytes, iterations: iter }, zaklad,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { key, sul: doB64(sulBytes), iter };
}

async function sifruj(klic, bytes, ucel) {
  const iv = crypto.getRandomValues(new Uint8Array(IV));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(ucel) }, klic.key, bytes);
  return { iv, ct: new Uint8Array(ct) };
}
async function desifruj(klic, iv, ct, ucel) {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(ucel) }, klic.key, ct));
  } catch { throw new SifraError('Heslo nesedí.'); }
}

/* Data: obálka je obyčejný JSON. „ucel“ říká, co v ní je, aby nešlo jednu
   obálku podstrčit místo jiné. */
export async function zasifruj(klic, hodnota, ucel) {
  const { iv, ct } = await sifruj(klic, enc.encode(JSON.stringify(hodnota)), ucel);
  return { typ: TYP, verze: 1, sul: klic.sul, iter: klic.iter, iv: doB64(iv), data: doB64(ct) };
}
export async function rozsifruj(klic, obalka, ucel) {
  if (!jeObalka(obalka)) throw new SifraError('Tohle není zašifrovaný soubor.');
  return JSON.parse(new TextDecoder().decode(await desifruj(klic, zB64(obalka.iv), zB64(obalka.data), ucel)));
}

/* Doklady: hlavička, iv a zašifrovaný obsah za sebou. */
export async function zasifrujSoubor(klic, blob, ucel) {
  const { iv, ct } = await sifruj(klic, new Uint8Array(await blob.arrayBuffer()), ucel);
  return new Blob([HLAVICKA, iv, ct], { type: 'application/octet-stream' });
}
export async function jeSifrovany(blob) {
  const zac = new Uint8Array(await blob.slice(0, HLAVICKA.length).arrayBuffer());
  return zac.length === HLAVICKA.length && HLAVICKA.every((b, i) => b === zac[i]);
}
export async function rozsifrujSoubor(klic, blob, ucel, type = '') {
  const b = new Uint8Array(await blob.arrayBuffer());
  const od = HLAVICKA.length;
  if (!HLAVICKA.every((x, i) => x === b[i])) throw new SifraError('Tohle není zašifrovaný soubor.');
  return new Blob([await desifruj(klic, b.slice(od, od + IV), b.slice(od + IV), ucel)], { type });
}

/* ---------- klíč v počítači ----------
   Tam jsou data na disku tak jako tak, heslo by se zbytečně opisovalo při
   každém spuštění. Uloží se jen nevyvezitelný klíč, ne heslo. */
function db(nazev) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(nazev, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('klic');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function sKlicem(prefix, rezim, prace) {
  const d = await db(`${prefix}-klic`);
  try {
    return await new Promise((resolve, reject) => {
      const tx = d.transaction('klic', rezim);
      const req = prace(tx.objectStore('klic'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally { d.close(); }
}
export const ulozKlic = (prefix, klic) => sKlicem(prefix, 'readwrite', (s) => s.put(klic, 'hlavni'));
export const nactiKlic = (prefix) => sKlicem(prefix, 'readonly', (s) => s.get('hlavni')).then((k) => k || null).catch(() => null);
export const zapomenKlic = (prefix) => sKlicem(prefix, 'readwrite', (s) => s.delete('hlavni')).catch(() => {});
