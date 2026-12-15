// Records the in-app tutorial video by driving the local demo workspace in
// headless Chrome, then encodes it with Chrome's own MediaRecorder (no ffmpeg).
//
//   npx supabase start && npm run dev      (in other terminals)
//   npm run seed:demo
//   npm run record:tutorial
//
// Output: public/tutorial/quoteflow-tutorial.mp4 and poster.jpg
// Re-run `npm run seed:demo` before each recording so it starts from the same data.
// Uses demo data only. Requires Google Chrome (set CHROME_PATH to override).
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

const APP = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")) {
  console.error("Refusing to record: NEXT_PUBLIC_SUPABASE_URL is not local.");
  process.exit(2);
}
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const OUT = join(process.cwd(), "public", "tutorial");
const W = 1280, H = 720, PORT = 9351;
const work = mkdtempSync(join(tmpdir(), "qf-tutorial-"));
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(work, "profile")}`, `--window-size=${W},${H}`, "--hide-scrollbars", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--autoplay-policy=no-user-gesture-required", "about:blank"], { stdio: "ignore" });
let target;
for (let i = 0; i < 60 && !target; i++) { await sleep(250); try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === "page"); } catch {} }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0; const pending = new Map(); const frames = []; let recording = false; let t0 = 0;
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id) return pending.get(d.id)?.(d);
  if (d.method === "Page.screencastFrame") {
    send("Page.screencastFrameAck", { sessionId: d.params.sessionId });
    if (recording) { const file = `f${String(frames.length).padStart(5, "0")}.jpg`; writeFileSync(join(work, file), Buffer.from(d.params.data, "base64")); frames.push({ t: Date.now() - t0, file }); }
  }
};
const send = (method, params = {}) => new Promise((r) => { pending.set(++seq, r); ws.send(JSON.stringify({ id: seq, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "eval failed"); return r.result?.result?.value; };
await send("Page.enable"); await send("Runtime.enable");
await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });

// Caption bar + pointer drawn inside the page, restored after every navigation.
await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
  const install = () => {
    if (document.getElementById("qf-tut")) return;
    const root = document.createElement("div"); root.id = "qf-tut";
    root.innerHTML = '<style>#qf-tut-cap{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);max-width:880px;z-index:2147483646;background:rgba(15,23,42,.94);color:#fff;font:500 21px/1.35 system-ui,-apple-system,sans-serif;padding:13px 22px;border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.28);text-align:center;transition:opacity .25s}#qf-tut-cap b{color:#93c5fd;font-weight:600;margin-right:8px}#qf-tut-ptr{position:fixed;z-index:2147483647;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(37,99,235,.35);border:2px solid #2563eb;pointer-events:none;transition:left .55s cubic-bezier(.3,.7,.3,1),top .55s cubic-bezier(.3,.7,.3,1),transform .15s}#qf-tut-ptr.down{transform:scale(.6);background:rgba(37,99,235,.7)}nextjs-portal{display:none!important}</style><div id="qf-tut-cap"></div><div id="qf-tut-ptr"></div>';
    document.documentElement.appendChild(root);
    const s = JSON.parse(sessionStorage.getItem("qf-tut") || "{}");
    window.__qfCap(s.cap || ""); const p = document.getElementById("qf-tut-ptr"); p.style.left = (s.x ?? 640) + "px"; p.style.top = (s.y ?? 360) + "px";
  };
  const save = (o) => sessionStorage.setItem("qf-tut", JSON.stringify({ ...JSON.parse(sessionStorage.getItem("qf-tut") || "{}"), ...o }));
  window.__qfCap = (html) => { const c = document.getElementById("qf-tut-cap"); if (c) { c.innerHTML = html; c.style.opacity = html ? 1 : 0; } save({ cap: html }); };
  window.__qfPtr = (x, y) => { const p = document.getElementById("qf-tut-ptr"); if (p) { p.style.left = x + "px"; p.style.top = y + "px"; } save({ x, y }); };
  window.__qfDown = (on) => document.getElementById("qf-tut-ptr")?.classList.toggle("down", on);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install); else install();
  new MutationObserver(install).observe(document.documentElement, { childList: true });
})()` });

