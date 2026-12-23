/* ============================================================
   Výpočty pro Investice, Cíle a Přehled
   Jen čísla - žádné okno, žádná data aplikace.
   Testy: node --test app/test

   Částky v Kč. Tok peněz (flow): minus = dal jsem do investice,
   plus = vrátilo se mi.
   ============================================================ */

const DEN = 86400000;
const naDen = (iso) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const dnuMezi = (a, b) => Math.round((naDen(b) - naDen(a)) / DEN);
export function plusMesicu(iso, n) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}
const zaokr = (x, k = 100) => Math.round(x * k) / k;

/* ------------------------------------------------------------
   Vývoj akcií po dnech
   Kusy, které jsem ten den měl, krát cena toho dne. Vklady nejsou
   výdělek, proto se od změny hodnoty odečítají: zisk za období =
   hodnota na konci - hodnota na začátku - nákupy + prodeje.
   tituly: [{ id, txs (jako u nakupy), rada: [[den, Kč za kus]] }]
   od: začátek období. Počítá se od posledního obchodního dne, který
   nebyl po něm, aby víkend a svátek nevadily.
   ------------------------------------------------------------ */
export const nejpozdeji = (rada, den) => { let i = rada.length - 1; while (i >= 0 && rada[i][0] > den) i--; return rada[i] || null; };
export function vyvojDenni(tituly, od) {
  const vse = [...new Set(tituly.flatMap((t) => t.rada.map((r) => r[0])))].sort();
  const start = vse.filter((d) => d <= od).pop() || vse[0];
  const dny = vse.filter((d) => d >= start);
  const konec = dny[dny.length - 1];
  const out = { dny, start, konec, hodnota: [], bezPohybu: [], zisk: 0, zaklad: 0, tituly: new Map(), chybi: [] };
  if (dny.length < 2) return out;
  const poradi = { split: 0, buy: 1, sell: 2 };
  for (const t of tituly) {
    const txs = t.txs.filter((x) => x.type in poradi).sort((a, b) => a.date.localeCompare(b.date) || poradi[a.type] - poradi[b.type]);
    // Ceny z burzy jsou po rozdělení akcie přepočtené i zpětně, kusy proto taky.
    let drzel = 0;
    const kroky = txs.map((x) => {
      const pred = drzel;
      drzel = Math.max(0, drzel + (x.type === 'sell' ? -1 : 1) * (x.type === 'split' ? x.qty : Math.abs(x.qty || 0)));
      return { den: x.date.slice(0, 10), kusy: drzel, krat: x.type === 'split' && pred > 0 ? drzel / pred : 1 };
    });
    const kusyDne = (den) => {
      let k = 0, krat = 1;
      for (const z of kroky) if (z.den <= den) k = z.kusy; else krat *= z.krat;
      return k * krat < 1e-9 ? 0 : k * krat;
    };
    const vObdobi = txs.filter((x) => x.type !== 'split' && x.date.slice(0, 10) > start && x.date.slice(0, 10) <= konec);
    if (!kusyDne(start) && !kusyDne(konec) && !vObdobi.length) continue;
    const tok = (den) => vObdobi.reduce((s, x) => (x.date.slice(0, 10) <= den ? s + (x.type === 'sell' ? -1 : 1) * Math.abs(x.czk || 0) : s), 0);
    // Bez ceny ve dnech, kdy jsem ho držel, se výsledek nedá spočítat. Radši přiznat než hádat.
    if (dny.some((d) => kusyDne(d) && !nejpozdeji(t.rada, d))) { out.chybi.push(t.id); continue; }
    const hodnota = dny.map((d) => { const k = kusyDne(d); return k ? k * nejpozdeji(t.rada, d)[1] : 0; });
    const nakoupeno = vObdobi.reduce((s, x) => s + (x.type === 'buy' ? Math.abs(x.czk || 0) : 0), 0);
    const zisk = hodnota[hodnota.length - 1] - hodnota[0] - tok(konec);
    const zaklad = hodnota[0] + nakoupeno;
    out.tituly.set(t.id, { zisk, zaklad, podil: zaklad > 0 ? zisk / zaklad : null, ceny: dny.map((d) => nejpozdeji(t.rada, d)?.[1] ?? null), naposledy: t.rada[t.rada.length - 1][0] });
    out.zisk += zisk; out.zaklad += zaklad;
    dny.forEach((d, n) => {
      out.hodnota[n] = (out.hodnota[n] || 0) + hodnota[n];
      out.bezPohybu[n] = (out.bezPohybu[n] || 0) + hodnota[0] + tok(d);
    });
  }
  return out;
}

