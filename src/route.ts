/**
 * Shortcut addresses, in the part after #: `#trash`, `#archive`, `#settings`, or `#note/<id>` for one note.
 * They work only in a browser that has the note (notes live in the browser and your own synced storage).
 */

import { HOSTED_URL, isNativeApp } from './native';

export type Panel ='trash' | 'archive' | 'settings';
export type Route = { panel: Panel | null; noteId?: string };

const PANELS: readonly string[] = ['trash', 'archive', 'settings'];

export function readRoute(hash = location.hash): Route {
  const path = decodeURIComponent(hash.replace(/^#\/?/, ''));
  if (PANELS.includes(path)) return { panel: path as Panel };
  const note = /^note\/([\w-]+)$/.exec(path);
  return note ? { panel: null, noteId: note[1] } : { panel: null };
}

export const hashFor = ({ panel, noteId }: Route) => (panel ? `#${panel}` : noteId ? `#note/${noteId}` : '');

/** The full address of a note, to bookmark or paste (in the phone apps, on the hosted web app). */
export const noteLink = (noteId: string) =>
  (isNativeApp ? HOSTED_URL : location.origin + location.pathname + location.search) + hashFor({ panel: null, noteId });
