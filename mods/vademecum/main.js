// What the project in front is, from its vademecum spec: its map, scenarios, states, who may do what, and what waits.
import { View, div, image } from "gpui-kit";
import { v_flex, h_flex, Button } from "gpui-base";
import { spaces, panes, focused, exec, watchFolder, theme, settings, checking, props, layout, window, nextCommand } from "herdr";
import { Project, locate, said } from "./project.js";
import { Pictures } from "./pictures.js";
import { permissions, nameOf, lines } from "./spec.js";
import { texts } from "./texts.js";

const TABS = ["map", "scenarios", "states", "who", "waits"];
const ASK_EVERY = 15000, MACHINE_EVERY = 4; // a machine is asked at every fourth of these ticks
const REMEMBERED = 20;

const child = (node, id) => node?.id === id ? node : (node?.children ?? []).reduce((found, next) => found ?? child(next, id), null);

export default class Vademecum extends View {
  init(_props, cx) {
    this.jobs = []; this.words = texts("en"); this.pictures = new Pictures();
    this.project = null; this.projects = new Map(); this.state = "loading"; // of the search, while there is no project
    this.tab = TABS.find(tab => tab === localStorage.getItem("tab")) ?? "map";
    this.focus = cx.focus_handle();
    this.follow();
    cx.spawn(async () => { for (;;) if (await nextCommand() === "focus") this.focus.focus(); });
    // A spec that appears, a machine, and a watch the system refused are seen only by asking again.
    let ticks = 0;
    cx.timer.every(ASK_EVERY, cx => {
      ticks += 1;
      if (checking() || !this.visible() || window()?.visible === false || !this.place?.cwd) return;
      if (this.settled() || this.project?.state === "trust") return;
      if (this.searching || (this.place.on && ticks % MACHINE_EVERY)) return;
      this.later(() => this.search()); cx.notify();
    });
  }

  // Everything slow waits here for the next render, which starts it with a timer of its own. In the app a task belongs to the
  // view that runs at that moment: only that one is redrawn by its cx, and only that one's props() it sees. A loop woken by a
  // promise would go on in whichever view comes next.
  later = job => { this.jobs.push(job); };

  work(cx) {
    for (const job of this.jobs.splice(0)) cx.spawn(async cx => { try { await job(cx); } finally { cx.notify(); } });
  }

  // This copy lives on while the side panel is closed or shows Files, and in a tab behind: then it runs nothing. A pane is
  // not told which one it is, so any vademecum pane in the tab in front counts; one over the window is always seen.
  visible() {
    const { dock, overlay } = props() ?? {};
    if (dock) return !child(layout(), dock)?.hidden && child(layout(), `${dock}-body`)?.active === "vademecum";
    const own = overlay ? [] : panes().filter(p => p.mod === "vademecum");
    const tab = spaces().find(s => s.active)?.tabs.find(t => t.active)?.id;
    return !own.length || own.some(p => p.tab === tab);
  }

  // Nothing is wrong and the next change is seen by itself.
  settled() { return Boolean(this.watching && this.project?.well); }

  // The folder in front. A mod pane has none, so while this panel is focused the terminal beside it stays the answer.
  location() {
    const at = focused(), space = spaces().find(s => s.active);
    const all = panes(), pane = all.find(p => p.pane === at?.pane);
    const beside = all.filter(p => p.tab === at?.tab && p.terminal && p.cwd);
    const kept = beside.find(p => p.pane === this.lastPane);
    const shown = pane?.terminal && pane.cwd ? pane : kept ?? beside[0];
    if (shown) this.lastPane = shown.pane;
    return { cwd: shown?.cwd ?? at?.cwd ?? space?.folder ?? null, on: space?.machine ?? null };
  }

  // Asked at every render, so it only compares; what there is to do goes to later().
  follow() {
    if (!this.visible()) return;
    const place = this.location();
    if (place.cwd !== this.place?.cwd || place.on !== this.place?.on) {
      this.place = place; this.searching = null;
      if (!this.project?.holds(place)) this.show(null, place.cwd ? "loading" : "none");
      if (place.cwd) this.later(() => this.search());
    } else if (this.project?.stale && !this.project.reading) {
      this.project.stale = false;
      this.later(() => this.search()); // not only read: the tool may have moved
    }
  }

