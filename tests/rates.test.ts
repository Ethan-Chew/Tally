// Run: npx tsx tests/rates.test.ts
import assert from "node:assert/strict";
import { missingRanges, readRates } from "../server/src/lib/rates.ts";

const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); console.log("PASS", m); };
const T = "2026-10-31";

eq(missingRanges(null, "2026-01-05", T), [{ from: "2026-01-05", to: T }], "no rates yet: from the first entry to today");
eq(missingRanges(null, "2026-12-25", T), [{ from: T, to: T }], "only future entries: just today");
eq(missingRanges({ first: "2024-01-01", last: "2025-07-23" }, "2024-03-01", T), [{ from: "2025-07-24", to: T }], "carries on after the newest rate");
eq(missingRanges({ first: "2024-01-01", last: T }, "2024-03-01", T), [], "up to date: nothing to ask for");
eq(missingRanges({ first: "2026-10-01", last: T }, "2026-09-01", T), [{ from: "2026-09-01", to: "2026-09-30" }], "older entries imported later: fills the start");
eq(missingRanges({ first: "2026-10-01", last: T }, "2026-09-01", T, "2026-09-01"), [], "doesn't keep asking for a start that isn't published");

const row = (date: string, rate: unknown, quote = "SGD") => ({ date, base: "USD", quote, rate });
const range = { from: "2026-10-01", to: "2026-10-03" };
eq(readRates([row("2026-10-02", 1.3), row("2026-10-01", 1.29)], "USD", "SGD", range), [{ date: "2026-10-01", rate: 1.29 }, { date: "2026-10-02", rate: 1.3 }], "rates come back in date order");
eq(readRates([row("2026-10-04", 1.3), row("2026-10-02", 0), row("2026-10-02", "1.3"), row("2026-10-02", 0.9, "EUR"), null], "USD", "SGD", range), [], "tomorrow's, zero, text and other pairs are dropped");
assert.throws(() => readRates({ message: "not found" }, "USD", "SGD", range)); console.log("PASS an unexpected answer is an error");
console.log("all rates tests passed");
