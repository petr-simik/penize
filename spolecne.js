/* ============================================================
   Společné nákupy v rozpočtu.
   Když zaplatím za všechny, odešla mi celá částka. V balíčku je
   proto celá a zmenšuje se tím, jak mi ostatní peníze vracejí.
   Vyrovnaný nákup v něm nechá jen můj podíl.

   Útrata navázaná na nákup (sharedId):
     amount  co z nákupu teď platím já
     celkem  kolik jsem zaplatil v obchodě
     vrati   kolik mi z toho ještě mají vrátit
   Nic nekreslí, dá se zkoušet bez prohlížeče.
   ============================================================ */
const hal = (n) => Math.round(n * 100) / 100;
const soucet = (l, f) => hal((l || []).reduce((s, x) => s + (f(x) || 0), 0));

/* Srovná útraty v balíčcích podle nákupů ve Společných. Může běžet kdykoliv. */
export function srovnejSpolecne(data) {
  const sh = data.shared;
  if (!sh?.entries?.length || !sh.people?.length) return;
  const ja = (sh.people.find((x) => x.me) || sh.people[0]).id;
  // Dluh odečtený z nájmu se nevrátil na účet, místo něj je nižší nájem.
  const zNajmu = new Set((sh.settlements || []).filter((s) => s.via === 'rent').map((s) => s.id));
  const nakupy = new Map(sh.entries.map((e) => [e.id, e]));
  const polozky = data.periods.flatMap((p) => p.blocks.flatMap((b) => b.items.map((it) => ({ p, it })))).filter(({ it }) => it.split);
  const navazane = new Set(polozky.flatMap(({ it }) => (it.spends || []).map((s) => s.sharedId).filter(Boolean)));

  // Nákup ukazuje na balíček, ale jeho útrata o něm neví: patří k němu ta bez data za můj podíl.
  for (const e of sh.entries) {
    if (navazane.has(e.id) || !e.budget || !e.shares?.[ja]) continue;
    const x = polozky.find(({ p, it }) => p.id === e.budget.periodId && it.id === e.budget.itemId);
    const s = x?.it.spends?.find((u) => !u.sharedId && !u.date && Math.abs(u.amount - e.shares[ja]) < 0.005);
    if (s) { s.sharedId = e.id; s.date = e.date; }
  }

  for (const { it } of polozky) {
    let zmena = false;
    for (const s of it.spends || []) {
      const e = s.sharedId && nakupy.get(s.sharedId);
      if (!e) continue;
      const muj = e.shares?.[ja] || 0;
      let amount = muj, celkem, vrati;
      if (e.paidBy === ja) {
        const cizi = Object.entries(e.shares || {}).filter(([pid]) => pid !== ja);
        celkem = e.amount;
        vrati = soucet(cizi.filter(([pid]) => !e.settled?.[pid]), ([, kc]) => kc);
        amount = hal(e.amount - soucet(cizi.filter(([pid]) => e.settled?.[pid] && !zNajmu.has(e.settled[pid])), ([, kc]) => kc));
      }
      if (s.amount === amount && s.celkem === celkem && s.vrati === vrati) continue;
      Object.assign(s, { amount, celkem, vrati });
      for (const k of ['celkem', 'vrati']) if (s[k] === undefined) delete s[k];
      zmena = true;
    }
    if (!zmena) continue;
    it.actual = soucet(it.spends, (s) => s.amount);
    if (it.zVypisu) it.plan = Math.max(0, it.actual);
  }
}

/* Účet zaplacený za všechny (internet): plán je celá částka a ta odešla.
   Hotový zůstane, i když se část peněz vrátí. Korunu dolů odpustím. */
export function pokryto(it) {
  const l = (it.spends || []).filter((s) => s.amount || s.celkem);
  return !!it.split && (it.plan ?? 0) > 0 && l.length > 0 && l.every((s) => s.celkem) && soucet(l, (s) => s.celkem) >= it.plan - 1;
}
export const zaplacenoCelkem = (it) => soucet(it.spends, (s) => s.celkem ?? s.amount);
export const vratiSe = (it) => soucet(it.spends, (s) => s.vrati);

/* ---------- peníze, které mi někdo poslal na účet ---------- */
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const podilNa = (e, pid) => e.shares?.[pid] || 0;

/* Co mi člověk dluží, od nejstaršího. `popis` omezí na jeden druh nákupu. */
export function dluhy(data, pid, { popis = '', den = '9999', bez = new Set() } = {}) {
  const lide = data.shared?.people || [];
  const ja = (lide.find((x) => x.me) || lide[0])?.id;
  return (data.shared?.entries || []).filter((e) => e.paidBy === ja && podilNa(e, pid) > 0 && !e.settled?.[pid] && !bez.has(e.id) && e.date <= den && (!popis || norm(e.label) === norm(popis)))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/* Které nákupy příchozí platba vyrovná. Když pošle o něco míň, než je podíl,
   nákup se uzavře a rozdíl zůstane mně (`rozdil`). `navic` = kolik poslal nad dluh. */
export function coVyrovna(data, pid, kc, opt) {
  const otevrene = dluhy(data, pid, opt);
  const nakupy = [];
  let zbyva = kc;
  for (const e of otevrene) {
    if (podilNa(e, pid) > zbyva + 1) break;
    nakupy.push(e); zbyva = hal(zbyva - podilNa(e, pid));
  }
  if (!nakupy.length && otevrene.length) return { nakupy: [otevrene[0]], rozdil: hal(podilNa(otevrene[0], pid) - kc), navic: 0 };
  return { nakupy, rozdil: zbyva < 0 ? hal(-zbyva) : 0, navic: Math.max(0, zbyva) };
}

/* Zapíše vyrovnání penězi na účet. Původní podíly drží, aby šlo zrušit. */
export function vyrovnejPlatbou(data, { id, den, pid, kc, nakupy, rozdil }) {
  const sh = data.shared;
  const ja = (sh.people.find((x) => x.me) || sh.people[0]).id;
  const s = { id, date: den, person: pid, amount: kc, via: 'bank', entries: nakupy.map((e) => e.id) };
  const posledni = nakupy[nakupy.length - 1];
  if (rozdil > 0 && posledni) {
    s.puvodni = { id: posledni.id, shares: posledni.shares, custom: posledni.custom || null };
    posledni.shares = { ...posledni.shares, [pid]: hal(podilNa(posledni, pid) - rozdil), [ja]: hal(podilNa(posledni, ja) + rozdil) };
    posledni.custom = true;
  }
  for (const e of nakupy) e.settled = { ...e.settled, [pid]: id };
  sh.settlements = [s, ...(sh.settlements || [])];
  return s;
}

/* Zruší jakékoliv vyrovnání: dluh je zase otevřený, podíly původní. */
export function zrusVyrovnani(data, id) {
  const sh = data.shared;
  const s = sh.settlements.find((x) => x.id === id);
  for (const e of sh.entries) for (const [pid, v] of Object.entries(e.settled || {})) if (v === id) delete e.settled[pid];
  const e = s?.puvodni && sh.entries.find((x) => x.id === s.puvodni.id);
  if (e) { e.shares = s.puvodni.shares; if (s.puvodni.custom) e.custom = s.puvodni.custom; else delete e.custom; }
  for (const p of data.periods) for (const b of p.blocks) for (const it of b.items) {
    if (!it.adjust) continue;
    it.adjust = it.adjust.filter((a) => a.settlementId !== id);
    if (!it.adjust.length) delete it.adjust;
  }
  sh.settlements = sh.settlements.filter((x) => x.id !== id);
}
