/* ============================================================
   Pohyb v aplikaci
   Sleduje, co se na stránce překreslilo, a podle toho ji oživí:
   nová stránka naskočí po kartách, čísla se rozsvítí, prstence
   a sloupce dorostou a graf se nakreslí. Když se jen změní číslo
   (zápis útraty), dojede ze staré hodnoty na novou.
   Do vykreslování nezasahuje, bez něj aplikace funguje stejně.
   Kdo má v systému vypnuté animace, neuvidí žádné.
   ============================================================ */
import { teckyTvar } from './ui.js?v=my06l9h1';

const klid = matchMedia('(prefers-reduced-motion: reduce)');
const LEHCE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const VSTUP = 1000;   // tak dlouho po otevření stránky se nové prvky ještě animují jako vstup
const BLOKY = '.section-head, .meter, .veta h2, .veta p, .rychly, .tile, .slab, .person, .panel, .figure, .pay-card, .table-wrap, .cat-card, .split-chart, .shared-form, .shared-list, .biz-card, .biz-hero, .biz-todo, .biz-terms, .biz-setup';
const VYPLNE = '.bar i, .slab-share i, .meter-fill, .prstenec-plni, .sloupec-graf i, .tecky svg, .chart .line, .chart .band, .chart svg > circle';

const hraj = (el, kf, { trva = 520, za = 0, od = 0, ease = LEHCE, pseudo } = {}) => {
  if (od >= trva + za) return null;
  const a = el.animate(kf, { duration: trva, delay: za, easing: ease, fill: 'backwards', pseudoElement: pseudo });
  if (od) a.currentTime = od;
  return a;
};

/* Jeden prvek dorůstá od nuly. */
function dorust(el, za, od) {
  const t = { za, od, trva: 900 };
  if (el.matches('.prstenec-plni')) hraj(el, { strokeDasharray: ['0 100', el.getAttribute('stroke-dasharray')] }, t);
  else if (el.matches('.sloupec-graf i')) {
    const poradi = [...el.closest('.sloupce').children].indexOf(el.closest('.sloupec'));
    hraj(el, { clipPath: ['inset(100% 0 0 0 round 6px)', 'inset(0 0 0 0 round 6px)'] }, { ...t, trva: 700, za: za + poradi * 35 });
  } else if (el.matches('.tecky svg')) hraj(el, { clipPath: ['inset(-1px 100% -1px 0)', 'inset(-1px 0 -1px 0)'], strokeWidth: [0.1, 0.86] }, t);
  else if (el.matches('.line, .band')) hraj(el, { clipPath: ['inset(-12px 100% -12px -12px)', 'inset(-12px -12px -12px -12px)'] }, { ...t, trva: 1100 });
  else if (el.matches('circle')) hraj(el, { opacity: [0, 1] }, { ...t, trva: 300, za: za + 700 });
  else hraj(el, { clipPath: ['inset(0 100% 0 0 round 99px)', 'inset(0 0 0 0 round 99px)'] }, t);
}

/* Číslo z teček dojede ze staré hodnoty na novou. */
const naCislo = (t) => { const m = /^([−-]?)([\d\s]+)(?=Kč|$)/.exec(t.trim()); return m ? (m[1] ? -1 : 1) * Number(m[2].replace(/\s/g, '')) : null; };
function dojed(svg, z, na) {
  const cesta = svg.firstElementChild;
  const cil = cesta.getAttribute('d'), sirka = svg.viewBox.baseVal.width;
  const start = performance.now(), trva = 650;
  const krok = (ted) => {
    const p = Math.min(1, Math.max(0, (ted - start) / trva));
    if (p === 1 || !svg.isConnected) { cesta.setAttribute('d', cil); cesta.removeAttribute('transform'); return; }
    const v = Math.round(z + (na - z) * (1 - (1 - p) ** 3));
    const tvar = teckyTvar(`${v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('cs-CZ')}`);
    cesta.setAttribute('d', tvar.d);
    cesta.setAttribute('transform', `translate(${sirka - tvar.sirka} 0)`);
    requestAnimationFrame(krok);
  };
  requestAnimationFrame(krok);
}

