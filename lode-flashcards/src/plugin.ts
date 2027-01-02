import { t } from './translate.js';
import { mount, unmount } from 'svelte';
import { writable } from 'svelte/store';
import FlashcardForm from './FlashcardForm.svelte';
import FlashcardReview from './FlashcardReview.svelte';
import FlashcardSettings from './FlashcardSettings.svelte';
import { prepareFlashcard, type ParseMarkdown } from './cards';
import { loadSettings } from './settings';

type Cleanup = () => void;
export interface NoteIndex { documents: readonly { path: string; source: string }[]; indexing: boolean }
export interface ProjectTag { key: string; name: string; paths: readonly string[] }
interface ActionContext { pane: number; kind: string | null; view: string }
interface Range { from: number; to: number }
interface Selections { ranges: readonly { anchor: number; head: number }[]; mainIndex: number }
interface Host {
  project: string;
  signal: AbortSignal;
  notes?: {
    watchIndex(listener: (index: NoteIndex) => void): Cleanup;
    watchTags?(listener: (tags: readonly ProjectTag[]) => void): Cleanup;
    openAt(path: string, range: Range & { anchor: string; anchorOffset: number }): Promise<void>;
  };
  markdown: { parse?: ParseMarkdown };
  editor: {
    capture?(pane: number): (Selections & {
      markdown: string;
      apply(changes: readonly (Range & { insert: string })[], selection: Selections): boolean;
    }) | null;
  };
  commands: { register(id: string, command: {
    title: string; keywords?: string;
    available?(context: ActionContext): boolean;
    run(context: ActionContext): void | Promise<void>;
  }): Cleanup };
  menus: { register(id: string, surface: 'editor', items: (context: ActionContext) =>
    readonly { label: string; run(context: ActionContext): void | Promise<void> }[]): Cleanup };
  dialogs: { open(options: { title: string; mount(root: HTMLElement, context: { close(): void }): void | Cleanup }): Promise<unknown> };
  settingsPages: { register(id: string, page: { title: string; mount(root: HTMLElement): Cleanup }): Cleanup };
}

export function activate(api: Host) {
  const { notes, markdown: { parse }, editor: { capture } } = api;
  if (!notes?.watchTags || !parse || !capture) throw new Error(t('Update Lode to use Flashcard Review.'));
  const tagStore = writable<readonly ProjectTag[]>([]);
  const review = async (initialTag?: string) => {
    await api.dialogs.open({ title: t('Flashcard Review'), mount(root, { close }) {
      const component = mount(FlashcardReview, { target: root, props: {
        watchIndex: notes.watchIndex, parse, tagStore, project: api.project, initialTag, settings: loadSettings(api.project),
        onopen: async ({ path, from, line }) => {
          await notes.openAt(path, { from, to: from + line.length, anchor: line, anchorOffset: 0 });
          close();
        },
      } });
      return () => { void unmount(component); };
    } });
  };

  const canCreate = ({ kind, view }: ActionContext) => kind === 'note' && view !== 'read';
  const create = async ({ pane }: ActionContext) => {
    let draft: ReturnType<typeof prepareFlashcard>;
    let editor: ReturnType<NonNullable<Host['editor']['capture']>>;
    try {
      editor = capture(pane);
      if (!editor || editor.ranges.length !== 1) throw new Error(t('Choose one line to make a flashcard.'));
      const { anchor, head } = editor.ranges[0];
      draft = prepareFlashcard(editor.markdown, { from: Math.min(anchor, head), to: Math.max(anchor, head) }, parse);
    } catch (error) {
      await api.dialogs.open({ title: t('Create flashcard'), mount(root) {
        const alert = root.ownerDocument.createElement('p');
        alert.className = 'modal-error';
        alert.setAttribute('role', 'alert');
        alert.textContent = error instanceof Error ? error.message : String(error);
        root.append(alert);
      } });
      return;
    }
    const captured = editor;
    await api.dialogs.open({ title: draft.id ? t('Edit flashcard') : t('Create flashcard'), mount(root, { close }) {
      const component = mount(FlashcardForm, { target: root, props: { draft, onapply: ({ anchor, ...change }) => {
        const applied = captured.apply([change], { ranges: [{ anchor, head: anchor }], mainIndex: 0 });
        if (applied) close();
        return applied;
      } } });
      return () => { void unmount(component); };
    } });
  };

  api.commands.register('flashcard-review', { title: t('Review flashcards'), keywords: 'study cards spaced repetition recall due tag', run: () => review() });
  api.commands.register('create-flashcard', {
    title: t('Turn line into flashcard'), keywords: 'create edit question answer study selection', available: canCreate, run: create,
  });
  api.menus.register('create-flashcard', 'editor', (context) =>
    canCreate(context) ? [{ label: t('Turn line into flashcard'), run: create }] : []);

  const registeredTags = new Map<string, { name: string; cleanup?: Cleanup }>();
  notes.watchTags((tags) => {
    tagStore.set(tags);
    const names = new Map(tags.map(({ key, name }) => [key, name]));
    for (const [key, entry] of registeredTags) {
      if (names.get(key) === entry.name) continue;
      entry.cleanup?.();
      registeredTags.delete(key);
    }
    for (const [key, name] of names) {
      if (registeredTags.has(key)) continue;
      const entry: { name: string; cleanup?: Cleanup } = { name };
      registeredTags.set(key, entry);
      void crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)).then((digest) => {
        if (api.signal.aborted || registeredTags.get(key) !== entry) return;
        const id = Array.from(new Uint8Array(digest, 0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
        entry.cleanup = api.commands.register('tag-' + id, {
          title: t('Review flashcards · #{tag}', { tag: name }),
          keywords: 'start study by tag',
          run: () => review(key),
        });
      });
    }
  });

  api.settingsPages.register('preferences', { title: t('Review settings'), mount(root) {
    const component = mount(FlashcardSettings, { target: root, props: { project: api.project } });
    return () => { void unmount(component); };
  } });
}
