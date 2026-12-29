/** Loaf, the made-up bakery the site shows everywhere: in the demo, and as the design in the pictures. */
export type Look = { phone?: boolean; dark?: boolean; built?: boolean };
const BREAD = {
  sourdough: `<ellipse cx="120" cy="92" rx="96" ry="62" fill="#a85a22"/><ellipse cx="120" cy="84" rx="92" ry="54" fill="#c8772f"/><path d="M62 92c10-26 34-40 60-42M92 112c8-28 32-46 62-48M130 122c4-20 20-36 42-42" fill="none" stroke="#ffe3b0" stroke-width="9" stroke-linecap="round"/>`,
  baguette: `<g transform="rotate(-16 120 88)"><rect x="14" y="60" width="212" height="58" rx="29" fill="#b0672a"/><rect x="14" y="56" width="212" height="52" rx="26" fill="#d58c3e"/><path d="M52 96l22-30M92 98l22-32M132 98l22-32M172 96l20-28" stroke="#ffe3b0" stroke-width="9" stroke-linecap="round"/></g>`,
  bagel: `<circle cx="120" cy="90" r="48" fill="none" stroke="#a45c24" stroke-width="46"/><circle cx="120" cy="85" r="48" fill="none" stroke="#cd8136" stroke-width="42"/><g fill="#ffe9c4"><ellipse cx="80" cy="66" rx="6" ry="3.5" transform="rotate(-40 80 66)"/><ellipse cx="104" cy="38" rx="6" ry="3.5"/><ellipse cx="134" cy="44" rx="6" ry="3.5" transform="rotate(35 134 44)"/><ellipse cx="160" cy="66" rx="6" ry="3.5" transform="rotate(70 160 66)"/><ellipse cx="170" cy="94" rx="6" ry="3.5" transform="rotate(20 170 94)"/><ellipse cx="146" cy="122" rx="6" ry="3.5"/><ellipse cx="112" cy="134" rx="6" ry="3.5" transform="rotate(30 112 134)"/><ellipse cx="78" cy="112" rx="6" ry="3.5" transform="rotate(-60 78 112)"/></g>`,
};
export const RYE = `<ellipse cx="120" cy="94" rx="92" ry="58" fill="#4b2a16"/><ellipse cx="120" cy="86" rx="88" ry="51" fill="#6b3f22"/><path d="M58 78h124M50 98h140M78 58h84" stroke="#e9cfa4" stroke-width="7" stroke-linecap="round" opacity=".85"/>`;
const GOODS = [["sourdough", "Country sourdough", "6.40", "Dark crust, slow rise"], ["baguette", "Baguette", "2.80", "Best before noon"], ["bagel", "Sesame bagel", "2.20", "Boiled, then baked"]] as const;
export const PRICES = GOODS.map(g => g[2]);
const FONT = `"Bricolage Grotesque",sans-serif`;

/** The bakery's own styles. `root` is what holds its page, and `pre` goes before every other selector, so that they stay inside it. */
export function css({ phone: p, dark, built }: Look = {}, root = "body", pre = "") {
  const [ground, ink, card] = dark ? ["#24160f", "#ffeccb", "#3a2619"] : ["#ffd84f", "#2a1509", "#fff"], [button, on] = dark ? ["#ffd84f", "#2a1509"] : ["#2a1509", "#fff"];
  return `
${root}{margin:0;font:500 ${p ? 16 : 17}px/1.4 ${FONT};background:${ground};color:${ink};padding:${p ? "20px 18px 28px" : "34px 48px 48px"}}
${pre}*{box-sizing:border-box}
${pre}header{display:flex;justify-content:space-between;align-items:center}
${pre}header b{font-weight:800;font-size:${p ? 24 : 30}px;letter-spacing:-.04em}
${pre}h1{margin:${p ? "26px 0 20px" : "38px 0 34px"};font-weight:800;font-size:${p ? 44 : 84}px;line-height:.94;letter-spacing:-.05em;max-width:${p ? "8em" : "9.5em"};text-wrap:balance;width:fit-content}
${pre}button{font:700 ${p ? 16 : 17}px/1 ${FONT};border:0;border-radius:${built ? "10px" : "99px"};padding:14px 20px;background:${button};color:${on};cursor:pointer}
${pre}section{display:grid;grid-template-columns:${p ? "1fr" : "repeat(3,1fr)"};gap:${p ? 12 : 20}px}
${pre}article{background:${card};border-radius:${p ? 22 : 28}px;padding:${p ? "12px 16px 16px" : "16px 24px 24px"};${p ? "display:grid;grid-template-columns:108px 1fr;column-gap:14px;align-items:center" : ""}}
${pre}article svg{display:block;width:100%;${p ? "grid-row:1/4;height:auto" : "height:190px"}}
${pre}article h2{margin:${p ? "4px 0 0" : "8px 0 2px"};font-weight:750;font-size:${p ? 19 : 24}px;line-height:1.15;letter-spacing:-.03em}
${pre}article p{margin:0;opacity:.72}
${pre}.buy{display:flex;align-items:center;justify-content:space-between;margin-top:${p ? 8 : 18}px}
${pre}.price{font-weight:750;font-size:${p ? 18 : 22}px;letter-spacing:-.02em}`;
}
/** Its page. */
export const body = ({ built }: Look = {}) => `<header><b>Loaf</b><button type="button" id="basket">Basket</button></header><h1 id="title">Baked at five this morning</h1><section>${GOODS.map(([kind, name, price, says], i) => `<article id="p${i}"><svg viewBox="0 0 240 176" aria-hidden="true">${BREAD[kind]}</svg><h2>${name}</h2><p>${says}</p><div class="buy"><span class="price">${built && i === 1 ? "" : price}</span><button type="button" class="add" id="add${i}">Add</button></div></article>`).join("")}</section>`;
const WEB = `@import url("https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&display=swap");`;
export const page = (o: Look = {}) => `<style>${WEB}${css(o)}</style>${body(o)}`;
export const pay = (o: Look = {}) => `<style>${WEB}${css(o)}main{max-width:560px}label{display:block;margin:0 0 14px;font-weight:650}input{display:block;width:100%;margin-top:6px;padding:15px 16px;border:0;border-radius:16px;font:500 17px ${FONT};background:${o.dark ? "#3a2619" : "#fff"};color:inherit}</style><header><b>Loaf</b><button type="button">Basket · 2</button></header><h1>Pick it up warm</h1><main><label>Your name<input value="Noor"></label><label>Collect at<input value="7:30"></label><button type="button" style="width:100%;padding:18px">Pay 9.20 when you collect</button></main>`;
