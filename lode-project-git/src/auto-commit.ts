import type { ProjectGitApi } from './host';

const idleMs = 30_000;

export function createAutoCommit({ projectGit: host, project, signal }: ProjectGitApi) {
  if (!host.watchNoteSaves) return;
  const key = `lode:project-git:auto-commit:${project}`;
  let branch = localStorage.getItem(key) ?? '';
  let commit = '';
  let error = '';
  let running = false;
  let timer: ReturnType<typeof setTimeout>;
  let lastSaved = 0;
  const pending = new Map<string, string>();
  const state = () => ({ branch, commit, error, running });
  const listeners = new Set<(value: ReturnType<typeof state>) => void>();
  const notify = () => listeners.forEach((listen) => listen(state()));

  function schedule(delay = idleMs) {
    clearTimeout(timer);
    if (branch && pending.size && !signal.aborted) timer = setTimeout(run, delay);
  }

  async function run() {
    if (running || !branch || !pending.size || signal.aborted) return;
    const selected = branch;
    const savedAt = lastSaved;
    const batch = [...pending.entries()];
    let retry = false;
    running = true;
    error = '';
    notify();
    try {
      const notes = await Promise.all(batch.map(async ([path, raw]) => {
        const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
        const digest = Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
        return { path, digest };
      }));
      if (signal.aborted || lastSaved !== savedAt) return;
      const result = await host.request({ kind: 'autoCommit', branch: selected, notes }, signal) as string | null | { deferred: true };
      if (typeof result === 'string') commit = result;
      retry = result !== null && typeof result === 'object' && result.deferred;
      if (!retry) for (const [path, raw] of batch) if (pending.get(path) === raw) pending.delete(path);
    } catch (failure) {
      if (!signal.aborted) error = failure instanceof Error ? failure.message : String(failure);
    } finally {
      running = false;
      if (lastSaved !== savedAt) schedule(Math.max(0, idleMs - (Date.now() - lastSaved)));
      else if (retry) schedule(2_000);
      notify();
    }
  }

  const stop = host.watchNoteSaves((path, raw) => {
    if (!branch) return;
    pending.set(path, raw);
    lastSaved = Math.max(Date.now(), lastSaved + 1);
    schedule();
  });
  signal.addEventListener('abort', () => {
    stop();
    clearTimeout(timer);
    pending.clear();
  }, { once: true });

  return {
    watch(listener: (value: ReturnType<typeof state>) => void) {
      listeners.add(listener);
      listener(state());
      return () => { listeners.delete(listener); };
    },
    select(next: string) {
      if (running) return;
      if (next) localStorage.setItem(key, next);
      else localStorage.removeItem(key);
      branch = next;
      pending.clear();
      clearTimeout(timer);
      error = commit = '';
      notify();
    },
    retry() { schedule(Math.max(0, idleMs - (Date.now() - lastSaved))); },
  };
}

export type AutoCommit = NonNullable<ReturnType<typeof createAutoCommit>>;
