import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { open, tool, gate, idle, color, consent, CAMPFIRE, ACCOUNTING } from "./app.mjs";

const panel = (name, options, body) => test(name, async () => {
  const p = await open(options);
  try { await body(p); } finally { p.end(); }
});
const click = async (p, ...ids) => { for (const id of ids) { p.click(id); await idle(); } };
const ready = p => assert.match(p.text(), /campfire/);
/** Answers as the tool, but for the commands given here. */
const but = answers => async (command, args, options) => (command !== "sh" && answers[args[0]]?.(args, command)) || tool()(command, args, options);
const fails = message => () => { throw new Error(message); };

panel("a trusted project shows its map, and its other tabs", {}, async p => {
  ready(p);
  assert.match(p.picture(), /push_subscription/);
  await click(p, "tab-scenarios");
  assert.match(p.text(), /ask_bot/);
  await click(p, "tab-who");
  assert.match(p.text(), /read_messages/);
});

panel("the open tab is marked, and is open again the next time", {}, async p => {
  await click(p, "tab-states");
  assert.equal(p.node("tab-states").set.selected, true);
  assert.equal(p.node("tab-map").set.selected, false);
  const { kept } = localStorage;
  p.end();
  const next = await open({ kept });
  try { assert.equal(next.node("tab-states").set.selected, true); } finally { next.end(); }
});

panel("a project that is there only after the panel was opened is read, and shown", { folder: null, panes: [] }, async p => {
  assert.match(p.text(), /no vademecum spec/);
  p.set({ panes: null }); await p.goTo("/A");
  ready(p);
  assert.ok(p.picture());
});

// Consent

panel("nothing of an untrusted project runs before the person agrees, and then it does", { trusted: null }, async p => {
  assert.ok(p.node("trust"));
  await p.tick(8);
  assert.deepEqual(p.ran(), []);
  assert.equal(p.looked().length, 1, "a question that waits for the person is not asked of the disk again");
  await click(p, "trust");
  ready(p);
  assert.deepEqual(JSON.parse(readFileSync(p.list, "utf8")), [consent("/A")]);
});

panel("a question queued in a trusted project never runs in the untrusted one switched to", {}, async p => {
  const about = gate();
  p.set({ answer: tool({ about }) });
  await click(p, "map-n_room", "map-n_message");
  await p.goTo("/EVIL");
  about.open(); await idle();
  assert.ok(p.node("trust"));
  assert.deepEqual(p.ran().filter(({ folder }) => folder.startsWith("/EVIL")), []);
});

panel("consent for a folder on this computer is not consent for the same folder on another machine, which is named", {}, async p => {
  assert.match(p.text(), /campfire/);
  p.set({ machine: "vps", ran: [] }); await p.goTo("/A");
  assert.ok(p.node("trust"));
  assert.match(p.text(), /vps: \/A\/vademecum/);
  assert.deepEqual(p.ran(), []);
});

panel("consent on this computer names only the folder", { trusted: [] }, async p => {
  assert.match(p.text(), /(?<!: )\/A\/vademecum/);
});

panel("a withdrawn consent holds at once", {}, async p => {
  writeFileSync(p.list, "[]");
  p.set({ ran: [] });
  await click(p, "map-n_room");
  assert.deepEqual(p.ran(), []);
  assert.ok(p.node("trust"));
});

panel("a list of consents that cannot be read is reported and left as it is", {}, async p => {
  writeFileSync(p.list, "[oops");
  p.set({ ran: [] });
  await p.goTo("/B");
  assert.match(p.text(), /trusted\.json/);
  assert.deepEqual(p.ran(), []);
  assert.equal(readFileSync(p.list, "utf8"), "[oops");
});

panel("a consent that cannot be written is reported", { trusted: [] }, async p => {
  p.set({ disk: name => { if (name === "writeTextFile") throw new Error("disk full"); } });
  await click(p, "trust");
  assert.match(p.text(), /disk full/);
  assert.deepEqual(p.ran(), []);
});

