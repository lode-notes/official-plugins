import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());
const { TaskIndex, scanTasks, applyTaskEdits, blockedTasks, changeTaskStatus, editTaskDetails, editTaskCard } = await server.ssrLoadModule('/src/tasks.ts');
const { nextOccurrence, parseRepeat } = await server.ssrLoadModule('/src/recurrence.ts');
const { taskEvents } = await server.ssrLoadModule('/src/timeline.ts');
const { parseTaskQuery } = await server.ssrLoadModule('/src/query.ts');
const { parseMarkdownBoard, moveBoardCard } = await server.ssrLoadModule('/src/markdown-board.ts');
const { boardTaskKeys, sortLane } = await server.ssrLoadModule('/src/board-order.ts');
const { ContactTimelineIndex, contactTimeline } = await server.ssrLoadModule('/src/contact-timeline.ts');
const { loadSettings, saveSettings } = await server.ssrLoadModule('/src/settings.ts');
const { records, writeRecord, templateValues, example } = await server.ssrLoadModule('/src/records.ts');
const { ObjectIndex, queryObjects, objectGraph } = await server.ssrLoadModule('/src/objects.ts');
const { schemaReport, reportDefaults } = await server.ssrLoadModule('/src/schema-report.ts');
const { inspectNote, inspectDetails, atCursor, included, kind } = await server.ssrLoadModule('/src/inspect.ts');

test('cursor inspector separates contextual tags, task hierarchy, object eligibility and UTF-16 offsets', () => {
  const source = '---\ntags: [Office]\n---\n# Sprint #week\n\n- Parent #team\n  - [ ] 📝 Draft #work/review [due:: 2030-01-02]\n\nPlain `#hidden` [owner:: Jo]\n\n```records\n- type: decision\n  owner: Jo\n```';
  const items = inspectNote('Test.md', source);
  const selected = atCursor(items, source, source.indexOf('Draft'));
  assert.deepEqual(selected.map(kind), ['task','bullet']);
  const details = inspectDetails(selected[0],source);
  assert.deepEqual(details.note,['office']);
  assert.deepEqual(details.parents.sort(),['team','week']);
  assert.deepEqual(details.hierarchy,['work']);
  assert.equal(details.fields.due,'2030-01-02');
  const range = details.ranges[0];
  assert.equal(source.slice(range.from,range.to),'[due:: 2030-01-02]');
  const [plain] = atCursor(items,source,source.indexOf('Plain'));
  assert.equal(included(plain),false);
  assert.equal(plain.fields.owner,'Jo');
  assert.equal(included(items.at(-1)),false);
  const owner = inspectDetails(items.at(-1),source).ranges.find(r => r.key === 'owner');
  assert.equal(source.slice(owner.from,owner.to),'Jo');
});

test('schema report checks existing notes and individual records with inherited fields and typed links', () => {
  const docs = [
    { path: 'Base.md', source: '---\naliases: ["#base"]\nlode-tag-schema:\n  fields:\n    due: date\n    count: number\n    done: checkbox\n---' },
    { path: 'Rules.md', source: '---\nalias: "#Decision"\nlode-tag-schema:\n  extends: [base]\n  fields:\n    status: [open, closed]\n    owner: text\n  required: [status, count, done]\n  links:\n    owner: person\n---' },
    { path: 'People.md', source: '```records\n- type: person\n  name: Jo\n- type: team\n  name: Crew\n```' },
    { path: 'Minutes.md', source: '```records\n- type: decision\n  status: open\n  count: 0\n  done: false\n  owner: "[[Jo]]"\n- type: decision\n  status: pending\n  done: true\n  due: 2025-02-29\n  owner: "[[People#^Crew]]"\n```' },
    { path: 'Plan.md', source: '---\nstatus: closed\ncount: "5"\ndone: true\nowner: "[[Missing]]"\n---\n#decision' },
  ];
  const tags = [{key:'decision', paths:['Plan.md']}];
  const result = schemaReport(docs, tags);
  assert.equal(result.checked, 3);
  assert.deepEqual(result.issues.map(i => i.problem + ':' + i.field).sort(),
    ['missing:count','unknown:owner','value:count','value:due','value:status','wrong:owner']);
  assert.ok(result.issues.filter(i => i.entry.path === 'Minutes.md').every(i => i.entry.from > 80));
  assert.equal(schemaReport(docs, tags, {...reportDefaults, links:false, notes:false}).issues.length, 3);
});

