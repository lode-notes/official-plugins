export const inlineBoardStyle = `
.lode-kanban { display: grid; gap: .65rem; min-width: 0; margin-block: .55rem; }
.lode-kanban-toolbar, .lode-kanban-badges { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; }
.lode-kanban-toolbar input { flex: 1 1 10rem; min-width: 0; }
.lode-kanban-status:empty { display: none; }
.lode-kanban-status { color: var(--danger, var(--text)); }
.lode-kanban-columns {
  display: flex;
  align-items: flex-start;
  gap: .6rem;
  overflow-x: auto;
  padding: .25rem .2rem .7rem;
}
.lode-kanban-lane {
  box-sizing: border-box;
  flex: 1 0 min(15rem, 85%);
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: var(--lode-control-radius, .45rem);
  padding: .55rem;
  background: var(--sidebar, transparent);
}
.lode-kanban-lane-title, .lode-kanban-card-title { display: flex; align-items: start; gap: .4rem; }
.lode-kanban-lane-title > h3, .lode-kanban-card-title > span {
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
  font-size: inherit;
}
.lode-kanban-count { color: var(--muted); font-size: .85em; font-weight: normal; }
.lode-kanban-lane > ul { list-style: none; padding: 0; margin: .5rem 0; display: grid; gap: .4rem; }
.lode-kanban-lane > p { margin: .5rem 0; color: var(--muted); }
.lode-kanban-card {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: var(--lode-control-radius, .35rem);
  background: var(--panel, transparent);
  padding: .45rem;
}
.lode-kanban-card[draggable="true"] { cursor: grab; }
.lode-kanban-card input[type="checkbox"] { flex-shrink: 0; margin: .25em 0 0; }
.lode-kanban-card input:checked + span { color: var(--muted); }
.lode-kanban-detail { margin-top: .25rem; white-space: pre-wrap; overflow-wrap: anywhere; }
.lode-kanban-badges { margin-top: .35rem; }
.lode-kanban-badges > * {
  border-radius: var(--lode-control-radius, .35rem);
  border: 1px solid var(--line);
  color: var(--muted);
  padding: .05em .45em;
  font-size: .82em;
  overflow-wrap: anywhere;
}
.lode-kanban .is-drop-target { border-color: var(--accent); box-shadow: inset 0 2px var(--accent); }
.lode-kanban-actions { margin: 0; flex-shrink: 0; }
.lode-kanban-actions > summary { cursor: pointer; color: var(--muted); font-size: .8em; }
.lode-kanban-actions > div { display: grid; gap: .25rem; max-width: 8rem; margin-block: .25rem; }
.lode-kanban button, .lode-kanban select { white-space: normal; }
.lode-kanban-form { display: flex; flex-wrap: wrap; gap: .5rem; }
.lode-kanban-form :is(input, textarea, p) { flex-basis: 100%; margin: 0; }
`;
