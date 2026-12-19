type Stop = () => void;

export interface ProjectGitHost {
  watchAccess(listener: (access: { busy: boolean; writable: boolean }) => void): Stop;
  prepareDiff(path: string): Promise<boolean>;
  openDialog(dialog: { title: string; mount(root: HTMLElement, context: { signal: AbortSignal }): Stop }): Promise<unknown>;
  request(action: { kind: string; [field: string]: unknown }, signal: AbortSignal): Promise<unknown>;
}

export interface ProjectGitApi {
  projectGit: ProjectGitHost;
  commands: { register(id: string, command: {
    title: string;
    keywords: string;
    available?(context: { kind: string | null; path: string | null }): true | null;
    run(context: { path: string | null }): Promise<void>;
  }): Stop };
}
