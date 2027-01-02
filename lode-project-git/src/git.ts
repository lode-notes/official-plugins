import { t } from './translate.js';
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
  upstreamMissing?: boolean;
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
  path?: string;
  deleted?: boolean;
}

export interface RecoveredRef { id: string; label: string; snapshot: string; reference: string; }

export interface CommitFile {
  path: string;
  status: string;
}

export interface FirstPublishPreview {
  branch: string;
  head: string;
  url: string;
  files: string[];
  ignored: string[];
}

export interface PublishPreview {
  target: Record<'branch' | 'upstream' | 'remote' | 'remoteRef' | 'trackingRef' | 'url', string>;
  localHead: string;
  remoteHead: string;
  changes: string;
  pending?: Change[];
  collisions?: string[];
  ignored: string[];
  review: { local: Commit[]; upstream: Commit[] };
}

export type DiffSource = { kind: 'staged' | 'working' | 'untracked' } | { kind: 'commit'; id: string } | { kind: 'compare'; from: string; to: string; fromPath?: string; toPath?: string };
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
  const message = (result: string | { message: string }) => typeof result === 'string' ? result : result.message;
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
      if (typeof revision !== 'string') throw new Error(t('The Git helper did not return a note revision.'));
      return revision;
    },
    stage: (path: string, add: boolean) => request<null>({ kind: add ? 'stage' : 'unstage', path }),
    commit: (message: string, indexKey: string) => request<string>({ kind: 'commit', message, indexKey }),
    recoveredRefs: () => request<RecoveredRef[]>({ kind: 'recoveredRefs' }),
    remoteBranches: () => request<string[]>({ kind: 'remoteBranches' }),
    connectUpstream: (branch: string, trackingRef: string) => request<null>({ kind: 'connectUpstream', branch, trackingRef }),
    reviewBranches: () => request<{ local: Commit[]; upstream: Commit[] }>({ kind: 'reviewBranches' }),
    previewFirstPublish: (url: string) => request<FirstPublishPreview>({ kind: 'firstPublishPreview', url }),
    firstPublish: async ({ branch, head, url }: FirstPublishPreview) =>
      message(await request<string | { message: string }>({ kind: 'firstPublish', url, branch, head })),
    previewPublish: () => request<PublishPreview>({ kind: 'publishPreview' }),
    mergeReviewed: ({ target, localHead, remoteHead }: PublishPreview) =>
      request<string>({ kind: 'mergeReviewed', target, localHead, remoteHead }),
    publish: ({ target, localHead, remoteHead }: PublishPreview) =>
      request<{ status: string; message: string }>({ kind: 'publish', target, localHead, remoteHead }),
    async sync() {
      const result = await request<string | { message: string } | null>({ kind: 'sync' });
      return result === null ? null : message(result);
    },
  };
}
