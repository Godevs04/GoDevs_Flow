/**
 * Resets two-step sign-in for a TeamGoDevs staff member who lost their phone and recovery codes:
 *   pnpm platform:mfa-reset person@example.com
 * Signs them out everywhere. Their password stays; the next sign-in sets up a new authenticator.
 */
import { config } from '../config';
import { connectDb, disconnectDb } from '../db/client';
import { resetStaffMfa } from '../modules/platform/staff-mfa.service';

async function main() {
  const email = process.argv.slice(2).find((a) => a !== '--');
  if (!email) throw new Error('Give the email of the staff member: pnpm platform:mfa-reset person@example.com');
  await connectDb(config.DATABASE_URL);
  const { name } = await resetStaffMfa(email);
  console.log(`Two-step sign-in reset for ${name}. Ask them to sign in now and set up their authenticator.`);
}

main()
  .catch((e: unknown) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; })
  .finally(() => disconnectDb().catch(() => undefined));
