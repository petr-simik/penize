/* ============================================================
   Trh: záložka v Investicích
   Přehled trhu, sledované firmy, list s fakty a třídička podle pravidel.
   Žádná rada koupit nebo prodat, žádné skóre. Výpočty jsou v trh-vypocty.js,
   stahuje server (trh-api.js). Telefon a ukázka jen ukazují uložený výtah.

   Data v data.invest:
     sledovane [{ id: zkratka, nazev }]
     pravidla  [{ id, on, mez }]                jen to, co se liší od výchozího
     vytahy    [{ id: 'trh' | 'kandidati' | 'f:MSFT', data: [výtah] }]
   Výtah je schválně v poli bez id: při synchronizaci se bere vcelku, takže se
   nemůže smíchat cena z jednoho stažení s datem z druhého.
   ============================================================ */
import * as t from './trh-vypocty.js?v=mxzuaraq';
import { h, ico, icoBox, pct, cislo, panel, tile, bar, btn, timeChart } from './ui.js?v=mxzuaraq';

const SEZNAMY = [
  ['undervalued_large_caps', 'Velké firmy, které Yahoo řadí mezi levnější'],
  ['growth_technology_stocks', 'Technologické firmy, které Yahoo řadí mezi rostoucí'],
  ['most_actives', 'Nejobchodovanější akcie v USA'],
];
/* druh: cena = změna v % a pokles od maxima, sazba = změna v procentních bodech,
   index = změna v bodech, mena = změna v % bez hodnocení barvou. */
const TRH = [
  ['EUNL.DE', 'Svět', 'ETF na velké firmy z vyspělých zemí', 'cena', 'EUR'],
  ['^GSPC', 'USA', 'index S&P 500, 500 velkých firem', 'cena', 'bodů'],
  ['^IXIC', 'USA, technologie', 'index Nasdaq Composite', 'cena', 'bodů'],
  ['^STOXX', 'Evropa', 'index STOXX 600', 'cena', 'bodů'],
  ['IS3N.DE', 'Rozvíjející se země', 'ETF, hlavně Čína, Indie, Tchaj-wan', 'cena', 'EUR'],
  ['GC=F', 'Zlato', 'nejbližší termínová cena, trojská unce', 'cena', 'USD'],
  ['^VIX', 'Čekané výkyvy', 'index VIX, americké akcie na 30 dní', 'index', 'bodů'],
  ['^TNX', 'Americké dluhopisy', 'roční výnos na 10 let', 'sazba', '%'],
  ['EURCZK=X', 'Euro', '1 EUR v korunách', 'mena', 'Kč'],
  ['CZK=X', 'Dolar', '1 USD v korunách', 'mena', 'Kč'],
];
const CTVRTHODINA = 15 * 6e4;

