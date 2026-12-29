/** The website: what it is built from, and a visit with a real mouse and keys, from a phone to an ultra-wide. */
import { afterAll, beforeAll, expect, test } from "bun:test"; import { build, type Out } from "../site/build"; import { BREW, LINKS, SITE } from "../site/links"; import { browser } from "./browser";

let out: Out, page: string, web: ReturnType<typeof Bun.serve>;
beforeAll(async () => { out = await build(); page = String(out.get("index.html")!.body); web = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: r => { const f = out.get(new URL(r.url).pathname.slice(1) || "index.html"); return f ? new Response(f.body, { headers: { "content-type": f.type } }) : new Response("", { status: 404 }); } }); });
afterAll(() => web.stop(true));

test("it loads nothing from anywhere else, and everything it names is there", () => {
  const loads = [...page.matchAll(/(?:\s(?:src|srcset)="|url\()([^")\s]+)|<link rel="(?:icon|preload)" href="([^"]+)"/g)].map(m => m[1] ?? m[2]!).filter(u => !u.startsWith("data:"));
  expect(loads.length).toBeGreaterThan(10); for (const u of loads) expect(out.has(u)).toBe(true);
  // Every file is used, so nothing is left over from before.
  for (const path of out.keys()) if (path !== "index.html" && path !== "_headers") expect(page).toContain(path);
  expect(page.replaceAll(/<a [^>]*>/g, "").replaceAll(SITE, "").match(/https?:\/\/(?!www\.w3\.org)[^\s"<)]+/g)).toBeNull();
});
test("its links lead somewhere", () => {
  for (const [, id] of page.matchAll(/href="#([a-z]+)"/g)) expect(page).toContain(` id="${id}"`);
  for (const link of [LINKS.source, LINKS.build, LINKS.problem, LINKS.download]) expect(page).toContain(`href="${link}"`);
  expect(page).toContain(`<code>${BREW}</code>`); expect(page).not.toContain("undefined"); expect(page).not.toContain("null");
});
test("a link to it shows a picture and leads to its own address", () => {
  expect(page).toContain(`<link rel="canonical" href="${SITE}">`); expect(page).toContain(`<meta property="og:url" content="${SITE}">`);
  const card = page.match(/<meta property="og:image" content="([^"]+)"/)![1]!; expect(card.startsWith(SITE)).toBe(true); expect(out.get(card.slice(SITE.length))!.type).toBe("image/jpeg");
});

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
type B = Awaited<ReturnType<typeof browser>>;
/** Opens the page as this visitor, and hands over what can be done with it. */
async function visit(w: number, h: number, ua: string, touch: number, job: (b: B, at: (s: string) => Promise<void>, says: (s: string) => Promise<string>) => Promise<void>, moves = false) {
  const b = await browser(); try {
    await b.cdp("Emulation.setUserAgentOverride", { userAgent: ua }); if (touch) await b.cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: touch }); await b.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: moves ? "no-preference" : "reduce" }] }); await b.size(w, h); await b.go(`http://127.0.0.1:${web.port}/`);
    // A click that leads away is only written down, so no test fetches the app.
    await b.js(`window.led=[],document.addEventListener("click",e=>{const a=e.target.closest('a[href^="https:"]');if(a){e.preventDefault();led.push(a.href)}}),1`);
    const at = async (s: string) => { const [x, y] = (await b.js(`(r=>[r.left+r.width/2,r.top+r.height/2])(document.querySelector(${JSON.stringify(s)}).getBoundingClientRect())`)) as [number, number]; await b.mouse(x, y); await Bun.sleep(50); };
    expect(await b.js("document.documentElement.scrollWidth-innerWidth")).toBeLessThanOrEqual(0);
    await job(b, at, async s => String(await b.js(`document.querySelector(${JSON.stringify(s)}).innerText.replace(/\\s+/g," ").trim()`))); expect(b.errs).toEqual([]);
  } finally { await b.end(); }
}
const SIZES = [[1440, 900], [1280, 720], [820, 1180], [390, 844], [3440, 1410]] as const;
test("every answer in the demo changes the bakery, fits on the screen and can be taken back", async () => {
  await Promise.all(SIZES.map(([w, h]) => visit(w, h, MAC, 0, async (b, at) => {
    const bakery = () => b.js(`document.querySelector("#try .loaf").innerHTML`), inside = () => b.js(`(r=>r.width>0&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight)(document.querySelector("#pop").getBoundingClientRect())`); let answers = 0;
    for (const what of ["#title", "#add0", "#add1", "#add2", "#p2 svg"]) for (let i = 1, count = 1; i <= count; i++) {
      await b.js(`document.querySelector(${JSON.stringify(what)}).scrollIntoView({block:"center"}),1`); const before = await b.js(`document.querySelector("#try .loaf").innerText+document.querySelector("#add0").style.cssText+document.querySelector("#p2").style.cssText`); await at(what);
      count = Number(await b.js(`document.querySelectorAll(".opts button").length`)); expect(count).toBeGreaterThan(1); expect([w, what, i, await inside()]).toEqual([w, what, i, true]);
      const plain = await bakery(); await at(`.opts button:nth-child(${i})`); await b.until(`document.querySelector("#pop .row")`); expect(await bakery()).not.toBe(plain); expect([w, what, i, await inside()]).toEqual([w, what, i, true]);
      await at("#pop .row button:last-child"); expect(await b.js(`document.querySelector("#pop").hidden`)).toBe(true); expect(await b.js(`document.querySelector("#try .loaf").innerText+document.querySelector("#add0").style.cssText+document.querySelector("#p2").style.cssText`)).toBe(before); answers++;
    }
    expect(answers).toBe(13);
  })));
}, 60_000);
test("the demo works from the keyboard", () => visit(1440, 900, MAC, 0, async (b, _, says) => {
  const focus = () => b.js(`document.activeElement.id||document.activeElement.innerText`), hidden = () => b.js(`document.querySelector("#pop").hidden`);
  await b.key("Tab"); await b.js(`document.querySelector("#title").focus(),1`); await b.key("Enter"); expect(await focus()).toBe("Shorter, on one line"); await b.key("Escape"); expect(await hidden()).toBe(true); expect(await focus()).toBe("title");
  await b.key("Enter"); await b.js(`document.activeElement.click(),1`); await b.until(`document.querySelector("#pop .row")`); expect(await focus()).toBe("Keep it"); await b.js(`document.activeElement.click(),1`); expect(await says("#title")).toBe("Baked at five"); expect(await focus()).toBe("title");
}), 20_000);
test("the list on the left leads to each part and says where you are", () => visit(1440, 900, MAC, 0, async (b, at, says) => {
  for (const [id, name] of [["comment", "Comment on it"], ["mac", "What it puts on your Mac"], ["ask", "Ask for a design"], ["try", "Try it"], ["see", "How it goes"]] as const) {
    await at(`.nav a[href="#${id}"]`); await b.until(`document.querySelector(".nav .on").hash==="#${id}"`); expect(await says(".nav .on")).toBe(name); expect(await b.js(`document.querySelectorAll(".nav [aria-current]").length`)).toBe(1); expect(await b.js(`document.querySelector(".col").getBoundingClientRect().top`)).toBe(0);
  }
}), 20_000);
test("after the download it says what comes next", () => visit(1440, 900, MAC, 0, async (b, at, says) => {
  expect(await b.js(`document.querySelector("#send").offsetParent===null&&document.querySelector("#link").offsetParent===null`)).toBe(true);
  await b.js("scrollTo(0,2000),1"); await at("#get"); expect(await says(".got h1")).toBe("Tackboard is downloading"); await at("#again"); expect(await b.js("led.join()")).toBe(`${LINKS.download},${LINKS.download}`); expect(await b.js(`document.querySelectorAll(".steps li").length`)).toBe(3); expect(await b.js(`document.querySelector("#get").offsetParent===null`)).toBe(true);
  // The top is where the app's first page stands now.
  await at('.nav a[href="#see"]'); await b.until("scrollY<40"); expect(await says(".first .hint b")).toBe("This is what you see first"); expect(await b.js(`document.querySelectorAll("#see").length`)).toBe(1);
}), 20_000);
test("who can't install it here gets it to their Mac instead", async () => {
  const shows = (b: B) => b.js(`["get","send","link"].filter(i=>document.getElementById(i).offsetParent).join()`);
  await Promise.all([
    visit(390, 844, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", 5, async b => { expect(await shows(b)).toBe("send"); }),
    // An iPad says that it is a Mac.
    visit(1180, 820, MAC, 5, async b => { expect(await shows(b)).toBe("send"); }),
    visit(1440, 900, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", 0, async (b, at, says) => { expect(await shows(b)).toBe("link"); await b.js(`navigator.clipboard.writeText=async t=>{window.copied=t},1`); await at("#link"); expect(await says("#link")).toBe("Copied. Open it on your Mac"); expect(await b.js("window.copied")).toBe(`http://127.0.0.1:${web.port}/`); }),
  ]);
}, 20_000);
test("nothing on the left is cut off, however low the window is", async () => {
  await Promise.all(([[1440, 900], [1440, 780], [1280, 720], [1100, 640], [1024, 560], [2560, 1300], [3440, 1410]] as const).map(([w, h]) => visit(w, h, MAC, 0, async (b, at) => {
    const over = `(c=>[...c.querySelectorAll("*")].filter(e=>e.getClientRects().length).reduce((m,e)=>{const r=e.getBoundingClientRect(),k=c.getBoundingClientRect();return Math.max(m,r.bottom-k.bottom,r.right-k.right+20)},0))(document.querySelector(".col"))`;
    expect([w, h, Number(await b.js(over)) <= 0]).toEqual([w, h, true]); await at("#get"); expect([w, h, "after", Number(await b.js(over)) <= 0]).toEqual([w, h, "after", true]);
  })));
}, 30_000);

/** Puts the picture at the top at this second. */
const to = (b: B, t: number) => b.js(`document.querySelector("#scene").getAnimations({subtree:true}).filter(a=>!(a instanceof CSSTransition)).forEach(a=>{a.currentTime=${t * 1000}}),1`), there = (b: B) => b.until(`document.querySelector("#scene").getAnimations({subtree:true}).length>50`);
test("the picture at the top stops, goes on, and leads to each thing that happens in it", () => visit(1440, 900, MAC, 0, async (b, at) => {
  await there(b); const now = () => b.js(`document.querySelector("#scene .claude").getAnimations()[0].currentTime`), step = () => b.js(`document.querySelector(".acts [aria-current]").innerText`); const one = Number(await now()); await b.until(`document.querySelector("#scene .claude").getAnimations()[0].currentTime>${one}`);
  await at("#pause"); expect(await b.js(`document.querySelector("#pause").getAttribute("aria-label")`)).toBe("Play"); const held = await now(); await Bun.sleep(150); expect(await now()).toBe(held);
  for (const [i, name] of ["You ask", "Agents draw", "You point", "They change it"].entries()) { await at(`[data-act="${i}"]`); expect(await step()).toBe(name); }
  await at("#pause"); await b.until(`document.querySelector("#scene .claude").getAnimations()[0].currentTime>10600`); await b.js("scrollTo(0,3000),1"); await b.until(`document.querySelector("#scene .claude").getAnimations()[0].playState==="paused"`);
}, true), 20_000);
test("your pin and the agent's meet where you pointed, and nothing in the picture leaves the page", async () => {
  await Promise.all(SIZES.map(([w, h]) => visit(w, h, MAC, 0, async b => {
    await there(b); await b.js(`document.querySelector("#pause").click(),1`);
    for (let t = 0; t < 17.6; t += .8) { await to(b, t); expect([w, t, Number(await b.js("document.documentElement.scrollWidth-innerWidth")) <= 0]).toEqual([w, t, true]); }
    await to(b, 15.6); for (const s of ["a", "b"]) {
      const [gap, across, inside] = (await b.js(`((y,a,t,s)=>[y.left-a.right,a.top-y.bottom,[y,a,t].every(r=>r.width>0&&r.left>=0&&r.right<=innerWidth)])(...[".you b",".agent b",".talk"].map(q=>document.querySelector(".spot-${s} "+q).getBoundingClientRect()))`)) as [number, number, boolean];
      expect([w, s, gap > 0 && gap < 14, across > 0 && across < 14, inside]).toEqual([w, s, true, true, true]);
    }
    // Neither comment lies on the other.
    expect(await b.js(`((a,b)=>a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top)(...["a","b"].map(s=>document.querySelector(".spot-"+s+" .talk").getBoundingClientRect()))`)).toBe(true);
  }, true)));
}, 40_000);
test("the picture and its buttons fit beside the left side at every width", async () => {
  await Promise.all([[640, 900], [681, 900], [820, 1180], [999, 800], [1000, 700], [1024, 768], [1090, 768], [1091, 768], [1180, 820]].map(([w, h]) => visit(w!, h!, MAC, 0, async b => {
    await there(b); expect([w, await b.js(`(r=>["#scene","#pause",".acts"].filter(q=>{const e=document.querySelector(q).getBoundingClientRect();return e.left<r.left-13||e.right>r.right+13}))(document.querySelector("#try .demo").getBoundingClientRect())`)]).toEqual([w, []]);
    // Each name stays on one line.
    expect(await b.js(`[...document.querySelectorAll("[data-act]")].every(e=>{const r=document.createRange();r.selectNodeContents(e);return r.getBoundingClientRect().height<30})`)).toBe(true);
  }, true)));
}, 30_000);
test("with less motion the picture stands still at its end, and every part is there at once", () => visit(1440, 900, MAC, 0, async b => {
  await there(b); expect(await b.js(`[document.querySelector("#scene .claude").getAnimations()[0].playState,document.querySelector(".acts [aria-current]").innerText,document.querySelectorAll(".waits,.frame").length,getComputedStyle(document.querySelector(".n2")).opacity].join()`)).toBe("paused,They change it,0,1");
}), 20_000);
test("each part comes in once and leaves only what the page has without it", async () => {
  await Promise.all((["try", "ask", "comment", "build", "several", "mac"] as const).map(id => visit(1440, 900, MAC, 0, async b => {
    expect(await b.js(`document.getElementById("${id}").classList.contains("waits")`)).toBe(true); const is = `(e=>[...e.querySelectorAll(":not(.frame)")].map(x=>x.tagName+"."+x.className).join())(document.getElementById("${id}"))`, before = await b.js(is);
    await b.js(`document.documentElement.style.scrollBehavior="auto",document.getElementById("${id}").scrollIntoView(),1`); if (id !== "try" && id !== "mac") await b.until(`document.querySelector("#${id} .frame")`); await b.until(`!document.querySelector("#${id}.waits,#${id} .frame,#${id} .hand,#${id} .ripple,#${id} .sweep")&&${is}===${JSON.stringify(before)}`, 12_000);
    await b.until(`[...document.querySelectorAll("#${id} .say>*,#${id} .film,#${id} .facts")].every(e=>getComputedStyle(e).opacity==="1")`);
  }, true)));
}, 40_000);
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
/** On a phone the app's window is cut into the places that matter. These have to be in one of them: x, y, width and height in the window. */
const MATTERS: Record<string, number[][]> = { ask: [[328, 40, 416, 270], [776, 40, 126, 298], [328, 370, 416, 271]], comment: [[774, 172, 22, 22], [753, 436, 22, 22], [986, 278, 24, 24], [38, 246, 210, 80], [12, 662, 264, 46]], build: [[936, 141, 54, 30], [494, 454, 42, 25], [572, 455, 30, 22], [22, 260, 232, 142], [22, 418, 164, 34]], several: [[464, 449, 76, 35], [20, 200, 248, 155], [22, 362, 245, 150], [22, 520, 244, 34]] };
test("on a phone every line stays inside, what you read about is in the picture, and a finger can hit it", async () => {
  await Promise.all([[320, 568], [360, 740], [375, 667], [390, 664], [430, 932]].map(([w, h]) => visit(w!, h!, IPHONE, 5, async b => {
    expect([w, await b.js(`[...document.querySelectorAll(".col *,.hint *,.say *,.facts *,.end *,.foot *,.acts [data-act]")].filter(e=>e.offsetWidth&&e.getBoundingClientRect().right>innerWidth-17).map(e=>e.className+" "+e.textContent.slice(0,30))`)]).toEqual([w, []]);
    expect([w, await b.js(`[...document.querySelectorAll(".col a,.col button,.acts button,.end button,.foot a")].filter(e=>e.offsetWidth&&e.getBoundingClientRect().height<44).map(e=>e.textContent)`)]).toEqual([w, []]);
    expect(await b.js(`document.querySelector("#try .hint").getBoundingClientRect().bottom<document.querySelector("#try .demo").getBoundingClientRect().top`)).toBe(true);
    expect([w, await b.js(`(m=>Object.entries(m).flatMap(([id,l])=>l.filter(([x,y,W,H])=>![...document.querySelectorAll("#"+id+" .clip")].some(c=>{const s=getComputedStyle(c),v=k=>+s.getPropertyValue("--"+k),f=c.querySelector(".film").getBoundingClientRect(),r=c.getBoundingClientRect(),z=f.width/1040;return x>=v("x")&&y>=v("y")&&x+W<=v("x")+v("w")&&y+H<=v("y")+v("h")&&f.left+x*z>=r.left-1&&f.left+(x+W)*z<=r.right+1&&f.top+y*z>=r.top-1&&f.top+(y+H)*z<=r.bottom+1})).map(r=>id+" "+r)))(${JSON.stringify(MATTERS)})`)]).toEqual([w, []]);
  })));
}, 30_000);
test("on a phone every place in the window moves, and nothing is left over", async () => {
  await Promise.all(Object.entries(MATTERS).map(([id]) => visit(390, 780, IPHONE, 5, async b => {
    const n = Number(await b.js(`document.querySelectorAll("#${id} .clip").length`)); await b.js(`document.documentElement.style.scrollBehavior="auto",document.getElementById("${id}").scrollIntoView(),1`);
    await b.until(`[...document.querySelectorAll("#${id} .clip")].filter(c=>c.querySelector(".frame")).length===${n}`); await b.until(`!document.querySelector("#${id}.waits,#${id}.waits-more,#${id} .frame,#${id} .hand,#${id} .ripple,#${id} .sweep,#${id} .ground")`, 12_000);
  }, true)));
}, 40_000);
test("the words of a part are there before its pictures", () => visit(390, 780, IPHONE, 5, async b => {
  await b.js(`Image.prototype.decode=()=>new Promise(()=>{}),document.documentElement.style.scrollBehavior="auto",document.getElementById("comment").scrollIntoView(),1`);
  await b.until(`getComputedStyle(document.querySelector("#comment h2")).opacity==="1"&&document.querySelector("#comment.waits-more")`, 1500); await b.until(`getComputedStyle(document.querySelector("#comment .crop")).opacity==="1"`);
}, true), 20_000);
test("the button is there once more at the end, but not where the one at the top stays", async () => {
  await Promise.all([
    visit(1440, 900, MAC, 0, async b => { expect(await b.js(`document.querySelector(".end").offsetParent===null`)).toBe(true); }),
    visit(820, 1180, MAC, 0, async (b, at, says) => { await b.js(`document.documentElement.style.scrollBehavior="auto",document.querySelector(".end").scrollIntoView({block:"center"}),1`); await at('.end [data-do="get"]'); expect(await b.js("led.join()")).toBe(LINKS.download); expect(await says(".got h1")).toBe("Tackboard is downloading"); await b.until("scrollY===0"); }),
    visit(390, 844, IPHONE, 5, async (b, at) => { await b.js(`navigator.share=async x=>{window.shared=x.url},document.documentElement.style.scrollBehavior="auto",document.querySelector(".end").scrollIntoView({block:"center"}),1`); await at('.end [data-do="send"]'); expect(await b.js("window.shared")).toBe(`http://127.0.0.1:${web.port}/`); }),
  ]);
}, 20_000);
test("a browser that was here once only comes back over https", () => { expect(String(out.get("_headers")!.body)).toContain("Strict-Transport-Security: max-age=31536000"); });
test("on a phone the answers open where you can see them, and don't cover what you tapped", async () => {
  await Promise.all([[320, 568], [390, 664], [430, 932]].map(([w, h]) => visit(w!, h!, IPHONE, 5, async (b, at) => {
    for (const what of ["#title", "#add0", "#add1", "#add2", "#p2 svg"]) for (const edge of ["end", "start", "center"]) {
      const top = () => b.js(`document.querySelector("#try .demo").getBoundingClientRect().top+scrollY`), was = await (async () => { await b.js(`document.querySelector(${JSON.stringify(what)}).scrollIntoView({block:"${edge}"}),1`); return top(); })(); await at(what);
      const seen = () => b.js(`((p,e)=>[p.top>=0,p.bottom<=innerHeight-89,p.bottom<=e.top||p.top>=e.bottom].join())(document.querySelector("#pop").getBoundingClientRect(),document.querySelector(${JSON.stringify(what === "#p2 svg" ? "#p2" : what)}).getBoundingClientRect())`);
      expect([w, what, edge, await seen(), await top()]).toEqual([w, what, edge, "true,true,true", was]); await at(".opts button:nth-child(1)"); await b.until(`document.querySelector("#pop .row")`); expect([w, what, edge, String(await seen()).slice(0, 9), await top()]).toEqual([w, what, edge, "true,true", was]); await at("#pop .row button:last-child");
    }
  })));
}, 60_000);
