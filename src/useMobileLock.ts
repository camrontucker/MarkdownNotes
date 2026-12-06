import { useStoredBoolean } from './storage';
import { MOBILE_QUERY, useMediaQuery } from './useMediaQuery';

/** Phones: whether notes are locked (read only, whichever view), remembered. Never locked elsewhere. */
export function useMobileLock() {
  const mobile = useMediaQuery(MOBILE_QUERY);
  const [locked, setLocked] = useStoredBoolean('mdnotes.mobileLocked', false);
  return [mobile && locked, () => setLocked(!locked)] as const;
}
