import { useReview } from "../hooks";
import { Tile } from "./ui";

/** Home's nudge to tidy up; gone when there is nothing to do. */
export function TidyUp() {
  const r = useReview().data;
  if (!r || !(r.uncategorized + r.duplicates)) return null;
  const note = [r.uncategorized && `${r.uncategorized.toLocaleString()} without a category`, r.duplicates && `${r.duplicates.toLocaleString()} possible duplicate${r.duplicates === 1 ? "" : "s"}`].filter(Boolean).join(", ");
  return <Tile to="/review" label="Tidy up" value={`${(r.uncategorized + r.duplicates).toLocaleString()} to review`} note={note} />;
}
