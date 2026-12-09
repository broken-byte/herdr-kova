// kova: a Kova deck (props().file, a Markdown file) as slides in a pane, redrawn every time the
// file is saved, so you can edit the Markdown in one pane and watch the deck in another.
//
// Kova (https://github.com/KovaMD/Kova) draws its slides as a web page, and a mod has no web
// view, so the pane shows pictures of the slides:
//   1. `kova --export pdf <deck> <cache>/g<n>.pdf --paper slide` (Kova's own renderer, about 1.4 s),
//   2. page.jxa draws one page of that PDF to a PNG with PDFKit (about 0.2 s),
//   3. the PNG is copied into one of this pane's two picture slots and image() shows it.
//
// Picture slots: Herdr keeps every picture path it has ever shown in memory, so a new file
// name per save would grow by megabytes each time. Each pane instead owns two fixed files,
// mods/kova-slots/s<slot>a.png and s<slot>b.png. Herdr redraws a rewritten file under mods/,
// but only outside hidden folders, and writing inside this mod's own folder would reload it:
// hence the second mod folder, which draws nothing. Both slots stay drawn (the back one as a
// transparent pixel) so a rewrite loads at once; a new picture goes to the back slot and the
// two swap SWAP_MS later, when Herdr has read it. (Technique from gwanwoo11/herdr-docview.)
// The exports and their pages wait in this pane's cache, mods/kova/.cache/s<slot>/, which is
// hidden and never shown, so turning back to a slide already drawn is a copy, not a redraw.
//
// Following: page.jxa also returns a signature of the text on every page. After a save, the
// first page whose text changed is the one shown, so the pane follows the slide being edited
// (header: follow on/off, key f). A change with no text in it (a colour, a picture) stays put.
//
// Problems: the export first runs with Kova's --check, which names the lines that are wrong and
// refuses a deck with errors. Such a deck is exported again without the check, so its slides
// still show, with Kova's messages listed under them. If no export works, the last good slides stay.
//
// Opened with: herdr-app do pane.split '{"direction":"down","mod":"kova","props":{"file":"/abs/deck.md"}}'
// (kova-preview, short name kp, opens it under a Markdown editor), or with no file from the
// command palette ("Kova slides"): the empty pane has a button for the file picker and takes
// a dropped file.
// Commands: kova.next, kova.prev, kova.first, kova.last, kova.go:<n>, kova.follow,
// kova.open:/abs/other.md (the shown copy in the active tab switches and writes .ack = the path).
// Keys in the pane: ← → (also ↑ ↓, page up/down, space) turn slides, home/end, f follow.
// macOS only: PDFKit through osascript draws the pages.
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, panes, focused, theme, exec, run, nextCommand, home, appHome, watchFolder, pickFiles, checking } from "herdr";
import * as fs from "fs/promises";

const MOD = "kova", SLOTS = "kova-slots";
const M = 8, HEAD = 4 * M, AXIS = 3 * M;
// Longest edge of a drawn slide in pixels: sharp in a pane half a 5K screen wide.
const EDGE = 2560;
// How long Herdr gets to read a rewritten slot before it is brought to the front.
const SWAP_MS = 180;
// The command, then where the macOS app keeps it when it isn't on the PATH.
const KOVA = ["kova", "/Applications/Kova.app/Contents/MacOS/kova"];
const DECK = /\.(md|markdown)$/i;
// Files beside the deck whose change redraws it: pictures and theme files.
const ASSET = /\.(png|jpe?g|gif|webp|svg|avif|bmp|heic|ya?ml|css)$/i;
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const MOST_PROBLEMS = 4;

// The picture slots in use, shared by every copy of this version of the mod.
const taken = new Set();
function takeSlot() {
  let n = 0;
  while (taken.has(n)) n++;
  taken.add(n);
  return n;
}

const basename = (p) => String(p).split("/").filter(Boolean).pop() ?? "";
const dirname = (p) => String(p).replace(/\/[^/]*$/, "") || "/";
const tilde = (p) => (p.startsWith(home()) ? "~" + p.slice(home().length) : p);
const lastLine = (s) => String(s ?? "").trim().split("\n").pop()?.trim() ?? "";

