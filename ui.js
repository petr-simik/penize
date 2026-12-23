/* ============================================================
   Společné stavební kameny pro Přehled a Investice:
   prvky, dlaždice, formulář v okně a graf v čase.
   ============================================================ */

const SVGNS = 'http://www.w3.org/2000/svg';

export function ico(id, cls = 'ico') {
  const s = document.createElementNS(SVGNS, 'svg');
  s.setAttribute('class', cls);
  s.setAttribute('aria-hidden', 'true');
  const u = document.createElementNS(SVGNS, 'use');
  u.setAttribute('href', '#' + id);
  s.append(u);
  return s;
}

export function h(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'color') { n.style.setProperty('--c', `var(--${v})`); n.dataset.c = v; }
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(n.dataset, v);
    else if (typeof v !== 'string' && k in n) n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(3)) if (c != null && c !== false) n.append(c);
  return n;
}

// Zaokrouhlená nula nemá mít minus („−0,0 %“).
const cisloText = (x, d) => { const s = Number(x).toFixed(d); return (Number(s) === 0 ? s.replace('-', '') : s).replace('.', ',').replace('-', '−'); };
export const pct = (x, d = 1) => `${cisloText(x * 100, d)} %`;
export const cislo = (x, d = 1) => cisloText(x, d);

/* Zkrácená částka do grafů: 1,2 mil., 350 tis. */
export function kratce(n) {
  const a = Math.abs(n), z = n < 0 ? '−' : '';
  if (a >= 1e6) return `${z}${cislo(a / 1e6, a >= 1e7 ? 0 : 1).replace(',0', '')} mil.`;
  if (a >= 1e4) return `${z}${Math.round(a / 1e3)} tis.`;
  return z + Math.round(a).toLocaleString('cs-CZ');
}

export function icoBox(id) { return h('span', { class: 'ico-box' }, ico(id)); }

/* Číslo z teček, jako na staré tabuli. Text, který není částka ani
   procento, vrátí beze změny. Pro čtečky zůstává obyčejný popis. */
const FONT = {
  0: '01110 10001 10011 10101 11001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110', 2: '01110 10001 00001 00110 01000 10000 11111',
  3: '01110 10001 00001 00110 00001 10001 01110', 4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000', 8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00010 01100', '−': '000 000 000 111 000 000 000', '+': '00000 00100 00100 11111 00100 00100 00000', ',': '0 0 0 0 0 1 1',
};
/* Tečky jednoho znaku. posun ho shodí o tolik řádků níž, používá to protáčení v animace.js. */
export function tvarZnaku(znak, posun = 0) {
  let d = '';
  FONT[znak].split(' ').forEach((r, y) => [...r].forEach((b, k) => { if (b === '1') d += `M${k} ${y + posun + 0.5}h.001`; }));
  return d;
}
export function tecky(text) {
  const m = /^([−+-]?[\d\s\u00a0\u202f]*\d(?:,\d+)?)[\s\u00a0\u202f]*(Kč|%)?$/.exec(String(text ?? ''));
  if (!m) return h('span', { class: 'bez-tecek', text });
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  let x = 0.5;
  for (const z of m[1].replace('-', '−')) {
    if (!FONT[z]) { x += 2; continue; }
    // Každý znak má svůj sloupec, aby se dal protočit zvlášť.
    const g = document.createElementNS(SVGNS, 'g'), p = document.createElementNS(SVGNS, 'path');
    g.setAttribute('transform', `translate(${x} 0)`);
    p.setAttribute('d', tvarZnaku(z)); p.dataset.z = z;
    g.append(p); svg.append(g);
    x += FONT[z].indexOf(' ') + 1;
  }
  svg.setAttribute('viewBox', `0 0 ${x - 1} 7`);
  svg.style.aspectRatio = `${x - 1} / 7`;
  return h('span', { class: 'tecky' }, svg, m[2] && h('span', { 'aria-hidden': 'true', text: m[2] }), h('span', { class: 'sr-only', text }));
}

/* Velká věta nahoře: co je teď nejdůležitější, a tišší dovětek. */
export function veta(hlavni, dovetek, pod, ...kids) {
  return h('div', { class: 'veta' },
    h('h2', null, hlavni, dovetek && [' ', h('em', { text: dovetek })]),
    pod && h('p', { text: pod }), kids);
}

