import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = process.cwd();
const target = process.argv[2];
if (!target) {
  console.error('usage: node scripts/e2e-packaged.mjs <path-to-exe>');
  process.exit(2);
}
const exe = path.resolve(root, target);
const userData = path.join(os.tmpdir(), `jadawel-packaged-${Date.now()}`);
const shots = path.join(root, 'tests', 'screenshots');
fs.mkdirSync(userData, { recursive: true });
fs.mkdirSync(shots, { recursive: true });

const failures = [];
const errors = [];
let app;

async function main() {
  app = await electron.launch({
    executablePath: exe,
    args: [],
    env: { ...process.env, JADAWEL_USER_DATA: userData },
    timeout: 120_000
  });
  const page = await app.firstWindow({ timeout: 90_000 });
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.waitForSelector('.app-frame', { timeout: 90_000 });
  await page.waitForTimeout(1200);

  const dir = await page.locator('html').getAttribute('dir');
  if (dir !== 'rtl') failures.push(`expected RTL, got ${dir}`);
  const title = await page.title();
  if (!title.includes('جداول')) failures.push(`unexpected title: ${title}`);
  const kpis = await page.locator('.kpi-card').count();
  if (kpis < 4) failures.push(`expected KPI cards, got ${kpis}`);
  const sessions = await page.locator('.floating-chip').count();
  if (sessions === 0) failures.push('hero floating stats missing');
  const version = await app.evaluate(async ({ app: electronApp }) => electronApp.getVersion());
  const isPackaged = await app.evaluate(async ({ app: electronApp }) => electronApp.isPackaged);
  if (!isPackaged) failures.push('app reports isPackaged=false');

  const name = path.basename(exe, '.exe').replace(/[^\w-]/g, '_');
  await page.screenshot({ path: path.join(shots, `packaged-${name}.png`) });

  console.log(`[packaged] exe: ${exe}`);
  console.log(`[packaged] version: ${version}, packaged: ${isPackaged}`);
  console.log(`[packaged] title: ${title}`);
  console.log(`[packaged] RTL: ${dir}, KPI cards: ${kpis}`);
  console.log(`[packaged] renderer errors: ${errors.length}`);
  if (errors.length) console.log(errors.join('\n'));
  if (errors.length) failures.push('renderer reported runtime errors');

  await app.close();
  app = null;

  if (failures.length) {
    console.log('[packaged] FAILED');
    for (const failure of failures) console.log(` - ${failure}`);
    process.exitCode = 1;
  } else {
    console.log('[packaged] ALL CHECKS PASSED');
  }
}

main().catch(async (error) => {
  console.error(error);
  try {
    if (app) {
      const page = await app.firstWindow();
      await page.screenshot({ path: path.join(shots, 'packaged-failure.png') });
    }
  } catch {}
  try {
    if (app) await app.close();
  } catch {}
  process.exit(1);
});
