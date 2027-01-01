import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** The place under the menu, inside the gradient header, that a page can fill. */
export const HeroSlot = createContext<HTMLElement | null>(null);

export function Hero({ children }: { children: ReactNode }) {
  const slot = useContext(HeroSlot);
  return slot ? createPortal(children, slot) : null;
}