/* Hladina vody v kartě, podíl 0 až 1 je, jak vysoko sahá. */
export function vlna(podil) {
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', '0 0 800 200'); svg.setAttribute('preserveAspectRatio', 'none');
  const p = document.createElementNS(SVGNS, 'path');
  p.setAttribute('d', 'M0 14C50 0 150 0 200 14S350 28 400 14 550 0 600 14 750 28 800 14V200H0Z');
  svg.append(p);
  const w = h('div', { class: 'vlna', 'aria-hidden': 'true' }, svg);
  w.style.height = `${Math.round(8 + Math.max(0, Math.min(1, podil || 0)) * 72)}%`;
  return w;
}

/* Prstenec s podílem uprostřed. */
export function prstenec(podil, text, pod) {
  const p = Math.max(0, Math.min(1, podil || 0));
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('aria-hidden', 'true');
  for (const cls of ['prstenec-draha', 'prstenec-plni']) {
    const c = document.createElementNS(SVGNS, 'circle');
    for (const [k, v] of Object.entries({ class: cls, cx: 50, cy: 50, r: 42, pathLength: 100 })) c.setAttribute(k, v);
    if (cls === 'prstenec-plni') { c.setAttribute('stroke-dasharray', `${p * 100} 100`); if (!p) c.style.display = 'none'; }
    svg.append(c);
  }
  return h('div', { class: 'prstenec' }, svg, h('div', null, h('b', { text }), pod && h('span', { text: pod })));
}

/* Sloupce po měsících: [{ nazev, a, b, onclick }], a je světlý, b plný sloupec. */
export function sloupce(data, { fmt, a, b, label }) {
  const max = Math.max(1, ...data.flatMap((d) => [d.a, d.b]));
  const sloupec = (v, cls) => { const i = h('i', { class: cls }); i.style.height = `${Math.max(v > 0 ? 3 : 0, v / max * 100)}%`; return i; };
  return h('div', { class: 'sloupce', role: 'group', 'aria-label': label }, data.map((d) => {
    const popis = `${d.nazev}: ${a} ${fmt(d.a)}, ${b} ${fmt(d.b)}`;
    return h(d.onclick ? 'button' : 'div', { class: 'sloupec', type: d.onclick ? 'button' : null, title: popis, 'aria-label': d.onclick ? popis : null, role: d.onclick ? null : 'img', onclick: d.onclick },
      h('span', { class: 'sloupec-graf', 'aria-hidden': 'true' }, sloupec(d.a, 'je-a'), sloupec(d.b, 'je-b')), h('span', { class: 'sloupec-nazev', text: d.kratky || d.nazev }));
  }));
}

/* Posuvník s částkou nad ním. onzmena dostane číslo při každém tahu. */
export function posuvnik({ label, min = 0, max, step, value, fmt, onzmena }) {
  const ven = h('b', { text: fmt(value) });
  const rng = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': label });
  const vypln = () => rng.style.setProperty('--p', `${max > min ? (rng.value - min) / (max - min) * 100 : 0}%`);
  rng.value = value; rng.setAttribute('aria-valuetext', fmt(value)); vypln();
  rng.addEventListener('input', () => { const v = Number(rng.value); ven.textContent = fmt(v); rng.setAttribute('aria-valuetext', fmt(v)); vypln(); onzmena(v); });
  return h('div', { class: 'slider' }, h('div', { class: 'slider-top' }, h('span', { text: label }), ven), rng);
}

/* Dlaždice s jedním číslem. onclick z ní udělá tlačítko. */
export function tile({ icon, color, label, value, note, onclick }) {
  return h(onclick ? 'button' : 'div', { class: 'tile', color, type: onclick ? 'button' : null, onclick },
    h('span', { class: 'tile-head' }, icoBox(icon), h('span', { text: label })),
    h('strong', { class: 'tile-num' }, tecky(value)),
    h('span', { class: 'tile-note', text: note || '' }));
}

/* karta: modra, ruzova, fialova, zelena, oranzova udělá z panelu sytou kartu s bílým písmem. */
export function panel({ title, note, color, cls = '', karta, action }, ...kids) {
  return h('section', { class: `panel ${karta ? `karta karta-${karta} ` : ''}${cls}`.trim(), color },
    title && h('div', { class: 'panel-head' },
      h('div', null, h('h3', { text: title }), note && h('p', { class: 'panel-note', text: note })), action),
    kids);
}

export function bar(podil, label) {
  const p = Math.max(0, Math.min(1, podil || 0));
  const i = h('i');
  i.style.width = `${p * 100}%`;
  if (!p) i.style.minWidth = '0';
  return h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(p * 100)), 'aria-label': label }, i);
}

export function seg(items, active, onpick, label) {
  return h('div', { class: 'tabs', role: 'group', 'aria-label': label },
    items.map(([k, t]) => h('button', { type: 'button', class: k === active ? 'is-on' : '', 'aria-pressed': String(k === active), text: t, onclick: () => onpick(k) })));
}