test('schema report flags cycles, conflicts, malformed records and ambiguous names without guessing', () => {
  const docs = [
    {path:'One.md',source:'---\naliases: ["#one"]\nlode-tag-schema:\n  extends: [one]\n  fields: {cost: number}\n  links: {owner: person}\n---'},
    {path:'Two.md',source:'---\naliases: ["#two"]\nlode-tag-schema:\n  fields: {cost: text}\n---'},
    {path:'A/Jo.md',source:''}, {path:'B/Jo.md',source:''},
    {path:'Plan.md',source:'---\ntags: [one, two]\nowner: "[[Jo]]"\n---\n```records\n- type: [\n```'},
  ];
  assert.deepEqual(schemaReport(docs, []).issues.map(i => i.problem).sort(), ['ambiguous','conflict','schema','yaml']);
});

test('object queries isolate tagged blocks and named records, then resolve directed edges', () => {
  const source = '---\ntags: #ignored\n---\n- #team [name:: Jo] owns:: [[Launch]]\n  - #team Child\n\n' +
    'Text #ref cites:: [[#^Jo]]\n\n| Event |\n| --- |\n| #event |\n\n' +
    '`#ignored` <!-- #hidden -->\n\n```js\n#ignored\n```\n\n' +
    '```records\n- type: decision\n  name: Launch\n  status: open\n  cites: "[[Work/Brief]]"\n- type: unnamed\n```';
  const index = new ObjectIndex();
  const docs = [{ path: 'Meet.md', source }];
  const items = index.read(docs);
  assert.deepEqual(items.map(i => i.kind), ['bullet','bullet','paragraph','table','record']);
  assert.equal(queryObjects(items,'kind:bullet #team rel:owns').length, 1);
  assert.equal(queryObjects(items,'type:decision status:open name:"Launch"')[0], items[4]);
  for (const i of items) assert.equal(source.slice(i.from,i.to),i.anchor);
  const edges = objectGraph(items, [...docs, { path:'Work/Brief.md' }]);
  assert.equal(edges[0].to, items[4]);
  assert.equal(edges[1].to, items[0]);
  assert.equal(edges[2].to.path, 'Work/Brief.md');
  assert.equal(objectGraph(items, [{path:'Launch.md'}])[0].to, null);
  assert.equal(index.read(docs)[0], items[0]);
  assert.equal(index.read([{path:'Meet.md', source:'no tags'}]).length, 0);
});

test('record forms preserve sibling rows, comments, surrounding Markdown and scalar types', () => {
  const source = '---\ntype: note\n---\n# Meeting\n```records\n- type: decision\n  owner: Jo # lead\n  votes: 3\n  final: false\n- type: issue\n```\nAfter';
  const { rows } = records(source);
  assert.equal(rows.length, 2);
  const edited = writeRecord(source, rows[0], { ...rows[0].values, owner: 'A: #1', final: true });
  assert.equal(edited, source.replace('Jo', '"A: #1"').replace('false', 'true'));
  const added = writeRecord(edited, undefined, templateValues(example));
  assert.equal(records(added).rows.length, 3);
  assert.equal(records(added).rows[0].values.votes, 3);
  assert.equal(records(added).rows[0].values.final, true);
  assert.equal(records(writeRecord('Intro\r\n', undefined, templateValues(example))).rows.length, 1);
});

