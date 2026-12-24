/* ============================================================
   Widget na ploše iPhonu

   Widget běží v aplikaci Scriptable (widget/Penize.js), kam úložiště
   Peněz nevidí. Dostane proto malý soubor jen s tím, co ukazuje. Leží
   vedle rozpočtu v soukromém repozitáři a má vlastní náhodný klíč: kdo by
   ho získal, přečte souhrn, ne celý rozpočet ani doklady.
   ============================================================ */
import { doB64, zB64 } from './sifra.js?v=my1uy10h';

export const WIDGET_SOUBOR = 'widget.sifra.json';
export const UCEL_WIDGET = 'widget';

export const novyKlicWidgetu = () => doB64(crypto.getRandomValues(new Uint8Array(32)));
/* Klíč je náhodný, takže se nemusí natahovat jako heslo. */
export async function klicWidgetu(b64) {
  return { key: await crypto.subtle.importKey('raw', zB64(b64), 'AES-GCM', false, ['encrypt', 'decrypt']) };
}
/* Co se vkládá do Scriptable: kde soubor leží a čím ho otevřít. */
export const kodWidgetu = (repo, klic) => `penize-widget:${repo}:${klic}`;

const kc = (n) => Math.round(n || 0);
const nazev = (t, jinak) => (String(t || '').trim() || jinak).slice(0, 40);

/* Jen to, co widget ukazuje. Nic, co se mění přes noc (kolik na den, za
   kolik dní), to si widget spočítá sám podle data v telefonu. */
export function obsahWidgetu({ dnes, obdobi, dan, invest }) {
  return {
    v: 1,
    den: dnes,
    obdobi: obdobi.map(({ od, do: konec, utratit: k, platby }) => ({
      od, do: konec,
      celkem: Math.round((k.celkem || 0) * 100) / 100,
      utraceno: kc(k.utraceno),
      ceka: kc(k.ceka),
      // a = odejde sama, takže po svém dni už mezi nezaplacené nepatří
      platby: platby.map((p) => ({ n: nazev(p.label, 'Platba'), c: kc(p.left), ...(p.due ? { d: p.due } : {}), ...(p.sama ? { a: 1 } : {}) })),
      balicky: k.balicky.map((b) => ({ n: nazev(b.it.label, 'Balíček'), p: kc(b.plan), z: kc(b.zbyva), ...(b.pres ? { x: kc(b.pres) } : {}) })),
    })),
    dan: kc(dan),
    invest: invest.hodnota > 0 ? { h: kc(invest.hodnota), ...(invest.ziskZ > 0 ? { z: Math.round((invest.zisk / invest.ziskZ) * 1000) / 1000 } : {}) } : null,
  };
}
