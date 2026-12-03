import { useEffect, useState } from 'react';

/** Phone-sized screens, where the layout condenses. Matches the CSS breakpoint in App.css. */
export const MOBILE_QUERY = '(max-width: 700px)';

export const isMobileScreen = () => window.matchMedia(MOBILE_QUERY).matches;

/** Whether `query` matches, kept current as the window resizes. */
export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}