test('record parser ignores examples and rejects ambiguous or unsafe blocks', () => {
  const source = '````md\n```records\n- type: sample\n```\n````\n';
  assert.equal(records(source).rows.length, 0);
  for (const text of ['- name: X', '- type: a\n  type: b', '- type: x\n  a: [1]', '- type: &id x\n  a: *id']) {
    assert.equal(records('```records\n' + text + '\n```').invalid, 1);
  }
  assert.equal(records('```records\n- type: unclosed').invalid, 1);
});

test('planner preferences preserve legacy settings and saved filters', (t) => {
  const project = 'C:/Planning fixture';
  const key = 'lode.built-in-settings.v1.' + JSON.stringify([project, 'tasks']);
  const savedFilters = [{
    name: 'Scheduled', view: 'calendar', query: '', priority: '', showDone: false,
    inboxFilter: '', dependencyFilter: '', dateMode: 'scheduled',
  }];
  const legacy = { inbox: 'Planning/Inbox.md', view: 'agenda', weekStart: 0, savedFilters };
  const storage = new Map([[key, JSON.stringify(legacy)]]);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  const preferences = loadSettings(project);
  assert.deepEqual(preferences, { ...legacy, states: [], showDone: false, dateMode: 'all', agendaLength: 7 });
  const updated = { ...preferences, showDone: true, dateMode: 'due', agendaLength: 30 };
  saveSettings(project, updated);
  assert.deepEqual(loadSettings(project), updated);
});

test('custom states cycle without completing tasks and survive query grouping', async () => {
  const { planTaskEdit } = await server.ssrLoadModule('/src/tasks.ts');
  const names = ['Blocked', 'Waiting for review'];
  let source = '- [ ] Test ` [state:: Ignore] ` <!-- lode-task:doing --> ^id';
  for (const name of names) {
    const cycle = {};
    source = applyTaskEdits(source, planTaskEdit(source, 3, 'done', cycle, names));
    assert.equal(cycle.label, name);
    const [task] = scanTasks('Work.md', source);
    assert.equal(task.checked, false);
    assert.equal(task.title, 'Test ` [state:: Ignore] `');
    const groups = parseTaskQuery(`status is ${name}\ngroup by status`, '')([task], new Map());
    assert.equal(groups[0].label, name);
    assert.match(applyTaskEdits(source, planTaskEdit(source, 3, 'done')), /^- \[x\]/);
  }
  const done = applyTaskEdits(source, planTaskEdit(source, 3, 'doing', {}, names));
  assert.match(done, /^- \[x\].*✅ .* \^id$/);
  assert.ok(!done.includes('Waiting for review'));
});

test('contact timelines scope and update activity, people, and open tasks by explicit links', () => {
  const documents = [
    { path: 'Projects/Website.md', source: '---\npeople: "[[People/Dana|Dana]]"\n---\n- [ ] Plan' },
    { path: 'People/Dana.md', source: '' },
    { path: 'Archive/Dana.md', source: '' },
    { path: 'Meeting.md', source: '---\ntimeline_for: ["[[Website]]", "[[Projects/Website]]", "[[People/Dana]]", "[[Dana]]"]\n' +
      'people: ["[[People/Dana]]", "[[Missing]]"]\ndate: 2026-12-09\nawaiting_reply: true\n---\n' +
      '- [ ] Follow up [due:: 2026-12-15]\n- [x] Done\n- [ ] Canceled ❌ 2026-12-10' },
    { path: 'Proposal.md', source: '---\ntimeline_for: "[[Website]]"\ndate: 2026-12-10\ndue: 2026-12-17\n---' },
    { path: 'Other.md', source: '---\ndate: 2026-12-08\n---\n- [ ] [[Website]]' },
  ];
  const index = new ContactTimelineIndex();
  const tasks = new TaskIndex();
  const timeline = (path) => contactTimeline(index.read(documents, documents), path, tasks.read(documents));
  const website = timeline('Projects/Website.md');
  assert.deepEqual(website.people, ['People/Dana.md']);
  assert.deepEqual(website.dated.map(({ path }) => path), ['Proposal.md', 'Meeting.md']);
  assert.deepEqual(website.tasks.map(({ title }) => title), ['Follow up', 'Plan']);
  assert.deepEqual(website.attention.map(({ path, awaitingReply, due }) => [path, awaitingReply, due]), [
    ['Meeting.md', true, undefined], ['Proposal.md', false, '2026-12-17'],
  ]);
  assert.equal(timeline('Archive/Dana.md').dated.length, 0);
  assert.equal(timeline('People/Dana.md').dated.length, 1);
  documents[3].source = documents[3].source.replace('awaiting_reply: true', 'awaiting_reply: false');
  assert.deepEqual(timeline('Projects/Website.md').attention.map(({ path }) => path), ['Proposal.md']);
});

