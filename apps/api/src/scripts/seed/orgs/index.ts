import type { OrgSpec } from '../types';
import { vastra } from './boutique';
import { coolcare } from './coolcare';
import { sakthi } from './electronics';
import { kongu } from './manufacturing';
import { sanjeevani } from './pharmacy';
import { annapoorna } from './restaurant';
import { nilgiri } from './supermarket';
import { nilaview } from './hotel';
import { cauvery } from './wholesale';
import { lotusclinic } from './clinic';
import { mirrormane } from './salon';
import { thangam } from './agriculture';
import { bhavani } from './construction';
import { velan } from './workshop';
import { shevaroy } from './logistics';
import { vetri } from './education';
import { kovaiprime } from './realestate';
import { kanchi } from './kanchi';

/** Demo organisations in seeding order. `SEED_ONLY=key1,key2` limits a run (development aid). */
const ALL: OrgSpec[] = [annapoorna, vastra, nilgiri, cauvery, kongu, sanjeevani, sakthi, coolcare, nilaview];
ALL.push(lotusclinic, mirrormane);
ALL.push(bhavani, thangam);
ALL.push(velan, shevaroy);
ALL.push(vetri, kovaiprime);
ALL.push(kanchi);
const only = (process.env.SEED_ONLY ?? '').split(',').map((s) => s.trim()).filter(Boolean);
export const ORGS: OrgSpec[] = only.length ? ALL.filter((o) => only.includes(o.key)) : ALL;
