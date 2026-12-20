type Stop = () => void;

export type SyncDirection = 'pullOnly' | 'pushOnly' | 'twoWay';
export type SyncInterval = 5 | 15 | 30 | 60;
export interface ScheduleState {
  schedule?: {
    target: Record<'branch' | 'upstream' | 'remote' | 'url', string>;
    direction: SyncDirection;
    minutes: SyncInterval;
    last?: { status: 'complete' | 'skipped' | 'paused' | 'error'; message: string; at: number };
  };
  nextRun?: number;
  running: boolean;
}

export interface ProjectGitSchedule {
  intervals: readonly SyncInterval[];
  watch(listener: (state: ScheduleState) => void): Stop;
  enable(direction: SyncDirection, minutes: SyncInterval, signal: AbortSignal): Promise<void>;
  disable(): void;
  runNow(): Promise<void>;
}

export interface ProjectGitHost {
  conflictResolution?: boolean;
  createSchedule?(): ProjectGitSchedule;
  watchAccess(listener: (access: { busy: boolean; writable: boolean }) => void): Stop;
  prepareDiff(path: string): Promise<boolean>;
  openDialog(dialog: { title: string; mount(root: HTMLElement, context: { signal: AbortSignal }): Stop }): Promise<unknown>;
  request(action: { kind: string; [field: string]: unknown }, signal: AbortSignal): Promise<unknown>;
}

export interface ProjectGitApi {
  projectGit: ProjectGitHost;
  notes: {
    read(path: string): Promise<string>;
    update(path: string, expected: string, markdown: string): Promise<void>;
  };
  commands: { register(id: string, command: {
    title: string;
    keywords: string;
    available?(context: { kind: string | null; path: string | null }): true | null;
    run(context: { path: string | null }): Promise<void>;
  }): Stop };
}
