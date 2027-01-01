const PATHS: Record<string, string> = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  accounts: "M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18M7 15h3",
  transactions: "M7 7h13M16 3l4 4-4 4M17 17H4M8 13l-4 4 4 4",
  calendar: "M7 3v4M17 3v4M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  budgets: "M12 3a9 9 0 1 0 9 9h-9zM15 3.5A9 9 0 0 1 20.5 9H15z",
  import: "M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3",
  categories: "M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM8 8h.01",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff: "M3 3l18 18M10.6 5.1A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 4.4-1M9.9 9.9a3 3 0 0 0 4.2 4.2",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  trend: "M3 17l6-6 4 4 8-8M15 7h6v6",
  coin: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM14.5 9.5c-.5-.8-1.3-1.2-2.5-1.2-1.4 0-2.4.7-2.4 1.8 0 2.6 5 1.2 5 3.8 0 1.1-1 1.9-2.6 1.9-1.2 0-2.2-.5-2.7-1.4M12 6.5v1.8M12 15.7v1.8",
  car: "M5 16h14M6 16l1.5-6h9L18 16M7 19v-3M17 19v-3M8 13h.01M16 13h.01",
  card: "M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18",
  building: "M4 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M14 9h5a1 1 0 0 1 1 1v11M2 21h20M8 8h2M8 12h2M8 16h2",
  edit: "M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16zM14 6l4 4",
  swap: "M7 7h13M16 3l4 4-4 4M17 17H4M8 13l-4 4 4 4",
  arrowUp: "M12 19V5M5 12l7-7 7 7",
  arrowDown: "M12 5v14M19 12l-7 7-7-7",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12M9 7V4h6v3",
  book: "M4 5.5A2.5 2.5 0 0 1 6.5 3H20v14H6.5A2.5 2.5 0 0 0 4 19.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  smile: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 14s1.5 2 4 2 4-2 4-2M9 9.5h.01M15 9.5h.01",
  plane: "M17.8 19.2 16 11l3.5-3.5a2.1 2.1 0 0 0-3-3L13 8 4.8 6.2 3.5 7.5l6.3 3.2-3.2 3.2-3-.5-1 1 4 2 2 4 1-1-.5-3 3.2-3.2 3.2 6.3z",
  utensils: "M4 3v7a2 2 0 0 0 2 2v9M8 3v7a2 2 0 0 1-2 2M6 3v7M16 21V3c-2 1-4 3-4 7 0 2 1.5 3 4 3",
  heart: "M12 21s-7-4.4-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.6-9 9-9 9z",
  pill: "M10.5 20.5a5 5 0 0 1-7-7l10-10a5 5 0 0 1 7 7zM8.5 8.5l7 7",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  cart: "M3 4h2l2.4 11h10.2L20 7H6M9 20h.01M17 20h.01",
  bus: "M5 4h14a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 11h16M7 17v3M17 17v3M8 14h.01M16 14h.01",
  bulb: "M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z",
  shapes: "M12 3l4.5 7.5h-9zM4 14h7v7H4zM17.5 14a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z",
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
  monitor: "M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 21h8M12 17v4",
  upload: "M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3",
  database: "M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  grid: "M8 8h.01M16 8h.01M8 16h.01M16 16h.01M6.5 6.5h3v3h-3zM14.5 6.5h3v3h-3zM6.5 14.5h3v3h-3zM14.5 14.5h3v3h-3z",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  filter: "M4 6h16M7 12h10M10 18h4",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  chevronLeft: "M15 18l-6-6 6-6",
  chevronRight: "M9 18l6-6-6-6",
  chevronDown: "M6 9l6 6 6-6",
  cup: "M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3v3M12 3v3",
  film: "M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 4v16M16 4v16M3 9h5M3 15h5M16 9h5M16 15h5",
  bag: "M6 8h12l1 12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1zM9 11V7a3 3 0 0 1 6 0v4",
  briefcase: "M4 8h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM9 8V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3M3 13h18",
  dumbbell: "M6 6v12M3 9v6M18 6v12M21 9v6M6 12h12",
  repeat: "M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3",
};

export function Icon({ name, className = "h-[18px] w-[18px]" }: { name: keyof typeof PATHS | string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={PATHS[name] ?? ""} />
    </svg>
  );
}

/** lucide icon names stored on categories -> our drawings. */
const LUCIDE: Record<string, string> = {
  book: "book", drama: "smile", battery: "plane", utensils: "utensils", "hand-helping": "heart", pill: "pill", house: "home",
  "piggy-bank": "shield", "shopping-cart": "cart", "credit-card": "card", bus: "bus", lightbulb: "bulb", "circle-dollar-sign": "coin", shapes: "shapes",
};
/** A few category names read better with a more fitting icon than whatever was stored. */
const BY_NAME: [RegExp, string][] = [[/fly|flight|travel|airline/i, "plane"], [/insur/i, "shield"], [/gift|donat|charit/i, "heart"], [/subscri/i, "card"]];

/** More specific drawings, for lists where categories have to be told apart at a glance. */
const SPECIFIC: [RegExp, string][] = [
  [/coffee|cafe|café|\btea\b/i, "cup"], [/grocer|supermarket/i, "cart"], [/\bgym|fitness|\bsport/i, "dumbbell"], [/utilit|electric|power|water/i, "bulb"],
  [/subscri/i, "repeat"], [/shop|cloth/i, "bag"], [/salary|wage|payroll/i, "briefcase"], [/freelanc/i, "monitor"], [/dividend|interest/i, "coin"],
];
const MORE_LUCIDE: Record<string, string> = { home: "home", film: "film", "shopping-bag": "bag", "heart-pulse": "heart", briefcase: "briefcase", laptop: "monitor", coins: "coin", plane: "plane", dumbbell: "dumbbell", coffee: "cup" };
export function specificIconName(lucide?: string | null, name?: string | null): string {
  const byName = name ? SPECIFIC.find(([re]) => re.test(name))?.[1] : undefined;
  if (byName) return byName;
  const usual = categoryIconName(lucide, name);
  return usual === "shapes" && lucide ? MORE_LUCIDE[lucide] ?? usual : usual;
}

export function categoryIconName(lucide?: string | null, name?: string | null): string {
  const byName = name ? BY_NAME.find(([re]) => re.test(name))?.[1] : undefined;
  return byName ?? (lucide ? LUCIDE[lucide] : undefined) ?? "shapes";
}