test('board recognition skips ordinary notes and Markdown examples', () => {
  const columns = '```md\n## Example\n- [ ] Fake\n```\n\n## To do\n\n> - [ ] Quoted\n\n- [ ] Real\n    - [ ] Nested\n';
  assert.equal(parseMarkdownBoard(columns), undefined);
  assert.equal(parseMarkdownBoard('---\nexample: |\n  kanban-plugin: board\n---\n' + columns), undefined);
  for (const mode of ['board', 'basic', 'list', 'table']) {
    const board = parseMarkdownBoard(`---\nkanban-plugin: '${mode}' # Existing view preference\n---\n\n` + columns);
    assert.deepEqual(board.lanes.map(({ title, cards }) => [title, ...cards.map((card) => card.text)]), [
      ['To do', 'Real\n    - [ ] Nested'],
    ]);
  }
});

test('board moves preserve the original Markdown, archived cards, and settings', () => {
  const card = '- [ ] **Review** [[Draft]] #work @{2026-12-20} ^review\n    - [ ] Nested\n\n    ```md\n    ## Example\n    ```';
  const heading = '\uFEFF---\nkanban-plugin: basic\nproject: editorial\n---\n\n';
  const footer = '\n\n***\n\n## Archiv\n\n- [x] Archived\n\n%% kanban:settings\n```\n{"lane-width": 320}\n```\n%%\n';
  const source = heading + '## In progress (3)\n\n' + card + '\n- [ ] Other\n\n## Done\n\n**Complete**\n- [X] Finished' + footer;
  const crlf = (value) => value.replaceAll('\n', '\r\n');
  const board = parseMarkdownBoard(crlf(source));
  assert.deepEqual(board.lanes.map(({ title, complete }) => [title, complete]), [['In progress (3)', false], ['Done', true]]);
  assert.equal(moveBoardCard(board, { lane: 0, index: 0 }, { lane: 0, index: 1 }), crlf(source));
  const moved = moveBoardCard(board, { lane: 0, index: 0 }, { lane: 1, index: 1 });
  assert.equal(moved, crlf(source.replace(card + '\n', '').replace('- [X] Finished', '- [X] Finished\n' + card.replace('[ ]', '[x]'))));

  const reopened = moveBoardCard(parseMarkdownBoard(moved), { lane: 1, index: 1 }, { lane: 0, index: 0 });
  assert.equal(reopened, crlf(source));
});

test('board moves distinguish duplicate cards by position and handle empty columns and missing final newlines', () => {
  const header = '---\nkanban-plugin: board\n---\n\n';
  const source = header + '## Backlog\n\n- [ ] Same\n- [ ] Middle\n- [ ] Same\n\n## Empty';
  const board = parseMarkdownBoard(source);
  const reorder = moveBoardCard(board, { lane: 0, index: 2 }, { lane: 0, index: 0 });
  assert.equal(reorder, header + '## Backlog\n\n- [ ] Same\n- [ ] Same\n- [ ] Middle\n\n## Empty');
  const moved = moveBoardCard(board, { lane: 0, index: 2 }, { lane: 1, index: 0 });
  assert.equal(moved, header + '## Backlog\n\n- [ ] Same\n- [ ] Middle\n\n## Empty\n\n- [ ] Same');
  assert.equal(moveBoardCard(parseMarkdownBoard(moved), { lane: 1, index: 0 }, { lane: 0, index: 2 }), source);
});

