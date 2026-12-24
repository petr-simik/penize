/* ============================================================
   Výpočty pro Trh: z cizích dat udělá malý výtah a z výtahu věty
   Jen čísla a text. Žádné okno, žádné stahování, žádná data aplikace.
   Používá to stránka (trh.js) i server (trh-api.js).
   Testy: node --test app/test

   Zásady:
   - co nejde ověřit, je „nevím“ s důvodem, nikdy odhad,
   - každá věta nese číslo, období a zdroj,
   - žádné celkové skóre ani rada koupit nebo prodat.
   ============================================================ */
import { dnuMezi, plusMesicu } from './vypocty.js?v=my1v55gi';
import { pct, cislo } from './ui.js?v=my1v55gi';

const DEN = 864e5;
const isoZ = (s, posun = 0) => new Date((s + posun) * 1000).toISOString().slice(0, 10);
const zaokr = (x) => Number(Number(x).toPrecision(8));
const pracovnichMezi = (a, b) => { let n = 0; for (let d = Date.parse(a) + DEN; d < Date.parse(b); d += DEN) if (![0, 6].includes(new Date(d).getUTCDay())) n++; return n; };
const posledni = (l) => (l && l.length ? l[l.length - 1] : null);

/* ------------------------------------------------------------
   Text
   ------------------------------------------------------------ */
export const mesicRok = (iso) => `${Number(iso.slice(5, 7))}/${iso.slice(0, 4)}`;
export const jednotka = (mena) => (mena === 'CZK' ? 'Kč' : mena || '');
export function velke(n, mena = '') {
  const a = Math.abs(n), j = mena ? ` ${jednotka(mena)}` : '';
  if (a >= 1e12) return `${cislo(n / 1e12, 2)} bil.${j}`;
  if (a >= 1e9) return `${cislo(n / 1e9, 1)} mld.${j}`;
  if (a >= 1e6) return `${cislo(n / 1e6, 1)} mil.${j}`;
  return `${cislo(n, 0)}${j}`;
}
const smer = (p) => 'o ' + pct(Math.abs(p));
const ve = (n) => `${n === 1 ? 'v' : 've'} ${n}`;

/* ------------------------------------------------------------
   Ceny z Yahoo
   ------------------------------------------------------------ */
/* Denní nebo týdenní závěry [[datum, cena]]. Pence se převedou na libry.
   Datum je místní datum burzy, ne UTC. */
export function zGrafu(json) {
  const r = json?.chart?.result?.[0];
  if (!r) return null;
  const k = r.meta.currency === 'GBp' ? 0.01 : 1;
  const posun = r.meta.gmtoffset || 0;
  const close = r.indicators?.quote?.[0]?.close || [];
  const dny = new Map();
  (r.timestamp || []).forEach((t, i) => {
    const d = isoZ(t, posun);
    if (close[i] != null) dny.set(d, zaokr(close[i] * k));
  });
  const cena = r.meta.regularMarketPrice == null ? null : zaokr(r.meta.regularMarketPrice * k);
  // Poslední den musí být ta cena, která se ukazuje jako dnešní.
  if (r.meta.dataGranularity === '1d' && cena != null && r.meta.regularMarketTime) dny.set(isoZ(r.meta.regularMarketTime, posun), cena);
  const rada = [...dny].sort((a, b) => a[0].localeCompare(b[0]));
  // Chybějící den je někdy prázdný a někdy v odpovědi vůbec není. Pozná se podle pracovních dnů mezi.
  const mezera = rada.length > 1 && pracovnichMezi(rada[rada.length - 2][0], rada[rada.length - 1][0]) > 0;
  const udalosti = (x) => Object.values(x || {}).sort((a, b) => a.date - b.date);
  return {
    symbol: r.meta.symbol,
    nazev: r.meta.longName || r.meta.shortName || r.meta.symbol,
    mena: k === 0.01 ? 'GBP' : r.meta.currency,
    burza: r.meta.fullExchangeName || r.meta.exchangeName || '',
    typ: r.meta.instrumentType,
    krok: r.meta.dataGranularity,
    cena,
    // Když včerejší závěr chybí, spočítat změnu za den nejde a bere se ta od Yahoo.
    denYahoo: mezera ? (Number.isFinite(r.meta.regularMarketChangePercent) ? r.meta.regularMarketChangePercent / 100 : null) : undefined,
    kdy: r.meta.regularMarketTime ? new Date(r.meta.regularMarketTime * 1000).toISOString() : null,
    rada,
    dividendy: udalosti(r.events?.dividends).map((x) => [isoZ(x.date, posun), zaokr(x.amount * k)]),
    rozstepeni: udalosti(r.events?.splits).map((x) => [isoZ(x.date, posun), x.splitRatio || `${x.numerator}:${x.denominator}`]),
  };
}

const kDatu = (rada, iso) => { let hit = null; for (const x of rada) { if (x[0] > iso) break; hit = x; } return hit; };

/* Změna za den, měsíc a rok proti závěru v ten den (nebo posledním před ním).
   Krátká nebo děravá historie = null, ne číslo za jinou dobu. */
export function zmeny({ rada, denYahoo }) {
  const ted = posledni(rada);
  if (!ted || rada.length < 2) return { den: null, mesic: null, rok: null };
  const proti = (z) => (z ? { p: ted[1] / z[1] - 1, o: zaokr(ted[1] - z[1]), od: z[0] } : null);
  const pred = (n) => { const cil = plusMesicu(ted[0], -n), z = kDatu(rada, cil); return z && dnuMezi(z[0], cil) <= 10 ? proti(z) : null; };
  const zYahoo = denYahoo == null ? null : { p: denYahoo, o: zaokr(ted[1] - ted[1] / (1 + denYahoo)), od: null };
  return { den: denYahoo === undefined ? proti(rada[rada.length - 2]) : zYahoo, mesic: pred(1), rok: pred(12) };
}

