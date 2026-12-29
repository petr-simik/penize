/* ============================================================
   Investice, majetek, dluhy a cíle
   Data: data.invest. Výpočty jsou ve vypocty.js, tady je okno.
   Klíč k Trading 212 tu nikdy není, ten zná jen server v počítači.
   ============================================================ */
import * as vyp from './vypocty.js?v=my8k46ph';
import { hlavniCinnost, potrebnyObrat, parametry } from './dane.js?v=my8k46ph';
import { h, ico, icoBox, pct, cislo, kratce, tile, panel, bar, seg, btn, openForm, timeChart, krivka, legend, tecky, veta, posuvnik } from './ui.js?v=my8k46ph';
import { createTrh } from './trh.js?v=my8k46ph';
import { stavObalek, zmenaOd, tempo } from './obalky.js?v=my8k46ph';
import { ctiPrehled, hodnotaUctu, komuPatri } from './conseq.js?v=my8k46ph';

const DRUHY = {
  etf: 'ETF', akcie: 'Akcie', fond: 'Podílový fond', krypto: 'Krypto',
  dip: 'DIP', penzijko: 'Penzijko', jine: 'Jiné',
};
const UCTY = { bezny: 'Běžný účet', sporici: 'Spořicí účet', hotovost: 'Hotovost' };
const IKONY = { krypto: 'c-spark', penzijko: 'c-shield', dip: 'c-shield', fond: 'c-layers', etf: 'c-globe' };
const MESICE = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];

/* Výchozí předpoklady. Výnos je dlouhodobý odhad pro celosvětové akcie,
   schválně pod historickým průměrem; inflace podle cíle a prognózy ČNB. */
const VYCHOZI = {
  narozeni: null, duchod: 50, vydaje: null, vynos: 7, kolisani: 15, inflace: 2.5, poplatek: 0.2, mira: 3.5,
  roky: 20, rust: 2, start: null, mesicne: null, realne: true, dip: false, naCile: null, trhCastka: null,
};
const PRESETY = [
  ['akcie', 'Akciové ETF', { vynos: 7, kolisani: 15, poplatek: 0.2 }],
  ['mix', 'Půl akcie, půl dluhopisy', { vynos: 5, kolisani: 8, poplatek: 0.3 }],
  ['fond', 'Fond v bance', { vynos: 7, kolisani: 15, poplatek: 1.8 }],
  ['sporici', 'Spořicí účet', { vynos: 2.5, kolisani: 0, poplatek: 0 }],
];

const sum = (l, f = (x) => x) => l.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const nejvys = (l, f) => l.reduce((m, x) => Math.max(m, f(x)), 0);

