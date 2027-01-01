import { distinctColors } from "../web/src/categoryColors";

let failed = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? "PASS" : "FAIL"} ${name}`); if (!ok) failed++; };
const cat = (name: string, color: string) => ({ id: name, name, color });

const own = distinctColors([cat("Food", "#e99537"), cat("Rent", "#6471eb")]);
check("different colours are kept", own.get("Food") === "#e99537" && own.get("Rent") === "#6471eb");

const shared = [cat("Groceries", "#e99537"), cat("Coffee", "#e99537"), cat("Dining out", "#e99537"), cat("Rent", "#6471eb")];
const a = distinctColors(shared);
check("a shared colour is split up", new Set(a.values()).size === 4);
check("the first by name keeps it", a.get("Coffee") === "#e99537");
check("the order given doesn't matter", [...distinctColors([...shared].reverse())].every(([id, c]) => a.get(id) === c));

const many = distinctColors(Array.from({ length: 18 }, (_, i) => cat(`c${i}`, "#e99537")));
check("eighteen sharing one colour all differ", new Set(many.values()).size === 18);
check("an odd saved colour still gets one", /^#/.test(distinctColors([cat("X", "orange")]).get("X") ?? ""));

if (failed) process.exit(1);
console.log("all category colour tests passed");
