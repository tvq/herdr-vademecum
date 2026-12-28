// A stand-in for herdr-app, so that Node runs the real mods: elements are recorded, commands are answered by a test.
// It offers only what the app's own gpui-kit.d.ts and herdr.d.ts declare: what is missing there must fail here too.
import { registerHooks } from "node:module";
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import * as disk from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const element = (tag, arg) => {
  const node = { tag, arg, kids: [], on: {}, set: {} }, own = new Set(Object.keys(node));
  const proxy = new Proxy(node, { get(target, key) {
    if (own.has(key)) return target[key];
    if (key === "then") return undefined;
    return (...args) => {
      if (key === "child") node.kids.push(args[0]);
      else if (key === "children") node.kids.push(...args[0]);
      else if (key === "when") { if (args[0]) args[1](proxy); }
      else if (key === "hover" || key === "focus") { const style = element("style"); args[0](style); node.set[key] = style.set; }
      else if (String(key).startsWith("on_")) node.on[key] = args.at(-1);
      else node.set[key] = args.length ? args[0] : true;
      return proxy;
    };
  } });
  return proxy;
};

const app = globalThis.__app = { element, View: class {} };

// What runs is counted, for each start of the app, so that a test can wait until nothing does, instead of for some time.
const running = async work => { const { busy } = app; busy.now += 1; try { return await work(); } finally { busy.now -= 1; } };

// As in the app, code belongs to the view that runs at the moment: a task started then is that view's, its cx redraws that
// view, and props() are that view's. What the app itself answers comes back in the view that asked. But a promise that the
// code resolves on its own wakes its waiter in whichever view comes next, here always another one (null).
const turn = owner => new Promise(resolve => { setImmediate(() => { app.running = owner; resolve(); }); });
const answered = async work => {
  const owner = app.running;
  try { return await running(async () => { try { return await work(); } finally { await turn(owner); } }); } finally { app.running = owner; }
};
const as = (view, work) => { const before = app.running; app.running = view; try { return work(); } finally { app.running = before; } };

/** Holds a command until the test opens it. What waits here does not count as running. */
export function gate() {
  let open;
  const opened = new Promise(resolve => { open = resolve; });
  return { open, wait: async () => { const { busy } = app; busy.now -= 1; await opened; busy.now += 1; } };
}

export async function idle() {
  for (let quiet = 0; quiet < 5; quiet++) { await turn(null); if (app.busy.now) quiet = -1; }
}

// `app.disk` lets a test slow a file operation down or make it fail.
const file = (name, work) => (...args) => answered(async () => { await app.disk?.(name, ...args); return work(...args); });
const files = Object.fromEntries(["readFile", "writeFile", "readdir", "unlink", "rmdir", "mkdir"].map(name => [name, file(name, disk[name])]));
files.exists = file("exists", async path => existsSync(path));

const handle = () => ({ focus() { app.focus = this; } });

/** The color a theme gives a name: another one for every name. */
export const color = name => `#${Buffer.from(`${name}___`).toString("hex").slice(0, 4)}${String(name.length).padStart(2, "0")}`;

