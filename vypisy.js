/* ============================================================
   Výpisy z banky: Air Bank (CSV) a platební účet Trading 212 (CSV)
   Tady je jen čtení, třídění, zápis a vrácení. Bez vazby na stránku,
   okno je v pohyby.js a testy v app/test/vypisy.test.mjs.
   Soubor se čte v zařízení a nikam neodchází.

   data.vypisy = {
     od        odkdy se platby berou, starší se nechávají být
     zapsane   [{ id platby, den, davka, co, ref, ceka? }]  co už je vyřízené,
               ceka = částka v době zápisu, dokud ji banka nezaúčtovala
     pravidla  [{ id klíč obchodníka nebo účtu, cil }]
     davky     [{ id, at, n, kc, zpet }]  jednotlivá načtení, jdou vrátit
   }
   Všechno, co zápis založí, má id odvozené od čísla platby. Když stejný
   soubor nahraje počítač i telefon, po sloučení je platba jen jednou.
   ============================================================ */
import { srovnejSpolecne, coVyrovna, vyrovnejPlatbou, zrusVyrovnani } from './spolecne.js?v=my8k46ph';


export class VypisError extends Error {}

const DEN = 864e5;
const hal = (x) => Math.round(x * 100) / 100;
export const bez = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const dnu = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DEN);
export const posun = (iso, n) => new Date(Date.parse(iso) + n * DEN).toISOString().slice(0, 10);
// Krátký otisk čísla účtu: na rozeznání stačí a číslo samo se neukládá.
function otisk(s) {
  let a = 0x811c9dc5, b = 0x1000193;
  for (const c of s) { a = Math.imul(a ^ c.charCodeAt(0), 0x01000193); b = Math.imul(b ^ c.charCodeAt(0), 0x85ebca6b); }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

/* ------------------------------------------------------------
   Čtení souborů
   ------------------------------------------------------------ */
export function csv(text, oddelovac) {
  const radky = [];
  let pole = '', radek = [], uvnitr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (uvnitr) {
      if (c !== '"') pole += c;
      else if (text[i + 1] === '"') { pole += '"'; i++; }
      else uvnitr = false;
    } else if (c === '"') uvnitr = true;
    else if (c === oddelovac) { radek.push(pole); pole = ''; }
    else if (c === '\n') { radek.push(pole); radky.push(radek); pole = ''; radek = []; }
    else if (c !== '\r') pole += c;
  }
  if (uvnitr) throw new VypisError('Soubor je useknutý. Stáhni ho znovu.');
  if (pole || radek.length) { radek.push(pole); radky.push(radek); }
  return radky.filter((r) => r.some(Boolean));
}

function naText(buf) {
  const b = new Uint8Array(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^\ufeff/, ''); }
  catch { return new TextDecoder('windows-1250').decode(b); }   // Air Bank
}

function tabulka(text, oddelovac, povinne, odkud) {
  const [hlava, ...radky] = csv(text, oddelovac);
  const kde = new Map((hlava || []).map((k, i) => [k.trim(), i]));
  const chybi = povinne.find((k) => !kde.has(k));
  if (chybi) throw new VypisError(`Ve výpisu ${odkud} chybí sloupec ${chybi}. Banka asi změnila podobu souboru.`);
  return { ma: (k) => kde.has(k), radky: radky.map((r) => (k) => (r[kde.get(k)] ?? '').trim()) };
}

