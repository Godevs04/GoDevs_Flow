-- New values only. PostgreSQL does not allow a new value to be used in the migration that adds it, so this one is separate.
ALTER TYPE "PlanStatus" ADD VALUE IF NOT EXISTS 'draft' BEFORE 'active';
ALTER TYPE "SaasLineKind" ADD VALUE IF NOT EXISTS 'addon' BEFORE 'setup_fee';