panel("the consent button stays readable under the pointer and with the keyboard on it", { trusted: [] }, async p => {
  const { set } = p.node("trust");
  assert.equal(set.bg, color("solid"));
  assert.equal(set.text_color, color("solid_foreground"));
  for (const style of [set.hover, set.focus]) {
    assert.ok(Object.keys(style).length, "it shows that it is reached");
    assert.equal(style.bg ?? set.bg, color("solid"));
  }
});

// What is on the screen belongs to the project in front

panel("a scenario never stands above the drawing of the one opened before", {}, async p => {
  p.set({ answer: tool({ scenario: gate() }) });
  await click(p, "tab-scenarios", "scenario-ask_bot");
  const first = p.picture();
  assert.ok(first, "a drawing does not wait for the answer below it");
  await click(p, "back");
  p.click("scenario-close_account"); p.draw();
  assert.notEqual(p.picture(), first);
  await idle();
  assert.ok(p.picture());
  assert.notEqual(p.picture(), first);
});

panel("a project never shows the map of the one before it", { trusted: ["/A", "/B"] }, async p => {
  p.set({ folder: "/B" });
  for (let i = 0; i < 200; i++) {
    p.draw();
    if (/accounting/.test(p.text())) assert.doesNotMatch(p.picture() ?? "", /push_subscription/);
    await new Promise(setImmediate);
  }
  assert.match(p.text(), /accounting/);
  assert.match(p.picture(), /customer/);
});

panel("a project whose folder only starts with the same letters is another one", { trusted: ["/A", "/AB"] }, async p => {
  const find = gate();
  p.set({ answer: tool({ find }) });
  await p.goTo("/AB");
  assert.doesNotMatch(p.text(), /campfire/);
  find.open(); await idle();
  assert.match(p.text(), /accounting/);
});

panel("going to a subfolder of the project keeps the open page", {}, async p => {
  await click(p, "tab-scenarios", "scenario-ask_bot");
  p.set({ folder: "/A/app" });
  for (let i = 0; i < 50; i++) { p.draw(); assert.ok(p.node("back"), "the page stays"); await new Promise(setImmediate); }
});

for (const [how, end] of [["found", () => ({ code: 0, stdout: "/A\n/tool/vademecum\n", stderr: "" })], ["failed", fails("unreachable")]]) {
  panel(`a slow search that ${how} after the project was left changes nothing`, { trusted: ["/A", "/B"] }, async p => {
    const slow = gate();
    p.set({ answer: async (command, args) => {
      if (command !== "sh" || args[3] !== "/A/slow") return tool()(command, args);
      await slow.wait();
      return end();
    } });
    await p.goTo("/A/slow"); await p.goTo("/B");
    slow.open(); await idle();
    assert.match(p.text(), /accounting/);
    assert.equal(p.node("unrefreshed"), undefined);
  });
}

panel("a search left behind does not end the one after it", { trusted: ["/A", "/B"] }, async p => {
  const gates = { "/A/slow": gate(), "/B": gate() };
  p.set({ answer: async (command, args) => { if (command === "sh") await gates[args[3]]?.wait(); return tool()(command, args); } });
  await p.goTo("/A/slow"); await p.goTo("/B");
  gates["/A/slow"].open(); await idle();
  gates["/B"].open(); await idle();
  assert.match(p.text(), /accounting/);
});

panel("in the panel the terminal worked in last stays the answer, not the first of the tab", { trusted: ["/A", "/B"] }, async p => {
  const terminal = (pane, cwd) => ({ pane, tab: "t", terminal: pane, cwd });
  p.set({ panes: [terminal("a", "/A"), terminal("b", "/B")], focused: { pane: "b", tab: "t", cwd: "/B" } });
  p.draw(); await idle();
  assert.match(p.text(), /accounting/);
  p.set({ focused: { pane: null, tab: "t", cwd: null } });
  p.draw(); await idle();
  assert.match(p.text(), /accounting/);
});

panel("without a folder nothing is searched", { folder: null, panes: [] }, async p => {
  await p.tick(8);
  assert.deepEqual(p.looked(), []);
  assert.match(p.text(), /no vademecum spec/);
  assert.equal(p.node("refresh"), undefined);
});

