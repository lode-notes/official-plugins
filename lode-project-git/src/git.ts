import type { ProjectGitHost } from './host';

export interface Change {
  path: string;
  index: string;
  worktree: string;
  conflict: boolean;
  submodule: boolean;
}

export interface GitStatus {
  branch: string;
  detached: boolean;
  head: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  inProgress: boolean;
  merging: boolean;
  indexKey: string;
  changes: Change[];
}

export interface Commit {
  id: string;
  shortId: string;
  author: string;
  date: string;
  subject: string;
}

export interface CommitFile {
  path: string;
  status: string;
}

export type DiffSource = { kind: 'staged' | 'working' | 'untracked' } | { kind: 'commit'; id: string };
export interface Diff {
  text: string;
  truncated: boolean;
  revision?: string;
}

export interface Conflict {
  path: string;
  key: string;
  base: string | null;
  ours: string | null;
  theirs: string | null;
  working: string | null;
  markerSize: number;
}

export type Resolution = { kind: 'text'; markdown: string } | { kind: 'delete' };

export function gitClient(host: ProjectGitHost, signal: AbortSignal) {
  const request = <T,>(action: { kind: string; [field: string]: unknown }) => host.request(action, signal) as Promise<T>;
  return {
    status: () => request<GitStatus | null>({ kind: 'status' }),
    init: () => request<null>({ kind: 'init' }),
    history: (skip: number, anchor?: string, path?: string) => request<Commit[]>({ kind: 'history', skip, anchor, path }),
    commitFiles: (id: string) => request<CommitFile[]>({ kind: 'commitFiles', id }),
    diff: (source: DiffSource, path: string) => request<Diff>({ kind: 'diff', source, path }),
    conflict: (path: string) => request<Conflict>({ kind: 'conflict', path }),
    resolveConflict: (path: string, key: string, resolution: Resolution) =>
      request<null>({ kind: 'resolveConflict', path, key, resolution }),
    commitMerge: (indexKey: string) => request<string>({ kind: 'commitMerge', indexKey }),
    async noteRevision(id: string, path: string) {
      const { revision } = await request<Diff>({ kind: 'diff', source: { kind: 'commit', id }, path, includeRevision: true });
      if (typeof revision !== 'string') throw new Error('The Git helper did not return a note revision.');
      return revision;
    },
    stage: (path: string, add: boolean) => request<null>({ kind: add ? 'stage' : 'unstage', path }),
    commit: (message: string, indexKey: string) => request<string>({ kind: 'commit', message, indexKey }),
    sync: () => request<string | null>({ kind: 'sync' }),
  };
}