test('indexes nested and quoted Markdown tasks and ignores frontmatter, examples, and attachments', () => {
  const fence = String.fromCharCode(96).repeat(3);
  const source = '---\nexample: |\n  - [ ] YAML example\n---\n# Meeting\n\n' +
    '- [ ] Parent\n  - [x] Child\n\n> [!note]\n> 1. [ ] Follow up\n\n' +
    fence + '\n- [ ] Fenced example\n' + fence + '\n\n    - [ ] Indented example\n';
  const notes = [{ path: 'Notes/Meeting.md', source }, { path: 'Example.canvas', source: '- [ ] Ignore' }];
  const index = new TaskIndex();
  const tasks = index.read(notes);
  assert.deepEqual(tasks.map(({ title, checked }) => [title, checked]), [
    ['Parent', false], ['Child', true], ['Follow up', false],
  ]);
  assert.equal(index.read(notes)[2], tasks[2]);
  assert.deepEqual(index.read([]), []);
});

test('inbox actions toggle the exact checkbox without altering unrelated text', () => {
  const source = '# Project\n\n- [ ] Same\n- [ ] Same\n';
  const [, second] = scanTasks('Project.md', source);
  assert.equal(applyTaskEdits(source, changeTaskStatus(second, 'done', '2026-12-09')), '# Project\n\n- [ ] Same\n- [x] Same ✅ 2026-12-09\n');
  assert.equal(scanTasks('Project.md', '- [ ]\n')[0].title, '');
});

test('scheduling edits preserve Markdown, legacy inline fields, literal tokens, and the block ID', () => {
  const source = '- [ ] Review *draft* ' + String.fromCharCode(96) + '📅 2026-12-03' + String.fromCharCode(96) +
    ' [due:: 2026-12-15] [priority:: high] ^review\n';
  const [task] = scanTasks('Project.md', source);
  assert.equal(task.due, '2026-12-15');
  assert.equal(task.priority, 'high');
  assert.match(task.title, /📅 2026-12-03/u);
  const edited = editTaskDetails(task, { title: task.title, due: '2026-12-18', priority: 'low' });
  assert.equal(applyTaskEdits(source, edited), source.replace('[due:: 2026-12-15]', '[due:: 2026-12-18]').replace('[priority:: high]', '[priority:: low]'));
  const planned = applyTaskEdits(source, editTaskDetails(task, { ...task, scheduled: '2026-12-12' }));
  assert.match(planned, /\[scheduled:: 2026-12-12\] \^review/u);
  assert.equal(scanTasks('Project.md', planned)[0].due, '2026-12-15');
});

test('card fields update only the checkbox line and can be cleared', () => {
  const source = '> - [X] **Review** `[assignee:: example]` 🔁 every week ⏫ [due:: 2026-12-15] ^review\n>   - [ ] Child\n';
  const [before] = scanTasks('Work.md', source);
  const updated = applyTaskEdits(source, editTaskCard(before, { priority: 'low', due: '2026-12-30', assignee: 'Dana ⏫ Lee' }));
  assert.equal(updated, source.replace('⏫ [due:: 2026-12-15]', '🔽 [due:: 2026-12-30] [assignee:: Dana ⏫ Lee]'));
  const [after] = scanTasks('Work.md', updated);
  assert.equal(after.assignee, 'Dana ⏫ Lee');
  assert.equal(after.title, before.title);
  assert.equal(after.repeat, before.repeat);
  assert.equal(applyTaskEdits(updated, editTaskCard(after, { priority: 'normal', due: '', assignee: '' })),
    source.replace(' ⏫ [due:: 2026-12-15]', ''));
});

