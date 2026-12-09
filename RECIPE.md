# Kova slides

A pane that shows a Kova deck, a Markdown file, as slides: one slide at a time, fitted to the pane, redrawn about a second and a half after every save. It jumps to the slide you just edited and lists what Kova finds wrong under it. A small command opens it under a Markdown editor, so you write on top and watch below.

![Kova slides](preview.png)

## What you see

Top to bottom, on the theme's `background`:

- **Header**, 32 px high, 24 px in from each side, items 8 px apart.
  - The deck's file name: 13 px, `foreground`, cut off past 320 px.
  - Its folder with `~` for home: 11 px, `dim`, taking the room left.
  - A braille spinner while an export runs: 11 px, `dim`, a new frame every 90 ms.
  - **follow on** in `accent`, or **follow off** in `muted`: 11 px.
  - **←**, the counter `3 / 17` in `dim`, **→**: 11 px. Hidden for a deck with one slide.
  - **×**.
  - Header actions are `muted` and turn `foreground` under the pointer.
- **The slide**, centred in the rest of the pane, as large as fits with 24 px left and right and 8 px above and below. Small slides are enlarged. A 1 px line in `border` runs round it, so a slide the colour of the pane still has an edge.
- **Problems**, only when there are any: up to four rows of 20 px, 11 px type. Each row is `line 17 · error` in `blocked` (a warning in `muted`), then Kova's message in `foreground`, cut off at the pane's edge. A fifth row, `and 3 more`, in `dim`. When no export works, one row in `blocked`: `Showing the last slides that worked.` and the reason.
- **With no deck**: `No deck open` (13 px, `dim`), a bordered **Choose a deck…** button 32 px high, and `or drop a Markdown file here, or run kp deck.md` (11 px, `dim`).
- **Before the first slide**: `Rendering…` in `dim`, or the error in `blocked`.

## How it behaves

- **Saving the deck** from any program starts the spinner; the slide is replaced when the new one is ready. The old slide stays until then. A second save during an export runs one more export when the first ends.
- **Following.** With follow on, after a save the pane shows the first slide whose text changed. A change with no text in it (a colour, a picture) leaves the slide where it is. With follow off the slide number stays.
- **A picture or theme file** beside the deck changing (png, jpg, gif, webp, svg, avif, bmp, heic, yaml, yml, css) also redraws it.
- **Keys in the pane**: `←` `↑` page up go back; `→` `↓` page down and space go on; `home` and `end`; `f` switches following. Click the pane first to give it the keyboard, or reach it with `pane.go`.
- **Header**: the arrows turn slides, **follow on / off** switches following, **×** closes the pane.
- **Problems.** A deck Kova's check refuses still shows its slides, with the messages under them. If Kova can't export at all, the last slides stay with the reason under them.
- **Opening another deck**: **Choose a deck…** opens the system's file picker; dropping a `.md` or `.markdown` file on the pane opens it; `kova.open:<file>` switches the pane in the active tab.
- **Commands** for `keys.json`: `kova.next`, `kova.prev`, `kova.first`, `kova.last`, `kova.go:<n>`, `kova.follow`. `keys.json` here binds ⌘⌥. and ⌘⌥, to next and previous.
- **Command palette**: **Kova slides** opens an empty pane to the right.
- **`kova-preview <deck.md>`** (short name `kp`): two panes stacked to the right of the focused one, the `md-preview` editor on top, already in edit mode, and the slides below; the keyboard goes to the editor. `--slides-only` leaves the editor out (also what happens without `md-preview`), `--pane <id>` splits beside another pane, `--no-focus` gives the keyboard back to the pane that had it. A Kova pane already showing in the tab switches decks instead.
- It shows no agents, so no agent status changes how it looks.

## Built from

- **`mods/kova/`**: `main.js` (the pane), `page.jxa` (draws a PDF page), `mod.json`: `{ "place": "none", "title": "Kova", "focusable": true }` and one `palette` entry running `pane.split { direction: "right", mod: "kova" }`.
- **`mods/kova-slots/`**: a mod that draws an empty `div()`. Its folder holds the picture files, `s<slot>a.png` and `s<slot>b.png`.
- **Props**: `{ file }`, the deck's absolute path. None: the empty pane.
- **From `herdr`**: `props`, `panes`, `focused`, `theme`, `exec`, `run("pane.close")`, `nextCommand`, `home`, `appHome`, `watchFolder`, `pickFiles`. From `gpui-kit` and `gpui-base`: `View`, `div`, `image`, `h_flex`, `v_flex`, `.frames()` for the spinner, `.on_size_change`, `.on_drop`, `.track_focus` with `.on_key_down`. `cx.sleep` for the swap, `cx.timer.every(2000)` only when the folder watch is refused. `fs/promises` writes `.ack`.
- **Programs**, all through `exec`:
  - `kova --export pdf <deck> <cache>/g<n>.pdf --paper slide --check`, run in the deck's folder; again without `--check` when it fails. `kova` from the PATH, else `/Applications/Kova.app/Contents/MacOS/kova`.
  - `osascript -l JavaScript page.jxa <pdf> <out prefix> <page> 2560 <previous signatures> <1|0>`: PDFKit draws the page 2560 px on its longest edge and prints `{ pages, page, w, h, sigs, changed }`. A signature is a hash and the length of the page's text.
  - `stat -f "%Fm %z"` for the deck's time and size, `mkdir`, `cp` into the slot, `rm`, and `sh` to clear old exports.
