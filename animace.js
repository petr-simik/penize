/* ============================================================
   Pohyb v aplikaci
   Sleduje, co se na stránce překreslilo, a podle toho ji oživí:
   nová stránka naskočí po kartách, čísla se protočí, prstence
   a sloupce dorostou a graf se nakreslí. Když se jen změní číslo
   (zápis útraty), otočí se jen číslice, které jsou jiné.
   Do vykreslování nezasahuje, bez něj aplikace funguje stejně.
   Kdo má v systému vypnuté animace, neuvidí žádné.
   ============================================================ */
import { tvarZnaku } from './ui.js?v=my06xvbm';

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
  } else if (el.matches('.tecky svg')) protocVse(el, za, od);
  else if (el.matches('.line, .band')) hraj(el, { clipPath: ['inset(-12px 100% -12px -12px)', 'inset(-12px -12px -12px -12px)'] }, { ...t, trva: 1100 });
  else if (el.matches('circle')) hraj(el, { opacity: [0, 1] }, { ...t, trva: 300, za: za + 700 });
  else hraj(el, { clipPath: ['inset(0 100% 0 0 round 99px)', 'inset(0 0 0 0 round 99px)'] }, t);
}

/* Protočení čísel jako na výherním automatu, jen klidnější: každá číslice
   má svůj sloupec, ten projede pár číslic a měkce se zastaví. Zastavují se
   zleva doprava. kroky jsou číslice, které sloupec projede, první je výchozí. */
const RADEK = 9;   // číslice je vysoká 7 teček, zbytek je mezera mezi nimi
function protoc(cesta, kroky, { dolu = true, ...cas }) {
  const n = kroky.length - 1;
  if (n < 1) return;
  const smer = dolu ? 1 : -1;
  const cil = tvarZnaku(cesta.dataset.z);
  const a = hraj(cesta, { transform: [`translateY(${-smer * n * RADEK}px)`, 'translateY(0px)'] }, { ease: 'cubic-bezier(0.2, 0.75, 0.2, 1)', ...cas });
  if (!a) return;
  cesta.setAttribute('d', kroky.map((z, k) => (z == null ? '' : tvarZnaku(z, smer * (n - k) * RADEK))).join(''));
  a.onfinish = a.oncancel = () => cesta.setAttribute('d', cil);
}
const cislice = (svg) => [...svg.querySelectorAll('path')].filter((p) => /\d/.test(p.dataset.z));
function protocVse(svg, za, od) {
  cislice(svg).forEach((p, k) => {
    const n = 4 + Math.min(k, 5), z = Number(p.dataset.z);
    protoc(p, Array.from({ length: n + 1 }, (_, i) => (z + i + 10 * n - n) % 10), { trva: 620 + k * 110, za, od });
  });
}
/* Po změně se otočí jen číslice, které jsou jiné. Nahoru, když číslo roste, dolů, když klesá. */
function protocZmenu(svg, z, na) {
  const cisla = (t) => (/^[^\dKč%]?[\d\s,]+/.exec(t)?.[0] || '').replace(/\D/g, '');
  const a = cisla(z), b = cisla(na), hodnota = (t, c) => (/^[−-]/.test(t) ? -1 : 1) * Number(c);
  const roste = hodnota(na, b) > hodnota(z, a);
  cislice(svg).forEach((p, k, vse) => {
    const stara = a[a.length - vse.length + k], nova = Number(p.dataset.z);
    if (stara === p.dataset.z) return;
    const kroky = [stara == null ? null : Number(stara)];
    if (stara != null) for (let c = Number(stara); c !== nova;) kroky.push(c = (c + (roste ? 1 : 9)) % 10);
    else kroky.push(nova);
    protoc(p, kroky, { dolu: !roste, trva: 520 + k * 80 });
  });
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
    zmena('.tecky', 'tecky', (x, z, na) => { const svg = x.querySelector('svg'); if (svg) protocZmenu(svg, z, na); });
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