// When it runs, and when not

for (const [how, out] of [["closed", { closed: true }], ["showing Files", { active: "files" }]]) {
  panel(`a panel ${how} runs nothing: not on a save, not on another project; opened, it catches up`, { trusted: ["/A", "/B"] }, async p => {
    p.set({ ...out, ran: [], looked: [] }); p.draw();
    await p.save();
    await p.goTo("/B"); await p.goTo("/A");
    await p.tick(8);
    assert.deepEqual([p.ran(), p.looked()], [[], []]);
    p.set({ closed: false, active: "vademecum" }); p.draw(); await idle();
    assert.equal(p.ran("draw").length, 1);
  });
}

for (const [how, out] of [["closed panel", { closed: true }], ["window out of sight", { windowVisible: false }]]) {
  panel(`a machine is not asked for a ${how}`, { machine: "vps" }, async p => {
    p.set({ ...out, looked: [] });
    await p.tick(8);
    assert.deepEqual(p.looked(), []);
  });
}

panel("a panel closed during a search runs nothing more, and searches again when opened", { trusted: ["/A", "/B"] }, async p => {
  const find = gate();
  p.set({ answer: tool({ find }), ran: [] });
  await p.goTo("/B");
  p.set({ closed: true });
  find.open(); await idle(); p.draw(); await idle();
  assert.deepEqual(p.ran(), []);
  p.set({ closed: false }); p.draw(); await idle();
  assert.match(p.text(), /accounting/);
});

const shell = { pane: "p", tab: "t", terminal: "t1", cwd: "/A" }, own = { pane: "v", tab: "t", terminal: null, mod: "vademecum", cwd: null };
const two = here => [{ id: "t", active: here }, { id: "u", active: !here }];

panel("an ordinary pane runs in the tab in front, and nothing in one behind", { props: {}, panes: [shell, own], tabs: two(true), machine: "vps" }, async p => {
  ready(p);
  p.set({ tabs: two(false), ran: [], looked: [] });
  await p.tick(8); await p.goTo("/B");
  assert.deepEqual([p.ran(), p.looked()], [[], []]);
  p.set({ tabs: two(true) }); await p.goTo("/A"); await p.tick(4);
  assert.equal(p.ran("draw").length, 1);
});

panel("opened over the window it runs, also when a pane of it stands in another tab", { props: { overlay: "o" }, panes: [shell, own], tabs: two(false) }, ready);

panel("a tab that holds nothing but the panel runs", { props: {}, panes: [own] }, ready);

panel("a place the app lists no pane for runs", { props: {}, panes: [shell] }, ready);

panel("a save is seen by itself: nothing is asked in between, and there is no Refresh", {}, async p => {
  assert.equal(p.node("refresh"), undefined);
  p.set({ ran: [], looked: [] });
  await p.tick(8);
  assert.deepEqual([p.ran(), p.looked()], [[], []]);
  await p.save();
  assert.equal(p.ran("draw").length, 1);
});

panel("a save while the spec is still being read is not missed, and is read once", {}, async p => {
  const draw = gate();
  p.set({ answer: tool({ draw }), ran: [] });
  await p.save(); await p.save(); await p.save();
  assert.equal(p.ran("draw").length, 1);
  draw.open(); await idle();
  assert.equal(p.ran("draw").length, 2);
});

panel("a project that changed while the panel was closed is read once when it is in front again", { trusted: ["/A", "/B"] }, async p => {
  p.set({ closed: true }); await p.save();
  p.set({ closed: false }); await p.goTo("/B");
  p.set({ ran: [] }); await p.goTo("/A");
  assert.equal(p.ran("draw").length, 1);
});

panel("going to a subfolder while the spec is being read reads it once", {}, async p => {
  const draw = gate();
  p.set({ answer: tool({ draw }), ran: [] });
  await p.save(); await p.goTo("/A/app");
  draw.open(); await idle();
  assert.equal(p.ran("draw").length, 1);
});

