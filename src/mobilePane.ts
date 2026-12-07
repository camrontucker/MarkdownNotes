import { useSyncExternalStore } from 'react';

/**
 * Phones: which pane a note shows, the editor or the preview. Shared by every note but not saved, so the
 * app starts in the preview, as does each new note (see `showPreviewPane`).
 */
type Pane = 'editor' | 'preview';

let pane: Pane = 'preview';
const listeners = new Set<() => void>();

export function setMobilePane(next: Pane) {
  if (next === pane) return;
  pane = next;
  listeners.forEach((listener) => listener());
}

/** A new note opens in the preview. */
export const showPreviewPane = () => setMobilePane('preview');

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useMobilePane() {
  return [useSyncExternalStore(subscribe, () => pane), setMobilePane] as const;
}
