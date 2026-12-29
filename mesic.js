/* ============================================================
   Výpočty kolem jednoho měsíce: kolik se dá ještě utratit, jak
   peníze ubývají, rychlý zápis útraty a přesun mezi balíčky.
   Nic nekreslí, dá se zkoušet bez prohlížeče.
   ============================================================ */
import { pokryto } from './spolecne.js?v=my8k46ph';

const DEN = 864e5;
const soucet = (l, f) => l.reduce((s, x) => s + (f(x) || 0), 0);
const bez = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const posun = (iso, n) => new Date(Date.parse(iso) + n * DEN).toISOString().slice(0, 10);
const dnuMezi = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DEN);

const utraceno = (it) => soucet(it.spends || [], (s) => s.amount);
const cena = (it) => (it.actual ?? it.plan ?? 0) + soucet(it.adjust || [], (a) => a.amount);
/* Příjem z podnikání (má vazbu) má v plánu i vystavené faktury, které ještě
   nikdo nezaplatil. Utratit jde jen to, co opravdu přišlo. */
const prislo = (i) => (i.link ? i.actual ?? 0 : i.actual ?? i.plan ?? 0);
const cekaNaPlatbu = (p) => soucet(p.income, (i) => (i.link ? Math.max(0, (i.plan ?? 0) - (i.actual ?? 0)) : 0));

/* O kolik se utratilo nad plán. Co se u jiné položky ušetřilo, se neodečítá:
   dokud období běží, může se to ještě utratit. */
export const nadPlan = (p) => soucet(p.blocks.flatMap((b) => b.items), (it) => Math.max(0, (it.split ? utraceno(it) : it.actual ?? 0) - (it.plan ?? 0)));

/* Balíčky na běžné utrácení. Spoření a podnikání mezi ně nepatří:
   peníze v nich mají svůj účel, i když ještě neodešly. */
export function balicky(p, { jeStranou = () => false } = {}) {
  return p.blocks.filter((b) => !jeStranou(b)).flatMap((b) => b.items.filter((it) => it.split && !it.link && ((it.plan ?? 0) > 0 || utraceno(it) > 0)).map((it) => {
    const plan = it.plan ?? 0, utr = utraceno(it);
    const hotovo = pokryto(it);   // účet zaplacený za všechny, i když se část vrátí
    return { it, blok: b, plan, utraceno: utr, hotovo, zbyva: it.closed || hotovo ? 0 : Math.max(0, plan - utr), pres: Math.max(0, utr - plan) };
  }));
}

/* Kolik jde do konce období utratit: příjmy minus všechno, co už odešlo
   nebo odejít musí. Zbytek balíčků je v tom, přečerpané balíčky to snižují. */
export function kUtraceni(p, dnes, opt = {}) {
  const bal = balicky(p, opt);
  const volne = new Set(bal.map((b) => b.it));
  const prijmy = soucet(p.income, prislo);
  const pevne = soucet(p.blocks.flatMap((b) => b.items).filter((it) => !volne.has(it)),
    (it) => (it.split ? (it.closed || pokryto(it) ? utraceno(it) : Math.max(it.plan ?? 0, utraceno(it))) : cena(it)));
  const zBalicku = soucet(bal, (b) => b.utraceno);
  const vBalickach = soucet(bal, (b) => b.zbyva);
  const celkem = prijmy - pevne - zBalicku;
  const dny = Math.max(1, dnuMezi(dnes, p.to));
  return { celkem, naDen: celkem / dny, dny, vBalickach, mimo: celkem - vBalickach, utraceno: zBalicku, prijmy, ceka: cekaNaPlatbu(p), pevne, balicky: bal };
}

/* Jak z příjmů měsíce ubývá den po dni. Do dneška podle toho, co je
   odškrtnuté a zapsané, dál podle termínů; co termín nemá, rovnoměrně. */
export function prubeh(p, dnes, { termin = () => null } = {}) {
  const dnu = Math.max(1, dnuMezi(p.from, p.to));
  const ted = Math.min(dnu, Math.max(0, dnuMezi(p.from, dnes)));
  const den = (iso) => Math.min(ted, Math.max(0, iso ? dnuMezi(p.from, iso) : 0));
  const minus = new Array(dnu + 1).fill(0);
  const plan = new Array(dnu + 1).fill(0);
  let rozlozit = 0;
  for (const it of p.blocks.flatMap((b) => b.items)) {
    if (it.split) {
      for (const s of it.spends || []) minus[den(s.date)] += s.amount || 0;
      if (!it.closed && !pokryto(it)) rozlozit += Math.max(0, (it.plan ?? 0) - utraceno(it));
    } else if (it.paid) minus[den(it.paidAt)] += cena(it);
    else {
      const t = termin(it, p);
      if (t && t > dnes) plan[Math.min(dnu, dnuMezi(p.from, t))] += cena(it);
      else rozlozit += cena(it);
    }
  }
  const prijmy = soucet(p.income, prislo);
  let z = prijmy;
  const bylo = [];
  for (let d = 0; d <= ted; d++) { z -= minus[d]; bylo.push(z); }
  const bude = [z];
  const zbyvaDnu = dnu - ted;
  // Období skončilo a něco v něm zůstalo nezaplacené: do grafu už to nepatří.
  for (let d = ted + 1; d <= dnu; d++) { z -= plan[d] + rozlozit / zbyvaDnu; bude.push(z); }
  return { dnu, ted, prijmy, bylo, bude, konec: z, den: (n) => posun(p.from, n) };
}