panel("a search that fails after a save waits for the next tick", {}, async p => {
  p.set({ answer: async () => { throw new Error("no sh"); }, looked: [] });
  await p.save();
  for (let i = 0; i < 10; i++) { p.draw(); await idle(); }
  assert.equal(p.looked().length, 1);
  assert.match(p.text(), /no sh/);
  p.set({ answer: tool() }); await p.tick();
  assert.equal(p.node("unrefreshed"), undefined);
});

panel("only the project in front is watched", { trusted: ["/A", "/B"] }, async p => {
  assert.deepEqual(p.watched(), ["/A/vademecum"]);
  await p.goTo("/B");
  assert.deepEqual(p.watched(), ["/B/vademecum"]);
  p.set({ finds: () => "\n\n" }); await p.goTo("/C");
  assert.deepEqual(p.watched(), []);
});

// Machines

panel("everything about a project on a machine is asked there", { machine: "vps" }, async p => {
  await click(p, "map-n_room");
  assert.deepEqual([...new Set([...p.looked(), ...p.ran()].map(({ on }) => on))], ["vps"]);
  assert.deepEqual(p.watched(), []);
});

panel("a machine is asked at every fourth tick, and never twice at once", { machine: "vps" }, async p => {
  p.set({ looked: [] });
  await p.tick(8);
  assert.equal(p.looked().length, 2);
  const find = gate();
  p.set({ answer: tool({ find }), looked: [], ran: [] });
  await p.tick(12);
  assert.equal(p.looked().length, 1, "one slower than the asking gets its time");
  find.open(); await idle();
  assert.equal(p.ran("draw").length, 1);
});

panel("asking a machine again leaves the answer on the screen until the new one is there", { machine: "vps" }, async p => {
  await click(p, "tab-scenarios", "scenario-ask_bot");
  const scenario = gate(), later = async (command, args) => ({ ...await tool({ scenario })(command, args), ...(args[0] === "scenario" && { stdout: "SECOND" }) });
  p.set({ answer: later });
  const ticks = p.tick(4);
  for (let i = 0; i < 100; i++) { assert.match(p.text(), /ANSWER scenario ask_bot/); await new Promise(setImmediate); }
  p.draw(); assert.match(p.text(), /ANSWER scenario ask_bot/);
  await ticks;
  assert.ok(p.ran("scenario").length > 1);
  scenario.open(); await idle();
  assert.match(p.text(), /SECOND/);
});

for (const [how, answer] of [["cannot be reached", async () => { throw new Error("unreachable"); }],
                             ["answers with a failure", async () => ({ code: 255, stdout: "", stderr: "unreachable" })]]) {
  panel(`a machine that ${how} for a moment does not take the spec away, and the panel says so`, { machine: "vps" }, async p => {
    p.set({ answer });
    await click(p, "refresh");
    ready(p);
    assert.match(p.text(), /unreachable/);
    assert.ok(p.node("unrefreshed"));
    p.set({ answer: tool() });
    await click(p, "refresh");
    assert.equal(p.node("unrefreshed"), undefined);
  });
}

panel("a machine that cannot be reached at first is asked again", { machine: "vps", answer: async () => { throw new Error("unreachable"); } }, async p => {
  assert.match(p.text(), /unreachable/);
  assert.ok(p.node("refresh"));
  p.set({ answer: tool() });
  await p.tick(4);
  ready(p);
});

// A bad state ends by itself

panel("a tool installed later is found", { finds: root => `${root}\n\n` }, async p => {
  assert.match(p.text(), /Neither a vademecum command/);
  assert.ok(p.node("refresh"));
  assert.deepEqual(p.ran(), []);
  p.set({ finds: root => `${root}\n/tool/vademecum\n` });
  await p.tick();
  ready(p);
  assert.equal(p.node("refresh"), undefined);
});

panel("a tool that moved is found again at the next save, and the open page stays", {}, async p => {
  await click(p, "tab-scenarios", "scenario-ask_bot");
  p.set({ ran: [], finds: root => `${root}\n/tool/2/vademecum\n`,
          answer: async (command, args) => { if (command === "/tool/vademecum") throw new Error("no such file"); return tool()(command, args); } });
  await p.save();
  assert.deepEqual([...new Set(p.ran().map(({ tool }) => tool))], ["/tool/2/vademecum"]);
  assert.equal(p.node("unrefreshed"), undefined);
  assert.ok(p.node("back"));
});