/* Trading 212 má burzu přímo ve své zkratce: ICGAd_EQ je Xetra, _US_EQ Amerika.
   Jen burzy, u kterých je převod ověřený. */
const BURZY = { US: '', d: '.DE', l: '.L', a: '.AS', m: '.MI' };
export function symbolZTickeru(ticker) {
  const m = /^([A-Z0-9]+?)(?:_(US)|([a-z]))_EQ$/.exec(ticker || '');
  const burza = m && BURZY[m[2] || m[3]];
  return burza == null ? null : m[1] + burza;
}

/* Roční výnos s ohledem na to, kdy peníze přišly (XIRR). Hledá se
   půlením intervalu, takže vždycky doběhne. null = nejde určit:
   žádný vklad, nebo je historie kratší než 30 dní (roční číslo
   z pár dní by bylo nesmyslně velké). */
export function xirr(toky, hodnota, ke) {
  const all = [...toky.filter((t) => t.castka), { datum: ke, castka: hodnota }];
  if (!all.some((t) => t.castka < 0) || !all.some((t) => t.castka > 0)) return null;
  const start = all.reduce((m, t) => (t.datum < m ? t.datum : m), ke);
  if (dnuMezi(start, ke) < 30) return null;
  const npv = (r) => all.reduce((s, t) => s + t.castka / (1 + r) ** (dnuMezi(start, t.datum) / 365), 0);
  let lo = -0.9999, hi = 1;
  while (npv(hi) > 0 && hi < 1e4) hi *= 2;
  if (npv(lo) < 0 || npv(hi) > 0) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (npv(mid) > 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/* ------------------------------------------------------------
   Nákupy a prodeje jednoho titulu
   Prodává se vždy nejstarší nákup (FIFO). Z toho je vidět zisk za
   rok i to, které kusy už mají za sebou 3 roky (časový test).
   txs: { date, type: 'buy'|'sell'|'split', qty, czk }
   ------------------------------------------------------------ */
export const TEST_LET = 3;
export function nakupy(txs) {
  const otevrene = [];
  const prodeje = [];
  const poradi = { split: 0, buy: 1, sell: 2 };
  for (const t of [...txs].sort((a, b) => a.date.localeCompare(b.date) || poradi[a.type] - poradi[b.type])) {
    const qty = Math.abs(t.qty || 0);
    if (!qty) continue;
    if (t.type === 'buy') {
      otevrene.push({ date: t.date.slice(0, 10), qty, czk: Math.abs(t.czk || 0) });
    } else if (t.type === 'split') {
      // Rozdělení akcie: víc kusů za stejné peníze, datum nákupu zůstává.
      const celkem = otevrene.reduce((s, l) => s + l.qty, 0);
      if (celkem > 0) for (const l of otevrene) l.qty *= (celkem + t.qty) / celkem;
    } else if (t.type === 'sell') {
      let zbyva = qty;
      const cena = Math.abs(t.czk || 0) / qty;
      while (zbyva > 1e-9 && otevrene.length) {
        const l = otevrene[0];
        const q = Math.min(l.qty, zbyva);
        const naklad = l.czk * (q / l.qty);
        const den = t.date.slice(0, 10);
        prodeje.push({ date: den, koupeno: l.date, qty: q, prijem: cena * q, naklad, osvobozeno: den > plusMesicu(l.date, TEST_LET * 12) });
        l.czk -= naklad; l.qty -= q; zbyva -= q;
        if (l.qty < 1e-9) otevrene.shift();
      }
      // Prodáno víc, než je zapsaných nákupů: chybí historie, radši nulový náklad.
      if (zbyva > 1e-6) prodeje.push({ date: t.date.slice(0, 10), koupeno: null, qty: zbyva, prijem: cena * zbyva, naklad: 0, osvobozeno: false });
    }
  }
  return { otevrene, prodeje };
}

/* Daň z investic za rok (zaměstnanec, základ daně do hranice 23 %).
   - prodeje do 100 000 Kč za rok (hrubé příjmy, všechny dohromady) bez daně,
   - jinak bez daně jen kusy držené déle než 3 roky,
   - ztráta se započte jen proti zisku z prodejů v témže roce,
   - dividendy a úroky ze zahraničí 15 %, sraženou daň lze započíst nejvýš do 15 %. */
export const LIMIT_PRODEJU = 100000;
export function danInvestic({ prodeje = [], dividendy = 0, srazeno = 0, uroky = 0 }) {
  const prodano = prodeje.reduce((s, p) => s + p.prijem, 0);
  const vsePodLimitem = prodano <= LIMIT_PRODEJU;
  const zdanit = vsePodLimitem ? [] : prodeje.filter((p) => !p.osvobozeno);
  const prijemZdan = zdanit.reduce((s, p) => s + p.prijem, 0);
  const zisk = Math.max(0, zdanit.reduce((s, p) => s + p.prijem - p.naklad, 0));
  const danProdeje = Math.round(zisk * 0.15);
  const danKapital = Math.max(0, Math.round((dividendy + uroky) * 0.15 - Math.min(srazeno, dividendy * 0.15)));
  return {
    prodano, vsePodLimitem, zbyvaDoLimitu: Math.max(0, LIMIT_PRODEJU - prodano),
    prijemZdan, zisk, danProdeje, danKapital, celkem: danProdeje + danKapital,
    // To, co se počítá do hranice pro podání přiznání (hrubé, neosvobozené).
    doHranice: Math.round(prijemZdan + dividendy + uroky),
  };
}

/* ------------------------------------------------------------
   Předpověď
   Měsíční krok, náhodné výnosy s pevným zrnem (stejné zadání = stejný
   výsledek). „vynos“ je průměrný roční výnos po celou dobu, prostřední
   scénář tedy odpovídá jemu, ne vyššímu aritmetickému průměru.
   ------------------------------------------------------------ */
function nahoda(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function normalni(rnd) {
  let u = 0;
  while (u === 0) u = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

/* Čistý roční výnos po poplatku, případně i po inflaci. */
export const cistyVynos = ({ vynos, poplatek = 0, inflace = 0 }, realne = false) =>
  ((1 + vynos) * (1 - poplatek)) / (realne ? 1 + inflace : 1) - 1;

export function predpoved({ start = 0, mesicne = 0, rust = 0, roky = 10, vynos = 0.07, poplatek = 0, inflace = 0.025, kolisani = 0.15, realne = true, behy = 600, navic = 0 }) {
  const mesicu = Math.max(1, Math.round(roky * 12));
  const r = cistyVynos({ vynos, poplatek }, false);
  const mu = Math.log(1 + r) / 12;
  const sig = kolisani / Math.sqrt(12);
  // V dnešních cenách se každý budoucí měsíc vydělí inflací.
  const defl = (m) => (realne ? (1 + inflace) ** (-m / 12) : 1);
  // Vklad: každý rok vyšší o „rust“ a jednou ročně „navic“ (třeba vrácená daň).
  const vklad = (m) => mesicne * (1 + rust) ** Math.floor((m - 1) / 12);
  const extra = (m) => (m % 12 === 0 ? navic : 0);

  const vlozeno = [start], vlozenoReal = [start], stred = [start];
  let v = start, vr = start, s = start;
  for (let m = 1; m <= mesicu; m++) {
    v += vklad(m);
    s = (s + vklad(m)) * Math.exp(mu) + extra(m);
    vr += vklad(m) * defl(m);
    vlozeno.push(v);
    vlozenoReal.push(vr);
    stred.push(s * defl(m));
  }
  const uzly = [];
  const krok = mesicu <= 24 ? 1 : mesicu <= 120 ? 3 : 12;
  for (let m = 0; m <= mesicu; m += krok) uzly.push(m);
  if (uzly[uzly.length - 1] !== mesicu) uzly.push(mesicu);

  const vzorky = uzly.map(() => new Float64Array(behy));
  const rnd = nahoda(20261222);
  for (let b = 0; b < behy; b++) {
    let x = start, u = 0;
    vzorky[0][b] = start;
    for (let m = 1; m <= mesicu; m++) {
      x = (x + vklad(m)) * Math.exp(mu + (kolisani ? sig * normalni(rnd) : 0)) + extra(m);
      if (uzly[u + 1] === m) { u++; vzorky[u][b] = x * defl(m); }
    }
  }
  const kvantil = (arr, q) => arr[Math.min(arr.length - 1, Math.max(0, Math.round(q * (arr.length - 1))))];
  const body = uzly.map((m, i) => {
    const a = Float64Array.from(vzorky[i]).sort();
    return { m, vlozeno: vlozeno[m], vlozenoReal: vlozenoReal[m], stred: stred[m], spatne: kvantil(a, 0.1), niz: kvantil(a, 0.25), vys: kvantil(a, 0.75), dobre: kvantil(a, 0.9) };
  });
  const konec = [...vzorky[vzorky.length - 1]];
  return { body, konec: body[body.length - 1], ztrata: konec.filter((x) => x < vr).length / behy };
}

/* Kolik měsíců trvá naspořit cíl. Infinity = takhle nikdy. */
export function mesicuDoCile({ cil, start = 0, mesicne = 0, rocne = 0 }) {
  if (start >= cil) return 0;
  const i = (1 + rocne) ** (1 / 12) - 1;
  let x = start;
  for (let m = 1; m <= 1200; m++) {
    x = (x + mesicne) * (1 + i);
    if (x >= cil) return m;
  }
  return Infinity;
}
/* Kolik dávat měsíčně, aby byl cíl za daný počet měsíců. */
export function mesicneNaCil({ cil, start = 0, mesicu, rocne = 0 }) {
  if (mesicu <= 0) return Math.max(0, cil - start);
  const i = (1 + rocne) ** (1 / 12) - 1;
  const budouci = start * (1 + i) ** mesicu;
  if (budouci >= cil) return 0;
  const koef = i ? (((1 + i) ** mesicu - 1) / i) * (1 + i) : mesicu;
  return (cil - budouci) / koef;
}

/* Finanční nezávislost: kolik musí být investováno, aby z toho šly
   platit výdaje. mira = kolik procent se smí ročně vybrat. */
export const cilNezavislosti = (vydajeMesicne, mira = 0.035) => (vydajeMesicne * 12) / mira;

/* ------------------------------------------------------------
   Dluhy
   ------------------------------------------------------------ */
export function splaceni({ dluh, sazba = 0, splatka }) {
  if (dluh <= 0) return { mesicu: 0, uroky: 0 };
  const i = sazba / 12;
  if (!splatka || splatka <= dluh * i) return { mesicu: Infinity, uroky: Infinity };
  let x = dluh, uroky = 0, m = 0;
  while (x > 0.005 && m < 1200) { const u = x * i; uroky += u; x = x + u - splatka; m++; }
  return { mesicu: m, uroky };
}
/* Kolik z dluhu zbývá dnes, když se od posledního zápisu poctivě splácí. */
export function dluhNyni({ zbyva, at, splatka = 0, sazba = 0 }, dnes) {
  if (!at) return zbyva;
  let x = zbyva;
  for (let k = 1; k < 600 && x > 0 && plusMesicu(at, k) <= dnes; k++) x = Math.max(0, x * (1 + sazba / 12) - splatka);
  return Math.round(x);
}

/* ------------------------------------------------------------
   Věci na půjčku (auto, byt, vybavení)
   Půjčky patří k věci: do majetku se počítá její hodnota bez toho,
   co na ni zbývá splatit. Neznámá hodnota = nepočítá se nic z toho.
   ------------------------------------------------------------ */
export function hodnotaVeci({ cena, cenaAt, pokles = 0 }, den) {
  if (cena == null) return null;
  const roky = cenaAt ? dnuMezi(cenaAt, den) / 365.25 : 0;
  return Math.round(cena * (1 - Math.min(99, pokles || 0) / 100) ** roky);
}
/* Kolik se dlužilo k datu, i před posledním zápisem. sazba je podíl, ne procenta. */
export function dluhKeDni(d, den) {
  if (d.zbyva == null) return 0;
  if (!d.at || den >= d.at) return dluhNyni(d, den);
  let x = d.zbyva;
  for (let k = Math.round(dnuMezi(den, d.at) / 30.44); k > 0; k--) x = (x + (d.splatka || 0)) / (1 + (d.sazba || 0) / 12);
  return Math.round(x);
}
/* Majetek ze staršího denního zápisu, počítaný stejně jako dnešní.
   V zápisu jsou všechny dluhy dohromady, půjčky na věci se z nich vyjmou. */
export function majetekDne(z, veci) {
  if (!veci.length) return z.majetek;
  let dluhy = z.dluhy || 0, moje = 0;
  for (const v of veci) {
    const d = v.pujcky.reduce((s, p) => s + dluhKeDni(p, z.id), 0), hodnota = hodnotaVeci(v, z.id);
    dluhy -= Math.min(dluhy, d);
    if (hodnota != null) moje += hodnota - d;
  }
  return z.invest + z.hotovost - dluhy + moje;
}

/* ------------------------------------------------------------
   Cíle podle pořadí
   Měsíční částka teče nejdřív do prvního cíle; až je hotový, přelije
   se do dalšího. Vrátí měsíc dokončení každého cíle.
   ------------------------------------------------------------ */
export function planCilu(cile, mesicne, rocne = 0) {
  const i = (1 + rocne) ** (1 / 12) - 1;
  const stav = cile.map((c) => ({ id: c.id, x: c.mam || 0, cil: c.cil || 0, pevne: c.pevne || 0, hotovo: (c.mam || 0) >= (c.cil || 0) ? 0 : null }));
  for (let m = 1; m <= 1200 && stav.some((s) => s.hotovo == null); m++) {
    let volne = mesicne;
    for (const s of stav) s.x *= 1 + i;
    // Nejdřív cíle s pevnou měsíční částkou, zbytek podle pořadí.
    for (const s of stav) {
      if (s.hotovo != null || !s.pevne) continue;
      const v = Math.min(s.pevne, volne, s.cil - s.x);
      s.x += v; volne -= v;
    }
    for (const s of stav) {
      if (s.hotovo != null || volne <= 0) continue;
      const v = Math.min(volne, Math.max(0, s.cil - s.x));
      s.x += v; volne -= v;
    }
    for (const s of stav) if (s.hotovo == null && s.x >= s.cil - 0.5) s.hotovo = m;
  }
  return new Map(stav.map((s) => [s.id, s.hotovo == null ? Infinity : s.hotovo]));
}

/* Kam poslat další vklad, aby se složení přiblížilo cíli, bez prodávání.
   polozky: { id, hodnota, cil (podíl 0-1) } */
export function rozdelVklad(polozky, castka) {
  const s = polozky.filter((p) => p.cil > 0);
  const vaha = s.reduce((a, p) => a + p.cil, 0);
  if (!s.length || castka <= 0 || !vaha) return new Map();
  const celkem = s.reduce((a, p) => a + p.hodnota, 0) + castka;
  const chybi = s.map((p) => ({ id: p.id, x: Math.max(0, celkem * (p.cil / vaha) - p.hodnota) }));
  const soucet = chybi.reduce((a, c) => a + c.x, 0);
  return new Map(chybi.map((c) => [c.id, soucet > 0 ? zaokr((c.x / soucet) * castka, 1) : 0]));
}

/* ------------------------------------------------------------
   Trading 212: surová odpověď → tituly a pohyby aplikace
   kurz(mena, datum) vrátí kolik Kč stojí jednotka měny.
   ------------------------------------------------------------ */
export function zTrading212(raw, kurz) {
  const mena = raw.souhrn?.currency || 'CZK';
  const dnes = (raw.at || new Date().toISOString()).slice(0, 10);
  const naKc = (x, datum) => (x || 0) * kurz(mena, datum || dnes);
  const id = (ticker) => 't212-' + ticker;
  const tituly = new Map();
  const titul = (ins, ticker) => {
    const t = ins?.ticker || ticker;
    if (!tituly.has(t)) tituly.set(t, { id: id(t), zdroj: 't212', ticker: t, nazev: ins?.name || t, isin: ins?.isin || '', mena: ins?.currency || '', kusy: 0, cena: null, hodnota: 0, naklad: 0 });
    return tituly.get(t);
  };
  for (const p of raw.pozice || []) {
    const t = titul(p.instrument);
    t.kusy = p.quantity || 0;
    t.cena = p.currentPrice ?? null;
    t.hodnota = zaokr(naKc(p.walletImpact?.currentValue ?? 0));
    t.naklad = zaokr(naKc(p.walletImpact?.totalCost ?? 0));
  }
  const pohyby = [];
  for (const o of raw.pokyny || []) {
    if (!o.fill || !o.order) continue;
    const t = titul(o.order.instrument, o.order.ticker);
    const datum = (o.fill.filledAt || o.order.createdAt || '').slice(0, 10);
    if (!datum) continue;
    const split = o.fill.type && /SPLIT/.test(o.fill.type);
    pohyby.push({
      id: 't212-' + o.fill.id, titul: t.id, date: datum,
      type: split ? 'split' : o.order.side === 'SELL' ? 'sell' : 'buy',
      qty: split ? o.fill.quantity || 0 : Math.abs(o.fill.quantity || 0),
      czk: split ? 0 : zaokr(Math.abs(naKc(o.fill.walletImpact?.netValue, datum))),
    });
  }
  for (const d of raw.dividendy || []) {
    const t = titul(d.instrument, d.ticker);
    const datum = (d.paidOn || '').slice(0, 10);
    if (datum) pohyby.push({ id: 't212-d-' + d.reference, titul: t.id, date: datum, type: 'dividend', qty: 0, czk: zaokr(naKc(d.amount, datum)) });
  }
  // Úroky chodí každý den po haléřích - stačí součet za měsíc.
  const uroky = new Map();
  for (const x of raw.pohyby || []) {
    if (!/INTEREST/.test(x.type || '')) continue;
    const ym = (x.dateTime || '').slice(0, 7);
    if (ym) uroky.set(ym, (uroky.get(ym) || 0) + naKc(x.amount, ym + '-28'));
  }
  for (const [ym, czk] of uroky) pohyby.push({ id: 't212-u-' + ym, titul: null, date: ym + '-28', type: 'urok', qty: 0, czk: zaokr(czk) });
  const c = raw.souhrn?.cash || {};
  return {
    tituly: [...tituly.values()], pohyby,
    ucet: { at: raw.at, mena, hotovost: zaokr(naKc((c.availableToTrade || 0) + (c.inPies || 0) + (c.reservedForOrders || 0))) },
  };
}