// Kova's check output, one problem per line: "<file>:<line>: error: <what>".
export function problemsOf(text) {
  const out = [];
  for (const line of String(text ?? "").split("\n")) {
    const m = line.match(/:(\d+):\s*(error|warning):\s*(.+)$/);
    if (m) out.push({ line: Number(m[1]), kind: m[2], text: m[3].trim() });
  }
  return out;
}

export default class Kova extends View {
  init(_props, cx) {
    this.slot = takeSlot();
    // Named by slot, not by a random id: a reload starts every copy again without close(),
    // and a new name each time would leave a folder behind.
    this.dir = `${appHome()}/mods/${MOD}/.cache/s${this.slot}`;
    this.fresh = true;    // the cache may hold a previous copy's files
    this.layers = { a: null, b: null }; // what each slot holds: { rel, n } or null
    this.front = "a";
    this.showing = false; // the front slot holds a slide of this deck
    this.shows = 0;       // the newest show wins
    this.focus = cx.focus_handle();
    this.box = { width: 0, height: 0 };
    this.file = null;
    this.gen = 0;         // export counter: g<gen>.pdf and its pages g<gen>-p<page>.png
    this.good = null;     // the last export that worked: { gen, pdf, pages, sigs, pts, have }
    this.page = 1;
    this.follow = true;
    this.busy = false;    // an export is running
    this.again = false;   // the deck changed while it ran
    this.problems = [];   // Kova's errors and warnings for the deck as saved
    this.error = null;    // why there is nothing new to show
    this.stamp = null;    // the deck's mtime and size when last exported
    this.polling = false; // the folder watch was refused: look at the mtime on a timer
    this.watchSeq = 0;
    const file = props()?.file;
    if (file) this.open(file, cx);

    cx.spawn(async (cx) => {
      for (;;) {
        const c = String(await nextCommand());
        const [verb, ...rest] = c.split(":");
        const value = rest.join(":").trim();
        if (verb === "focus") this.focus.focus();
        else if (verb === "next") this.go(this.page + 1, cx);
        else if (verb === "prev") this.go(this.page - 1, cx);
        else if (verb === "first") this.go(1, cx);
        else if (verb === "last") this.go(this.good?.pages ?? 1, cx);
        else if (verb === "go" && Number(value)) this.go(Number(value), cx);
        else if (verb === "follow") this.follow = !this.follow;
        else if (verb === "open" && value && this.inActiveTab()) {
          this.open(value, cx);
          fs.writeFile(`${appHome()}/mods/${MOD}/.ack`, value).catch(() => {});
        }
        cx.notify();
      }
    });

    cx.timer.every(2000, (cx) => {
      if (!this.polling || !this.file || this.busy) return;
      cx.spawn(async (cx) => {
        const now = await this.stat(this.file);
        if (now && now !== this.stamp) this.refresh(cx);
      });
    });
  }

  async close() {
    // herdr-app check runs this mod for real: it must not clear a live pane's slot.
    if (checking()) return;
    taken.delete(this.slot);
    await exec("rm", ["-rf", this.dir, this.slotFile("a"), this.slotFile("b")]).catch(() => {});
  }

  myPane() {
    const f = focused(), mine = panes().filter((x) => x.mod === MOD && x.tab === f?.tab);
    return mine.find((x) => x.pane === f?.pane)?.pane ?? (mine.length === 1 ? mine[0].pane : null);
  }

  inActiveTab() {
    const f = focused();
    return panes().some((x) => x.mod === MOD && x.tab === f?.tab);
  }

  // ---------- the deck ----------

  open(file, cx) {
    if (file.startsWith("~/")) file = home() + file.slice(1);
    this.file = file;
    this.good = null;
    this.showing = false;
    this.shows++;
    this.page = 1;
    this.problems = [];
    this.error = null;
    this.stamp = null;
    this.watch(dirname(file), cx);
    this.refresh(cx);
  }

