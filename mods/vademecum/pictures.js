// The drawings as pictures: pele draws the SVG, the app shows it from a file in its own folder.
import * as fs from "fs/promises";
import { createHash } from "crypto";
import { appHome, checking, fonts } from "herdr";
import { render as draw } from "./pele.js";
import { paint, boxes, light, sized } from "./spec.js";
import { DATA, said } from "./project.js";

const PICTURES = `${DATA}/pictures`; // in it a folder for every day
const DAY = 24 * 60 * 60 * 1000;
const SMALLEST = 0.6; // below this nobody reads the names, so from there on the picture scrolls sideways
const SANS = ["Arial", "Liberation Sans", "Helvetica", "Noto Sans", "DejaVu Sans"];

const day = ago => new Date(Date.now() - ago * DAY).toISOString().slice(0, 10);

export class Pictures {
  constructor() { this.shown = new Map(); this.sans = SANS.find(name => fonts().includes(name)) ?? "sans-serif"; }

  colors(t) {
    const font = `'${this.sans}'`;
    return { bg: t.background, fg: t.foreground, muted: t.muted, line: t.muted, surface: t.raised, "surface-alt": t.surface,
             border: t.dim, accent: t.accent, radius: "6px", font, "font-mono": font };
  }

  // The picture of a drawing in this room. While the same drawing is made again (another width or color, another box
  // lit), the picture before it stays; another drawing never stands in for it. On a new day it is made again, in the
  // folder of that day, so that the old folders can go.
  of(slot, drawing, { room, selected = null, t, later }) {
    const colors = this.colors(t), sign = JSON.stringify([drawing.code, room, selected, colors, day(0)]), before = this.shown.get(slot);
    if (before?.sign === sign || room <= 0) return before;
    const keep = picture => { this.shown.set(slot, { ...picture, code: drawing.code, sign }); };
    keep(before?.code === drawing.code ? before : {});
    try {
      const { svg, ...picture } = this.make(drawing, room, selected, colors, t.accent);
      later(async () => {
        try { if (!checking()) await store(picture.path, svg); }
        catch (error) { picture.error = said(error); }
        if (this.shown.get(slot)?.sign === sign) keep(picture);
      });
    } catch (error) { keep({ error: said(error) }); }
    return this.shown.get(slot);
  }

  make(drawing, room, selected, colors, accent) {
    const drawn = draw(drawing.code, { fontFamily: colors.font, images: false, links: false });
    const scale = Math.max(SMALLEST, Math.min(1, room / drawn.width));
    const w = drawn.width * scale, h = drawn.height * scale, sharp = Math.min(2, 4096 / Math.max(w, h));
    const painted = paint(drawn.svg, colors);
    const svg = sized(selected ? light(painted, drawing.code, selected, accent) : painted, w * sharp, h * sharp);
    const path = `${PICTURES}/${day(0)}/${createHash("sha256").update(svg).digest("hex").slice(0, 24)}.svg`;
    return { svg, path, w, h, scale, boxes: drawing.kind === "map" ? boxes(painted) : [] };
  }
}

async function store(path, svg) {
  const file = `${appHome()}/${path}`, folder = file.slice(0, file.lastIndexOf("/"));
  if (await fs.exists(file)) return;
  const first = !await fs.exists(folder);
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(file, svg);
  if (first) await sweep().catch(() => {});
}

// Removes the pictures from before yesterday, and those that lay beside the folders in an earlier version of the panel.
async function sweep() {
  const data = `${appHome()}/${DATA}`, pictures = `${appHome()}/${PICTURES}`, oldest = day(1);
  const remove = (folder, names) => Promise.allSettled(names.map(name => fs.unlink(`${folder}/${name}`)));
  await remove(data, (await fs.readdir(data)).filter(name => name.endsWith(".svg")));
  for (const old of (await fs.readdir(pictures)).filter(name => name < oldest)) {
    const folder = `${pictures}/${old}`;
    try { await remove(folder, await fs.readdir(folder)); await fs.rmdir(folder); } catch {}
  }
}