export function rozpetiRoku(rada) {
  const ted = posledni(rada);
  if (!ted) return null;
  const od = plusMesicu(ted[0], -12);
  const rok = rada.filter((x) => x[0] >= od);
  const max = rok.reduce((a, x) => (x[1] > a[1] ? x : a));
  const min = rok.reduce((a, x) => (x[1] < a[1] ? x : a));
  return { max, min, odMaxima: ted[1] / max[1] - 1 };
}

/* Největší propad z vrcholu na dno a kdy se cena vrátila. */
export function nejvetsiPokles(rada) {
  let vrchol = null, nej = null;
  for (const x of rada) {
    if (!vrchol || x[1] > vrchol[1]) vrchol = x;
    const p = x[1] / vrchol[1] - 1;
    if (p < 0 && (!nej || p < nej.p)) nej = { p, vrchol, dno: x };
  }
  if (!nej) return null;
  const zpet = rada.find((x) => x[0] > nej.dno[0] && x[1] >= nej.vrchol[1]);
  return { ...nej, zpet: zpet ? zpet[0] : null, od: rada[0][0], do: posledni(rada)[0] };
}

/* Poslední cena v každém měsíci. */
export function poMesicich(rada, kolik = 61) {
  const m = new Map();
  for (const [d, c] of rada) m.set(d.slice(0, 7), c);
  return [...m].slice(-kolik);
}
/* Zhruba jedna hodnota na týden za poslední rok, na malou křivku. */
export function krivkaRoku(rada, bodu = 53) {
  const ted = posledni(rada);
  if (!ted) return [];
  const rok = rada.filter((x) => x[0] >= plusMesicu(ted[0], -12));
  if (rok.length <= bodu) return rok.map((x) => x[1]);
  return Array.from({ length: bodu }, (_, i) => rok[Math.round(i * (rok.length - 1) / (bodu - 1))][1]);
}

/* ------------------------------------------------------------
   Výkazy z Yahoo
   ------------------------------------------------------------ */
export const TYPY = {
  trzby: 'OperatingRevenue', zisk: 'NetIncome', ziskAkcionaru: 'NetIncomeCommonStockholders', provozni: 'OperatingIncome',
  provozPenize: 'OperatingCashFlow', investice: 'CapitalExpenditure', volne: 'FreeCashFlow',
  dluh: 'TotalDebt', hotovost: 'CashCashEquivalentsAndShortTermInvestments', jmeni: 'StockholdersEquity',
  dividendy: 'CashDividendsPaid', akcie: 'OrdinarySharesNumber',
};
const TOKY = ['trzby', 'zisk', 'ziskAkcionaru', 'provozPenize', 'investice', 'volne'];
const STAVY = ['dluh', 'hotovost', 'akcie'];
export const DOTAZ_VYKAZY = [
  ...Object.values(TYPY).map((t) => 'annual' + t),
  ...TOKY.map((k) => 'trailing' + TYPY[k]),
  ...['zisk', 'ziskAkcionaru', ...STAVY].map((k) => 'quarterly' + TYPY[k]),
  'quarterlyPeRatio',
];

export function zVykazu(json) {
  const podle = {};
  for (const r of json?.timeseries?.result || []) {
    const t = r.meta?.type?.[0];
    podle[t] = (r[t] || []).filter((x) => x && Number.isFinite(x.reportedValue?.raw)).map((x) => ({ d: x.asOfDate, h: x.reportedValue.raw, m: x.currencyCode }))
      .sort((a, b) => a.d.localeCompare(b.d));
  }
  const mena = posledni(podle.annualOperatingRevenue)?.m || posledni(podle.annualNetIncome)?.m || null;
  // Firma mohla změnit měnu výkazů. Roky v jiné měně se s dneškem srovnávat nesmí.
  const cista = (t, bezMeny) => (podle[t] || []).filter((x) => bezMeny || !x.m || x.m === mena).map((x) => [x.d, x.h]);
  const roky = {}, ttm = {}, ctvrt = {};
  for (const [k, t] of Object.entries(TYPY)) roky[k] = cista('annual' + t, k === 'akcie').slice(-4);
  for (const k of TOKY) ttm[k] = posledni(cista('trailing' + TYPY[k]));
  for (const k of ['zisk', 'ziskAkcionaru', ...STAVY]) ctvrt[k] = cista('quarterly' + TYPY[k], k === 'akcie').slice(-5);
  ctvrt.pe = cista('quarterlyPeRatio', true).slice(-1);
  /* Volné peníze = peníze z provozu minus investice. Když Yahoo investice nezná
     (třeba ČEZ), vydává za volné peníze celý provoz. Takové číslo se zahodí. */
  const sedi = (o, i, v) => o != null && i != null && Math.abs(o - Math.abs(i) - v) <= Math.abs(v) * 0.01 + 1;
  const najdi = (l, d) => l.find((x) => x[0] === d)?.[1];
  roky.volne = roky.volne.filter(([d, v]) => sedi(najdi(roky.provozPenize, d), najdi(roky.investice, d), v));
  const t = ttm.volne;
  if (t && !(ttm.provozPenize?.[0] === t[0] && ttm.investice?.[0] === t[0] && sedi(ttm.provozPenize[1], ttm.investice[1], t[1]))) ttm.volne = null;
  return { mena, roky, ttm, ctvrt };
}

/* ------------------------------------------------------------
   Úřední výkazy SEC (companyfacts)
   ------------------------------------------------------------ */
