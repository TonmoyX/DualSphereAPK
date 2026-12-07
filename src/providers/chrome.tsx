import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated } from 'react-native';

/**
 * Mobile app-style bars (same as the web's useHideOnScroll): the top bar and bottom tab bar slide away
 * while scrolling DOWN and come back on scroll UP or near the top. Small jitters are ignored.
 */
interface Ctx { hidden: boolean; anim: Animated.Value; onScrollY: (y: number, contentH?: number, viewH?: number) => void; show: () => void }
const ChromeCtx = createContext<Ctx | null>(null);

// Hiding the bars makes the list ~110px taller. On short pages that shrinks the scroll range, the list snaps back,
// which looks like "scrolling up" and brings the bars back → endless up/down. So only hide when there's real room to scroll.
const MIN_EXTRA = 320;
const SETTLE_MS = 350; // ignore scroll changes caused by the bars' own slide animation

export function ChromeProvider({ children }: { children: ReactNode }) {
  const [hidden, setHidden] = useState(false);
  const [anim] = useState(() => new Animated.Value(0));
  const last = useRef(0);
  const settleUntil = useRef(0);
  const hiddenRef = useRef(false);

  useEffect(() => {
    hiddenRef.current = hidden;
    Animated.timing(anim, { toValue: hidden ? 1 : 0, duration: 250, useNativeDriver: false }).start();
  }, [hidden, anim]);

  const set = useCallback((h: boolean) => {
    if (h === hiddenRef.current) return;
    hiddenRef.current = h;
    settleUntil.current = Date.now() + SETTLE_MS;
    setHidden(h);
  }, []);

  const onScrollY = useCallback((raw: number, contentH?: number, viewH?: number) => {
    const y = Math.max(raw, 0);
    // Not enough content to be worth hiding the bars
    if (contentH != null && viewH != null && contentH - viewH < MIN_EXTRA) {
      last.current = y;
      set(false);
      return;
    }
    // While the bars slide, the list resizes and the offset jumps — just track it
    if (Date.now() < settleUntil.current) { last.current = y; return; }
    const delta = y - last.current;
    const threshold = 8;
    if (y <= 64) set(false);
    else if (delta > threshold) set(true);
    else if (delta < -threshold) set(false);
    if (Math.abs(delta) > threshold || y <= 64) last.current = y;
  }, [set]);
  const show = useCallback(() => { last.current = 0; set(false); }, [set]);

  return <ChromeCtx.Provider value={{ hidden, anim, onScrollY, show }}>{children}</ChromeCtx.Provider>;
}

const fallback: Ctx = { hidden: false, anim: new Animated.Value(0), onScrollY: () => {}, show: () => {} };
export const useChrome = () => useContext(ChromeCtx) ?? fallback;
