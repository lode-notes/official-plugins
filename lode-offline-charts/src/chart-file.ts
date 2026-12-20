import { chartFileDataset, type ChartFileSource, type Dataset } from './data.ts';

export type ChartFileReader = { readChartFile(path: string, previous?: string): Promise<{ stamp?: string; text: string } | undefined> };
type ChartFileState = { data: Dataset } | { error: string };
type Listener = { update: (state: ChartFileState) => void; alive: () => boolean };

const projects = new WeakMap<ChartFileReader, Map<string, Set<Listener> & { latest?: ChartFileState }>>();

export function watchChartFile(reader: ChartFileReader, { path, kind }: ChartFileSource,
  alive: Listener['alive'], update: Listener['update'], delay = 1000) {
  let files = projects.get(reader);
  if (!files) projects.set(reader, files = new Map());
  const listener = { alive, update };
  const current = files.get(path);
  if (current) {
    current.add(listener);
    if (current.latest && alive()) update(current.latest);
    return;
  }

  const listeners: Set<Listener> & { latest?: ChartFileState } = new Set([listener]);
  files.set(path, listeners);
  let stamp: string | undefined;
  let text: string | undefined;
  const prune = () => {
    for (const subscriber of listeners) if (!subscriber.alive()) listeners.delete(subscriber);
    if (listeners.size) return true;
    files.delete(path);
    return false;
  };
  const publish = (state: ChartFileState) => {
    if ('error' in state && listeners.latest && 'error' in listeners.latest && listeners.latest.error === state.error) return;
    listeners.latest = state;
    for (const subscriber of listeners) if (subscriber.alive()) subscriber.update(state);
  };
  const poll = async () => {
    if (!prune()) return;
    try {
      const file = await reader.readChartFile(path, stamp);
      if (file && prune()) {
        stamp = file.stamp;
        if (text !== file.text) {
          text = file.text;
          try { publish({ data: chartFileDataset(text, kind) }); }
          catch (error) { publish({ error: (error as Error).message }); }
        }
      }
    } catch (error) {
      stamp = text = undefined;
      publish({ error: error instanceof Error ? error.message : 'The data file is unavailable. Check that it still exists in this project.' });
    }
    if (prune()) setTimeout(poll, delay);
  };
  void poll();
}