const ROCNI_FORMY = ['10-K', '10-K/A', '10-KT', '20-F', '20-F/A', '40-F', '40-F/A'];
export const ZNACKY = {
  trzby: ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet', 'RevenuesNetOfInterestExpense'],
  zisk: ['NetIncomeLoss', 'ProfitLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic'],
  provozPenize: ['NetCashProvidedByUsedInOperatingActivities'],
  investice: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'],
};

/* Roční hodnoty jedné značky. „fp: FY“ ani „10-K“ nestačí, v ročním výkazu jsou
   i čtvrtletí, proto rozhoduje délka období. Stejný rok bývá ve víc podáních
   (i v pozvánce na valnou hromadu): beru jen výroční zprávy a z nich nejnovější. */
export function rocniSec(zaznamy) {
  const podle = new Map();
  for (const x of zaznamy || []) {
    if (!x.start || !x.end || !ROCNI_FORMY.includes(x.form)) continue;
    const dnu = dnuMezi(x.start, x.end) + 1;
    if (dnu < 350 || dnu > 380) continue;
    const old = podle.get(x.end);
    if (!old || x.filed > old.podano) podle.set(x.end, { od: x.start, do: x.end, h: x.val, podano: x.filed, accn: x.accn, forma: x.form });
  }
  return [...podle.values()].sort((a, b) => a.do.localeCompare(b.do));
}

/* Firmy značky střídají (Microsoft u tržeb naposledy 2018). Platí ty, které mají
   nejnovější období. Když jich je víc, první v seznamu je hlavní. */
export function vyberZnacky(gaap, seznam) {
  const all = [];
  for (const znacka of seznam) {
    for (const [mena, zaznamy] of Object.entries(gaap?.[znacka]?.units || {})) {
      const roky = rocniSec(zaznamy).slice(-5);
      if (roky.length) all.push({ znacka, mena, roky });
    }
  }
  const nej = all.reduce((m, x) => (posledni(x.roky).do > m ? posledni(x.roky).do : m), '');
  return all.filter((x) => dnuMezi(posledni(x.roky).do, nej) <= 10);
}

export function zSec(facts) {
  const gaap = facts?.facts?.['us-gaap'];
  if (!gaap) return null;
  return Object.fromEntries(Object.entries(ZNACKY).map(([k, l]) => [k, vyberZnacky(gaap, l)]));
}
export function volneSec(sec) {
  const p = sec?.provozPenize?.[0], i = sec?.investice?.[0];
  if (!p || !i || p.mena !== i.mena) return [];
  return p.roky.flatMap((x) => { const y = i.roky.find((q) => q.do === x.do); return y ? [[x.do, x.h - y.h]] : []; });
}

/* Sedí číslo z Yahoo s výkazem? Konec roku se smí lišit o 10 dní: firmy s rokem
   na 52 týdnů končí třeba v sobotu a Yahoo to zarovná na konec měsíce. */
export function porovnejSec(rada, kandidati, mena) {
  return (rada || []).map(([d, h]) => {
    const moznosti = (kandidati || []).filter((k) => k.mena === mena).flatMap((k) => {
      const x = k.roky.filter((r) => Math.abs(dnuMezi(r.do, d)) <= 10).sort((a, b) => Math.abs(dnuMezi(a.do, d)) - Math.abs(dnuMezi(b.do, d)))[0];
      return x ? [{ ...x, znacka: k.znacka }] : [];
    });
    if (!moznosti.length) return { do: d, yahoo: h, stav: 'neni' };
    const hit = moznosti.find((x) => Math.abs(x.h - h) <= Math.abs(x.h) * 0.005);
    const x = hit || moznosti[0];
    return { do: d, yahoo: h, sec: x.h, stav: hit ? 'sedi' : 'nesedi', accn: x.accn, podano: x.podano, forma: x.forma };
  });
}

/* ------------------------------------------------------------
   Hlášení SEC
   ------------------------------------------------------------ */
export const BODY_8K = {
  '1.01': 'důležitá smlouva', '1.02': 'konec důležité smlouvy', '1.03': 'insolvence', '1.05': 'kybernetický útok',
  '2.01': 'nákup nebo prodej části firmy', '2.02': 'výsledky hospodaření', '2.03': 'nový dluh', '2.04': 'předčasně splatný dluh', '2.05': 'náklady na propouštění nebo rušení provozů', '2.06': 'odpis majetku',
  '3.01': 'hrozí stažení z burzy', '3.02': 'vydání nových akcií mimo burzu', '3.03': 'změna práv akcionářů',
  '4.01': 'změna auditora', '4.02': 'chyba ve starších výkazech', '5.01': 'změna ovládání firmy', '5.02': 'změna ve vedení', '5.03': 'změna stanov', '5.07': 'hlasování akcionářů',
  '7.01': 'sdělení investorům', '8.01': 'jiná událost',
};
const VAROVNE = ['1.03', '2.04', '2.06', '3.01', '4.02'];
const FORMY = { '10-K': 'výroční zpráva', '10-K/A': 'oprava výroční zprávy', '10-Q': 'čtvrtletní zpráva', '10-Q/A': 'oprava čtvrtletní zprávy', '20-F': 'výroční zpráva', '40-F': 'výroční zpráva', '6-K': 'průběžné sdělení', '8-K': '' };

export function odkazSec(cik, accn, dokument) {
  if (!/^\d{1,10}$/.test(String(Number(cik))) || !/^\d{10}-\d{2}-\d{6}$/.test(accn || '')) return null;
  const doc = /^[\w.\-]+$/.test(dokument || '') ? dokument : '';
  return `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accn.replace(/-/g, '')}/${doc}`;
}