panel("a first reading that took too long is tried again", { answer: but({ draw: fails("timed out") }) }, async p => {
  assert.match(p.text(), /timed out/);
  assert.ok(p.node("refresh"));
  p.set({ answer: tool() });
  await p.tick();
  ready(p);
});

panel("a reading that failed is tried again, with what was read before on the screen", {}, async p => {
  p.set({ answer: but({ draw: fails("timed out") }) });
  await p.save();
  ready(p);
  assert.ok(p.node("unrefreshed"));
  assert.ok(p.node("refresh"));
  p.set({ answer: tool() });
  await p.tick();
  assert.equal(p.node("unrefreshed"), undefined);
});

panel("a question that failed once is asked again, but not at every drawing", {}, async p => {
  p.set({ ran: [], answer: but({ about: ([, name]) => name === "room" && fails("timed out")() }) });
  await click(p, "map-n_room");
  for (let i = 0; i < 20; i++) p.draw();
  await idle();
  assert.equal(p.ran("about").length, 1);
  assert.match(p.text(), /timed out/);
  assert.ok(p.node("refresh"));
  p.set({ answer: tool() });
  await p.tick();
  assert.match(p.text(), /ANSWER about room/);
  assert.doesNotMatch(p.text(), /timed out/);
});

panel("a broken spec shows the tool's message, until it is mended", { answer: but({ draw: () => ({ code: 1, stdout: "", stderr: "main.rb:7: unknown word" }) }) }, async p => {
  assert.match(p.text(), /does not load.*main\.rb:7: unknown word/);
  assert.ok(p.node("refresh"));
  p.set({ answer: tool() });
  await p.save();
  ready(p);
});

panel("a message the tool prints as its answer is shown too", { answer: but({ draw: () => ({ code: 1, stdout: "main.rb:9: said here", stderr: "" }) }) }, async p => {
  assert.match(p.text(), /does not load.*main\.rb:9: said here/);
});

panel("a vademecum that cannot run here is not a broken spec", { answer: but({ draw: () => ({ code: 69, stdout: "", stderr: "no Ruby 3.4" }) }) }, async p => {
  assert.match(p.text(), /cannot run here.*no Ruby 3\.4/);
});

panel("a project without a spec says so", { finds: () => "\n/tool/vademecum\n" }, async p => {
  assert.match(p.text(), /no vademecum spec/);
  assert.deepEqual(p.ran(), []);
});

// After the spec was read again

panel("an answer is asked again after a save, and a late one from before never replaces it", {}, async p => {
  const old = gate();
  p.set({ answer: async (command, args) => {
    if (args[0] !== "about" || args[1] !== "room") return tool()(command, args);
    await old.wait();
    return { code: 0, stdout: "OLD", stderr: "" };
  } });
  await click(p, "map-n_room");
  p.set({ answer: but({ about: () => ({ code: 0, stdout: "NEW", stderr: "" }) }) });
  await p.save();
  assert.match(p.text(), /NEW/);
  const asked = p.ran("about").length;
  old.open(); await idle();
  assert.match(p.text(), /NEW/);
  assert.equal(p.ran("about").length, asked, "nor is it asked once more");
});

panel("a page and a box that are gone from the spec are closed", {}, async p => {
  await click(p, "map-n_room", "tab-scenarios", "scenario-ask_bot");
  p.set({ specs: { A: ACCOUNTING } });
  await p.save();
  assert.equal(p.node("back"), undefined);
  await click(p, "tab-map");
  assert.equal(p.node("unselect"), undefined);
});

// Drawings

panel("a drawing is as wide as the panel in the app's own points, whatever the zoom", {}, async p => {
  await click(p, "tab-scenarios", "scenario-ask_bot");
  const width = async (zoom, size) => { p.set({ zoom }); await p.size(size); return p.image().set.w; };
  const plain = await width(1, 900);
  assert.ok(plain <= 900);
  assert.equal(await width(2, 1800), plain);
  assert.notEqual(await width(1, 1000), plain);
});

