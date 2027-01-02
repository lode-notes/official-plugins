import { taskStatuses, type TaskStatus } from './metadata';
import type { PlannedTask } from './tasks';

type BoardOrder = Partial<Record<TaskStatus, string[]>>;
const storageKey = (project: string) => 'lode.tasks-planning.board-order.v1.' + JSON.stringify(project);

export function loadBoardOrder(project: string): BoardOrder {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(project)) ?? '{}');
    const order: BoardOrder = {};
    for (const id of Object.keys(saved) as TaskStatus[]) {
      if (!id.startsWith('custom:') && !taskStatuses.some(s => s.id === id)) continue;
      const lane = saved?.[id];
      if (Array.isArray(lane)) order[id] = lane.filter((key) => typeof key === 'string');
    }
    return order;
  } catch {
    return {};
  }
}

export function saveBoardOrder(project: string, order: BoardOrder) {
  localStorage.setItem(storageKey(project), JSON.stringify(order));
}

export function boardTaskKeys(tasks: readonly PlannedTask[]) {
  const occurrences = new Map<string, number>();
  return new Map(tasks.map((task) => {
    // Offsets and metadata change during normal editing. Use an explicit anchor where available.
    const block = task.parts.tail.trim();
    const id = task.parts.fields.id;
    const anchor = block ? ['block', block] : id ? ['id', id] : ['title', task.title.replace(/\s+/gu, ' ')];
    const base = JSON.stringify([task.path, ...anchor]);
    const occurrence = occurrences.get(base) ?? 0;
    occurrences.set(base, occurrence + 1);
    return [task, JSON.stringify([base, occurrence])];
  }));
}

export function sortLane(tasks: PlannedTask[], keys: ReadonlyMap<PlannedTask, string>, order: readonly string[] = []) {
  const rank = new Map(order.map((key, index) => [key, index]));
  const position = (task: PlannedTask) => rank.get(keys.get(task)!) ?? order.length;
  return tasks.sort((a, b) => position(a) - position(b));
}