export function createTrh(api, inv) {
  const { fmtCzk, todayIso, toast, skloneni } = api;
  const { I, S, form, zmen, souhrn, cile, dotaz, naPocitaci } = inv;

  let otevrena = null;           // zkratka firmy, jejíž list je otevřený
  let pravidlaOtevrena = false;
  let nalez = null;              // výsledky hledání
  let kandidatiSurovi = null;    // s výtahy, jen v paměti
  let seznam = SEZNAMY[0][0];
  let obnovaV = 0;
  const pamet = new Map();       // čerstvě stažené výtahy
  const zpravy = new Map();
  const bezi = new Set();
  const chyby = new Map();

  /* ---------- text ---------- */
  const den = (iso) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return `${d}.\u00a0${m}.\u00a0${y}`; };
  // Yahoo si s českými znaky neporadí: „ČEZ“ mu nic neříká, „CEZ“ ano.
  const bezHacku = (x) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const denMistni = (iso) => { const d = new Date(iso); return `${d.getDate()}.\u00a0${d.getMonth() + 1}.\u00a0${d.getFullYear()}`; };
  const cas = (iso) => `${denMistni(iso)} ${new Date(iso).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}`;
  const cenaText = (n) => { const [a, b] = cislo(n, Math.abs(n) >= 5000 ? 0 : Math.abs(n) < 1 ? 4 : 2).split(','); return a.replace(/\B(?=(\d{3})+$)/g, '\u00a0') + (b ? ',' + b : ''); };
  const seZnamenkem = (text) => (/^−/.test(text) || /^0([,.]0+)?( %)?$/.test(text) ? text : '+' + text);
  const zmena = (p) => seZnamenkem(pct(p));
  const barva = (p) => (p > 0.0005 ? 'is-up' : p < -0.0005 ? 'is-down' : '');

  // Odkaz ven. Projde jen http a https, cizí stránka nedostane ani adresu aplikace.
  function odkaz(text, url, cls = 'out-link') {
    const u = url && t.bezpecnyOdkaz(url);
    return u ? h('a', { class: cls, href: u, target: '_blank', rel: 'noreferrer noopener', text }) : h('span', { text });
  }
  function zdrojRadek(zdroje, pozn) {
    const l = [...new Map(zdroje.filter((x) => x?.nazev && x.at).map((x) => [`${x.nazev} ${cas(x.at)}`, x])).values()];
    if (!l.length) return null;
    return h('p', { class: 'fine zdroj' }, l.length > 1 ? 'Zdroje: ' : 'Zdroj: ',
      l.map((x, k) => [k ? '; ' : '', odkaz(x.nazev, x.url), `, staženo ${cas(x.at)}`]), '.', pozn ? ` ${pozn}` : '');
  }
  function stari(at) {
    const d = t.starDnu(at);
    if (d < 1) return null;
    return h('p', { class: 'note todo-text', text: `Údaje jsou ${d} ${skloneni(d, 'den', 'dny', 'dní')} staré.${naPocitaci() ? '' : ' Nové stáhne aplikace v počítači.'}` });
  }

  /* ------------------------------------------------------------
     Uložený výtah a stahování
     ------------------------------------------------------------ */
  const atVytahu = (v) => v?.zdroje?.cena?.at || v?.zdroje?.trh?.at || v?.zdroje?.repo?.at || v?.at || '';
  function vytah(id) {
    const ulozeny = I().vytahy.find((x) => x.id === id)?.data?.[0] || null;
    const cerstvy = pamet.get(id) || null;
    return cerstvy && atVytahu(cerstvy) >= atVytahu(ulozeny) ? cerstvy : ulozeny;
  }
  /* Do dat se zapisuje nejvýš jednou denně (nebo po stisku Aktualizovat). Každý
     zápis totiž znamená zálohu a synchronizaci. Mezitím stačí paměť. */
  function uloz(id, data, hned) {
    pamet.set(id, data);
    const l = I().vytahy;
    const old = l.find((x) => x.id === id);
    if (old && !hned && denMistni(atVytahu(old.data?.[0]) || 0) === denMistni(atVytahu(data) || 0)) return false;
    if (old) old.data = [data]; else l.push({ id, data: [data] });
    return true;
  }
  async function stahni(klic, url, hotovo) {
    if (bezi.has(klic)) return;
    bezi.add(klic); chyby.delete(klic);
    try { hotovo(await dotaz(url)); } catch (err) { chyby.set(klic, err.message); }
    bezi.delete(klic);
  }
  const sledovane = () => I().sledovane;
  const jeSledovana = (s) => sledovane().some((x) => x.id === s);
  const nactiFirmu = (s, hned) => stahni('f:' + s, '/api/trh/firma?s=' + encodeURIComponent(s), (v) => {
    if (jeSledovana(s)) { if (uloz('f:' + s, v, hned)) api.save(); } else pamet.set('f:' + s, v);
  });
  const nactiZpravy = (s, nazev) => stahni('z:' + s, `/api/trh/zpravy?s=${encodeURIComponent(s)}&nazev=${encodeURIComponent(nazev || '')}`, (v) => zpravy.set(s, v));

  async function obnov(hned = false) {
    if (!naPocitaci() || bezi.has('vse')) return;
    bezi.add('vse');
    obnovaV = Date.now();
    api.renderAll();
    let zapsat = false;
    await Promise.all([
      stahni('trh', '/api/trh/prehled', (v) => { if (uloz('trh', v, hned)) zapsat = true; }),
      nactiZpravy('', ''),
      ...sledovane().map((x) => nactiFirmu(x.id, hned)),
      otevrena && !jeSledovana(otevrena) ? nactiFirmu(otevrena) : null,
    ]);
    bezi.delete('vse');
    if (zapsat) api.save();
    api.renderAll();
    if (hned) toast([...chyby.keys()].some((k) => !k.startsWith('z:')) ? 'Něco se nepodařilo načíst, u toho zůstala starší čísla' : 'Trh je aktuální');
  }

  async function otevri(s, nazev) {
    otevrena = s; nalez = null;
    api.renderAll(); scrollTo(0, 0);
    if (!naPocitaci()) return;
    const v = pamet.get('f:' + s);
    const cerstvy = v && Date.now() - Date.parse(atVytahu(v)) < CTVRTHODINA && v.pokles !== undefined && !v.zKandidatu;
    await Promise.all([cerstvy ? null : nactiFirmu(s), zpravy.has(s) ? null : nactiZpravy(s, nazev || v?.nazev)]);
    api.renderAll();
  }
  const zavri = () => { otevrena = null; api.renderAll(); scrollTo(0, 0); };

  function sleduj(s, nazev) {
    const v = pamet.get('f:' + s);
    zmen((i) => {
      if (!i.sledovane.some((x) => x.id === s)) i.sledovane.push({ id: s, nazev });
      if (v) uloz('f:' + s, v, true);
    }, `${nazev} sleduješ`);
  }
  const nesleduj = (s, nazev) => zmen((i) => {
    i.sledovane = i.sledovane.filter((x) => x.id !== s);
    i.vytahy = i.vytahy.filter((x) => x.id !== 'f:' + s);
  }, `${nazev} už nesleduješ`);

  function hledej() {
    form({
      title: 'Najít firmu', color: 'blue', submit: 'Najít',
      note: 'Napiš název nebo zkratku z burzy. Ven jde jen to, co sem napíšeš.',
      fields: [{ key: 'q', label: 'Firma', required: true, placeholder: 'třeba Microsoft nebo CEZ.PR' }],
      onSave: (x) => {
        nalez = { q: x.q, stav: 'hledam' }; api.renderAll();
        dotaz('/api/kurzy/hledej?q=' + encodeURIComponent(bezHacku(x.q)))
          .then((l) => { nalez = { q: x.q, firmy: l.filter((y) => y.type === 'EQUITY') }; })
          .catch((err) => { nalez = { q: x.q, chyba: err.message }; })
          .finally(() => api.renderAll());
      },
    });
  }

  /* ------------------------------------------------------------
     Hlavní stránka
     ------------------------------------------------------------ */
  function render() {
    if (naPocitaci() && Date.now() - obnovaV > CTVRTHODINA && !bezi.has('vse')) setTimeout(() => obnov());
    if (otevrena) return listFirmy(otevrena);
    return [panelTrhu(), panelSledovane(), panelKandidati(), panelZprav('', 'Zprávy z trhu', 'Titulky v angličtině, tak jak přišly. Vybírá je Yahoo, já je neověřuju ani nehodnotím.'),
      h('p', { class: 'fine', text: 'Trh je přehled faktů a třídička podle tvých pravidel, ne rada, co koupit nebo prodat. Rozhodnutí je na tobě. Minulý vývoj neříká, jaký bude ten další.' })];
  }
  function akce() {
    return !otevrena && naPocitaci() && h('button', { type: 'button', class: 'btn btn-quiet', disabled: bezi.has('vse'), onclick: () => obnov(true) }, ico('i-repeat'), bezi.has('vse') ? 'Načítám' : 'Aktualizovat');
  }

  /* ---------- přehled trhu ---------- */
  function krivka(body) {
    if (body.length < 2) return null;
    const NS = 'http://www.w3.org/2000/svg';
    const min = Math.min(...body), max = Math.max(...body), W = 200, V = 36;
    const y = (c) => 3 + (1 - (c - min) / (max - min || 1)) * (V - 6);
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${V}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', 'spark'); svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', body.map((c, i) => `${i ? 'L' : 'M'}${(i / (body.length - 1) * W).toFixed(1)} ${y(c).toFixed(1)}`).join(''));
    svg.append(p);
    return svg;
  }
  function kartaTrhu([symbol, nazev, popis, druh, jednotka], x) {
    const ukaz = (z) => {
      if (!z) return ['nevím', ''];
      if (druh === 'sazba') return [seZnamenkem(cislo(z.o, 2)) + ' p. b.', ''];
      if (druh === 'index') return [seZnamenkem(cislo(z.o, 1)), ''];
      return [zmena(z.p), druh === 'cena' ? barva(z.p) : ''];
    };
    const pole = (popisek, [text, cls]) => h('div', null, h('dt', { text: popisek }), h('dd', { class: cls, text }));
    const rozpeti = druh === 'cena'
      ? pole('od maxima', [zmena(x.rok.odMaxima), ''])
      : pole('za rok od do', [`${cislo(x.rok.min[1], druh === 'index' ? 0 : 2)} až ${cislo(x.rok.max[1], druh === 'index' ? 0 : 2)}`, '']);
    return h('article', { class: 'trh-karta' },
      h('header', null, h('h4', { text: nazev }), h('p', { text: popis })),
      h('div', { class: 'trh-cena' }, h('strong', { text: cenaText(x.cena) }), h('span', { text: jednotka })),
      krivka(x.krivka),
      h('dl', null, pole('den', ukaz(x.zmeny.den)), pole('měsíc', ukaz(x.zmeny.mesic)), pole('rok', ukaz(x.zmeny.rok)), rozpeti),
      h('p', { class: 'fine', text: `cena z ${cas(x.kdy)}` }));
  }
  function panelTrhu() {
    const v = vytah('trh');
    const chyba = chyby.get('trh') || v?.trhChyba;
    const obsah = [];
    if (v) {
      const karty = TRH.filter(([s]) => v.trh[s] && v.zdroje.trh).map((r) => kartaTrhu(r, v.trh[r[0]]));
      if (v.repo && v.zdroje.repo) {
        const r = v.repo;
        karty.push(h('article', { class: 'trh-karta' },
          h('header', null, h('h4', { text: 'Sazba ČNB' }), h('p', { text: 'repo sazba, od ní se odvíjí spořicí účty' })),
          h('div', { class: 'trh-cena' }, h('strong', { text: cislo(r.h, 2) }), h('span', { text: '%' })),
          h('dl', null,
            h('div', null, h('dt', { text: 'platí od' }), h('dd', { text: den(r.od) })),
            r.predtim != null && h('div', null, h('dt', { text: 'předtím' }), h('dd', { text: `${cislo(r.predtim, 2)} %` })),
            r.predRokem != null && h('div', null, h('dt', { text: 'před rokem' }), h('dd', { text: `${cislo(r.predRokem, 2)} %` }))),
          r.budouci && h('p', { class: 'fine', text: `Od ${den(r.budouci[0])} bude ${cislo(r.budouci[1], 2)} %.` })));
      }
      obsah.push(stari(atVytahu(v)), h('div', { class: 'trh-mrizka' }, karty),
        zdrojRadek([v.zdroje.trh, v.zdroje.repo], 'Změna za měsíc a rok je proti závěru ve stejný den, „od maxima“ proti nejvyššímu závěru za poslední rok. Bez dividend. Index pražské burzy PX zdroj nemá.'));
    }
    if (chyba) obsah.push(h('p', { class: 'empty', text: `Ceny se teď nepodařilo načíst: ${chyba}` }));
    if (!v && !chyba) obsah.push(h('p', { class: 'empty', text: naPocitaci() ? 'Načítám.' : 'Přehled stáhne aplikace v počítači a přenese ho sem.' }));
    return panel({ title: 'Jak je na tom trh', color: 'blue', note: 'Křivka ukazuje poslední rok' }, obsah);
  }

  /* ---------- sledované firmy ---------- */
  const STAVY = { ne: 'nesplnila', nevim: 'nevím' };
  function popisVysledku(vys) {
    const zap = vys.filter((x) => x.on !== false);
    const jmena = (s) => zap.filter((x) => x.stav === s).map((x) => x.nazev.toLowerCase());
    const casti = ['ne', 'nevim'].filter((s) => jmena(s).length).map((s) => `${STAVY[s]}: ${jmena(s).join(', ')}`);
    return casti.length ? casti.join(' · ') : zap.length ? 'splnila všechna zapnutá pravidla' : 'žádné pravidlo není zapnuté';
  }
  function radekFirmy({ symbol, nazev, popis, cena, z, onclick, title }) {
    return h(onclick ? 'button' : 'div', { type: onclick ? 'button' : null, class: 'row row-firma', onclick, title },
      h('span', { class: 'row-main' }, h('b', { text: nazev }), h('span', { text: `${symbol}${popis ? ' · ' + popis : ''}` })),
      cena && h('span', { class: 'row-num' }, h('b', { text: cena }), z && h('span', { class: barva(z.p), text: `${zmena(z.p)} za den` })),
      onclick && ico('i-chevron'));
  }
  function panelSledovane() {
    const l = [...sledovane()].sort((a, b) => a.nazev.localeCompare(b.nazev, 'cs'));
    const zPortfolia = I().tituly.filter((x) => x.druh === 'akcie' && x.symbol && !jeSledovana(x.symbol) && (x.kusy == null || x.kusy > 0));
    return panel({ title: 'Sledované firmy', color: 'blue', note: 'Klikni a otevře se list s fakty', action: naPocitaci() && btn('Najít firmu', hledej, { kind: 'primary', icon: 'i-plus' }) },
      nalez && vysledkyHledani(),
      l.length ? h('div', { class: 'rows' }, l.map((x) => {
        const v = vytah('f:' + x.id);
        return radekFirmy({
          symbol: x.id, nazev: x.nazev, onclick: () => otevri(x.id, x.nazev),
          popis: v ? popisVysledku(t.vyhodnot(v, I().pravidla)) : chyby.get('f:' + x.id) || (naPocitaci() ? 'načítám' : 'list se stáhne v počítači'),
          cena: v && `${cenaText(v.cena[0])} ${t.jednotka(v.mena)}`, z: v?.zmeny.den,
        });
      })) : !nalez && h('p', { class: 'empty', text: naPocitaci() ? 'Zatím nic. Najdi firmu podle názvu, nebo otevři některou z kandidátů.' : 'Zatím nic. Firmy se přidávají v počítači.' }),
      zPortfolia.length > 0 && naPocitaci() && h('div', { class: 'chips' }, h('span', { class: 'fine', text: 'Držíš v portfoliu:' }), zPortfolia.map((x) => h('button', { type: 'button', class: 'chip', text: x.nazev, onclick: () => otevri(x.symbol, x.nazev) }))));
  }
  function vysledkyHledani() {
    const zavriHledani = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Zavřít výsledky hledání', onclick: () => { nalez = null; api.renderAll(); } }, ico('i-close'));
    const hlava = h('div', { class: 'rows-title' }, h('span', { text: `Hledání: ${nalez.q}` }), zavriHledani);
    if (nalez.stav === 'hledam') return h('div', { class: 'rows' }, hlava, h('p', { class: 'empty', text: 'Hledám.' }));
    if (!nalez.firmy?.length) return h('div', { class: 'rows' }, hlava, h('p', { class: 'empty', text: nalez.chyba || 'Žádnou akcii firmy jsem nenašel. ETF a fondy patří do Portfolia.' }));
    return h('div', { class: 'rows' }, hlava, nalez.firmy.map((x) => radekFirmy({ symbol: x.symbol, nazev: x.name, popis: x.exchange, onclick: () => otevri(x.symbol, x.name) })));
  }

  /* ---------- kandidáti ---------- */
  function zmenPravidlo(id, zm) {
    const i = I();
    const old = i.pravidla.find((x) => x.id === id);
    if (old) Object.assign(old, zm); else i.pravidla.push({ id, ...zm });
    ulozKandidaty();
    api.save(); api.renderAll();
  }
  // Do dat jde jen jméno a výsledek pravidel, celé výtahy dvaceti firem ne.
  function ulozKandidaty() {
    if (!kandidatiSurovi) return;
    const k = kandidatiSurovi;
    uloz('kandidati', {
      v: 1, at: k.at, zdroj: k.zdroj, seznam: k.seznam, meze: JSON.stringify(I().pravidla),
      firmy: k.firmy.map((x) => ({ symbol: x.symbol, nazev: x.nazev, obor: x.vytah?.obor.nazev || null, chyba: x.chyba || null, vys: x.vytah ? t.vyhodnot(x.vytah, I().pravidla).map((r) => [r.id, r.stav]) : [] })),
    }, true);
  }
  async function nactiKandidaty() {
    const chci = seznam;
    const p = stahni('kandidati', '/api/trh/kandidati?seznam=' + chci, (v) => {
      kandidatiSurovi = v;
      for (const x of v.firmy) if (x.vytah && !pamet.has('f:' + x.symbol) && !jeSledovana(x.symbol)) pamet.set('f:' + x.symbol, { ...x.vytah, zKandidatu: true });
      ulozKandidaty(); api.save();
    });
    api.renderAll();
    await p;
    api.renderAll();
  }
  function panelPravidel() {
    const l = t.nastaveniPravidel(I().pravidla);
    const zap = l.filter((x) => x.on).length;
    return h('details', { open: pravidlaOtevrena, ontoggle: (e) => { pravidlaOtevrena = e.target.open; } },
      h('summary', { text: `Pravidla (${zap} ${skloneni(zap, 'zapnuté', 'zapnutá', 'zapnutých')} z ${l.length})` }),
      h('p', { class: 'note', text: 'Meze jsou jen výchozí nastavení, ne pravda o tom, co je dobrá firma. Uprav si je podle sebe.' }),
      h('div', { class: 'pravidla' }, l.map(({ p, on, mez }) => h('div', { class: 'pravidlo' + (on ? '' : ' is-off') },
        h('label', { class: 'field-check' }, h('input', { type: 'checkbox', checked: on, onchange: (e) => zmenPravidlo(p.id, { on: e.target.checked }) }),
          h('span', null, p.nazev, h('em', { text: p.popis(mez) }))),
        mez != null && h('span', { class: 'pravidlo-mez' },
          h('input', {
            type: 'text', inputmode: 'decimal', value: String(mez).replace('.', ','), 'aria-label': `${p.nazev}, mez`, disabled: !on,
            onchange: (e) => {
              const n = api.parseNum(e.target.value);
              if (n == null || !Number.isFinite(n)) { e.target.value = String(mez).replace('.', ','); return; }
              zmenPravidlo(p.id, { mez: Math.min(p.max, Math.max(p.min, p.krok === 1 ? Math.round(n) : n)) });
            },
          }), h('span', { text: p.jednotka }))))),
      I().pravidla.length > 0 && btn('Vrátit výchozí pravidla', () => { zmen((i) => { i.pravidla = []; }, 'Pravidla jsou výchozí'); ulozKandidaty(); api.save(); api.renderAll(); }));
  }
  function panelKandidati() {
    const v = vytah('kandidati');
    const nacitam = bezi.has('kandidati');
    const obsah = [panelPravidel()];
    if (naPocitaci()) {
      obsah.push(h('div', { class: 'row-actions kandidati-vyber' },
        h('select', { 'aria-label': 'Odkud brát jména firem', onchange: (e) => { seznam = e.target.value; } }, SEZNAMY.map(([k, x]) => h('option', { value: k, text: x, selected: k === seznam }))),
        h('button', { type: 'button', class: 'btn btn-primary', disabled: nacitam, onclick: nactiKandidaty }, nacitam ? 'Procházím výkazy' : v ? 'Projít znovu' : 'Projít firmy')));
    }
    if (chyby.has('kandidati')) obsah.push(h('p', { class: 'empty', text: `Nepodařilo se: ${chyby.get('kandidati')}` }));
    if (v) {
      const vysledky = v.firmy.filter((x) => !x.chyba).map((x) => ({ ...x, vys: x.vys.map(([id, stav]) => ({ id, stav, nazev: t.PRAVIDLA.find((p) => p.id === id)?.nazev || id, on: t.nastaveniPravidel(I().pravidla).find((q) => q.p.id === id)?.on })) }))
        .sort((a, b) => a.nazev.localeCompare(b.nazev, 'cs'));
      const skup = (s) => vysledky.filter((x) => t.skupina(x.vys) === s);
      const radky = (l) => h('div', { class: 'rows' }, l.map((x) => radekFirmy({ symbol: x.symbol, nazev: x.nazev, popis: popisVysledku(x.vys), onclick: naPocitaci() || vytah('f:' + x.symbol) ? () => otevri(x.symbol, x.nazev) : null })));
      const ano = skup('ano'), nevim = skup('nevim'), ne = skup('ne');
      const bez = v.firmy.filter((x) => x.chyba);
      obsah.push(stari(v.at));
      if (v.meze !== JSON.stringify(I().pravidla)) obsah.push(h('p', { class: 'note todo-text', text: `Pravidla se od posledního procházení změnila.${naPocitaci() ? ' Projdi firmy znovu.' : ''}` }));
      obsah.push(
        h('div', { class: 'rows-title' }, h('b', { text: 'Splnily všechna zapnutá pravidla' }), h('span', { text: 'podle abecedy' })),
        ano.length ? radky(ano) : h('p', { class: 'empty', text: 'Tentokrát žádná. To je taky výsledek.' }),
        nevim.length > 0 && h('div', { class: 'rows-title' }, h('b', { text: 'Nic neporušily, ale něco nevím' })), nevim.length > 0 && radky(nevim),
        ne.length > 0 && h('details', null, h('summary', { text: `Něco nesplnily (${ne.length})` }), radky(ne)),
        bez.length > 0 && h('p', { class: 'fine', text: `Bez dat: ${bez.map((x) => x.symbol).join(', ')}.` }),
        zdrojRadek([v.zdroj], v.zdroj.url && 'Z tohohle seznamu beru jen jména firem, hodnocení ani pořadí ne. Pravidla počítám z výkazů na Yahoo Finance. S výkazem u úřadu se firma porovná, až otevřeš její list.'));
    } else if (!chyby.has('kandidati')) obsah.push(h('p', { class: 'empty', text: naPocitaci() ? 'Vezmu 20 firem ze zvoleného seznamu a každou projdu podle tvých pravidel.' : 'Firmy se procházejí v počítači, výsledek se přenese sem.' }));
    return panel({ title: 'Kandidáti k prozkoumání', color: 'blue', note: 'Firmy roztříděné podle pravidel, která si sám nastavíš. Splněná pravidla neznamenají, že je to dobrá investice.' }, obsah);
  }

  /* ---------- zprávy ---------- */
  function panelZprav(s, title, note) {
    if (!naPocitaci()) return null;
    const z = zpravy.get(s);
    const chyba = chyby.get('z:' + s);
    return panel({ title, note },
      z?.zpravy.length ? h('ul', { class: 'zpravy' }, z.zpravy.map((x) => h('li', null, odkaz(x.titulek, x.url), h('span', { text: `${x.web} · ${cas(x.kdy)}` }))))
        : h('p', { class: 'empty', text: chyba ? `Zprávy se nepodařilo načíst: ${chyba}` : z ? 'Žádná zpráva, která by firmu jmenovala.' : 'Načítám.' }),
      z && zdrojRadek([{ nazev: 'Yahoo Finance, titulky', url: 'https://finance.yahoo.com/news/', at: z.at }]));
  }

  /* ------------------------------------------------------------
     List firmy
     ------------------------------------------------------------ */
  function listFirmy(s) {
    const v = vytah('f:' + s);
    const nacitam = bezi.has('f:' + s);
    const zpet = btn('Zpět na trh', zavri, { icon: 'i-chevron' });
    zpet.classList.add('btn-zpet');
    if (!v) {
      return [h('div', { class: 'row-actions' }, zpet),
        panel({ title: s }, h('p', { class: 'empty', text: chyby.get('f:' + s) || (naPocitaci() ? 'Načítám ceny a výkazy.' : 'List se stáhne, až firmu otevřeš v počítači.') }))];
    }
    const pp = t.proProti(v, I().pravidla);
    const sleduju = jeSledovana(s);
    const mena = t.jednotka(v.mena);
    return [
      h('div', { class: 'row-actions list-hlava' }, zpet,
        h('div', null, h('h3', { text: v.nazev }), h('p', { text: [v.symbol, v.burza, v.obor.nazev].filter(Boolean).join(' · ') })),
        sleduju ? btn('Přestat sledovat', () => nesleduj(s, v.nazev)) : btn('Sledovat', () => sleduj(s, v.nazev), { kind: 'primary', icon: 'i-plus' })),
      nacitam && h('p', { class: 'note', text: v.zKandidatu ? 'Načítám dlouhou historii a porovnávám výkazy s úřadem.' : 'Načítám nová čísla.' }),
      chyby.has('f:' + s) && h('p', { class: 'note todo-text', text: `Nová čísla se nepodařilo načíst: ${chyby.get('f:' + s)}` }),
      stari(atVytahu(v)),
      dlazdice(v, mena),
      panelPro(v, pp),
      panelNevim(v, pp),
      panelCeny(v, mena),
      panelVykazu(v),
      panelDopadu(v, mena),
      panelHlaseni(v),
      panelZprav(s, 'Zprávy o firmě', 'Jen titulky, které firmu jmenují. Yahoo je vybírá samo, neověřuju je.'),
      h('p', { class: 'fine', text: 'Tenhle list je přehled faktů, ne rada koupit nebo prodat. Nevidí, co firmu čeká, jak dobré je její vedení ani konkurence.' }),
    ].filter(Boolean);
  }
  function dlazdice(v, mena) {
    const pe = t.cenaKZisku(v);
    const kdy = `cena z ${cas(v.cena[1])}`;
    const l = [
      ['c-chart', 'blue', { popis: 'Cena akcie', hodnota: `${cenaText(v.cena[0])} ${mena}`, obdobi: kdy, z: 'cena' }],
      v.zmeny.rok && ['i-repeat', 'teal', { popis: 'Za rok', hodnota: zmena(v.zmeny.rok.p), obdobi: `proti ${den(v.zmeny.rok.od)}, bez dividend`, z: 'cena' }],
      v.rok && ['c-layers', 'teal', { popis: 'Od ročního maxima', hodnota: zmena(v.rok.odMaxima), obdobi: `nejvyšší závěr ${cenaText(v.rok.max[1])} ${mena}, ${den(v.rok.max[0])}`, z: 'cena' }],
      ['c-receipt', 'blue', { popis: 'Cena k zisku (P/E)', hodnota: pe.stav === 'ok' ? `${cislo(pe.h)}×` : pe.stav === 'ztrata' ? 'ztráta' : 'nevím', obdobi: pe.stav === 'nevim' ? pe.duvod : `zisk za 12 měsíců do ${t.mesicRok(pe.zisk[0])}`, z: ['cena', 'vykaz'] }],
    ].filter(Boolean).map(([icon, color, u]) => [icon, color, t.udaj(v, u)]).filter(([, , u]) => u);
    return h('div', null, h('div', { class: 'tiles tiles-trh' }, l.map(([icon, color, u]) => tile({ icon, color, label: u.popis, value: u.hodnota, note: u.obdobi }))), zdrojRadek([v.zdroje.cena, v.zdroje.vykaz]));
  }

  function panelPro(v, { pro, proti }) {
    const sloupec = (nadpis, l) => h('section', { class: 'pro-sloupec' }, h('h4', { text: nadpis }),
      l.length ? h('ul', null, l.map((x) => {
        const u = t.udaj(v, { popis: '', hodnota: x.text, obdobi: x.obdobi, z: x.z });
        return u && h('li', null, h('p', { text: u.hodnota }), h('span', null, `${u.obdobi} · `, x.url ? odkaz('hlášení u úřadu', x.url) : [...new Map(u.zdroje.map((z) => [z.nazev, z])).values()].map((z, k) => [k ? ', ' : '', odkaz(z.nazev, z.url)])));
      })) : h('p', { class: 'empty', text: 'Z toho, co hlídám, tu nic není. Neznamená to, že nic neexistuje.' }));
    return panel({ title: 'Co mluví pro a co proti', color: 'blue', note: 'Věty skládá program z čísel ve výkazech, pro každou firmu stejně. Kde je hranice, rozhoduje o straně ta, kterou máš v pravidlech. Počet vět nic neznamená.' },
      h('div', { class: 'cols-2 pro-proti' }, sloupec('Pro', pro), sloupec('Proti', proti)));
  }
  function panelNevim(v, { nevim }) {
    if (!nevim.length) return null;
    return panel({ title: 'Co nevím', note: 'Radši to přiznám, než abych hádal' },
      h('ul', { class: 'hints' }, nevim.map((x) => h('li', null, ico('i-alert'), h('span', null, h('b', { text: `${x.nazev}: ` }), x.text)))));
  }

  function panelCeny(v, mena) {
    const l = v.mesice || [];
    if (l.length < 6) return null;
    const x = l.map(([m]) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1);
    const p = v.pokles;
    const { posl } = v.div;
    const fakta = [
      p && { popis: 'Nejhorší pokles v historii', hodnota: pct(p.p), obdobi: `${t.mesicRok(p.vrchol[0])} až ${t.mesicRok(p.dno[0])}, ${p.zpet ? `zpátky v ${t.mesicRok(p.zpet)}` : 'zatím se nevrátila'}`, z: 'historie' },
      v.zmeny.mesic && { popis: 'Za měsíc', hodnota: zmena(v.zmeny.mesic.p), obdobi: `proti ${den(v.zmeny.mesic.od)}`, z: 'cena' },
      v.zmeny.den && { popis: 'Za den', hodnota: zmena(v.zmeny.den.p), obdobi: v.zmeny.den.od ? `proti ${den(v.zmeny.den.od)}` : 'proti předchozímu dni, podle Yahoo', z: 'cena' },
      { popis: 'Dividendy na akcii', hodnota: posl.n ? `${cislo(posl.h, 2)} ${mena}` : 'žádné', obdobi: `12 měsíců do ${den(posl.do)}, ${posl.n} ${skloneni(posl.n, 'výplata', 'výplaty', 'výplat')}`, z: 'cena' },
      posl.n > 0 && { popis: 'Dividenda k ceně', hodnota: pct(posl.h / v.cena[0]), obdobi: `výplaty za 12 měsíců k ceně z ${denMistni(v.cena[1])}, před daní`, z: 'cena' },
    ].filter(Boolean);
    return panel({ title: 'Cena v čase', color: 'blue', note: `Závěr každého měsíce v ${mena}, bez dividend. Osa nezačíná na nule.` },
      timeChart({
        x, series: [{ name: 'Cena', color: 'blue', values: l.map(([, c]) => c), width: 2 }], odNuly: false, height: 240, osaY: (c) => cislo(c, c && Math.abs(c) < 10 ? 2 : 0),
        popisX: (n) => `${(n % 12) + 1}/${Math.floor(n / 12)}`, osaX: x.filter((n) => n % 12 === 0).map((n) => [n, String(n / 12)]), fmt: (c) => `${cenaText(c)} ${mena}`,
        label: `Cena akcie od ${l[0][0]} do ${l[l.length - 1][0]}: z ${cenaText(l[0][1])} na ${cenaText(l[l.length - 1][1])} ${mena}`,
      }),
      mrizkaFaktu(v, fakta), zdrojRadek([v.zdroje.historie, v.zdroje.cena]));
  }
  function mrizkaFaktu(v, l) {
    return h('dl', { class: 'facts' }, l.map((x) => t.udaj(v, x)).filter(Boolean).map((u) => h('div', null, h('dt', { text: u.popis }), h('dd', null, u.hodnota, h('small', { text: u.obdobi })))));
  }

  /* ---------- výkazy ---------- */
  const RADKY = [
    ['trzby', 'Tržby'], ['provozni', 'Provozní zisk'], ['zisk', 'Čistý zisk'], ['volne', 'Volné peníze'], ['dividendy', 'Vyplacené dividendy'],
    ['dluh', 'Dluh'], ['hotovost', 'Hotovost a krátké investice'], ['jmeni', 'Vlastní kapitál'], ['akcie', 'Počet akcií'],
  ];
  function panelVykazu(v) {
    const { roky, ttm, ctvrt, mena } = v.vykaz;
    const konce = roky.trzby.length ? roky.trzby.map((x) => x[0]) : roky.zisk.map((x) => x[0]);
    if (!konce.length || !v.zdroje.vykaz) return panel({ title: 'Čísla z výkazů' }, h('p', { class: 'empty', text: 'Zdroj výkazy téhle firmy nemá.' }));
    const nejvic = Math.max(...roky.trzby.map((x) => Math.abs(x[1])), 1);
    const [del, jm] = nejvic >= 1e9 ? [1e9, 'mld.'] : [1e6, 'mil.'];
    const cisl = (k, x) => (x == null ? 'nevím' : k === 'akcie' ? `${cislo(x / 1e6, x < 1e8 ? 1 : 0)} mil.` : cislo((k === 'dividendy' ? Math.abs(x) : x) / del, 1));
    const najdi = (k, d) => roky[k].find((x) => x[0] === d)?.[1];
    const nejnov = (k) => ttm[k] || (ctvrt[k] || []).slice(-1)[0] || null;
    const posl = nejnov('zisk') || nejnov('trzby');
    const maPosledni = posl && posl[0] > konce[konce.length - 1];
    const sec = ['trzby', 'zisk'].map((k) => [k, t.overeni(v, k)]);
    const znacka = (k, d) => { const x = v.sec?.[k]?.find((y) => y.do === d); return x?.stav === 'sedi' ? ico('i-check', 'ico ico-sedi') : null; };
    const overeno = sec.filter(([, o]) => o.stav !== 'neni');
    const podani = [...new Map((v.sec?.trzby || []).concat(v.sec?.zisk || []).filter((x) => x.url).map((x) => [x.url, x])).values()].sort((a, b) => b.podano.localeCompare(a.podano));
    return panel({ title: 'Čísla z výkazů', note: `V ${jm} ${t.jednotka(mena)}, sloupec je konec účetního roku${maPosledni ? '. Poslední sloupec: tržby, zisk a volné peníze za posledních 12 měsíců, dluh, hotovost a akcie k tomu dni' : ''}` },
      naKonec(h('div', { class: 'mini-wrap' }, h('table', { class: 'mini mini-vykaz' },
        h('thead', null, h('tr', null, h('th', { text: '' }), konce.map((d) => h('th', { text: t.mesicRok(d) })), maPosledni && h('th', { text: `do ${t.mesicRok(posl[0])}` }))),
        h('tbody', null, RADKY.map(([k, nazev]) => h('tr', null, h('td', { text: nazev }),
          konce.map((d) => h('td', { class: najdi(k, d) == null ? 'is-nic' : '' }, znacka(k, d), cisl(k, najdi(k, d)))),
          maPosledni && h('td', { class: nejnov(k)?.[0] === posl[0] ? '' : 'is-nic', text: nejnov(k)?.[0] === posl[0] ? cisl(k, nejnov(k)[1]) : 'nevím' }))))))),
      overeno.length
        ? h('div', { class: 'overeni' }, overeno.map(([k, o]) => h('p', null, ico(o.stav === 'sedi' ? 'i-check' : 'i-alert'),
          h('span', { text: `${k === 'trzby' ? 'Tržby' : 'Čistý zisk'} ${o.stav === 'sedi' ? `sedí s výkazem u úřadu SEC, porovnáno ${o.let} ${skloneni(o.let, 'rok', 'roky', 'let')}.` : `nesedí s výkazem u úřadu SEC v ${o.spatne.length} z ${o.let} let.`}` }))),
        podani.length > 0 && h('p', { class: 'fine' }, 'Podání: ', podani.map((x, i) => [i ? ', ' : '', odkaz(`${x.forma} z ${den(x.podano)}`, x.url)]), '. Dluh, volné peníze a poslední sloupec jsou jen od Yahoo.'))
        : h('p', { class: 'note' }, h('b', { text: 'Bez úředního ověření. ' }), `${v.secDuvod || ''}${v.zdroje.vykaz.url ? ' Čísla sbírá Yahoo, u důležitého rozhodnutí je porovnej s výroční zprávou firmy.' : ''}`),
      zdrojRadek([v.zdroje.vykaz, overeno.length ? v.zdroje.sec : null], v.zdroje.vykaz.url && 'Tržby u Yahoo nemusí obsahovat ostatní provozní výnosy, firma sama pak může hlásit víc.'));
  }

  // Na telefonu se tabulka nevejde: ukáže se nejnovější konec, starší roky jsou vlevo.
  function naKonec(el) { requestAnimationFrame(() => { el.scrollLeft = el.scrollWidth; }); return el; }

  /* ---------- portfolio a cíle ---------- */
  function panelDopadu(v, mena) {
    const m = souhrn();
    const drzim = m.vsechny.find((x) => x.t.symbol === v.symbol && x.hodnota > 0);
    const kurz = v.mena === 'CZK' ? 1 : v.kurz?.h || null;
    const poradi = cile();
    const neznamy = (x) => x.c.ucet && I().ucty.find((u) => u.id === x.c.ucet)?.zustatek == null;
    const dalsi = poradi.find((x) => ['rezerva', 'castka'].includes(x.c.typ) && !x.chybi && !neznamy(x) && x.mam < x.cil);
    const vysledek = h('div', { class: 'dopad' });
    const kresli = () => {
      const c = S().trhCastka;
      const d = t.dopad({ castka: c, portfolio: m.hodnota, uzMam: drzim?.hodnota || 0, cena: v.cena[0], kurz, chybi: dalsi ? dalsi.cil - dalsi.mam : null });
      if (!d) { vysledek.replaceChildren(h('p', { class: 'empty', text: 'Napiš částku a uvidíš, co by udělala. Žádnou nenavrhuju.' })); return; }
      vysledek.replaceChildren(h('dl', { class: 'facts' }, [
        [`Podíl firmy v portfoliu${drzim ? ' i s tím, co už držíš' : ''}`, m.hodnota ? pct(d.podil) : '100 %', m.hodnota ? `z ${fmtCzk(m.hodnota + c)} po přidání` : 'v portfoliu zatím nic není'],
        ['Kdyby cena spadla na polovinu', `−${fmtCzk(d.polovina)}`, `${pct(d.polovinaPodil)} portfolia`],
        d.kusu != null && ['Kolik je to akcií', cislo(d.kusu, d.kusu < 10 ? 3 : 1), v.kurz ? `kurz ${cislo(v.kurz.h, 2)} Kč za 1 ${v.mena}, ${denMistni(v.kurz.kdy)}` : `cena z ${denMistni(v.cena[1])}`],
        d.zCile != null && [`Z toho, co chybí: ${dalsi.c.nazev}`, pct(d.zCile, 0), `chybí ${fmtCzk(dalsi.cil - dalsi.mam)}`],
      ].filter(Boolean).map(([a, b, c2]) => h('div', null, h('dt', { text: a }), h('dd', null, b, h('small', { text: c2 }))))));
    };
    let ukladani = null;
    const pole = h('input', {
      id: 'trh-castka', type: 'text', inputmode: 'decimal', autocomplete: 'off', value: S().trhCastka ?? '', placeholder: '0',
      oninput: (e) => { const n = api.parseNum(e.target.value); S().trhCastka = n > 0 ? Math.min(n, 1e9) : null; kresli(); clearTimeout(ukladani); ukladani = setTimeout(() => api.save(), 600); },
    });
    kresli();
    return panel({ title: 'Co by to udělalo s mým portfoliem', color: 'teal', note: 'Jen počty z tvých čísel' },
      h('div', { class: 'slider-top castka' }, h('label', { for: 'trh-castka', text: 'Kdybych dal' }), h('span', { class: 'with-unit' }, pole, h('span', { text: 'Kč' }))),
      vysledek,
      h('div', { class: 'rows-title' }, h('b', { text: 'Kde jsou tvoje cíle' }), h('span', { text: 'v pořadí, které sis nastavil' })),
      h('div', { class: 'rows' }, poradi.map((x) => h('div', { class: 'cil-radek', color: x.color },
        h('span', null, h('b', { text: x.c.nazev }), h('span', { text: neznamy(x) ? 'nevím, doplň zůstatek účtu' : x.text })),
        !neznamy(x) && !x.chybi && bar(x.podil, x.c.nazev), h('strong', { text: neznamy(x) || x.chybi || x.kdy === 'průměr' ? '' : x.kdy })))),
      h('ul', { class: 'hints' },
        v.mena !== 'CZK' && h('li', null, ico('c-globe'), h('span', null, h('b', { text: `Cena je v ${v.mena}. ` }), v.kurz?.rok ? `Za rok se ${v.mena} proti koruně ${v.kurz.rok.p >= 0 ? 'zvedlo' : 'propadlo'} o ${pct(Math.abs(v.kurz.rok.p))}, výsledek v korunách by se pohnul i o to.` : 'Výsledek v korunách se hýbe i s kurzem.')),
        h('li', null, ico('c-layers'), h('span', { text: 'Jestli tuhle firmu už držíš uvnitř ETF nebo fondu, nevím. Složení fondů neznám.' }))),
      v.zdroje.kurz && zdrojRadek([v.zdroje.kurz, v.zdroje.cena]));
  }

  function panelHlaseni(v) {
    if (!v.sec?.hlaseni?.length) return null;
    return panel({ title: 'Co firma hlásila úřadu', note: 'Povinná hlášení americkému úřadu SEC, v angličtině' },
      h('ul', { class: 'zpravy' }, v.sec.hlaseni.map((x) => h('li', null, odkaz(x.text[0].toUpperCase() + x.text.slice(1), x.url), h('span', { text: `${x.forma} · ${den(x.podano)}${x.za && /^10|^20|^40/.test(x.forma) ? ` · období do ${den(x.za)}` : ''}` })))),
      zdrojRadek([v.zdroje.sec]));
  }

  return { render, akce, jeList: () => !!otevrena };
}
