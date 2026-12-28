// The one change to the app's tab bar: a third panel button and a key that does the same. Runs next to the vademecum mod.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { show } from "../../vademecum/tests/app.mjs";

const { default: Tabs } = await import("../main.js"); // after the app stands in
const layout = (hidden, active, ...held) => ({ id: "root", children: [{ id: "panel", hidden, children: [
  { id: "panel-body", active, children: ["files", "changes", ...held].map(id => ({ id })) }] }] });
const bar = (name, options, body) => test(name, async () => {
  const p = await show(Tabs, { props: {}, ...options });
  try { await body(p); } finally { p.end(); }
});
const OPEN = [["layout.select", { stack: "panel-body", child: "vademecum" }], ["layout.show", { id: "panel" }]], CLOSE = [["layout.hide", { id: "panel" }]];

for (const [how, press] of [["key", p => p.command("vademecum")], ["button", p => p.click("panel-vademecum")]]) {
  bar(`the ${how} opens the side panel on Vademecum, also over Files`, { layout: layout(false, "files", "vademecum") }, async p => {
    await press(p);
    assert.deepEqual(p.commands(), OPEN);
  });
  bar(`the ${how} opens a closed side panel`, { layout: layout(true, "vademecum", "vademecum") }, async p => {
    await press(p);
    assert.deepEqual(p.commands(), OPEN);
  });
  bar(`the ${how} closes the side panel that shows Vademecum`, { layout: layout(false, "vademecum", "vademecum") }, async p => {
    await press(p);
    assert.deepEqual(p.commands(), CLOSE);
  });
}

bar("in a layout without the panel there is no button, and the key does nothing", { layout: layout(false, "files") }, async p => {
  assert.ok(p.node("panel-files"));
  assert.equal(p.node("panel-vademecum"), undefined);
  await p.command("vademecum");
  assert.deepEqual(p.commands(), []);
});

bar("another command does nothing", { layout: layout(true, "files", "vademecum") }, async p => {
  await p.command("focus");
  assert.deepEqual(p.commands(), []);
});

test("it is not listed under the name of the app's own tab bar", () => {
  const { title } = JSON.parse(readFileSync(new URL("../mod.json", import.meta.url), "utf8"));
  assert.notEqual(title, "Sheet tabs");
});