export function zHlaseni(subs, kolik = 10) {
  const r = subs?.filings?.recent;
  if (!r) return { hlaseni: [], varovani: [], dokumenty: {} };
  const all = r.accessionNumber.map((accn, i) => ({
    accn, forma: r.form[i], podano: r.filingDate[i], za: r.reportDate[i] || null, dok: r.primaryDocument[i],
    body: String(r.items?.[i] || '').split(',').filter(Boolean),
  }));
  const popis = (x) => {
    if (!x.forma.startsWith('8-K')) return FORMY[x.forma] || x.forma;
    const b = x.body.filter((k) => k !== '9.01').map((k) => BODY_8K[k] || `bod ${k}`);
    return b.length ? b.join(', ') : 'jiné hlášení';
  };
  const vyznam = all.filter((x) => FORMY[x.forma] !== undefined);
  const ven = (x) => ({ forma: x.forma, podano: x.podano, za: x.za, text: popis(x), url: odkazSec(subs.cik, x.accn, x.dok) });
  return {
    hlaseni: vyznam.slice(0, kolik).map(ven),
    varovani: vyznam.filter((x) => x.body.some((b) => VAROVNE.includes(b)) && dnuMezi(x.podano, new Date().toISOString()) <= 365)
      .map((x) => ({ ...ven(x), text: x.body.filter((b) => VAROVNE.includes(b)).map((b) => BODY_8K[b]).join(', ') })),
    dokumenty: Object.fromEntries(all.filter((x) => ROCNI_FORMY.includes(x.forma)).map((x) => [x.accn, x.dok])),
  };
}

/* ------------------------------------------------------------
   Repo sazba ČNB: RRRRMMDD|sazba. Rozhodnutí může platit až od zítřka.
   ------------------------------------------------------------ */
export function zRepo(text, dnes) {
  const all = String(text).split(/\r?\n/).map((l) => l.match(/^\D*(\d{4})(\d{2})(\d{2})\|(\d+(?:,\d+)?)\s*$/)).filter(Boolean)
    .map((m) => [`${m[1]}-${m[2]}-${m[3]}`, Number(m[4].replace(',', '.'))]).sort((a, b) => a[0].localeCompare(b[0]));
  const plati = all.filter((x) => x[0] <= dnes);
  if (!plati.length) return null;
  const pred = kDatu(plati, plusMesicu(dnes, -12));
  return { h: posledni(plati)[1], od: posledni(plati)[0], predtim: plati.length > 1 ? plati[plati.length - 2][1] : null, predRokem: pred ? pred[1] : null, budouci: all.find((x) => x[0] > dnes) || null };
}

/* ------------------------------------------------------------
   Zprávy (RSS): jen titulek, odkaz, web a datum
   ------------------------------------------------------------ */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const odkoduj = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
  const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : '';
}).trim();
export function bezpecnyOdkaz(url) {
  try { const u = new URL(url); return ['http:', 'https:'].includes(u.protocol) ? u.href : null; } catch { return null; }
}
/* Zdroj k menším firmám přimíchává cizí zprávy, proto projde jen ta, která firmu
   v titulku nebo popisku jmenuje. */
export function zRss(xml, { nazev = null, symbol = null, kolik = 8 } = {}) {
  const pole = (blok, t) => odkoduj((blok.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, 'i')) || [])[1] || '');
  const klic = nazev && nazev.replace(/[,.]/g, ' ').trim().split(/\s+/).filter((s) => !/^(the|inc|corp|corporation|company|co|plc|ag|sa|a|s)$/i.test(s))[0];
  const hleda = [klic, symbol && symbol.split(/[.-]/)[0]].filter((s) => s && s.length >= 3).map((s) => new RegExp(`(^|[^\\p{L}\\d])${s.replace(/[^\p{L}\d]/gu, '\\$&')}([^\\p{L}\\d]|$)`, 'iu'));
  const out = [];
  for (const [, blok] of String(xml).matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const titulek = pole(blok, 'title'), url = bezpecnyOdkaz(pole(blok, 'link')), kdy = Date.parse(pole(blok, 'pubDate'));
    if (!titulek || !url || !Number.isFinite(kdy)) continue;
    if (nazev && !hleda.some((re) => re.test(titulek) || re.test(pole(blok, 'description')))) continue;
    out.push({ titulek: titulek.slice(0, 220), url, web: new URL(url).hostname.replace(/^www\./, ''), kdy: new Date(kdy).toISOString() });
    if (out.length >= kolik) break;
  }
  return out;
}

/* ------------------------------------------------------------
   Výtah o firmě: všechno, co list potřebuje, v pár kB
   ------------------------------------------------------------ */
