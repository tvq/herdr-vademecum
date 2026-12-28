# Vademecum for herdr-app

A side panel that shows what the project in front is, from its [vademecum](https://github.com/tvq/vademecum) spec:
the map, the scenarios, the states, who may do what, and what waits. It follows the project you are in and the theme.

- **Click a box** of the map to read what it is; its arrows light up. **Click a scenario** to see its drawing and steps.
- **Escape** goes back. Tab and Enter reach everything a click does.
- **A save** in `vademecum/` is seen at once. A project on another machine is asked about once a minute.
- **A closed panel**, or one in a tab behind, starts nothing; a reading already under way comes to its end.

## Install

In a pane, beside the terminal: copy `mods/vademecum` to `~/.config/herdr-app/mods/`. Then choose **Vademecum: open
in a pane beside** in the command palette, or give it a key in `~/.config/herdr-app/keys.json`, under `global`:

```json
"ctrl-shift-m": { "command": "pane.split", "args": { "direction": "right", "mod": "vademecum" } }
```

In the side panel, as a third button next to Files and Changes, it also needs a tab bar and a layout of its own. Both
are **copies of those in herdr-app 0.1.21** with this one change, so updates of herdr-app do not reach them.

1. Copy `mods/vademecum` as above, and `mods/vademecum-tabs` next to it, with two pictures the app's own tab bar has:

   ```sh
   cp ~/.config/herdr-app/mods/sheet-tabs/foot-*.svg ~/.config/herdr-app/mods/vademecum-tabs/
   ```

2. Copy `layouts/vademecum.json` to `~/.config/herdr-app/layouts/` and switch to it with `ctrl-shift-l`, or with
   `herdr-app do layout.switch '{"name":"vademecum"}'`. In a layout of your own (a clone of `main`) change the `tabs`
   block to `"content": { "mod": "vademecum-tabs" }` and add this to the `children` of `panel-body`:

   ```json
   { "id": "vademecum", "type": "block", "content": { "mod": "vademecum", "props": { "dock": "panel" } } }
   ```

3. If you like, a key that opens and closes it, in `keys.json`; the section is named after the layout's file:

   ```json
   "layout:vademecum": { "ctrl-shift-m": "vademecum-tabs.vademecum" }
   ```

`mods/vademecum-tabs/changes.diff` shows what was changed in the tab bar, to make the change again in a newer one.

## Trust

Reading a spec runs its Ruby. The panel asks once per project and machine, and until you agree it runs nothing of the
project. The consent also covers later changes, such as a `git pull`. To withdraw it, take the project out of
`~/.config/herdr-app/data/vademecum/trusted.json`.

## Needs

The `vademecum` command on the path, or its Claude Code plugin, and `sh`. Made with herdr-app 0.1.21 on Linux; macOS should
work but has not been tried, native Windows will not.

## Files

In `mods/vademecum`: `main.js` the view, `project.js` finding, consent and answers, `pictures.js` the drawings,
`spec.js` the parsing, `texts.js` English and Polish. `pele.js` is [pele](https://pele.run) 1.13.0, unchanged.

Tests, run with Node 26: `node --test mods/*/tests/*.test.mjs`.

## Licence

MIT (`LICENSE`), except for what others made: pele is MIT (`mods/vademecum/pele.LICENSE`); `mods/vademecum-tabs` and
`layouts/vademecum.json` are changed copies of files of herdr-app, Apache-2.0 (`mods/vademecum-tabs/LICENSE`).
