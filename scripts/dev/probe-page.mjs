import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
p.on('console', (m) => console.log('console:', m.type(), m.text().slice(0, 400)));
p.on('pageerror', (e) => console.log('pageerror:', e.message.slice(0, 400)));
await p.goto(process.argv[2] ?? 'http://127.0.0.1:5173/platform-admin/login');
await p.waitForTimeout(2500);
console.log('body:', (await p.locator('body').innerText()).slice(0, 300));
await b.close();