export function slozVytah({ denni, tydenni = null, vykaz, obor = null, sec = null, secDuvod = null, kurz = null, zdroje }) {
  const { rada } = denni;
  const ted = posledni(rada)[0];
  const okno = (od, do_) => { const l = denni.dividendy.filter((x) => x[0] > od && x[0] <= do_); return { h: zaokr(l.reduce((s, x) => s + x[1], 0)), n: l.length, od, do: do_ }; };
  const pe = posledni(vykaz.ctvrt.pe);
  const cenaPe = pe && rada[0][0] <= pe[0] ? kDatu(rada, pe[0]) : null;
  const financni = obor?.sektor || sec?.sic ? ['Financial Services', 'Real Estate'].includes(obor?.sektor) || /^6\d{3}$/.test(sec?.sic || '') : null;
  const r = rozpetiRoku(rada);
  const v = {
    v: 1, symbol: denni.symbol, nazev: denni.nazev, mena: denni.mena, burza: denni.burza,
    obor: { nazev: obor?.nazev || sec?.sicPopis || null, financni },
    zdroje,
    cena: [denni.cena ?? posledni(rada)[1], denni.kdy], zmeny: zmeny(denni), rok: r,
    mesice: poMesicich(tydenni?.rada?.length ? [...tydenni.rada, posledni(rada)] : rada),
    pokles: tydenni ? { ...nejvetsiPokles(tydenni.rada), krok: tydenni.krok } : null,
    div: { posl: okno(plusMesicu(ted, -12), ted), pred: okno(plusMesicu(ted, -24), plusMesicu(ted, -12)) },
    rozstepeni: (tydenni || denni).rozstepeni.filter((x) => x[0] >= plusMesicu(ted, -60)),
    vykaz, kontrolaPe: pe && cenaPe ? [pe[0], pe[1], cenaPe[1]] : null,
    kurz: kurz && { h: kurz.cena, kdy: kurz.kdy, rok: zmeny(kurz).rok },
    sec: null, secDuvod,
  };
  if (v.pokles && v.pokles.p == null) v.pokles = null;
  if (sec) {
    v.sec = {
      cik: sec.cik, nazev: sec.nazev, hlaseni: sec.hlaseni, varovani: sec.varovani,
      trzby: sec.fakta ? porovnejSec(vykaz.roky.trzby, sec.fakta.trzby, vykaz.mena) : [],
      zisk: sec.fakta ? porovnejSec(vykaz.roky.zisk, sec.fakta.zisk, vykaz.mena) : [],
    };
    for (const k of ['trzby', 'zisk']) for (const x of v.sec[k]) if (x.accn) { x.url = odkazSec(sec.cik, x.accn, sec.dokumenty?.[x.accn]); delete x.accn; }
    if (!sec.fakta) v.secDuvod = 'Úřad výkaz v čitelné podobě nemá.';
  }
  return v;
}

/* Jak dopadlo srovnání s úřadem: 'sedi' jen když sedí všechno, co šlo porovnat. */
export function overeni(v, co) {
  const l = (v.sec?.[co] || []).filter((x) => x.stav !== 'neni');
  if (!l.length) return { stav: 'neni' };
  const spatne = l.filter((x) => x.stav === 'nesedi');
  return { stav: spatne.length ? 'nesedi' : 'sedi', let: l.length, spatne, posledni: posledni(l) };
}

/* ------------------------------------------------------------
   Cena k zisku (P/E)
   Dnešní cena × počet akcií / zisk za posledních 12 měsíců. Než se ukáže, stejný
   výpočet se zkusí na konci čtvrtletí, ke kterému P/E uvádí Yahoo. Když nevyjde,
   nesedí počet akcií nebo měna (ADR, víc druhů akcií) a výsledek je „nevím“.
   ------------------------------------------------------------ */
const nevim = (duvod) => ({ stav: 'nevim', duvod });
export function cenaKZisku(v) {
  const { vykaz } = v;
  const zisk = vykaz.ttm.ziskAkcionaru || vykaz.ttm.zisk;
  if (!zisk) return nevim('Chybí zisk za posledních 12 měsíců.');
  if (v.mena !== vykaz.mena) return nevim(`Cena je v ${v.mena}, výkazy v ${vykaz.mena || 'neznámé měně'}.`);
  const ted = v.cena[1].slice(0, 10);
  if (dnuMezi(zisk[0], ted) > 270) return nevim(`Poslední zisk je až z ${mesicRok(zisk[0])}.`);
  const akcie = [...vykaz.roky.akcie, ...vykaz.ctvrt.akcie].sort((a, b) => a[0].localeCompare(b[0])).pop();
  if (!akcie) return nevim('Chybí počet akcií.');
  if (zisk[1] <= 0) return { stav: 'ztrata', zisk };
  if (!v.kontrolaPe) return nevim('Není s čím výpočet zkontrolovat.');
  const [d, pe, cena] = v.kontrolaPe;
  if (v.rozstepeni.some((x) => x[0] > d || x[0] > akcie[0])) return nevim('Akcie se nedávno rozdělily a počet akcií nemusí sedět.');
  const ctvrt = vykaz.ctvrt.ziskAkcionaru.length >= 4 ? vykaz.ctvrt.ziskAkcionaru : vykaz.ctvrt.zisk;
  const zaRok = (l) => { const q = l.slice(-4); return q.length === 4 && dnuMezi(q[0][0], q[3][0]) < 290 ? q.reduce((s, x) => s + x[1], 0) : null; };
  // V době konce čtvrtletí ještě jeho zisk nebyl známý, proto napřed ta před ním.
  let moznosti = [zaRok(ctvrt.filter((x) => x[0] < d)), zaRok(ctvrt.filter((x) => x[0] <= d))];
  if (ctvrt.length < 4) moznosti = [posledni(vykaz.roky.zisk.filter((x) => x[0] < d))?.[1]];
  const tehdy = [...vykaz.roky.akcie, ...vykaz.ctvrt.akcie].filter((x) => x[0] <= d).sort((a, b) => a[0].localeCompare(b[0])).pop() || akcie;
  if (!moznosti.some((z) => z > 0 && Math.abs(cena * tehdy[1] / z / pe - 1) <= 0.1)) return nevim('Kontrolní výpočet nesedí s údajem Yahoo, nejspíš kvůli počtu akcií nebo měně.');
  return { stav: 'ok', h: v.cena[0] * akcie[1] / zisk[1], zisk, akcie, kontrola: [d, pe] };
}

/* ------------------------------------------------------------
   Pravidla. Meze si nastavuje Petr, výsledek je ano / ne / nevím / netýká se.
   ------------------------------------------------------------ */
const obdobiRad = (l) => `roky končící ${mesicRok(l[0][0])} až ${mesicRok(posledni(l)[0])}`;
const ctyriRoky = (l) => l && l.length === 4 && dnuMezi(l[0][0], l[3][0]) >= 1080 && dnuMezi(l[0][0], l[3][0]) <= 1110;
const rocne = (l) => (l[0][1] > 0 && posledni(l)[1] > 0 ? (posledni(l)[1] / l[0][1]) ** (1 / 3) - 1 : null);
const FIN = 'U bank, pojišťoven a realitních firem se dluh takhle posuzovat nedá, je to jejich zboží.';
const vys = (ok, text, obdobi, z = ['vykaz']) => ({ stav: ok ? 'ano' : 'ne', text, obdobi, z });

