import { normaliseName } from "./recurring.js";

/** "When the description contains `text`, fill in these": earlier rules win, and only blanks are filled. */
export interface Rule { id: string; text: string; category_id: string | null; merchant_id: string | null; tag_ids: string[] }
export interface Fields { category_id: string | null; merchant_id: string | null; tag_ids: string[] }

const plain = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
export const ruleMatches = (rule: Pick<Rule, "text">, name: string) => !!plain(rule.text) && plain(name).includes(plain(rule.text));

/** What the rules add to a transaction: only the fields that are blank now and that a matching rule sets. */
export function fillBlanks(rules: Rule[], name: string, now: Fields): Partial<Fields> {
  const hits = rules.filter((r) => ruleMatches(r, name));
  const out: Partial<Fields> = {};
  const category = hits.find((r) => r.category_id)?.category_id;
  const merchant = hits.find((r) => r.merchant_id)?.merchant_id;
  const tags = hits.find((r) => r.tag_ids.length)?.tag_ids;
  if (!now.category_id && category) out.category_id = category;
  if (!now.merchant_id && merchant) out.merchant_id = merchant;
  if (!now.tag_ids.length && tags) out.tag_ids = tags;
  return out;
}

/** The part of a description worth making a rule from: "GRAB* A-8812 SG" -> "GRAB". Always text that the description contains. */
export function ruleText(name: string): string {
  const part = name.split(/[0-9#*]+/).map((p) => p.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "")).find((p) => (p.match(/\p{L}/gu) ?? []).length >= 3);
  return part ?? name.trim();
}

export interface Candidate { id: string; account_id: string; date: string; amount: number; name: string }
const DAY = 86_400_000;
const HABIT = 4; // the same thing at the same price this often is a habit (a bus fare), not a mistake

const words = (s: string) => new Set(normaliseName(s).split(" ").filter((w) => w.length >= 4));
/** The same description once reference numbers are gone, or one that shares a real word ("FairPrice" and "NTUC FAIRPRICE 0123"). */
function alike(a: string, b: string) {
  if (normaliseName(a) === normaliseName(b)) return true;
  const other = words(b);
  return [...words(a)].some((w) => other.has(w));
}

/** Pairs in one account with the same amount, at most two days apart and with similar descriptions; [earlier, later], newest first. */
export function possibleDuplicates<T extends Candidate>(rows: T[]): [T, T][] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    if (!r.amount) continue;
    const k = `${r.account_id}|${r.amount.toFixed(4)}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const pairs: [T, T][] = [];
  for (const list of groups.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const used = new Set<string>();
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i]!, b = list[j]!;
      if (Date.parse(b.date) - Date.parse(a.date) > 2 * DAY) break;
      if (used.has(b.id) || !alike(a.name, b.name)) continue;
      if (list.filter((x) => alike(x.name, b.name)).length >= HABIT) continue;
      used.add(b.id);
      pairs.push([a, b]);
    }
  }
  return pairs.sort((p, q) => q[1].date.localeCompare(p[1].date));
}