panel("a drawing never shrinks until nobody can read it", {}, async p => {
  await p.size(200);
  const smallest = p.image().set.w;
  assert.ok(smallest > 200);
  await p.size(120);
  assert.equal(p.image().set.w, smallest);
});

panel("a slow drawing for a width the panel no longer has is not shown", {}, async p => {
  await click(p, "tab-scenarios", "scenario-ask_bot");
  await p.size(900);
  const slow = gate();
  let first = true;
  p.set({ disk: async (name, path) => {
    if (first && name === "writeFile" && path.endsWith(".svg")) { first = false; await slow.wait(); }
    await new Promise(setImmediate); // a disk takes its time, so that a wrong picture would be seen
  } });
  await p.size(780); const before = p.image().set.w; await p.size(840);
  const now = p.image().set.w;
  assert.notEqual(now, before);
  slow.open();
  for (let i = 0; i < 50; i++) { await new Promise(setImmediate); assert.equal(p.image().set.w, now); }
});

panel("a drawing that cannot be made or kept says so", { specs: { A: CAMPFIRE.replace(/(## Map\n[^`]*```mermaid\n)[^`]*/, "$1nothing pele knows\n") } }, async p => {
  assert.match(p.text(), /drawing could not be made/);
  p.set({ specs: { A: CAMPFIRE }, disk: name => { if (name === "writeFile") throw new Error("disk full"); } });
  await p.save();
  assert.match(p.text(), /drawing could not be made.*disk full/);
});

// The keyboard

panel("everything that can be clicked is a button with a name", {}, async p => {
  const named = () => {
    for (const n of p.nodes().filter(n => n.on.on_click)) assert.ok(n.tag === "button" && n.set.accessibility_label, `${n.set.id} is a named button`);
  };
  named();
  await click(p, "map-n_room"); named();
  await click(p, "tab-scenarios"); named();
  await click(p, "scenario-ask_bot"); named();
});

panel("Escape goes back from wherever the keyboard is, and only Escape", {}, async p => {
  await click(p, "map-n_room");
  assert.equal(p.key("x"), true);
  assert.ok(p.node("unselect"));
  assert.equal(p.key("escape"), false, "used here, so it goes no further"); await idle();
  assert.equal(p.node("unselect"), undefined);
  await click(p, "tab-scenarios", "scenario-ask_bot");
  assert.equal(p.key("x"), true);
  assert.ok(p.node("back"));
  assert.equal(p.key("escape"), false); await idle();
  assert.equal(p.node("back"), undefined);
  assert.equal(p.key("escape"), true, "with nothing to go back from it is not ours");
});

panel("Escape does not close what is not on the screen", {}, async p => {
  await click(p, "map-n_room", "tab-scenarios");
  assert.equal(p.key("escape"), true);
  await click(p, "tab-map");
  assert.ok(p.node("unselect"));
});

panel("the keyboard stays in the panel when the pressed button goes away", { trusted: [] }, async p => {
  await click(p, "trust");
  assert.equal(p.focused(), "panel");
  for (const [before, pressed] of [["tab-scenarios", "scenario-ask_bot"], [null, "back"], ["tab-map", "map-n_room"], [null, "unselect"]]) {
    if (before) await click(p, before);
    await click(p, pressed);
    assert.ok(p.focused(), pressed);
  }
  await click(p, "map-n_room");
  p.focus("unselect");
  p.key("escape"); await idle();
  assert.equal(p.focused(), "panel");
  p.set({ answer: but({ draw: fails("timed out") }) }); await p.save();
  p.set({ answer: tool() });
  await click(p, "refresh");
  assert.equal(p.focused(), "panel");
});

panel("the panel takes the keyboard when the app gives it", {}, async p => {
  await p.command("other");
  assert.equal(p.focused(), null);
  await p.command("focus");
  assert.equal(p.focused(), "panel");
});
