import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fixture } from "./app.mjs";
import { parseDrawing, permissions, nameOf, paint, boxes, light } from "../spec.js";
import { render } from "../pele.js";

const docs = { campfire: parseDrawing(fixture("campfire")), accounting: parseDrawing(fixture("accounting")) };

test("every drawing of the examples is found and drawn, with no colour left as a variable", () => {
  const count = kind => docs.campfire.drawings.filter(d => d.kind === kind).length;
  assert.deepEqual(["map", "states", "scenario", "journey"].map(count), [1, 2, 24, 2]);
  for (const doc of Object.values(docs)) for (const d of doc.drawings) assert.doesNotMatch(paint(render(d.code, { images: false, links: false }).svg, {}), /var\(--/, d.name);
});

test("every box of a map can be clicked, and lighting one changes the drawing", () => {
  for (const doc of Object.values(docs)) {
    const map = doc.drawings.find(d => d.kind === "map"), svg = paint(render(map.code, {}).svg, {});
    const ids = new Set([...svg.matchAll(/class="pele-(?:node|cluster)[^"]*" data-id="(n_[^"]+)"/g)].map(([, id]) => id));
    assert.deepEqual(new Set(boxes(svg).map(b => b.id)), ids);
    for (const id of ids) assert.notEqual(light(svg, map.code, id, "#123456"), svg);
  }
});

test("who may do what, with a condition or without", () => {
  const row = permissions(docs.campfire.who).find(r => r.action === "edit_message");
  assert.deepEqual(row.who.map(({ name, always }) => [name, always]), [["member", false], ["administrator", true], ["bot", false]]);
});

test("a pipe in a sentence moves no permission to another role", () => {
  const [row] = permissions("| area | action | | owner | clerk |\n|---|---|---|---|---|\n|  | `buy` | to buy a | b or c | yes |  |");
  assert.equal(row.text, "to buy a | b or c");
  assert.deepEqual(row.who.map(({ name, always }) => [name, always]), [["owner", true]]);
});

test("a pipe written as \\| is part of its cell, wherever it stands", () => {
  const [row] = permissions("| area | action | | a\\|b | clerk |\n|---|---|---|---|---|\n| x\\|y | `buy` | to buy a \\| b\\|c | yes | if |");
  assert.deepEqual(row, { area: "x|y", action: "buy", text: "to buy a | b|c",
    who: [{ name: "a|b", always: true, mark: "yes" }, { name: "clerk", always: false, mark: "if" }] });
});

test("a line break in a sentence takes no permission away", () => {
  const rows = permissions("about it\n\n| area | action | | owner |\n|---|---|---|---|\n|  | `buy` | to buy\nmuch | yes |\n|  | `sell` | to sell |  |");
  assert.deepEqual(rows.map(({ action, text, who }) => [action, text, who.length]), [["buy", "to buy much", 1], ["sell", "to sell", 0]]);
});

test("a box lights the arrows that start and those that end there, and no others", () => {
  const { code } = docs.campfire.drawings.find(d => d.kind === "map"), svg = paint(render(code, {}).svg, {});
  const arrows = [...code.matchAll(/^\s*(n_\w+) (?:--|-\.) .* (?:-->|\.->) (n_\w+)\s*$/gm)].map(([, from, to]) => [from, to]);
  const lit = id => light(svg, code, id, "#123456").match(/<g class="pele-edge"[^>]* stroke="#123456"/g)?.length ?? 0;
  assert.ok(arrows.length);
  for (const id of new Set(arrows.flat())) assert.equal(lit(id), arrows.filter(ends => ends.includes(id)).length, id);
});

test("names written in hex come back", () => {
  assert.equal(nameOf("n_invoice"), "invoice");
  assert.equal(nameOf("n__c582c3b377"), "łów");
});

const found = (body) => async () => {
  const { FIND } = await import("../project.js");
  const home = mkdtempSync(join(tmpdir(), "vademecum-find-"));
  const run = (folder, env = {}) => execFileSync("sh", ["-c", FIND, "vademecum", folder], { env: { ...process.env, HOME: "/nowhere", ...env }, timeout: 3000, encoding: "utf8" });
  const write = (path, text) => { mkdirSync(dirname(`${home}/${path}`), { recursive: true }); writeFileSync(`${home}/${path}`, text); };
  try { body({ home, run, write, root: folder => run(folder).split("\n")[0] }); } finally { rmSync(home, { recursive: true, force: true }); }
};
const PRODUCT = 'product :shop, "a shop"\n';

test("the finder: up to the root of the repository, only a real spec, and no path it cannot be sure of", found(({ home, root, write }) => {
  for (const [name, text] of [["a", PRODUCT], ["other", "puts 1\n"], ["a\nb", PRODUCT]]) {
    write(`${name}/vademecum/main.rb`, text); mkdirSync(`${home}/${name}/.git`); mkdirSync(`${home}/${name}/app/models`, { recursive: true });
  }
  assert.equal(root(`${home}/a/app/models`), `${home}/a`);
  assert.equal(root(`${home}/other/app`), "");
  assert.equal(root(`${home}/a\nb/app`), "");
  assert.equal(root("."), "");
  assert.equal(root("~/a"), "");
}));

test("the finder: a spec in folders is found, as the tool loads it", found(({ home, root, write }) => {
  write("a/vademecum/shop/deep/main.rb", PRODUCT);
  assert.equal(root(`${home}/a`), `${home}/a`);
  write("b/vademecum/.hidden/main.rb", PRODUCT); write("b/vademecum/notes.md", PRODUCT);
  assert.equal(root(`${home}/b`), "");
}));

test("the finder: a repository that is called vademecum is not the spec of the folder it lies in", found(({ home, root, write }) => {
  write("work/vademecum/examples/shop/main.rb", PRODUCT); write("work/vademecum/.git/HEAD", "");
  assert.equal(root(`${home}/work`), "");
  write("work/vademecum/main.rb", PRODUCT);
  assert.equal(root(`${home}/work`), `${home}/work`, "unless it is a spec kept in a repository of its own");
}));

test("the finder: an unpacked copy of the tool is not the spec of the folder it lies in", found(({ home, root, write }) => {
  write("work/vademecum/examples/shop/main.rb", PRODUCT); write("work/vademecum/bin/vademecum", "");
  assert.equal(root(`${home}/work`), "");
}));

test("the finder: ends well also with no tool, and finds the plugin", found(({ home, run, write }) => {
  const at = `${home}/plugins/vademecum/vademecum/1.0.0`, PATH = "/usr/bin:/bin";
  assert.equal(run(home, { PATH }), "\n\n");
  write(".claude/plugins/installed_plugins.json", `{ "installPath": "${at}" }`);
  write("plugins/vademecum/vademecum/1.0.0/bin/vademecum", ""); chmodSync(`${at}/bin/vademecum`, 0o755);
  assert.equal(run(home, { PATH, HOME: home }), `\n${at}/bin/vademecum\n`);
}));
