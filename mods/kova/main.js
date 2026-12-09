// kova: a Kova deck (props().file, a Markdown file) as slides in a pane, redrawn every time the
// file is saved, so you can edit the Markdown in one pane and watch the deck in another.
//
// Kova (https://github.com/KovaMD/Kova) draws its slides as a web page, and a mod has no web
// view, so the pane shows pictures of the slides:
//   1. `kova --export pdf <deck> <cache>/g<n>.pdf --paper slide` (Kova's own renderer, about 1.4 s),
//   2. page.jxa draws one page of that PDF to a PNG with PDFKit (about 0.2 s),
//   3. image() shows the PNG, fitted to the pane.
// GPUI caches pictures by path and reads only files under the app's home, so every export gets
// a new number and lives in this copy's cache (mods/kova/.cache/<copy>/, hidden: no hot reload).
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
// (kova-preview, short name kp, opens it under a Markdown editor).
// Commands: kova.next, kova.prev, kova.first, kova.last, kova.go:<n>, kova.follow,
// kova.open:/abs/other.md (the shown copy in the active tab switches and writes .ack = the path).
// Keys in the pane: ← → (also ↑ ↓, page up/down, space) turn slides, home/end, f follow.
// macOS only for now: PDFKit through osascript draws the pages.
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, panes, focused, theme, exec, run, nextCommand, home, appHome, watchFolder } from "herdr";
import * as fs from "fs/promises";

const MOD = "kova";
const M = 8, HEAD = 4 * M, AXIS = 3 * M;
// Longest edge of a drawn slide in pixels: sharp in a pane half a 5K screen wide.
const EDGE = 2560;
// The command, then where the macOS app keeps it when it isn't on the PATH.
const KOVA = ["kova", "/Applications/Kova.app/Contents/MacOS/kova"];
// Files beside the deck whose change redraws it: pictures and theme files.
const ASSET = /\.(png|jpe?g|gif|webp|svg|avif|bmp|heic|ya?ml|css)$/i;
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const MOST_PROBLEMS = 4;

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
    this.key = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    this.dir = `${appHome()}/mods/${MOD}/.cache/${this.key}`;
    this.rel = `mods/${MOD}/.cache/${this.key}`;
    this.focus = cx.focus_handle();
    this.box = { width: 0, height: 0 };
    this.file = null;
    this.gen = 0;         // export counter: g<gen>.pdf and its pages g<gen>-p<page>.png
    this.good = null;     // the last export that worked: { gen, pdf, pages, sigs, pts, have }
    this.page = 1;
    this.src = null;      // the picture shown, relative to the app's home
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
    await exec("rm", ["-rf", this.dir]).catch(() => {});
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
    this.src = null;
    this.page = 1;
    this.problems = [];
    this.error = null;
    this.stamp = null;
    this.watch(dirname(file), cx);
    this.refresh(cx);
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
          await this.exportDeck(file);
        } catch (e) {
          if (file === this.file) this.error = String(e?.message ?? e);
        }
        cx.notify();
      } while (this.again);
      this.busy = false;
      cx.notify();
    });
  }

  async exportDeck(file) {
    await exec("mkdir", ["-p", this.dir]);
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
    this.src = `${this.rel}/g${gen}-p${p.page}.png`;
    this.error = null;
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

  // Draws one page of an export; resolves with what page.jxa prints.
  async draw(pdf, gen, page, previous, follow) {
    const r = await exec("osascript", ["-l", "JavaScript", `${appHome()}/mods/${MOD}/page.jxa`,
      pdf, `${this.dir}/g${gen}-p`, String(page), String(EDGE), previous, follow ? "1" : "0"]);
    // osascript says "execution error: Error: Error: <ours> (-2700)".
    if (r.code !== 0) throw new Error(r.stderr.match(/(?:Error: )+([^(]+?)\s*\(-?\d+\)/)?.[1] ?? "Couldn't draw the slide");
    return JSON.parse(r.stdout.trim());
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
    const src = `${this.rel}/g${g.gen}-p${n}.png`;
    if (g.have[n]) { this.src = src; cx.notify(); return; }
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await this.draw(g.pdf, g.gen, n, "", false);
        g.have[n] = true;
        if (this.good === g && this.page === n) this.src = src;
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
    const shown = this.src && fit.w > 0 ? this.src : null;
    const waiting = !file ? "Open a deck: kp deck.md" : this.error ?? (this.busy ? "Rendering…" : "");
    const body = h_flex().id("kova-body").relative().flex_1().min_h(0).w_full().items_center().justify_center().overflow_hidden()
      .on_size_change((size, cx) => { this.box = size; cx.notify(); })
      .when(Boolean(shown), (el) => el
        // A line round the slide: a deck the colour of the pane still has an edge.
        .child(div().absolute().left(left - 1).top(top - 1).w(fit.w + 2).h(fit.h + 2).border(1).border_color(t.border))
        .child(image(shown).absolute().left(left).top(top).w(fit.w).h(fit.h)))
      .when(!this.src, (el) => el.child(div().px(AXIS).text_size(13).text_color(this.error ? t.blocked : t.dim).child(waiting)));

    // Under the slide: what Kova says is wrong with the deck as saved.
    const notes = this.problems.slice(0, MOST_PROBLEMS).map((p, i) =>
      h_flex().id(`kova-problem-${i}`).h(2.5 * M).flex_none().gap(M).items_center().text_size(11)
        .child(div().flex_none().text_color(p.kind === "error" ? t.blocked : t.muted).child(`line ${p.line} · ${p.kind}`))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(p.text)));
    const more = this.problems.length - notes.length;
    const stale = this.src && this.error ? this.error : null;
    const footer = v_flex().flex_none().px(AXIS).pb(M)
      .children(notes)
      .when(more > 0, (el) => el.child(div().h(2.5 * M).text_size(11).text_color(t.dim).child(`and ${more} more`)))
      .when(Boolean(stale), (el) => el.child(div().h(2.5 * M).truncate().text_size(11).text_color(t.blocked)
        .child(`Showing the last slides that worked. ${stale}`)));

    return v_flex().id("kova").size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground)
      .track_focus(this.focus).on_key_down((e, cx) => this.onKey(e, cx))
      .on_mouse_down("left", () => this.focus.focus())
      .child(header)
      .child(body)
      .when(notes.length > 0 || Boolean(stale), (el) => el.child(footer));
  }
}
