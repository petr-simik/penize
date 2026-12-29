/* ============================================================
   Přehled: jedna obrazovka, na které je vidět, jak na tom jsem,
   co teď udělat a kam to celé míří. Nic si nepočítá sama,
   skládá to, co ví Měsíc, Podnikání a Investice.
   ============================================================ */
import * as vyp from './vypocty.js?v=my8k46ph';
import { h, ico, icoBox, pct, cislo, tile, tecky, veta, vlna, prstenec, panel, seg, btn, openForm, timeChart, legend } from './ui.js?v=my8k46ph';

export function createPrehled(api) {
  const { fmtCzk, fmtDate, parseNum, todayIso, skloneni, toast, snapshot, undo } = api;
  const inv = () => api.invest;
  let horizont = '10';

  const dniText = (n) => `${n} ${skloneni(n, 'den', 'dny', 'dní')}`;
  // Desetinné číslo má v češtině vždycky „měsíce“, celé se skloňuje.
  const mesicuText = (n) => { const t = Math.round(n * 10) / 10; return `${cislo(t)} ${Number.isInteger(t) ? skloneni(t, 'měsíc', 'měsíce', 'měsíců') : 'měsíce'}`; };
  const zaKolik = (iso) => {
    const d = vyp.dnuMezi(todayIso(), iso);
    return d < 0 ? `${dniText(-d)} po termínu` : d === 0 ? 'dnes' : d === 1 ? 'zítra' : d < 45 ? `za ${dniText(d)}` : fmtDate(iso);
  };

  /* Všechny zůstatky najednou, ať se to dá projít za minutu. */
  function zapisZustatky() {
    const i = api.data.invest;
    const s = inv().souhrn();
    const ucty = s.ucty.filter((u) => !u.auto);
    const dluhy = s.dluhy;
    const fondy = s.vsechny.filter((x) => x.t.rezim === 'hodnota' && !x.t.fondy);   // Conseq má hodnotu z přehledu
    const values = {};
    for (const u of ucty) values['u:' + u.id] = u.zustatek;
    for (const d of dluhy) values['d:' + d.id] = d.ted;
    for (const x of fondy) values['t:' + x.t.id] = x.hodnota == null ? null : Math.round(x.hodnota);
    openForm({
      title: 'Kolik kde máš', color: 'teal',
      note: 'Opiš to z aplikace banky. Stačí jednou za měsíc, třeba po výplatě. Co nevíš, nech prázdné.',
      fields: [
        ...ucty.map((u) => ({ key: 'u:' + u.id, label: u.nazev, type: 'kc' })),
        ...fondy.map((x) => ({ key: 't:' + x.t.id, label: `${x.t.nazev}, hodnota teď`, type: 'kc' })),
        ...dluhy.map((d) => ({ key: 'd:' + d.id, label: `${d.nazev}, zbývá splatit`, type: 'kc', hint: d.zbyva == null ? 'Najdeš ve smlouvě nebo v bance' : null })),
        ...s.veci.filter((x) => x.cenaTed == null).map((x) => ({ key: 'v:' + x.id, label: `${x.nazev}, za kolik by se dnes prodalo`, type: 'kc', hint: 'Stačí odhad podle inzerátů' })),
      ],
      values,
      onSave: (v) => {
        snapshot();
        const dnes = todayIso();
        for (const u of i.ucty) if (v['u:' + u.id] != null) Object.assign(u, { zustatek: v['u:' + u.id], at: dnes });
        for (const x of fondy) if (v['t:' + x.t.id] != null) Object.assign(i.tituly.find((t) => t.id === x.t.id), { hodnota: v['t:' + x.t.id], hodnotaAt: dnes, ...(x.naklad == null ? {} : { vlozeno: Math.round(x.naklad) }) });
        for (const d of i.dluhy) if (v['d:' + d.id] != null) Object.assign(d, { zbyva: v['d:' + d.id], at: dnes });
        for (const x of s.veci) if (v['v:' + x.id] != null) inv().ulozVec(x.id, { cena: v['v:' + x.id], cenaAt: dnes });
        inv().fresh();
        inv().zapisDen();
        api.save();
        api.renderAll();
        toast('Zůstatky uložené', 'Vrátit', undo);
      },
    }, parseNum);
  }

  /* ---------- co teď udělat ---------- */
  function ukoly(m) {
    const out = [];
    const add = (o) => out.push(o);
    const mes = api.mesic();
    const poTerminu = mes.platby.filter((p) => p.due && p.due <= todayIso());
    const brzy = mes.platby.filter((p) => p.due && p.due > todayIso() && vyp.dnuMezi(todayIso(), p.due) <= 7);
    if (mes.konci != null && mes.konci <= 5) add({ color: 'green', icon: 'i-plus', title: mes.konci < 0 ? 'Založ další období' : 'Připrav další období', note: mes.konci < 0 ? `${mes.name} už skončilo` : `${mes.name} končí ${zaKolik(mes.to)}`, go: () => api.novyMesic() });
    if (poTerminu.length) add({ color: 'coral', icon: 'i-alert', title: `Zaplatit ${poTerminu.length === 1 ? poTerminu[0].label : `${poTerminu.length} ${skloneni(poTerminu.length, 'platbu', 'platby', 'plateb')}`}`, note: 'termín už je tady', num: fmtCzk(poTerminu.reduce((s, p) => s + p.left, 0)), go: () => api.goto('mesic') });
    else if (brzy.length) add({ color: 'green', icon: 'c-wallet', title: brzy.length === 1 ? brzy[0].label : `Platby do týdne: ${brzy.length}`, note: `první ${zaKolik(brzy[0].due)}`, num: fmtCzk(brzy.reduce((s, p) => s + p.left, 0)), go: () => api.goto('mesic') });
    if (m.chybi) add({ color: 'teal', icon: 'c-wallet', title: 'Doplň, kolik kde máš', note: `chybí ${m.chybi} ${skloneni(m.chybi, 'údaj', 'údaje', 'údajů')}, bez ${m.chybi === 1 ? 'něj' : 'nich'} výhled nesedí`, go: zapisZustatky });
    else {
      const nejstarsi = m.ucty.filter((u) => !u.auto && u.at).reduce((a, u) => (u.at < a ? u.at : a), todayIso());
      if (vyp.dnuMezi(nejstarsi, todayIso()) > 35) add({ color: 'teal', icon: 'c-wallet', title: 'Zkontroluj zůstatky', note: `naposledy ${fmtDate(nejstarsi)}`, go: zapisZustatky });
    }
    const dan = api.danOdlozit();
    if (dan > 0) add({ color: 'amber', icon: 'c-bank', title: 'Odlož na daně z focení', note: 'z plateb, které už přišly', num: fmtCzk(dan), go: () => api.goto('podnikani') });
    for (const t of api.terminy().filter((t) => vyp.dnuMezi(todayIso(), t.date) <= 60).slice(0, 2)) add({ color: 'amber', icon: 'i-file', title: t.title, note: zaKolik(t.date), go: () => api.goto('podnikani') });
    const rez = inv().cile().find((x) => x.c.typ === 'rezerva');
    if (!m.chybi && !mes.nasporeno && rez && rez.podil < 1 && inv().mesicneNaCile() > 0) add({ color: 'teal', icon: 'c-piggy', title: 'Pošli peníze do rezervy', note: `hotová bude: ${rez.kdy}`, num: fmtCzk(inv().mesicneNaCile()), go: () => { inv().open('cile'); api.goto('investice'); } });
    const dluzi = api.spolecne();
    if (dluzi > 0) add({ color: 'teal', icon: 'c-user', title: 'Vybrat za společné nákupy', note: 'dluží ti spolubydlící', num: fmtCzk(dluzi), go: () => api.goto('spolecne') });
    return out.slice(0, 6);
  }

  function renderUkoly(m) {
    const list = ukoly(m);
    return panel({ title: 'Co teď udělat', cls: 'panel-todo' },
      list.length
        ? h('div', { class: 'rows' }, list.map((u) => h('button', { type: 'button', class: 'row', color: u.color, onclick: u.go },
          icoBox(u.icon), h('span', { class: 'row-main' }, h('b', { text: u.title }), h('span', { text: u.note })),
          u.num ? h('span', { class: 'row-num' }, h('b', { text: u.num })) : ico('i-chevron'))))
        : h('p', { class: 'empty', text: 'Všechno je zařízené, teď není co řešit.' }));
  }

  /* ---------- celkový majetek ---------- */
  function renderMajetek(m) {
    if (!m.neco) {
      return panel({ title: 'Celkový majetek', cls: 'panel-main panel-start', note: 'Zapiš, kolik máš na účtech a kolik zbývá splatit. Pak tu uvidíš, jak na tom jsi teď a kam to směřuje za rok, za deset let a do důchodu.' },
        h('ul', { class: 'steps' },
          h('li', null, h('b', { text: 'Kolik máš na účtech' }), m.ucty.filter((u) => !u.auto).map((u) => u.nazev).join(', ')),
          m.dluhy.length ? h('li', null, h('b', { text: 'Kolik zbývá splatit' }), m.dluhy.map((d) => d.nazev).join(', ')) : null,
          h('li', null, h('b', { text: 'Co máš v investicích' }), 'ručně, nebo propojením s Trading 212'),
          h('li', null, h('b', { text: 'Kolik stojí tvoje cíle' }), 'třeba kauce a stěhování')),
        h('div', { class: 'row-actions' },
          btn('Zapsat, kolik kde mám', zapisZustatky, { kind: 'primary' }),
          btn('Přidat investice', () => { inv().open('portfolio'); api.goto('investice'); })));
    }
    const v = inv().vek();
    const duchod = inv().settings().duchod;
    const roky = horizont === '1' ? 1 : horizont === '10' ? 10 : v != null && duchod > v ? duchod - v : 25;
    const body = inv().vyhled(roky);
    const dnes = todayIso();
    const minulost = inv().minulost()
      .filter((z) => z.id < dnes && vyp.dnuMezi(z.id, dnes) <= roky * 365)
      .map((z) => ({ x: -vyp.dnuMezi(z.id, dnes) / 30.44, v: z.majetek }));
    const x = [...minulost.map((z) => z.x), ...body.map((b) => b.m)];
    const pred = minulost.map(() => null);
    const rok0 = Number(dnes.slice(0, 4)), mes0 = Number(dnes.slice(5, 7)) - 1;
    // Osa po letech, u ročního výhledu po čtvrtletích.
    const osa = [];
    if (roky === 1) for (let k = 0; k <= 12; k += 3) osa.push([k, k ? `${((mes0 + k) % 12) + 1}/${rok0 + Math.floor((mes0 + k) / 12)}` : 'dnes']);
    else { const po = roky <= 12 ? 2 : 5; for (let r = 0; r <= roky; r += po) osa.push([r * 12, r ? String(rok0 + r) : 'dnes']); }
    const znacky = inv().cile()
      .filter((c) => ['castka', 'rezerva'].includes(c.c.typ) && c.mesicu > 0 && c.mesicu <= roky * 12)
      .map((c) => ({ x: c.mesicu, text: c.c.nazev }));
    const konec = body[body.length - 1];
    const znameVeci = m.veci.filter((x) => x.moje != null);
    const naTis = (n) => fmtCzk(Math.round(n / 1000) * 1000);
    return panel({
      title: 'Celkový majetek', cls: 'panel-main', karta: 'ruzova',
      note: znameVeci.length ? `účty, investice a ${znameVeci.map((x) => x.nazev.toLowerCase()).join(', ')} po odečtení dluhů`
        : m.veci.length ? `účty a investice, zatím bez položky ${m.veci.map((x) => x.nazev.toLowerCase()).join(', ')}` : 'účty a investice minus dluhy',
      action: seg([['1', '1 rok'], ['10', '10 let'], ['d', v != null && duchod > v ? `Do ${duchod} let` : '25 let']], horizont, (k) => { horizont = k; api.renderAll(); }, 'Jak daleko dopředu'),
    },
    h('div', { class: 'big-row' },
      h('div', null, h('span', { class: 'lab', text: 'Teď' }), h('strong', { class: 'big' }, tecky(fmtCzk(m.majetek)))),
      h('div', null, h('span', { class: 'lab', text: roky === 1 ? 'Za rok nejspíš' : `Za ${roky} let nejspíš` }), h('strong', { class: 'mid', text: naTis(konec.stred) }), h('span', { class: 'lab', text: 'v dnešních cenách' })),
      h('div', null, h('span', { class: 'lab', text: 'Při špatném vývoji' }), h('strong', { class: 'mid', text: naTis(konec.spatne) }), h('span', { class: 'lab', text: 'hůř dopadne 1 z 10 případů' }))),
    znameVeci.length > 0 && h('div', { class: 'cipy' },
      h('div', { class: 'cip' }, h('span', { text: 'v penězích a investicích' }), h('b', { text: fmtCzk(m.penize) })),
      znameVeci.map((x) => h('div', { class: 'cip' }, h('span', { text: `${x.nazev}${x.dluzim > 0 ? ' po odečtení půjčky' : ''}` }), h('b', { text: fmtCzk(x.moje) })))),
    timeChart({
      x, osaX: osa, znacky, dnes: 0, height: 300, fmt: naTis,
      label: `Celkový majetek: teď ${fmtCzk(m.majetek)}, za ${roky} let nejspíš ${naTis(konec.stred)}`,
      popisX: (q) => {
        if (Math.abs(q) < 0.01) return 'dnes';
        if (q < 0) return fmtDate(new Date(Date.parse(dnes) + q * 30.44 * 864e5).toISOString().slice(0, 10));
        const mm = mes0 + Math.round(q);
        return `${(mm % 12) + 1}/${rok0 + Math.floor(mm / 12)}`;
      },
      bands: [{ low: [...pred, ...body.map((b) => b.spatne)], high: [...pred, ...body.map((b) => b.dobre)], color: 'amber', opacity: 0.12, name: '8 z 10 případů' }],
      series: [
        ...(minulost.length ? [{ name: 'Majetek', color: 'ink', values: [...minulost.map((z) => z.v), m.majetek, ...body.slice(1).map(() => null)], width: 3 }] : []),
        { name: 'Jen to, co ušetříš', color: 'blue', values: [...pred, ...body.map((b) => b.vlozeno)], width: 2.5, dash: '6 5' },
        { name: 'I s výnosy', color: 'amber', values: [...pred, ...body.map((b) => b.stred)], width: 3 },
      ],
    }),
    legend([minulost.length && ['ink', 'jak to bylo'], ['amber', 'nejspíš i s výnosy'], ['blue', 'jen to, co ušetříš']].filter(Boolean)),
    h('p', { class: 'fine', text: `Počítám s ${fmtCzk(inv().mesicneInvest())} do investic a ${fmtCzk(inv().mesicneNaCile())} do rezervy a cílů každý měsíc a výnosem ${cislo(inv().settings().vynos)} % ročně. Je to výpočet, ne slib.` }));
  }

  /* ---------- z čeho se to skládá ---------- */
  const jakSplacim = (d) => (d.ted == null ? `splácíš ${fmtCzk(d.splatka)} měsíčně`
    : d.ted <= 0 ? 'splaceno'
      : !d.konec || !Number.isFinite(d.konec.mesicu) ? 'splátka nestačí ani na úroky'
        : `${fmtCzk(d.splatka)} měsíčně, hotovo ${inv().kdyMesic(d.konec.mesicu)}`);

  /* Věc a půjčky na ni pohromadě: kolik z ní už je moje a kolik ještě dlužím. */
  function kartaVeci(x) {
    const zna = x.moje != null;
    const chybiCena = x.cenaTed == null;
    return h('div', { class: 'vec', color: 'blue' },
      h('button', { type: 'button', class: 'vec-hlava', onclick: () => inv().upravVec(x) },
        icoBox(x.auto ? 'c-car' : 'c-receipt'),
        h('span', { class: 'row-main' }, h('b', { text: x.nazev }), h('span', { text: chybiCena ? 'zapiš, za kolik by se dnes prodalo' : `dnešní hodnota ${fmtCzk(x.cenaTed)}` })),
        h('span', { class: 'row-num' }, h('b', { class: zna ? '' : 'todo-text', text: zna ? fmtCzk(x.moje) : 'doplň' }), zna && h('span', { text: x.moje < 0 ? 'dlužíš víc, než má cenu' : 'je tvoje' }))),
      zna && x.dluzim > 0 && h('span', { class: 'bar', role: 'img', 'aria-label': `Tvoje část ${pct(Math.max(0, x.moje) / (x.cenaTed || 1), 0)}` }, h('i', { style: `width:${x.cenaTed > 0 ? Math.max(0, x.moje / x.cenaTed) * 100 : 0}%` })),
      x.pujcky.map((d) => h('button', { type: 'button', class: 'vec-pujcka', onclick: () => inv().upravDluh(d) },
        h('span', { class: 'row-main' }, h('b', { text: d.nazev }), h('span', { text: jakSplacim(d) })),
        h('span', { class: 'row-num' }, h('b', { class: d.ted == null ? 'todo-text' : '', text: d.ted == null ? 'doplň' : fmtCzk(d.ted) }), d.ted > 0 && h('span', { text: 'zbývá' })))),
      !zna && h('p', { class: 'fine', text: chybiCena ? 'Dokud hodnotu nezapíšeš, do majetku se nepočítá ani ona, ani půjčky.' : 'Doplň, kolik zbývá splatit. Do té doby se to do majetku nepočítá.' }));
  }

  function renderSlozeni(m) {
    const radek = (color, icon, nazev, popis, castka, go, chybi) => h('button', { type: 'button', class: 'row', color, onclick: go },
      icoBox(icon), h('span', { class: 'row-main' }, h('b', { text: nazev }), h('span', { text: popis })),
      h('span', { class: 'row-num' }, h('b', { class: chybi ? 'todo-text' : '', text: chybi ? 'doplň' : castka })));
    const IK = { bezny: 'c-wallet', sporici: 'c-piggy', hotovost: 'c-receipt' };
    return panel({ title: 'Z čeho se to skládá', action: btn('Zapsat zůstatky', zapisZustatky) },
      m.veci.length > 0 && h('div', { class: 'rows veci' },
        h('p', { class: 'rows-title' }, h('span', { text: 'Co vlastníš po odečtení půjček' }), h('b', { text: m.veci.some((x) => x.moje != null) ? fmtCzk(m.veci.reduce((s, x) => s + (x.moje || 0), 0)) : 'zatím se nepočítá' })),
        m.veci.map(kartaVeci)),
      h('div', { class: 'cols-2' },
        h('div', { class: 'rows' },
          h('p', { class: 'rows-title' }, h('span', { text: 'Máš' }), h('b', { text: fmtCzk(m.hodnota + m.hotovost) })),
          m.ucty.map((u) => {
            const dane = m.dane.ucet && u.id === 'u-' + m.dane.ucet && m.dane.odlozeno > 0 ? `z toho ${fmtCzk(m.dane.odlozeno)} na daně` : null;
            return radek('teal', IK[u.druh] || 'c-wallet', u.nazev, dane || (u.auto ? 'načítá se samo' : u.dopocet ? `dopočítáno z výpisu do ${fmtDate(u.dopocet)}` : u.at ? `zapsáno ${fmtDate(u.at)}` : 'zatím prázdné'), fmtCzk(u.zustatek || 0), u.auto ? () => { inv().open('portfolio'); api.goto('investice'); } : () => inv().upravUcet(u), u.zustatek == null);
          }),
          radek('blue', 'c-chart', 'Investice', m.drzim.length ? `${m.drzim.length} ${skloneni(m.drzim.length, 'položka', 'položky', 'položek')}` : 'zatím prázdné', fmtCzk(m.hodnota), () => { inv().open('portfolio'); api.goto('investice'); }),
          btn('Přidat účet', () => inv().upravUcet(null), { icon: 'i-plus' })),
        h('div', { class: 'rows' },
          h('p', { class: 'rows-title' }, h('span', { text: m.veci.some((x) => x.pujcky.length) ? 'Ostatní dluhy' : 'Dlužíš' }), h('b', { text: fmtCzk(m.ostatniDluh) })),
          m.dluhy.filter((d) => !d.vec && (d.ted == null || d.ted > 0)).map((d) => radek('coral', 'c-car', d.nazev, jakSplacim(d),
            fmtCzk(d.ted || 0), () => inv().upravDluh(d), d.ted == null)),
          m.dane.dluh > 0 && radek('amber', 'c-bank', 'Daně a pojištění z focení', m.dane.odlozeno >= m.dane.dluh ? 'máš odloženo celé' : `odloženo ${fmtCzk(m.dane.odlozeno)}`, fmtCzk(m.dane.dluh), () => api.goto('podnikani')),
          btn('Přidat dluh', () => inv().upravDluh(null), { icon: 'i-plus' }))));
  }

  /* ---------- velká věta, rychlý zápis a kolik jde utratit ---------- */
  function renderUvod(mes) {
    const k = mes.utratit;
    const chybi = k.celkem < 0;
    const pres = k.balicky.filter((b) => b.pres > 0).sort((a, b) => b.pres - a.pres)[0];
    const docerpany = k.balicky.filter((b) => b.plan > 0 && !b.it.closed && b.zbyva > 0 && b.zbyva / b.plan <= 0.15).sort((a, b) => a.zbyva / a.plan - b.zbyva / b.plan)[0];
    const dovetek = chybi ? `Chybí ${fmtCzk(-k.celkem)}.`
      : pres ? `${pres.it.label} už jsou přes plán.`
        : docerpany ? `${docerpany.it.label}: zbývá už jen ${fmtCzk(docerpany.zbyva)}.`
          : k.balicky.length ? 'Balíčky drží.' : null;
    const dalsi = mes.platby.find((p) => p.due && p.due >= todayIso());
    const pole = h('input', { type: 'text', autocomplete: 'off', enterkeyhint: 'done', placeholder: 'Zapiš útratu, třeba káva 85', 'aria-label': 'Zapsat útratu: co a za kolik' });
    const zapis = h('form', { class: 'rychly', onsubmit: (e) => {
      e.preventDefault();
      const text = pole.value;
      pole.value = '';   // zápis překreslí stránku, prázdné pole se přenese
      if (!api.zapisUtratu(text)) pole.value = text;
    } },
      pole, h('button', { type: 'submit', class: 'btn btn-primary', text: 'Zapsat' }));
    const cip = (popis, castka, cls) => h('div', { class: 'cip' }, h('span', { text: popis }), h('b', { class: cls, text: castka }));
    const utraceno = k.utraceno + Math.max(0, k.celkem);
    return h('div', { class: 'uvod' },
      veta(chybi ? 'Tenhle měsíc zatím nevychází.' : `Můžeš utratit ${fmtCzk(Math.floor(k.naDen))} denně.`, dovetek,
        dalsi ? `Další platba: ${dalsi.label}, ${fmtCzk(dalsi.left)}, ${zaKolik(dalsi.due)}` : null, zapis),
      h('section', { class: 'panel karta karta-modra uvod-karta', 'aria-label': 'Kolik můžeš utratit' },
        vlna(utraceno > 0 ? Math.max(0, k.celkem) / utraceno : 0),
        h('div', { class: 'panel-head' }, h('h3', { text: chybi ? 'Do konce období chybí' : 'Můžeš utratit' }),
          h('span', { class: 'stitek', text: `${dniText(k.dny)} do ${fmtDate(mes.to).replace(/ \d{4}$/, '')}` })),
        h('div', { class: 'uvod-cislo' },
          h('strong', { class: 'velke' }, tecky(fmtCzk(Math.abs(k.celkem)))),
          k.utraceno > 0 && prstenec(utraceno > 0 ? k.utraceno / utraceno : 1, pct(k.utraceno / utraceno, 0), 'utraceno')),
        h('div', { class: 'cipy' },
          cip('v balíčcích', fmtCzk(k.vBalickach)),
          cip(k.mimo < 0 ? 'chybí mimo balíčky' : 'mimo balíčky', fmtCzk(Math.abs(k.mimo))),
          cip('už utraceno', fmtCzk(k.utraceno))),
        k.ceka > 0 && h('p', { class: 'panel-note', text: `Až přijde ${fmtCzk(k.ceka)} z focení, ${k.celkem + k.ceka < 0 ? 'bude chybět' : 'bude to'} ${fmtCzk(Math.abs(k.celkem + k.ceka))}.` })));
  }

  function render(host) {
    const rozepsane = host.querySelector('.rychly input');   // překreslení nesmí smazat, co se zrovna píše
    const psalJsem = rozepsane && { v: rozepsane.value, fokus: document.activeElement === rozepsane };
    inv().fresh();
    const m = inv().souhrn();
    const mes = api.mesic();
    const cile = inv().cile();
    const rez = cile.find((x) => x.c.typ === 'rezerva');
    const mesicu = rez && m.plan.nutne ? rez.mam / m.plan.nutne : 0;
    const otevri = (k) => () => { inv().open(k); api.goto('investice'); };
    host.replaceChildren(
      renderUvod(mes),
      h('div', { class: 'tiles' },
        tile({ icon: 'c-wallet', color: 'green', label: 'Platby před tebou', value: fmtCzk(mes.platby.reduce((s, p) => s + p.left, 0)), note: mes.platby.length ? `${mes.platby.length} ${skloneni(mes.platby.length, 'platba', 'platby', 'plateb')}${mes.platby[0].due ? `, první ${zaKolik(mes.platby[0].due)}` : ''}` : 'všechno je zaplacené', onclick: () => api.goto('mesic') }),
        tile({ icon: 'c-piggy', color: 'teal', label: 'Rezerva', value: fmtCzk(rez?.mam || 0), note: m.chybi && !rez?.mam ? 'doplň zůstatek spořicího účtu' : `vydrží ${mesicuText(mesicu)} nutných výdajů`, onclick: otevri('cile') }),
        tile({ icon: 'c-chart', color: 'blue', label: 'Investice', value: fmtCzk(m.hodnota), note: m.hodnota && m.ziskZ ? `${m.zisk >= 0 ? 'zisk' : 'ztráta'} ${fmtCzk(Math.abs(m.zisk))} (${pct(m.zisk / m.ziskZ)})` : `posíláš ${fmtCzk(m.plan.invest)} měsíčně`, onclick: otevri('portfolio') }),
        tile({ icon: 'c-bank', color: 'amber', label: 'Daně z focení', value: fmtCzk(m.dane.dluh), note: m.dane.dluh <= 0 ? 'zatím nic nedlužíš' : m.dane.odlozeno >= m.dane.dluh ? 'všechno máš odložené' : `odlož ještě ${fmtCzk(m.dane.dluh - m.dane.odlozeno)}`, onclick: () => api.goto('podnikani') })),
      h('div', { class: 'home-grid' }, renderMajetek(m), renderUkoly(m)),
      panel({ title: 'Cíle', action: btn('Upravit pořadí', otevri('cile')) }, h('div', { class: 'goals' }, cile.map((x) => inv().kartaCile(x)))),
      renderSlozeni(m));
    const pole = host.querySelector('.rychly input');
    if (psalJsem && pole) { pole.value = psalJsem.v; if (psalJsem.fokus) pole.focus(); }
  }

  return { render, zapisZustatky, topbar: () => ({ title: 'Přehled', sub: new Date().toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long' }) }) };
}
