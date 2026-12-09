# herdr-kova

A [Herdr](https://herdr.dev) mod that shows a [Kova](https://github.com/KovaMD/Kova) deck as slides in a pane and redraws them every time the Markdown file is saved. Edit the deck in one pane, watch it in another.

```sh
kp deck.md
```

That opens two panes to the right of the one you are in: a Markdown editor on top and the slides below.

## What it does

- **Live slides.** Save the deck from any editor, or let an agent edit it, and the pane redraws. A simple deck takes about 1.5 seconds; one with web pictures and diagrams took 2.3 seconds.
- **Follows your edit.** After a save, the pane jumps to the first slide whose text changed. Turn this off with `follow on` in the header or the `f` key.
- **Shows Kova's errors.** Problems that `kova --check` finds are listed under the slide with their line numbers. A deck with errors still shows its slides.
- **Turning slides.** `←` `→` (also `↑` `↓`, page up and down, space), `home` and `end`, or the arrows in the header.

## What it needs

- macOS. The slides are drawn by PDFKit through `osascript`.
- Kova, with its `kova` command on the PATH or the app in `/Applications`.
- Optional: the `md-preview` mod from [Nikospy/herdr-preview](https://github.com/Nikospy/herdr-preview) for the editor pane. Without it, `kp` opens only the slides.

## Install

```sh
git clone https://github.com/broken-byte/herdr-kova
herdr-kova/install.sh
```

`install.sh` copies `mods/kova` into `~/.config/herdr-app/mods/` and links `kova-preview` and its short name `kp` into `~/.local/bin`. Run it again after pulling or changing anything.

## Use

```
kova-preview [--slides-only] [--no-focus] [--pane <id>] <deck.md>     (short name: kp)

  -s, --slides-only   only the slides
  -p, --pane <id>     split beside this pane instead of the focused one
  -n, --no-focus      don't move the keyboard to the editor
```

If a Kova pane is already showing in the tab, `kp other.md` switches it to the other deck.

To turn slides while the keyboard is in the editor, bind the mod's commands in `keys.json`, for example:

```json
{ "global": { "cmd-alt-right": "kova.next", "cmd-alt-left": "kova.prev" } }
```

The commands are `kova.next`, `kova.prev`, `kova.first`, `kova.last`, `kova.go:<n>`, `kova.follow` and `kova.open:<file>`.

Without the launcher, the pane opens like any mod pane:

```sh
herdr-app do pane.split '{"direction":"right","mod":"kova","props":{"file":"/abs/deck.md"}}'
```

## How it works

Kova draws its slides as a web page, and a Herdr mod cannot show web content, so the pane shows pictures:

1. `kova --export pdf <deck> <cache>/g<n>.pdf --paper slide --check` exports with Kova's own renderer.
2. `mods/kova/page.jxa` draws one page of that PDF to a PNG with PDFKit, and returns a signature of each page's text. Comparing signatures with the previous export finds the slide that changed.
3. The mod shows the PNG fitted to the pane, and watches the deck's folder for the next save.

## Test

```sh
node test/run.mjs
```

Runs the mod's logic under Node with stand-ins for Herdr, against real Kova exports: the first export, following an edit, turning slides, a deck with an error, a missing deck. It needs macOS and Kova and takes about 20 seconds. It does not test how Herdr draws the pane.

## Limits

- Still pictures only: no animations, transitions or video. A slide with `<!-- step -->` reveals shows everything at once, as Kova's own editor preview does.
- It updates on save, not as you type.
- No speaker notes.
- `kp` puts the editor into edit mode with the `md-preview.edit` command, which reaches every md-preview pane on screen.
- Kova fetches a deck's web pictures during each export.

## License

MIT. Kova itself is GPL-3.0; this mod only runs its command-line tool.
