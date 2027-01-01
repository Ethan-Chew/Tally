import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

const KEY = "recurring:hidden";

/** "Not recurring" choices used to live in the browser. Hand any that are left here to the server, once. */
export function useHiddenRecurringMove() {
  const qc = useQueryClient();
  useEffect(() => {
    let keys: string[] = [];
    try { keys = JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return; }
    if (!Array.isArray(keys) || !keys.length) return;
    api("/api/recurring/hidden", { method: "PUT", body: { keys, hidden: true } })
      .then(() => { localStorage.removeItem(KEY); return qc.invalidateQueries(); })
      .catch(() => { /* still in the browser: tried again next time */ });
  }, [qc]);
}