  async search() {
    const { place } = this, search = this.searching = {};
    try {
      this.language ??= exec("sh", ["-c", 'echo "${LC_ALL:-${LC_MESSAGES:-$LANG}}"']).then(({ stdout }) => { this.words = texts(stdout); }, () => {});
      await this.language;
      const { root, tool } = await locate(place);
      if (this.searching !== search) return;
      if (!this.visible()) { this.place = null; return; } // so it is searched again when it is seen
      if (!root) { this.show(null, "none"); return; }
      const project = this.projects.get(Project.id(place.on, root)) ?? new Project({ on: place.on, root });
      project.tool = tool;
      this.show(project);
      this.watch(project); // before it is read, so that a save in the meantime is not missed
      await project.read();
    } catch (error) {
      if (this.searching !== search) return;
      if (this.project?.state === "ready") this.project.failed(error);
      else { this.show(null, "failed"); this.problem = said(error); }
    } finally { if (this.searching === search) this.searching = null; }
  }

  show(project, state = null) {
    if (this.project !== project) this.unwatch();
    this.project = project; this.state = state;
    if (!project) return;
    this.projects.delete(project.id); this.projects.set(project.id, project); // the last one shown stands last
    if (this.projects.size > REMEMBERED) this.projects.delete(this.projects.keys().next().value);
  }

  unwatch() { this.watching?.pending.cancel(); this.watching = null; }

  watch(project) {
    if (project.on || this.watching || checking()) return;
    const watch = this.watching = { pending: watchFolder(project.folder) };
    this.later(async cx => {
      try {
        while (this.watching === watch) {
          const paths = await watch.pending;
          if (this.watching !== watch) return;
          watch.pending = watchFolder(project.folder);
          // Read by the next render that is seen: at once, or when the panel is opened.
          if (paths.length) { project.stale = true; cx.notify(); }
        }
      } catch { if (this.watching === watch) this.watching = null; }
    });
  }

  trust(project) {
    this.focus.focus(); project.state = "loading";
    this.later(async () => {
      try { await project.trust(); } catch (error) { project.failed(error); return; }
      if (this.project === project) await this.search();
    });
  }

  // The box of the map that the drawer is open for.
  opened() { return this.project?.state === "ready" && !this.project.page && this.tab === "map" ? this.project.selected : null; }

  // Closes the page or the drawer, and says whether there was one.
  back(cx) {
    const { project } = this;
    if (project?.state === "ready" && project.page) project.page = null;
    else if (this.opened()) project.selected = null;
    else return false;
    this.focus.focus(); cx.notify();
    return true;
  }

  // A plain button of the app's own kind, so that the keyboard and a screen reader reach whatever a mouse does. It holds the
  // keyboard once pressed, so an action that takes it away gives the keyboard to the panel, or Escape would reach nobody.
  button(id, name, t, action, { hover = s => s.bg(t.hover), focus = s => s.bg(t.selected) } = {}) {
    return Button.new(id).accessibility_label(name).cursor_pointer().rounded(6).hover(hover).focus(focus)
      .on_click((_e, cx) => { action(cx); cx.notify(); });
  }

  small(id, name, text, t, action) {
    return this.button(id, name, t, action).h(24).min_w(24).px(7).flex_none().flex().items_center().justify_center().text_color(t.muted).child(text);
  }

  quiet(text, t) { return div().text_size(12).line_height(1.45).text_color(t.muted).child(text); }

  area(text, t) { return div().pt(8).text_size(11).text_color(t.dim).child(text); }

  answer(text, t) {
    if (text === null) return this.quiet("…", t);
    return v_flex().gap(2).text_size(12.5).line_height(1.45).children(lines(text).map(({ indent, text }, i) =>
      div().pl(indent * 5).min_h(text ? 0 : 6).text_color(i === 0 || /^\S.*:$/.test(text) ? t.foreground : t.muted)
        .when(i === 0, el => el.font_medium()).child(text)));
  }

