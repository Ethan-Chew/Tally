import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { cx, todayStr } from "../lib";
import { useSheetMotion } from "../motion";
import { Icon } from "./Icon";
import { cleanAmount } from "./ui";

export const isoDay = (d: Date) => d.toLocaleDateString("en-CA");
export const addDays = (iso: string, n: number) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return isoDay(d); };

const open: object[] = []; // the last one is on top, and the only one that listens to the keyboard

/**
 * Every pop-up: the gradient on top with the one thing it is about, the fields on a page below, and its main button always in view.
 * Slides up from the bottom on a phone, sits in the middle on a larger screen. With `onSubmit` the whole of it is a form.
 */
export function Sheet({ title, top, hero, children, footer, onSubmit, noValidate, onClose }: {
  title: string; top?: ReactNode; hero?: ReactNode; children?: ReactNode; footer?: ReactNode; onSubmit?: () => void; noValidate?: boolean; onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  useSheetMotion(back, box);
  const close = useRef(onClose);
  close.current = onClose;
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const [view, setView] = useState<{ height: number; top: number }>();

  useEffect(() => {
    const me = {};
    open.push(me);
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (open.at(-1) !== me) return;
      if (e.key === "Escape") return close.current();
      if (e.key !== "Tab" || !box.current) return;
      // Tab stays inside the pop-up
      const all = [...box.current.querySelectorAll<HTMLElement>("button:not(:disabled), input, select, textarea, summary")];
      const at = document.activeElement;
      if (at === (e.shiftKey ? all[0] : all.at(-1)) || at === box.current || !box.current.contains(at)) { e.preventDefault(); (e.shiftKey ? all.at(-1) : all[0])?.focus(); }
    };
    // a phone's keyboard covers the bottom of the page: stay in the part that can still be seen
    const vv = window.visualViewport;
    const onView = () => vv && setView(vv.scale === 1 && window.innerHeight - vv.height > 80 ? { height: vv.height, top: vv.offsetTop } : undefined);
    window.addEventListener("keydown", onKey);
    vv?.addEventListener("resize", onView);
    vv?.addEventListener("scroll", onView);
    return () => {
      open.splice(open.indexOf(me), 1);
      window.removeEventListener("keydown", onKey);
      vv?.removeEventListener("resize", onView);
      vv?.removeEventListener("scroll", onView);
      opener?.focus?.({ preventScroll: true });
    };
  }, [opener]);

  const inside = (
    <>
      <div className="shrink-0 pb-5 pt-4">
        <div className="flex min-h-9 items-center justify-between gap-3 px-4">
          {top ?? <h2 className="pl-1 text-[15px] font-semibold">{title}</h2>}
          <button type="button" className="hero-icon" onClick={onClose} aria-label="Close" title="Close"><Icon name="close" className="h-4 w-4" /></button>
        </div>
        {hero}
      </div>
      {children && <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain rounded-t-3xl bg-page p-4 text-zinc-900 sm:p-5">{children}</div>}
      <div className={cx("flex shrink-0 gap-2 bg-page px-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-zinc-900 sm:px-5 sm:pb-5", !!footer && "pt-2")}>{footer}</div>
    </>
  );
  const fill = "flex min-h-0 flex-1 flex-col";
  return (
    <div ref={back} className={cx("sheet fixed inset-x-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4", !view && "inset-y-0")} style={view} onMouseDown={onClose}>
      <div ref={box} tabIndex={-1} className="hero flex max-h-[94%] w-full flex-col overflow-hidden rounded-t-3xl outline-none sm:max-h-[min(100%,800px)] sm:max-w-[460px] sm:rounded-3xl" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => e.stopPropagation()}>
        {onSubmit ? <form noValidate={noValidate} className={fill} onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit(); }}>{inside}</form> : <div className={fill}>{inside}</div>}
      </div>
    </div>
  );
}

/** The pop-up's main button, and a delete button beside it where there is something to delete. */
export function MainButton({ disabled, onClick, children }: { disabled?: boolean; onClick?: () => void; children: ReactNode }) {
  return <button type={onClick ? "button" : "submit"} onClick={onClick} className="btn btn-primary !h-12 min-w-0 flex-1 !text-[15px]" disabled={disabled}>{children}</button>;
}
export function DeleteButton({ disabled, onClick }: { disabled?: boolean; onClick: () => void }) {
  return <button type="button" className="btn btn-danger !h-12 !w-12 shrink-0 !px-0" disabled={disabled} aria-label="Delete" title="Delete" onClick={onClick}><Icon name="trash" /></button>;
}

/** What the pop-up is about, large on the gradient. */
export function Lead({ icon, label, children, note }: { icon?: ReactNode; label?: string; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-5 pt-5 text-center">
      {icon && <div className="mb-3">{icon}</div>}
      {label && <p className="hero-muted text-[13px]">{label}</p>}
      <p className="max-w-full break-words text-[28px] font-semibold leading-tight tracking-tight tabular-nums">{children}</p>
      {note && <p className="hero-muted mt-1.5 text-[13px]">{note}</p>}
    </div>
  );
}

