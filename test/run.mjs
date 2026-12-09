// Runs the kova mod's logic under Node, with stand-ins for Herdr (herdr.mjs, gpui.mjs),
// against real Kova exports and real PDFKit drawing:
//   node test/run.mjs
// Needs macOS and Kova. Takes about 20 seconds. It does not test how Herdr draws the pane:
// for that, open a deck with kp and look.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kova-test-")));
const appHome = `${tmp}/home`;
fs.cpSync(`${here}/../mods/kova`, `${appHome}/mods/kova`, { recursive: true });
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
const cx = {
  focus_handle: () => ({ focus() {} }),
  spawn: (fn) => { fn(cx); },
  notify() {},
  timer: { every() {} },
  stop_propagation() {},
};
const ok = (name, cond, detail = "") => {
  if (!cond) failed++;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${detail ? `  [${detail}]` : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Waits for the export counter to pass `was` and the work to end.
async function settled(k, was) {
  for (let i = 0; i < 400; i++) { if (!k.busy && k.gen > was) return; await sleep(50); }
  throw new Error("timed out waiting for an export");
}
const onDisk = (k) => fs.existsSync(`${appHome}/${k.src}`);
const cache = (k) => fs.readdirSync(k.dir).sort().join(" ");
const render = (k) => { drawn.images.length = 0; drawn.text.length = 0; k.box = { width: 900, height: 600 }; k.render(cx); };

state.props = { file: deck };
const k = new Kova();
let t0 = Date.now();
k.init({}, cx);
await settled(k, 0);
ok("first export shows slide 1 of 3", k.good?.pages === 3 && k.page === 1 && onDisk(k), `${Date.now() - t0} ms`);
render(k);
ok("render draws that picture and the counter", drawn.images[0] === k.src && drawn.text.includes("1 / 3") && drawn.text.includes("follow on"));

let g = k.gen;
t0 = Date.now();
fs.writeFileSync(deck, slides("Edited text on slide three."));
await settled(k, g);
ok("a save jumps to the edited slide", k.page === 3 && k.src.endsWith(`g${k.gen}-p3.png`) && onDisk(k), `${Date.now() - t0} ms after the save`);
await sleep(300);
ok("older exports are swept from the cache", cache(k) === `g${k.gen}-p3.png g${k.gen}.pdf`, cache(k));

k.go(1, cx);
await sleep(700);
ok("turning to slide 1 draws it", k.page === 1 && k.src.endsWith("-p1.png") && onDisk(k));
k.onKey({ keystroke: "right" }, cx);
await sleep(700);
ok("the right arrow goes to slide 2", k.page === 2 && k.src.endsWith("-p2.png") && onDisk(k));
k.go(99, cx);
await sleep(700);
ok("a page past the end stops at the last", k.page === 3);

k.onKey({ keystroke: "f" }, cx);
g = k.gen;
fs.writeFileSync(deck, slides("Edited text on slide three.", "- three\n"));
await settled(k, g);
ok("follow off: an edit to slide 2 leaves slide 3 showing", k.follow === false && k.page === 3 && k.src.endsWith(`g${k.gen}-p3.png`));
k.onKey({ keystroke: "f" }, cx);

g = k.gen;
fs.writeFileSync(deck, slides("![missing](nope.png)\n\nStill here.", "- three\n"));
await settled(k, g);
const p = k.problems[0];
ok("a deck with an error still shows, with Kova's message", k.problems.length === 1 && p.kind === "error" && p.line > 0 && k.page === 3 && onDisk(k), JSON.stringify(p));
render(k);
ok("render lists the problem under the slide", drawn.text.some((s) => s.includes("media file not found")) && drawn.text.some((s) => /^line \d+ · error$/.test(s)));

g = k.gen;
fs.writeFileSync(deck, slides("Fixed again.", "- three\n"));
await settled(k, g);
ok("fixing the deck clears the problems", k.problems.length === 0 && k.error === null);

state.waiting?.("go:2");
await sleep(700);
ok("the kova.go:2 command turns to slide 2", k.page === 2);

k.open(`${tmp}/deck/none.md`, cx);
for (let i = 0; i < 100 && k.busy; i++) await sleep(50);
render(k);
ok("a missing deck says so and shows nothing", k.error === "No such file" && k.src === null && drawn.images.length === 0 && drawn.text.includes("No such file"));

ok("problemsOf reads errors and warnings",
  JSON.stringify(problemsOf("a.md:8: error: x y\nb:c.md:12: warning: z\n1 error(s), 1 warning(s)")) ===
    '[{"line":8,"kind":"error","text":"x y"},{"line":12,"kind":"warning","text":"z"}]');

await k.close();
ok("closing the pane removes its cache", !fs.existsSync(k.dir));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
