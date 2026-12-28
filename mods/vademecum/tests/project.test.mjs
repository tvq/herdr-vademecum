import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { start, consent } from "./app.mjs";
const { Project, locate } = await import("../project.js"); // after the app stands in

const project = root => new Project({ on: null, root });
const desk = (name, options, body) => test(name, async () => {
  const d = start(options);
  try { await body(d, () => JSON.parse(readFileSync(d.list, "utf8"))); } finally { d.end(); }
});

desk("a consent is added to those there are, also to one another panel writes at the same moment", { trusted: ["/X"] }, async ({ app }, list) => {
  let first = true;
  app.disk = async name => { if (first && name === "writeTextFile") { first = false; await project("/B").trust(); } };
  await project("/A").trust();
  assert.deepEqual(new Set(list()), new Set(["/X", "/A", "/B"].map(root => consent(root))));
  await project("/A").trust();
  assert.equal(list().length, 3);
});

desk("the first consent makes the list", { trusted: null }, async (_d, list) => {
  await project("/A").trust();
  assert.deepEqual(list(), [consent("/A")]);
});

for (const text of ["[oops", "{}", ""]) desk(`a list of consents holding ${JSON.stringify(text)} is never written over`, {}, async ({ list }) => {
  writeFileSync(list, text);
  await assert.rejects(project("/A").trust(), /trusted\.json/);
  assert.equal(readFileSync(list, "utf8"), text);
});

desk("the tool does not run without consent", { trusted: [] }, async ({ app }) => {
  await assert.rejects(async () => project("/A").ask("draw"));
  assert.deepEqual(app.ran, []);
});

desk("a search that failed is not a project without a spec", { answer: async () => ({ code: 127, stdout: "", stderr: "sh: gone" }) }, async () => {
  await assert.rejects(locate({ cwd: "/A", on: "vps" }), /sh: gone/);
});

desk("a search that failed without a word says with what", { answer: async () => ({ code: 127, stdout: "", stderr: "" }) }, async () => {
  await assert.rejects(locate({ cwd: "/A", on: null }), /127/);
});
