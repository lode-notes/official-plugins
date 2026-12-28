export type OrphanFilter = 'all' | 'hide' | 'only';
export const displayRanges = {
  nodeSize: { min: .4, max: 1.2, step: .05 },
  edgeThickness: { min: .25, max: 4, step: .25 },
  centerStrength: { min: 0, max: .15, step: .01 },
  repelStrength: { min: 0, max: 2000, step: 50 },
  linkStrength: { min: 0, max: 1, step: .05 },
  linkDistance: { min: 80, max: 500, step: 5 },
};
export type GraphDisplay = Record<keyof typeof displayRanges, number> & { arrowheads: boolean; forceLayout: boolean };
export const defaultGraphDisplay: GraphDisplay = {
  nodeSize: 1,
  edgeThickness: 1,
  arrowheads: true,
  forceLayout: false,
  centerStrength: .05,
  repelStrength: 600,
  linkStrength: .25,
  linkDistance: 225,
};
export interface GraphFilters {
  query: string; tags: boolean; attachments: boolean; orphans: OrphanFilter; hops: number;
  unresolved?: boolean; display?: GraphDisplay;
}
export interface SavedGraphView extends GraphFilters { name: string }
export interface VisualSettings { grouping: string; filters: GraphFilters; views: SavedGraphView[]; editCanvasOnOpen: boolean }
export const defaultGraphFilters: GraphFilters = { query: '', tags: false, attachments: false, orphans: 'all', hops: 1 };

const defaults: VisualSettings = { grouping: 'status', filters: defaultGraphFilters, views: [], editCanvasOnOpen: false };
const storageKey = (project: string) => 'lode.built-in-settings.v1.' + JSON.stringify([project, 'visual']);

function validDisplay(value: unknown): value is GraphDisplay {
  if (!value || typeof value !== 'object') return false;
  const display = value as GraphDisplay;
  return typeof display.arrowheads === 'boolean' && typeof display.forceLayout === 'boolean' &&
    (Object.keys(displayRanges) as (keyof typeof displayRanges)[]).every((key) => {
      const { min, max } = displayRanges[key];
      return Number.isFinite(display[key]) && display[key] >= min && display[key] <= max;
    });
}

function validFilters(value: unknown): value is GraphFilters {
  if (!value || typeof value !== 'object') return false;
  const { query, tags, attachments, orphans, hops, unresolved, display } = value as GraphFilters;
  return typeof query === 'string' && typeof tags === 'boolean' && typeof attachments === 'boolean' &&
    ['all', 'hide', 'only'].includes(orphans) && Number.isInteger(hops) && hops >= 1 && hops <= 5 &&
    (unresolved === undefined || typeof unresolved === 'boolean') && (display === undefined || validDisplay(display));
}

export function loadSettings(project: string): VisualSettings {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(project)) ?? 'null');
    if (value && typeof value.grouping === 'string' && validFilters(value.filters) &&
      Array.isArray(value.views) && value.views.every((view: unknown) => validFilters(view) && typeof (view as SavedGraphView).name === 'string')) {
      return { ...value, editCanvasOnOpen: value.editCanvasOnOpen === true };
    }
  } catch { /* Use the default view if the settings cannot be read. */ }
  return structuredClone(defaults);
}

export function saveSettings(project: string, value: VisualSettings) {
  if (!validFilters(value.filters) || !value.views.every(validFilters)) {
    throw new Error('Choose a valid graph filter and between one and five hops.');
  }
  localStorage.setItem(storageKey(project), JSON.stringify(value));
}
