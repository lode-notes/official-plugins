const storageKey = (project) => `lode.plugin.loose-files.v1:${project}`;
const validLocation = (value) => typeof value?.id === 'string' && typeof value.folder === 'string';

export function readPreferences(project) {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey(project)) ?? 'null');
    return {
      open: data?.open === true,
      location: validLocation(data?.location) ? data.location : null,
      pins: Array.isArray(data?.pins) ? data.pins.filter(validLocation) : [],
    };
  } catch {
    return { open: false, location: null, pins: [] };
  }
}

export function writePreferences(project, preferences) {
  try { localStorage.setItem(storageKey(project), JSON.stringify(preferences)); }
  catch { /* The pane remains usable if device storage is unavailable. */ }
}