export function cistyDluh(v) {
  const { ctvrt, roky } = v.vykaz;
  const dvojice = (a, b) => { for (const x of [...a].reverse()) { const y = b.find((q) => q[0] === x[0]); if (y) return { ke: x[0], dluh: x[1], hotovost: y[1], h: x[1] - y[1] }; } return null; };
  return dvojice(ctvrt.dluh, ctvrt.hotovost) || dvojice(roky.dluh, roky.hotovost);
}

export const PRAVIDLA = [
  {
    id: 'zisk', nazev: 'Zisk každý rok', popis: () => 'V posledních 4 letech firma ani jednou neskončila ve ztrátě.',
    hodnot(v) {
      const l = v.vykaz.roky.zisk;
      if (!ctyriRoky(l)) return nevim('Chybí zisk za 4 roky po sobě.');
      const ztraty = l.filter((x) => x[1] <= 0);
      return vys(!ztraty.length, ztraty.length ? `Ztráta v roce končícím ${ztraty.map((x) => `${mesicRok(x[0])} (${velke(x[1], v.vykaz.mena)})`).join(', ')}.` : `Zisk ve všech 4 letech, naposledy ${velke(posledni(l)[1], v.vykaz.mena)}.`, obdobiRad(l));
    },
  },
  {
    id: 'rust', hranice: (m) => `aspoň ${cislo(m, m % 1 ? 1 : 0)} % ročně`, nazev: 'Tržby rostou', mez: 5, min: 0, max: 50, jednotka: '%', popis: (m) => `Tržby za 3 roky rostly v průměru aspoň o ${cislo(m, m % 1 ? 1 : 0)} % ročně.`,
    hodnot(v, m) {
      const l = v.vykaz.roky.trzby;
      const r = ctyriRoky(l) ? rocne(l) : null;
      if (r == null) return nevim('Chybí tržby za 4 roky po sobě.');
      const od = `z ${velke(l[0][1], v.vykaz.mena)} na ${velke(posledni(l)[1], v.vykaz.mena)}`;
      return vys(r * 100 >= m, r < 0 ? `Tržby klesaly průměrně ${smer(r)} ročně, ${od}.` : `Tržby rostly průměrně ${smer(r)} ročně, ${od}.`, obdobiRad(l));
    },
  },
  {
    id: 'marze', hranice: (m) => `aspoň ${cislo(m, m % 1 ? 1 : 0)} %`, nazev: 'Kolik zbyde z tržeb', mez: 10, min: 0, max: 60, jednotka: '%', popis: (m) => `Ze 100 korun tržeb zbylo v posledním roce aspoň ${cislo(m, m % 1 ? 1 : 0)} korun zisku.`,
    hodnot(v, m) {
      const z = posledni(v.vykaz.roky.zisk), t = z && v.vykaz.roky.trzby.find((x) => x[0] === z[0]);
      if (!t || t[1] <= 0) return nevim('Chybí tržby nebo zisk za stejný rok.');
      return vys(z[1] / t[1] * 100 >= m, `Z tržeb zůstalo ${pct(z[1] / t[1])} jako čistý zisk.`, `rok končící ${mesicRok(z[0])}`);
    },
  },
  {
    id: 'volne', hranice: (m) => `aspoň ${ve(m)} ze 4 let`, nazev: 'Volné peníze', mez: 3, min: 1, max: 4, krok: 1, jednotka: 'ze 4 let', popis: (m) => `Po zaplacení provozu a investic zbyly peníze aspoň ${ve(m)} ze 4 let.`,
    hodnot(v, m) {
      if (v.obor.financni) return { stav: 'netyka', duvod: 'U bank a pojišťoven volné peníze o zdraví firmy nic neřeknou.' };
      const l = v.vykaz.roky.volne;
      if (!ctyriRoky(l)) return nevim('Zdroj u firmy neuvádí investice za všechny 4 roky, volné peníze z toho spočítat nejde.');
      const n = l.filter((x) => x[1] > 0).length;
      return vys(n >= m, `Volné peníze zbyly ${n ? ve(n) : 'v 0'} ze 4 let, naposledy ${velke(posledni(l)[1], v.vykaz.mena)}.`, obdobiRad(l));
    },
  },
  {
    id: 'dluh', hranice: (m) => `nejvýš ${cislo(m, m % 1 ? 1 : 0)}násobek provozního zisku`, nazev: 'Dluh', mez: 3, min: 0, max: 15, jednotka: '× provozní zisk', popis: (m) => `Dluh po odečtení hotovosti je nejvýš ${cislo(m, m % 1 ? 1 : 0)}násobek ročního provozního zisku.`,
    hodnot(v, m) {
      if (v.obor.financni) return { stav: 'netyka', duvod: FIN };
      if (v.obor.financni == null) return nevim('Neznám obor, u banky by dluh nedával smysl.');
      const d = cistyDluh(v), p = posledni(v.vykaz.roky.provozni);
      if (!d) return nevim('Chybí dluh nebo hotovost ke stejnému dni.');
      const ke = `k ${mesicRok(d.ke)}`;
      if (d.h <= 0) return vys(true, `Hotovosti a krátkých investic má víc než dluhu: ${velke(d.hotovost, v.vykaz.mena)} proti ${velke(d.dluh, v.vykaz.mena)}.`, ke);
      if (!p) return nevim('Chybí provozní zisk.');
      if (p[1] <= 0) return vys(false, `Dluh po odečtení hotovosti je ${velke(d.h, v.vykaz.mena)} a provoz skončil ve ztrátě.`, `${ke}, provozní zisk za rok končící ${mesicRok(p[0])}`);
      return vys(d.h / p[1] <= m, `Dluh po odečtení hotovosti je ${velke(d.h, v.vykaz.mena)}, to je ${cislo(d.h / p[1])}násobek ročního provozního zisku.`, `${ke}, provozní zisk za rok končící ${mesicRok(p[0])}`);
    },
  },
  {
    id: 'cena', hranice: (m) => `nejvýš ${cislo(m, m % 1 ? 1 : 0)}násobek`, nazev: 'Cena proti zisku', mez: 25, min: 1, max: 100, krok: 1, jednotka: '× zisk', popis: (m) => `Celá firma stojí na burze nejvýš ${cislo(m, m % 1 ? 1 : 0)}násobek ročního zisku (P/E).`,
    hodnot(v, m) {
      const p = cenaKZisku(v);
      if (p.stav === 'nevim') return p;
      const za = `cena z ${datum(v.cena[1])}, zisk za 12 měsíců do ${mesicRok(p.zisk[0])}`;
      if (p.stav === 'ztrata') return vys(false, `Za posledních 12 měsíců je ve ztrátě ${velke(-p.zisk[1], v.vykaz.mena)}, cenu není k čemu poměřit.`, za, ['cena', 'vykaz']);
      return vys(p.h <= m, `Stojí ${cislo(p.h)}násobek zisku za posledních 12 měsíců.`, za, ['cena', 'vykaz']);
    },
  },
  {
    id: 'akcie', hranice: (m) => `nejvýš ${cislo(m, m % 1 ? 1 : 0)} % navíc`, nazev: 'Počet akcií', mez: 3, min: 0, max: 50, jednotka: '%', popis: (m) => `Za 3 roky nepřibylo víc než ${cislo(m, m % 1 ? 1 : 0)} % akcií. Nové akcie zmenšují podíl těch starých.`,
    hodnot(v, m) {
      const l = v.vykaz.roky.akcie;
      if (!ctyriRoky(l)) return nevim('Chybí počet akcií za 4 roky.');
      if (v.rozstepeni.some((x) => x[0] >= l[0][0])) return nevim('Akcie se mezitím rozdělily, počty nejdou spolehlivě srovnat.');
      const z = posledni(l)[1] / l[0][1] - 1;
      return vys(z * 100 <= m, Math.abs(z) < 0.0005 ? 'Počet akcií se za 3 roky prakticky nezměnil (0,0 %).' : z > 0 ? `Akcií za 3 roky přibylo ${smer(z)}.` : `Akcií za 3 roky ubylo ${smer(z)}.`, obdobiRad(l));
    },
  },
];
function datum(iso) { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return `${d}.\u00a0${m}.\u00a0${y}`; }