  drawing(slot, drawing, t) {
    const { project } = this, map = drawing.kind === "map", room = Math.floor((this.width ?? 0) / 20) * 20 - 44;
    const picture = this.pictures.of(slot, drawing, { room, selected: map ? project.selected : null, t, later: this.later });
    if (picture?.error) return this.quiet(`${this.words.noPicture} ${picture.error}`, t);
    if (!picture?.path) return div().h(120);
    const { path, w, h, scale } = picture;
    return div().id(`${slot}-scroll`).w_full().h(h + 12).flex_none().overflow_x_scrollbar().child(
      div().relative().flex_none().w(w).h(h).child(image(path).w(w).h(h))
        .children(picture.boxes.map(box => Button.new(`${slot}-${box.id}`).accessibility_label(nameOf(box.id))
          .absolute().left(box.x * scale).top(box.y * scale).w(box.w * scale).h(box.h * scale)
          .rounded(6).cursor_pointer().border(1).border_color("#00000000").hover(s => s.border_color(t.accent)).focus(s => s.border_color(t.accent))
          .on_click((_e, cx) => { cx.stop_propagation(); project.selected = project.selected === box.id ? null : box.id; cx.notify(); }))));
  }

  rows(drawings, t) {
    return drawings.flatMap(({ kind, name, area, goal }, i) => [
      ...(area && area !== drawings[i - 1]?.area ? [this.area(area, t)] : []),
      this.button(`${kind}-${name}`, goal ? `${name}: ${goal}` : name, t, () => { this.focus.focus(); this.project.page = { kind, name }; })
        .w_full().py(5)
        .child(v_flex().w_full().gap(1).child(div().font_medium().child(name)).when(Boolean(goal), el => el.child(this.quiet(goal, t)))),
    ]);
  }

  // One row per action with those who may take it: a table of roles does not fit a side panel.
  permissions(t) {
    const chip = ({ name, always }) => div().px(6).py(1).rounded(5).text_size(11.5).border(1).border_color(t.border)
      .text_color(always ? t.foreground : t.muted).when(always, el => el.bg(t.raised)).child(always ? name : `${name} · ${this.words.if}`);
    return permissions(this.project.doc.who).flatMap(({ area, action, text, who }, i, all) => [
      ...(area && area !== all[i - 1]?.area ? [this.area(area, t)] : []),
      v_flex().py(5).gap(3).border_b(1).border_color(t.border).child(div().font_medium().child(action)).child(this.quiet(text, t))
        .child(h_flex().flex_wrap().gap(4).children(who.map(chip))),
    ]);
  }

  map(t) {
    const { project, words } = this, [map] = project.of("map");
    return [
      ...(project.about ? [div().pb(6).text_size(13).line_height(1.45).child(project.about)] : []),
      ...(map ? [this.quiet(words.mapMore, t), this.drawing("map", map, t)] : []),
    ];
  }

  scenarios(t) {
    const journeys = this.rows(this.project.of("journey"), t);
    const title = div().pt(18).pb(2).text_size(12).font_semibold().text_color(t.muted).child(this.words.journeys);
    return [...this.rows(this.project.of("scenario"), t), ...(journeys.length ? [title, ...journeys] : [])];
  }

  overview(t) {
    const { project } = this;
    const shown = {
      map: () => this.map(t), scenarios: () => this.scenarios(t), states: () => this.rows(project.of("states"), t),
      who: () => this.permissions(t), waits: () => project.status ? [this.answer(project.status, t)] : [],
    }[this.tab]();
    return shown.length ? shown : [this.quiet(this.words.nothing, t)];
  }

  page(t) {
    const { project } = this, drawing = project.find(project.page), command = drawing.kind === "states" ? "about" : "scenario";
    return [
      div().text_size(18).font_semibold().child(drawing.name),
      ...(drawing.goal ? [div().text_size(13.5).line_height(1.45).child(drawing.goal)] : []),
      div().h(6), this.drawing("page", drawing, t), div().h(6),
      this.answer(project.answer(command, drawing.name, this.later), t),
    ];
  }