- **`bin/kova-preview`**: bash. `herdr-app status`, `do kova.open:<file>` with the `.ack` file to learn whether a pane took it, `do pane.split` twice (right with `md-preview`, then down beside the new pane with `kova`), `do md-preview.edit` after 0.4 s, `do pane.focus`.
- **`test/`**: `run.mjs` runs `main.js` under Node with `herdr.mjs` and `gpui.mjs` standing in for Herdr.
- No art.

## Watch out

- **A mod can't show a web page**, and Kova's slides are one. The only way in is a picture: Kova's PDF export, then a page of it as a PNG.
- **Kova's options have an order.** `--export <format> <in> <out>` must stay together; `--paper` and `--check` go after it. With `--check`, a deck with an error exits 1 and writes no PDF; without it the same deck exports. Check output is `<file>:<line>: error: <what>` on stdout.
- **Herdr never forgets a picture path**, so a new file per save grows its memory by megabytes each time. Use fixed files and rewrite them.
- **A rewritten picture is redrawn only under `mods/` and outside hidden folders**, and writing in the mod's own folder reloads the mod. So the pictures live in a second mod's folder.
- **Keep both slots drawn**, the back one 1 px and transparent, so Herdr reads a rewritten file at once. Write the back slot, wait, then swap: Herdr needs a moment to show a changed picture (herdr-sim measured about 175 ms, docview waits 85 ms, this mod 180 ms), and until then the slot still holds its older picture.
- **Slots are counted per mod version.** A reloaded mod starts again at slot 0; `close()` frees a slot and removes its files.
- **Saving a mod file restarts every copy without `close()`.** Name the cache folder by slot (`.cache/s<slot>/`) and clear it on the first export; a random name per copy leaves a folder behind at every reload. `herdr-app check` also runs `init()` for real: skip cleanup when `checking()` is true.
- **Editors save through temporary files**, so the event's path is often not the deck. On any event in the folder, `stat` the deck. Plain `%m` is whole seconds and misses a second save; use `%Fm`.
- **`watchFolder` can be refused** (64 folders at most): fall back to a 2-second `stat`.
- **The PDF's text is what gets compared.** A slide whose only change is a picture counts as unchanged.
- **`osascript` errors read** `execution error: Error: Error: <message> (-2700)`.
- **A mod pane in a hidden tab doesn't start.** `kp` into a hidden tab shows nothing until the tab is looked at, and `md-preview.edit` reaches only panes on screen, all of them.
- **`pane.split` gives the keyboard to the new pane.** To open panes for someone without taking their keyboard, read `focused_pane` from `herdr-app status` first and `pane.focus` it afterwards.
- **A pane opened with no props has none after a restart**: a deck chosen with the picker is forgotten.
- **Export time grows with the deck.** Three plain slides take 1.4 s; fourteen with web pictures and a diagram took 2.3 s, and 5 s the first time, because Kova fetches the pictures.
- **macOS only, this computer only.** PDFKit draws the pages, and `exec` is never given a machine.

## Done when

- `herdr-app check` passes for `mods/kova` and `mods/kova-slots`.
- `node test/run.mjs` ends with `all passed`.
- `kp examples/demo.md` opens the editor above the slides, and the header reads `1 / 5`.
- Changing the sentence on the last slide and saving shows slide 5 with the new sentence within about two seconds, and the counter reads `5 / 5`.
- Adding `![x](nope.png)` and saving lists `line N · error` and `media file not found: 'nope.png'` under the slide, which still shows.
- `→` and `←` in the pane turn slides, and `herdr-app do kova.go:2` shows slide 2.
- After twenty saves, `mods/kova-slots/` holds two PNG files for the one open pane.
- Closing the pane leaves `mods/kova-slots/` with no PNG and `mods/kova/.cache/` empty.
