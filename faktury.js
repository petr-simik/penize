/* ============================================================
   Faktury mimo Evenilo - čísla, součty, kontrola a vzhled k tisku

   Bez DOMu, aby šlo všechno vyzkoušet v node --test. Formulář
   a propojení s příjmy jsou v podnikani.js.

   Číselná řada: RRRRNNN (2026001, 2026002 …), v každém roce od
   jedničky. Evenilo má vlastní řadu VFE26xxxxx a variabilní
   symboly s 10 číslicemi, takže se čísla nepotkají. Variabilní
   symbol = číslo faktury (jen číslice, do 10 znaků).

   Náležitosti dokladu neplátce DPH (ověřeno 14. 12. 2026):
   - § 435 odst. 1 občanského zákoníku: jméno, sídlo, IČO a údaj
     o zápisu do jiné evidence (živnostenský rejstřík),
   - § 11 odst. 1 zákona o účetnictví: označení dokladu, obsah
     a účastníci, částka, datum vystavení, datum uskutečnění
     plnění, podpisový záznam (Vystavil),
   - „Nejsem plátce DPH“: zákon ho nevyžaduje, ale odběratel tak
     ví, proč na faktuře není DPH.
   ============================================================ */

import { LOGO_PATHS } from './logo.js?v=my06xvbm';
import { qrSvg } from './qr.js?v=my06xvbm';

// Údaje dodavatele bydlí jen v datech (Nastavení podnikání), nikdy v kódu:
// kód aplikace leží na veřejném GitHubu.
export const DODAVATEL = {
  jmeno: '', znacka: '', ulice: '', mesto: '', ico: '',
  rejstrik: 'Fyzická osoba zapsaná v živnostenském rejstříku',
  ucet: '', iban: '', email: '', telefon: '', web: '', splatnost: 14,
};

export const UHRADY = [
  ['prevod', 'Převodem na účet'],
  ['hotove', 'Hotově'],
];

const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;

/* ---------- Účet a QR platba ----------
   QR platba podle standardu České bankovní asociace (formát SPD 1.0).
   Účet se do QR bere jako IBAN spočítaný z čísla účtu, ne opsaný:
   obě čísla mají kontrolní součet a musí spolu sedět, jinak QR není. */

// České číslo účtu „předčíslí-číslo/banka“ → části, nebo null (i při špatném kontrolním součtu).
export function rozlozUcet(text) {
  const m = /^\s*(?:(\d{1,6})-)?(\d{2,10})\s*\/\s*(\d{4})\s*$/.exec(String(text || ''));
  if (!m) return null;
  const pre = (m[1] || '').padStart(6, '0');
  const num = m[2].padStart(10, '0');
  const vahy = [6, 3, 7, 9, 10, 5, 8, 4, 2, 1];
  const mod = (s, w) => [...s].reduce((a, c, i) => a + Number(c) * w[i], 0) % 11;
  if (mod(pre, vahy.slice(4)) !== 0 || mod(num, vahy) !== 0) return null;
  return { pre, num, banka: m[3] };
}
const mod97 = (digits) => [...digits].reduce((a, c) => (a * 10 + Number(c)) % 97, 0);
export function ibanZUctu(text) {
  const u = rozlozUcet(text);
  if (!u) return null;
  const bban = u.banka + u.pre + u.num;
  const kk = String(98 - mod97(bban + '123500')).padStart(2, '0'); // C=12, Z=35, 00
  return `CZ${kk}${bban}`;
}
export function ibanOk(iban) {
  const s = String(iban || '').replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  const r = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  return mod97(r) === 1;
}
export const ibanTisk = (iban) => String(iban).replace(/\s/g, '').replace(/(.{4})(?=.)/g, '$1 ');

