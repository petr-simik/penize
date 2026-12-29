/* ============================================================
   Pohyby z banky: panel v Měsíci a náhled před zápisem.
   Čtení a třídění dělá vypisy.js, tady je jen okno.
   Dokud člověk nepotvrdí, do rozpočtu se nic nezapíše.
   ============================================================ */
import { h, ico, panel, btn } from './ui.js?v=my8k46ph';
import * as vy from './vypisy.js?v=my8k46ph';
import { novePrevody, zapisPrevody } from './obalky.js?v=my8k46ph';

const BANKY = { air: 'Air Bank', t212: 'Trading 212' };

export function createPohyby(api) {
  const { fmtCzk, fmtDate, toast, skloneni, todayIso } = api;
  const naPocitaci = () => api.storageMode === 'server';
  const kc = (n) => (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('cs-CZ', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }) + ' Kč';
  const plateb = (n) => `${n} ${skloneni(n, 'platba', 'platby', 'plateb')}`;
  const denKratce = (iso) => fmtDate(iso).replace(/ \d{4}$/, '');
  let ceka = '';      // co se právě děje s výpisem z Trading 212
  let dlg = null;

  /* ---------- odkud výpis vzít ---------- */
  function vyberSoubory(pridat = []) {
    const input = h('input', { type: 'file', accept: '.csv,text/csv,text/plain', multiple: true, hidden: true });
    input.addEventListener('change', async () => {
      const soubory = [...input.files];
      input.remove();
      const nactene = [...pridat];
      for (const f of soubory) {
        try {
          if (f.size > 10e6) throw new vy.VypisError('Soubor je moc velký na výpis.');
          nactene.push(vy.ctiVypis(await f.arrayBuffer()));
        } catch (err) {
          if (!(err instanceof vy.VypisError)) console.error(err);
          toast(err instanceof vy.VypisError ? err.message : 'Soubor se nepodařilo přečíst.');
          return;
        }
      }
      if (nactene.length) otevri(nactene);
    });
    document.body.append(input);
    input.click();
  }

  // Ukázka nemá skutečnou banku, nabídne vymyšlené výpisy.
  const zkusUkazku = () => otevri(api.ukazka().map((t) => vy.ctiVypis(new TextEncoder().encode(t))));

  const odkdy = () => vy.vypisyDat(api.data).od || api.obdobi(todayIso())?.from || todayIso();

  async function dotaz(opt) {
    const res = await fetch('/api/t212/vypis', opt);
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(res.status === 404 || res.status === 405 ? 'Program v počítači je starší. Zavři aplikaci a otevři ji znovu.' : j.error || 'Nepodařilo se načíst.');
    return j;
  }
  async function nactiKartu() {
    if (ceka) return;
    // Jen tenhle panel: trvá to minuty a člověk mezitím může psát jinam.
    const rekni = (t) => { ceka = t; render(document.getElementById('pohybyHost')); };
    rekni('Začínám');
    try {
      let s = await dotaz({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ od: odkdy() }) });
      while (s.stav === 'bezi') {
        if (s.krok !== ceka) rekni(s.krok);
        await new Promise((r) => setTimeout(r, 3000));
        s = await dotaz();
      }
      if (s.stav !== 'hotovo') throw new Error(s.chyba || 'Výpis se nepodařilo načíst.');
      rekni('');
      if (s.bezVypisu) toast(`${plateb(s.bezVypisu)} kartou ještě ve výpisu není, zkus to zítra.`);
      if (!s.pohyby.length) { toast('Na Trading 212 nic nového není.'); return; }
      const dny = s.pohyby.map((p) => p.den).sort();
      otevri([{ zdroj: 't212', pohyby: s.pohyby, od: dny[0], do: dny[dny.length - 1] }]);
    } catch (err) { rekni(''); toast(err.message); }
  }

  /* ---------- náhled ---------- */
  function moznosti(s) {
    const D = api.data;
    const nej = s.radky.map((r) => r.den).sort();
    const obdobi = D.periods.filter((p) => p.to > nej[0] && p.from <= vy.posun(nej[nej.length - 1], 7));
    const skup = [];
    const uniq = (l) => [...new Map(l.map((x) => [x[0], x])).values()];
    if (s.prijem) {
      skup.push(['Příjmy v rozpočtu', uniq(obdobi.flatMap((p) => p.income.filter((i) => !i.link && i.label?.trim()).map((i) => [vy.cilText({ t: 'prijem', l: i.label.trim() }), i.label.trim()])))]);
      const sh = D.shared || {}, lide = (sh.people || []).filter((x) => !x.me);
      // Celé vyrovnání, nebo jen jeden druh nákupu: otevřený, nebo takový, co se opakuje.
      const vraceni = lide.flatMap((x) => {
        const jeho = (sh.entries || []).filter((e) => e.shares?.[x.id] && e.paidBy !== x.id);
        const druhy = [...new Set(jeho.map((e) => e.label))].filter((l) => jeho.some((e) => e.label === l && !e.settled?.[x.id]) || jeho.filter((e) => e.label === l).length > 1);
        return [[vy.cilText({ t: 'vraceni', b: x.id }), `${x.name}: vrací, co dluží`], ...druhy.map((l) => [vy.cilText({ t: 'vraceni', b: x.id, l }), `${x.name}: jen ${l}`])];
      });
      if (vraceni.length) skup.push(['Vrací mi za společné nákupy', vraceni]);
      const nove = [[vy.cilText({ t: 'novyprijem' }), 'Nový řádek v příjmech']];
      if (D.business?.settings?.start) nove.unshift([vy.cilText({ t: 'biz' }), 'Příjem z focení (Podnikání)']);
      skup.push(['Něco nového', nove]);
    } else {
      const bloky = new Map();
      for (const p of obdobi) for (const b of p.blocks) {
        const l = bloky.get(b.name) || [];
        for (const it of b.items) if (!it.link && !it.zVypisu && it.label?.trim()) l.push([vy.cilText({ t: 'polozka', b: b.name, l: it.label.trim() }), it.label.trim() + (it.split ? ' (balíček)' : '')]);
        bloky.set(b.name, l);
      }
      for (const [nazev, l] of bloky) if (l.length) skup.push([nazev, uniq(l)]);
      skup.push(['Není v rozpočtu, založit novou položku', [...bloky.keys()].map((n) => [vy.cilText({ t: 'nova', b: n }), `Nová v kategorii ${n}`])]);
    }
    skup.push(['Nezapisovat', [[vy.cilText({ t: 'prevod' }), 'Převod mezi mými účty'], [vy.cilText({ t: 'preskoc' }), 'Nezapisovat']]]);
    // Co je vybrané, musí být v nabídce, i když ta položka v tomhle období není.
    const ted = vy.cilText(s.cil);
    if (ted && !skup.some(([, l]) => l.some(([k]) => k === ted))) skup.unshift(['Zapamatované', [[ted, s.cil.t === 'vraceni' ? 'Vrací za společné nákupy' : s.cil.l || s.cil.b || 'Zapamatované']]]);
    return skup;
  }

  function kamText(r) {
    const k = r.krok;
    if (!k || k.chyba) return '';
    const dovetek = r.ceka ? ', banka ji ještě nezaúčtovala' : '';
    if (k.o === 'par') return `Už zapsané: ${r.par.label}, ${kc(r.par.kc)}, ${denKratce(r.par.den)}${dovetek}`;
    if (k.o === 'faktura') return `${r.faktura.zaplacena ? 'Už je v Podnikání' : 'Zaplacená faktura'}: ${r.faktura.label}`;
    if (k.o === 'vraceno') return `${k.kdo}: ${k.popis}, už máš odškrtnuté ručně`;
    if (k.o === 'vraceni') return `${k.kdo} vyrovná: ${k.popis}${k.rozdil > 1 ? `. O ${kc(k.rozdil)} míň, než je podíl, ty zaplatíš ty` : ''}`;
    return { utrata: 'útrata z balíčku', spolecne: 'společný nákup za všechny', platba: 'odškrtnu jako zaplacené', nova: 'nová položka', prijem: 'příjem', novyprijem: 'nový příjem', biz: 'příjem do Podnikání' }[k.o] + (k.obdobi ? `, ${k.obdobi}` : '') + dovetek;
  }
  const varText = (r) => (r.varovani === 'rucni' ? `Ručně tu máš ${kc(r.podezrely.kc)} z ${denKratce(r.podezrely.den)} a platbu k tomu jsem nenašel. Jestli v tom tahle je, nech ji nezaškrtnutou.` : r.varovani);

  function otevri(nactene) {
    dlg?.close();
    const pohyby = [...new Map(nactene.flatMap((n) => n.pohyby).map((p) => [p.id, p])).values()];
    let od = odkdy(), stav, sekce;
    const spor = novePrevody(api.data.invest, nactene);
    const telo = h('div', { class: 'sheet-body pohyby' });
    const souhrn = h('p', { class: 'pohyby-souhrn', role: 'status' });
    const zapsat = h('button', { type: 'button', class: 'btn btn-primary', onclick: potvrd });
    dlg = h('dialog', { class: 'sheet sheet-siroky', color: 'green', 'aria-labelledby': 'pohybyTitle' },
      h('div', { class: 'sheet-head' }, h('h2', { id: 'pohybyTitle', text: 'Pohyby z banky' }),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Zavřít', onclick: () => dlg.close() }, ico('i-close'))),
      telo,
      h('div', { class: 'sheet-foot pohyby-foot' }, souhrn, h('button', { type: 'button', class: 'btn btn-quiet', text: 'Zrušit', onclick: () => dlg.close() }), zapsat));
    const toto = dlg;
    dlg.addEventListener('close', () => { toto.remove(); if (dlg === toto) dlg = null; });
    document.body.append(dlg);

    const jisty = (s) => s.radky.every((r) => r.vybrano && !r.varovani) && ((s.jak === 'pravidlo' && !s.odvozeno) || s.radky.every((r) => ['par', 'faktura'].includes(r.krok?.o)));
    function rozdel() {
      stav = vy.priprav({ pohyby, data: api.data, od });
      const kam = (s) => (['prevod', 'preskoc'].includes(s.cil?.t) && !s.radky.some((r) => r.varovani) ? (s.radky.some((r) => r.krok) ? 'jasne' : 'nic') : jisty(s) ? 'jasne' : !s.cil && s.radky.some((r) => !r.krok) ? 'vyber' : 'zkontroluj');
      const soucet = (s) => Math.abs(s.radky.reduce((a, r) => a + r.kc, 0));
      sekce = { vyber: [], zkontroluj: [], jasne: [], nic: [] };
      for (const s of stav.skupiny) sekce[kam(s)].push(s);
      for (const l of Object.values(sekce)) l.sort((a, b) => b.radky.length - a.radky.length || soucet(b) - soucet(a));
    }

    function paintFoot() {
      const k = vy.kontrola(pohyby, stav);
      const n = k.zapsat.n + k.parovat.n;
      zapsat.textContent = n ? `Zapsat ${plateb(n)}` : spor.radky.length ? 'Zapsat spoření' : 'Zapsat';
      zapsat.disabled = !n && !spor.radky.length && !stav.opravy.length && !stav.skupiny.some((s) => s.jak === 'clovek' && s.cil);
      souhrn.textContent = k.nerozhodnuto.n ? `${plateb(k.nerozhodnuto.n)} ${skloneni(k.nerozhodnuto.n, 'zůstane', 'zůstanou', 'zůstane')} na příště` : 'Všechno je zařazené';
      kontrolaEl.replaceChildren(...souctyEl(k));
    }
    const kontrolaEl = h('div', { class: 'pohyby-kontrola' });
    function souctyEl(k) {
      const cast = (nazev, x) => x.n > 0 && h('div', null, h('dt', { text: nazev }), h('dd', null, String(x.n), h('small', { text: kc(x.kc) })));
      return [
        h('dl', { class: 'facts' }, cast('Zapíše se', k.zapsat), cast('Už máš zapsané ručně', k.parovat), cast('Zatím nezařazené', k.nerozhodnuto), cast('Nezapisuje se', k.nezapisuje),
          cast('Čeká na zaúčtování', k.ceka), cast('Vyřízené dřív', k.zname), cast(`Starší než ${denKratce(od)}`, k.stare)),
        h('p', { class: 'hint' + (k.sedi ? '' : ' is-warn'), text: k.sedi ? `Dohromady ${plateb(k.n)} za ${kc(k.kc)}, přesně jako v ${nactene.length > 1 ? 'souborech' : 'souboru'}.` : 'Součet nesedí na soubor, radši nic nezapisuj.' }),
      ];
    }

    function radekEl(s, r, znovu) {
      const lze = !!r.krok && !r.krok.chyba;
      const box = lze && h('input', { type: 'checkbox', checked: r.vybrano, 'aria-label': `${r.kdo} ${kc(r.kc)} ${fmtDate(r.den)}`, onchange: (e) => { r.vybrano = e.target.checked; paintFoot(); } });
      return h('li', { class: 'pohyb' },
        h(lze ? 'label' : 'div', { class: 'pohyb-hlava' }, box || h('span', { class: 'pohyb-misto' }),
          h('span', { class: 'pohyb-den', text: denKratce(r.den) }), h('b', { text: kc(r.kc) }), h('span', { class: 'pohyb-kam', text: kamText(r) })),
        r.varovani && h('p', { class: 'hint is-warn', text: varText(r) }),
        r.krok?.o === 'par' && h('button', { type: 'button', class: 'link-btn', text: 'Není to ono, je to jiná platba', onclick: () => { r.jinak = true; vy.prepocti(api.data, stav, s); znovu(); } }),
        r.krok?.o === 'faktura' && h('button', { type: 'button', class: 'link-btn', text: 'Není to ono', onclick: () => { r.jinak = true; vy.prepocti(api.data, stav, s); znovu(); } }));
    }

    function skupinaEl(s) {
      const misto = h('div', { class: 'pohyby-skupina' });
      const paint = () => {
        const n = s.radky.length, soucet = Math.round(s.radky.reduce((a, r) => a + r.kc, 0) * 100) / 100;
        const vsePar = s.radky.every((r) => ['par', 'faktura'].includes(r.krok?.o));
        const sel = h('select', {
          'aria-label': `Kam patří ${s.kdo}`,
          onchange: (e) => { s.cil = vy.cilZTextu(e.target.value); s.jak = s.cil ? 'clovek' : null; vy.prepocti(api.data, stav, s); paint(); misto.querySelector('select')?.focus(); },
        },
        h('option', { value: '', text: vsePar ? 'Podle ručního zápisu' : 'Vyber, kam to patří', selected: !s.cil }),
        moznosti(s).map(([nazev, l]) => h('optgroup', { label: nazev }, l.map(([k, t]) => h('option', { value: k, text: t, selected: k === vy.cilText(s.cil) })))));
        const seznam = h('ul', null, s.radky.map((r) => radekEl(s, r, paint)));
        const spolecny = s.radky.some((r) => r.krok?.o === 'spolecne') || s.sam;
        const varuje = s.radky.some((r) => r.varovani);
        misto.replaceChildren(...[
          h('div', { class: 'pohyby-kdo' }, h('b', { text: s.kdo }), h('span', { text: n > 1 ? `${plateb(n)}, ${kc(soucet)}` : `${denKratce(s.radky[0].den)}, ${kc(soucet)}` })),
          h('div', { class: 'field' }, sel),
          s.tip === 'biz' && !s.cil && h('p', { class: 'hint', text: 'Přišlo to od někoho nového. Je to platba za focení?' }),
          s.duvod && s.jak !== 'clovek' && h('p', { class: 'hint', text: `${s.duvod}.` }),
          spolecny && h('label', { class: 'field-check' }, h('input', { type: 'checkbox', checked: !s.sam, onchange: (e) => { s.sam = !e.target.checked; vy.prepocti(api.data, stav, s); paint(); } }),
            h('span', null, 'Společný nákup', h('em', { text: 'Zapíše se celý a rozdělí se mezi vás jako obvykle. Až ti ostatní zaplatí, zůstane v balíčku tvůj podíl.' }))),
          n === 1 || varuje ? seznam : h('details', null, h('summary', { text: `Jednotlivé platby (${n})` }), seznam),
        ].filter(Boolean));
        paintFoot();
      };
      misto.paint = paint;
      return misto;
    }

    function paintAll() {
      rozdel();
      const datum = h('input', { type: 'date', value: od, max: todayIso(), id: 'pohybyOd', onchange: (e) => { if (e.target.value) { od = e.target.value; paintAll(); } } });
      const cast = (nazev, popis, l, zavrit) => {
        if (!l.length) return null;
        const els = l.map((s) => skupinaEl(s));
        els.forEach((e) => e.paint());
        const hlava = [h('h3', { text: `${nazev} (${l.length})` }), h('p', { class: 'hint', text: popis })];
        return zavrit ? h('details', { class: 'pohyby-sekce' }, h('summary', null, `${nazev} (${plateb(l.reduce((a, s) => a + s.radky.length, 0))})`), h('p', { class: 'hint', text: popis }), els)
          : h('section', { class: 'pohyby-sekce' }, hlava, els);
      };
      // Kategorie s podnikáním v názvu, která do Podnikání neposílá výdaje.
      const mimo = [...new Set(api.data.periods.slice(-1).flatMap((p) => p.blocks.filter((b) => /podnik|živnost/i.test(b.name) && !api.jePodnikani(b)).map((b) => b.name)))];
      telo.replaceChildren(...[
        h('p', { class: 'form-note', text: nactene.map((n) => `${BANKY[n.zdroj]}: ${denKratce(n.od)} až ${fmtDate(n.do)}`).join('. ') + '. Dokud nedáš Zapsat, nic se nemění.' }),
        h('div', { class: 'field pohyby-od' }, h('label', { for: 'pohybyOd', text: 'Zapisovat platby od' }), datum, h('p', { class: 'hint', text: 'Starší nechám být, máš je zapsané ručně.' })),
        stav.opravy.length > 0 && h('section', { class: 'pohyby-sekce' }, h('h3', { text: 'Banka upřesnila částku' }), h('ul', null, stav.opravy.map((o) =>
          h('li', { class: 'pohyb' }, h('p', { class: 'hint', text: `${o.kdo}, ${denKratce(o.den)}: ${kc(o.z)}, správně ${kc(o.na)}. ${o.sam ? 'Opravím to při zápisu.' : 'Oprav si to prosím ručně.'}` }))))),
        stav.zmizele.length > 0 && h('section', { class: 'pohyby-sekce' }, h('h3', { text: 'Ve výpisu už není' }), h('p', { class: 'hint', text: 'Tyhle platby jsem zapsal, než je banka zaúčtovala, a teď ve výpisu chybí. Nejspíš je zrušila. Jestli peníze neodešly, smaž je v balíčku.' }),
          h('ul', null, stav.zmizele.map((o) => h('li', { class: 'pohyb' }, h('p', { class: 'hint is-warn', text: `${o.kdo || 'Platba kartou'}, ${denKratce(o.den)}, ${kc(o.kc)}` }))))),
        spor.radky.length > 0 && h('section', { class: 'pohyby-sekce' }, h('h3', { text: 'Spořicí účet' }),
          h('p', { class: 'hint', text: `${spor.radky.length} ${skloneni(spor.radky.length, 'nový převod', 'nové převody', 'nových převodů')}. Podle obálek z nich dopočítám zůstatek a cíle, do výdajů se nepíšou.` }),
          spor.dira && h('p', { class: 'hint is-warn', text: `Mezi ${denKratce(spor.dira[0])} a ${denKratce(spor.dira[1])} mi chybí výpis. Nahraj radši jeden delší, jinak zůstatek nemusí sedět.` })),
        cast('Vyber, kam patří', 'Stačí jednou, příště to poznám sám. Co nevybereš, zeptám se znovu.', sekce.vyber),
        cast('Zkontroluj', 'Tohle jsem odhadl podle názvu, částky nebo tvých ručních zápisů.', sekce.zkontroluj),
        cast('Jasné', 'Podle toho, co ses mě naučil, nebo už to máš zapsané ručně.', sekce.jasne, sekce.vyber.length + sekce.zkontroluj.length > 0),
        cast('Nezapisuje se', 'Převody mezi tvými účty, vklady do akcií, úroky a vrácené drobné nejsou příjem ani výdaj. Když je něco jinak, vyber kam to patří.', sekce.nic, true),
        stav.ceka.length > 0 && h('p', { class: 'hint', text: `${plateb(stav.ceka.length)} banka ještě nezaúčtovala, ${skloneni(stav.ceka.length, 'načte', 'načtou', 'načte')} se příště.` }),
        !stav.skupiny.length && !stav.opravy.length && !spor.radky.length && h('p', { class: 'form-note', text: 'Nic nového. Všechno ze souboru už je vyřízené.' }),
        mimo.length && h('p', { class: 'hint', text: `Kategorie ${mimo.join(', ')} neposílá výdaje do Podnikání. Zapneš to v Podnikání, Nastavení.` }),
        h('details', { class: 'pohyby-sekce' }, h('summary', { text: 'Součty souboru' }), kontrolaEl),
      ].filter(Boolean));
      paintFoot();
    }

    function potvrd() {
      const k = vy.kontrola(pohyby, stav);
      if (!k.sedi) { toast('Součet nesedí na soubor, nic jsem nezapsal.'); return; }
      if (api.data.invest) { zapisPrevody(api.data.invest, nactene); api.invest.fresh(); api.invest.zapisDen(); }
      const rozpocet = k.zapsat.n + k.parovat.n || stav.opravy.length || stav.skupiny.some((s) => s.jak === 'clovek' && s.cil);
      if (!rozpocet) {   // nové jsou jen převody na spoření, není co vracet
        dlg.close(); api.renderAll(); api.save({ now: true });
        toast('Zůstatek spoření a cíle jsou dopočítané.');
        return;
      }
      const out = vy.zapis(api.data, stav, { davka: api.uid(), at: new Date().toISOString(), od, podily: api.podily, kategorie: api.kategoriePrijmu });
      dlg.close();
      api.renderAll();
      api.save({ now: true });
      toast(out.n ? `Zapsáno: ${plateb(out.n)}.` : stav.opravy.length ? 'Částky jsou opravené.' : 'Zapamatováno.', 'Vrátit zpět', () => vratit(out.davka));
    }

    paintAll();
    dlg.showModal();
  }

  // Staré „Vrátit zpět“ dole na obrazovce nesmí vrátit jiné načtení, než ke kterému patří.
  function vratit(davka) {
    if (vy.kVraceni(api.data)?.id !== davka) { toast('Tohle načtení už je vrácené, nebo po něm přišlo další.'); return; }
    const out = vy.vratPosledni(api.data);
    if (!out) { toast('Není co vracet.'); return; }
    api.closeFloating();
    api.renderAll();
    api.save({ now: true });
    toast(out.nechano.length ? `Vráceno. Co jsi mezitím změnil, zůstalo: ${[...new Set(out.nechano)].slice(0, 3).join(', ')}.` : 'Načtení je vrácené.');
  }

  /* ---------- panel v Měsíci ---------- */
  function render(host) {
    const v = vy.vypisyDat(api.data);
    const posledni = v.davky[v.davky.length - 1];
    const lze = vy.kVraceni(api.data);
    const kartou = naPocitaci() && api.jeT212();
    host.replaceChildren(panel({
      title: 'Pohyby z banky', color: 'green',
      note: ceka ? `${ceka}. Můžeš zatím dělat něco jiného.`
        : posledni ? `Naposledy ${fmtDate(posledni.at.slice(0, 10))}, ${plateb(posledni.n)}. ${kartou ? 'Air Bank nahraj ze souboru, kartu Trading 212 si stáhnu.' : 'Nahraj nový výpis z Air Bank nebo Trading 212.'}`
          : api.ukazka ? 'Skutečná verze čte výpisy z Air Bank a Trading 212. Tady si to vyzkoušíš na vymyšlených: platby se roztřídí a před zápisem je uvidíš.'
            : 'Nahraj výpis (CSV) z Air Bank nebo Trading 212. Platby roztřídím a před zápisem ti je ukážu. Soubor zůstane u tebe.',
    },
    h('div', { class: 'row-actions' },
      api.ukazka ? btn('Zkusit ukázkové výpisy', zkusUkazku, { kind: 'primary' }) : btn('Nahrát výpis', () => vyberSoubory(), { kind: 'primary' }),
      kartou && h('button', { type: 'button', class: 'btn btn-quiet', disabled: !!ceka, onclick: nactiKartu }, ceka ? 'Načítám Trading 212' : 'Načíst Trading 212'),
      lze && btn(`Vrátit poslední načtení`, () => api.confirmDelete(`Vrátit načtení z ${fmtDate(lze.at.slice(0, 10))} (${plateb(lze.n)})? Rozpočet bude jako před ním. Výpis pak můžeš nahrát znovu.`, () => vratit(lze.id), 'Vrátit')))));
  }

  return { render, vyberSoubory, otevri, prislo: (id) => vy.prislo(api.data, id) };
}
