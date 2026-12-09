# Kova slides for Herdr

Your [Kova](https://github.com/KovaMD/Kova) deck as slides in a [Herdr](https://herdr.dev) pane, redrawn every time you save the Markdown. Edit the deck in one pane and watch it in another.

![Kova slides for Herdr: a Markdown editor above the slide it just changed](preview.png)

```sh
kp deck.md
```

That opens two panes to the right of the one you are in: a Markdown editor on top and the slides below.

## What you can do

- **Watch the deck while you write it.** Save from any editor, or let an agent edit the file, and the pane redraws. A simple deck takes about 1.5 seconds.
- **Stay on the slide you are editing.** After a save, the pane jumps to the first slide whose text changed. Turn this off with **follow on** in the header or the `f` key.
- **See what Kova objects to.** Problems that `kova --check` finds are listed under the slide with their line numbers. A deck with errors still shows its slides.
- **Turn slides.** `←` `→` (also `↑` `↓`, page up and down, space), `home` and `end`, or the arrows in the header.
- **Open a deck without the command.** Run **Kova slides** from the command palette, then choose a file or drop one on the pane.

## Install

Ask your Herdr agent to "add the mod at github.com/broken-byte/herdr-kova".

Or by hand:

```sh
git clone https://github.com/broken-byte/herdr-kova
herdr-kova/install.sh
```

`install.sh` copies `mods/kova` and `mods/kova-slots` into `~/.config/herdr-app/mods/` and links the `kova-preview` command and its short name `kp` into `~/.local/bin`. Run it again after pulling. If you only want the pane, copy the two mod folders and skip the rest.

You need macOS and Kova, with its `kova` command on the PATH or the app in `/Applications`. The editor pane is the `md-preview` mod from [Nikospy/herdr-preview](https://github.com/Nikospy/herdr-preview); without it, `kp` opens only the slides.

## Use it

```
kova-preview [--slides-only] [--no-focus] [--pane <id>] <deck.md>     (short name: kp)

  -s, --slides-only   only the slides
  -p, --pane <id>     split beside this pane instead of the focused one
  -n, --no-focus      leave the keyboard in the pane that has it
```

If a Kova pane is already showing in the tab, `kp other.md` switches it to the other deck. [examples/demo.md](examples/demo.md) is a small deck to try it with.

To turn slides while you type in the editor, add the two shortcuts in [keys.json](keys.json) to `~/.config/herdr-app/keys.json`: ⌘⌥. for the next slide and ⌘⌥, for the previous one. The mod's commands are `kova.next`, `kova.prev`, `kova.first`, `kova.last`, `kova.go:<n>`, `kova.follow` and `kova.open:<file>`.

Without the command, the pane opens like any mod pane:

```sh
herdr-app do pane.split '{"direction":"right","mod":"kova","props":{"file":"/abs/deck.md"}}'
```

## What it runs on your Mac

The mod sends nothing over the internet itself.

- It runs `kova --export pdf` on your deck each time the file changes. Kova fetches any web pictures the deck links to, as it does when you export by hand.
- It runs `osascript` with `mods/kova/page.jxa`, which uses macOS's PDFKit to draw one page of that PDF as a picture.
- It runs `stat`, `mkdir`, `cp`, `rm` and `sh` on its own files, and watches the deck's folder for changes.
- It writes only inside its own two folders: the exports in `mods/kova/.cache/`, and two pictures per open pane in `mods/kova-slots/`. Both are removed when the pane closes.

## How it works

Kova draws its slides as a web page, and a Herdr mod cannot show web content, so the pane shows pictures:

1. `kova --export pdf <deck> <cache>/g<n>.pdf --paper slide --check` exports with Kova's own renderer.
2. `page.jxa` draws one page of that PDF to a PNG, and returns a signature of each page's text. Comparing signatures with the previous export finds the slide that changed.
3. The PNG is copied into one of the pane's two fixed picture files, and the two swap. Herdr keeps every picture path it has shown in memory, so the pane reuses two paths instead of making a new one per save.

[RECIPE.md](RECIPE.md) has the full brief.

## Limits

- macOS only. Tested with Herdr 0.1.20, Kova 0.8.4 and macOS 27.2.
- Still pictures: no animations, transitions or video. A slide with `<!-- step -->` reveals shows everything at once, as Kova's own editor preview does.
- It updates when the file is saved, not as you type. A deck with web pictures and diagrams took 2.3 seconds.
- Decks on this computer only, not in a space on another machine.
- No speaker notes.
- `kp` puts the editor into edit mode with the `md-preview.edit` command, which reaches every md-preview pane on screen.
- A pane opened from the palette forgets its deck when Herdr restarts. One opened with `kp` keeps it.

## Development

```sh
node test/run.mjs
```

This runs the mod's logic under Node with stand-ins for Herdr, against real Kova exports: the first export, following an edit, turning slides, a deck with an error, the picture slots, the file picker. It needs macOS and Kova and takes about 25 seconds. It does not test how Herdr draws the pane; for that, run `herdr-app check` on both mod folders and open `examples/demo.md`.

## License

MIT, see [LICENSE](LICENSE). Kova itself is GPL-3.0; this mod only runs its command-line tool. The two-slot way of showing pictures follows [gwanwoo11/herdr-docview](https://github.com/gwanwoo11/herdr-docview) (MIT).
