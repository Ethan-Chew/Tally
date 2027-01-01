import { calm } from "./motion";

/** Light / dark / follow-the-system. The `dark` class on <html> flips the colour variables defined in index.css. */
export type Theme = "system" | "light" | "dark";
const KEY = "maybe.theme";

export function getTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark") return v;
  } catch { /* storage blocked */ }
  return "system";
}

export const isDark = (t: Theme = getTheme()) => t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);

export function applyTheme(t: Theme = getTheme()) {
  document.documentElement.classList.toggle("dark", isDark(t));
  // the phone's status bar continues the top of the header
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = isDark(t) ? "#161616" : "#e6e3da";
}

export function setTheme(t: Theme) {
  try { localStorage.setItem(KEY, t); } catch { /* ignore */ }
  // one look fades into the other, where the browser can
  if (isDark(t) !== document.documentElement.classList.contains("dark") && "startViewTransition" in document && !calm()) document.startViewTransition(() => applyTheme(t));
  else applyTheme(t);
}

/** Re-apply when the OS theme changes (only matters in "system" mode). */
export function watchSystemTheme() {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const on = () => getTheme() === "system" && applyTheme("system");
  mq.addEventListener("change", on);
  return () => mq.removeEventListener("change", on);
}