  tabs(t) {
    return h_flex().id("tabs").h(36).flex_none().px(8).gap(2).items_center().overflow_x_scroll().border_b(1).border_color(t.border).children(TABS.map(tab =>
      this.button(`tab-${tab}`, this.words[tab], t, () => { this.tab = tab; localStorage.setItem("tab", tab); }).selected(this.tab === tab)
        .h(26).px(8).flex_none().flex().items_center().text_size(12.5)
        .text_color(this.tab === tab ? t.foreground : t.muted).when(this.tab === tab, el => el.bg(t.raised)).child(this.words[tab])));
  }

  // What the lit box of the map is, held at the bottom: under a tall map nobody would see it.
  drawer(t) {
    const { project, words } = this, name = nameOf(project.selected);
    return v_flex().h(260).flex_none().bg(t.surface).border_t(1).border_color(t.border)
      .child(h_flex().h(30).flex_none().pl(14).pr(10).items_center()
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(name))
        .child(this.small("unselect", words.close, "×", t, cx => this.back(cx))))
      .child(v_flex().id(`about-${name}`).flex_1().min_h(0).overflow_y_scrollbar().px(14).pb(12)
        .child(this.answer(project.answer("about", name, this.later), t)));
  }

  message(title, more, t) {
    return [div().pt(24).text_size(15).font_medium().child(title), ...(more ? [this.answer(more, t)] : [])];
  }

  body(state, t) {
    const { project, words } = this, problem = project?.problem ?? this.problem;
    switch (state) {
      case "ready": return project.page ? this.page(t) : this.overview(t);
      case "none": return this.message(words.none, words.noneMore, t);
      case "tool": return this.message(words.tool, problem || words.toolMore, t);
      case "broken": return this.message(words.broken, problem, t);
      case "failed": return this.message(words.failed, problem, t);
      case "trust": return [...this.message(words.trust, `${words.trustMore}\n${project.on ? `${project.on}: ` : ""}${project.folder}`, t),
        h_flex().pt(8).child(this.button("trust", words.read, t, () => this.trust(project),
          { hover: s => s.opacity(0.85), focus: s => s.border_color(t.accent) }) // the usual ones would hide the text
          .px(12).py(7).border(2).border_color(t.solid).bg(t.solid).text_color(t.solid_foreground).child(words.read))];
      default: return this.message(words.loading, "", t);
    }
  }

  render(cx) {
    this.follow();
    const t = theme(), { project, words } = this, state = project?.state ?? this.state, ready = state === "ready", page = ready ? project.page : null;
    const seen = page ? `page-${page.kind}-${page.name}` : `tab-${this.tab}`;
    const panel = v_flex().id("vademecum").track_focus(this.focus).size_full().min_h(0).overflow_hidden().bg(t.background).text_color(t.foreground).text_size(13)
      .on_key_down(({ key }, cx) => { if (key === "escape" && this.back(cx)) cx.stop_propagation(); })
      .on_size_change((size, cx) => { this.width = size.width / (settings().zoom || 1); cx.notify(); })
      .child(h_flex().h(34).flex_none().px(10).gap(4).items_center().border_b(1).border_color(t.border)
        .when(Boolean(page), el => el.child(this.small("back", words.back, `← ${words.back}`, t, cx => this.back(cx))))
        .child(div().flex_1().min_w(0).truncate().px(4).font_semibold().child(project?.doc?.product ?? project?.root.split("/").pop() ?? ""))
        .when(Boolean(this.place?.cwd) && state !== "loading" && state !== "trust" && !this.settled(), el => el.child(
          this.small("refresh", words.refresh, words.refresh, t, () => { this.focus.focus(); this.later(() => this.search()); }))))
      .when(ready && !page, el => el.child(this.tabs(t)))
      .when(Boolean(project?.unrefreshed), el => el.child(div().id("unrefreshed").flex_none().px(14).py(6).border_b(1).border_color(t.border)
        .child(this.quiet(`${words.unrefreshed} ${project.unrefreshed}`, t))))
      .child(v_flex().id(`body-${seen}`).flex_1().min_h(0).overflow_y_scrollbar().px(14).pt(12).pb(28).gap(4).children(this.body(state, t)))
      .when(Boolean(this.opened()), el => el.child(this.drawer(t)));
    if (this.jobs.length) cx.timer.after(0, cx => this.work(cx));
    return panel;
  }
}