test('lane ordering survives offset and metadata edits and distinguishes duplicate titles', () => {
  const source = '- [ ] Review\n- [ ] Review ^review\n- [ ] Review\n';
  const original = scanTasks('Work.md', source);
  const keys = boardTaskKeys(original);
  assert.equal(new Set(keys.values()).size, 3);
  const order = [keys.get(original[2]), keys.get(original[1]), keys.get(original[0])];
  const updated = scanTasks('Work.md', '# New heading\n\n' +
    source.replace('Review ^review', 'Renamed 📅 2026-12-31 ^review').replace('Review\n', 'Review [assignee:: Dana]\n') + '- [ ] New\n');
  assert.deepEqual(sortLane([...updated], boardTaskKeys(updated), order), [updated[2], updated[1], updated[0], updated[3]]);
});

test('calendar and agenda distinguish date kinds and combine dates on the same day', () => {
  const tasks = scanTasks('Notes.md', '- [ ] A 📅 2026-12-15 ⏳ 2026-12-15\n- [ ] B 🛫 2026-12-16\n- [ ] Undated');
  assert.deepEqual(taskEvents(tasks, 'all').get('2026-12-15').map(({ kinds }) => kinds), [['due', 'scheduled']]);
  assert.equal(taskEvents(tasks, 'all').get('2026-12-16')[0].task.title, 'B');
  assert.equal(taskEvents(tasks, 'due').size, 1);
});

test('recurring tasks preserve Windows line endings beside runbook checklists', () => {
  const source = '- [ ] Check 🔁 every day 📅 2026-12-10\r\n\r\n```lode-runbook\r\nid: run\r\nSteps\r\n- [ ] Local only\r\n```\r\n';
  const tasks = scanTasks('Check.md', source);
  assert.equal(tasks.length, 1);
  const result = applyTaskEdits(source, changeTaskStatus(tasks[0], 'done', '2026-12-10'));
  assert.ok(result.endsWith('\r\n- [ ] Check 🔁 every day 📅 2026-12-11' + source.slice(source.indexOf('\r\n'))));
  const last = '# Intro\r\n' + tasks[0].line;
  const [task] = scanTasks('Check.md', last);
  assert.ok(applyTaskEdits(last, changeTaskStatus(task, 'done', '2026-12-10'))
    .endsWith('\r\n- [ ] Check 🔁 every day 📅 2026-12-11'));
  assert.equal(scanTasks('Check.md', result).length, 2);
});

test('recurring completion keeps the old task and subtree, appends one successor, and handles reopening', () => {
  const source = '> - [ ] Review 🔁 every week 📅 2026-12-11 ⏳ 2026-12-09 ^review\n>   - [x] Read first draft\n> - [ ] An unrelated task\n';
  const [task] = scanTasks('Project.md', source);
  const after = applyTaskEdits(source, changeTaskStatus(task, 'done', '2026-12-10'));
  assert.match(after, /> - \[x\] Review.*✅ 2026-12-10.*\^review\n>   - \[x\] Read first draft\n> - \[ \] Review 🔁 every week 📅 2026-12-18 ⏳ 2026-12-16\n> - \[ \] An unrelated task\n/u);
  const [historical] = scanTasks('Project.md', after);
  const reopened = applyTaskEdits(after, changeTaskStatus(historical, 'todo', '2026-12-10'));
  const [again] = scanTasks('Project.md', reopened);
  assert.equal(scanTasks('Project.md', applyTaskEdits(reopened, changeTaskStatus(again, 'done', '2026-12-11'))).length, 4);
});

test('supports calendar dates, timing from completion, weekdays, and month-end schedules', () => {
  assert.deepEqual(nextOccurrence({ due: '2024-01-31', scheduled: '2024-01-29' }, 'every month on the last day', '2024-01-31'),
    { due: '2024-02-29', scheduled: '2024-02-27', start: undefined });
  assert.equal(nextOccurrence({ due: '2026-12-02' }, 'every 2 weeks when done', '2026-12-09').due, '2026-12-23');
  assert.equal(nextOccurrence({ due: '2026-12-11' }, 'every weekday', '2026-12-11').due, '2026-12-14');
  assert.equal(nextOccurrence({ due: '2026-12-14' }, 'every week on Monday and Wednesday', '2026-12-14').due, '2026-12-16');
  assert.equal(parseRepeat('every 0 days'), undefined);
  assert.throws(() => nextOccurrence({}, 'at random', '2026-12-09'), /unsupported/);
});