export function ozivStranku(obsah, { nadpis }) {
  if (!obsah.animate || !window.IntersectionObserver) return;
  let videne = new WeakSet();
  let klic = null, otevreno = 0, minule = null, stranka = null;

  const naDohled = new IntersectionObserver((zaznamy) => {
    let n = 0;
    for (const z of zaznamy) if (z.isIntersecting) { naDohled.unobserve(z.target); if (!klid.matches) vstup(z.target, n++ * 45, 0); }
  });
  const vstup = (blok, za, od) => {
    hraj(blok, { opacity: [0, 1], translate: ['0 18px', '0 0'] }, { za, od });
    for (const el of blok.querySelectorAll(VYPLNE)) dorust(el, za + 120, od);
  };

  const pilulky = (host) => [...host.querySelectorAll('.tabs')].map((t) => [...t.children].findIndex((b) => b.classList.contains('is-on')));
  const posun = (prvky, z, na) => {
    if (z < 0 || na < 0 || z === na || !prvky[z]) return;
    const a = prvky[z].getBoundingClientRect(), b = prvky[na].getBoundingClientRect();
    if (!a.width || !b.width) return;
    hraj(prvky[na], { translate: [`${a.left - b.left}px ${a.top - b.top}px`, '0 0'], width: [`${a.width}px`, `${b.width}px`] }, { trva: 420, pseudo: '::before' });
  };
  const stav = (host) => ({
    tecky: [...host.querySelectorAll('.tecky')].map((x) => x.querySelector('.sr-only').textContent),
    prstence: [...host.querySelectorAll('.prstenec-plni')].map((x) => x.getAttribute('stroke-dasharray')),
    pruhy: [...host.querySelectorAll('.bar i, .slab-share i, .meter-fill')].map((x) => x.style.width),
    vlny: [...host.querySelectorAll('.vlna')].map((x) => x.style.height),
    cary: [...host.querySelectorAll('.chart .line')].map((x) => x.getAttribute('d')),
    pilulky: pilulky(host),
  });

  function projdi() {
    const host = [...obsah.children].find((x) => !x.hidden && x.id.startsWith('view'));
    if (!host) return;
    const zalozka = /Investice|Podnikani/.test(host.id) ? host.querySelector('.tabs .is-on')?.textContent : '';
    const novy = [host.id, zalozka, host.id === 'viewMesic' ? nadpis.textContent : ''].join('|');
    const jina = novy !== klic;
    const puvodni = minule, tataz = stranka === host.id;
    if (jina) { klic = novy; stranka = host.id; otevreno = performance.now(); videne = new WeakSet(); naDohled.disconnect(); }
    minule = stav(host);
    // Čáry se do grafu kreslí až podle šířky karty. Do té doby platí ty předchozí.
    if (!jina && puvodni && !minule.cary.length && host.querySelector('.chart')) minule.cary = puvodni.cary;
    if (klid.matches) return;
    const od = performance.now() - otevreno;

    // Vybraná záložka se přesune, neskočí.
    if (tataz && puvodni) [...host.querySelectorAll('.tabs')].forEach((t, k) => posun([...t.children], puvodni.pilulky[k] ?? -1, minule.pilulky[k]));

    if (od < VSTUP) {
      const bloky = [...host.querySelectorAll(BLOKY)].filter((x) => !videne.has(x) && !x.parentElement.closest(BLOKY));
      const vysky = bloky.map((x) => x.getBoundingClientRect());
      let n = 0;
      bloky.forEach((x, k) => {
        videne.add(x);
        const r = vysky[k];
        if (!r.width) return;
        if (r.top < innerHeight && r.bottom > 0) vstup(x, Math.min(n++, 12) * 45, od); else naDohled.observe(x);
      });
      // Graf se kreslí až podle šířky karty, takže čáry přijdou o chvíli později.
      for (const x of host.querySelectorAll('.chart .line, .chart .band, .chart svg > circle')) {
        if (!videne.has(x) && !x.getAnimations().length && x.closest('.chart').getBoundingClientRect().top < innerHeight) dorust(x, 200, od);
        videne.add(x);
      }
      return;
    }
    if (!puvodni) return;

    // Stejná stránka, jen jiná čísla.
    const zmena = (vyber, druh, co) => {
      const prvky = [...host.querySelectorAll(vyber)];
      if (prvky.length !== puvodni[druh].length) return;
      prvky.forEach((x, k) => { if (puvodni[druh][k] !== minule[druh][k]) co(x, puvodni[druh][k], minule[druh][k]); });
    };
    zmena('.tecky', 'tecky', (x, z, na) => { const a = naCislo(z), b = naCislo(na), svg = x.querySelector('svg'); if (a != null && b != null) dojed(svg, a, b); });
    zmena('.prstenec-plni', 'prstence', (x, z, na) => hraj(x, { strokeDasharray: [z, na] }, { trva: 700 }));
    zmena('.bar i, .slab-share i, .meter-fill', 'pruhy', (x, z, na) => z && na && hraj(x, { width: [z, na] }, { trva: 700 }));
    zmena('.vlna', 'vlny', (x, z, na) => hraj(x, { height: [z, na] }, { trva: 900 }));
    zmena('.chart .line', 'cary', (x) => dorust(x, 0, 0));
  }

  // Volá se dřív, než prohlížeč překreslí obrazovku, takže nic neproblikne.
  new MutationObserver((zmeny) => {
    if (zmeny.some((z) => z.type === 'attributes' ? z.target.parentElement === obsah : z.addedNodes.length && !z.target.closest('.chart-tip, .guide'))) projdi();
  }).observe(obsah, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });

  // Vybraná položka v menu na počítači i v dolní liště telefonu
  for (const menu of document.querySelectorAll('.rail, .tabbar')) {
    const polozky = [...menu.querySelectorAll('[data-go]')];
    let byla = polozky.findIndex((x) => x.classList.contains('is-on'));
    new MutationObserver(() => {
      const je = polozky.findIndex((x) => x.classList.contains('is-on'));
      if (je === byla) return;
      if (!klid.matches) posun(polozky, byla, je);
      byla = je;
    }).observe(menu, { subtree: true, attributes: true, attributeFilter: ['class'] });
  }
}

/* Oznámení odejde plynule. */
export function odejdi(el) {
  if (klid.matches || !el.animate || !el.isConnected) { el.remove(); return; }
  el.animate({ opacity: [1, 0], translate: ['0 0', '0 10px'] }, { duration: 180, easing: 'ease-in', fill: 'forwards' }).finished.finally(() => el.remove());
}