function castka(s, i, odkud) {
  const t = String(s).replace(/[\s\u00a0]/g, '').replace(',', '.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) throw new VypisError(`Ve výpisu ${odkud} nejde přečíst částka na řádku ${i + 2}.`);
  return hal(Number(t));
}

const jmeno = (s) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > 3 && t === t.toUpperCase() && !/\d/.test(t) ? t.toLowerCase().replace(/(^|[\s\-/.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : t;
};

// Známé řetězce: u každé banky se jmenují trochu jinak, tady dostanou jeden klíč.
const RETEZCE = [
  [/\blidl\b/, 'lidl', 'potraviny'], [/\balbert\b/, 'albert', 'potraviny'], [/\bbilla\b/, 'billa', 'potraviny'],
  [/\bkaufland\b/, 'kaufland', 'potraviny'], [/\bpenny\b/, 'penny', 'potraviny'], [/\btesco\b/, 'tesco', 'potraviny'],
  [/\bglobus\b/, 'globus', 'potraviny'], [/\brohlik/, 'rohlik', 'potraviny'], [/\bkosik/, 'kosik', 'potraviny'],
  [/\bcoop\b/, 'coop', 'potraviny'], [/\bzabka\b/, 'zabka', 'potraviny'], [/\bmakro\b/, 'makro', 'potraviny'],
  [/\bshell\b/, 'shell', 'palivo'], [/\bomv\b/, 'omv', 'palivo'], [/\borlen\b|\bbenzina\b/, 'orlen', 'palivo'],
  [/\bmol\b/, 'mol', 'palivo'], [/\beuro ?oil\b/, 'eurooil', 'palivo'], [/\btank ?ono\b/, 'tankono', 'palivo'], [/\brobin oil\b/, 'robinoil', 'palivo'],
  [/\banthropic\b|\bclaude\b/, 'claude', 'claude'], [/\byoutube/, 'youtube', 'youtube'], [/\badobe\b/, 'adobe', 'adobe'],
  [/\bapple\b|\bitunes\b/, 'apple', 'apple'], [/\bfacebk\b|\bfacebook\b|\bmeta\b/, 'meta', 'reklama'],
  [/\btrading ?212\b/, 'trading212', 'prevod'],
];
const DRUHY = {
  potraviny: /potravin|nakup/, palivo: /benz|palivo|nafta|tankov/, claude: /claude/, youtube: /youtube|\byt\b/,
  adobe: /adobe/, apple: /icloud|apple/, reklama: /reklam/, cashback: /cashback|odmen/,
};
const retezec = (t) => RETEZCE.find(([re]) => re.test(t));
function klicObchodu(nazev) {
  const t = bez(nazev).replace(/[^a-z0-9]+/g, ' ').trim();
  const r = retezec(t);
  if (r) return 'k:' + r[1];
  return 'k:' + (t.replace(/\b(s ?r ?o|a ?s|spol|cz|\w*\d\w*)\b/g, ' ').replace(/\s+/g, ' ').trim() || t);
}

const den212 = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Prague', year: 'numeric', month: '2-digit', day: '2-digit' });

/* Pohyb: { id, driv, zdroj, den, kc (minus = odešlo), kdo, klic, typ, vs, text, ucet, ceka, hned, info }
   Platba kartou má v Air Bank jiné referenční číslo, než ji banka zaúčtuje, a jiné potom.
   Stejný zůstává čas zadání na vteřinu (ověřeno na dvou výpisech 27. 12. 2026), proto je
   číslo platby z něj a `driv` je to referenční, pod kterým jsou zapsané starší platby. */
function ctiAirBank(text) {
  const odkud = 'z Air Bank';
  const t = tabulka(text, ';', ['Datum provedení', 'Směr úhrady', 'Typ úhrady', 'Měna účtu', 'Částka v měně účtu', 'Název protistrany', 'Číslo účtu protistrany', 'Referenční číslo', 'Zaúčtováno'], odkud);
  const casy = new Map();
  const zadano = (r) => (/^platba kartou$/i.test(r('Typ úhrady')) && r('Směr úhrady') === 'Odchozí' && r('Datum a čas zadání').match(/^\d{1,2}[/.]\s?\d{1,2}[/.]\s?\d{4} \d{1,2}:\d{2}:\d{2}$/) ? r('Datum a čas zadání').split(/\D+/).map((x) => x.padStart(2, '0')).join('') : '');
  for (const r of t.radky) { const c = zadano(r); if (c) casy.set(c, (casy.get(c) || 0) + 1); }
  return t.radky.map((r, i) => {
    const m = r('Datum provedení').match(/^(\d{1,2})[/.]\s?(\d{1,2})[/.]\s?(\d{4})/);
    if (!m || !r('Referenční číslo')) throw new VypisError(`Ve výpisu ${odkud} nejde přečíst řádek ${i + 2}.`);
    if (r('Měna účtu') !== 'CZK') throw new VypisError('Umím jen korunový účet Air Bank.');
    const kc = castka(r('Částka v měně účtu'), i, odkud);
    if ((r('Směr úhrady') === 'Odchozí') !== kc < 0 && kc) throw new VypisError(`Ve výpisu ${odkud} nesedí směr platby na řádku ${i + 2}.`);
    const typ = r('Typ úhrady'), ucet = r('Číslo účtu protistrany').replace(/\s/g, '');
    const karta = /kartou|vrácení peněz/i.test(typ);
    const kdo = jmeno(r('Název protistrany') || (karta && r('Obchodní místo')) || typ);
    const popis = bez([kdo, r('Název účtu protistrany'), r('Obchodní místo'), r('Poznámka pro mne'), r('Zpráva pro příjemce'), r('Poznámka k úhradě'), r('Pojmenování příkazu')].join(' '));
    // Dvě platby ve stejné vteřině by se podle času nerozeznaly, ty zůstanou u referenčního čísla.
    const cas = zadano(r), hned = !!cas && casy.get(cas) === 1, driv = 'air-' + r('Referenční číslo');
    return {
      id: hned ? 'air-k' + cas : driv, driv, hned, zdroj: 'air', den: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, kc, kdo, typ,
      klic: karta ? klicObchodu(kdo) : ucet ? `u:${kc < 0 ? 'z' : 'do'}:${otisk(ucet)}` : `t:${bez(typ)}${/rozlozeni platby/.test(popis) && /splatk/.test(bez(typ)) ? ' rozlozeni' : ''}`,
      ucet: ucet ? otisk(ucet) : '', obalka: r('Cílová obálka') || r('Zdrojová obálka'), vs: r('Variabilní symbol').replace(/^0+/, ''), ceka: r('Zaúčtováno') !== 'Ano',
      text: popis,
    };
  });
}

const TYPY212 = [
  [/^card (debit|credit|refund)/i, 'karta'], [/cashback/i, 'cashback'], [/^interest/i, 'urok'], [/^(deposit|withdrawal)/i, 'prevod'],
  [/^(market|limit|stop)/i, 'akcie'], [/dividend/i, 'dividenda'],
];
const NAZVY212 = { cashback: 'Vrácené drobné z karty', urok: 'Úrok z volných peněz', prevod: 'Vklad nebo výběr z Trading 212', akcie: 'Nákup nebo prodej akcií', dividenda: 'Dividenda' };
function ctiTrading212(text) {
  const odkud = 'z Trading 212';
  const t = tabulka(text, ',', ['Action', 'ID', 'Total', 'Currency (Total)'], odkud);
  const cas = ['Time (UTC)', 'Time'].find(t.ma);
  if (!cas) throw new VypisError(`Ve výpisu ${odkud} chybí sloupec Time.`);
  return t.radky.map((r, i) => {
    const druh = TYPY212.find(([re]) => re.test(r('Action')))?.[1] || 'jine';
    const kdy = r(cas).replace(' ', 'T');
    const kdyMs = Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(kdy) ? kdy : kdy + 'Z');
    if (!r('ID') || !Number.isFinite(kdyMs)) throw new VypisError(`Ve výpisu ${odkud} nejde přečíst řádek ${i + 2}.`);
    if (r('Currency (Total)') !== 'CZK' && ['karta', 'prevod'].includes(druh)) throw new VypisError('Umím jen korunový účet Trading 212.');
    const kdo = druh === 'karta' ? jmeno(r('Merchant name')) : NAZVY212[druh] || r('Action');
    return {
      id: 't212-' + r('ID'), zdroj: 't212', den: den212.format(kdyMs), kc: castka(r('Total'), i, odkud), kdo: kdo || 'Platba kartou', typ: r('Action'), druh,
      klic: druh === 'karta' ? (kdo ? klicObchodu(kdo) : 'k:?') : `t2:${druh}`, ucet: '', vs: '', ceka: false, text: bez(kdo), bezObchodu: druh === 'karta' && !kdo,
    };
  });
}

/* Pozná, od koho soubor je. Vrátí { zdroj, pohyby, od, do }. */
export function ctiVypis(buf) {
  const text = naText(buf);
  const hlava = text.slice(0, text.indexOf('\n') + 1 || undefined);
  let zdroj, pohyby;
  if (/Datum proveden/.test(hlava) && hlava.includes(';')) { zdroj = 'air'; pohyby = ctiAirBank(text); }
  else if (/\bAction\b/.test(hlava) && /\bTotal\b/.test(hlava)) { zdroj = 't212'; pohyby = ctiTrading212(text); }
  else throw new VypisError('Tohle není výpis z Air Bank ani z Trading 212. Potřebuju soubor CSV.');
  if (!pohyby.length) throw new VypisError('Ve výpisu není žádná platba.');
  const dny = pohyby.map((p) => p.den).sort();
  return { zdroj, pohyby, od: dny[0], do: dny[dny.length - 1] };
}

/* ------------------------------------------------------------
   Rozpočet očima výpisu
   ------------------------------------------------------------ */
export function vypisyDat(data) {
  const v = data.vypisy && typeof data.vypisy === 'object' && !Array.isArray(data.vypisy) ? data.vypisy : {};
  for (const k of ['zapsane', 'pravidla', 'davky']) if (!Array.isArray(v[k])) v[k] = [];
  if (v.od === undefined) v.od = null;
  return v;
}

const obdobiDne = (data, den) => data.periods.find((p) => p.from <= den && den < p.to) || null;
/* Do kterých období platba může patřit. Nájem nebo spoření na další měsíc
   odchází i pár dní předem, proto i to následující. */
function obdobiPlatby(data, den) {
  const ted = obdobiDne(data, den);
  const dalsi = data.periods.find((p) => p.from > den && dnu(p.from, den) <= 7);
  return [ted, dalsi].filter(Boolean);
}
const polozkyObdobi = (p) => p.blocks.flatMap((b) => b.items.map((it) => ({ p, b, it })));
const odecet = (it) => (it.adjust || []).reduce((s, a) => s + (a.amount || 0), 0);   // odečet z nájmu za společné nákupy
const castkaPolozky = (it) => hal((it.actual ?? it.plan ?? 0) + odecet(it));
const jeSporeni = (b) => (b.kind ? b.kind === 'sporeni' : /spor|invest|rezerv|akci/.test(bez(b.name)));
const stejne = (a, b) => bez(a).trim() === bez(b).trim();

function najdiPolozku(p, cil) {
  const v = polozkyObdobi(p).filter(({ it }) => !it.link && stejne(it.label, cil.l));
  return v.find(({ b }) => stejne(b.name, cil.b)) || v[0] || null;
}

export const cilText = (c) => (c ? JSON.stringify([c.t, c.b || '', c.l || '']) : '');
export function cilZTextu(s) {
  if (!s) return null;
  const [t, b, l] = JSON.parse(s);
  return { t, ...(b ? { b } : {}), ...(l ? { l } : {}) };
}

const STOP = new Set(['sporeni', 'splatka', 'pojisteni', 'platba', 'auta', 'auto', 'osobni', 'utrata', 'jidlo', 'prijmy', 'sluzby', 'premium', 'web', 'internet', 'tarif', 'bank', 'airbank', 'air', 'pro', 'nakup', 'zbytek', 'plus', 'karta']);
const slova = (l) => bez(l).split(/[^a-z0-9]+/).filter((w) => (w.length >= 4 || /[a-z]\d/.test(w)) && !STOP.has(w));

/* Kam platba nejspíš patří, dokud se to nenaučím: podle druhu obchodu
   nebo podle slova, které je v názvu položky i v platbě. */
function odhad(data, r, prijem) {
  const kde = obdobiPlatby(data, r.den);
  for (const p of kde) {
    const vsechny = prijem ? p.income.filter((it) => !it.link).map((it) => ({ p, it })) : polozkyObdobi(p).filter((x) => !x.it.link);
    const cil = (x) => (prijem ? { t: 'prijem', l: x.it.label.trim() } : { t: 'polozka', b: x.b.name, l: x.it.label.trim() });
    const rozlozena = r.klic.endsWith(' rozlozeni') && vsechny.find((x) => /rozloz/.test(bez(x.it.label)));   // splátka karty, ne půjčky na auto
    if (rozlozena) return cil(rozlozena);
    if (r.klic.endsWith(' rozlozeni')) continue;
    const druh = /^odměn/i.test(r.typ) ? 'cashback' : retezec(r.text.replace(/[^a-z0-9]+/g, ' '))?.[2];
    const podleDruhu = DRUHY[druh] && vsechny.filter((x) => DRUHY[druh].test(bez(x.it.label)));
    if (podleDruhu?.length) return cil(podleDruhu[0]);
    const body = vsechny.map((x) => [slova(x.it.label).filter((w) => new RegExp(`(^|[^a-z0-9])${w}`).test(r.text)).length, x]).filter(([n]) => n).sort((a, b) => b[0] - a[0]);
    if (body.length && (body.length === 1 || body[0][0] > body[1][0])) return cil(body[0][1]);
  }
  return null;
}

/* ------------------------------------------------------------
   Třídění
   Každá platba skončí právě na jednom místě, takže se dá spočítat,
   že součty sedí na soubor.
   ------------------------------------------------------------ */
const DUVODY = {
  urok: 'Úroky, počítají je Investice', cashback: 'Vrácené drobné z karty', akcie: 'Nákupy a prodeje akcií', dividenda: 'Dividendy, počítají je Investice',
  prevod: 'Převody mezi tvými účty', pujcka: 'Půjčené peníze nejsou příjem', jine: 'Druh pohybu, který neznám', preskoc: 'Nezapisuju, tak jsi to nastavil',
  spolecne: 'Vyrovnání od lidí ze Společných',
};

/* Převody na Trading 212 a zpátky: ke každému vkladu ve výpisu Trading 212
   patří platba v Air Bank. Účet, u kterého se to potvrdí aspoň dvakrát, je můj. */
function mojeUcty(pohyby) {
  const ucty = new Set(), radky = new Set();
  for (const r of pohyby) if (r.zdroj === 'air' && /drobné spoření/i.test(r.typ) && r.ucet) ucty.add(r.ucet);
  const air = pohyby.filter((r) => r.zdroj === 'air' && !r.ceka);
  for (const r of air) if (/\btrading ?212\b/.test(r.text) && !/drobné spoření/i.test(r.typ)) { if (r.ucet) ucty.add(r.ucet); else radky.add(r.id); }
  const shody = new Map();
  for (const v of pohyby.filter((r) => r.zdroj === 't212' && r.druh === 'prevod')) {
    for (const u of new Set(air.filter((r) => r.ucet && Math.abs(r.kc + v.kc) < 0.005 && Math.abs(dnu(r.den, v.den)) <= 3).map((r) => r.ucet))) shody.set(u, (shody.get(u) || 0) + 1);
  }
  for (const [u, n] of shody) {
    const vsech = air.filter((r) => r.ucet === u).length;
    if (n >= 2 && n >= vsech * 0.6) ucty.add(u);
  }
  return { ucty, radky };
}

/* Ručně zapsané: útraty z balíčků, zaplacené položky a příjmy v Podnikání,
   které ještě k žádné platbě nepatří. */
function rucniZapisy(data, hotoveRef) {
  const spolecne = new Map((data.shared?.entries || []).map((e) => [e.id, e]));
  const out = [];
  for (const p of data.periods) {
    for (const { b, it } of polozkyObdobi(p)) {
      if (it.link) continue;
      const kam = { p: p.id, it: it.id, label: (it.label || '').trim(), blok: b.name, obdobi: p.name };
      if (it.split) {
        for (const s of it.spends || []) {
          if (String(s.id).startsWith('v-') || hotoveRef.has(s.id)) continue;
          const e = s.sharedId && spolecne.get(s.sharedId);
          out.push({ ...kam, ref: s.id, druh: 'utrata', kc: e ? e.amount : s.amount, den: s.date || p.from, spolecne: !!e });
        }
      } else if (it.paid && !hotoveRef.has(it.id) && castkaPolozky(it) > 0) {
        out.push({ ...kam, ref: it.id, druh: 'platba', kc: castkaPolozky(it), den: it.paidAt || p.from });
      }
    }
  }
  return out;
}

const bliz = (r, z, kcMax, dniMax) => Math.abs(Math.abs(r.kc) - z.kc) <= kcMax + 1e-9 && Math.abs(dnu(r.den, z.den)) <= dniMax;

/* Ručně se píše 1 600 místo 1 597,60. Uznávám jen zaokrouhlení nahoru na desítky,
   nejvýš o 5 Kč, do jednoho dne a u částek od stovky. */
const zaokrouhleno = (r, z) => z.druh === 'utrata' && z.kc >= 100 && z.kc % 10 === 0 && z.kc > Math.abs(r.kc) && bliz(r, z, 5, 1);

function najdiUtratu(data, ref) {
  for (const p of data.periods) for (const { it } of polozkyObdobi(p)) {
    const s = it.split && (it.spends || []).find((x) => x.id === ref);
    if (s) return { p, it, s };
  }
  return null;
}
/* Sám opravím jen útratu, kterou zapsal výpis a člověk ji od té doby nezměnil. */
function lzeOpravit(data, z) {
  const u = z.co === 'utrata' && najdiUtratu(data, z.ref);
  return !!u && !u.s.sharedId && Math.abs(u.s.amount + z.ceka) < 0.005;
}

/* Hlavní krok. Nic nemění, jen navrhne.
   Vrací { skupiny, ceka, stare, zname, kontrola, rucni, opravy, zmizele }.
   opravy = banka zaúčtovala jinou částku, zmizele = zapsaná platba už ve výpisu není.
   Skupina = jeden obchodník nebo účet: { klic, kdo, prijem, cil, jak, duvod, radky }.
   Řádek má navíc: par (ruční zápis), faktura, varovani, vybrano. */
export function priprav({ pohyby, data, od }) {
  const v = vypisyDat(data);
  const hotove = new Map(v.zapsane.map((z) => [z.id, z]));
  const hotoveRef = new Set(v.zapsane.map((z) => z.ref).filter(Boolean));
  const pravidla = new Map(v.pravidla.map((p) => [p.id, p]));
  const { ucty, radky: prevodRadky } = mojeUcty(pohyby);
  const lide = (data.shared?.people || []).filter((x) => !x.me).map((x) => bez(x.name).trim()).filter((x) => x.length > 2);

  const unikatni = [...new Map(pohyby.map((r) => [r.id, { ...r }])).values()];
  const zaznam = (r) => hotove.get(r.id) || hotove.get(r.driv);
  const zname = unikatni.filter(zaznam);
  const zbytek = unikatni.filter((r) => !zaznam(r));
  const stare = zbytek.filter((r) => od && r.den < od);
  const nove = zbytek.filter((r) => !(od && r.den < od));
  const ceka = nove.filter((r) => r.ceka && !r.hned);
  const resit = nove.filter((r) => !r.ceka || r.hned);

  // Platby zapsané dřív, než je banka zaúčtovala.
  const opravy = zname.filter((r) => !r.ceka).map((r) => ({ r, z: zaznam(r) })).filter(({ r, z }) => z.ceka !== undefined && Math.abs(z.ceka - r.kc) > 0.004)
    .map(({ r, z }) => ({ id: z.id, kdo: r.kdo, den: r.den, z: z.ceka, na: r.kc, sam: lzeOpravit(data, z) }));
  const dnyAir = unikatni.filter((r) => r.zdroj === 'air').map((r) => r.den).sort(), vSouboru = new Set(zname.map((r) => zaznam(r).id));
  const zmizele = v.zapsane.filter((z) => z.ceka !== undefined && !vSouboru.has(z.id) && dnyAir[0] < z.den && z.den < dnyAir[dnyAir.length - 1])
    .map((z) => ({ id: z.id, den: z.den, kc: z.ceka, kdo: najdiUtratu(data, z.ref)?.s.kde || '' }));

  const auto = (r) => {
    if (r.zdroj === 't212') return r.druh === 'karta' ? null : r.druh;
    if (/^drobné spoření/i.test(r.typ) || ucty.has(r.ucet) || prevodRadky.has(r.id)) return 'prevod';
    if (/^načerpání půjčky/i.test(r.typ)) return 'pujcka';
    if (r.kc > 0 && r.ucet && r.text.split(/[^a-z0-9]+/).some((x) => lide.includes(x))) return 'spolecne';
    return null;
  };

  const skupiny = new Map();
  for (const r of resit) {
    const prijem = r.kc > 0 && !/^k:/.test(r.klic);
    let s = skupiny.get(r.klic);
    if (!s) {
      const pravidlo = pravidla.get(r.klic);
      const a = auto(r);
      s = { klic: r.klic, kdo: r.kdo, prijem, radky: [], cil: null, jak: null, duvod: null };
      if (pravidlo) {
        s.cil = pravidlo.cil; s.jak = 'pravidlo'; s.odvozeno = !!pravidlo.odhad;
        if (['preskoc', 'prevod'].includes(s.cil.t)) s.duvod = DUVODY[s.cil.t];
        else if (s.odvozeno) s.duvod = 'Odvodil jsem to z minulého načtení, podívej se, jestli to sedí';
      }
      else if (a) { s.cil = { t: a === 'prevod' ? 'prevod' : 'preskoc' }; s.jak = 'auto'; s.duvod = DUVODY[a]; }
      else { s.cil = odhad(data, r, prijem); s.jak = s.cil ? 'odhad' : null; }
      skupiny.set(r.klic, s);
    } else if (!s.cil) { s.cil = odhad(data, r, prijem); s.jak = s.cil ? 'odhad' : null; }
    s.radky.push(r);
  }

  // Párování s ručními zápisy: nejlepší dvojice napřed, každý zápis jen jednou.
  const rucni = rucniZapisy(data, hotoveRef);
  const dvojice = [];
  for (const s of skupiny.values()) {
    const moje = s.cil?.t === 'prevod', preskoc = s.cil?.t === 'preskoc';
    if (preskoc) continue;
    for (const r of s.radky) {
      if (r.kc >= 0) continue;
      for (const z of rucni) {
        if (!bliz(r, z, 1, z.druh === 'platba' ? 4 : 3) && !zaokrouhleno(r, z)) continue;
        // Převod na vlastní účet smí patřit jen ke spoření.
        if (moje) { const p = data.periods.find((x) => x.id === z.p); if (!jeSporeni(p.blocks.find((b) => b.name === z.blok))) continue; }
        const sediLabel = s.cil?.t === 'polozka' && stejne(s.cil.l, z.label);
        dvojice.push({ r, z, sediLabel, cena: Math.abs(dnu(r.den, z.den)) + 2 * Math.abs(-r.kc - z.kc) - (sediLabel ? 4 : 0) });
      }
    }
  }
  dvojice.sort((a, b) => a.cena - b.cena || a.r.id.localeCompare(b.r.id));
  const pocet = (f) => dvojice.reduce((m, d) => m.set(f(d), (m.get(f(d)) || 0) + 1), new Map());
  const naRadek = pocet((d) => d.r.id), naZapis = pocet((d) => d.z.ref);
  const pouzite = new Set();
  for (const d of dvojice) {
    if (d.r.par || pouzite.has(d.z.ref)) continue;
    d.r.par = { ...d.z, jiste: d.sediLabel || (naRadek.get(d.r.id) === 1 && naZapis.get(d.z.ref) === 1) };
    pouzite.add(d.z.ref);
  }
  const volne = rucni.filter((z) => !pouzite.has(z.ref));

  // Kam jsem obchodníka zapisoval ručně, tam patří i jeho další platby.
  for (const s of skupiny.values()) {
    const pary = s.cil ? [] : s.radky.filter((r) => r.par?.jiste).map((r) => r.par);
    if (pary.length && pary.every((z) => stejne(z.label, pary[0].label))) { s.cil = { t: 'polozka', b: pary[0].blok, l: pary[0].label }; s.jak = 'odhad'; }
  }

  // Focení: zaplacená faktura, nebo příjem, který už v Podnikání je.
  const firma = data.business;
  if (firma?.settings?.start) {
    const prijmy = (firma.income || []).filter((e) => e.amount > 0 && !String(e.id).startsWith('vi-') && !hotoveRef.has(e.id));
    const vzate = new Set();
    for (const s of skupiny.values()) {
      if (!s.prijem || ['prevod', 'preskoc', 'vraceni'].includes(s.cil?.t)) continue;
      for (const r of s.radky) {
        const cislo = (e) => String(e.invoiceNo || '').replace(/\D/g, '').replace(/^0+/, '');
        const volny = (e) => !vzate.has(e.id) && Math.abs(e.amount - r.kc) <= 1;
        const e = prijmy.find((x) => !x.date && r.vs && cislo(x) === r.vs && volny(x)) || prijmy.find((x) => x.date && volny(x) && Math.abs(dnu(x.date, r.den)) <= 5) || prijmy.find((x) => !x.date && volny(x));
        if (!e) continue;
        vzate.add(e.id);
        r.faktura = { id: e.id, zaplacena: !!e.date, label: e.label || e.client || 'Příjem', jiste: !!e.date || cislo(e) === r.vs };
      }
    }
  }

  // Bez pravidla: položka se stejnou částkou, když je jen jedna.
  for (const s of skupiny.values()) {
    if (s.cil && s.cil.t !== 'prevod') continue;
    const r = s.radky[0], moje = s.cil?.t === 'prevod';
    if (r.par || r.faktura || (r.zdroj === 't212' && r.druh !== 'karta') || (moje && s.prijem)) continue;
    const stejna = new Map();
    for (const p of obdobiPlatby(data, r.den)) {
      if (s.prijem) { for (const it of p.income) if (!it.link && Math.abs((it.plan || 0) - r.kc) <= 1) stejna.set(bez(it.label), { t: 'prijem', l: it.label.trim() }); }
      else for (const { b, it } of polozkyObdobi(p)) if (!it.link && !it.split && !it.paid && Math.abs((it.plan || 0) + r.kc) <= 1 && (!moje || jeSporeni(b))) stejna.set(bez(it.label), { t: 'polozka', b: b.name, l: it.label.trim() });
    }
    if (stejna.size === 1 && !(moje && s.radky.length > 1)) { s.cil = [...stejna.values()][0]; s.jak = 'castka'; s.duvod = null; }
    else if (!s.cil && s.prijem && firma?.settings?.start && r.ucet && r.den >= firma.settings.start) { s.cil = null; s.tip = 'biz'; }
  }

  const stav = { skupiny: [...skupiny.values()], ceka, stare, zname, rucni: volne, opravy, zmizele };
  for (const s of stav.skupiny) prepocti(data, stav, s);
  stav.kontrola = kontrola(unikatni, stav);
  return stav;
}

/* Znovu projde řádky skupiny, třeba když člověk vybere jiný cíl. */
export function prepocti(data, stav, s) {
  // Dvě platby od jednoho člověka nesmí vyrovnat stejný nákup. Berou se od nejstarší.
  s.vzate = new Set();
  if (s.cil?.t === 'vraceni') s.radky.sort((a, b) => a.den.localeCompare(b.den));
  for (const r of s.radky) {
    r.varovani = null;
    r.krok = rozhodni(data, s, r);
    r.vybrano = !!r.krok && !r.krok.chyba && s.jak !== 'castka';
    if (r.krok?.chyba) { r.varovani = r.krok.chyba; continue; }
    if (!r.krok) continue;
    if (r.krok.o === 'par' && !r.par.jiste && s.jak !== 'clovek') { r.vybrano = false; r.varovani = 'Možná je to jiná platba za stejnou částku.'; }
    if (s.jak === 'castka' && r.krok.o !== 'par') r.varovani = 'Odhad jen podle částky. Zaškrtni, jestli sedí.';
    if (r.krok.o === 'vraceni' && r.krok.navic > 1) { r.vybrano = false; r.varovani = `Přišlo o ${kcText(r.krok.navic)} víc, než dluží. Přebytek se nikam nezapíše.`; }
    if (r.krok.o === 'vraceni' && r.krok.rozdil > r.kc / 2) { r.vybrano = false; r.varovani = 'Přišlo o dost míň, než dluží. Když zaškrtneš, nákup se uzavře a zbytek zůstane tobě.'; }
    if (r.krok.o === 'faktura' && !r.faktura.jiste) { r.vybrano = false; r.varovani = 'Částka sedí na nezaplacenou fakturu. Potvrď, že je to ona.'; }
    if (r.krok.o === 'platba' && r.krok.jina) r.varovani = r.krok.jina === 'den' ? 'Položka je odškrtnutá v jiný den. Zkontroluj, že je to ona.' : 'Částka se od plánu dost liší.';
    if (r.krok.o === 'platba' && r.krok.jina && s.jak !== 'clovek') r.vybrano = false;
    if (r.krok.o === 'utrata' || r.krok.o === 'spolecne') {
      // Ruční zápis poblízku, který může tuhle platbu už obsahovat (třeba součet dvou nákupů).
      const z = stav.rucni.find((x) => x.druh === 'utrata' && x.it === r.krok.it && Math.abs(dnu(x.den, r.den)) <= 5 && x.kc >= -r.kc - 5);
      if (z) { r.vybrano = false; r.varovani = 'rucni'; r.podezrely = z; }
    }
  }
  return s;
}

const kcText = (n) => n.toLocaleString('cs-CZ', { maximumFractionDigits: 2 }) + ' Kč';
/* Peníze za společný nákup: vyrovnají, co člověk dluží. Není to příjem. */
function rozhodniVraceni(data, s, r) {
  const kdo = data.shared?.people.find((x) => x.id === s.cil.b);
  if (!kdo) return { chyba: 'Tenhle člověk už ve Společných není.' };
  if (r.kc <= 0) return { chyba: 'Vyrovnat dluh může jen příchozí platba.' };
  const co = coVyrovna(data, kdo.id, r.kc, { popis: s.cil.l, den: r.den, bez: s.vzate });
  if (co.nakupy.length) {
    co.nakupy.forEach((e) => s.vzate.add(e.id));
    return { o: 'vraceni', pid: kdo.id, kdo: kdo.name, nakupy: co.nakupy.map((e) => e.id), popis: co.nakupy.map((e) => e.label).join(', '), rozdil: co.rozdil, navic: co.navic };
  }
  // Odškrtnuté ručně dřív, než platba došla přes výpis: jen si ji poznamenám.
  const hotove = new Set(vypisyDat(data).zapsane.map((z) => z.ref));
  const rucne = (data.shared.entries || []).filter((e) => e.settled?.[kdo.id] === 'ruka' && !s.vzate.has(e.id) && !hotove.has(`${e.id}:${kdo.id}`) && e.date <= r.den && dnu(e.date, r.den) >= -45
    && (!s.cil.l || stejne(e.label, s.cil.l)) && Math.abs((e.shares[kdo.id] || 0) - r.kc) <= r.kc / 2).sort((a, b) => b.date.localeCompare(a.date))[0];
  if (rucne) { s.vzate.add(rucne.id); return { o: 'vraceno', kdo: kdo.name, popis: rucne.label, ref: `${rucne.id}:${kdo.id}` }; }
  return { chyba: `${kdo.name} ti teď za tohle nic nedluží. Nezapisuju to, zeptám se příště.` };
}

function rozhodni(data, s, r) {
  if (r.par && !r.jinak) return { o: 'par' };
  if (r.faktura && !r.jinak) return { o: 'faktura' };
  const c = s.cil;
  if (!c || c.t === 'preskoc' || c.t === 'prevod') return null;
  if (c.t === 'vraceni') return rozhodniVraceni(data, s, r);
  const obdobi = obdobiPlatby(data, r.den);
  const ted = obdobiDne(data, r.den);
  if (c.t === 'biz') {
    if (r.kc <= 0) return { chyba: 'Do příjmů z focení jde jen příchozí platba.' };
    if (r.den < data.business.settings.start) return { chyba: 'Platba je z doby před začátkem živnosti.' };
    return { o: 'biz' };
  }
  if (!obdobi.length) return { chyba: 'Na tenhle den nemáš založené období.' };
  if (c.t === 'prijem') {
    const kde = [...obdobi].reverse().map((p) => ({ p, it: p.income.find((it) => !it.link && stejne(it.label, c.l)) })).filter((x) => x.it);
    const x = kde.find((y) => y.it.actual == null) || kde[0];
    return x ? { o: 'prijem', p: x.p.id, it: x.it.id, obdobi: x.p.name } : { chyba: `V období není příjem ${c.l}.` };
  }
  if (c.t === 'novyprijem') return ted ? { o: 'novyprijem', p: ted.id, obdobi: ted.name } : { chyba: 'Na tenhle den nemáš založené období.' };
  if (c.t === 'nova') {
    const b = ted?.blocks.find((x) => stejne(x.name, c.b));
    if (!b) return { chyba: ted ? `V období ${ted.name} není kategorie ${c.b}.` : 'Na tenhle den nemáš založené období.' };
    if (r.kc > 0) return { chyba: 'Vrácené peníze přiřaď k položce, kde byl nákup.' };
    return { o: 'nova', p: ted.id, b: b.id, obdobi: ted.name };
  }
  // Položka: balíček dostane útratu, ostatní se odškrtnou.
  const kde = obdobi.map((p) => najdiPolozku(p, c)).filter(Boolean);
  if (!kde.length) return { chyba: `V období ${obdobi[0].name} není položka ${c.l}.` };
  const balicek = kde.find((x) => x.it.split && x.p === ted);
  if (balicek) return { o: balicek.it.sharedDefault && !s.sam && r.kc < 0 ? 'spolecne' : 'utrata', p: balicek.p.id, it: balicek.it.id, obdobi: balicek.p.name };
  if (r.kc > 0) return { chyba: 'Vrácené peníze jdou zapsat jen do balíčku.' };
  const kc = -r.kc;
  const rady = kde.filter((x) => !x.it.split);
  if (!rady.length) return { chyba: `V období ${ted ? ted.name : obdobi[0].name} není položka ${c.l}.` };
  const hotovo = new Set(vypisyDat(data).zapsane.map((z) => z.ref));
  const x = rady.find(({ it }) => it.paid && !hotovo.has(it.id) && it.paidAt && Math.abs(dnu(it.paidAt, r.den)) <= 4) || rady.find(({ it }) => !it.paid) || rady[0];
  const plan = x.it.plan || 0;
  const jina = x.it.paid && !hotovo.has(x.it.id) && !x.it.paidAuto && x.it.paidAt && Math.abs(dnu(x.it.paidAt, r.den)) > 4 ? 'den'
    : plan > 0 && Math.abs(kc - castkaPolozky(x.it)) > Math.max(plan * 0.3, 50) ? 'castka' : null;
  return { o: 'platba', p: x.p.id, it: x.it.id, obdobi: x.p.name, jina };
}

/* Součty podle místa, kde platba skončila. Musí dát přesně soubor. */
export function kontrola(pohyby, stav) {
  const soucet = (l) => hal(l.reduce((s, r) => s + r.kc, 0));
  const casti = { zapsat: [], parovat: [], nerozhodnuto: [], nezapisuje: [], ceka: stav.ceka, stare: stav.stare, zname: stav.zname };
  for (const s of stav.skupiny) for (const r of s.radky) casti[r.vybrano ? (['par', 'vraceno'].includes(r.krok.o) || (r.krok.o === 'faktura' && r.faktura.zaplacena) ? 'parovat' : 'zapsat') : !r.krok && s.cil ? 'nezapisuje' : 'nerozhodnuto'].push(r);
  const out = Object.fromEntries(Object.entries(casti).map(([k, l]) => [k, { n: l.length, kc: soucet(l) }]));
  const n = Object.values(out).reduce((s, x) => s + x.n, 0), kc = hal(Object.values(out).reduce((s, x) => s + x.kc, 0));
  return { ...out, n, kc, sedi: n === pohyby.length && Math.abs(kc - soucet(pohyby)) < 0.005 };
}

/* ------------------------------------------------------------
   Zápis a vrácení
   ------------------------------------------------------------ */
const POLE = ['paid', 'paidAt', 'paidAuto', 'autoSkip', 'actual'];
const vyber = (o, pole) => Object.fromEntries(pole.map((k) => [k, o[k] === undefined ? null : o[k]]));
const vrat = (o, pred) => { for (const [k, x] of Object.entries(pred)) { if (x === null && k !== 'actual' && k !== 'date') delete o[k]; else o[k] = x; } };
const shodne = (a, b) => Object.keys(a).every((k) => (a[k] ?? null) === (b[k] ?? null));
const najdiIt = (data, pid, iid) => {
  const p = data.periods.find((x) => x.id === pid);
  const b = p?.blocks.find((x) => x.items.some((it) => it.id === iid));
  return { p, b, it: b?.items.find((it) => it.id === iid) || p?.income.find((it) => it.id === iid) };
};
const soucetUtrat = (it) => hal((it.spends || []).reduce((s, x) => s + (x.amount || 0), 0));
function srovnej(it) {
  it.actual = it.spends?.length ? soucetUtrat(it) : null;
  if (it.zVypisu) it.plan = Math.max(0, soucetUtrat(it));   // položka založená z výpisu nemá vlastní plán
}

/* Zapíše vybrané řádky. podily(kc, lidé, plátce) dělí společný nákup.
   Vrací { n, kc, davka }. */
export function zapis(data, stav, { davka, at, od, podily, kategorie = () => 'foceni' }) {
  const v = vypisyDat(data);
  data.vypisy = v;
  const zpet = [];
  const uz = new Set(v.zapsane.map((z) => z.id));
  let n = 0, kc = 0;
  const hotovo = (r, co, ref) => { v.zapsane.push({ id: r.id, den: r.den, davka, co, ...(ref ? { ref } : {}), ...(r.ceka ? { ceka: r.kc } : {}) }); uz.add(r.id); n++; kc = hal(kc + r.kc); };
  // Změna polí u existující položky: pamatuju si stav před i po, ať vrácení nepřepíše pozdější ruční úpravu.
  const zmen = (kde, o, pole, fn) => {
    const pred = vyber(o, pole);
    fn();
    zpet.push({ o: 'pole', ...kde, pred, po: vyber(o, pole) });
  };

  const uloz = (id, nove) => {
    const i = v.pravidla.findIndex((p) => p.id === id), stare = v.pravidla[i];
    if (stare && cilText(stare.cil) === cilText(nove.cil) && !!stare.odhad === !!nove.odhad) return;
    zpet.push({ o: 'pravidlo', id, pred: stare || null });
    if (stare) v.pravidla[i] = nove; else v.pravidla.push(nove);
  };

  for (const s of stav.skupiny) {
    for (const r of s.radky) {
      if (uz.has(r.id)) continue;
      if (!r.vybrano || !r.krok || r.krok.chyba) continue;
      const k = r.krok, abs = hal(Math.abs(r.kc));
      if (k.o === 'par') {
        if (r.par.druh === 'platba') {
          const { it } = najdiIt(data, r.par.p, r.par.it);
          if (it && (it.paidAuto || castkaPolozky(it) !== abs)) zmen({ p: r.par.p, it: it.id }, it, POLE, () => { it.actual = hal(abs - odecet(it)); if (it.paidAuto) { it.paidAt = r.den; delete it.paidAuto; } });
        }
        hotovo(r, 'par', r.par.ref);
      } else if (k.o === 'faktura') {
        const e = data.business.income.find((x) => x.id === r.faktura.id);
        if (e && !e.date) zmen({ biz: e.id }, e, ['date', 'method'], () => { e.date = r.den; e.method = 'ucet'; });
        hotovo(r, 'faktura', r.faktura.id);
      } else if (k.o === 'vraceno') {
        hotovo(r, 'vraceni', k.ref);
      } else if (k.o === 'vraceni') {
        const nakupy = k.nakupy.map((id) => data.shared.entries.find((e) => e.id === id)).filter((e) => e && !e.settled?.[k.pid]);
        if (nakupy.length !== k.nakupy.length) continue;   // mezitím vyrovnané jinak
        const id = 'vz-' + r.id;
        vyrovnejPlatbou(data, { id, den: r.den, pid: k.pid, kc: abs, nakupy, rozdil: k.rozdil });
        zpet.push({ o: 'vraceni', id });
        hotovo(r, 'vraceni', id);
      } else if (k.o === 'biz') {
        const id = 'vi-' + r.id;
        if (!data.business.income.some((x) => x.id === id)) {
          data.business.income.push({ id, created: at, date: r.den, amount: abs, label: 'Focení', client: r.kdo, cat: kategorie(r.text), method: 'ucet', invoiceNo: '', files: [], note: '' });
          zpet.push({ o: 'biz', id });
        }
        hotovo(r, 'biz');
      } else if (k.o === 'prijem') {
        const { it } = najdiIt(data, k.p, k.it);
        if (!it) continue;
        const uzPrislo = v.zapsane.some((z) => z.co === 'prijem' && z.kam === it.id);
        zmen({ p: k.p, it: it.id }, it, ['actual'], () => { it.actual = hal((uzPrislo ? it.actual || 0 : 0) + r.kc); });
        hotovo(r, 'prijem');
        Object.assign(v.zapsane[v.zapsane.length - 1], { kam: it.id });
      } else if (k.o === 'novyprijem') {
        const p = data.periods.find((x) => x.id === k.p);
        const id = 'vp-' + r.id;
        if (!p.income.some((x) => x.id === id)) { p.income.push({ id, label: r.kdo, plan: abs, actual: abs, zVypisu: true }); zpet.push({ o: 'prijem', p: p.id, it: id }); }
        hotovo(r, 'prijem');
        Object.assign(v.zapsane[v.zapsane.length - 1], { kam: id });
      } else if (k.o === 'platba') {
        const { it } = najdiIt(data, k.p, k.it);
        if (!it) continue;
        const uzJde = v.zapsane.some((z) => z.co === 'platba' && z.ref === it.id);
        zmen({ p: k.p, it: it.id }, it, POLE, () => {
          it.actual = hal((uzJde ? it.actual || 0 : -odecet(it)) + abs);
          it.paid = true;
          if (!uzJde) it.paidAt = r.den;
          delete it.paidAuto;
        });
        hotovo(r, 'platba', it.id);
      } else {
        const p = data.periods.find((x) => x.id === k.p);
        let it;
        if (k.o === 'nova') {
          const b = p.blocks.find((x) => x.id === k.b);
          const id = `vn-${p.id}-${otisk(s.klic + '|' + bez(b.name))}`;
          it = b.items.find((x) => x.id === id);
          if (!it) {
            const ucet = data.accounts.find((a) => (r.zdroj === 't212' ? /trading/i : /air|běžn/i).test(a.name) && !a.parent) || data.accounts[0];
            it = { id, label: r.kdo, account: ucet?.id, plan: 0, actual: null, split: true, spends: [], zVypisu: true };
            b.items.push(it);
            zpet.push({ o: 'polozka', p: p.id, it: id });
          }
        } else it = najdiIt(data, k.p, k.it).it;
        if (!it?.split) continue;
        it.spends = it.spends || [];
        const id = 'v-' + r.id;
        if (!it.spends.some((x) => x.id === id)) {
          let castkaUtraty = hal(-r.kc), sharedId;
          if (k.o === 'spolecne') {
            const ja = data.shared.people.find((x) => x.me) || data.shared.people[0];
            const lide = data.shared.people.map((x) => x.id).filter((x) => x === ja.id || !it.sharedWith?.length || it.sharedWith.includes(x));
            sharedId = 'vs-' + r.id;
            const shares = podily(abs, lide, ja.id);
            if (!data.shared.entries.some((e) => e.id === sharedId)) data.shared.entries.unshift({ id: sharedId, date: r.den, label: it.label || 'Společný nákup', amount: abs, paidBy: ja.id, shares, settled: {}, budget: { periodId: p.id, itemId: it.id } });
            castkaUtraty = shares[ja.id];
            zpet.push({ o: 'spolecne', id: sharedId });
          }
          const predAct = vyber(it, ['actual']);
          it.spends.unshift({ id, amount: castkaUtraty, date: r.den, kde: r.kdo, ...(sharedId ? { sharedId } : {}) });
          srovnej(it);
          zpet.push({ o: 'utrata', p: p.id, it: it.id, s: id, pred: predAct });
        }
        hotovo(r, 'utrata', id);
      }
    }

    // Kam obchodník patří, si pamatuju. Odhady až potvrzené zápisem.
    const pouzito = s.radky.some((r) => r.vybrano && r.krok && !r.krok.chyba && (r.krok.o === 'par' ? s.cil?.t === 'polozka' && stejne(r.par.label, s.cil.l) : r.krok.o !== 'faktura'));
    const uci = s.cil && (s.jak === 'clovek' || (['odhad', 'castka'].includes(s.jak) && pouzito) || (s.jak === 'auto' && s.cil.t === 'prevod' && s.klic.startsWith('u:')));
    // Potvrzená dvojice s ručním zápisem prozradí, kam obchodník patří.
    const zParu = !s.cil && s.radky.filter((r) => r.vybrano && r.krok?.o === 'par').map((r) => r.par);
    const cil = uci ? s.cil : zParu?.length && zParu.every((z) => stejne(z.label, zParu[0].label)) ? { t: 'polozka', b: zParu[0].blok, l: zParu[0].label } : null;
    if (cil) {
      // Co nevybral člověk, je jen odvozené. Příště se to ještě jednou ukáže ke kontrole.
      uloz(s.klic, s.jak === 'clovek' || cil.t === 'prevod' ? { id: s.klic, cil } : { id: s.klic, cil, odhad: true });
    } else if (s.odvozeno && s.jak === 'pravidlo' && s.radky.some((r) => r.vybrano && r.krok && !r.krok.chyba && !['par', 'faktura'].includes(r.krok.o))) uloz(s.klic, { id: s.klic, cil: s.cil });
  }

  for (const o of stav.opravy || []) {
    const z = v.zapsane.find((x) => x.id === o.id);
    if (!z || z.ceka === undefined) continue;
    const u = lzeOpravit(data, z) && najdiUtratu(data, z.ref);
    zpet.push({ o: 'oprava', id: z.id, pred: z.ceka, po: o.na, s: u ? z.ref : null });
    if (u) { u.s.amount = hal(-o.na); srovnej(u.it); }
    z.ceka = o.na;
  }

  srovnejSpolecne(data);
  if (od && v.od !== od) { zpet.push({ o: 'od', pred: v.od }); v.od = od; }
  v.davky.push({ id: davka, at, n, kc, zpet, platby: v.zapsane.filter((z) => z.davka === davka).map((z) => z.id) });
  // Návod na vrácení držím u posledních pěti načtení, starší už jen jako záznam.
  for (const d of v.davky.slice(0, -5)) { delete d.zpet; delete d.platby; }
  v.davky = v.davky.slice(-20);
  // Rok staré platby se už znovu nenabídnou, tak si je nemusím pamatovat.
  const hranice = posun(at.slice(0, 10), -400);
  if (v.zapsane.some((z) => z.den < hranice)) {
    v.zapsane = v.zapsane.filter((z) => z.den >= hranice);
    if (!v.od || v.od < hranice) v.od = hranice;
  }
  return { n, kc, davka };
}

/* Které načtení jde vrátit: vždycky jen poslední, ať se kroky nepřekříží. */
export const kVraceni = (data) => { const d = vypisyDat(data).davky; const p = d[d.length - 1]; return p?.zpet ? p : null; };

/* Vrátí poslední načtení. Co mezitím člověk změnil ručně, nechá být.
   Vrací { n, nechano: [popisky] } nebo null. */
export function vratPosledni(data) {
  const v = vypisyDat(data);
  const d = kVraceni(data);
  if (!d) return null;
  const nechano = [];
  for (const k of [...d.zpet].reverse()) {
    if (k.o === 'od') v.od = k.pred;
    else if (k.o === 'vraceni') { if (data.shared.settlements.some((x) => x.id === k.id)) zrusVyrovnani(data, k.id); }
    else if (k.o === 'oprava') {
      const z = v.zapsane.find((x) => x.id === k.id), u = k.s && najdiUtratu(data, k.s);
      if (z) z.ceka = k.pred;
      if (u && Math.abs(u.s.amount + k.po) < 0.005) { u.s.amount = hal(-k.pred); srovnej(u.it); } else if (u) nechano.push(u.s.kde || u.it.label);
    }
    else if (k.o === 'pravidlo') {
      v.pravidla = k.pred ? v.pravidla.map((x) => (x.id === k.id ? k.pred : x)) : v.pravidla.filter((x) => x.id !== k.id);
    } else if (k.o === 'biz') {
      const e = data.business.income.find((x) => x.id === k.id);
      if (!e) continue;
      if (e.reserve || e.files?.length) { nechano.push(e.label); continue; }
      data.business.income = data.business.income.filter((x) => x !== e);
    } else if (k.o === 'pole') {
      const o = k.biz ? data.business.income.find((x) => x.id === k.biz) : najdiIt(data, k.p, k.it).it;
      if (!o) continue;
      if (shodne(k.po, o)) vrat(o, k.pred); else if (!shodne(k.pred, o)) nechano.push(o.label || 'Položka');
    } else if (k.o === 'prijem') {
      const p = data.periods.find((x) => x.id === k.p);
      if (p) p.income = p.income.filter((x) => x.id !== k.it);
    } else if (k.o === 'spolecne') {
      const e = data.shared.entries.find((x) => x.id === k.id);
      if (e && Object.keys(e.settled || {}).length) { nechano.push(e.label); continue; }
      data.shared.entries = data.shared.entries.filter((x) => x !== e);
      for (const p of data.periods) for (const { it } of polozkyObdobi(p)) if (it.spends?.some((x) => x.sharedId === k.id)) { it.spends = it.spends.filter((x) => x.sharedId !== k.id); srovnej(it); }
    } else if (k.o === 'utrata') {
      const { it } = najdiIt(data, k.p, k.it);
      if (!it) continue;
      const s = it.spends?.find((x) => x.id === k.s);
      if (s?.sharedId && Object.keys(data.shared.entries.find((e) => e.id === s.sharedId)?.settled || {}).length) continue;
      it.spends = (it.spends || []).filter((x) => x.id !== k.s);
      srovnej(it);
      if (Math.abs((k.pred.actual ?? 0) - soucetUtrat(it)) < 0.005) vrat(it, k.pred);
    } else if (k.o === 'polozka') {
      const { b, it } = najdiIt(data, k.p, k.it);
      if (it && !it.spends?.length) b.items = b.items.filter((x) => x !== it);
    }
  }
  // Podle čísel plateb: stejný soubor zapsaný i v telefonu má po sloučení jinou dávku,
  // a platba by jinak zůstala vedená jako vyřízená, i když už v rozpočtu není.
  const platby = new Set(d.platby);
  v.zapsane = v.zapsane.filter((z) => z.davka !== d.id && !platby.has(z.id));
  v.davky = v.davky.filter((x) => x !== d);
  data.vypisy = v;
  srovnejSpolecne(data);
  return { n: d.n, nechano };
}

/* Kdy na položku příjmu přišly peníze (pro řádek v měsíci). */
export function prislo(data, itemId) {
  const l = (data.vypisy?.zapsane || []).filter((z) => z.kam === itemId).map((z) => z.den).sort();
  return l[l.length - 1] || null;
}
