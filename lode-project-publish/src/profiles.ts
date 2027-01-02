import { t } from './translate.js';
export interface PublishProfile {
  name: string;
  title: string;
  notes: string[];
  images: boolean;
  sidebar?: string;
  redirects?: string;
}

function key(project: string) {
  return 'lode.built-in-settings.v1.' + JSON.stringify([project, 'publish']);
}

export function loadProfiles(project: string): PublishProfile[] {
  try {
    const values = JSON.parse(localStorage.getItem(key(project)) ?? '[]');
    if (Array.isArray(values)) return values.filter((profile) => profile &&
      typeof profile.name === 'string' && typeof profile.title === 'string' &&
      typeof profile.images === 'boolean' && Array.isArray(profile.notes) &&
      profile.notes.every((note: unknown) => typeof note === 'string') &&
      (profile.sidebar === undefined || typeof profile.sidebar === 'string') &&
      (profile.redirects === undefined || typeof profile.redirects === 'string'));
  } catch { /* Start with an empty list if the profile cannot be read. */ }
  return [];
}

export function saveProfiles(project: string, profiles: PublishProfile[]) {
  localStorage.setItem(key(project), JSON.stringify(profiles));
}

export function updateProfile(profiles: PublishProfile[], editing: string, profile: PublishProfile) {
  const name = profile.name.trim();
  if (!name || profiles.some((item) => item.name !== editing && item.name.toLowerCase() === name.toLowerCase())) {
    throw new Error(t('Enter a unique name.'));
  }
  return [...profiles.filter((item) => item.name !== editing), {
    name, title: profile.title.trim(), images: profile.images, notes: [...profile.notes],
    ...(profile.sidebar?.trim() ? { sidebar: profile.sidebar.trimEnd() } : {}),
    ...(profile.redirects?.trim() ? { redirects: profile.redirects.trim() } : {}),
  }];
}