export const btn = (text, onclick, { kind = 'quiet', icon } = {}) =>
  h('button', { type: 'button', class: `btn btn-${kind}`, onclick }, icon && ico(icon), text);

/* ------------------------------------------------------------
   Formulář v okně
   fields: { key, label, type: text|kc|cislo|procento|datum|volba|zaskrtnout,
             hint, options: [[hodnota, popis]], required, when: (v) => bool }
   Vrací hodnoty přes onSave(values); vrátí-li text, je to chyba a okno zůstane.
   ------------------------------------------------------------ */
export function openForm({ title, note, fields, values = {}, submit = 'Uložit', onSave, onDelete, deleteLabel = 'Smazat', color }, parseNum) {
  const v = { ...values };
  const uid = 'f' + Math.random().toString(36).slice(2, 7);
  const dlg = h('dialog', { class: 'sheet', color, 'aria-labelledby': uid + 't' });
  const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const rows = [];
  const refresh = () => rows.forEach(({ f, el }) => { el.hidden = f.when ? !f.when(v) : false; });

  const makeField = (f, i) => {
    const id = `${uid}-${i}`;
    if (f.type === 'zaskrtnout') {
      return h('label', { class: 'field field-check', for: id },
        h('input', { type: 'checkbox', id, checked: !!v[f.key], onchange: (e) => { v[f.key] = e.target.checked; refresh(); } }),
        h('span', null, f.label, f.hint && h('em', { text: f.hint })));
    }
    let input;
    if (f.type === 'volba') {
      input = h('select', { id, onchange: (e) => {
        v[f.key] = e.target.value;
        // Volba smí předvyplnit jiný výběr, dokud na něj člověk nesáhl.
        e.target.dataset.sahnuto = '1';
        for (const [k, val] of Object.entries(f.predvypln?.(e.target.value) || {})) {
          const jiny = rows.find((r) => r.f.key === k)?.el.querySelector('select');
          if (jiny && !jiny.dataset.sahnuto) { jiny.value = val; v[k] = val; }
        }
        refresh();
      } },
        f.options.map(([k, t]) => h('option', { value: k, text: t, selected: String(v[f.key] ?? '') === k })));
      if (v[f.key] == null) v[f.key] = f.options[0][0];
    } else {
      const ciselne = ['kc', 'cislo', 'procento'].includes(f.type);
      const start = v[f.key] == null ? '' : ciselne ? String(v[f.key]).replace('.', ',') : v[f.key];
      input = h('input', {
        id, type: { datum: 'date', heslo: 'password' }[f.type] || 'text', value: start, autocomplete: f.type === 'heslo' ? 'new-password' : 'off', placeholder: f.placeholder,
        inputmode: ciselne ? 'decimal' : null, 'aria-required': f.required ? 'true' : null,
        oninput: (e) => { v[f.key] = ciselne ? parseNum(e.target.value) : (e.target.value.trim() || null); refresh(); },
      });
      const jednotka = { kc: 'Kč', procento: '%' }[f.type] || f.unit;
      if (jednotka) input = h('span', { class: 'with-unit' }, input, h('span', { text: jednotka, 'aria-hidden': 'true' }));
    }
    return h('div', { class: 'field' + (f.half ? ' is-half' : '') }, h('label', { for: id, text: f.label }), input, f.hint && h('p', { class: 'hint', text: f.hint }));
  };

  fields.forEach((f, i) => rows.push({ f, el: makeField(f, i) }));
  // Kontrola je vlastní: prohlížeč by vyžadoval i pole, která jsou zrovna schovaná.
  const form = h('form', {
    novalidate: '',
    onsubmit: (e) => {
      e.preventDefault();
      const chybi = fields.find((f) => f.required && (f.when ? f.when(v) : true) && (v[f.key] == null || v[f.key] === ''));
      const msg = chybi ? `Doplň: ${chybi.label.toLowerCase()}` : onSave(v);
      if (typeof msg === 'string') {
        err.textContent = msg; err.hidden = false;
        err.scrollIntoView({ block: 'nearest' });
        if (chybi) rows.find((r) => r.f === chybi).el.querySelector('input, select')?.focus();
        return;
      }
      dlg.close();
    },
  },
  h('div', { class: 'sheet-head' }, h('h2', { id: uid + 't', text: title }),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Zavřít', onclick: () => dlg.close() }, ico('i-close'))),
  h('div', { class: 'sheet-body form-grid' }, note && h('p', { class: 'form-note', text: note }), rows.map((r) => r.el), err),
  h('div', { class: 'sheet-foot' },
    onDelete && h('button', { type: 'button', class: 'btn btn-quiet btn-del', text: deleteLabel, onclick: () => { dlg.close(); onDelete(); } }),
    h('button', { type: 'button', class: 'btn btn-quiet', text: 'Zrušit', onclick: () => dlg.close() }),
    h('button', { type: 'submit', class: 'btn btn-primary', text: submit })));
  dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  refresh();
  dlg.showModal();
  return dlg;
}

/* ------------------------------------------------------------
   Graf v čase
   data: { x: [čísla], series: [{ name, color, values, width, fill, dash }],
           band: { low, high, color, name }, popisX(x), znacky: [{ x, text }] }
   odNuly: false začne osu u nejnižší hodnoty (ceny akcií), osaY(v) je popis osy.
   Hodnoty null se přeskočí. Najetí myší, prst i šipky ukážou čísla.
   ------------------------------------------------------------ */
export function timeChart({ x, series, bands = [], popisX, osaX, znacky = [], height = 260, fmt, label, dnes = null, odNuly = true, osaY = kratce }) {
  const host = h('div', { class: 'chart', tabindex: '0', role: 'img', 'aria-label': label });
  host.style.height = height + 'px';
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  const tip = h('div', { class: 'chart-tip', hidden: true });
  host.append(svg, tip);
  const s = (tag, at) => { const n = document.createElementNS(SVGNS, tag); for (const k in at) n.setAttribute(k, at[k]); return n; };

  let geo = null;
  let sel = -1;
  let guide;

  function draw() {
    const W = host.clientWidth;
    if (!W) return;
    const H = height, L = 0, R = 60, T = 22, B = 26;
    const all = [...series.flatMap((q) => q.values), ...bands.flatMap((b) => [...b.low, ...b.high])].filter((q) => q != null);
    let max = Math.max(...(odNuly ? [0] : []), ...all), min = Math.min(...(odNuly ? [0] : []), ...all);
    if (max === min) max = min + 1;
    const raw = (max - min) / 3.2;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw);
    max = Math.ceil(max / step) * step; min = Math.floor(min / step) * step;
    const x0 = x[0], x1 = x[x.length - 1] === x0 ? x0 + 1 : x[x.length - 1];
    const X = (v) => L + ((v - x0) / (x1 - x0)) * (W - L - R);
    const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
    geo = { X, Y, W, H, T, B };
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();

    for (let v = min; v <= max + step / 2; v += step) {
      svg.append(s('path', { d: `M${L} ${Y(v)}H${W - R}`, class: Math.abs(v) < step / 1e6 ? 'grid grid-0' : 'grid' }));
      const t = s('text', { x: W, y: Y(v) + 4, class: 'axis', 'text-anchor': 'end' });
      t.textContent = osaY(Math.abs(v) < step / 1e6 ? 0 : v);
      svg.append(t);
    }
    const line = (vals) => {
      let d = '', up = true;
      vals.forEach((v, i) => { if (v == null) { up = true; return; } d += `${up ? 'M' : 'L'}${X(x[i]).toFixed(1)} ${Y(v).toFixed(1)}`; up = false; });
      return d;
    };
    const plocha = (hi, lo) => {
      const idx = x.map((_, i) => i).filter((i) => hi[i] != null && lo[i] != null);
      if (idx.length < 2) return '';
      return idx.map((i, k) => `${k ? 'L' : 'M'}${X(x[i]).toFixed(1)} ${Y(hi[i]).toFixed(1)}`).join('')
        + idx.reverse().map((i) => `L${X(x[i]).toFixed(1)} ${Y(lo[i]).toFixed(1)}`).join('') + 'Z';
    };
    for (const b of bands) { const p = s('path', { d: plocha(b.high, b.low), class: 'band' }); p.style.setProperty('--c', `var(--${b.color})`); p.style.fillOpacity = b.opacity ?? 0.16; svg.append(p); }
    for (const q of series) {
      if (q.fill) { const p = s('path', { d: plocha(q.values, q.values.map((v) => (v == null ? null : 0))), class: 'band' }); p.style.setProperty('--c', `var(--${q.color})`); p.style.fillOpacity = q.fill; svg.append(p); }
      const p = s('path', { d: line(q.values), class: 'line', 'stroke-width': q.width || 2.5 });
      if (q.dash) p.setAttribute('stroke-dasharray', q.dash);
      p.style.setProperty('--c', `var(--${q.color})`);
      svg.append(p);
    }
    // Popisky osy: kolik se vejde, tolik jich je.
    const n = Math.max(2, Math.min(osaX.length, Math.floor((W - R) / 78)));
    const k = Math.ceil(osaX.length / n);
    osaX.filter((_, i) => i % k === 0).forEach(([v, text]) => {
      const px = X(v);
      const t = s('text', { x: px, y: H - 6, class: 'axis', 'text-anchor': px < 16 ? 'start' : px > W - R - 16 ? 'end' : 'middle' });
      t.textContent = text;
      svg.append(t);
    });
    let posledni = -1e9, patro = 0;
    for (const z of [...znacky].sort((a, b) => a.x - b.x)) {
      if (z.x < x0 || z.x > x1) continue;
      const px = X(z.x);
      patro = px - posledni < 110 ? patro + 1 : 0;
      posledni = px;
      const top = 12 + (patro % 3) * 16;
      svg.append(s('path', { d: `M${px} ${top + 4}V${H - B}`, class: 'mark' }));
      const t = s('text', { x: px + 5, y: top + 2, class: 'axis axis-mark', 'text-anchor': px > W - R - 90 ? 'end' : 'start' });
      if (px > W - R - 90) t.setAttribute('x', px - 5);
      t.textContent = z.text;
      svg.append(t);
    }
    if (dnes != null) {
      const i = x.indexOf(dnes);
      const v = series.map((q) => q.values[i]).find((q) => q != null);
      if (v != null) svg.append(s('circle', { cx: X(dnes), cy: Y(v), r: 5.5, class: 'dot-now' }));
    }
    guide = s('g', { class: 'guide' });
    svg.append(guide);
    if (sel >= 0) show(sel);
  }

  function show(i) {
    sel = Math.max(0, Math.min(x.length - 1, i));
    const { X, Y, W, H, T, B } = geo;
    const px = X(x[sel]);
    guide.replaceChildren(s('path', { d: `M${px} ${T}V${H - B}` }));
    const rows = [];
    for (const q of series) {
      const v = q.values[sel];
      if (v == null) continue;
      const c = s('circle', { cx: px, cy: Y(v), r: 4.5 });
      c.style.setProperty('--c', `var(--${q.color})`);
      guide.append(c);
      rows.push(h('div', { color: q.color }, h('i'), h('span', { text: q.name }), h('b', { text: fmt(v) })));
    }
    for (const b of bands) {
      if (!b.name || b.low[sel] == null || b.low[sel] === b.high[sel]) continue;
      rows.push(h('div', { color: b.color, class: 'is-band' }, h('i'), h('span', { text: b.name }), h('b', { text: `${kratce(b.low[sel])} až ${kratce(b.high[sel])}` })));
    }
    if (!rows.length) { hide(); return; }
    tip.replaceChildren(h('strong', { text: popisX(x[sel]) }), ...rows);
    tip.hidden = false;
    const w = tip.offsetWidth;
    tip.style.left = `${px + 14 + w > W ? Math.max(0, px - w - 14) : px + 14}px`;
  }
  function hide() { sel = -1; guide?.replaceChildren(); tip.hidden = true; }
  const fromEvent = (e) => {
    if (!geo) return;
    const r = host.getBoundingClientRect();
    const px = e.clientX - r.left;
    let best = 0;
    x.forEach((v, i) => { if (Math.abs(geo.X(v) - px) < Math.abs(geo.X(x[best]) - px)) best = i; });
    show(best);
  };
  host.addEventListener('pointermove', fromEvent);
  host.addEventListener('pointerdown', fromEvent);
  host.addEventListener('pointerleave', hide);
  host.addEventListener('blur', hide);
  host.addEventListener('keydown', (e) => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!d) return;
    e.preventDefault();
    show(sel < 0 ? (d > 0 ? 0 : x.length - 1) : sel + d);
  });
  new ResizeObserver(draw).observe(host);
  return host;
}

/* Malá křivka bez os, jen tvar vývoje. */
export function krivka(body) {
  if (body.length < 2) return null;
  const min = Math.min(...body), max = Math.max(...body), W = 200, V = 36;
  const y = (c) => 3 + (1 - (c - min) / (max - min || 1)) * (V - 6);
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${V}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('class', 'spark'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVGNS, 'path');
  p.setAttribute('d', body.map((c, i) => `${i ? 'L' : 'M'}${(i / (body.length - 1) * W).toFixed(1)} ${y(c).toFixed(1)}`).join(''));
  svg.append(p);
  return svg;
}

export function legend(items) {
  return h('ul', { class: 'legend' }, items.map(([color, text]) => h('li', { color }, h('i'), text)));
}
