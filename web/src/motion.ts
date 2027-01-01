import { useId, useLayoutEffect, useRef, type RefObject } from "react";

/** Movement that CSS can't do alone. Simple entrances are classes in index.css: enter, reveal, wipe and bar. */
const EASE = "cubic-bezier(0.22, 0.8, 0.24, 1)";
/** The device asks for less movement: everything then changes at once. */
export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

type Spot = { text: string; left: number; width: number; gone?: number };
const spots = new Map<string, Spot>();

/**
 * Tabs whose highlight slides to the one just chosen. The highlight is that tab's `::before`.
 * Give a `name` to tabs that are drawn again on each page, so the slide carries over from one page to the next.
 */
export function useGlide<T extends HTMLElement>(name?: string): RefObject<T | null> {
  const own = useId();
  const key = name ?? own;
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const on = ref.current?.querySelector<HTMLElement>('[aria-pressed="true"], [aria-current="page"]');
    if (!on || !on.offsetWidth) return;
    const was = spots.get(key);
    const now: Spot = { text: on.textContent ?? "", left: on.offsetLeft, width: on.offsetWidth };
    spots.set(key, now);
    if (!was || was.text === now.text || (was.gone && Date.now() - was.gone > 1000) || calm()) return;
    on.animate([{ left: `${was.left - now.left}px`, width: `${was.width}px`, right: "auto" }, { left: "0px", width: `${now.width}px`, right: "auto" }], { duration: 280, easing: EASE, pseudoElement: "::before" });
  });
  useLayoutEffect(() => () => {
    const last = spots.get(key);
    if (name && last) last.gone = Date.now(); else spots.delete(key);
  }, [key, name]);
  return ref;
}

/** The page header grows or shrinks to the next page's instead of jumping, and keeps its height while that page loads. */
export function useHeaderHeight(slot: HTMLElement | null) {
  useLayoutEffect(() => {
    const box = slot?.parentElement;
    if (!slot || !box) return;
    let last = 0, width = 0, run: Animation | undefined;
    const check = () => {
      if (!slot.childElementCount) { if (last) box.style.minHeight = `${last}px`; return; }
      const from = run ? box.getBoundingClientRect().height : last;
      run?.cancel();
      run = undefined;
      box.style.minHeight = "";
      const to = box.offsetHeight;
      if (from && Math.abs(from - to) > 1 && width === box.offsetWidth && !calm()) {
        const a = run = box.animate([{ height: `${from}px`, minHeight: "0px" }, { height: `${to}px`, minHeight: "0px" }], { duration: 320, easing: EASE });
        a.onfinish = () => { if (run === a) run = undefined; };
      }
      last = to;
      width = box.offsetWidth;
    };
    const seen = new ResizeObserver(check);
    seen.observe(slot);
    return () => { seen.disconnect(); run?.cancel(); };
  }, [slot]);
}

/** A pop-up changes height smoothly when what is in it changes, and leaves the way it came. */
export function useSheetMotion(back: RefObject<HTMLElement | null>, box: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const outer = back.current, el = box.current;
    if (!outer || !el) return;
    let last = el.offsetHeight, run: Animation | undefined;
    const check = () => {
      if (run) return; // its own movement
      const to = el.offsetHeight, from = last;
      last = to;
      if (Math.abs(from - to) < 2 || calm()) return;
      run = el.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 240, easing: EASE });
      run.onfinish = () => { run = undefined; check(); };
    };
    const seen = new ResizeObserver(check);
    seen.observe(el);
    return () => {
      seen.disconnect();
      if (calm()) return;
      // React takes the pop-up away at once, so a lifeless copy of it plays the exit
      const ghost = outer.cloneNode(true) as HTMLElement;
      const from = outer.querySelectorAll("*"), to = ghost.querySelectorAll<HTMLElement>("*");
      const scrolled = [...from].map((x, i) => [i, x.scrollTop] as const).filter(([, top]) => top > 0);
      to.forEach((x) => { x.removeAttribute("id"); x.removeAttribute("role"); });
      ghost.inert = true;
      ghost.setAttribute("aria-hidden", "true");
      ghost.classList.add("sheet-out");
      queueMicrotask(() => {
        if (outer.isConnected) return;
        document.body.append(ghost);
        scrolled.forEach(([i, top]) => { to[i]!.scrollTop = top; });
        setTimeout(() => ghost.remove(), 200);
      });
    };
  }, [back, box]);
}