const herdr = {
  spaces: () => [{ id: "s", active: true, machine: app.machine, folder: app.folder, tabs: app.tabs }],
  panes: () => app.panes ?? [{ pane: "p", tab: "t", terminal: "t1", cwd: app.folder }],
  focused: () => app.focused ?? ({ pane: "p", tab: "t", cwd: app.folder }),
  exec: (command, args, options = {}) => {
    const on = options.on ?? null;
    if (command !== "sh") app.ran.push({ tool: command, command: args[0], names: args.slice(1, -1), folder: args.at(-1), on });
    else if (args.length > 3) app.looked.push({ folder: args[3], on });
    return answered(async () => app.answer(command, args, options));
  },
  watchFolder: folder => {
    let settle;
    const owner = app.running, pending = new Promise(resolve => { settle = async paths => { await running(() => turn(owner)); resolve(paths); }; }), watch = { folder, settle: paths => { app.watches.delete(watch); settle(paths); } };
    app.watches.add(watch);
    pending.cancel = () => watch.settle([]);
    return pending;
  },
  readTextFile: file("readTextFile", async path => existsSync(path) ? readFileSync(path, "utf8") : null),
  writeTextFile: file("writeTextFile", async (path, text, expected) => {
    if ((existsSync(path) ? readFileSync(path, "utf8") : null) !== expected) throw new Error("the file has changed");
    writeFileSync(path, text);
    return null;
  }),
  theme: () => new Proxy({}, { get: (_, name) => color(String(name)) }), settings: () => ({ zoom: app.zoom }), appHome: () => app.home, fonts: () => ["Arial"],
  checking: () => false, props: () => app.running ? app.props : null, run: (name, args) => { app.commands.push([name, args]); return null; },
  nextCommand: () => { const owner = app.running; return new Promise(resolve => { app.command = async name => { await running(() => turn(owner)); resolve(name); }; }); },
  window: () => ({ visible: app.windowVisible }),
  layout: () => app.layout ?? { id: "root", children: [{ id: "panel", hidden: app.closed, children: [{ id: "panel-body", active: app.active,
    children: [{ id: "files" }, { id: "vademecum" }] }] }] },
  layoutOptions: () => ({}), shared: () => undefined, setShared: () => null, openOverlay: () => "o", closeOverlay: () => null,
};
app.herdr = herdr; app.files = files;
const every = (from, names) => `const o = globalThis.__app.${from}; ${names.map(name => `export const ${name} = o.${name};`).join(" ")}`;
const modules = {
  herdr: every("herdr", Object.keys(herdr)), "fs/promises": every("files", Object.keys(files)),
  "gpui-kit": `const a = globalThis.__app; export const View = a.View, div = () => a.element('div'), image = path => a.element('image', path),
    svg = path => a.element('svg', path), PathBuilder = { fill: () => a.element('path') }, Background = {};`,
  "gpui-base": `const a = globalThis.__app; export const v_flex = () => a.element('div'), h_flex = v_flex, Button = { new: id => a.element('button').id(id) },
    ScrollHandle = { new: () => ({ scroll_to_item() {}, offset: () => ({ x: 0, y: 0 }), viewport_size: () => ({ width: 0, height: 0 }) }) };`,
};
registerHooks({
  resolve: (name, context, next) => modules[name] ? { url: `app:${name}`, shortCircuit: true } : next(name, context),
  load: (url, context, next) => url.startsWith("app:") ? { format: "module", source: modules[url.slice(4)], shortCircuit: true } : next(url, context),
});
globalThis.localStorage = { kept: {}, getItem(key) { return this.kept[key] ?? null; }, setItem(key, value) { this.kept[key] = value; } };

export const fixture = name => readFileSync(new URL(`fixtures/${name}.md`, import.meta.url), "utf8");
export const CAMPFIRE = fixture("campfire"), ACCOUNTING = fixture("accounting");

/** Answers as the tool does; a command named in `gates` waits for its gate. */
export const tool = (gates = {}) => async (command, args) => {
  if (command === "sh") {
    if (args.length < 4) return { code: 0, stderr: "", stdout: "en_US.UTF-8\n" };
    await gates.find?.wait();
    return { code: 0, stderr: "", stdout: app.finds(args[3].match(/^\/[^/]+/)[0]) };
  }
  await gates[args[0]]?.wait();
  const drawn = app.specs[args.at(-1).split("/")[1]] ?? ACCOUNTING;
  return { code: 0, stderr: "", stdout: args[0] === "draw" ? drawn : `ANSWER ${args.slice(0, -1).join(" ")}\n  a definition` };
};

export const consent = (root, machine = null) => JSON.stringify([machine, root]);

