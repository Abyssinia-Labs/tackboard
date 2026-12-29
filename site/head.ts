/** Runs before the page is drawn, so that nothing jumps: which computer this is, and how large the demo stands. */
const root = document.documentElement, ua = navigator.userAgent, mac = ua.includes("Mac OS X");
// An iPad says that it is a Mac, but a Mac has no touch screen.
root.dataset.on = /iPhone|iPad|Android/.test(ua) || (mac && navigator.maxTouchPoints > 1) ? "phone" : mac ? "mac" : "other";
/** The bakery is drawn 1180 wide and about 710 high, and shrinks or grows until it fits beside the left side. */
const fit = () => {
  const w = innerWidth, h = innerHeight, big = w >= 2200 && h >= 1100, room = w < 1000 ? w - 80 : big ? Math.min(1960, w - 680 - 120) : Math.min(1680, w - 416) - 80, tall = big ? h - 264 : h - 178;
  // The picture is about as large as the bakery. A low window may cut it below, but never at the side. On a phone it is another one, 700 wide.
  root.style.setProperty("--s", String(w < 640 ? ((w - 36) / 700).toFixed(3) : Math.min(room / 1180, w < 1000 ? 9 : Math.max(.5, (tall - 14) / 716), 1.6).toFixed(3)));
  root.style.setProperty("--z", String(w < 640 ? .92 : Math.max(.55, Math.min(room / 1180, w < 1000 ? 9 : tall / 710, 1.6)).toFixed(3)));
};
fit(); addEventListener("resize", fit);
export {};
