import { Link } from "react-router-dom";
import { useReview } from "../hooks";
import { Icon } from "./Icon";

const some = (n: number, one: string, many: string) => (n ? `${n.toLocaleString()} ${n === 1 ? one : many}` : "");

/** Home's nudge to tidy up; gone when there is nothing to do. */
export function TidyUp() {
  const r = useReview().data;
  if (!r || !(r.uncategorized + r.duplicates)) return null;
  return (
    <Link to="/review" className="card flex items-center gap-4 px-5 py-5 transition hover:bg-soft sm:px-7">
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium">Tidy up</div>
        <p className="muted mt-1 text-[13px]">{[some(r.uncategorized, "transaction without a category", "transactions without a category"), some(r.duplicates, "possible duplicate", "possible duplicates")].filter(Boolean).join(", ")}</p>
      </div>
      <Icon name="chevronRight" className="h-4 w-4 shrink-0 text-zinc-400" />
    </Link>
  );
}