export function createInvest(api) {
  const { fmtCzk, fmtDate, parseNum, todayIso, uid, toast, snapshot, undo, skloneni } = api;
  const D = () => api.data;
  const I = () => D().invest;
  const S = () => I().settings;
  const form = (o) => openForm(o, parseNum);
  const mesicText = (n) => `${n} ${skloneni(n, 'měsíc', 'měsíce', 'měsíců')}`;
  const rokText = (n) => `${n} ${skloneni(n, 'rok', 'roky', 'let')}`;
  const naTisice = (n) => fmtCzk(Math.round(n / 1000) * 1000);
  const znam = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + fmtCzk(Math.abs(n));
  const trida = (n) => (n > 0.5 ? 'is-up' : n < -0.5 ? 'is-down' : '');
  const kdyMesic = (m) => {
    if (!Number.isFinite(m)) return null;
    const iso = vyp.plusMesicu(todayIso(), m);
    return `${MESICE[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
  };
  const rada = (icon, silne, text) => h('li', null, ico(icon), h('span', null, silne && h('b', { text: silne + ' ' }), text));
  const fakta = (list) => h('dl', { class: 'facts' }, list.filter(Boolean).map(([a, b]) => h('div', null, h('dt', { text: a }), h('dd', { text: b }))));

  let tab = 'portfolio';
  let rokDani = null;
  let nacitam = false;
  let otevreny = null;     // rozbalený titul
  let obdobi = 'mesic';    // za jak dlouho ukazuju vývoj akcií
  let t212Stav = null;     // { pripojeno }, klíč samotný server nevrací

  /* ------------------------------------------------------------
     Data
     ------------------------------------------------------------ */
  function ensure() {
    const d = D();
    if (!d.invest || typeof d.invest !== 'object') d.invest = {};
    const i = d.invest;
    i.settings = { ...VYCHOZI, ...(i.settings || {}) };
    for (const k of ['tituly', 'pohyby', 'ucty', 'dluhy', 'veci', 'cile', 'historie', 'sledovane', 'pravidla', 'vytahy', 'obalky', 'sporPohyby']) if (!Array.isArray(i[k])) i[k] = [];
    for (const k of ['kurzy', 'hist', 'denni']) if (!i[k] || typeof i[k] !== 'object') i[k] = {};
    return i;
  }

  /* První návrh podle rozpočtu: účty, splátky, fondy a cíle. Částky
     zůstanou prázdné, dokud je člověk nedoplní, nic se nevymýšlí. */
  function zaloz() {
    const i = ensure();
    if (i.zalozeno) return false;
    const plan = api.plan();
    for (const a of plan.ucty) i.ucty.push({ id: 'u-' + a.id, nazev: a.name, druh: a.sporici ? 'sporici' : 'bezny', zustatek: null, at: null });
    for (const s of plan.splatky) i.dluhy.push({ id: 'd-' + s.id, nazev: s.label, zbyva: null, at: null, splatka: s.castka, sazba: 0 });
    for (const f of plan.fondy) i.tituly.push({ id: 't-' + f.id, zdroj: 'rucne', rezim: 'hodnota', druh: 'fond', nazev: f.label, hodnota: null, vlozeno: null, hodnotaAt: null, mesicne: f.castka });
    const spor = i.ucty.find((u) => u.druh === 'sporici');
    i.cile.push(
      { id: 'c-rezerva', typ: 'rezerva', nazev: 'Železná rezerva', mesicu: 3, ucet: spor?.id || null, mam: null },
      { id: 'c-kauce', typ: 'castka', nazev: 'Kauce a stěhování', cil: null, ucet: spor?.id || null, mam: null },
      { id: 'c-foceni', typ: 'foceni', nazev: 'Focení jako hlavní příjem' },
      { id: 'c-nezavislost', typ: 'nezavislost', nazev: 'Brzký důchod' },
    );
    i.zalozeno = todayIso();
    return true;
  }

  function zmen(fn, message) {
    snapshot();
    fn(I());
    fresh();
    zapisDen();
    api.save();
    api.renderAll();
    if (message) toast(message, 'Vrátit', undo);
  }

  /* Kolik Kč stojí jednotka měny. Starší nákupy podle kurzu v tom měsíci. */
  function kurz(mena, datum) {
    if (!mena || mena === 'CZK') return 1;
    const hist = I().hist[`${mena}CZK=X`];
    if (datum && hist?.length) {
      const ym = datum.slice(0, 7);
      const hit = hist.filter((x) => x[0] <= ym).pop();
      if (hit) return hit[1];
    }
    return I().kurzy[mena]?.cena || 0;
  }

  const mesicuOd = (od, dnes) => { let k = 0; while (k < 600 && vyp.plusMesicu(od, k + 1) <= dnes) k++; return k; };

  function stavTitulu(t) {
    const dnes = todayIso();
    const poh = I().pohyby.filter((p) => p.titul === t.id);
    const { otevrene, prodeje } = vyp.nakupy(poh.filter((p) => ['buy', 'sell', 'split'].includes(p.type)));
    const dividendy = sum(poh.filter((p) => p.type === 'dividend'), (p) => p.czk);
    let hodnota = null, naklad = null, odhad = false, toky = [], kusy = null, bezCeny = false;
    if (t.rezim === 'hodnota') {
      if (t.fondy) {
        // Přehled z Consequ: kusy krát poslední cena a k tomu, co od té doby odešlo z rozpočtu.
        const navic = api.zaplacenoOd(t.rozpocet, t.hodnotaAt);
        hodnota = hodnotaUctu(t, kurz) + navic;
        naklad = t.vlozeno == null ? null : t.vlozeno + navic;
        odhad = navic > 0;
      } else if (t.hodnota != null) {
        const konec = t.do && t.do < dnes ? t.do : dnes;
        const k = t.hodnotaAt && t.mesicne ? mesicuOd(t.hodnotaAt, konec) : 0;
        hodnota = t.hodnota + k * (t.mesicne || 0);
        naklad = t.vlozeno == null ? null : t.vlozeno + k * (t.mesicne || 0);
        odhad = k > 0;
      }
      // Vklady chodily pravidelně, rozložíme je rovnoměrně od začátku.
      if (t.od && naklad != null) {
        const n = Math.max(1, mesicuOd(t.od, dnes));
        toky = Array.from({ length: n }, (_, i) => ({ datum: vyp.plusMesicu(t.od, i), castka: -naklad / n }));
      }
    } else {
      if (t.zdroj === 't212') { hodnota = t.hodnota; naklad = t.naklad; kusy = t.kusy; }
      else {
        kusy = sum(otevrene, (l) => l.qty);
        naklad = sum(otevrene, (l) => l.czk);
        // Bez ceny z burzy držím nákupní hodnotu, ale zisk z ní nepočítám.
        bezCeny = !(t.cena != null && kurz(t.mena));
        hodnota = bezCeny ? naklad : kusy * t.cena * kurz(t.mena);
      }
      toky = poh.filter((p) => ['buy', 'sell', 'dividend'].includes(p.type)).map((p) => ({ datum: p.date, castka: p.type === 'buy' ? -p.czk : p.czk }));
    }
    const zisk = hodnota != null && naklad != null && !bezCeny ? hodnota - naklad : null;
    return { t, bezCeny, kusy, hodnota, naklad, zisk, odhad, dividendy, otevrene, prodeje, toky };
  }

  /* Co vlastním na půjčku. Jedna věc může mít půjček víc, třeba auto od banky
     a od rodiny. Půjčku na auto poznám z názvu, dokud u ní člověk nevybere sám. */
  const AUTO = { id: 'v-auto', nazev: 'Auto', cena: null, cenaAt: null, pokles: 12 };
  const jeAuto = (nazev) => /(^|[^\p{L}])(aut(o|a|u|em)|automobil\p{L}*|vůz|vozu|vozidl\p{L}*)(?!\p{L})/iu.test(nazev || '');
  const naCo = (d) => (typeof d.vec === 'string' ? d.vec : jeAuto(d.nazev) ? AUTO.id : '');
  function seznamVeci() {
    const i = I();
    return i.veci.some((v) => v.id === AUTO.id) || !i.dluhy.some((d) => naCo(d) === AUTO.id) ? i.veci : [AUTO, ...i.veci];
  }
  /* Zápis do věci, která zatím vznikla jen z názvu půjčky, ji založí doopravdy. */
  function ulozVec(id, zmeny) {
    const i = I();
    let v = i.veci.find((x) => x.id === id);
    if (!v) i.veci.push(v = { ...AUTO, id });
    Object.assign(v, zmeny);
  }

  let memo = null;
  function fresh() { memo = null; }
  function souhrn() {
    if (memo) return memo;
    const i = ensure();
    const dnes = todayIso();
    const vsechny = i.tituly.map(stavTitulu);
    const drzim = vsechny.filter((s) => (s.hodnota || 0) > 0.5 || (s.t.zdroj !== 't212' && !s.prodeje.length));
    const hodnota = sum(vsechny, (s) => s.hodnota);
    const znamy = vsechny.filter((s) => s.naklad != null && s.hodnota != null);
    const naklad = sum(znamy, (s) => s.naklad);
    const bezVkladu = vsechny.filter((s) => s.hodnota && s.naklad == null);
    const sTokem = vsechny.filter((s) => s.toky.length && !s.bezCeny);
    const rocne = vyp.xirr(sTokem.flatMap((s) => s.toky), sum(sTokem, (s) => s.hodnota), dnes);
    // Když je Trading 212 připojený, ručně psaný účet stejného jména by se počítal dvakrát.
    const ucty = i.ucty.filter((u) => !(i.t212 && /trading ?212/i.test(u.nazev))).map((u) => ({ ...u }));
    // Spořicí účet: k zapsanému zůstatku převody, které od té doby přišly z výpisu.
    const sporici = ucty.find((u) => u.druh === 'sporici');
    if (sporici?.zustatek != null && zmenaOd(i, sporici.at)) Object.assign(sporici, { zustatek: Math.round((sporici.zustatek + zmenaOd(i, sporici.at)) * 100) / 100, dopocet: i.sporDo });
    if (i.t212) ucty.push({ id: 't212', nazev: 'Trading 212, volné peníze', druh: 'bezny', zustatek: i.t212.hotovost, at: i.t212.at?.slice(0, 10), auto: true });
    const hotovost = sum(ucty, (u) => u.zustatek);
    const dluhy = i.dluhy.map((d) => {
      const sazba = (d.sazba || 0) / 100;
      const ted = d.zbyva == null ? null : vyp.dluhNyni({ ...d, sazba }, dnes);
      return { ...d, vec: naCo(d), ted, konec: ted == null ? null : vyp.splaceni({ dluh: ted, sazba, splatka: d.splatka }) };
    });
    // Daně z focení jsou taky dluh, i když ještě nepřišel jejich termín.
    const dane = api.dane();
    const dluh = sum(dluhy, (d) => d.ted) + dane.dluh;
    const veci = seznamVeci().map((v) => {
      const pujcky = dluhy.filter((d) => d.vec === v.id);
      const cenaTed = vyp.hodnotaVeci(v, dnes), dluzim = sum(pujcky, (d) => d.ted);
      return { ...v, auto: v.id === AUTO.id || jeAuto(v.nazev), pujcky, cenaTed, dluzim, moje: cenaTed == null || pujcky.some((d) => d.ted == null) ? null : cenaTed - dluzim };
    });
    for (const d of dluhy) if (!veci.some((v) => v.id === d.vec)) d.vec = '';
    const ostatniDluh = sum(dluhy.filter((d) => !d.vec), (d) => d.ted) + dane.dluh;
    const penize = hodnota + hotovost - ostatniDluh;
    memo = {
      vsechny, drzim, hodnota, naklad, zisk: sum(znamy, (s) => s.zisk), ziskZ: sum(znamy.filter((s) => s.zisk != null), (s) => s.naklad), bezVkladu, rocne, ucty, hotovost, dluhy, dluh, dane, veci, ostatniDluh, penize,
      majetek: penize + sum(veci, (v) => v.moje),
      neco: hodnota > 0 || ucty.some((u) => u.zustatek != null),
      chybi: ucty.filter((u) => u.zustatek == null).length + dluhy.filter((d) => d.zbyva == null).length + vsechny.filter((s) => s.hodnota == null).length,
      plan: api.plan(),
    };
    return memo;
  }

  /* Dosavadní vývoj majetku. Zápis hodnoty auta ho přepočítá i zpátky, ať v grafu není schod. */
  function minulost() {
    const veci = souhrn().veci.map((v) => ({ ...v, pujcky: v.pujcky.map((d) => ({ ...d, sazba: (d.sazba || 0) / 100 })) }));
    return I().historie.map((z) => ({ id: z.id, majetek: vyp.majetekDne(z, veci) }));
  }

  /* Jednou denně si zapsat, jak na tom jsem. Z toho je minulost v grafu. */
  function zapisDen() {
    const m = souhrn();
    if (!m.neco) return false;
    const dnes = todayIso();
    const z = { id: dnes, majetek: Math.round(m.majetek), invest: Math.round(m.hodnota), vlozeno: Math.round(m.naklad), hotovost: Math.round(m.hotovost), dluhy: Math.round(m.dluh) };
    const i = I();
    const old = i.historie.find((x) => x.id === dnes);
    if (old) {
      if (['majetek', 'invest', 'vlozeno', 'hotovost', 'dluhy'].every((k) => old[k] === z[k])) return false;
      Object.assign(old, z);
      return true;
    }
    i.historie.push(z);
    // Starší než půl roku stačí jeden záznam na měsíc.
    const hranice = vyp.plusMesicu(dnes, -6);
    const posledni = new Map(i.historie.filter((x) => x.id < hranice).map((x) => [x.id.slice(0, 7), x.id]));
    i.historie = i.historie.filter((x) => x.id >= hranice || posledni.get(x.id.slice(0, 7)) === x.id);
    return true;
  }

  /* ------------------------------------------------------------
     Načítání z internetu (jen v počítači, dělá to server)
     Ven jde jen zkratka titulu, nikdy částky ani počty kusů.
     Synchronizace mohla mezitím data vyměnit, proto se po každém
     čekání bere I() znovu.
     ------------------------------------------------------------ */
  const naPocitaci = () => api.storageMode === 'server';
  async function dotaz(url, opt) {
    const res = await fetch(url, opt);
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(j.error || 'Nepodařilo se načíst.'), { status: res.status });
    return j;
  }

  async function nactiKurzy(symboly) {
    const out = await dotaz('/api/kurzy?s=' + encodeURIComponent([...symboly].join(',')));
    const i = I();
    const start = i.pohyby.reduce((m, p) => (p.date < m ? p.date : m), todayIso()).slice(0, 7);
    for (const [s, k] of Object.entries(out)) {
      if (k.chyba) continue;
      const mena = s.match(/^([A-Z]{3})CZK=X$/)?.[1];
      // U měny celá historie (přepočet starých nákupů), u titulu od prvního nákupu.
      i.hist[s] = mena ? k.hist : k.hist.filter((x, n, a) => x[0] >= start || n === a.length - 1);
      if (mena) i.kurzy[mena] = { cena: k.price, at: k.at };
      for (const t of i.tituly) {
        if (t.symbol !== s) continue;
        t.cenaMena = k.currency;
        if (t.zdroj !== 't212') { t.cena = k.price; t.mena = k.currency; }
        t.cenaAt = k.at;
      }
    }
    return out;
  }

  /* Trading 212 pojmenovává tituly po svém, graf minulosti potřebuje
     burzovní zkratku. Najde se podle ISIN. */
  async function doplnSymboly() {
    for (const { id, isin } of I().tituly.filter((t) => !t.symbol && t.isin && !t.hledano)) {
      try {
        const nalez = await dotaz('/api/kurzy/hledej?q=' + encodeURIComponent(isin));
        const t = I().tituly.find((x) => x.id === id);
        if (!t) continue;
        if (nalez[0]?.symbol) t.symbol = nalez[0].symbol; else t.hledano = todayIso();
      } catch { /* příště */ }
    }
  }
  /* Podle ISIN se často najde jiná burza v jiné měně, Stuttgart nedává historii
     a některé firmy se nenajdou vůbec. Pak platí burza ze zkratky Trading 212,
     když sedí měna i cena. Ve stejné měně do vývoje nemluví přepočet kurzu. */
  const vMene = (t) => (t.mena === 'GBX' ? 'GBP' : t.mena);
  async function nahradSymboly() {
    const chci = I().tituly.filter((t) => t.zdroj === 't212' && (!t.symbol || I().hist[t.symbol]?.length === 0 || t.cenaMena !== vMene(t)))
      .map((t) => [t.id, vyp.symbolZTickeru(t.ticker)]).filter(([id, s]) => s && s !== I().tituly.find((t) => t.id === id).symbol);
    if (!chci.length) return;
    const out = await nactiKurzy(chci.map(([, s]) => s));
    for (const [id, s] of chci) {
      const t = I().tituly.find((x) => x.id === id), k = out[s];
      const sedi = t && k && !k.chyba && k.hist.length && k.currency === vMene(t) && (!t.kusy || !t.cena || t.mena === 'GBX' || Math.abs(k.price / t.cena - 1) < 0.05);
      if (sedi) Object.assign(t, { symbol: s, cenaMena: k.currency, cenaAt: k.at });
    }
    // Historie cen, které už žádný titul nepoužívá, jen zabírá místo.
    const platne = new Set(I().tituly.map((t) => t.symbol));
    for (const s of Object.keys(I().hist)) if (!s.endsWith('CZK=X') && !platne.has(s)) delete I().hist[s];
  }

  /* Denní ceny všeho, co jsem za poslední tři měsíce měl. Jsou u dat, ať je
     vidí i telefon, a drží se jich jen sto dní, ať data nenarostou. */
  async function nactiDenni() {
    const hranice = vyp.plusMesicu(todayIso(), -4);
    const nedavno = (t) => stavTitulu(t).kusy > 0 || I().pohyby.some((p) => p.titul === t.id && ['buy', 'sell'].includes(p.type) && p.date >= hranice);
    const moje = I().tituly.filter((t) => t.rezim === 'kusy' && t.symbol && nedavno(t));
    const fx = (t) => { const mena = t.cenaMena || t.mena; return mena && mena !== 'CZK' ? `${mena}CZK=X` : null; };
    const chci = [...new Set(moje.flatMap((t) => [t.symbol, fx(t)]).filter(Boolean))];
    if (!chci.length) return;
    const out = await dotaz('/api/kurzy/denni?s=' + encodeURIComponent(chci.join(',')));
    const stare = I().denni.rady || {};
    const rady = {};
    for (const s of chci) { const r = out[s]?.rada?.length ? out[s].rada : stare[s]; if (r) rady[s] = r; }
    // Dnešní cenu má Trading 212 dřív než zdroj historie. Stejná burza i měna, takže na sebe navazují.
    const ted = new Date();
    const cerstve = I().t212?.at && ted - Date.parse(I().t212.at) < 6e5 && ted.getHours() >= 9 && ![0, 6].includes(ted.getDay());
    if (cerstve) for (const t of moje) {
      if (t.zdroj !== 't212' || !(t.kusy > 0) || !t.cena || vMene(t) !== t.cenaMena || !rady[t.symbol]) continue;
      rady[t.symbol] = [...rady[t.symbol].filter(([den]) => den < todayIso()), [todayIso(), t.mena === 'GBX' ? t.cena / 100 : t.cena]];
    }
    I().denni = { at: ted.toISOString(), rady };
  }
  // Cena jednoho kusu v Kč po dnech.
  function radaKc(t) {
    const { rady = {} } = I().denni;
    const mena = t.cenaMena || t.mena;
    const fx = mena && mena !== 'CZK' ? rady[`${mena}CZK=X`] || [] : null;
    return (rady[t.symbol] || []).flatMap(([den, cena]) => {
      const f = fx ? vyp.nejpozdeji(fx, den)?.[1] : 1;
      return f ? [[den, cena * f]] : [];
    });
  }

  const menyTitulu = () => [...new Set(I().tituly.flatMap((t) => [t.mena === 'GBX' ? 'GBP' : t.mena, t.cenaMena, ...(t.fondy || []).map((f) => f.mena)]).filter((m) => m && m !== 'CZK'))].map((m) => `${m}CZK=X`);

  async function nactiT212() {
    const raw = await dotaz('/api/t212/nacti', { method: 'POST' });
    const mena = raw.souhrn?.currency;
    if (mena && mena !== 'CZK') await nactiKurzy([`${mena}CZK=X`]);
    const out = vyp.zTrading212(raw, kurz);
    const i = I();
    for (const t of i.tituly) if (t.zdroj === 't212') Object.assign(t, { kusy: 0, hodnota: 0, naklad: 0 });
    for (const t of out.tituly) {
      const old = i.tituly.find((x) => x.id === t.id);
      if (old) Object.assign(old, t, { nazev: old.vlastniNazev || t.nazev });
      else i.tituly.push({ ...t, rezim: 'kusy', druh: /ETF|UCITS|INDEX|FTSE|MSCI|S&P/i.test(t.nazev) ? 'etf' : 'akcie' });
    }
    // Ručně zapsané pohyby zůstanou, z Trading 212 platí vždycky jen čerstvě načtené.
    i.pohyby = [...i.pohyby.filter((p) => !p.id.startsWith('t212-')), ...out.pohyby];
    i.t212 = out.ucet;
    await doplnSymboly();
  }

  /* Ceny fondů z webu Consequ. Ven jde jen ISIN fondu, nikdy kusy ani částky. */
  const fondyConseq = () => I().tituly.flatMap((t) => t.fondy || []);
  async function nactiConseq() {
    const hledat = new Map(fondyConseq().map((f) => [f.isin, f.slug || '']));
    const nove = await Promise.all([...hledat].map(([isin, slug]) => dotaz(`/api/kurzy/conseq?isin=${isin}&fond=${slug}`).catch((chyba) => ({ isin, chyba }))));
    for (const n of nove) {
      if (n.chyba) continue;
      for (const f of fondyConseq()) if (f.isin === n.isin && (!f.cenaAt || n.at >= f.cenaAt)) Object.assign(f, { cena: n.cena, mena: n.mena, cenaAt: n.at, slug: n.slug, ter: n.ter ?? f.ter ?? null });
    }
    for (const t of I().tituly) if (t.fondy) prepoctiUcet(t);
    const spatne = nove.find((n) => n.chyba);
    if (spatne) throw spatne.chyba;
  }
  // Součet a poplatek fondů se drží i přímo u investice, počítá s nimi zbytek aplikace.
  function prepoctiUcet(t) {
    t.hodnota = hodnotaUctu(t, kurz);
    const vaha = (f) => f.kusy * f.cena * (f.mena === 'CZK' ? 1 : kurz(f.mena) || f.kurz || 0);
    const znam = t.fondy.filter((f) => f.ter != null);
    if (znam.length === t.fondy.length && sum(znam, vaha) > 0) t.ter = Math.round(sum(znam, (f) => vaha(f) * f.ter) / sum(znam, vaha) * 100) / 100;
  }

  async function obnov({ potichu = false } = {}) {
    if (!naPocitaci() || nacitam) return;
    nacitam = true;
    if (!potichu) api.renderAll();
    let chyba = '';
    try {
      t212Stav = await dotaz('/api/t212');
      if (t212Stav.pripojeno) { try { await nactiT212(); } catch (err) { chyba = err.message; } }
      const symboly = new Set([...I().tituly.map((t) => t.symbol).filter(Boolean), ...menyTitulu()]);
      if (symboly.size) {
        await nactiKurzy(symboly);
        const nove = menyTitulu().filter((m) => !I().hist[m]);
        if (nove.length) await nactiKurzy(nove);
        await nahradSymboly();
        try { await nactiDenni(); } catch (err) { console.warn('Denní ceny:', err.message); }
      }
      if (fondyConseq().length) { try { await nactiConseq(); } catch (err) { chyba = chyba || err.message; } }
      I().nacteno = new Date().toISOString();
    } catch (err) { chyba = chyba || err.message; }
    nacitam = false;
    fresh();
    zapisDen();
    api.save();
    api.renderAll();
    if (chyba) toast(chyba);
    else if (!potichu) toast('Hodnoty jsou aktuální');
  }

  /* Po spuštění: nejvýš jednou za hodinu, a jen když je co načítat. */
  async function start() {
    if (!naPocitaci()) return;
    try { t212Stav = await dotaz('/api/t212'); } catch { return; }
    if (t212Stav.pripojeno) api.renderAll();   // ukáže tlačítko u pohybů z banky
    const i = I();
    const stare = !i.nacteno || (!i.denni.at && i.tituly.some((t) => t.symbol)) || Date.now() - Date.parse(i.nacteno) > 36e5;
    if (stare && (t212Stav.pripojeno || i.tituly.some((t) => t.symbol || t.fondy))) obnov({ potichu: true });
  }

  function pripojT212() {
    form({
      title: 'Připojit Trading 212', color: 'blue', submit: 'Připojit',
      note: 'V aplikaci Trading 212 otevři Settings, API (Beta) a Generate API key. Zaškrtni jen čtení: Account data, Portfolio a History (Orders, Dividends, Transactions). Orders Execute a Pies Write nech vypnuté, pak s klíčem nikdo nic nekoupí, neprodá ani nevybere.',
      fields: [
        { key: 'key', label: 'API Key ID', type: 'heslo', required: true },
        { key: 'secret', label: 'Secret Key', type: 'heslo', required: true, hint: 'Trading 212 ho ukáže jen jednou. Oba klíče se zašifrují a zůstanou v tomhle počítači. Na GitHub ani do telefonu nejdou.' },
      ],
      onSave: (v) => {
        toast('Ověřuju klíč');
        dotaz('/api/t212', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: v.key, secret: v.secret }) })
          .then(() => { toast('Trading 212 je připojený, načítám historii'); return obnov({ potichu: true }); })
          .catch((err) => toast(err.message));
      },
    });
  }
  function odpojT212() {
    api.confirmDelete('Odpojit Trading 212? Klíč se z počítače smaže. Načtené nákupy a hodnoty v aplikaci zůstanou.', () => {
      dotaz('/api/t212', { method: 'DELETE' }).then((r) => { t212Stav = r; api.renderAll(); toast('Trading 212 je odpojený'); }).catch((e) => toast(e.message));
    });
  }

  /* ------------------------------------------------------------
     Formuláře
     ------------------------------------------------------------ */
  const KE_DNI = { key: 'at', label: 'Ke dni', type: 'datum', half: true };
  const cele = (x) => (x == null ? null : Math.round(x));

  function upravUcet(u) {
    form({
      title: u ? u.nazev : 'Nový účet', color: 'teal',
      fields: [
        { key: 'nazev', label: 'Název', required: true },
        { key: 'druh', label: 'Druh', type: 'volba', options: Object.entries(UCTY) },
        { key: 'zustatek', label: 'Kolik je na něm teď', type: 'kc', required: true, half: true }, KE_DNI,
      ],
      values: u ? { ...u, at: todayIso() } : { at: todayIso(), druh: 'sporici' },
      onSave: (v) => zmen((i) => {
        const cist = { nazev: v.nazev, druh: v.druh, zustatek: v.zustatek, at: v.at || todayIso() };
        if (u) Object.assign(i.ucty.find((x) => x.id === u.id), cist); else i.ucty.push({ id: uid(), ...cist });
      }, 'Uloženo'),
      onDelete: u && (() => zmen((i) => { i.ucty = i.ucty.filter((x) => x.id !== u.id); }, 'Účet je pryč')),
    });
  }
  const CENA = [
    { key: 'cena', label: 'Za kolik by se dnes prodalo', type: 'kc', half: true, hint: 'Stačí odhad podle inzerátů' },
    { key: 'pokles', label: 'Ztrácí na ceně ročně', type: 'procento', half: true, hint: 'Ojeté auto zhruba 10 až 15 %, byt 0 %' },
  ];
  const cistCenu = (v) => ({ cena: v.cena ?? null, cenaAt: v.cena == null ? null : todayIso(), pokles: Math.max(0, Math.min(99, v.pokles || 0)) });

  function upravVec(v) {
    form({
      title: v.nazev, color: 'blue',
      note: 'Do majetku se počítá hodnota bez toho, co na ni zbývá splatit. Dokud ji nevyplníš, nepočítá se nic z toho. Cenu pak sám postupně snižuju.',
      fields: [{ key: 'nazev', label: 'Název', required: true }, ...CENA],
      values: { nazev: v.nazev, cena: v.cenaTed, pokles: v.pokles },
      onSave: (x) => zmen(() => ulozVec(v.id, { nazev: x.nazev, ...cistCenu(x) }), 'Uloženo'),
      onDelete: () => zmen((i) => {
        i.veci = i.veci.filter((x) => x.id !== v.id);
        for (const d of i.dluhy) if (naCo(d) === v.id) d.vec = '';
      }, v.pujcky.length ? `${v.nazev}: odebráno, půjčky jsou zase obyčejný dluh` : 'Odebráno'),
    });
  }
  function upravDluh(d) {
    const nova = (v) => v.vec === '+';
    form({
      title: d ? d.nazev : 'Nový dluh', color: 'coral',
      note: 'Zbytek dluhu dál snižuju sám podle měsíční splátky. Přesné číslo najdeš ve smlouvě nebo v bance.',
      fields: [
        { key: 'nazev', label: 'Název', required: true },
        { key: 'zbyva', label: 'Kolik ještě dlužíš', type: 'kc', required: true, half: true }, KE_DNI,
        { key: 'splatka', label: 'Měsíční splátka', type: 'kc', half: true },
        { key: 'sazba', label: 'Úrok ročně', type: 'procento', half: true, hint: 'Bez úroku nech 0' },
        { key: 'vec', label: 'Co za ni vlastníš', type: 'volba', options: [['', 'Nic, je to obyčejný dluh'], ...seznamVeci().map((v) => [v.id, v.nazev]), ['+', 'Něco jiného, přidat']] },
        { key: 'novaVec', label: 'Co to je', required: true, when: nova, placeholder: 'třeba auto nebo byt' },
        ...CENA.map((f) => ({ ...f, when: nova })),
      ],
      values: d ? { ...d, zbyva: d.ted ?? d.zbyva, at: todayIso(), vec: d.vec || '', pokles: AUTO.pokles } : { at: todayIso(), sazba: 0, vec: '', pokles: AUTO.pokles },
      onSave: (v) => zmen((i) => {
        const cist = { nazev: v.nazev, zbyva: v.zbyva, at: v.at || todayIso(), splatka: v.splatka || 0, sazba: v.sazba || 0, vec: v.vec || '' };
        if (nova(v)) i.veci.push({ id: cist.vec = uid(), nazev: v.novaVec, ...cistCenu(v) });
        if (d) Object.assign(i.dluhy.find((x) => x.id === d.id), cist); else i.dluhy.push({ id: uid(), ...cist });
      }, 'Uloženo'),
      onDelete: d && (() => zmen((i) => { i.dluhy = i.dluhy.filter((x) => x.id !== d.id); }, 'Dluh je pryč')),
    });
  }

  function upravTitul(t) {
    const auto = t?.zdroj === 't212';
    const jeHodnota = (v) => v.rezim === 'hodnota';
    const zPrehledu = !!t?.fondy;   // hodnotu, datum a poplatek má z Consequ
    const stav = t && stavTitulu(t);
    form({
      title: t ? t.nazev : 'Přidat investici', color: 'blue',
      fields: [
        !t && { key: 'rezim', label: 'Jak ji sledovat', type: 'volba', options: [['hodnota', 'Zapíšu hodnotu (fond, penzijko, krypto)'], ['kusy', 'Podle nákupů a ceny na burze (ETF, akcie)']], predvypln: (r) => ({ druh: r === 'kusy' ? 'etf' : 'fond' }) },
        { key: 'nazev', label: 'Název', required: true, placeholder: 'třeba Vanguard FTSE All-World' },
        { key: 'druh', label: 'Druh', type: 'volba', options: Object.entries(DRUHY) },
        !auto && { key: 'symbol', label: 'Zkratka na burze nebo ISIN', when: (v) => !jeHodnota(v), placeholder: 'VWCE.DE', hint: 'Podle ní si stáhnu cenu.' },
        !auto && !zPrehledu && { key: 'hodnota', label: 'Hodnota teď', type: 'kc', half: true, when: jeHodnota, required: true },
        !auto && { key: 'vlozeno', label: 'Celkem vloženo', type: 'kc', half: true, when: jeHodnota, hint: zPrehledu ? VLOZENO : null },
        zPrehledu && { key: 'rozpocet', label: 'Vklady beru z rozpočtu', type: 'volba', options: volbyRozpoctu(t.rozpocet) },
        !auto && !zPrehledu && { key: 'hodnotaAt', label: 'Ke dni', type: 'datum', half: true, when: jeHodnota },
        !auto && { key: 'mesicne', label: 'Posílám měsíčně', type: 'kc', half: true, when: jeHodnota },
        !auto && { key: 'od', label: 'Začátek', type: 'datum', half: true, when: jeHodnota, hint: 'Pro výpočet výnosu za rok' },
        !auto && { key: 'do', label: 'Plánovaný konec', type: 'datum', half: true, when: jeHodnota, hint: 'Když je na dobu určitou' },
        !zPrehledu && { key: 'ter', label: 'Roční poplatek', type: 'procento', half: true, hint: 'U ETF se jmenuje TER' },
        { key: 'cilPodil', label: 'Cílový podíl', type: 'procento', half: true, hint: 'Pak poradím, kam poslat další peníze' },
      ].filter(Boolean),
      values: t
        ? { ...t, ...(t.rezim === 'hodnota' ? { hodnota: cele(stav.hodnota), vlozeno: cele(stav.naklad), hodnotaAt: todayIso() } : {}) }
        : { rezim: 'hodnota', druh: 'fond', hodnotaAt: todayIso() },
      onSave: (v) => {
        const cist = { nazev: v.nazev, druh: v.druh, ter: v.ter ?? null, cilPodil: v.cilPodil ?? null };
        if (auto) cist.vlastniNazev = v.nazev;
        else if (zPrehledu) {
          const rozpocet = v.rozpocet || null;
          Object.assign(cist, { ter: t.ter ?? null, rozpocet, vlozeno: v.vlozeno == null ? null : v.vlozeno - api.zaplacenoOd(rozpocet, t.hodnotaAt), mesicne: v.mesicne ?? null, od: v.od || null, do: v.do || null });
        }
        else if (jeHodnota(v)) Object.assign(cist, { hodnota: v.hodnota, vlozeno: v.vlozeno ?? null, hodnotaAt: v.hodnotaAt || todayIso(), mesicne: v.mesicne ?? null, od: v.od || null, do: v.do || null });
        else cist.symbol = v.symbol ? String(v.symbol).toUpperCase() : null;
        const id = t?.id || uid();
        const novySymbol = cist.symbol && cist.symbol !== t?.symbol;
        if (!t && !jeHodnota(v)) otevreny = id;
        zmen((i) => {
          if (t) Object.assign(i.tituly.find((x) => x.id === t.id), cist);
          else i.tituly.push({ id, zdroj: 'rucne', rezim: v.rezim, ...cist });
        }, 'Uloženo');
        if (novySymbol) overSymbol(id);
      },
      onDelete: t && !auto && (() => zmen((i) => { i.tituly = i.tituly.filter((x) => x.id !== t.id); i.pohyby = i.pohyby.filter((p) => p.titul !== t.id); }, 'Investice je pryč')),
    });
  }

  /* ---------- přehled účtu z Můj Conseq ---------- */
  const VLOZENO = 'Jen co se opravdu investovalo, bez vstupního poplatku.';
  const volbyRozpoctu = (ted) => [['', 'Nic, zapíšu je sám'], ...[...new Set([...api.sporeniRozpoctu(), ted].filter(Boolean))].map((x) => [x, x])];

  function nahrajConseq() {
    const input = h('input', { type: 'file', accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', multiple: true, hidden: true });
    input.addEventListener('change', async () => {
      const soubory = [...input.files];
      input.remove();
      const fronta = [];
      for (const f of soubory) {
        try { fronta.push({ ...(await ctiPrehled(await f.arrayBuffer())), at: isoDen(new Date(f.lastModified)) }); }
        catch (err) { toast(err.message); return; }
      }
      dalsiPrehled(fronta);
    });
    document.body.append(input);
    input.click();
  }
  const isoDen = (d) => { const dnes = todayIso(); const x = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; return x > dnes ? dnes : x; };

  /* Každý soubor je jedna smlouva. Kam patří, navrhnu sám, ale potvrzuje to člověk. */
  function dalsiPrehled(fronta) {
    const [p, ...zbytek] = fronta;
    if (!p) { if (naPocitaci()) obnov({ potichu: true }); return; }
    const kandidati = I().tituly.filter((t) => t.zdroj !== 't212' && t.rezim === 'hodnota');
    const muj = komuPatri(kandidati, p, (t) => stavTitulu(t).hodnota);
    const mam = kandidati.some((t) => t.fondy || /conseq/i.test(t.nazev));
    const stav = muj && stavTitulu(muj);
    const label = (t) => t.rozpocet || api.sporeniRozpoctu(t.id.slice(2)).find((x) => /conseq/i.test(x)) || '';
    const nova = (v) => v.kam === 'nova';
    form({
      title: 'Přehled z Consequ', color: 'blue', submit: zbytek.length ? 'Uložit a další' : 'Uložit',
      note: `${p.fondy.map((f) => `${f.nazev}: ${cislo(f.kusy, f.kusy % 1 ? 3 : 0)} ks`).join(', ')}. S hotovostí ${fmtCzk(p.hotovost)} celkem ${fmtCzk(p.celkem)}.`,
      fields: [
        { key: 'kam', label: 'Kam to patří', type: 'volba', options: [...kandidati.map((t) => [t.id, `${t.nazev}, teď ${fmtCzk(stavTitulu(t).hodnota)}`]), ['nova', 'Nová investice']] },
        { key: 'nazev', label: 'Název', required: true, half: true, when: nova },
        { key: 'druh', label: 'Druh', type: 'volba', half: true, when: nova, options: Object.entries(DRUHY) },
        { key: 'vlozeno', label: 'Celkem vloženo', type: 'kc', half: true, hint: `${VLOZENO} Bez toho nespočítám zisk.` },
        { key: 'at', label: 'Staženo dne', type: 'datum', half: true, required: true },
        { key: 'rozpocet', label: 'Další vklady beru z rozpočtu', type: 'volba', options: volbyRozpoctu(muj?.rozpocet) },
      ],
      values: {
        kam: muj?.id || 'nova', nazev: mam ? 'Conseq DIP' : 'Conseq', druh: mam ? 'dip' : 'fond', at: p.at,
        vlozeno: cele(stav?.naklad ?? null), rozpocet: muj ? label(muj) : '',
      },
      onSave: (v) => {
        zmen((i) => {
          let t = i.tituly.find((x) => x.id === v.kam);
          if (!t) i.tituly.push(t = { id: uid(), zdroj: 'rucne', rezim: 'hodnota', druh: v.druh, nazev: v.nazev, mesicne: null });
          const stare = new Map((t.fondy || []).map((f) => [f.isin, f]));
          t.fondy = p.fondy.map((f) => { const s = stare.get(f.isin); return { ...f, slug: s?.slug || null, ter: s?.ter ?? null, cenaAt: null }; });
          Object.assign(t, { hotovost: p.hotovost, hodnotaAt: v.at, vlozeno: v.vlozeno ?? null, rozpocet: v.rozpocet || null });
          prepoctiUcet(t);
        }, 'Přehled je uložený');
        // Až se tohle okno zavře, otevře se další smlouva.
        setTimeout(() => dalsiPrehled(zbytek), 0);
      },
    });
  }

  async function overSymbol(id) {
    if (!naPocitaci()) { toast('Cenu stáhne aplikace v počítači'); return; }
    const najdi = () => I().tituly.find((x) => x.id === id);
    try {
      let symbol = najdi().symbol;
      if (/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(symbol)) {
        const nalez = await dotaz('/api/kurzy/hledej?q=' + encodeURIComponent(symbol));
        if (!nalez.length) throw new Error('Podle ISIN jsem nic nenašel, zkus zkratku z burzy.');
        najdi().isin = symbol;
        symbol = najdi().symbol = nalez[0].symbol;
      }
      const out = await nactiKurzy([symbol]);
      if (out[symbol]?.chyba) throw new Error(`${symbol}: ${out[symbol].chyba}`);
      const t = najdi();
      if (t.mena !== 'CZK') await nactiKurzy([`${t.mena}CZK=X`]);
      toast(`${symbol}: ${cislo(t.cena, 2)} ${t.mena}`);
      fresh(); api.save(); api.renderAll();
    } catch (err) { toast(err.message); }
  }

  function novyPohyb(t) {
    form({
      title: 'Nákup nebo prodej', note: t.nazev, color: 'blue', submit: 'Zapsat',
      fields: [
        { key: 'type', label: 'Co', type: 'volba', options: [['buy', 'Nákup'], ['sell', 'Prodej'], ['dividend', 'Dividenda']] },
        { key: 'date', label: 'Kdy', type: 'datum', required: true, half: true },
        { key: 'czk', label: 'Celkem i s poplatkem', type: 'kc', required: true, half: true },
        { key: 'qty', label: 'Kusů', type: 'cislo', required: true, when: (v) => v.type !== 'dividend' },
      ],
      values: { type: 'buy', date: todayIso() },
      onSave: (v) => {
        const mam = stavTitulu(t).kusy || 0;
        if (v.type === 'sell' && v.qty > mam + 1e-6) return `Máš jen ${cislo(mam, 4)} ks`;
        zmen((i) => i.pohyby.push({ id: uid(), titul: t.id, type: v.type, date: v.date, czk: v.czk, qty: v.type === 'dividend' ? 0 : v.qty }), 'Zapsáno');
        return undefined;
      },
    });
  }

  function upravCil(c) {
    const jeCastka = (v) => v.typ === 'castka';
    const sporici = (v) => ['castka', 'rezerva'].includes(v.typ);
    const m = souhrn();
    const obalky = c ? stavObalek(I()).filter((o) => o.cil === c.id) : [];
    const radky = [...new Set([...m.plan.naCile.map((x) => x.label), c?.rozpocet].filter(Boolean))];
    form({
      title: c ? c.nazev : 'Nový cíl', color: 'teal',
      note: obalky.length ? `Plní se z ${obalky.length > 1 ? 'obálek' : 'obálky'} ${obalky.map((o) => o.nazev).join(', ')}.` : null,
      fields: [
        { key: 'nazev', label: 'Název', required: true, placeholder: 'třeba Nový objektiv' },
        !c && { key: 'typ', label: 'Druh', type: 'volba', options: [['castka', 'Naspořit částku'], ['rezerva', 'Rezerva na pár měsíců'], ['nezavislost', 'Brzký důchod'], ['foceni', 'Focení jako hlavní příjem']] },
        { key: 'cil', label: 'Kolik potřebuju', type: 'kc', when: jeCastka, required: true },
        { key: 'mesicu', label: 'Na kolik měsíců výdajů', type: 'cislo', when: (v) => v.typ === 'rezerva', required: true, hint: `Nutné výdaje máš ${fmtCzk(m.plan.nutne)} měsíčně. Vedle zaměstnání stačí 3 měsíce, než půjdeš na focení naplno, měj aspoň 6.` },
        { key: 'ucet', label: 'Kde ty peníze leží', type: 'volba', options: [['', 'Zapíšu sám'], ...I().ucty.map((u) => [u.id, u.nazev])], when: (v) => sporici(v) && !obalky.length, hint: 'Když je na jednom účtu víc cílů, plní se podle pořadí. Peníze odložené na daně se nepočítají.' },
        { key: 'mam', label: 'Už mám', type: 'kc', when: (v) => sporici(v) && !v.ucet && !obalky.length },
        { key: 'rozpocet', label: 'Kolik na něj měsíčně jde', type: 'volba', options: [['', 'Napíšu sám, nebo co zbyde'], ...radky.map((x) => [x, `Podle rozpočtu: ${x}`])], when: sporici, hint: 'Založ si v Měsíci ve Spoření řádek pro každý cíl a tady ho vyber.' },
        { key: 'pevne', label: 'Posílat pevně měsíčně', type: 'kc', when: (v) => sporici(v) && !v.rozpocet, hint: 'Prázdné: cíl dostane, co zbyde po cílech nad ním.' },
        { key: 'duchod', label: 'V kolika letech chci přestat', type: 'cislo', when: (v) => v.typ === 'nezavislost', half: true, unit: 'let' },
        { key: 'narozeni', label: 'Rok narození', type: 'cislo', when: (v) => v.typ === 'nezavislost', half: true },
        { key: 'vydaje', label: 'Kolik měsíčně potřebuju na život', type: 'kc', when: (v) => v.typ === 'nezavislost', hint: `Podle rozpočtu teď ${fmtCzk(m.plan.zivot)} bez splátek, spoření a podnikání.` },
        { key: 'vydajeFoceni', label: 'Kolik mi má měsíčně zbýt', type: 'kc', when: (v) => v.typ === 'foceni', hint: `Podle rozpočtu teď ${fmtCzk(m.plan.zivot + m.plan.splatkyCelkem)} i se splátkami, bez spoření.` },
        { key: 'naklady', label: 'Náklady na focení měsíčně', type: 'kc', when: (v) => v.typ === 'foceni', hint: 'Programy, technika, doprava, reklama' },
      ].filter(Boolean),
      values: {
        typ: 'castka', ...(c || {}), ucet: c?.ucet || '', rozpocet: c?.rozpocet || '',
        duchod: S().duchod, narozeni: S().narozeni, vydaje: vydajeNaZivot(),
        vydajeFoceni: c?.vydajeFoceni ?? m.plan.zivot + m.plan.splatkyCelkem, naklady: c?.naklady ?? m.plan.podnikani,
      },
      onSave: (v) => {
        if (v.typ === 'nezavislost' && v.narozeni && (v.narozeni < 1930 || v.narozeni > Number(todayIso().slice(0, 4)) - 10)) return 'Rok narození piš celý, třeba 1998';
        zmen((i) => {
          const cist = { nazev: v.nazev, typ: v.typ };
          if (sporici(v)) Object.assign(cist, { ucet: v.ucet || null, mam: v.ucet ? null : v.mam ?? null, pevne: v.pevne ?? null, rozpocet: v.rozpocet || null });
          if (jeCastka(v)) cist.cil = v.cil;
          if (v.typ === 'rezerva') cist.mesicu = v.mesicu;
          if (v.typ === 'foceni') Object.assign(cist, { naklady: v.naklady, vydajeFoceni: v.vydajeFoceni });
          if (v.typ === 'nezavislost') Object.assign(i.settings, { duchod: v.duchod || 50, narozeni: v.narozeni, vydaje: v.vydaje });
          if (c) Object.assign(i.cile.find((x) => x.id === c.id), cist); else i.cile.push({ id: uid(), ...cist });
        }, 'Uloženo');
        return undefined;
      },
      onDelete: c && (() => zmen((i) => { i.cile = i.cile.filter((x) => x.id !== c.id); for (const o of i.obalky) if (o.cil === c.id) o.cil = null; }, 'Cíl je pryč')),
    });
  }

  /* ------------------------------------------------------------
     Cíle: kolik mám, kolik chci, kdy to bude
     ------------------------------------------------------------ */
  const vek = () => (S().narozeni ? Number(todayIso().slice(0, 4)) - S().narozeni : null);
  const vydajeNaZivot = () => S().vydaje ?? souhrn().plan.zivot;
  const realVynos = () => vyp.cistyVynos({ vynos: S().vynos / 100, poplatek: S().poplatek / 100, inflace: S().inflace / 100 }, true);
  const mesicneInvest = () => S().mesicne ?? souhrn().plan.invest;
  const mesicneNaCile = () => S().naCile ?? souhrn().plan.sporeni;
  const kdyVek = (mes) => {
    if (!Number.isFinite(mes)) return 'takhle nevychází';
    const v = vek();
    if (v != null) return v + mes / 12 > 90 ? 'takhle nevychází' : `v ${Math.floor(v + mes / 12)} letech`;
    return mes > 720 ? 'za víc než 60 let' : `za ${rokText(Math.ceil(mes / 12))}`;
  };
  // Kolik je na účtu opravdu volných peněz: bez toho, co patří státu.
  const volneNaUctu = (u) => Math.max(0, (u.zustatek || 0) - (souhrn().dane.ucet && u.id === 'u-' + souhrn().dane.ucet ? souhrn().dane.odlozeno : 0));

  // Kolik na cíl chodí měsíčně: podle řádku v rozpočtu, nebo pevná částka.
  const mesicneNa = (c) => (c.rozpocet ? sum(souhrn().plan.naCile.filter((x) => x.label === c.rozpocet), (x) => x.castka) : c.pevne || 0);

  function cile(naCile = mesicneNaCile()) {
    const m = souhrn();
    const zbyva = new Map(m.ucty.map((u) => [u.id, volneNaUctu(u)]));
    // Obálka, která patří k cíli, plní jen jeho. O zbytek účtu se cíle dělí podle pořadí.
    const zObalek = new Map();
    const cile = new Set(I().cile.map((c) => c.id));
    for (const o of stavObalek(I())) if (o.cil && cile.has(o.cil) && !o.dane) zObalek.set(o.cil, (zObalek.get(o.cil) || 0) + o.stav);
    const spor = m.ucty.find((u) => u.druh === 'sporici');
    if (spor) zbyva.set(spor.id, Math.max(0, zbyva.get(spor.id) - sum([...zObalek.values()], (x) => x)));
    const penize = new Map();
    for (const c of I().cile) {
      if (!['castka', 'rezerva'].includes(c.typ)) continue;
      const cil = c.typ === 'rezerva' ? Math.round((c.mesicu || 3) * m.plan.nutne) : c.cil || 0;
      let mam = c.mam || 0;
      if (zObalek.has(c.id)) mam = Math.max(0, zObalek.get(c.id));
      else if (c.ucet) {
        // Jeden účet, víc cílů: každá koruna se počítá jen jednou.
        mam = Math.min(zbyva.get(c.ucet) || 0, cil);
        zbyva.set(c.ucet, (zbyva.get(c.ucet) || 0) - mam);
      }
      penize.set(c.id, { cil, mam });
    }
    const plan = vyp.planCilu([...penize].filter(([, p]) => p.cil).map(([id, p]) => ({ id, ...p, pevne: mesicneNa(I().cile.find((c) => c.id === id)) })), naCile);
    // Peníze ostatních cílů jsou v nouzi taky po ruce.
    const vNouzi = (id) => sum([...penize].filter(([k]) => k !== id && I().cile.find((c) => c.id === k).typ === 'castka'), ([, p]) => p.mam);
    return I().cile.map((c) => {
      if (penize.has(c.id)) {
        const { cil, mam } = penize.get(c.id);
        const color = c.typ === 'rezerva' ? 'teal' : 'green';
        if (!cil) return { c, podil: 0, mam, text: 'doplň, kolik potřebuješ', kdy: '', mesicu: null, color, chybi: true };
        const mes = plan.get(c.id);
        return { c, cil, mam, podil: mam / cil, mesicu: mes, color, text: `${fmtCzk(mam)} z ${fmtCzk(cil)}${c.typ === 'rezerva' && vNouzi(c.id) >= 1 ? `, v nouzi i ${fmtCzk(vNouzi(c.id))} z dalších cílů` : ''}`, kdy: mes === 0 ? 'hotovo' : kdyMesic(mes) || 'takhle nevychází' };
      }
      if (c.typ === 'nezavislost') {
        const cil = vyp.cilNezavislosti(vydajeNaZivot(), S().mira / 100);
        const mes = vyp.mesicuDoCile({ cil, start: m.hodnota, mesicne: mesicneInvest(), rocne: realVynos() });
        return { c, cil, mam: m.hodnota, podil: cil ? m.hodnota / cil : 0, mesicu: mes, color: 'blue', text: `${kratce(m.hodnota)} z ${kratce(cil)} Kč`, kdy: kdyVek(mes) };
      }
      const rok = Number(todayIso().slice(0, 4));
      const naklady = c.naklady ?? m.plan.podnikani;
      const cisty = c.vydajeFoceni ?? m.plan.zivot + m.plan.splatkyCelkem;
      const obrat = potrebnyObrat({ rok, cisty: cisty * 12, vydaje: naklady * 12 }) / 12;
      const mam = m.plan.foceniMesicne;
      return { c, cil: obrat, mam, podil: mam / obrat, mesicu: null, color: 'amber', text: `${fmtCzk(mam)} z ${fmtCzk(Math.round(obrat / 100) * 100)} měsíčně`, kdy: mam >= obrat ? 'vychází' : 'průměr', obrat, naklady, cisty };
    });
  }

  function kartaCile(x) {
    return h('button', { type: 'button', class: 'goal', color: x.color, onclick: () => upravCil(x.c) },
      h('span', { class: 'goal-head' }, h('b', { text: x.c.nazev }), h('span', { text: x.chybi ? '' : `${Math.min(999, Math.round(x.podil * 100))} %` })),
      bar(x.podil, x.c.nazev),
      h('span', { class: 'goal-foot' }, h('span', { text: x.text }), h('strong', { text: x.kdy })));
  }

  /* ------------------------------------------------------------
     Výhled celého majetku (pro Přehled): investice rostou, hotovost
     přibývá, dluhy ubývají, věci stárnou. V dnešních cenách.
     ------------------------------------------------------------ */
  function vyhled(roky) {
    const m = souhrn();
    const s = S();
    const p = vyp.predpoved({ start: m.hodnota, mesicne: mesicneInvest(), roky, vynos: s.vynos / 100, poplatek: s.poplatek / 100, inflace: s.inflace / 100, kolisani: s.kolisani / 100, realne: true });
    // Hodnota věci se od dluhu odečte. Věc bez známé hodnoty se nepočítá, ani půjčky na ni.
    const veci = m.veci.filter((v) => v.moje != null);
    const dluhZa = (mes) => sum(m.dluhy.filter((d) => d.ted > 0 && (!d.vec || veci.some((v) => v.id === d.vec))), (d) => {
      let x = d.ted;
      for (let k = 0; k < mes && x > 0; k++) x = Math.max(0, x * (1 + (d.sazba || 0) / 1200) - (d.splatka || 0));
      return x;
    }) - sum(veci, (v) => v.cenaTed * (1 - (v.pokles || 0) / 100) ** (mes / 12)) + (mes ? 0 : m.dane.dluh);
    const infl = (mes) => (1 + s.inflace / 100) ** (-mes / 12);
    // Úspory na účtu inflace ujídá, ledaže ji spořicí účet zhruba dorovná.
    const zaklad = (mes) => m.hotovost - (mes ? m.dane.dluh : 0) + mes * mesicneNaCile() - dluhZa(mes) * infl(mes);
    return p.body.map((b) => { const z = zaklad(b.m); return { m: b.m, stred: b.stred + z, spatne: b.spatne + z, dobre: b.dobre + z, vlozeno: b.vlozenoReal + z }; });
  }

  const trh = createTrh(api, { I, S, form, zmen, souhrn, cile, dotaz, naPocitaci });

  /* ------------------------------------------------------------
     Vykreslení
     ------------------------------------------------------------ */
  function render(host) {
    fresh();
    ensure();
    const m = souhrn();
    const obsah = { portfolio: renderPortfolio, trh: trh.render, predpoved: renderPredpoved, cile: renderCile, dane: renderDane }[tab](m);
    const lzeObnovit = tab === 'portfolio' && naPocitaci() && (t212Stav?.pripojeno || I().tituly.some((t) => t.symbol || t.fondy));
    host.replaceChildren(
      h('div', { class: 'view-bar' },
        seg([['portfolio', 'Portfolio'], ['trh', 'Trh'], ['predpoved', 'Předpověď'], ['cile', 'Cíle'], ['dane', 'Daně']], tab, (k) => { tab = k; api.renderAll(); scrollTo(0, 0); }, 'Části investic'),
        h('div', { class: 'view-actions' },
          lzeObnovit && h('button', { type: 'button', class: 'btn btn-quiet', disabled: nacitam, onclick: () => obnov() }, ico('i-repeat'), nacitam ? 'Načítám' : 'Aktualizovat'),
          tab === 'trh' && trh.akce(),
          tab === 'portfolio' && btn('Přidat investici', () => upravTitul(null), { kind: 'primary', icon: 'i-plus' }),
          tab === 'cile' && btn('Nový cíl', () => upravCil(null), { kind: 'primary', icon: 'i-plus' }))),
      ...obsah.filter(Boolean));
  }

  /* ---------- Portfolio ---------- */
  function renderPortfolio(m) {
    const i = I();
    const out = [];
    if (!m.hodnota) {
      out.push(panel({ title: 'Tady uvidíš, co všechno máš a jak to roste', color: 'blue', cls: 'panel-start' },
        h('ol', { class: 'steps' },
          h('li', null, h('b', { text: 'Připoj Trading 212' }), h('span', { text: 'Nákupy, dividendy i ceny se pak načítají samy. Klíč jen pro čtení vytvoříš v jejich aplikaci za minutu.' })),
          h('li', null, h('b', { text: 'Doplň, co je jinde' }), h('span', { text: 'U fondu, penzijka nebo krypta zapíšeš hodnotu a kolik jsi vložil.' }))),
        h('div', { class: 'row-actions' },
          naPocitaci() && !t212Stav?.pripojeno && btn('Připojit Trading 212', pripojT212, { kind: 'primary' }),
          btn('Přidat ručně', () => upravTitul(null)),
          !naPocitaci() && h('p', { class: 'hint', text: 'Trading 212 se připojuje v počítači, sem se hodnoty přenesou samy.' }))));
    } else {
      const ztrata = m.zisk < 0;
      out.push(veta(`V investicích máš ${fmtCzk(m.hodnota)}.`, m.ziskZ > 0 ? `O ${fmtCzk(Math.abs(m.zisk))} ${ztrata ? 'míň' : 'víc'}, než jsi vložil.` : null));
      const znam0 = m.naklad > 0;   // bez vložené částky by zisk nedával smysl
      const znamZisk = m.ziskZ > 0;
      const cenyZe = m.drzim.map((s) => (s.t.zdroj === 't212' ? i.t212?.at : s.t.cenaAt)).filter(Boolean).sort().pop() || i.nacteno;
      const chybiU = m.bezVkladu.map((s) => s.t.nazev).join(', ');
      const zKusu = m.drzim.filter((s) => s.t.rezim === 'kusy' && s.zisk != null);
      const zAkcii = zKusu.length && m.drzim.some((s) => s.t.rezim !== 'kusy' && s.zisk != null) ? `, z toho akcie ${znam(sum(zKusu, (s) => s.zisk))}` : '';
      out.push(h('div', { class: 'tiles' },
        tile({ icon: 'c-chart', color: 'blue', label: 'Hodnota', value: fmtCzk(m.hodnota), note: cenyZe ? `ceny z ${fmtDate(cenyZe.slice(0, 10))}` : 'podle toho, co jsi zapsal' }),
        tile({ icon: 'c-wallet', color: 'teal', label: 'Vložil jsi', value: znam0 ? fmtCzk(m.naklad) : 'doplň', note: !znam0 ? 'kolik jsi vložil, zapíšeš v úpravách' : chybiU ? `bez ${chybiU}, tam vklad doplň` : `teď posíláš ${fmtCzk(mesicneInvest())} měsíčně` }),
        tile({ icon: ztrata ? 'i-alert' : 'i-plus', color: ztrata ? 'coral' : 'green', label: ztrata ? 'Zatím ztráta' : 'Zisk', value: znamZisk ? znam(m.zisk) : 'zatím nevím', note: !znamZisk ? (znam0 ? 'chybí cena z burzy' : 'chybí, kolik jsi vložil') : `${pct(m.zisk / m.ziskZ)}${zAkcii || ' z vložených peněz'}${chybiU ? `, bez ${chybiU}` : ''}` }),
        tile({ icon: 'i-repeat', color: 'amber', label: 'Výnos za rok', value: m.rocne == null ? 'zatím nejde' : pct(m.rocne), note: m.rocne == null ? 'chce to aspoň měsíc historie' : 'průměr od prvního nákupu' })));
    }
    const akcie = m.drzim.filter((s) => s.t.rezim === 'kusy');
    const ostatni = m.drzim.filter((s) => s.t.rezim !== 'kusy');
    if (akcie.length) {
      out.push(renderAkcie(m, akcie));
      if (ostatni.length) out.push(panel({ title: 'Fondy a ostatní', note: ostatni.some((s) => s.t.fondy) ? 'Zisk je bez vstupních poplatků, vidíš, jak si vedou samotné fondy' : null }, seznamTitulu(m, ostatni)));
    } else {
      if (m.hodnota) out.push(grafPortfolia(m));
      out.push(panel({ title: 'Co držím', note: m.drzim.length ? 'Kliknutím otevřeš podrobnosti' : null }, seznamTitulu(m, m.drzim)));
    }
    out.push(renderSlozeni(m));
    if (naPocitaci()) out.push(renderT212());
    out.push(renderConseq());
    return out;
  }

  /* ---------- akcie a ETF: jak se vyvíjejí ---------- */
  const OBDOBI = {
    tyden: ['Týden', 'Za týden', (d) => new Date(Date.parse(d) - 7 * 864e5).toISOString().slice(0, 10)],
    mesic: ['Měsíc', 'Za měsíc', (d) => vyp.plusMesicu(d, -1)],
    ctvrt: ['3 měsíce', 'Za 3 měsíce', (d) => vyp.plusMesicu(d, -3)],
    vse: ['Od začátku', 'Od začátku'],
  };
  const sPct = (x) => `${x >= 0.0005 ? '+' : ''}${pct(x)}`;
  const bezRoku = (iso) => fmtDate(iso).replace(/ \d{4}$/, '');

  function renderAkcie(m, moje) {
    const dnes = todayIso();
    const vstup = m.vsechny.filter((s) => s.t.rezim === 'kusy').map((s) => ({ id: s.t.id, rada: radaKc(s.t), txs: I().pohyby.filter((p) => p.titul === s.t.id) }));
    const posledni = vstup.flatMap((t) => t.rada.slice(-1).map((r) => r[0])).sort().pop();
    const lzeDny = vstup.some((t) => t.rada.length > 1 && moje.some((s) => s.t.id === t.id));
    const klic = lzeDny ? obdobi : 'vse';
    const v = klic === 'vse' ? null : vyp.vyvojDenni(vstup, OBDOBI[klic][2](dnes));
    const den = lzeDny ? vyp.vyvojDenni(vstup, new Date(Date.parse(posledni) - 864e5).toISOString().slice(0, 10)) : null;
    const hodnota = sum(moje, (s) => s.hodnota);
    const znamy = moje.filter((s) => s.zisk != null);
    const zisk = sum(znamy, (s) => s.zisk), naklad = sum(znamy, (s) => s.naklad);
    const prodano = sum(m.vsechny.filter((s) => s.t.rezim === 'kusy'), (s) => sum(s.prodeje, (p) => p.prijem - p.naklad));
    const zProdanych = v ? sum([...v.tituly].filter(([id]) => !moje.some((s) => s.t.id === id)), ([, x]) => x.zisk) : prodano;
    const hlavni = v ? { zisk: v.zisk, podil: v.zaklad ? v.zisk / v.zaklad : null } : { zisk, podil: naklad ? zisk / naklad : null };
    const cislo1 = (popis, n, pod, cls) => h('div', null, h('span', { class: 'lab', text: popis }), h('strong', { class: `${cls} ${n.cls || ''}`.trim() }, cls === 'big' ? tecky(n.text) : n.text), pod && h('span', { class: 'lab', text: pod }));
    const vynechano = [...new Set([...(v?.chybi || []), ...(den?.chybi || [])])].map((id) => m.vsechny.find((s) => s.t.id === id).t.nazev);
    const graf = v && v.dny.length > 1 ? [
      timeChart({
        x: v.dny.map((d) => vyp.dnuMezi('2020-01-01', d)), height: 260, odNuly: false, fmt: fmtCzk, label: 'Hodnota akcií po dnech',
        popisX: (n) => fmtDate(zDnu(n)), osaY: (n) => Math.round(n).toLocaleString('cs-CZ'),
        osaX: v.dny.map((d) => [vyp.dnuMezi('2020-01-01', d), bezRoku(d)]),
        series: [{ name: 'Kdyby se ceny nehnuly', color: 'ink-2', values: v.bezPohybu, width: 2, dash: '5 5' }, { name: 'Hodnota', color: 'blue', values: v.hodnota, width: 3 }],
      }),
      legend([['blue', 'hodnota'], ['ink-2', 'kdyby se ceny nehnuly, jen tvoje vklady']]),
    ] : grafMesicu(m);
    return panel({
      title: 'Akcie a ETF', cls: 'panel-akcie',
      note: 'Zisk a ztráta jen z pohybu cen, vklady se do nich nepočítají',
      action: lzeDny && seg(Object.entries(OBDOBI).map(([k, x]) => [k, x[0]]), klic, (k) => { obdobi = k; api.renderAll(); }, 'Období'),
    },
      h('div', { class: 'big-row' },
        cislo1(OBDOBI[klic][1], { text: znam(hlavni.zisk), cls: trida(hlavni.zisk) }, [hlavni.podil != null && sPct(hlavni.podil), Math.abs(zProdanych) >= 1 && `${v ? 'z toho' : 'k tomu'} prodané ${znam(zProdanych)}`].filter(Boolean).join(', '), 'big'),
        den?.tituly.size > 0 && cislo1(posledni === dnes ? 'Dnes' : `Poslední den, ${bezRoku(posledni)}`, { text: znam(den.zisk), cls: trida(den.zisk) }, den.zaklad ? sPct(den.zisk / den.zaklad) : '', 'mid'),
        cislo1('Hodnota teď', { text: fmtCzk(hodnota) }, v && naklad ? `od nákupu ${znam(zisk)}` : '', 'mid')),
      graf,
      vynechano.length > 0 && h('p', { class: 'fine', text: `Bez ${vynechano.join(', ')}, denní ceny k tomu nemám.` }),
      seznamTitulu(m, moje, v, den, posledni));
  }
  const zDnu = (n) => new Date(Date.UTC(2020, 0, 1 + n)).toISOString().slice(0, 10);

  /* v: vývoj za zvolené období, den: za poslední obchodní den (jen akcie a ETF) */
  function seznamTitulu(m, list, v = null, den = null, posledni = null) {
    if (!list.length) return h('p', { class: 'empty', text: 'Zatím nic. Přidej první investici.' });
    return h('div', { class: 'rows' }, [...list].sort((a, b) => (b.hodnota || 0) - (a.hodnota || 0)).map((s) => {
      const { t } = s;
      const on = otevreny === t.id;
      const za = v?.tituly.get(t.id);
      const d = den?.tituly.get(t.id);
      const popis = [
        DRUHY[t.druh] || 'Investice',
        d && d.naposledy === posledni && d.podil != null ? `${posledni === todayIso() ? 'dnes' : bezRoku(posledni)} ${sPct(d.podil)}` : null,
        s.kusy ? `${cislo(s.kusy, s.kusy % 1 ? 3 : 0)}\u00a0ks` : null,
        t.fondy ? cenyFondu(t) : null, s.odhad && (t.fondy ? 'i s vklady z rozpočtu od posledního přehledu' : 'vklady od zápisu přičítám sám'), s.bezCeny && s.kusy > 0 && 'cena chybí, počítám s nákupní',
      ].filter(Boolean).join(' · ');
      return [
        h('button', { type: 'button', class: 'row row-hold', 'aria-expanded': String(on), onclick: () => { otevreny = on ? null : t.id; api.renderAll(); } },
          icoBox(IKONY[t.druh] || 'c-chart'),
          h('span', { class: 'row-main' }, h('b', { text: t.nazev }), h('span', { text: popis })),
          s.hodnota == null
            ? h('span', { class: 'row-num' }, h('b', { class: 'todo-text', text: 'doplň hodnotu' }))
            : [za
              ? h('span', { class: 'row-vyvoj' }, krivka(za.ceny.filter((c) => c != null)),
                h('span', { class: 'row-num' }, h('b', { class: trida(za.zisk), text: znam(Math.round(za.zisk)) }), h('span', { text: `${OBDOBI[obdobi][1].toLowerCase()}${za.podil == null ? '' : ` ${sPct(za.podil)}`}` })))
              : h('span', { class: 'row-num row-share' }, h('b', { text: m.hodnota ? pct(s.hodnota / m.hodnota, 0) : '' }), h('span', { text: 'portfolia' })),
            h('span', { class: 'row-num' }, h('b', { text: fmtCzk(s.hodnota) }), s.zisk != null && h('span', { class: trida(s.zisk) }, `${za ? 'celkem ' : ''}${znam(s.zisk)}`, s.naklad > 0 && h('span', { class: 'row-pct', text: ` (${pct(s.zisk / s.naklad)})` })))]),
        on && detailTitulu(s),
      ];
    }));
  }

  const cenyFondu = (t) => { const d = t.fondy.map((f) => f.cenaAt).filter(Boolean).sort(); return d.length ? `cena z ${fmtDate(d[0])}` : 'cena z přehledu'; };

  function detailTitulu(s) {
    const { t } = s;
    const dnes = todayIso();
    const r = s.bezCeny ? null : vyp.xirr(s.toky, s.hodnota || 0, dnes);
    const cenaKus = s.kusy ? s.hodnota / s.kusy : 0;
    const bezDane = (l) => vyp.plusMesicu(l.date, 36);
    const volne = sum(s.otevrene.filter((l) => dnes > bezDane(l)), (l) => l.qty * cenaKus);
    const doKonce = t.do && t.do > dnes ? Math.max(1, Math.round(vyp.dnuMezi(dnes, t.do) / 30.44)) : 0;
    let konec = null;
    if (doKonce && s.hodnota != null) {
      const p = vyp.predpoved({ start: s.hodnota, mesicne: t.mesicne || 0, roky: doKonce / 12, vynos: S().vynos / 100, poplatek: (t.ter ?? 1.5) / 100, inflace: 0, kolisani: S().kolisani / 100, realne: false });
      konec = h('p', { class: 'note', text: `Vložíš do konce ${fmtCzk((s.naklad ?? s.hodnota) + doKonce * (t.mesicne || 0))}. Vyjít z toho může kolem ${naTisice(p.konec.stred)}, při špatném vývoji ${naTisice(p.konec.spatne)}${t.ter == null ? ' (počítám s poplatkem 1,5 %, přesný doplň v úpravách)' : ''}. Peníze na pevný termín stojí za to poslední 2 až 3 roky postupně přesouvat na spořicí účet. Vklady mladší než 3 roky se daní, ledaže celý rok prodáš nejvýš za 100 000 Kč.` });
    }
    const loty = [...s.otevrene].reverse();
    return h('div', { class: 'detail' },
      fakta([
        ['Výnos za rok', r == null ? 'zatím nejde spočítat' : pct(r)],
        t.rezim === 'kusy' && ['Dividendy celkem', fmtCzk(s.dividendy)],
        t.rezim === 'kusy' && ['Bez daně už můžeš prodat', fmtCzk(volne)],
        t.ter != null && ['Poplatek', `${cislo(t.ter, 2)} %, asi ${fmtCzk((s.hodnota || 0) * t.ter / 100)} ročně`],
        t.mesicne && ['Měsíčně', fmtCzk(t.mesicne)],
        t.do && ['Konec', `${fmtDate(t.do)}${doKonce ? `, za ${mesicText(doKonce)}` : ''}`],
      ]),
      konec,
      t.fondy && h('div', { class: 'mini-wrap' }, h('table', { class: 'mini' },
        h('thead', null, h('tr', null, ['Fond', 'Kusů', 'Hodnota', 'Cena', 'Ke dni'].map((x) => h('th', { text: x })))),
        h('tbody', null,
          t.fondy.map((f) => h('tr', null,
            h('td', { text: f.nazev }), h('td', { text: cislo(f.kusy, f.kusy % 1 ? 3 : 0) }), h('td', { text: fmtCzk(hodnotaUctu({ fondy: [f] }, kurz)) }),
            h('td', { text: `${cislo(f.cena, f.cena < 100 ? 4 : 2)} ${f.mena === 'CZK' ? 'Kč' : f.mena}` }), h('td', { text: fmtDate(f.cenaAt || t.hodnotaAt) }))),
          h('tr', null, h('td', { text: 'Hotovost na účtu' }), h('td'), h('td', { text: fmtCzk(t.hotovost || 0) }), h('td'), h('td', { text: fmtDate(t.hodnotaAt) }))))),
      loty.length > 0 && h('details', null, h('summary', { text: `Nákupy, které držíš (${loty.length})` }),
        h('div', { class: 'mini-wrap' }, h('table', { class: 'mini' },
          h('thead', null, h('tr', null, ['Koupeno', 'Kusů', 'Za', 'Teď', 'Bez daně od'].map((x) => h('th', { text: x })))),
          h('tbody', null, loty.slice(0, 120).map((l) => h('tr', null,
            h('td', { text: fmtDate(l.date) }), h('td', { text: cislo(l.qty, 3) }), h('td', { text: fmtCzk(l.czk) }),
            h('td', { class: trida(l.qty * cenaKus - l.czk), text: fmtCzk(l.qty * cenaKus) }),
            h('td', { text: bezDane(l) < dnes ? 'už teď' : fmtDate(bezDane(l)) }))))))),
      h('div', { class: 'row-actions' },
        t.fondy ? btn('Nahrát nový přehled', nahrajConseq, { kind: 'primary' }) : t.rezim === 'hodnota' ? btn('Zapsat novou hodnotu', () => upravTitul(t), { kind: 'primary' }) : t.zdroj !== 't212' && btn('Zapsat nákup nebo prodej', () => novyPohyb(t), { kind: 'primary' }),
        (t.fondy || t.rezim !== 'hodnota') && btn('Upravit', () => upravTitul(t))));
  }

  /* Minulost portfolia: kolik kusů jsem měl který měsíc krát tehdejší cena.
     Kde cena chybí, bere se nákupní, aby čára neposkočila. */
  function grafMesicu(m) {
    const i = I();
    const poh = i.pohyby.filter((p) => ['buy', 'sell', 'split'].includes(p.type));
    const dnes = todayIso();
    const idx = (iso) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
    const x = [], hod = [], vloz = [];
    if (poh.length) {
      const od = idx(poh.reduce((a, p) => (p.date < a ? p.date : a), dnes)), ted = idx(dnes);
      for (let n = od; n <= ted; n++) {
        const ym = `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
        let H = 0, V = 0;
        for (const s of m.vsechny) {
          if (s.t.rezim !== 'kusy') continue;
          const { otevrene } = n === ted ? s : vyp.nakupy(poh.filter((p) => p.titul === s.t.id && p.date <= ym + '-31'));
          const nak = sum(otevrene, (l) => l.czk);
          const cena = n === ted ? null : i.hist[s.t.symbol]?.filter((q) => q[0] <= ym).pop()?.[1];
          const k = kurz(s.t.cenaMena || s.t.mena, ym + '-28');
          H += n === ted ? s.hodnota || 0 : cena && k ? sum(otevrene, (l) => l.qty) * cena * k : nak;
          V += nak;
        }
        x.push(n); hod.push(H); vloz.push(V);
      }
    }
    if (x.length < 2) return null;
    const osa = x.length < 18 ? x.map((n) => [n, n % 12 === 0 || n === x[0] ? String(Math.floor(n / 12)) : `${(n % 12) + 1}.`]) : x.filter((n) => n % 12 === 0).map((n) => [n, String(n / 12)]);
    return grafVkladu(x, hod, vloz, (n) => `${MESICE[n % 12]} ${Math.floor(n / 12)}`, osa);
  }
  // Fondy s ručně psanou hodnotou: z denních záznamů.
  function grafPortfolia() {
    const z = I().historie.filter((q) => q.invest);
    if (z.length < 2) return null;
    const dny = z.map((q) => vyp.dnuMezi('2020-01-01', q.id));
    const osa = [...new Set([0, 0.5, 1].map((q) => dny[Math.round(q * (dny.length - 1))]))].map((d) => [d, fmtDate(zDnu(d))]);
    return panel({ title: 'Jak to roste' }, grafVkladu(dny, z.map((q) => q.invest), z.map((q) => q.vlozeno), (d) => fmtDate(zDnu(d)), osa));
  }
  const grafVkladu = (x, hod, vloz, popisX, osaX) => [
    timeChart({ x, popisX, osaX, fmt: fmtCzk, label: 'Hodnota investic a vložené peníze v čase', height: 280, series: [
      { name: 'Vloženo', color: 'ink-2', values: vloz, width: 2, dash: '5 5' },
      { name: 'Hodnota', color: 'blue', values: hod, width: 3, fill: 0.18 },
    ] }),
    legend([['blue', 'hodnota'], ['ink-2', 'kolik jsi vložil']]),
  ];

  function renderSlozeni(m) {
    const s = m.drzim.filter((x) => x.hodnota > 0);
    if (!s.length) return null;
    const barvy = ['blue', 'amber', 'teal', 'coral', 'green'];
    const druhy = Object.keys(DRUHY).map((d) => [d, sum(s.filter((x) => x.t.druh === d), (x) => x.hodnota)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    const barva = (k) => barvy[k % barvy.length];
    const vklad = mesicneInvest();
    const kam = [...vyp.rozdelVklad(s.map((x) => ({ id: x.t.id, hodnota: x.hodnota, cil: (x.t.cilPodil || 0) / 100 })), vklad)].filter(([, v]) => v > 0);
    const nej = s.reduce((a, x) => (x.hodnota > a.hodnota ? x : a));
    const podilNej = nej.hodnota / m.hodnota;
    const poplatky = sum(s, (x) => x.hodnota * (x.t.ter || 0) / 100);
    const poPadu = sum(s, (x) => x.hodnota * (['penzijko', 'jine'].includes(x.t.druh) ? 1 : 0.5));
    return panel({ title: 'Složení a na co si dát pozor' },
      h('div', { class: 'stack', role: 'img', 'aria-label': druhy.map(([d, v]) => `${DRUHY[d]} ${pct(v / m.hodnota, 0)}`).join(', ') }, druhy.map(([, v], k) => { const n = h('i', { color: barva(k) }); n.style.flexGrow = v; return n; })),
      legend(druhy.map(([d, v], k) => [barva(k), `${DRUHY[d]} ${pct(v / m.hodnota, 0)}`])),
      h('ul', { class: 'hints' },
        ['akcie', 'krypto'].includes(nej.t.druh) && podilNej > 0.25 && rada('i-alert', `${nej.t.nazev} je ${pct(podilNej, 0)} portfolia.`, 'Jedna firma může spadnout a už se nezvednout, u širokého ETF je to o dost míň pravděpodobné.'),
        poplatky > 0 && rada('c-receipt', `Poplatky asi ${fmtCzk(poplatky)} ročně.`, 'Strhávají se samy z hodnoty, na výpisu je neuvidíš.'),
        kam.length > 0 && rada('c-wallet', `Dalších ${fmtCzk(vklad)} rozděl takhle:`, `${kam.map(([id, v]) => `${s.find((x) => x.t.id === id).t.nazev} ${fmtCzk(v)}`).join(', ')}. Srovná to podíly, které sis nastavil, bez prodávání.`),
        rada('c-shield', `Kdyby trh spadl na polovinu, zbyde asi ${naTisice(poPadu)}.`, 'V letech 2007 až 2009 klesly světové akcie o víc než polovinu a trvalo roky, než se vrátily. Peníze, které budeš potřebovat do 5 let, sem nedávej.')));
  }

  function renderT212() {
    const on = t212Stav?.pripojeno;
    const at = I().t212?.at;
    return panel({
      title: 'Trading 212',
      note: on ? `Připojeno jen pro čtení${at ? `, naposledy načteno ${fmtDate(at.slice(0, 10))}` : ''}. Klíč je zašifrovaný v tomhle počítači.` : 'Připoj účet a nákupy, dividendy, úroky i ceny se budou načítat samy.',
      action: on ? btn('Odpojit', odpojT212) : btn('Připojit', pripojT212, { kind: 'primary' }),
    });
  }

  function renderConseq() {
    const at = I().tituly.filter((t) => t.fondy).map((t) => t.hodnotaAt).sort()[0];
    const stary = at && vyp.dnuMezi(at, todayIso()) > 100;
    return panel({
      title: 'Conseq',
      note: at ? `Počty kusů z ${fmtDate(at)}, ceny fondů z webu Consequ ${naPocitaci() ? 'stahuju sám' : 'stahuje počítač'}. ${stary ? 'Je čas nahrát nový přehled.' : 'Nový přehled stačí nahrát jednou za čtvrt roku.'}`
        : 'Přímé napojení nemá. V Můj Conseq stáhni přehled účtu jako Excel a nahraj ho sem, kusy i hodnotu si vezmu z něj. Soubor zůstane u tebe.',
      action: btn(at ? 'Nahrát nový' : 'Nahrát přehled', nahrajConseq, { kind: at && !stary ? undefined : 'primary' }),
    });
  }

  /* ---------- Předpověď ---------- */
  function renderPredpoved(m) {
    const s = S();
    const vysledek = h('div', { class: 'forecast-out' });
    const nez = h('div');
    let ukladani = null, kresleni = null;
    const zad = () => ({
      start: s.start ?? Math.round(m.hodnota), mesicne: s.mesicne ?? m.plan.invest, rust: s.rust / 100, roky: s.roky,
      vynos: s.vynos / 100, poplatek: s.poplatek / 100, inflace: s.inflace / 100, kolisani: s.kolisani / 100, realne: s.realne,
    });
    const prekresli = () => { vysledek.replaceChildren(...vysledky(zad())); nez.replaceChildren(nezavislost(zad())); };
    const zmena = () => {
      cancelAnimationFrame(kresleni); kresleni = requestAnimationFrame(prekresli);
      clearTimeout(ukladani); ukladani = setTimeout(() => api.save(), 500);
    };

    const pole = (key, label, { min, max, step, unit, hint, vychozi }) => {
      const id = 'pp-' + key;
      const ted = s[key] ?? vychozi;
      const txt = h('input', { id, type: 'text', inputmode: 'decimal', autocomplete: 'off', value: String(ted).replace('.', ','), 'aria-describedby': hint ? id + 'h' : null });
      const rng = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': label });
      const vypln = () => rng.style.setProperty('--p', `${Math.min(100, Math.max(0, (rng.value - min) / (max - min) * 100))}%`);
      rng.value = ted;
      vypln();
      const nastav = (v, odkud) => {
        if (v == null || !Number.isFinite(v)) return;
        s[key] = key === 'roky' ? Math.min(60, Math.max(1, Math.round(v))) : Math.min(1e9, Math.max(0, v));
        if (odkud !== txt) txt.value = String(s[key]).replace('.', ',');
        if (odkud !== rng) rng.value = s[key];
        vypln();
        zmena();
      };
      txt.addEventListener('input', () => nastav(parseNum(txt.value), txt));
      rng.addEventListener('input', () => nastav(Number(rng.value), rng));
      return h('div', { class: 'slider' }, h('div', { class: 'slider-top' }, h('label', { for: id, text: label }), h('span', { class: 'with-unit' }, txt, h('span', { text: unit }))), rng, hint && h('p', { class: 'hint', id: id + 'h', text: hint }));
    };
    const prepinac = (key, label, hint) => h('label', { class: 'field-check' },
      h('input', { type: 'checkbox', checked: s[key], onchange: (e) => { s[key] = e.target.checked; zmena(); } }),
      h('span', null, label, h('em', { text: hint })));
    const preset = PRESETY.find(([, , p]) => Object.entries(p).every(([k, v]) => s[k] === v))?.[0];
    const vstup = h('section', { class: 'panel forecast-in' },
      h('div', { class: 'chips' }, PRESETY.map(([k, t, p]) => h('button', { type: 'button', class: 'chip' + (k === preset ? ' is-on' : ''), 'aria-pressed': String(k === preset), text: t, onclick: () => { Object.assign(s, p); api.save(); api.renderAll(); } }))),
      pole('start', 'Začínám s', { min: 0, max: Math.max(500000, Math.round(m.hodnota * 2)), step: 1000, unit: 'Kč', vychozi: Math.round(m.hodnota) }),
      pole('mesicne', 'Měsíčně přidám', { min: 0, max: 20000, step: 100, unit: 'Kč', vychozi: m.plan.invest, hint: `V rozpočtu teď máš ${fmtCzk(m.plan.invest)}` }),
      pole('roky', 'Jak dlouho', { min: 1, max: 45, step: 1, unit: 'let' }),
      (s.start != null || s.mesicne != null) && btn('Vrátit čísla z portfolia a rozpočtu', () => { s.start = null; s.mesicne = null; api.save(); api.renderAll(); }),
      h('details', { class: 'more' }, h('summary', { text: 'Výnos, poplatky a inflace' }),
        pole('vynos', 'Výnos ročně', { min: 0, max: 12, step: 0.5, unit: '%', hint: 'Průměr za dlouhou dobu. U světových akcií je 7 % opatrnější odhad, jistota to není.' }),
        pole('kolisani', 'Jak to kolísá', { min: 0, max: 40, step: 1, unit: '%', hint: 'Akcie kolem 15 %, dluhopisy 5 %, spořicí účet 0 %' }),
        pole('poplatek', 'Poplatky ročně', { min: 0, max: 3, step: 0.05, unit: '%' }),
        pole('rust', 'Vklad každý rok zvýším o', { min: 0, max: 10, step: 0.5, unit: '%' }),
        pole('inflace', 'Inflace', { min: 0, max: 8, step: 0.1, unit: '%', hint: 'Cíl ČNB jsou 2 %, na rok 2027 čeká 3,2 %' })),
      prepinac('realne', 'Ukazovat v dnešních cenách', 'Odečte inflaci, takže vidíš, co si za to opravdu koupíš.'),
      prepinac('dip', 'Vkládat přes DIP', 'Stát vrátí 15 % z vkladů, nejvýš 7 200 Kč ročně. Vybrat jde až v 60 letech a nejdřív po 10 letech, jinak daň vracíš. Na brzký důchod se hodí jen část.'));
    prekresli();
    return [h('div', { class: 'forecast' }, vstup, vysledek), nez];
  }

  function vysledky(zadani) {
    const z = S().dip ? { ...zadani, navic: Math.min(zadani.mesicne * 12, 48000) * 0.15 } : zadani;
    const p = vyp.predpoved(z);
    const k = p.konec;
    const poplatky = vyp.predpoved({ ...z, poplatek: 0, kolisani: 0, behy: 1 }).konec.stred - k.stred;
    const rok0 = Number(todayIso().slice(0, 4));
    const vlozeno = (b) => (z.realne ? b.vlozenoReal : b.vlozeno);
    const po = z.roky <= 6 ? 1 : z.roky <= 12 ? 2 : 5;
    const osa = [];
    for (let r = 0; r <= z.roky; r += po) osa.push([r * 12, String(rok0 + r)]);
    const cisloVelke = (popis, hodnota, pod, cls) => h('div', null, h('span', { class: 'lab', text: popis }), h('strong', { class: cls }, cls === 'big' ? tecky(hodnota) : hodnota), h('span', { class: 'lab', text: pod }));
    return [h('div', { class: 'panel karta karta-modra' },
      h('div', { class: 'big-row' },
        cisloVelke(`Za ${rokText(z.roky)} nejspíš`, naTisice(k.stred), z.realne ? 'v dnešních cenách' : 'bez odečtení inflace', 'big'),
        cisloVelke('Při špatném vývoji', naTisice(k.spatne), 'hůř dopadne 1 z 10 případů', 'mid'),
        cisloVelke('Z toho sám vložíš', naTisice(vlozeno(k)), 'zbytek jsou výnosy', 'mid')),
      timeChart({
        x: p.body.map((b) => b.m), osaX: osa, height: 320, fmt: (v) => fmtCzk(Math.round(v / 100) * 100),
        label: `Předpověď na ${rokText(z.roky)}: nejspíš ${fmtCzk(k.stred)}, při špatném vývoji ${fmtCzk(k.spatne)}`,
        popisX: (q) => (!q ? 'dnes' : q % 12 ? `za ${mesicText(q)}` : `${rok0 + q / 12}, za ${rokText(q / 12)}`),
        bands: z.kolisani ? [
          { low: p.body.map((b) => b.spatne), high: p.body.map((b) => b.dobre), color: 'blue', opacity: 0.14, name: '8 z 10 případů' },
          { low: p.body.map((b) => b.niz), high: p.body.map((b) => b.vys), color: 'blue', opacity: 0.16 },
        ] : [],
        series: [{ name: 'Vložíš', color: 'ink-2', values: p.body.map(vlozeno), width: 2, dash: '5 5' }, { name: 'Nejspíš', color: 'blue', values: p.body.map((b) => b.stred), width: 3 }],
      }),
      legend([['blue', z.kolisani ? 'nejspíš, kolem je 8 z 10 možných vývojů' : 'nejspíš'], ['ink-2', 'kolik vložíš']]),
      h('ul', { class: 'hints' },
        z.kolisani > 0 && rada('i-alert', `V ${pct(p.ztrata, 0)} případů skončíš s míň penězi, než vložíš.`, z.roky < 7 ? 'Na krátkou dobu je riziko velké, s delší dobou klesá.' : 'S delší dobou tahle šance klesá.'),
        poplatky > 1000 && rada('c-receipt', `Poplatky tě za tu dobu stojí asi ${naTisice(poplatky)}.`, 'Zkus nahoře přepnout na Fond v bance a porovnej to.'),
        rada('c-chart', '', 'Je to výpočet z tvých předpokladů a náhodných vývojů, ne slib ani doporučení, co koupit.')),
      h('details', null, h('summary', { text: 'Čísla po letech' }), h('div', { class: 'mini-wrap' }, h('table', { class: 'mini' },
        h('thead', null, h('tr', null, ['Rok', 'Vloženo', 'Špatný vývoj', 'Nejspíš', 'Dobrý vývoj'].map((t) => h('th', { text: t })))),
        h('tbody', null, p.body.filter((b) => b.m % 12 === 0 && b.m).map((b) => h('tr', null, [String(rok0 + b.m / 12), ...[vlozeno(b), b.spatne, b.stred, b.dobre].map(naTisice)].map((t) => h('td', { text: t })))))))))];
  }

  function nezavislost(z) {
    const s = S();
    const cil = vyp.cilNezavislosti(vydajeNaZivot(), s.mira / 100);
    const r = vyp.cistyVynos(z, true);
    const v = vek();
    const za = (navic) => vyp.mesicuDoCile({ cil, start: z.start, mesicne: z.mesicne + navic, rocne: r });
    const doVeku = v != null && s.duchod > v ? vyp.mesicneNaCil({ cil, start: z.start, mesicu: (s.duchod - v) * 12, rocne: r }) : null;
    const c = I().cile.find((x) => x.typ === 'nezavislost');
    return panel({
      title: 'Kdy bych mohl přestat pracovat', color: 'blue',
      note: `Aby z investic šlo ${fmtCzk(vydajeNaZivot())} měsíčně, musí v nich být ${naTisice(cil)} v dnešních cenách. Počítám, že každý rok vybereš ${cislo(s.mira)} %.`,
      action: c && btn(v == null ? 'Doplnit rok narození' : 'Upravit', () => upravCil(c)),
    },
    h('div', { class: 'whatif' }, [0, 500, 1000, 3000, 6000].map((navic) =>
      h('div', { class: navic ? '' : 'is-now' }, h('span', { text: navic ? `+${fmtCzk(navic)}` : 'Jako teď' }), h('b', { text: kdyVek(za(navic)) }), h('span', { text: `${fmtCzk(z.mesicne + navic)} měsíčně` })))),
    h('ul', { class: 'hints' },
      doVeku != null && rada('c-piggy', `Aby to vyšlo v ${s.duchod} letech, dávej ${fmtCzk(Math.ceil(doVeku / 100) * 100)} měsíčně.`, 'Nejvíc pomůže přidat, až porostou příjmy z focení nebo se splatí auto.'),
      rada('c-shield', '', 'Kdo nepracuje, platí si zdravotní pojištění sám, počítej s ním ve výdajích. Státní důchod přijde až kolem 67 let a za kratší dobu práce bude nižší.')));
  }

  /* ---------- Cíle ---------- */
  function renderCile(m) {
    const list = cile();
    const posun = (id, d) => zmen((i) => { const a = i.cile, k = a.findIndex((c) => c.id === id); if (a[k + d]) [a[k], a[k + d]] = [a[k + d], a[k]]; });
    const upravCastku = () => form({
      title: 'Kolik měsíčně na cíle', color: 'teal',
      fields: [{ key: 'naCile', label: 'Částka', type: 'kc', hint: `V rozpočtu máš na spoření ${fmtCzk(m.plan.sporeni)} bez investic. Prázdné pole znamená brát to z rozpočtu.` }],
      values: { naCile: S().naCile },
      onSave: (v) => zmen((i) => { i.settings.naCile = v.naCile ?? null; }, 'Uloženo'),
    });
    const foto = list.find((x) => x.c.typ === 'foceni');
    const sipka = (x, d, vypnuto) => h('button', { type: 'button', class: 'icon-btn', disabled: vypnuto, 'aria-label': `${x.c.nazev}: posunout ${d < 0 ? 'nahoru' : 'dolů'}`, onclick: () => posun(x.c.id, d) }, ico('i-chevron', `ico ${d < 0 ? 'ico-up' : 'ico-down'}`));
    return [
      panel({ title: 'Co je teď na řadě', color: 'teal', note: `Na cíle jde ${fmtCzk(mesicneNaCile())} měsíčně. Nejdřív dostanou cíle s vlastní částkou, zbytek teče do prvního, a až je hotový, přelije se do dalšího. Pořadí změníš šipkami.`, action: btn('Změnit částku', upravCastku) },
        h('div', { class: 'goals-list' }, list.map((x, k) => h('div', { class: 'goal-row' },
          h('div', { class: 'goal-move' }, sipka(x, -1, k === 0), sipka(x, 1, k === list.length - 1)), kartaCile(x))))),
      panelObalky(m),
      panelNavic(list),
      foto && panelFoceni(m, foto),
    ];
  }

  /* Obálky z výpisu: kolik v nich je a který cíl plní. */
  function panelObalky(m) {
    const obalky = stavObalek(I(), api.obdobiOd()).filter((o) => o.stav || o.mesic);
    if (!obalky.length) return null;
    const spor = m.ucty.find((u) => u.druh === 'sporici');
    const mimo = spor?.zustatek != null ? spor.zustatek - sum(obalky, (o) => o.stav) : 0;
    const t = tempo(I(), todayIso());
    const cil = (o) => I().cile.find((c) => c.id === o.cil)?.nazev;
    const popis = (o) => (o.dane ? 'na daně, do cílů se nepočítá' : cil(o) ? `plní cíl ${cil(o)}` : 'žádný vlastní cíl, dělí se podle pořadí')
      + (o.mesic ? `, tento měsíc ${o.mesic > 0 ? 'přibylo' : 'ubylo'} ${fmtCzk(Math.abs(o.mesic))}` : '');
    const radek = (nazev, text, kc, onclick) => h(onclick ? 'button' : 'div', { type: onclick ? 'button' : null, class: 'row', color: 'teal', onclick },
      icoBox('c-piggy'), h('span', { class: 'row-main' }, h('b', { text: nazev }), h('span', { text })), h('span', { class: 'row-num' }, h('b', { text: fmtCzk(kc) })));
    return panel({
      title: 'Obálky na spořicím účtu', color: 'teal',
      note: `Z výpisů do ${fmtDate(I().sporDo)}. Ťukni na obálku a vyber, který cíl plní.`
        + (t ? ` Za posledních ${t.dny} dní ${t.mesicne >= 0 ? 'přibývalo' : 'ubývalo'} v průměru ${fmtCzk(Math.abs(t.mesicne))} měsíčně i po odečtení toho, co sis vzal zpátky.` : ''),
    }, h('div', { class: 'rows' }, obalky.map((o) => radek(o.nazev, popis(o), o.stav, o.dane ? null : () => upravObalku(o))),
      Math.abs(mimo) >= 1 && radek('Mimo obálky', 'rozdíl proti zůstatku účtu', mimo)));
  }
  function upravObalku(o) {
    form({
      title: o.nazev, color: 'teal',
      fields: [
        { key: 'cil', label: 'Který cíl plní', type: 'volba', options: [['', 'Žádný, dělit podle pořadí'], ...I().cile.filter((c) => ['castka', 'rezerva'].includes(c.typ)).map((c) => [c.id, c.nazev])] },
        { key: 'stav', label: 'Kolik v ní teď je', type: 'kc', required: true, hint: 'Přepiš jen, když to nesedí s bankou, třeba po přesunu mezi obálkami. Ten ve výpisu není.' },
      ],
      values: { cil: o.cil || '', stav: o.stav },
      onSave: (v) => zmen((i) => {
        const x = i.obalky.find((y) => y.id === o.id);
        x.cil = v.cil || null;
        if (v.stav !== o.stav) Object.assign(x, { zustatek: v.stav, at: todayIso() });
      }, 'Uloženo'),
    });
  }

  /* O kolik dřív budou cíle hotové, když se bude spořit o něco víc. */
  let navic = 500;
  function panelNavic(list) {
    // Poslední cíl v řadě: na něm je rozdíl vidět nejvíc.
    const k = list.findLastIndex((x) => ['castka', 'rezerva'].includes(x.c.typ) && x.mesicu > 0);
    if (k < 0) return null;
    const x = list[k];
    const vysledek = h('div', { class: 'zbude' });
    const uloz = btn('', () => zmen((i) => { i.settings.naCile = mesicneNaCile() + navic; }, 'Uloženo. V Měsíci si uprav i částku, kterou posíláš.'), { kind: 'primary' });
    const kresli = () => {
      const y = cile(mesicneNaCile() + navic)[k];
      const driv = Number.isFinite(x.mesicu) ? x.mesicu - y.mesicu : null;
      vysledek.replaceChildren(
        h('strong', { class: 'mid', text: !Number.isFinite(y.mesicu) ? 'Ani tak to nevychází' : driv == null ? `Hotovo ${y.kdy}` : driv > 0 ? `O ${mesicText(driv)} dřív` : 'Vyjde to nastejno' }),
        h('p', { class: 'panel-note', text: `${x.c.nazev}: teď ${x.kdy}, pak ${y.kdy}` }));
      uloz.textContent = `Počítat s ${fmtCzk(mesicneNaCile() + navic)} měsíčně`;
    };
    kresli();
    return panel({ title: 'Spořit o trochu víc', karta: 'zelena', note: 'Zkus, co udělá pár stovek navíc' },
      vysledek, posuvnik({ label: 'Navíc měsíčně', min: 100, max: 5000, step: 100, value: navic, fmt: fmtCzk, onzmena: (v) => { navic = v; kresli(); } }), uloz);
  }

  function panelFoceni(m, x) {
    const rok = Number(todayIso().slice(0, 4));
    const r = hlavniCinnost({ rok, prijmy: x.obrat * 12, vydaje: x.naklady * 12 });
    const zakazka = m.plan.zakazka;
    const pocet = zakazka ? Math.ceil(x.obrat / zakazka) : 0;
    const min = parametry(rok).hlavni;
    return panel({ title: 'Kolik by muselo focení vydělat', color: 'amber', note: `Aby ti po nákladech, dani a pojištění zbylo ${fmtCzk(x.cisty)} měsíčně, když odejdeš ze zaměstnání`, action: btn('Upravit', () => upravCil(x.c)) },
      fakta([
        ['Vyfakturovat měsíčně', fmtCzk(Math.round(x.obrat / 100) * 100)],
        ['Náklady na focení', fmtCzk(x.naklady)],
        [r.druh === 'pausalni' ? 'Paušální daň' : 'Daň a pojištění', `${fmtCzk(r.odvody / 12)} měsíčně`],
        zakazka && [`Při průměru ${fmtCzk(zakazka)} za zakázku`, `${pocet} ${skloneni(pocet, 'zakázka', 'zakázky', 'zakázek')} za měsíc`],
        ['Teď z focení průměrně', `${fmtCzk(x.mam)} měsíčně`],
      ]),
      h('ul', { class: 'hints' },
        rada('c-shield', '', 'Než odejdeš, měj rezervu aspoň na 6 měsíců. Focení je sezónní a v zimě chodí nejmíň peněz.'),
        rada('c-health', '', `Jako hlavní činnost platíš pojištění každý měsíc, i když nic nevyfotíš: v roce ${rok} nejmíň ${fmtCzk(min.socialni + min.zdravotni)}. Dnes ho za tebe platí zaměstnavatel. Nemocenská je navíc dobrovolná, bez ní při nemoci nedostaneš nic.`)));
  }

  /* ---------- Daně z investic ---------- */
  function daneRoku(y) {
    const m = souhrn();
    const zRoku = (d) => d.startsWith(String(y));
    const prodeje = m.vsechny.flatMap((s) => s.prodeje.filter((p) => zRoku(p.date)));
    // Dividendy z USA přišly už bez 15% srážky, do přiznání patří hrubé.
    let dividendy = 0, srazeno = 0;
    for (const p of I().pohyby) {
      if (p.type !== 'dividend' || !zRoku(p.date)) continue;
      const us = (m.vsechny.find((s) => s.t.id === p.titul)?.t.isin || '').startsWith('US');
      const hrube = us ? p.czk / 0.85 : p.czk;
      dividendy += hrube; srazeno += hrube - p.czk;
    }
    const uroky = sum(I().pohyby.filter((p) => p.type === 'urok' && zRoku(p.date)), (p) => p.czk);
    return { y, dividendy, srazeno, uroky, ...vyp.danInvestic({ prodeje, dividendy, srazeno, uroky }) };
  }
  // Pro Podnikání: co z investic se počítá do hranice pro podání přiznání.
  function jinePrijmy(y) {
    if (!D().invest?.pohyby?.length) return 0;
    // Bez souhrnu, ten sám čeká na daně z Podnikání.
    const poh = I().pohyby.filter((p) => p.date);
    const zRoku = (d) => d.startsWith(String(y));
    const prodeje = I().tituly.flatMap((t) => vyp.nakupy(poh.filter((p) => p.titul === t.id && ['buy', 'sell', 'split'].includes(p.type))).prodeje.filter((p) => zRoku(p.date)));
    const us = new Set(I().tituly.filter((t) => (t.isin || '').startsWith('US')).map((t) => t.id));
    const dividendy = sum(poh.filter((p) => p.type === 'dividend' && zRoku(p.date)), (p) => (us.has(p.titul) ? p.czk / 0.85 : p.czk));
    const uroky = sum(poh.filter((p) => p.type === 'urok' && zRoku(p.date)), (p) => p.czk);
    return vyp.danInvestic({ prodeje, dividendy, uroky }).doHranice;
  }

  function renderDane(m) {
    const ted = Number(todayIso().slice(0, 4));
    const roky = [...new Set([ted, ...I().pohyby.map((p) => Number(p.date.slice(0, 4)))])].sort((a, b) => b - a);
    const y = roky.includes(rokDani) ? rokDani : ted;
    const d = daneRoku(y);
    const limit = parametry(y).priznani;
    const foceni = api.bizPrijmy(y);
    const dohromady = d.doHranice + foceni;
    const podava = dohromady > limit;
    const dnes = todayIso();
    const volno = m.drzim.filter((s) => s.t.rezim === 'kusy').map((s) => {
      const cena = s.kusy ? (s.hodnota || 0) / s.kusy : 0;
      const dalsi = s.otevrene.find((l) => dnes <= vyp.plusMesicu(l.date, 36));
      return { t: s.t, hodnota: s.hodnota || 0, hotove: sum(s.otevrene.filter((l) => dnes > vyp.plusMesicu(l.date, 36)), (l) => l.qty * cena), dalsi: dalsi && vyp.plusMesicu(dalsi.date, 36) };
    });
    return [
      roky.length > 1 && seg(roky.map((r) => [r, String(r)]), y, (r) => { rokDani = Number(r); api.renderAll(); }, 'Rok'),
      h('div', { class: 'tiles' },
        tile({ icon: 'c-receipt', color: 'amber', label: 'Daň z investic', value: fmtCzk(podava ? d.celkem : 0), note: podava ? '15 %, patří do přiznání' : 'přiznání zatím nepodáváš' }),
        tile({ icon: 'c-chart', color: 'blue', label: `Prodáno v roce ${y}`, value: fmtCzk(d.prodano), note: d.vsePodLimitem ? `bez daně ještě ${fmtCzk(d.zbyvaDoLimitu)}` : 'přes 100 000 Kč, rozhodují 3 roky' }),
        tile({ icon: 'c-wallet', color: 'green', label: 'Dividendy', value: fmtCzk(d.dividendy), note: d.srazeno ? `v USA strženo asi ${fmtCzk(d.srazeno)}` : 'před zdaněním' }),
        tile({ icon: 'c-bank', color: 'teal', label: 'Úroky z volných peněz', value: fmtCzk(d.uroky), note: 'Trading 212 je za tebe nedaní' })),
      panel({ title: podava ? `Za rok ${y} podáváš přiznání` : 'Do hranice pro přiznání', color: 'amber', note: `Sčítá se focení (${fmtCzk(foceni)}) a z investic zahraniční dividendy, úroky a neosvobozené prodeje (${fmtCzk(d.doHranice)}). Hranice vedle zaměstnání je za rok ${y} ${fmtCzk(limit)}.` },
        bar(dohromady / limit, 'Příjmy vedle zaměstnání'),
        h('div', { class: 'goal-foot' }, h('span', { text: `${fmtCzk(dohromady)} z ${fmtCzk(limit)}` }), h('strong', { text: podava ? 'podáváš' : `zbývá ${fmtCzk(limit - dohromady)}` })),
        podava && h('ul', { class: 'hints' },
          rada('i-file', 'Dividendy a úroky ze zahraničí:', 'paragraf 8, uvádí se hrubé. Daň sraženou v USA si odečteš přes přílohu č. 3, nejvýš 15\u00a0%.'),
          rada('i-file', 'Zisk z prodejů:', 'paragraf 10, příloha č. 2. Cizí měnu přepočítej jednotným kurzem finanční správy.'),
          rada('i-alert', '', 'Tady počítám měsíčním tržním kurzem, od přiznání se to o pár korun liší. Přesný roční výpis si stáhni z Trading 212.'))),
      volno.length > 0 && panel({ title: 'Kdy půjde prodat bez daně', note: 'Každý nákup je po 3 letech bez daně. Mladší taky, když za celý rok prodáš nejvýš za 100 000 Kč. Počítá se celá částka z prodeje, ne zisk.' },
        h('div', { class: 'rows' }, volno.map((x) => h('div', { class: 'row' }, icoBox('c-shield'),
          h('span', { class: 'row-main' }, h('b', { text: x.t.nazev }), h('span', { text: x.dalsi ? `další nákup bude volný ${fmtDate(x.dalsi)}` : 'všechno už je volné' })),
          h('span', { class: 'row-num' }, h('b', { text: fmtCzk(x.hotove) }), h('span', { text: `z ${fmtCzk(x.hodnota)}` })))))),
    ];
  }

  function topbar() {
    const m = souhrn();
    return { title: 'Investice', sub: m.hodnota ? `${m.drzim.length} ${skloneni(m.drzim.length, 'položka', 'položky', 'položek')} za ${fmtCzk(m.hodnota)}` : 'portfolio, předpověď, cíle a daně' };
  }

  return {
    ensure, zaloz, fresh, souhrn, zapisDen, start, render, topbar, cile, kartaCile, vyhled, minulost, ulozVec, upravVec, jinePrijmy, vek, daneRoku,
    upravUcet, upravDluh, upravTitul, upravCil, pripojT212, kdyMesic, mesicneInvest, mesicneNaCile, volneNaUctu, UCTY,
    settings: S, open: (t) => { tab = t; }, otevriTitul: (id) => { tab = 'portfolio'; otevreny = id; },
    jeT212: () => !!t212Stav?.pripojeno,
  };
}
