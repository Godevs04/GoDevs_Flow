/**
 * Prepares an empty production database: first administrator, module catalogue and plans.
 * Run it after the migrations and before the first customer signs up.
 *
 *   pnpm platform:setup --check catalogue.json       checks the file; changes nothing
 *   pnpm platform:setup --catalogue catalogue.json   sets up whatever is still missing; the plans stay hidden
 *   pnpm platform:setup --catalogue catalogue.json --publish   the same, and customers can sign up at once
 *
 * In the API image: node dist/setup.js --catalogue catalogue.json
 *
 * The administrator comes from SETUP_ADMIN_EMAIL, SETUP_ADMIN_NAME and SETUP_ADMIN_PASSWORD, or is asked for.
 * The password is never accepted on the command line, where other users of the machine could read it.
 * Start from setup/catalogue.example.json: the plans have their approved prices; limits and module prices are left for you to fill in.
 */
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { parseArgs } from 'node:util';
import { config } from '../config';
import { connectDb, disconnectDb } from '../db/client';
import { parseCatalogue, runSetup, SetupError, setupState } from '../modules/platform/setup.service';

const say = (line: string) => process.stdout.write(`${line}\n`);
const readJson = (path: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new SetupError(`Cannot read ${path}: ${e instanceof Error ? e.message : String(e)}`);
  }
};

async function ask(question: string, hidden = false) {
  if (!process.stdin.isTTY) throw new SetupError('Set SETUP_ADMIN_EMAIL, SETUP_ADMIN_NAME and SETUP_ADMIN_PASSWORD, or run this in a terminal.');
  process.stdout.write(question);
  const output = hidden ? new Writable({ write: (_c, _e, done) => done() }) : process.stdout;
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  try {
    return await rl.question('');
  } finally {
    rl.close();
    if (hidden) process.stdout.write('\n');
  }
}

async function administrator() {
  const email = process.env.SETUP_ADMIN_EMAIL || (await ask('Administrator email: '));
  const name = process.env.SETUP_ADMIN_NAME || (await ask('Administrator name: '));
  let password = process.env.SETUP_ADMIN_PASSWORD;
  if (!password) {
    password = await ask('Password (at least 12 characters, not shown): ', true);
    if ((await ask('Password again: ', true)) !== password) throw new SetupError('The two passwords are different.');
  }
  return { email, name, password };
}

async function main() {
  const { values: opt } = parseArgs({ options: { catalogue: { type: 'string' }, check: { type: 'string' }, publish: { type: 'boolean' } } });
  if (opt.check) {
    const c = parseCatalogue(readJson(opt.check));
    say(`${opt.check} can be used: ${c.plans.length} plans, ${Object.keys(c.modules).length} modules on sale. Nothing was changed.`);
    return;
  }
  const catalogue = opt.catalogue ? readJson(opt.catalogue) : undefined;
  await connectDb(config.DATABASE_URL);
  const { needsAdmin } = await setupState();
  const r = await runSetup({ admin: needsAdmin ? await administrator() : undefined, catalogue, publish: opt.publish });
  say(r.adminCreated ? 'Administrator created.' : 'An administrator already exists: left as it is.');
  say(r.catalogueCreated ? opt.publish ? 'Plans created and published: customers can sign up.' : 'Plans created, not published. Publish them in the platform console when customers may sign up.' : 'Plans already exist: plans, prices and modules left as they are. Change them in the platform console.');
}

main()
  .catch((e: unknown) => {
    // The table is missing: the migrations have not run on this database.
    const text = e instanceof Error ? e.message : String(e);
    console.error((e as { code?: string }).code === 'P2021' ? 'This database has no tables yet. Run the migrations first (pnpm db:migrate).' : text);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb().catch(() => undefined));
