import { noteTitle } from './markdown';
import { ObjectIndex, objectGraph } from './objects';
import { applyTaskEdits, blockedTasks, TaskIndex, type PlannedTask, type TaskEdit } from './tasks';

interface NoteIndex {
  readonly notes: readonly { path: string; title: string }[];
  readonly documents: readonly { path: string; source: string }[];
  readonly indexing: boolean;
  readonly skipped: number;
}

export interface NoteAccess {
  watchTags?(listener: (tags: readonly { key: string; paths: readonly string[] }[]) => void): () => void;
  open?(path: string): Promise<boolean>;
  watchIndex(listener: (index: NoteIndex) => void): () => void;
  refresh(): Promise<void>;
  openAt(path: string, range: { from: number; to: number; anchor: string; anchorOffset: number }): Promise<void>;
  read(path: string): Promise<string>;
  create(path: string, markdown: string): Promise<unknown>;
  update(path: string, expected: string, markdown: string): Promise<void>;
}

const empty: NoteIndex = { notes: [], documents: [], indexing: true, skipped: 0 };
const pathKey = (path: string) => path.normalize('NFC').toLowerCase();

export class PlanningState {
  private index = new TaskIndex();
  private objectIndex = new ObjectIndex();
  objects = $derived(this.objectIndex.read(this.snapshot.documents));
  edges = $derived(objectGraph(this.objects, this.snapshot.notes));
  private stop?: () => void;
  private consumers = 0;
  snapshot = $state.raw(empty);
  tasks = $derived(this.index.read(this.snapshot.documents));
  blocked = $derived(blockedTasks(this.tasks));

  constructor(readonly notes: NoteAccess) {}

  connect() {
    this.stop ??= this.notes.watchIndex((snapshot) => { this.snapshot = snapshot; });
    this.consumers++;
    return () => {
      if (--this.consumers) return;
      this.stop?.();
      this.stop = undefined;
      this.snapshot = empty;
      this.index.read([]);
      this.objectIndex.read([]);
    };
  }

  openTask(task: PlannedTask) {
    return this.notes.openAt(task.path, {
      from: task.marker - 1, to: task.to, anchor: task.line, anchorOffset: task.marker - 1 - task.from,
    });
  }

  async saveEdits(task: PlannedTask, edits: readonly TaskEdit[]) {
    if (edits.length) await this.notes.update(task.path, task.source, applyTaskEdits(task.source, edits));
  }

  async addTask(line: string, path: string) {
    const existing = this.snapshot.notes.find((note) => note.path === path)
      ?? this.snapshot.notes.find((note) => pathKey(note.path) === pathKey(path));
    if (!existing) {
      await this.notes.create(path, `# ${noteTitle(path)}\n\n${line}\n`);
      return;
    }
    const raw = await this.notes.read(existing.path);
    const source = raw.replace(/^\uFEFF/u, '').replace(/\r\n?/g, '\n');
    const separator = !source || source.endsWith('\n\n') ? '' : source.endsWith('\n') ? '\n' : '\n\n';
    await this.notes.update(existing.path, source, source + separator + line + '\n');
  }
}