// ---- driver helpers ------------------------------------------------------------
const go = async (path, wait = 1800) => { await send("Page.navigate", { url: path.startsWith("http") ? path : APP + path }); await sleep(wait); };
const caption = async (text, hold = 0) => { await ev(`window.__qfCap(${JSON.stringify(text)})`); await sleep(hold); };
const locate = (sel, nth = 0) => ev(`(() => { const sel = ${JSON.stringify(sel)}; let els;
  if (sel.startsWith("text=")) { const t = sel.slice(5); els = [...document.querySelectorAll("button, a, [role=menuitem]")].filter(e => e.innerText && e.innerText.trim().replace(/\\s+/g, " ").includes(t)); }
  else els = [...document.querySelectorAll(sel)];
  els = els.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  const e = els[${nth}]; if (!e) return null; e.scrollIntoView({ block: "center", behavior: "instant" }); const r = e.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
const click = async (sel, nth = 0, after = 700) => {
  const p = await locate(sel, nth); if (!p) throw new Error("tutorial: element not found: " + sel);
  await ev(`window.__qfPtr(${p.x}, ${p.y})`); await sleep(650);
  await ev("window.__qfDown(true)");
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p.x, y: p.y, button: "left", clickCount: 1 });
  await sleep(140); await ev("window.__qfDown?.(false)").catch(() => {}); await sleep(after);
};
const type = async (sel, text, nth = 0) => {
  await click(sel, nth, 150);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "a", code: "KeyA", modifiers: 4, commands: ["selectAll"] }); await send("Input.dispatchKeyEvent", { type: "keyUp", key: "a", code: "KeyA", modifiers: 4 });
  for (const ch of text) { await send("Input.insertText", { text: ch }); await sleep(38); }
  await sleep(250);
};
const scrollTo = (y) => ev(`window.scrollTo({ top: ${y}, behavior: "smooth" })`).then(() => sleep(700));

// ---- sign in off-camera ---------------------------------------------------------
await go("/login", 2000);
await ev(`(() => { const set = (s, v) => { const e = document.querySelector(s); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); }; set("input[type=email]", "demo@quoteflow.local"); set("input[type=password]", "demo-password-123"); document.querySelector("button[type=submit]").click(); })()`);
await sleep(3500);
if (!(await ev("location.pathname")).startsWith("/dashboard")) throw new Error("Could not sign in as the demo user. Run `npm run seed:demo` first.");
await caption("This is your dashboard: quotes sent, their value, and how many were accepted.", 0);

// ---- record -----------------------------------------------------------------------
await send("Page.startScreencast", { format: "jpeg", quality: 82, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
recording = true; t0 = Date.now();
await sleep(4200);

await caption("Start by adding the customer you are quoting for.", 600);
await click('nav a[href="/customers"]', 0, 1500);
await click('a[href="/customers/new"]', 0, 1600);
await type("input[name=name]", "Alex Morgan");
await type("input[name=email]", "alex.morgan@example.com");
await type("input[name=phone]", "(512) 555-0170");
await caption("Only the name is required. Save the customer.", 900);
await click("main button[type=submit]", 0, 2600);

await caption("From the customer page, create a new quote.", 900);
await click("text=New quote", 0, 2600);
await type("input[name=title]", "Kitchen plumbing upgrade");
await caption("Add a line for each part of the job: description, quantity and price.", 600);
await type('[name="items.0.description"]', "Replace sink and tap, supplied and fitted");
await type('[name="items.0.quantity"]', "1");
await type('[name="items.0.unitPrice"]', "640");
await click("text=Add line item", 0, 500);
await type('[name="items.1.description"]', "Labour");
await type('[name="items.1.quantity"]', "4");
await type('[name="items.1.unit"]', "hr");
await type('[name="items.1.unitPrice"]', "95");
await scrollTo(0);
await caption("The total updates as you type, including tax. Save it as a draft.", 2600);
await click("main button[type=submit]", 0, 3000);
const quoteId = (await ev("location.pathname")).split("/").pop();

await caption("Check the draft. You can still edit it, or download the PDF. When it is ready, send it.", 3200);
await click("text=Send", 0, 1200);
await caption("Sending creates a private link for your customer. After this the quote is locked.", 2600);
await click("text=Send quote", 0, 2800);
await caption("Copy the link and share it by text or email. With email set up, GetQuoteFlow sends it for you.", 1200);
await click("text=Copy link", 0, 1600);
await click("text=Done", 0, 2200);

// The customer's view (same link the dialog showed).
const token = createHmac("sha256", process.env.QUOTE_TOKEN_SECRET).update(`quote-link:v1:${quoteId}`).digest("base64url");
await caption("This is what your customer sees when they open the link. No account needed.", 0);
await go(`/q/${token}`, 3600);
await scrollTo(260); await sleep(1400);
await caption("They can download the PDF, then accept or decline with one tap.", 900);
await ev(`document.querySelector("article form")?.scrollIntoView({ block: "center", behavior: "smooth" })`); await sleep(1500);
await click("text=Accept quote", 0, 3200);
await scrollTo(0);
await caption("Their answer is recorded with their name and the time.", 2800);

await caption("Back in GetQuoteFlow, the quote shows as accepted, with a full history.", 0);
await go(`/quotes/${quoteId}`, 3800);
await caption("The Quotes list tracks every quote. Filter by status to see what is still waiting.", 600);
await click('nav a[href="/quotes"]', 0, 2200);
await click("text=Sent", 0, 2200);
await click("text=All", 0, 1500);

await caption("Your dashboard updates automatically: quoted, pending and accepted value, and conversion rate.", 0);
await click('nav a[href="/dashboard"]', 0, 4200);

await caption("In Settings, add your logo and business details, and set quote numbering and default terms.", 0);
await click('nav a[href="/settings"]', 0, 3200);
await ev(`document.getElementById("quote-settings")?.scrollIntoView({ block: "start", behavior: "smooth" })`); await sleep(1200);
await caption("Automatic reminders follow up with customers who have not answered. You can also add teammates here.", 3600);
await ev(`document.getElementById("team")?.scrollIntoView({ block: "center", behavior: "smooth" })`); await sleep(2600);
await caption("That is the whole flow: customer, quote, send, accept. Open Help any time to watch this again.", 4200);

recording = false; await send("Page.stopScreencast");
const duration = Date.now() - t0;
console.log(`Captured ${frames.length} frames over ${(duration / 1000).toFixed(1)}s. Encoding (takes the same time again)…`);

// ---- encode with MediaRecorder --------------------------------------------------------
writeFileSync(join(work, "manifest.json"), JSON.stringify({ frames, duration, W, H }));
writeFileSync(join(work, "index.html"), `<!doctype html><canvas id="c" width="${W}" height="${H}"></canvas><script>
(async () => {
  const m = await (await fetch("manifest.json")).json();
  const ctx = document.getElementById("c").getContext("2d");
  const bitmaps = []; for (const f of m.frames) bitmaps.push(await createImageBitmap(await (await fetch(f.file)).blob()));
  const card = (title, sub) => { ctx.fillStyle = "#0f172a"; ctx.fillRect(0, 0, m.W, m.H); ctx.fillStyle = "#2563eb"; ctx.beginPath(); ctx.roundRect(m.W / 2 - 34, 210, 68, 68, 16); ctx.fill(); ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.font = "700 36px system-ui"; ctx.fillText("Q", m.W / 2, 257); ctx.font = "600 46px system-ui"; ctx.fillText(title, m.W / 2, 350); ctx.fillStyle = "#94a3b8"; ctx.font = "400 24px system-ui"; ctx.fillText(sub, m.W / 2, 396); };
  card("How to use GetQuoteFlow", "From first customer to accepted quote in about two minutes");
  const stream = document.getElementById("c").captureStream(30);
  const record = (mime, name) => { if (!MediaRecorder.isTypeSupported(mime)) return Promise.resolve(name + ": unsupported"); const chunks = []; const r = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 1100000 }); r.ondataavailable = (e) => e.data.size && chunks.push(e.data); const done = new Promise((res) => (r.onstop = async () => { const blob = new Blob(chunks, { type: mime.split(";")[0] }); await fetch("/upload/" + name, { method: "POST", body: blob }); res(name + ": " + blob.size); })); r.start(1000); return { r, done }; };
  const recs = [record('video/mp4;codecs="avc1.640028"', "quoteflow-tutorial.mp4")].filter((x) => x.r);
  const INTRO = 3000, OUTRO = 2500; const start = performance.now(); let i = -1, posterDone = false;
  await new Promise((resolve) => { const tick = () => { const t = performance.now() - start;
      if (t < INTRO) { card("How to use GetQuoteFlow", "From first customer to accepted quote in about two minutes"); }
      else if (t < INTRO + m.duration) { const vt = t - INTRO; let j = i; while (j + 1 < m.frames.length && m.frames[j + 1].t <= vt) j++; if (j < 0) j = 0; if (j !== i) { i = j; } ctx.drawImage(bitmaps[i], 0, 0, m.W, m.H);
        if (!posterDone && vt > 1500) { posterDone = true; document.getElementById("c").toBlob((b) => fetch("/upload/poster.jpg", { method: "POST", body: b }), "image/jpeg", 0.86); } }
      else if (t < INTRO + m.duration + OUTRO) { card("You are ready to send your first quote", "Open Help in the sidebar to watch this again"); }
      else return resolve();
      // Touch a pixel so the stream always emits frames at a steady rate.
      ctx.fillStyle = (Math.floor(t / 33) % 2) ? "rgba(15,23,42,0.012)" : "rgba(15,23,42,0.006)"; ctx.fillRect(0, 0, 2, 2);
      setTimeout(tick, 33); }; tick(); });
  for (const x of recs) x.r.stop();
  window.__result = (await Promise.all(recs.map((x) => x.done))).join(", ");
})().catch((e) => (window.__result = "ERROR " + e.message));
</script>`);
const server = createServer(async (req, res) => {
  if (req.method === "POST" && req.url.startsWith("/upload/")) { const chunks = []; for await (const c of req) chunks.push(c); writeFileSync(join(OUT, req.url.slice(8).replace(/[^a-z0-9.\-]/gi, "")), Buffer.concat(chunks)); res.end("ok"); return; }
  try { const { readFileSync } = await import("node:fs"); const name = (req.url === "/" ? "index.html" : req.url.slice(1)).replace(/[^a-z0-9.\-]/gi, ""); res.setHeader("Content-Type", name.endsWith(".html") ? "text/html" : name.endsWith(".json") ? "application/json" : "image/jpeg"); res.end(readFileSync(join(work, name))); } catch { res.statusCode = 404; res.end(); }
}).listen(9352, "127.0.0.1");
await go("http://127.0.0.1:9352/", 1000);
let result; for (let i = 0; i < 600 && !result; i++) { await sleep(1000); result = await ev("window.__result").catch(() => null); }
console.log("Encoded:", result ?? "timed out");
await sleep(500);
server.close(); ws.close(); chrome.kill(); rmSync(work, { recursive: true, force: true });
process.exit(result && !String(result).startsWith("ERROR") ? 0 : 1);