/* ulozene: [{ id, on, mez }] z dat aplikace; co chybí, má výchozí hodnotu. */
export function nastaveniPravidel(ulozene = []) {
  return PRAVIDLA.map((p) => {
    const u = ulozene.find((x) => x.id === p.id) || {};
    return { p, on: u.on !== false, mez: p.mez == null ? null : Number.isFinite(u.mez) ? Math.min(p.max, Math.max(p.min, u.mez)) : p.mez };
  });
}
/* Když se Yahoo a úřad u tržeb nebo zisku rozcházejí, nevím, komu věřit,
   a pravidla postavená na tom čísle se nehodnotí. */
const STOJI_NA = { zisk: ['zisk'], rust: ['trzby'], marze: ['trzby', 'zisk'], cena: ['zisk'] };
const rozpor = (v, co) => co.some((k) => overeni(v, k).stav === 'nesedi');
export function vyhodnot(v, ulozene) {
  return nastaveniPravidel(ulozene).map(({ p, on, mez }) => ({
    id: p.id, nazev: p.nazev, on, mez, hranice: p.hranice ? p.hranice(mez) : null,
    ...(rozpor(v, STOJI_NA[p.id] || []) ? nevim('Yahoo a výkaz u úřadu se v tomhle čísle liší, podrobnosti jsou níž.') : p.hodnot(v, mez)),
  }));
}
/* Kam firma patří: prošla / neprošla / nejde rozhodnout. Netýká se = nerozhoduje.
   Schválně žádný počet bodů ani pořadí. */
export function skupina(vysledky) {
  const l = vysledky.filter((x) => x.on !== false);
  if (!l.length) return 'nevim';
  if (l.some((x) => x.stav === 'ne')) return 'ne';
  return l.some((x) => x.stav === 'nevim') ? 'nevim' : 'ano';
}

/* ------------------------------------------------------------
   Co mluví pro, co proti a co se nedá zjistit
   ------------------------------------------------------------ */
