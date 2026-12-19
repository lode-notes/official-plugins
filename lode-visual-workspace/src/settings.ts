export type OrphanFilter = 'all' | 'hide' | 'only';
export interface GraphFilters { query: string; tags: boolean; attachments: boolean; orphans: OrphanFilter; hops: number }
export interface SavedGraphView extends GraphFilters { name: string }
export interface VisualSettings { grouping: string; filters: GraphFilters; views: SavedGraphView[] }
export const defaultGraphFilters: GraphFilters = { query: '', tags: false, attachments: false, orphans: 'all', hops: 1 };

const defaults: VisualSettings = { grouping: 'status', filters: defaultGraphFilters, views: [] };
const storageKey = (project: string) => 'lode.built-in-settings.v1.' + JSON.stringify([project, 'visual']);

function validFilters(value: unknown): value is GraphFilters {
  if (!value || typeof value !== 'object') return false;
  const { query, tags, attachments, orphans, hops } = value as GraphFilters;
  return typeof query === 'string' && typeof tags === 'boolean' && typeof attachments === 'boolean' &&
    ['all', 'hide', 'only'].includes(orphans) && Number.isInteger(hops) && hops >= 1 && hops <= 5;
}

export function loadSettings(project: string): VisualSettings {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(project)) ?? 'null');
    if (value && typeof value.grouping === 'string' && validFilters(value.filters) &&
      Array.isArray(value.views) && value.views.every((view: unknown) => validFilters(view) && typeof (view as SavedGraphView).name === 'string')) return value;
  } catch { /* Use the default view if the settings cannot be read. */ }
  return structuredClone(defaults);
}

export function saveSettings(project: string, value: VisualSettings) {
  if (!validFilters(value.filters) || !value.views.every(validFilters)) {
    throw new Error('Choose a valid graph filter and between one and five hops.');
  }
  localStorage.setItem(storageKey(project), JSON.stringify(value));
}