/* „káva 85“, „85 káva“, „benzín 1 200 Kč“, „oběd 120+35“ */
const CISLO = '(?:\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+|\\d+)(?:[.,]\\d{1,2})?';
const VYRAZ = `${CISLO}(?:\\s*[+*]\\s*${CISLO})*`;
export function ctiUtratu(text, parseNum) {
  const t = String(text || '').replace(/(\d)\s*(?:kč|kc|korun[ya]?|,-)(?=\s|$)/gi, '$1').trim();
  let m = new RegExp(`^(?:(.*?\\S)\\s+)?(${VYRAZ})$`).exec(t);
  let popis = m?.[1], kolik = m?.[2];
  if (!m) { m = new RegExp(`^(${VYRAZ})\\s+(\\D.*)$`).exec(t); popis = m?.[2]; kolik = m?.[1]; }
  const castka = kolik ? parseNum(kolik) : null;
  if (!castka || castka <= 0) return null;
  return { popis: (popis || '').trim(), castka: Math.round(castka * 100) / 100 };
}

const SLOVA = [
  [/\b(benz|naft|natank|tankov|orlen|omv|shell|mol\b)/, /benz|naft|paliv|tank/],
  [/\b(kin[oa]|piv|hospod|bar\b|koncert|hra\b|hry\b|divadl|vstup|vecirek|klub)/, /zabav|kultur|kapesn|volny|volno/],
  [/\b(darek|darky|dark|kytk|kvetin|prani)/, /dark|darek/],
  [/\b(mhd|jizden|vlak|bus|autobus|salin|tramvaj|taxi|uber|bolt|parkov)/, /doprav|jizd|mhd|cestov/],
  [/\b(lek|lekarn|drogeri|dm\b|rossmann|sampon)/, /drogeri|zdrav|lek|domacn/],
  [/\b(kav|caj\b|obed|vecer|snidan|svacin|restaur|pizz|kebab|burger|bistro|zmrzlin)/, /restaur|kavarn|jidlo venku|obed/],
  [/\b(kav|caj\b|obed|vecer|snidan|svacin|restaur|pizz|kebab|burger|bistro|zmrzlin|nakup|lidl|albert|billa|kaufland|penny|tesco|globus|potravin|jidl|peciv|pekar|rohlik)/, /potravin|jidl|nakup/],
];
/* Do kterého balíčku útrata patří. „naucene“ je slovník z dřívějška
   { popis bez diakritiky: název balíčku }. Když neví, vrátí null. */
export function najdiBalicek(popis, bal, naucene = {}) {
  const t = bez(popis);
  if (!t) return bal.length === 1 ? bal[0] : null;
  const podle = (jmeno) => bal.find((b) => bez(b.it.label) === bez(jmeno));
  const nauceny = naucene[t] && podle(naucene[t]);
  if (nauceny) return nauceny;
  const primo = bal.find((b) => { const l = bez(b.it.label); return l && (t.includes(l) || (t.length >= 4 && l.includes(t))); });
  if (primo) return primo;
  for (const [slovo, kam] of SLOVA) if (slovo.test(t)) { const b = bal.find((x) => kam.test(bez(x.it.label))); if (b) return b; }
  return null;
}
export const klicPopisu = bez;

/* Přesun mezi balíčky mění jen plán, součet měsíce zůstává stejný.
   Vrací text chyby, nebo null, když se povedl. */
export function presun(z, kam, kolik) {
  if (!z || !kam || z === kam) return 'Vyber dva různé balíčky.';
  const max = Math.max(0, (z.plan ?? 0) - utraceno(z));
  if (!(kolik > 0)) return 'Napiš, kolik přesunout.';
  if (kolik > max) return `V balíčku ${z.label} tolik nezbývá.`;
  z.plan = Math.round(((z.plan ?? 0) - kolik) * 100) / 100;
  kam.plan = Math.round(((kam.plan ?? 0) + kolik) * 100) / 100;
  delete kam.closed;
  return null;
}
