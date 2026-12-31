/**
 * Does the database have what this program needs? A merge can publish the server before the database step of the same
 * release was run. Such a server would start, and then fail at the first purchase or bill. Asked once, when the server starts.
 *
 * More than needed is fine: an older program must run with a newer database, so that a release can be taken back.
 */
import { DB_COLUMNS, DB_ENUMS } from './schema-meta.generated';

type Lists = Readonly<Record<string, readonly string[]>>;
export interface Found { columns: Lists; enums: Lists }

/** What is missing, as `table`, `table.column` or `list: value`. */
export function missingIn(found: Found, columns: Lists = DB_COLUMNS, enums: Lists = DB_ENUMS): string[] {
  const out: string[] = [];
  for (const [table, names] of Object.entries(columns)) {
    const there = found.columns[table];
    if (!there) out.push(table);
    else out.push(...names.filter((n) => !there.includes(n)).map((n) => `${table}.${n}`));
  }
  for (const [list, values] of Object.entries(enums)) {
    const there = found.enums[list];
    if (!there) out.push(list);
    else out.push(...values.filter((v) => !there.includes(v)).map((v) => `${list}: ${v}`));
  }
  return out;
}

/** One line for the log: the first ten names are enough to recognise the missing step. */
export const missingText = (missing: readonly string[]) =>
  `The database lacks ${missing.length} thing(s) this version needs: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ', …' : ''}. Run the migrations first (scripts/hosted-db.mjs migrate)`;
