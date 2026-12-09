// Runs the kova mod's logic under Node, with stand-ins for Herdr (herdr.mjs, gpui.mjs),
// against real Kova exports and real PDFKit drawing:
//   node test/run.mjs
// Needs macOS and Kova. Takes about 25 seconds. It does not test how Herdr draws the pane:
// for that, open a deck with kp and look.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kova-test-")));
const appHome = `${tmp}/home`;
for (const mod of ["kova", "kova-slots"]) fs.cpSync(`${here}/../mods/${mod}`, `${appHome}/mods/${mod}`, { recursive: true });
fs.mkdirSync(`${tmp}/deck`);
process.env.KOVA_TEST_HOME = appHome;

// The mod's imports point at Herdr's modules: aim them at the stand-ins.
const url = (file) => pathToFileURL(file).href;
const source = fs.readFileSync(`${appHome}/mods/kova/main.js`, "utf8")
  .replace(/from "gpui-(kit|base)"/g, `from ${JSON.stringify(url(`${here}/gpui.mjs`))}`)
  .replace('from "herdr"', `from ${JSON.stringify(url(`${here}/herdr.mjs`))}`);
fs.writeFileSync(`${tmp}/kova.mjs`, source);
const { state } = await import(url(`${here}/herdr.mjs`));
const { drawn } = await import(url(`${here}/gpui.mjs`));
const { default: Kova, problemsOf } = await import(url(`${tmp}/kova.mjs`));

const deck = `${tmp}/deck/deck.md`;
const slides = (third, extra = "") =>
  `# Hello Kova\n\nA first slide.\n\n---\n\n## Second slide\n\n- one\n- two\n${extra}\n---\n\n## Third slide\n\n${third}\n`;
fs.writeFileSync(deck, slides("Original text."));

let failed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cx = {
  focus_handle: () => ({ focus() {} }),
  spawn: (fn) => { fn(cx); },
  notify() {},
  sleep,
  timer: { every() {} },
  stop_propagation() {},
};
const ok = (name, cond, detail = "") => {
  if (!cond) failed++;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${detail ? `  [${detail}]` : ""}`);
};
// Waits for the export counter to pass `was` and the work to end.
async function settled(k, was) {
  for (let i = 0; i < 400; i++) { if (!k.busy && k.gen > was) return; await sleep(50); }
  throw new Error("timed out waiting for an export");
}
// Waits for slide `n` to be the one in the front slot.
async function fronted(k, n) {
  for (let i = 0; i < 100; i++) { if (k.showing && k.layers[k.front]?.n === n) return true; await sleep(50); }
  return false;
}
// The front slot's file holds exactly the picture drawn for the page the pane says it shows.
const shows = (k) => {
  const front = k.layers[k.front];
  if (!k.showing || !front || front.n !== k.page) return false;
  const slot = fs.readFileSync(`${appHome}/${front.rel}`);
  return slot.equals(fs.readFileSync(`${k.dir}/g${k.good.gen}-p${k.page}.png`));
};
const cache = (k) => fs.readdirSync(k.dir).sort().join(" ");
const everDrawn = new Set();
const render = (k) => {
  drawn.images.length = 0;
  drawn.text.length = 0;
  k.box = { width: 900, height: 600 };
  k.render(cx);
  for (const p of drawn.images) everDrawn.add(p);
};

state.props = { file: deck };
const k = new Kova();
let t0 = Date.now();
k.init({}, cx);
await settled(k, 0);
ok("first export shows slide 1 of 3", k.good?.pages === 3 && k.page === 1 && shows(k), `${Date.now() - t0} ms`);
render(k);
ok("render draws the slot and the counter", drawn.images.includes(k.layers[k.front].rel) && drawn.text.includes("1 / 3") && drawn.text.includes("follow on"));

let g = k.gen;
t0 = Date.now();
fs.writeFileSync(deck, slides("Edited text on slide three."));
await settled(k, g);
ok("a save jumps to the edited slide", k.page === 3 && shows(k), `${Date.now() - t0} ms after the save`);
render(k);
await sleep(300);
ok("older exports are swept from the cache", cache(k) === `g${k.gen}-p3.png g${k.gen}.pdf`, cache(k));

k.go(1, cx);
ok("turning to slide 1 shows it", (await fronted(k, 1)) && shows(k));
render(k);
k.onKey({ keystroke: "right" }, cx);
ok("the right arrow goes to slide 2", (await fronted(k, 2)) && shows(k));
k.go(1, cx);
ok("turning back to a drawn slide shows it again", (await fronted(k, 1)) && shows(k));
k.go(99, cx);
ok("a page past the end stops at the last", (await fronted(k, 3)) && k.page === 3 && shows(k));
render(k);

k.onKey({ keystroke: "f" }, cx);
g = k.gen;
fs.writeFileSync(deck, slides("Edited text on slide three.", "- three\n"));
await settled(k, g);
ok("follow off: an edit to slide 2 leaves slide 3 showing", k.follow === false && k.page === 3 && shows(k));
k.onKey({ keystroke: "f" }, cx);

g = k.gen;
fs.writeFileSync(deck, slides("![missing](nope.png)\n\nStill here.", "- three\n"));
await settled(k, g);
const p = k.problems[0];
ok("a deck with an error still shows, with Kova's message", k.problems.length === 1 && p.kind === "error" && p.line > 0 && k.page === 3 && shows(k), JSON.stringify(p));
render(k);
ok("render lists the problem under the slide", drawn.text.some((s) => s.includes("media file not found")) && drawn.text.some((s) => /^line \d+ · error$/.test(s)));

g = k.gen;
fs.writeFileSync(deck, slides("Fixed again.", "- three\n"));
await settled(k, g);
ok("fixing the deck clears the problems", k.problems.length === 0 && k.error === null && shows(k));

state.waiting?.("go:2");
ok("the kova.go:2 command turns to slide 2", (await fronted(k, 2)) && shows(k));
render(k);
ok("every picture ever drawn came from this pane's two slots", everDrawn.size === 2 && [...everDrawn].every((p) => /^mods\/kova-slots\/s0[ab]\.png$/.test(p)), [...everDrawn].join(" "));

k.open(`${tmp}/deck/none.md`, cx);
for (let i = 0; i < 100 && k.busy; i++) await sleep(50);
render(k);
ok("a missing deck says so and shows no slide", k.error === "No such file" && !k.showing && drawn.text.includes("No such file"));

// A second pane, opened with no deck: its own slot, the empty state, then the file picker.
state.props = {};
const k2 = new Kova();
k2.init({}, cx);
render(k2);
ok("a pane with no deck offers the picker", k2.slot === 1 && drawn.images.length === 0 && drawn.text.includes("Choose a deck…"));
state.pick = [deck];
k2.pick(cx);
await settled(k2, 0);
ok("the picked deck shows in the second pane's own slot", shows(k2) && k2.layers[k2.front].rel.startsWith("mods/kova-slots/s1"));

ok("problemsOf reads errors and warnings",
  JSON.stringify(problemsOf("a.md:8: error: x y\nb:c.md:12: warning: z\n1 error(s), 1 warning(s)")) ===
    '[{"line":8,"kind":"error","text":"x y"},{"line":12,"kind":"warning","text":"z"}]');

await k.close();
await k2.close();
const left = fs.readdirSync(`${appHome}/mods/kova-slots`).filter((f) => f.endsWith(".png"));
ok("closing the panes removes their caches and slot pictures", !fs.existsSync(k.dir) && !fs.existsSync(k2.dir) && left.length === 0, left.join(" "));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
