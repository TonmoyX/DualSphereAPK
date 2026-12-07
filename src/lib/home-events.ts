/** "Go to the top of Home and refresh" — fired by the logo and by tapping Home while already on Home (Facebook-style). */
const listeners = new Set<() => void>();
export function onHomeTop(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function goHomeTop() {
  listeners.forEach((fn) => fn());
}