  // The system's file picker, from the empty pane.
  pick(cx) {
    cx.spawn(async (cx) => {
      const chosen = await pickFiles({ prompt: "Open deck" }).catch(() => null);
      if (chosen?.[0]) this.open(chosen[0], cx);
      cx.notify();
    });
  }

  // One export at a time; a change that arrives meanwhile runs one more when it ends.
  refresh(cx) {
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      do {
        this.again = false;
        const file = this.file;
        try {
          await this.exportDeck(file, cx);
        } catch (e) {
          if (file === this.file) this.error = String(e?.message ?? e);
        }
        cx.notify();
      } while (this.again);
      this.busy = false;
      cx.notify();
    });
  }

  async exportDeck(file, cx) {
    if (this.fresh) {
      this.fresh = false;
      await exec("rm", ["-rf", this.dir]);
    }
    await exec("mkdir", ["-p", this.dir, `${appHome()}/mods/${SLOTS}`]);
    const stamp = await this.stat(file);
    if (!stamp) throw new Error("No such file");
    this.stamp = stamp;
    const gen = ++this.gen, pdf = `${this.dir}/g${gen}.pdf`;
    const args = ["--export", "pdf", file, pdf, "--paper", "slide"];

    let r = await this.kova([...args, "--check"], dirname(file));
    const problems = problemsOf(`${r.stdout}\n${r.stderr}`);
    // The check refuses a deck with errors; its slides are still worth seeing.
    if (r.code !== 0) r = await this.kova(args, dirname(file));
    if (file !== this.file) return;
    this.problems = problems;
    if (r.code !== 0) {
      throw new Error(lastLine(r.stderr) || lastLine(r.stdout) || "Kova couldn't export this deck");
    }

    const p = await this.draw(pdf, gen, this.page, this.good?.sigs ?? "", this.follow);
    if (file !== this.file) return;
    this.good = { gen, pdf, pages: p.pages, sigs: p.sigs, pts: { w: p.w, h: p.h }, have: { [p.page]: true } };
    this.page = p.page;
    this.error = null;
    await this.show(this.good, p.page, cx);
    this.sweep(gen);
  }

  async kova(args, cwd) {
    let failed;
    for (const cmd of this.cmd ? [this.cmd] : KOVA) {
      try {
        const r = await exec(cmd, args, { cwd, timeout: 120000 });
        this.cmd = cmd;
        return r;
      } catch (e) {
        failed = e;
      }
    }
    throw new Error(`Kova didn't run (${String(failed?.message ?? failed)}). Is Kova installed?`);
  }

  // Draws one page of an export into the cache; resolves with what page.jxa prints.
  async draw(pdf, gen, page, previous, follow) {
    let r;
    try {
      r = await exec("osascript", ["-l", "JavaScript", `${appHome()}/mods/${MOD}/page.jxa`,
        pdf, `${this.dir}/g${gen}-p`, String(page), String(EDGE), previous, follow ? "1" : "0"]);
    } catch {
      throw new Error("The slides are drawn by macOS's PDFKit: this mod works on macOS only");
    }
    // osascript says "execution error: Error: Error: <ours> (-2700)".
    if (r.code !== 0) throw new Error(r.stderr.match(/(?:Error: )+([^(]+?)\s*\(-?\d+\)/)?.[1] ?? "Couldn't draw the slide");
    return JSON.parse(r.stdout.trim());
  }

  slotFile(which) {
    return `${appHome()}/mods/${SLOTS}/s${this.slot}${which}.png`;
  }

  // Brings a drawn page of an export on screen: into the back slot, then to the front.
  // Resolves false when a newer show, or another deck, took over meanwhile.
  async show(g, n, cx) {
    const mine = ++this.shows;
    const back = this.front === "a" ? "b" : "a";
    const r = await exec("cp", [`${this.dir}/g${g.gen}-p${n}.png`, this.slotFile(back)]);
    if (mine !== this.shows) return false;
    if (r.code !== 0) throw new Error("Couldn't copy the slide picture");
    this.layers[back] = { rel: `mods/${SLOTS}/s${this.slot}${back}.png`, n };
    cx.notify();
    await cx.sleep(SWAP_MS);
    if (mine !== this.shows) return false;
    this.front = back;
    this.showing = true;
    cx.notify();
    return true;
  }

  // Keeps only the newest export's files.
  sweep(gen) {
    exec("sh", ["-c", 'cd "$1" && for x in *; do case "$x" in "g$2.pdf"|"g$2-p"*) ;; *) rm -f "$x" ;; esac; done',
      "sh", this.dir, String(gen)]).catch(() => {});
  }

  go(n, cx) {
    const g = this.good;
    if (!g) return;
    n = Math.max(1, Math.min(g.pages, Math.round(n)));
    if (n === this.page) return;
    this.page = n;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (!g.have[n]) {
          await this.draw(g.pdf, g.gen, n, "", false);
          g.have[n] = true;
        }
        if (this.good === g && this.page === n) await this.show(g, n, cx);
      } catch (e) {
        if (this.good === g) this.error = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  // ---------- watching ----------

  // Any change in the deck's folder: export again when the deck itself moved, or a picture
  // or theme file beside it did. Editors that save through a temporary file still count,
  // because the deck is looked at, not the event's path.
  watch(folder, cx) {
    const mine = ++this.watchSeq;
    this.polling = false;
    cx.spawn(async (cx) => {
      for (;;) {
        const changed = await watchFolder(folder).catch(() => null);
        if (mine !== this.watchSeq) return;
        if (!changed?.length) { this.polling = true; return; }
        const beside = changed.some((p) => p === folder || (p !== this.file && ASSET.test(p) && !p.includes("/.")));
        const now = await this.stat(this.file);
        if (mine !== this.watchSeq) return;
        if (now && (beside || now !== this.stamp)) this.refresh(cx);
      }
    });
  }

  // mtime with its fraction and the size: two saves in one second still differ.
  async stat(f) {
    const r = await exec("stat", ["-f", "%Fm %z", f]).catch(() => null);
    return r?.code === 0 ? r.stdout.trim() : null;
  }

  // ---------- drawing ----------

  onKey(e, cx) {
    const k = e.keystroke;
    if (k === "left" || k === "up" || k === "pageup") this.go(this.page - 1, cx);
    else if (k === "right" || k === "down" || k === "pagedown" || k === "space") this.go(this.page + 1, cx);
    else if (k === "home") this.go(1, cx);
    else if (k === "end") this.go(this.good?.pages ?? 1, cx);
    else if (k === "f") { this.follow = !this.follow; cx.notify(); }
    else return;
    cx.stop_propagation();
  }

  fitted() {
    const s = this.good?.pts, b = this.box;
    const bw = Math.max(0, b.width - 2 * AXIS), bh = Math.max(0, b.height - 2 * M);
    if (!s || !bw || !bh) return { w: 0, h: 0 };
    const k = Math.min(bw / s.w, bh / s.h);
    return { w: Math.floor(s.w * k), h: Math.floor(s.h * k) };
  }

  render(cx) {
    const t = theme();
    const file = this.file ?? "", g = this.good;
    const action = (id, label, onClick, lit = false) =>
      h_flex().id(id).h(HEAD).flex_none().justify_end().items_center().cursor_pointer()
        .text_size(11).text_color(lit ? t.accent : t.muted).hover((s) => s.text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(onClick).child(label);

    const header = h_flex().h(HEAD).flex_none().px(AXIS).gap(M).items_center()
      .child(div().flex_none().max_w(320).truncate().text_size(13).text_color(t.foreground).child(basename(file) || "Kova"))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(file ? tilde(dirname(file)) : ""))
      .when(this.busy, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).frames(SPIN, 90)))
      .when(Boolean(file), (el) => el
        .child(action("kova-follow", this.follow ? "follow on" : "follow off", (_e, cx) => { this.follow = !this.follow; cx.notify(); }, this.follow)))
      .when(Boolean(g) && g.pages > 1, (el) => el
        .child(div().w(M).flex_none())
        .child(action("kova-prev", "←", (_e, cx) => this.go(this.page - 1, cx)))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(`${this.page} / ${g?.pages ?? 0}`))
        .child(action("kova-next", "→", (_e, cx) => this.go(this.page + 1, cx))))
      .child(div().w(M).flex_none())
      .child(action("kova-close", "×", () => { const pane = this.myPane(); if (pane) run("pane.close", { pane }); }));

    const fit = this.fitted();
    const left = Math.round((this.box.width - fit.w) / 2), top = Math.round((this.box.height - fit.h) / 2);
    const visible = this.showing && fit.w > 0;
    const back = this.front === "a" ? "b" : "a";
    // Both slots stay drawn, so Herdr reads a rewritten one at once: the front one fitted,
    // the back one as a transparent pixel.
    const layer = (which, shown) => {
      const l = this.layers[which];
      if (!l) return null;
      const el = image(l.rel).absolute();
      return shown ? el.left(left).top(top).w(fit.w).h(fit.h) : el.left(0).top(0).w(1).h(1).opacity(0);
    };
    const waiting = this.error ?? (this.busy ? "Rendering…" : "");
    const empty = v_flex().gap(M).items_center()
      .child(div().text_size(13).text_color(t.dim).child("No deck open"))
      .child(h_flex().id("kova-pick").h(HEAD).px(2 * M).items_center().cursor_pointer().rounded(6)
        .border(1).border_color(t.border).text_size(13).text_color(t.foreground).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.pick(cx)).child("Choose a deck…"))
      .child(div().text_size(11).text_color(t.dim).child("or drop a Markdown file here, or run kp deck.md"));
    const body = h_flex().id("kova-body").relative().flex_1().min_h(0).w_full().items_center().justify_center().overflow_hidden()
      .on_size_change((size, cx) => { this.box = size; cx.notify(); })
      .when(visible, (el) => el
        // A line round the slide: a deck the colour of the pane still has an edge.
        .child(div().absolute().left(left - 1).top(top - 1).w(fit.w + 2).h(fit.h + 2).border(1).border_color(t.border)))
      .children([layer(back, false), layer(this.front, visible)].filter(Boolean))
      .when(!file, (el) => el.child(empty))
      .when(Boolean(file) && !this.showing, (el) => el.child(div().px(AXIS).text_size(13).text_color(this.error ? t.blocked : t.dim).child(waiting)));

    // Under the slide: what Kova says is wrong with the deck as saved.
    const notes = this.problems.slice(0, MOST_PROBLEMS).map((p, i) =>
      h_flex().id(`kova-problem-${i}`).h(2.5 * M).flex_none().gap(M).items_center().text_size(11)
        .child(div().flex_none().text_color(p.kind === "error" ? t.blocked : t.muted).child(`line ${p.line} · ${p.kind}`))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(p.text)));
    const more = this.problems.length - notes.length;
    const stale = this.showing && this.error ? this.error : null;
    const footer = v_flex().flex_none().px(AXIS).pb(M)
      .children(notes)
      .when(more > 0, (el) => el.child(div().h(2.5 * M).text_size(11).text_color(t.dim).child(`and ${more} more`)))
      .when(Boolean(stale), (el) => el.child(div().h(2.5 * M).truncate().text_size(11).text_color(t.blocked)
        .child(`Showing the last slides that worked. ${stale}`)));

    return v_flex().id("kova").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground)
      .track_focus(this.focus).on_key_down((e, cx) => this.onKey(e, cx))
      .on_mouse_down("left", () => this.focus.focus())
      .on_drop((e, cx) => { const f = e.paths?.find((p) => DECK.test(p)); if (f) this.open(f, cx); })
      .child(header)
      .child(body)
      .when(notes.length > 0 || Boolean(stale), (el) => el.child(footer));
  }
}
