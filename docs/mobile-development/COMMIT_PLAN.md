# Commit plan

Approved by the owner on 24 December 2026. The commits go to the branch `phase-5/sprint-1`, **not straight to `main`**. The repository is private. The owner approved the merge into `main` on the same day, for when the checks on GitHub pass.

The branch name matters: GitHub runs the checks by itself for `main` and for branches that start with `phase-`.

| # | Commit | Holds |
|---|---|---|
| 1 | Checks: enough memory for the style check, and a request limit that fits the browser tests | `.github/workflows/ci.yml` |
| 2 | API: plans start after payment; plans, add-ons and public API corrected | `packages/shared`, `apps/api`, `database/sql`, two new migrations |
| 3 | Web: plan pages, console, blank pages and old form values, stock counts in parts | `apps/web`, `tests/e2e` |
| 4 | Phone: identifier `com.godevsflow.app`, closed screen, plan and use, flows | `apps/mobile` |
| 5 | Documents | `docs` |
| 6 | Bill numbers in Indian scripts: the same key on every system | One new migration and its test, two phone flows, `docs/execution` |

Commit 6 was not in the approved plan. The checks on GitHub found a fault after the push, and it corrects that fault.

After it came the regenerated SQL scripts, and then, at the owner's request, the new plan section of the homepage. See [its report](../website/PRICING_SECTION_IMPLEMENTATION_REPORT.md).

The API comes first. It keeps older apps working.

## Before pushing

1. Some files are staged in an older state. Stage each commit's files again, so that the final state is taken.
2. Push, then wait for the checks on GitHub. They have been red since `979ddf4`, because the style check ran out of memory; commit 1 corrects that. Pushing does not deploy.

## Before any production database is migrated

1. Back up with `node scripts/db-backup.mjs backup <address> <folder>` and check that files were written.
2. Restore into an empty database, migrate that copy, and compare.
3. Set `MFA_ENCRYPTION_KEY` on the server, never in Git.

## Going back

The new columns are empty or have defaults, and older code ignores them. Going back to older code needs no database change. If the data itself must go back, restore the backup.
