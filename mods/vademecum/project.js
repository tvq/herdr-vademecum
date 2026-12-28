// One project with a vademecum spec: where it is, whether the person let it run, and what its spec answered.
import * as fs from "fs/promises";
import { exec, appHome, readTextFile, writeTextFile } from "herdr";
import { parseDrawing, definition } from "./spec.js";

export const DATA = "data/vademecum";
const TRUSTED = `${DATA}/trusted.json`;

// Prints the root of the project with a spec (or nothing) and the tool (or nothing). It looks from the folder up to the
// root of the repository, and takes a vademecum/ folder only when a file in it names a product, in its folders too, as
// the tool loads them; but a repository that is itself called vademecum, or a copy of the tool, is no spec of the folder
// it lies in. A folder that is not a full path, or has a line break in it, is refused: the two lines printed here decide
// what is run.
export const FIND = `
product='^ *product[ (]'
spec() {
  [ -e "$1/bin/vademecum" ] && return 1
  grep -qsE "$product" "$1"/*.rb && return
  [ -d "$1" ] && [ ! -e "$1/.git" ] && [ -n "$(find -H "$1" -name '.*' -prune -o -name '*.rb' \\( -type f -o -type l \\) \\
    -exec grep -lsE "$product" {} + 2>/dev/null | head -n 1)" ]
}
d=$1 root=
case $d in *"
"*) d= ;; esac
while :; do
  case $d in /*) ;; *) break ;; esac
  if spec "$d/vademecum"; then root=$d; break; fi
  if [ -e "$d/.git" ] || [ "$d" = / ] || [ "$d" = "$HOME" ]; then break; fi
  d=$(dirname "$d")
done
printf '%s\\n' "$root"
tool=$(command -v vademecum)
if [ -z "$tool" ]; then
  at=$(grep -o '"installPath": *"[^"]*/vademecum/vademecum/[^"]*"' "$HOME/.claude/plugins/installed_plugins.json" 2>/dev/null | tail -n 1 | sed 's/.*: *"//; s/"$//')
  [ -n "$at" ] && [ -x "$at/bin/vademecum" ] && tool=$at/bin/vademecum
fi
printf '%s\\n' "$tool"`;

/** The project a folder belongs to, on this computer or on a machine: its root and the tool, each empty if not found. */
export async function locate({ cwd, on }) {
  const { code, stdout, stderr } = await exec("sh", ["-c", FIND, "vademecum", cwd], { on });
  if (code !== 0) throw new Error(stderr.trim() || `sh: ${code}`);
  const [root = "", tool = ""] = stdout.split("\n");
  return { root, tool };
}

export const said = error => String(error?.message ?? error);

// In a file, not in localStorage: that is kept apart for every set of props.
const trustedFile = () => `${appHome()}/${TRUSTED}`;

function trustedIn(text) {
  if (text === null) return [];
  let list;
  try { list = JSON.parse(text); } catch {}
  if (!Array.isArray(list)) throw new Error(`${trustedFile()} is not a list of projects. Mend or remove it.`);
  return list;
}

const UNTRUSTED = new Error("not trusted");

export class Project {
  static id = (on, root) => JSON.stringify([on, root]);

  constructor({ on, root }) {
    this.on = on; this.root = root; this.tool = ""; this.id = Project.id(on, root);
    this.state = "loading"; // then trust, tool, broken, failed or ready
    this.doc = null; this.page = null; this.selected = null;
    this.answers = new Map(); this.round = 0;
  }

  get folder() { return `${this.root}/vademecum`; }

  holds({ cwd, on }) { return on === this.on && (cwd === this.root || Boolean(cwd?.startsWith(`${this.root}/`))); }

  get well() { return this.state === "ready" && !this.unrefreshed; }

  // The one place where the tool runs, so the one place that must know of the consent: reading a spec runs its Ruby.
  async ask(command, ...names) {
    if (!trustedIn(await readTextFile(trustedFile())).includes(this.id)) throw UNTRUSTED;
    return exec(this.tool, [command, ...names, this.folder], { cwd: this.root, on: this.on });
  }

  async trust() {
    await fs.mkdir(`${appHome()}/${DATA}`, { recursive: true });
    for (;;) {
      const before = await readTextFile(trustedFile()), list = trustedIn(before);
      if (list.includes(this.id)) return;
      try { await writeTextFile(trustedFile(), JSON.stringify([...list, this.id], null, 2), before); return; }
      // Another panel wrote in the meantime: add to what it wrote.
      catch (error) { if (await readTextFile(trustedFile()) === before) throw error; }
    }
  }

  // Reads the spec. What changes while it reads makes it stale again, and a stale one is read by the next render.
  async read() {
    if (this.reading) return;
    this.reading = true; this.stale = false;
    try { await this.readOnce(); this.unrefreshed = null; }
    catch (error) { this.failed(error); }
    finally { this.reading = false; }
  }

  failed(error) {
    if (error === UNTRUSTED) this.state = "trust";
    // What was read before is still the best answer there is.
    else if (this.state === "ready") this.unrefreshed = said(error);
    else { this.state = "failed"; this.problem = said(error); }
  }

  async readOnce() {
    if (!this.tool) { this.state = "tool"; this.problem = ""; return; }
    const drawn = await this.ask("draw");
    if (drawn.code !== 0) {
      this.state = drawn.code === 69 ? "tool" : "broken";
      this.problem = (drawn.stderr || drawn.stdout).trim();
      return;
    }
    const doc = parseDrawing(drawn.stdout);
    const [about, status] = await Promise.all([this.ask("about", doc.product), this.ask("status")]);
    this.doc = doc; this.state = "ready"; this.round += 1;
    this.about = about.code === 0 ? definition(about.stdout) : "";
    this.status = status.code === 0 ? status.stdout : "";
    if (this.page && !this.find(this.page)) this.page = null;
    if (this.selected && !new RegExp(`\\b${this.selected}\\b`).test(this.of("map")[0]?.code)) this.selected = null;
  }

  of(kind) { return this.doc.drawings.filter(d => d.kind === kind); }

  find({ kind, name }) { return this.of(kind).find(d => d.name === name); }

  // What vademecum says of one name. After the spec was read again the old answer stays until the new one is there. A
  // question that failed makes the project unrefreshed, so it is asked again after the next reading, not at every render.
  answer(command, name, later) {
    const key = `${command} ${name}`, known = this.answers.get(key), round = this.round;
    if (known?.round === round) return known.text;
    this.answers.set(key, { round, text: known?.text ?? null });
    later(async () => {
      try {
        const { code, stdout, stderr } = await this.ask(command, name);
        if (this.answers.get(key).round === round) this.answers.set(key, { round, text: code === 0 ? stdout : stderr });
      } catch (error) { this.failed(error); }
    });
    return known?.text ?? null;
  }
}