export function proProti(v, ulozene) {
  const pro = [], proti = [], nevimList = [];
  const dej = (kam, text, obdobi, z = ['vykaz'], url = null) => kam.push({ text, obdobi, z, url });
  for (const r of vyhodnot(v, ulozene)) {
    if (!r.on) continue; // vypnuté pravidlo nerozhoduje ani tady, čísla zůstávají v tabulce
    const obdobi = r.hranice ? `${r.obdobi} · tvoje hranice: ${r.hranice}` : r.obdobi;
    if (r.stav === 'ano') dej(pro, r.text, obdobi, r.z);
    else if (r.stav === 'ne') dej(proti, r.text, obdobi, r.z);
    else nevimList.push({ nazev: r.nazev, text: r.duvod });
  }
  const { roky, ttm, mena } = v.vykaz;
  const [z0, z1] = roky.zisk.slice(-2);
  const poSobe = (a, b) => a && b && Math.abs(dnuMezi(a[0], b[0]) - 365) <= 10;
  const ziskSedi = !rozpor(v, ['zisk']);
  if (ziskSedi && poSobe(z0, z1) && z0[1] > 0) {
    const p = z1[1] / z0[1] - 1;
    if (Math.abs(p) >= 0.005) dej(p > 0 ? pro : proti, `Čistý zisk meziročně ${p > 0 ? 'vzrostl' : 'klesl'} ${p < -1 ? 'do ztráty' : smer(p)}, z ${velke(z0[1], mena)} na ${velke(z1[1], mena)}.`, `rok končící ${mesicRok(z1[0])} proti předchozímu`);
  }
  if (!v.obor.financni) {
    const f1 = posledni(roky.volne);
    if (f1 && ttm.volne && ttm.volne[0] > f1[0] && f1[1] > 0) {
      const p = ttm.volne[1] / f1[1] - 1;
      if (Math.abs(p) >= 0.05) dej(p > 0 ? pro : proti, `Volných peněz ${p > 0 ? 'přibylo' : 'ubylo'} ${smer(p)}, z ${velke(f1[1], mena)} na ${velke(ttm.volne[1], mena)}.`, `12 měsíců do ${mesicRok(ttm.volne[0])} proti roku končícímu ${mesicRok(f1[0])}`);
    }
    if (ziskSedi && f1 && z1 && f1[0] === z1[0] && z1[1] > 0) {
      const p = f1[1] / z1[1];
      if (p < 0.7) dej(proti, `Z vykázaného zisku se ve volné peníze proměnilo ${p > 0 ? pct(p, 0) : '0 %'}.`, `rok končící ${mesicRok(f1[0])}`);
      else if (p >= 1) dej(pro, `Volných peněz bylo ${pct(p, 0)} čistého zisku, zisk tedy není jen na papíře.`, `rok končící ${mesicRok(f1[0])}`);
    }
  }
  const { posl, pred } = v.div;
  if (posl.n && posl.n === pred.n && Math.abs(posl.h / pred.h - 1) >= 0.005) {
    const p = posl.h / pred.h - 1;
    dej(p > 0 ? pro : proti, `Dividenda na akcii ${p > 0 ? 'vzrostla' : 'klesla'} ${smer(p)}, z ${cislo(pred.h, 2)} na ${cislo(posl.h, 2)} ${jednotka(v.mena)}.`, `12 měsíců do ${mesicRok(posl.do)} proti předchozím 12`, ['cena']);
  }
  const vypl = posledni(roky.dividendy);
  if (ziskSedi && vypl && z1 && vypl[0] === z1[0] && z1[1] > 0 && Math.abs(vypl[1]) / z1[1] >= 0.8) dej(proti, `Na dividendách vyplatila ${pct(Math.abs(vypl[1]) / z1[1], 0)} čistého zisku, na horší rok zbývá malá rezerva.`, `rok končící ${mesicRok(z1[0])}`);
  if (v.pokles && v.pokles.p <= -0.3) {
    dej(proti, `V minulosti akcie spadla ${smer(v.pokles.p)}${v.pokles.zpet ? ` a na původní cenu se vrátila až ${mesicRok(v.pokles.zpet)}` : ' a na původní cenu se zatím nevrátila'}. Bez započtení dividend.`, `${mesicRok(v.pokles.vrchol[0])} až ${mesicRok(v.pokles.dno[0])}, podle ${krokText(v.pokles.krok)} cen od ${mesicRok(v.pokles.od)}`, ['historie']);
  }
  for (const x of v.sec?.varovani || []) dej(proti, `Úřadu nahlásila: ${x.text}, ${datum(x.podano)}.`, `hlášení ${x.forma} z ${datum(x.podano)}`, ['sec'], x.url);
  for (const [k, co] of [['trzby', 'Tržby'], ['zisk', 'Čistý zisk']]) {
    const o = overeni(v, k);
    if (o.stav === 'nesedi') nevimList.push({ nazev: `${co} nesedí s úřadem`, text: o.spatne.map((x) => `Rok končící ${mesicRok(x.do)}: Yahoo ${velke(x.yahoo, mena)}, výkaz ${velke(x.sec, mena)}.`).join(' ') });
  }
  return { pro, proti, nevim: nevimList };
}
export const krokText = (k) => ({ '1wk': 'týdenních', '1mo': 'měsíčních', '3mo': 'čtvrtletních', '1d': 'denních' }[k] || 'dostupných');

/* ------------------------------------------------------------
   Údaj na stránce. Bez hodnoty, období, zdroje a času stažení se nevykreslí.
   ------------------------------------------------------------ */
export function udaj(v, { popis, hodnota, obdobi, z, pozn = null }) {
  const zdroje = (Array.isArray(z) ? z : [z]).map((k) => v.zdroje?.[k]);
  if (hodnota == null || hodnota === '' || !obdobi || !zdroje.length || zdroje.some((x) => !x?.nazev || !x.at)) return null;
  return { popis, hodnota, obdobi, zdroje, pozn };
}

/* Co by udělala částka, kterou si člověk sám zadá. Jen počty. */
export function dopad({ castka, portfolio = 0, uzMam = 0, cena = null, kurz = null, chybi = null }) {
  if (!(castka > 0)) return null;
  const celkem = portfolio + castka;
  return {
    podil: (uzMam + castka) / celkem,
    polovina: (uzMam + castka) / 2,
    polovinaPodil: (uzMam + castka) / 2 / celkem,
    kusu: cena && kurz ? castka / (cena * kurz) : null,
    zCile: chybi > 0 ? castka / chybi : null,
  };
}
export const starDnu = (at, ted = Date.now()) => Math.floor((ted - Date.parse(at)) / DEN);