test('dependencies resolve across notes and surface incomplete, missing, and duplicate IDs', () => {
  const [draft, review, publish, copy] = [
    ...scanTasks('Draft.md', '- [ ] Draft 🆔 draft'),
    ...scanTasks('Review.md', '- [ ] Review 🆔 review ⛔ draft\n- [ ] Publish ⛔ draft, review, signoff\n- [ ] Copy ⛔ draft'),
  ];
  assert.equal(blockedTasks([draft, review, publish]).get(publish), 'Draft, Review, Missing task ID: signoff');
  const [done] = scanTasks(draft.path, applyTaskEdits(draft.source, changeTaskStatus(draft, 'done', '2026-12-15')));
  assert.equal(blockedTasks([done, review, publish]).has(review), false);
  assert.equal(blockedTasks([done, draft, copy]).get(copy), 'Duplicate task ID: draft');
  assert.equal(applyTaskEdits(review.source, editTaskDetails(review, { ...review, id: 'check', dependencies: 'draft, fact-check' })),
    review.source.replace('🆔 review ⛔ draft', '🆔 check ⛔ draft, fact-check'));
  assert.throws(() => editTaskDetails(review, { ...review, dependencies: 'review' }), /depend on itself/);
  const [repeat] = scanTasks('Repeat.md', '- [ ] Verify 🔁 every day 📅 2026-12-15 🆔 verify ⛔ draft ^verify');
  const repeats = scanTasks(repeat.path, applyTaskEdits(repeat.source, changeTaskStatus(repeat, 'done', '2026-12-15')));
  assert.deepEqual(repeats.map(({ parts }) => [parts.fields.id, parts.fields.dependencies]), [['verify', 'draft'], [undefined, 'draft']]);
});

test('task queries combine relative dates, tags, dependencies, grouping, sorting, and limits', () => {
  const code = String.fromCharCode(96);
  const tasks = [
    ...scanTasks('Work/One.md', '- [ ] Draft #work 📅 2026-12-14 🆔 draft\n' +
      '- [ ] Release #work/release ⏫ 📅 2026-12-16\n- [ ] Review #work 📅 2026-12-15 ⛔ draft\n' +
      '- [ ] Example ' + code + '#work' + code + ' 📅 2026-12-16\n- [x] Finished #work 📅 2026-12-16'),
    ...scanTasks('Work/Two.md', '- [ ] Write #work 📅 2026-12-16\n- [ ] Letter #working 📅 2026-12-16'),
    ...scanTasks('Home.md', '- [ ] Mail #work ⏳ 2026-12-16'),
  ];
  const blocked = blockedTasks(tasks);
  const run = (query) => parseTaskQuery(query, 'Work/One.md', '2026-12-15')(tasks, blocked);
  const titles = (groups) => groups.flatMap(({ tasks }) => tasks.map(({ title }) => title));
  const query = 'not done\nhappens on or after today\nhappens before in 2 days\ntags include #work\nis not blocked\n' +
    'folder here\nsort by priority\nsort by due reverse\ngroup by filename';
  assert.deepEqual(run(query).map(({ label, tasks }) => [label, tasks.map(({ title }) => title)]),
    [['One.md', ['Release #work/release']], ['Two.md', ['Write #work']]]);
  assert.deepEqual(titles(run('path here\nis blocked')), ['Review #work']);
  assert.deepEqual(titles(run('not done\ndue tomorrow\nsort by priority\nlimit 1')), ['Release #work/release']);
  assert.throws(() => run('not done\ndue before 2026-02-30'), /Line 2/);
  assert.throws(() => run('sort by constructor'), /Line 1/);
});
