/**
 * Keeps the app on the part of the screen that can be seen. When a phone's keyboard opens, iOS Safari
 * doesn't shrink the page: it slides the whole page up to keep the caret in view, which takes the top
 * bar off the screen. Following the visible area (its top and height, as CSS variables the phone
 * layout uses) keeps the top bar at the top and the note above the keyboard. Android browsers shrink
 * the page themselves (see the viewport tag in index.html).
 */
export function followVisibleScreen() {
  const screen = window.visualViewport;
  if (!screen) return;
  const root = document.documentElement;
  const update = () => {
    root.style.setProperty('--visible-top', `${screen.offsetTop}px`);
    root.style.setProperty('--visible-height', `${screen.height}px`);
    // The page itself never scrolls; undo any scroll the browser makes to show the caret.
    if (window.scrollY) window.scrollTo(0, 0);
  };
  update();
  screen.addEventListener('resize', update);
  screen.addEventListener('scroll', update);
}
