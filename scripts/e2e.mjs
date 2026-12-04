import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = process.cwd();
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const userData = path.join(os.tmpdir(), `jadawel-e2e-${stamp}`);
const shots = path.join(root, 'tests', 'screenshots');
fs.mkdirSync(userData, { recursive: true });
fs.mkdirSync(shots, { recursive: true });

const failures = [];
const runtimeErrors = [];
let app;

function log(step, detail = '') {
  console.log(`[e2e] ${step}${detail ? ` — ${detail}` : ''}`);
}

function check(condition, message) {
  if (condition) {
    log('PASS', message);
  } else {
    log('FAIL', message);
    failures.push(message);
  }
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: false });
}

async function attach(page) {
  page.on('pageerror', (error) => runtimeErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') runtimeErrors.push(message.text());
  });
}

async function launch() {
  const instance = await electron.launch({
    args: ['.'],
    cwd: root,
    env: { ...process.env, JADAWEL_USER_DATA: userData },
    timeout: 90_000
  });
  const page = await instance.firstWindow();
  await attach(page);
  await page.waitForSelector('.app-frame', { timeout: 60_000 });
  await page.waitForTimeout(700);
  return { instance, page };
}

async function openNav(page, label) {
  await page.locator('.nav-item', { hasText: label }).first().click();
  await page.waitForTimeout(350);
}

