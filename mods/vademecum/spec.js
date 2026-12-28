// What the panel reads out of vademecum's answers and pele's pictures. No app calls, so Node can test it.

/** The document of `vademecum draw`, taken apart: its title, the table of who may do what, and every drawing. */
export function parseDrawing(text) {
  const doc = { product: "", who: "", drawings: [] };
  let h2 = "", h3 = "", h4 = "", goal = "", code = null;
  const who = [];
  for (const line of text.split("\n")) {
    if (code) {
      if (line.startsWith("```")) {
        const kind = { Map: "map", States: "states", Scenarios: "scenario", Journeys: "journey" }[h2];
        if (kind) doc.drawings.push({ kind, name: h4 || h3, area: h4 ? h3 : "", goal, code: code.join("\n") });
        code = null;
      } else code.push(line);
      continue;
    }
    const heading = line.match(/^(#{1,4}) (.*)$/);
    if (heading) {
      const [, marks, title] = heading;
      if (marks.length === 1) doc.product = title.replace(/: diagrams$/, "");
      if (marks.length === 2) { h2 = title; h3 = h4 = ""; }
      if (marks.length === 3) { h3 = title; h4 = ""; }
      if (marks.length === 4) h4 = title;
      goal = "";
    } else if (line.startsWith("```mermaid")) code = [];
    else if (h2 === "Who may do what") who.push(line);
    else if (line.trim() && !goal) goal = line.trim();
  }
  doc.who = who.join("\n").trim();
  return doc;
}

/** The table of who may do what as rows: the action, its sentence and who may take it, always or under a condition. */
export function permissions(table) {
  const cells = row => row.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/)
    .map(cell => cell.trim().replace(/^`(.*)`$/, "$1").replace(/\\\|/g, "|").replace(/\s*\n\s*/g, " "));
  const rows = table.split(/\n(?=\|)/).filter(row => row.startsWith("|")).map(cells);
  const [[, , , ...roles] = [], , ...body] = rows;
  // Older versions of vademecum write a pipe and a line break in a sentence as they are, newer ones a pipe as \|. So a row
  // ends where a line starts with a pipe, and the marks are taken from the end.
  return body.map(([area, action, ...rest]) => ({ area, action, text: rest.slice(0, rest.length - roles.length).join(" | "),
    who: rest.slice(rest.length - roles.length).map((mark, i) => ({ name: roles[i], always: mark === "yes", mark })).filter(({ mark }) => mark) }));
}

/** The sentence that says what the product is: the second line of `about PRODUCT`. */
export const definition = about => about.split("\n")[1]?.trim() ?? "";

/** The name in the spec behind a node of the map (`n_invoice`; other than plain words are written in hex). */
export function nameOf(id) {
  const name = id.replace(/^n_/, "");
  if (!/^_([0-9a-f]{2})+$/.test(name)) return name;
  try { return decodeURIComponent(name.slice(1).replace(/../g, "%$&")); } catch { return name; }
}

/** Pele colors its SVG with CSS variables, which the app's image loader does not know: write the colors in. */
export function paint(svg, colors) {
  const local = {};
  return svg
    .replace(/var\(--pele-([a-z0-9-]+),([^)]*)\)/g, (_, key, fallback) => colors[key] ?? fallback)
    .replace(/(--_[a-z]+):([^;"]+);?/g, (_, key, value) => { local[key] = value; return ""; })
    .replace(/var\((--_[a-z]+)\)/g, (all, key) => local[key] ?? all)
    .replace(/style="rx:([\d.]+)px"/g, 'rx="$1"');
}

/** The boxes of the map, places around their things first, so that a thing lies above its place. */
export function boxes(svg) {
  const out = [], number = "(-?[\\d.]+)";
  const rect = `<rect x="${number}" y="${number}" width="${number}" height="${number}"`;
  for (const [, id, x, y, w, h] of svg.matchAll(new RegExp(`<g class="pele-cluster" data-id="(n_[^"]+)">${rect}`, "g"))) {
    out.push({ id, x: +x, y: +y, w: +w, h: +h });
  }
  const node = new RegExp(`<g class="pele-node[^"]*" data-id="(n_[^"]+)" transform="translate\\(${number},${number}\\)">${rect}`, "g");
  for (const [, id, dx, dy, x, y, w, h] of svg.matchAll(node)) out.push({ id, x: +dx + +x, y: +dy + +y, w: +w, h: +h });
  return out;
}

/** Lights one box of the map and every arrow that touches it. */
export function light(svg, code, id, accent) {
  const touching = [];
  for (const line of code.split("\n")) {
    const ends = line.match(/^\s*(n_\w+) (?:--|-\.) .* (?:-->|\.->) (n_\w+)\s*$/);
    if (ends && (ends[1] === id || ends[2] === id)) touching.push(`L_${ends[1]}_${ends[2]}_`);
  }
  const touches = edge => touching.some(start => edge.startsWith(start) && /^\d+$/.test(edge.slice(start.length)));
  return svg
    .replace(/<g class="pele-edge" data-id="([^"]+)">(.*?)<\/g>/g, (all, edge, inside) => !touches(edge) ? all
      : `<g class="pele-edge" data-id="${edge}" stroke="${accent}" stroke-width="2">${inside.replace(/fill="(?!none)[^"]*"/g, `fill="${accent}"`)}</g>`)
    .replace(/(<g class="pele-(?:node|cluster)[^"]*" data-id="([^"]+)"[^>]*><rect[^>]*?) stroke="[^"]*"/g, (all, start, box) =>
      box === id ? `${start} stroke="${accent}" stroke-width="2"` : all);
}

/** The size the app draws the SVG at before it scales it; larger than shown keeps it sharp. */
export const sized = (svg, width, height) =>
  svg.replace(/(<svg [^>]*?) width="[^"]*" height="[^"]*"/, `$1 width="${Math.round(width)}" height="${Math.round(height)}"`);

/** An answer as lines with their indent, so that a long line wraps under itself. */
export const lines = text => text.trimEnd().split("\n").map(line => ({ indent: line.search(/\S|$/), text: line.trim() }));
