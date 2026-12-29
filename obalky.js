/* ============================================================
   Obálky na spořicím účtu
   Výpis z běžného účtu Air Bank u každého převodu říká, do které
   obálky peníze šly nebo ze které se vrátily. Z toho jde dopočítat
   zůstatek účtu, obálek i cílů bez ručního psaní. Nic nekreslí.

   invest.sporPohyby = [{ id, den, kc (plus = přibylo), ob? }]
   invest.obalky     = [{ id, nazev, cil?, zustatek?, at? }]
     zustatek + at = ručně zapsaný stav, k němu se přičítá jen to pozdější
   invest.sporDo     = do kterého dne výpisy sahají
   Přesun mezi dvěma obálkami ve výpisu běžného účtu není, ten se
   opraví zapsáním zůstatku obálky.
   ============================================================ */
const DEN = 864e5;
const hal = (x) => Math.round(x * 100) / 100;
const soucet = (l) => hal(l.reduce((s, r) => s + r.kc, 0));

// Emoji z názvu přijde z banky jako otazníky.
export const nazevObalky = (s) => String(s || '').replace(/[^\p{L}\p{N})\]]+$/u, '').trim();
const idObalky = (s) => {
  const t = nazevObalky(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return t ? 'ob-' + t : null;
};
export const jeNaDane = (o) => /^ob-dan(e|i|ove)?(-|$)/.test(o.id);

/* Převody na spořicí účet a zpátky z načtených pohybů. Účet se pozná podle
   Drobného spoření nebo podle toho, že má obálky. */
function prevody(pohyby) {
  const air = pohyby.filter((r) => r.zdroj === 'air' && !r.ceka);
  const drobne = (r) => /^drobné spoření/i.test(r.typ);
  const ucty = new Set(air.filter((r) => r.ucet && (r.obalka || drobne(r))).map((r) => r.ucet));
  return air.filter((r) => r.obalka || drobne(r) || (r.ucet && ucty.has(r.ucet)));
}

/* Co z výpisu ještě nemám: { radky, dira: [od, do] nebo null } */
export function novePrevody(invest, nactene) {
  const mam = new Set((invest?.sporPohyby || []).map((r) => r.id));
  const air = nactene.filter((n) => n.zdroj === 'air');
  const radky = [...new Map(prevody(air.flatMap((n) => n.pohyby)).map((r) => [r.driv || r.id, r])).values()].filter((r) => !mam.has(r.driv || r.id));
  const od = air.map((n) => n.od).sort()[0];
  const dira = od && invest?.sporDo && Date.parse(od) - Date.parse(invest.sporDo) > DEN ? [invest.sporDo, od] : null;
  return { radky, dira };
}

export function zapisPrevody(invest, nactene) {
  const { radky } = novePrevody(invest, nactene);
  if (!Array.isArray(invest.sporPohyby)) invest.sporPohyby = [];
  if (!Array.isArray(invest.obalky)) invest.obalky = [];
  for (const r of radky) {
    const ob = idObalky(r.obalka);
    if (ob && !invest.obalky.some((o) => o.id === ob)) invest.obalky.push({ id: ob, nazev: nazevObalky(r.obalka) });
    invest.sporPohyby.push({ id: r.driv || r.id, den: r.den, kc: hal(-r.kc), ...(ob ? { ob } : {}) });
  }
  const konce = nactene.filter((n) => n.zdroj === 'air').map((n) => n.do);
  if (konce.length && invest.sporPohyby.length) invest.sporDo = [invest.sporDo || '', ...konce].sort().pop();
  return radky.length;
}

/* O kolik se spořicí účet změnil po dni, kdy se zůstatek zapsal ručně. */
export const zmenaOd = (invest, at) => (at ? soucet((invest.sporPohyby || []).filter((r) => r.den > at)) : 0);

/* Obálky s dopočítaným stavem; `od` = začátek měsíce, za který chci vidět přírůstek. */
export function stavObalek(invest, od = null) {
  return (invest.obalky || []).map((o) => {
    const moje = (invest.sporPohyby || []).filter((r) => r.ob === o.id);
    const stav = hal((o.zustatek || 0) + soucet(moje.filter((r) => !o.at || r.den > o.at)));
    return {
      // Do mínusu obálka nejde: vybíralo se z peněz, které v ní byly před prvním výpisem.
      ...o, stav: Math.max(0, stav),
      mesic: od ? soucet(moje.filter((r) => r.den >= od)) : 0, dane: jeNaDane(o),
    };
  });
}

/* Kolik doopravdy měsíčně přibývá: co se poslalo, minus co se vzalo zpátky.
   Daně nejsou úspory. Z krátké doby nic neříkám. */
export function tempo(invest, dnes) {
  const dane = new Set((invest.obalky || []).filter(jeNaDane).map((o) => o.id));
  const vse = invest.sporPohyby || [];
  if (!vse.length) return null;
  const stari = (r) => (Date.parse(dnes) - Date.parse(r.den)) / DEN;
  const dny = Math.min(90, Math.max(...vse.map(stari)));
  if (dny < 45) return null;
  return { dny: Math.round(dny), mesicne: Math.round(soucet(vse.filter((r) => stari(r) <= 90 && !dane.has(r.ob))) / dny * 30.44) };
}