async function main() {
  let { instance, page } = await launch();
  app = instance;

  log('launched', userData);
  check((await page.locator('html').getAttribute('dir')) === 'rtl', 'document direction is RTL');
  check((await page.title()).includes('جداول'), 'window title contains the app name');
  check((await page.locator('.app-frame').count()) === 1, 'application shell rendered');
  check((await page.locator('.kpi-card').count()) >= 4, 'dashboard KPI cards rendered');
  await shot(page, '01-dashboard-light');

  const pages = [
    { nav: 'الجدول الأسبوعي', selector: '.timetable-page .tt-toolbar' },
    { nav: 'حصص المنهج', selector: '.lessons-page', heading: 'نصاب الشعب' },
    { nav: 'الشعب والمعلمين', selector: '.data-page', heading: 'الشعب والمعلمون' },
    { nav: 'القيود والعلاقات', selector: '.constraints-page', heading: 'اضبط قواعد الجدولة' },
    { nav: 'التحليل والجودة', selector: '.analysis-page', heading: 'افحص جدولك' },
    { nav: 'النسخ الاحتياطي', selector: '.backups-page', heading: 'بياناتك محفوظة' },
    { nav: 'الإعدادات', selector: '.settings-page', heading: 'هوية المدرسة' }
  ];
  for (const entry of pages) {
    await openNav(page, entry.nav);
    check((await page.locator(entry.selector).count()) > 0, `page "${entry.nav}" renders its container`);
    if (entry.heading) {
      const heading = await page.locator('.page h1').first().innerText();
      check(heading.includes(entry.heading), `page "${entry.nav}" shows its heading (${heading.trim()})`);
    }
    if (entry.nav === 'الإعدادات') await shot(page, '02-settings-light');
    if (entry.nav === 'الجدول الأسبوعي') await shot(page, '02b-timetable-seed');
  }

  // Settings: periods and school identity.
  await openNav(page, 'الإعدادات');
  await page.locator('.tab', { hasText: 'الأيام والفترات' }).click();
  await page.waitForTimeout(300);
  const periodRows = await page.locator('.period-row').count();
  check(periodRows === 7, `settings shows 7 periods (got ${periodRows})`);
  const dayToggles = await page.locator('.day-toggle').count();
  check(dayToggles >= 7, `settings shows weekday toggles (got ${dayToggles})`);
  await shot(page, '02c-settings-calendar');

  // Settings: about the program and developer contact.
  await page.locator('.tab', { hasText: 'عن البرنامج' }).click();
  await page.waitForTimeout(300);
  const aboutText = await page.locator('.settings-grid').innerText();
  check(aboutText.includes('عمرو فايد'), 'about tab shows the developer name');
  check(aboutText.includes('+966 56 203 2005'), 'about tab shows the contact phone');
  check(aboutText.includes('aiomf@yahoo.com'), 'about tab shows the contact email');
  const rejectedContact = await page.evaluate(() =>
    window.jadawel.openContact('https://example.com')
  );
  check(rejectedContact === false, 'contact links reject unsupported targets');
  await shot(page, '02d-about-developer');

  // Data: add a subject through the UI.
  await openNav(page, 'الشعب والمعلمين');
  await page.locator('.tab', { hasText: 'المواد' }).click();
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: /إضافة مادة/ }).first().click();
  await page.waitForSelector('.modal');
  await page.locator('.modal .field', { hasText: 'اسم المادة' }).locator('input').fill('مادة اختبار E2E');
  await page.locator('.modal .field', { hasText: 'الاسم المختصر' }).locator('input').fill('اختبار');
  await page.getByRole('button', { name: 'حفظ المادة' }).click();
  await page.waitForTimeout(600);
  const subjectVisible = await page.locator('.entity-card', { hasText: 'مادة اختبار E2E' }).count();
  check(subjectVisible > 0, 'new subject appears in the data grid');
  await shot(page, '03-data-subjects');

  // Clear the existing schedule from Settings so generation starts from scratch.
  await openNav(page, 'الإعدادات');
  await page.locator('.tab', { hasText: 'البيانات والتطبيق' }).click();
  await page.waitForTimeout(250);
  await page.locator('.danger-row', { hasText: 'مسح الجدول الحالي فقط' }).getByRole('button').click();
  await page.waitForSelector('.modal');
  await page.locator('.modal').getByRole('button', { name: 'مسح الجدول' }).click();
  await page.waitForSelector('.modal', { state: 'detached', timeout: 15_000 });

  // Timetable generation.
  await openNav(page, 'الجدول الأسبوعي');
  const beforeChips = await page.locator('.tt-chip').count();
  check(beforeChips === 0, `timetable starts empty after clearing (${beforeChips} chips)`);
  await shot(page, '04a-timetable-cleared');
  await page.getByRole('button', { name: /^توليد$/ }).first().click();
  await page.locator('.gen-layer').waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
  await page.locator('.gen-layer').waitFor({ state: 'detached', timeout: 120_000 });
  await page.waitForTimeout(600);
  const afterChips = await page.locator('.tt-chip').count();
  check(afterChips > 20, `timetable shows generated sessions (${beforeChips} → ${afterChips})`);
  const pendingText = await page.locator('.tt-summary span').nth(1).innerText();
  check(/^0\s/.test(pendingText.trim()), `no pending sessions after generation (${pendingText.trim()})`);
  await shot(page, '04-timetable');

  // Optimize keeps a schedule.
  await page.getByRole('button', { name: /^تحسين$/ }).first().click();
  await page.waitForTimeout(400);
  await page.locator('.gen-layer').waitFor({ state: 'detached', timeout: 90_000 }).catch(() => {});
  await page.waitForTimeout(700);
  check((await page.locator('.tt-chip').count()) > 20, 'schedule still populated after optimization');

  // Analysis.
  await openNav(page, 'التحليل والجودة');
  const errorBadge = await page.locator('.analysis-banner .badge').first().innerText();
  check(errorBadge.includes('لا تعارضات') || /0/.test(errorBadge), `analysis reports no hard conflicts (${errorBadge.trim()})`);
  await shot(page, '05-analysis');

  // Backups.
  await openNav(page, 'النسخ الاحتياطي');
  const beforeBackups = await page.locator('.backup-card').count();
  await page.getByRole('button', { name: /نسخة جديدة/ }).first().click();
  await page.waitForTimeout(1200);
  const afterBackups = await page.locator('.backup-card').count();
  check(afterBackups > beforeBackups, `backup created (${beforeBackups} → ${afterBackups})`);

  // Theme switch.
  await page.locator('.theme-switch').click();
  await page.waitForTimeout(500);
  const theme = await page.locator('html').getAttribute('data-theme');
  check(theme === 'dark', 'dark theme applied');
  await shot(page, '06-dashboard-dark');
  await openNav(page, 'لوحة التحكم');
  await shot(page, '07-dashboard-dark-clean');

  // Resizing.
  await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setSize(1180, 760);
  });
  await page.waitForTimeout(600);
  const size = await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    return win.getSize();
  });
  check(size[0] === 1180 && size[1] === 760, `window resizes (${size.join('x')})`);
  await shot(page, '08-responsive-small');

  // Wait for autosave and close.
  await page.waitForTimeout(1500);
  await app.close();
  app = null;

  // Relaunch with the same data directory.
  ({ instance, page } = await launch());
  app = instance;
  check((await page.locator('html').getAttribute('data-theme')) === 'dark', 'theme persisted across relaunch');
  await openNav(page, 'الشعب والمعلمين');
  await page.locator('.tab', { hasText: 'المواد' }).click();
  await page.waitForTimeout(300);
  const persisted = await page.locator('.entity-card', { hasText: 'مادة اختبار E2E' }).count();
  check(persisted > 0, 'new subject persisted across relaunch');
  await openNav(page, 'التحليل والجودة');
  const persistedChips = await page.locator('.metric-tile strong').first().innerText();
  check(Number(persistedChips.replace(/\D/g, '')) > 150, `generated schedule persisted (${persistedChips.trim()} sessions)`);
  await shot(page, '09-relaunch-analysis');

  check(runtimeErrors.length === 0, `no renderer runtime errors (${runtimeErrors.length})`);
  if (runtimeErrors.length) console.log(runtimeErrors.join('\n'));

  await app.close();
  app = null;
}

main()
  .catch(async (error) => {
    failures.push(`unexpected: ${error.message}`);
    console.error(error);
    try {
      if (app) {
        const page = await app.firstWindow();
        await shot(page, '99-failure');
      }
    } catch {
      /* ignore */
    }
  })
  .finally(async () => {
    try {
      if (app) await app.close();
    } catch {
      /* ignore */
    }
    console.log(`[e2e] userData: ${userData}`);
    console.log(`[e2e] screenshots: ${shots}`);
    if (failures.length) {
      console.log(`[e2e] FAILED (${failures.length})`);
      for (const failure of failures) console.log(` - ${failure}`);
      process.exit(1);
    }
    console.log('[e2e] ALL CHECKS PASSED');
  });