/** The app as it starts: a home folder of its own, with these projects trusted (null: with no such file). */
export function start({ trusted = ["/A"], machine = null, ...rest } = {}) {
  const home = mkdtempSync(join(tmpdir(), "vademecum-panel-")), list = `${home}/data/vademecum/trusted.json`;
  if (trusted) { mkdirSync(`${home}/data/vademecum`, { recursive: true }); writeFileSync(list, JSON.stringify(trusted.map(root => consent(root, machine)))); }
  Object.assign(app, { home, machine, busy: { now: 0 }, answer: tool(), finds: root => `${root}\n/tool/vademecum\n`, specs: { A: CAMPFIRE }, props: { dock: "panel" },
    closed: false, active: "vademecum", panes: null, tabs: [{ id: "t", name: "1", active: true }], folder: "/A", focused: null, running: null, zoom: 1, windowVisible: true, disk: null,
    layout: null, focus: null, ran: [], looked: [], commands: [], watches: new Set(), ...rest });
  return { app, home, list, end: () => rmSync(home, { recursive: true, force: true }) };
}

/** Shows a mod's view the way the app does: drawn when it asks for it, or when something in the app changes. */
export async function show(View, options = {}) {
  const { kept = {}, ...rest } = options, { home, list, end } = start(rest);
  localStorage.kept = kept;
  const view = new View(), timers = [];
  let tree = element("div"), stopped = false, passed = true;
  const all = node => typeof node === "string" ? [] : [node, ...node.kids.flatMap(all)];
  const words = node => typeof node === "string" ? [node] : node.kids.flatMap(words);
  const holds = node => app.focus !== null && (node.set.track_focus === app.focus || node.set.id === app.focus);
  const path = node => typeof node === "string" ? null : holds(node) ? [node]
    : node.kids.reduce((found, kid) => { const below = found ?? path(kid); return found ?? (below && [...below, node]); }, null);
  const draw = () => {
    if (stopped) return;
    tree = as(view, () => view.render(cx));
    if (!path(tree)) app.focus = null; // the element that had the keyboard is gone, and the keyboard with it
  };
  const context = owner => ({
    notify: () => { if (owner === view) queueMicrotask(draw); }, spawn: task => { task(context(app.running)); },
    focus_handle: handle, stop_propagation: () => { passed = false; },
    timer: { every: (_ms, tick) => timers.push(tick),
             after: (ms, then) => { const from = app.running; if (ms === 0) running(async () => { await turn(from); then(context(from)); }); } }, // no test waits for longer ones
  });
  const cx = context(view);
  const node = id => all(tree).find(n => n.set.id === id);
  as(view, () => view.init({}, cx));
  draw();
  const panel = {
    home, list, draw, node, view, nodes: () => all(tree), text: () => words(tree).join(" | "),
    ran: name => app.ran.filter(({ command }) => !name || command === name), looked: () => app.looked, commands: () => app.commands,
    click: id => {
      const found = node(id);
      if (!found) throw new Error(`nothing called ${id}`);
      if (found.tag === "button") app.focus = id;
      as(view, () => found.on.on_click({}, cx));
    },
    /** Sends a key along the focus path, from the inside out. Says whether it got through to the app. */
    key: key => {
      passed = true;
      for (const n of path(tree) ?? []) { if (!passed) break; as(view, () => n.on.on_key_down?.({ key }, cx)); }
      return passed;
    },
    focus: id => { app.focus = id; }, focused: () => app.focus === null ? null : typeof app.focus === "string" ? app.focus : "panel",
    command: async name => { app.command(name); await idle(); },
    size: async width => { as(view, () => tree.on.on_size_change({ width, height: 800 }, cx)); await idle(); },
    image: () => all(tree).find(n => n.tag === "image"),
    picture: () => { const shown = panel.image(); return shown ? readFileSync(`${home}/${shown.arg}`, "utf8") : null; },
    set: values => Object.assign(app, values),
    goTo: async folder => { app.folder = folder; draw(); await idle(); },
    tick: async (times = 1) => { for (let i = 0; i < times; i++) { as(view, () => timers.forEach(tick => tick(cx))); await idle(); } },
    watched: () => [...app.watches].map(({ folder }) => folder),
    save: async () => { for (const watch of [...app.watches]) watch.settle([`${watch.folder}/main.rb`]); await idle(); },
    end: () => { stopped = true; end(); },
  };
  await idle();
  return panel;
}

/** Opens the panel on /A. */
export async function open(options) {
  const { default: Vademecum } = await import("../main.js");
  return show(class extends Vademecum { init(props, cx) { super.init(props, cx); this.width = 400; } }, options);
}