/** An amount, large on the gradient. The hidden copy of the text gives the box its width, so the currency sits right beside the number. */
export function AmountInput({ id, label = "Amount", value, onChange, onBlur, currency, invalid, autoFocus, balance }: {
  id?: string; label?: string; value: string; onChange: (v: string) => void; onBlur?: () => void; currency?: string; invalid?: boolean; autoFocus?: boolean;
  balance?: boolean; // what an account holds: may be zero or negative, and is typed over rather than added to
}) {
  return (
    <label className="flex cursor-text items-baseline justify-center gap-2.5 px-5 pb-1 pt-6">
      <span className="hero-muted text-lg font-medium">{currency}</span>
      <span className={cx("inline-grid min-w-0 font-semibold leading-tight tracking-tight tabular-nums", value.length > 9 ? "text-[36px]" : "text-[52px]")}>
        <span aria-hidden="true" className="invisible col-start-1 row-start-1 whitespace-pre pr-0.5">{value || "0.00"}</span>
        <input id={id} type="text" inputMode="decimal" size={1} autoComplete="off" autoFocus={autoFocus} aria-label={label} aria-invalid={invalid || undefined} placeholder="0.00" value={value}
          onChange={(e) => onChange(cleanAmount(e.target.value, balance))}
          onFocus={(e) => { if (balance) { const el = e.currentTarget; requestAnimationFrame(() => el.select()); } }}
          onBlur={() => { const n = Number(value); if (value !== "") onChange(Number.isFinite(n) && (balance || n > 0) ? n.toFixed(2) : ""); onBlur?.(); }}
          className="amount-input col-start-1 row-start-1 w-full min-w-0 bg-transparent outline-none" />
      </span>
    </label>
  );
}

/** A card of lines: what it is on the left, its value on the right. */
export const Lines = ({ children }: { children: ReactNode }) => <div className="divide-y divide-zinc-100 rounded-2xl bg-surface">{children}</div>;
export function Line({ icon, label, note, tight, children }: { icon?: string; label: string; note?: string; tight?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center gap-3 px-4 py-2">
      {icon && <Icon name={icon} className="h-[18px] w-[18px] shrink-0 text-zinc-500" />}
      <div className={cx(note ? "min-w-0 py-1" : "shrink-0", tight && "max-sm:hidden")}><div className="text-[14px]">{label}</div>{note && <div className="muted mt-0.5 text-xs">{note}</div>}</div>
      <div className={cx("ml-auto flex items-center justify-end gap-1.5", note ? "shrink-0" : "min-w-0")}>{children}</div>
    </div>
  );
}
export function DateLine({ id, label = "Date", value, onChange, onBlur, min, max, invalid }: { id?: string; label?: string; value: string; onChange: (v: string) => void; onBlur?: () => void; min?: string; max?: string; invalid?: boolean }) {
  const today = todayStr();
  return (
    <Line icon="calendar" label={label} tight>
      {([["Today", today], ["Yesterday", addDays(today, -1)]] as const).map(([name, d]) => (
        <button type="button" key={name} onClick={() => onChange(d)} aria-pressed={value === d} className={cx("rounded-full px-3 py-1.5 text-xs font-medium transition", value === d ? "bg-tint text-accent" : "text-zinc-600 hover:bg-soft")}>{name}</button>
      ))}
      <input id={id} className="line-input" type="date" min={min} max={max} value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} aria-label={label} aria-invalid={invalid || undefined} />
    </Line>
  );
}

/** A heading over a group of choices. */
export const Heading = ({ children, note }: { children: ReactNode; note?: string }) => <div className="mb-1.5 flex items-baseline justify-between"><span className="text-[13px] font-medium">{children}</span>{note && <span className="muted text-xs">{note}</span>}</div>;

/** One of a grid of choices: a round icon over its name. */
export function IconChoice({ on, icon, name, note, onClick }: { on: boolean; icon: ReactNode; name: string; note?: string; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} title={name}
      className={cx("flex min-w-0 flex-col items-center gap-1.5 rounded-2xl px-1 py-2.5 text-center text-xs transition", on ? "bg-tint font-semibold text-accent ring-2 ring-inset ring-accent" : "text-zinc-600 hover:bg-soft")}>
      {icon}
      <span className="w-full truncate">{name}</span>
      {note && <span className="-mt-1 text-[11px] font-medium text-accent">{note}</span>}
    </button>
  );
}

/** Small choices in a row; more than one can be on. */
export function Chips({ label, options, on, onToggle }: { label: string; options: { id: string; name: string }[]; on: string[]; onToggle: (id: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map((o) => <button type="button" key={o.id} aria-pressed={on.includes(o.id)} onClick={() => onToggle(o.id)} className={cx("rounded-full px-3 py-1.5 text-xs font-medium transition", on.includes(o.id) ? "bg-accent text-white dark:text-[#161616]" : "bg-soft text-zinc-600 hover:bg-tint-strong")}>{o.name}</button>)}
    </div>
  );
}

type Question = { title: string; text?: string; action?: string };
let put: ((q: Question & { answer: (yes: boolean) => void }) => void) | undefined;
/** Ask before something that can't be taken back. Resolves to true only when the button is pressed. */
export const ask = (q: Question) => new Promise<boolean>((answer) => (put ? put({ ...q, answer }) : answer(false)));
/** Shows what `ask` asks. Mounted once, in App. */
export function Asker() {
  const [q, setQ] = useState<(Question & { answer: (yes: boolean) => void }) | null>(null);
  useEffect(() => { put = setQ; return () => { put = undefined; }; }, []);
  if (!q) return null;
  const done = (yes: boolean) => { setQ(null); q.answer(yes); };
  return (
    <Sheet title={q.title} onClose={() => done(false)} top={<span className="flex h-9 w-9 items-center justify-center rounded-full bg-red-50 text-red-600"><Icon name="trash" /></span>}
      hero={<h2 className="break-words px-5 pt-3 text-[20px] font-semibold leading-snug tracking-tight">{q.title}</h2>}
      footer={<>
        <button type="button" autoFocus className="btn !h-12 flex-1 !text-[15px]" onClick={() => done(false)}>Cancel</button>
        <button type="button" className="btn btn-danger !h-12 flex-1 !text-[15px]" onClick={() => done(true)}>{q.action ?? "Delete"}</button>
      </>}>
      {q.text && <p className="text-[14px] text-zinc-600">{q.text}</p>}
    </Sheet>
  );
}
