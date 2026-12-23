# Commit plan

Nothing here is done until the owner agrees. Commit `082625f` (320 files) is already made on this computer and not pushed. It has been reviewed again, and the defects found in it are corrected in commit 1 below.

| # | Commit | Holds |
|---|---|---|
| 1 | API: items, receiving safety and corrections | `apps/api`, `packages/shared`, `.env.example`, both new migrations with their code |
| 2 | Phone: item management and goods receiving | `apps/mobile`, `pnpm-lock.yaml` |
| 3 | Web: photos, receiving questions, branch labels, browser tests | `apps/web`, `tests/e2e`, `eslint.config.*` if changed |
| 4 | Move to godevsflow.com | Files listed in [the migration plan](../domain-migration/DOMAIN_MIGRATION_PLAN.md) |
| 5 | Documents | `docs` |

The order matters: the API comes first and keeps older apps working. Files touched by the domain move and by another commit go into the earlier one.

## Before pushing

1. The GitHub repository must be private. Check it, and who has access.
2. Some files are already staged in their older state. Stage each commit's files again so the final state is taken.
3. Push, then wait for the checks on GitHub to pass. Pushing does not deploy.

## Before any production database is migrated

1. Make a backup with `scripts/db-backup.mjs`, and restore it into a scratch database.
2. Verify that copy, migrate it, and compare.
3. Set `MFA_ENCRYPTION_KEY` on the server, never in Git.

## Going back

The new columns have defaults and older code ignores them, so going back to older code needs no database change. If the data itself must go back, restore the backup.
