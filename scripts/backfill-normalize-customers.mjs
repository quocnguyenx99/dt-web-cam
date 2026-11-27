// One-off local backfill script: recompute customers.name_normalized with the hardened normalizeName().
// Local D1 ONLY (never touches remote). Does NOT auto-merge colliding customers — skips & reports collisions.
// Usage:
//   node scripts/backfill-normalize-customers.mjs [--dry]
import { execFileSync } from "node:child_process";
import { normalizeName } from "../shared/normalize.ts";

const args = process.argv.slice(2);
if (args.includes("--remote")) {
  console.error("Refusing to run with --remote: this backfill script is local-only.");
  process.exit(1);
}
const DRY = args.includes("--dry");

function runLocalSql(sql) {
  const out = execFileSync(
    "npx",
    ["wrangler", "d1", "execute", "atvncg-db", "--local", "--json", "--command", sql],
    { encoding: "utf8" },
  );
  const parsed = JSON.parse(out);
  return parsed[0]?.results ?? [];
}

function sqlQuote(str) {
  return `'${str.replace(/'/g, "''")}'`;
}

const rows = runLocalSql("SELECT id, social_name, name_normalized FROM customers ORDER BY id;");
const byNextKey = new Map();
const emptyKeyRows = [];

for (const row of rows) {
  const next = normalizeName(String(row.social_name ?? ""));
  if (!next) {
    emptyKeyRows.push(row);
    continue;
  }
  const bucket = byNextKey.get(next) ?? [];
  bucket.push({ ...row, next_normalized: next });
  byNextKey.set(next, bucket);
}

const collisions = [];
const toUpdate = [];
let unchanged = 0;

for (const [nextKey, bucket] of byNextKey.entries()) {
  if (bucket.length > 1) {
    collisions.push({ nextKey, rows: bucket });
    continue;
  }
  const row = bucket[0];
  if (row.name_normalized !== nextKey) {
    toUpdate.push(row);
  } else {
    unchanged++;
  }
}

console.log(`[BACKFILL${DRY ? " DRY" : ""}] Scanned ${rows.length} local customer(s).`);
console.log(`- Unchanged: ${unchanged}`);
console.log(`- Needs update: ${toUpdate.length}`);
for (const r of toUpdate) {
  console.log(`  ~ #${r.id} "${r.social_name}": "${r.name_normalized}" → "${r.next_normalized}"`);
}
console.log(`- Collisions (skipped, NOT auto-merged): ${collisions.length}`);
for (const col of collisions) {
  console.log(`  ! Collision on "${col.nextKey}":`);
  for (const r of col.rows) {
    console.log(`      #${r.id} social_name="${r.social_name}" old_normalized="${r.name_normalized}"`);
  }
}
if (emptyKeyRows.length) {
  console.log(`- Empty normalized key (skipped): ${emptyKeyRows.length}`);
  for (const r of emptyKeyRows) {
    console.log(`  ! #${r.id} social_name="${r.social_name}" old_normalized="${r.name_normalized}"`);
  }
}

if (DRY || toUpdate.length === 0) {
  console.log(DRY ? "Dry run complete (no DB changes)." : "No rows required updating.");
  process.exit(0);
}

const statements = toUpdate
  .map((r) => `UPDATE customers SET name_normalized = ${sqlQuote(r.next_normalized)} WHERE id = ${Number(r.id)};`)
  .join(" ");
runLocalSql(statements);
console.log(`✓ Updated ${toUpdate.length} customer(s) in local D1.`);
