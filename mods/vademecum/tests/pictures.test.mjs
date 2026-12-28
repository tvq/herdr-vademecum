import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { start } from "./app.mjs";
const { Pictures } = await import("../pictures.js"); // after the app stands in

const t = { background: "#ffffff", foreground: "#000000", muted: "#777777", raised: "#eeeeee", surface: "#dddddd", dim: "#999999", accent: "#0000ff" };
const drawing = name => ({ kind: "scenario", name, code: `flowchart LR\n  n_a["${name}"] --> n_b["b"]` });
const NOON = Date.parse("2027-03-10T12:00:00Z"), DAY = 24 * 60 * 60 * 1000;

const desk = (name, body) => test(name, async () => {
  const d = start({ trusted: [] }), data = `${d.home}/data/vademecum`;
  mock.timers.enable({ apis: ["Date"], now: NOON });
  const show = async (pictures, name) => {
    const jobs = [];
    pictures.of("page", drawing(name), { room: 400, t, later: job => jobs.push(job) });
    for (const job of jobs) await job();
    return pictures.of("page", drawing(name), { room: 400, t, later: () => assert.fail("made twice") });
  };
  const there = picture => { assert.equal(picture.error, undefined); return existsSync(`${d.home}/${picture.path}`); };
  try { await body({ ...d, data, show, there }); } finally { mock.timers.reset(); d.end(); }
});

desk("pictures of days gone by are removed, however many, and so are those of the version before", async ({ data, show, there }) => {
  for (let i = 0; i < 250; i++) writeFileSync(`${data}/${i}.svg`, "<svg/>");
  const pictures = new Pictures(), old = await show(pictures, "one");
  assert.ok(there(old));
  assert.deepEqual(readdirSync(data).sort(), ["pictures", "trusted.json"]);
  mock.timers.setTime(NOON + 2 * DAY);
  assert.ok(there(await show(pictures, "two")));
  assert.equal(there(old), false);
  assert.equal(readdirSync(`${data}/pictures`).length, 1);
});

desk("a picture another panel shows stays, also over midnight", async ({ show, there }) => {
  const here = new Pictures(), other = new Pictures(), shown = await show(other, "one");
  mock.timers.setTime(NOON + DAY);
  await show(here, "two");
  assert.ok(there(shown), "what was made yesterday stays");
  const again = await show(other, "one");
  mock.timers.setTime(NOON + 2 * DAY);
  await show(here, "three");
  assert.ok(there(again), "a panel drawn since has it from that day");
});

desk("a cleanup that fails fails no picture, and what can be removed is", async ({ app, data, show, there }) => {
  for (const day of ["2027-01-01", "2027-01-02"]) { mkdirSync(`${data}/pictures/${day}`, { recursive: true }); writeFileSync(`${data}/pictures/${day}/x.svg`, ""); }
  app.disk = (name, path) => { if (name === "rmdir" && path.endsWith("2027-01-01")) throw new Error("busy"); };
  assert.ok(there(await show(new Pictures(), "one")));
  assert.deepEqual(readdirSync(`${data}/pictures`), ["2027-01-01", "2027-03-10"]);
  app.disk = name => { if (name === "readdir") throw new Error("no"); };
  mock.timers.setTime(NOON + 5 * DAY);
  assert.ok(there(await show(new Pictures(), "two")));
});