// Text do QR: bez diakritiky, velkými písmeny, bez hvězdičky (oddělovač SPD).
const spdText = (s, max) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toUpperCase().replace(/[^A-Z0-9 .,:\-/+]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

/* Řetězec QR platby, nebo null, když platba převodem nejde poskládat bez chyby. */
export function qrPlatba(f, dodavatel = DODAVATEL) {
  if (f.uhrada === 'hotove') return null;
  const iban = ibanZUctu(dodavatel.ucet);
  const total = soucet(f);
  if (!iban || !(total > 0) || total > 9999999.99) return null;
  if (dodavatel.iban && dodavatel.iban.replace(/\s/g, '').toUpperCase() !== iban) return null;
  if (!/^\d{1,10}$/.test(String(f.vs || ''))) return null;
  const casti = ['SPD', '1.0', `ACC:${iban}`, `AM:${total.toFixed(2)}`, 'CC:CZK', `X-VS:${f.vs}`];
  if (f.due && /^\d{4}-\d{2}-\d{2}$/.test(f.due)) casti.push(`DT:${f.due.replace(/-/g, '')}`);
  const msg = spdText(`Faktura ${f.no}`, 60);
  if (msg) casti.push(`MSG:${msg}`);
  const rn = spdText(dodavatel.jmeno, 35);
  if (rn) casti.push(`RN:${rn}`);
  return casti.join('*');
}

// Rozbor řetězce SPD zpátky na pole (kontrola v testech a před tiskem).
export function rozborSpd(s) {
  const p = String(s).split('*');
  if (p[0] !== 'SPD' || p[1] !== '1.0') return null;
  return Object.fromEntries(p.slice(2).map((x) => [x.slice(0, x.indexOf(':')), x.slice(x.indexOf(':') + 1)]));
}

/* ---------- Čísla ---------- */
export function cisloFaktury(faktury, rok) {
  let max = 0;
  const re = new RegExp(`^${rok}(\\d{3,})$`);
  for (const f of faktury || []) {
    const m = re.exec(String(f.no || ''));
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${rok}${String(max + 1).padStart(3, '0')}`;
}

export const rokFaktury = (f) => Number(String(f.issued || '').slice(0, 4)) || null;

/* Dvě zařízení můžou v jednom roce rozdat stejné číslo. Pozdější
   (podle created) dostane další volné. Vrací seznam změn [faktura, staré]. */
export function opravDuplicity(faktury) {
  const zmeny = [];
  const used = new Map();
  const list = [...(faktury || [])].sort((a, z) => (a.created || '').localeCompare(z.created || ''));
  for (const f of list) {
    if (!f.no) continue;
    const set = used.get(f.no.slice(0, 4)) || new Set();
    used.set(f.no.slice(0, 4), set);
    if (!set.has(f.no)) { set.add(f.no); continue; }
    const stare = f.no;
    f.no = cisloFaktury(list, rokFaktury(f) || Number(stare.slice(0, 4)));
    if (f.vs === stare) f.vs = f.no;
    set.add(f.no);
    zmeny.push([f, stare]);
  }
  return zmeny;
}

/* ---------- Součty ---------- */
export const radek = (p) => r2((Number(p.mnozstvi) || 0) * (Number(p.cena) || 0));
export function soucet(f) {
  return r2((f.polozky || []).reduce((s, p) => s + radek(p), 0));
}

export function plusDny(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

export function nova({ dnes, faktury, dodavatel = DODAVATEL } = {}) {
  const rok = Number(dnes.slice(0, 4));
  const no = cisloFaktury(faktury, rok);
  return {
    no, vs: no, issued: dnes, duzp: dnes,
    due: plusDny(dnes, Number(dodavatel.splatnost) || 14),
    uhrada: 'prevod',
    odberatel: { nazev: '', adresa: '', ico: '', dic: '' },
    polozky: [{ popis: '', mnozstvi: 1, jednotka: '', cena: null }],
    poznamka: '',
  };
}

/* ---------- Kontrola ---------- */
// Co chybí, aby šla faktura vystavit. Prázdný seznam = v pořádku.
export function chybi(f, dodavatel = DODAVATEL) {
  const out = [];
  const o = f.odberatel || {};
  if (!String(o.nazev || '').trim()) out.push('název odběratele');
  if (!String(o.adresa || '').trim()) out.push('adresa odběratele');
  if (o.ico && !/^\d{8}$/.test(String(o.ico).replace(/\s/g, ''))) out.push('IČO odběratele má mít 8 číslic');
  const pol = (f.polozky || []).filter((p) => String(p.popis || '').trim() || Number(p.cena));
  if (!pol.length) out.push('aspoň jedna položka');
  for (const p of pol) {
    if (!String(p.popis || '').trim()) out.push('popis položky');
    if (!(Number(p.mnozstvi) > 0)) out.push('množství položky');
  }
  if (!(soucet(f) > 0)) out.push('částka');
  if (!f.issued) out.push('datum vystavení');
  if (!f.duzp) out.push('datum uskutečnění plnění');
  if (!f.due) out.push('splatnost');
  else if (f.issued && f.due < f.issued) out.push('splatnost je před vystavením');
  if (f.uhrada === 'prevod') {
    if (!String(dodavatel.ucet || '').trim()) out.push('číslo účtu (Nastavení podnikání)');
    else if (!rozlozUcet(dodavatel.ucet)) out.push('číslo účtu má chybný tvar nebo kontrolní součet (Nastavení podnikání)');
    else if (dodavatel.iban && dodavatel.iban.replace(/\s/g, '').toUpperCase() !== ibanZUctu(dodavatel.ucet)) out.push('IBAN nesedí s číslem účtu (Nastavení podnikání)');
    if (soucet(f) > 9999999.99) out.push('částka je na QR platbu moc vysoká');
  }
  if (!/^\d{1,10}$/.test(String(f.vs || ''))) out.push('variabilní symbol: jen číslice, nejvýš 10');
  for (const k of ['jmeno', 'ulice', 'mesto', 'ico']) {
    if (!String(dodavatel[k] || '').trim()) out.push(`tvoje ${({ jmeno: 'jméno', ulice: 'sídlo', mesto: 'sídlo (město)', ico: 'IČO' })[k]} (Nastavení podnikání)`);
  }
  return [...new Set(out)];
}

/* ---------- Vzhled ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const nbsp = (s) => String(s).replace(/ /g, "\u00a0");

export function castka(x) {
  const n = r2(x);
  const whole = Number.isInteger(n);
  const s = n.toLocaleString('cs-CZ', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
  return nbsp(`${s.replace(/\s/g, ' ')} Kč`);
}
export function datum(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return nbsp(`${d}. ${m}. ${y}`);
}
const mnozstvi = (x) => String(r2(x)).replace('.', ',');


/* Celý dokument A4 k tisku. `fonts` = adresa složky s písmy (končí /).
   Logo z logo.js (tvary z webu). */
export function html(f, { dodavatel = DODAVATEL, fonts = 'fonts/', nahled = false } = {}) {
  const d = dodavatel;
  const o = f.odberatel || {};
  const pol = (f.polozky || []).filter((p) => String(p.popis || '').trim() || Number(p.cena));
  const total = soucet(f);
  const spd = qrPlatba(f, d);
  const iban = ibanZUctu(d.ucet) || String(d.iban || '').replace(/\s/g, '');
  const uhrada = (UHRADY.find((u) => u[0] === f.uhrada) || UHRADY[0])[1];
  const prevod = f.uhrada !== 'hotove';
  const lines = (s) => esc(s).split(/\r?\n/).map((x) => x.trim()).filter(Boolean).join('<br>');
  const row = (k, v, cls = '') => (v ? `<div class="kv ${cls}"><dt>${k}</dt><dd>${v}</dd></div>` : '');

  return `<!DOCTYPE html>
<html lang="cs"><head><meta charset="utf-8">
<title>Faktura ${esc(f.no)}</title>
<style>
@font-face{font-family:Newsreader;font-style:normal;font-weight:400;src:url("${fonts}newsreader-latin.woff2") format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2212}
@font-face{font-family:Newsreader;font-style:normal;font-weight:400;src:url("${fonts}newsreader-latin-ext.woff2") format("woff2");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1EFF,U+20A0-20CF}
@font-face{font-family:Newsreader;font-style:italic;font-weight:400;src:url("${fonts}newsreader-italic-latin.woff2") format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2212}
@font-face{font-family:Newsreader;font-style:italic;font-weight:400;src:url("${fonts}newsreader-italic-latin-ext.woff2") format("woff2");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1EFF,U+20A0-20CF}
@font-face{font-family:Manrope;font-style:normal;font-weight:200 800;src:url("${fonts}manrope-latin.woff2") format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2212}
@font-face{font-family:Manrope;font-style:normal;font-weight:200 800;src:url("${fonts}manrope-latin-ext.woff2") format("woff2");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1EFF,U+20A0-20CF}
@page{size:A4;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
:root{--ink:#1a1917;--soft:#56534d;--faint:#63605a;--line:rgba(26,25,23,.14);--paper:#edece8}
html{background:${nahled ? '#e3e1dc' : '#fff'}}
body{font:400 9.5pt/1.6 Manrope,system-ui,sans-serif;color:var(--ink);-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{width:210mm;min-height:297mm;margin:0 auto;padding:18mm 18mm 16mm;background:#fff;display:flex;flex-direction:column}
${nahled ? '.page{margin:6mm auto;box-shadow:0 1px 8px rgba(26,25,23,.15)}' : ''}
@media print{html{background:#fff}.page{margin:0;box-shadow:none}}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:12mm}
.logo{width:46mm;height:auto;color:var(--ink);display:block}
.title{text-align:right}
h1{font:400 30pt/1.08 Newsreader,Georgia,serif;letter-spacing:-.01em}
h1 em{font-style:italic;color:var(--soft)}
.label{font-weight:500;font-size:7.5pt;line-height:1.4;letter-spacing:.22em;text-transform:uppercase;color:var(--faint)}
.caron{display:inline-block;width:.6em;height:.32em;background:currentColor;margin-right:.6em;vertical-align:.18em;clip-path:polygon(0 0,12% 0,50% 62%,88% 0,100% 0,50% 100%)}
.title .label{margin-top:2mm}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:12mm;margin-top:14mm;padding-top:6mm;border-top:1px solid var(--ink)}
.party .label{margin-bottom:2.5mm}
.party .name{font:400 14pt/1.2 Newsreader,Georgia,serif;margin-bottom:1.5mm}
.party p{color:var(--ink)}
.party .muted{color:var(--soft)}
.meta{display:grid;grid-template-columns:repeat(4,1fr);gap:4mm 6mm;margin-top:10mm;padding:5mm 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.kv dt{font-weight:500;font-size:7pt;letter-spacing:.18em;text-transform:uppercase;color:var(--faint);line-height:1.4}
.kv dd{font-weight:500;font-size:10pt;margin-top:.5mm}
.kv.wide{grid-column:span 2}
table{width:100%;border-collapse:collapse;margin-top:10mm}
th{font-weight:500;font-size:7pt;letter-spacing:.18em;text-transform:uppercase;color:var(--faint);text-align:left;padding:0 0 2.5mm;border-bottom:1px solid var(--ink)}
td{padding:3.5mm 0;border-bottom:1px solid var(--line);vertical-align:top}
.num{text-align:right;white-space:nowrap;padding-left:6mm}
td.desc{width:58%}
.total{display:flex;justify-content:flex-end;align-items:baseline;gap:8mm;margin-top:7mm}
.total .sum{font:400 24pt/1.08 Newsreader,Georgia,serif;letter-spacing:-.01em}
.vat{text-align:right;margin-top:1.5mm;color:var(--soft)}
.pay{display:flex;justify-content:space-between;align-items:flex-end;gap:10mm;margin-top:8mm}
.pay .total{margin-top:0}
.pay-sum{margin-left:auto}
.qr-box{display:flex;flex-direction:column;align-items:flex-start}
.qr-box svg{width:32mm;height:32mm;display:block}
.qr-box figcaption{margin-top:1mm}
.note{margin-top:9mm;color:var(--soft);max-width:120mm}
.spacer{flex:1}
.foot{display:flex;justify-content:space-between;align-items:flex-end;gap:10mm;padding-top:5mm;border-top:1px solid var(--line);color:var(--soft);font-size:8.5pt}
.foot b{font-weight:500;color:var(--ink)}
</style></head>
<body>
<main class="page">
  <header class="top">
    <svg class="logo" viewBox="28 88 788 420" fill="currentColor" role="img" aria-label="Šimík photography">${LOGO_PATHS}</svg>
    <div class="title">
      <h1>Faktura <em>${esc(f.no)}</em></h1>
    </div>
  </header>

  <section class="parties">
    <div class="party">
      <p class="label"><span class="caron"></span>Dodavatel</p>
      <p class="name">${esc(d.jmeno)}</p>
      <p>${esc(d.ulice)}<br>${esc(d.mesto)}</p>
      <p>IČO ${esc(d.ico)}</p>
      <p class="muted">Nejsem plátce DPH.<br>${esc(d.rejstrik)}.</p>
    </div>
    <div class="party">
      <p class="label"><span class="caron"></span>Odběratel</p>
      <p class="name">${esc(o.nazev)}</p>
      <p>${lines(o.adresa)}</p>
      ${o.ico ? `<p>IČO ${esc(o.ico)}${o.dic ? ` · DIČ ${esc(o.dic)}` : ''}</p>` : o.dic ? `<p>DIČ ${esc(o.dic)}</p>` : ''}
    </div>
  </section>

  <dl class="meta">
    ${row('Vystaveno', datum(f.issued))}
    ${row('Datum plnění', datum(f.duzp))}
    ${row('Splatnost', datum(f.due))}
    ${row('Úhrada', esc(uhrada))}
    ${prevod ? row('Číslo účtu', esc(d.ucet)) : ''}
    ${prevod ? row('Variabilní symbol', esc(f.vs)) : ''}
    ${prevod && iban ? row('IBAN', nbsp(esc(ibanTisk(iban))), 'wide') : ''}
  </dl>

  <table>
    <thead><tr><th>Položka</th><th class="num">Množství</th><th class="num">Cena za kus</th><th class="num">Celkem</th></tr></thead>
    <tbody>
    ${pol.map((p) => `<tr><td class="desc">${esc(p.popis)}</td><td class="num">${mnozstvi(p.mnozstvi)}${p.jednotka ? ` ${esc(p.jednotka)}` : ''}</td><td class="num">${castka(p.cena)}</td><td class="num">${castka(radek(p))}</td></tr>`).join('\n    ')}
    </tbody>
  </table>

  <section class="pay">
    ${spd ? `<figure class="qr-box">${qrSvg(spd)}<figcaption class="label">QR platba</figcaption></figure>` : ''}
    <div class="pay-sum">
      <div class="total"><span class="label">Celkem k úhradě</span><span class="sum">${castka(total)}</span></div>
      <p class="vat">Nejsem plátce DPH, cena je konečná.</p>
    </div>
  </section>
  ${f.poznamka ? `<p class="note">${lines(f.poznamka)}</p>` : ''}

  <div class="spacer"></div>
  <footer class="foot">
    <div><b>Vystavil: ${esc(d.jmeno)}</b><br>${esc(d.znacka || '')}</div>
    <div style="text-align:right">${[d.email, d.telefon && nbsp(d.telefon), d.web].filter(Boolean).map(esc).join('<br>')}</div>
  </footer>
</main>
</body></html>`;
}
