import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useRates } from "../hooks";

/** Without a rate an amount is counted one for one, which makes every total it is part of wrong: say so. */
export function RatesNotice() {
  const missing = useRates().data?.missing ?? [];
  const qc = useQueryClient();
  const before = useRef(0);
  useEffect(() => {
    if (missing.length < before.current) qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "rates" }); // a rate arrived: redo the totals
    before.current = missing.length;
  }, [missing.length, qc]);
  if (!missing.length) return null;
  return (
    <p role="alert" className="rounded-2xl bg-amber-50 px-5 py-4 text-[13px] text-amber-700">
      No exchange rate for {missing.join(", ")}, so those amounts are counted one for one and totals are off. <Link to="/settings" className="font-medium underline">Update rates</Link>
    </p>
  );
}
