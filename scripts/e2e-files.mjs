import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const root = process.cwd();
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const userData = path.join(os.tmpdir(), `jadawel-files-${stamp}`);
const exportsDir = path.join(userData, 'exports');
fs.mkdirSync(exportsDir, { recursive: true });

const failures = [];
const errors = [];
const checks = [];
let app;

function check(condition, message) {
  checks.push({ ok: Boolean(condition), message });
  console.log(`[files] ${condition ? 'PASS' : 'FAIL'} — ${message}`);
  if (!condition) failures.push(message);
}

async function openNav(page, label) {
  await page.locator('.nav-item', { hasText: label }).first().click();
  await page.waitForTimeout(350);
}

async function stubSave(app, filePath) {
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, filePath);
}

async function main() {
  app = await electron.launch({
    args: ['.'],
    cwd: root,
    env: { ...process.env, JADAWEL_USER_DATA: userData },
    timeout: 120_000
  });
  const page = await app.firstWindow();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.waitForSelector('.app-frame', { timeout: 90_000 });
  await page.waitForTimeout(900);

  // Timetable HTML export.
  const timetablePath = path.join(exportsDir, 'timetable.html');
  await openNav(page, 'الجدول الأسبوعي');
  await stubSave(app, timetablePath);
  await page.getByRole('button', { name: 'تصدير HTML' }).first().click();
  await page.waitForTimeout(1200);
  const timetableExists = fs.existsSync(timetablePath);
  check(timetableExists, 'timetable HTML export writes a file');
  if (timetableExists) {
    const html = fs.readFileSync(timetablePath, 'utf8');
    check(html.includes('dir="rtl"'), 'exported timetable is RTL');
    check(html.includes('مدرسة الأفق'), 'exported timetable contains the school name');
    check((html.match(/class="chip"/g) ?? []).length > 0, 'exported timetable contains lesson chips');
  }

  // Print hook fires (the native print dialog is out of scope for automation).
  await page.evaluate(() => {
    window.__jadawelPrint = 0;
    window.print = () => {
      window.__jadawelPrint += 1;
    };
  });
  await page.getByRole('button', { name: 'طباعة' }).first().click();
  await page.waitForTimeout(250);
  const printed = await page.evaluate(() => window.__jadawelPrint);
  check(printed === 1, `print action invokes window.print (${printed})`);

  // Analysis report export.
  const reportPath = path.join(exportsDir, 'report.html');
  await openNav(page, 'التحليل والجودة');
  await stubSave(app, reportPath);
  await page.getByRole('button', { name: 'تصدير التقرير' }).first().click();
  await page.waitForTimeout(1000);
  const reportExists = fs.existsSync(reportPath);
  check(reportExists, 'analysis report export writes a file');
  if (reportExists) {
    const report = fs.readFileSync(reportPath, 'utf8');
    check(report.includes('تقرير جودة الجدول'), 'report contains its Arabic title');
    check(report.includes('dir="rtl"'), 'report is RTL');
    check(report.includes('186'), 'report contains the placed-session count');
  }

  // Project export.
  const projectPath = path.join(exportsDir, 'project.json');
  await openNav(page, 'النسخ الاحتياطي');
  await stubSave(app, projectPath);
  await page.getByRole('button', { name: 'تصدير المشروع' }).first().click();
  await page.waitForTimeout(1000);
  const projectExists = fs.existsSync(projectPath);
  check(projectExists, 'project export writes a file');
  let exported = null;
  if (projectExists) {
    exported = JSON.parse(fs.readFileSync(projectPath, 'utf8'));
    check(exported.kind === 'jadawel-project', 'exported project has the expected kind marker');
    check(exported.project?.placements?.length === 186, 'exported project contains 186 placements');
    check(exported.project?.classes?.length === 6, 'exported project contains 6 classes');
  }

  // Change the school name, then import the exported project back.
  await openNav(page, 'الإعدادات');
  const nameField = page.locator('.settings-page .field', { hasText: 'اسم المدرسة' }).locator('input');
  const originalName = await nameField.inputValue();
  await nameField.fill('مدرسة مؤقتة للاستيراد');
  await page.waitForTimeout(700);
  check((await nameField.inputValue()) === 'مدرسة مؤقتة للاستيراد', 'school name can be edited');

  await app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
  }, projectPath);
  await openNav(page, 'النسخ الاحتياطي');
  const backupsBefore = await page.locator('.backup-card').count();
  await page.getByRole('button', { name: 'استيراد مشروع' }).first().click();
  await page.waitForTimeout(1500);
  await openNav(page, 'الإعدادات');
  const importedName = await page.locator('.settings-page .field', { hasText: 'اسم المدرسة' }).locator('input').inputValue();
  check(importedName === originalName, `import restores the exported school name (${importedName})`);

  await openNav(page, 'النسخ الاحتياطي');
  const backupsAfter = await page.locator('.backup-card').count();
  check(backupsAfter > backupsBefore, `import creates a protective backup (${backupsBefore} → ${backupsAfter})`);

  // aSc Timetables XML import: full database + timetable.
  const ascXml = path.join(root, 'tests', 'fixtures', 'asc-timetables-demo1.xml');
  if (fs.existsSync(ascXml)) {
    await app.evaluate(({ dialog }, target) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
    }, ascXml);
    const backupsBeforeAsc = await page.locator('.backup-card').count();
    await page.getByRole('button', { name: 'استيراد من aSc' }).first().click();
    await page.waitForSelector('.modal');
    await page.getByRole('button', { name: 'اختيار الملف واستيراده' }).click();
    await page.waitForTimeout(2500);
    check(
      (await page.locator('.page h1').first().innerText()).includes('الشعب والمعلمون'),
      'aSc XML import opens the editable data page'
    );
    const classCards = await page.locator('.entity-card').count();
    check(classCards === 27, `aSc XML import shows 27 imported classes (${classCards})`);
    for (const button of await page.locator('.toast-close').all()) {
      await button.click({ timeout: 2000 }).catch(() => {});
    }
    await page.waitForTimeout(400);
    await page.screenshot({
      path: path.join(root, 'tests', 'screenshots', '10-asc-import-data.png')
    });
    check(
      (await page.locator('.entity-card', { hasText: '5.A' }).count()) > 0,
      'imported class 5.A is visible and editable'
    );
    await page.locator('.tab', { hasText: 'المواد' }).click();
    await page.waitForTimeout(250);
    check(
      (await page.locator('.entity-card', { hasText: 'Spanish language' }).count()) > 0,
      'imported subject Spanish language is visible'
    );

    await page.locator('.tab', { hasText: 'الشعب' }).click();
    await page.waitForTimeout(250);
    await page
      .locator('.entity-card', { hasText: '5.A' })
      .first()
      .locator('button[title="تعديل"]')
      .click();
    await page.waitForSelector('.modal');
    await page.locator('.modal .field', { hasText: 'اسم الشعبة' }).locator('input').fill('5.A-معدلة');
    await page.getByRole('button', { name: 'حفظ الشعبة' }).click();
    await page.waitForTimeout(900);
    check(
      (await page.locator('.entity-card', { hasText: '5.A-معدلة' }).count()) > 0,
      'imported class can be edited directly'
    );

    const savedAfterAsc = JSON.parse(
      fs.readFileSync(path.join(userData, 'project.json'), 'utf8')
    );
    check(savedAfterAsc.classes?.length === 27, 'aSc XML import saves 27 classes');
    check(savedAfterAsc.subjects?.length === 24, 'aSc XML import saves 24 subjects');
    check(savedAfterAsc.teachers?.length === 45, 'aSc XML import saves 45 teachers');
    check(savedAfterAsc.classrooms?.length === 34, 'aSc XML import saves 34 classrooms');
    check(savedAfterAsc.lessons?.length === 397, 'aSc XML import saves 397 class lessons');
    check(savedAfterAsc.placements?.length === 831, 'aSc XML import saves 831 placements');
    check(
      savedAfterAsc.settings?.activeDays?.length === 5,
      'aSc XML import saves the exported 5-day week'
    );
    check(
      savedAfterAsc.classes?.some((item) => item.name === '5.A-معدلة'),
      'aSc imported class edit is persisted'
    );

    await openNav(page, 'النسخ الاحتياطي');
    for (const button of await page.locator('.toast-close').all()) {
      await button.click({ timeout: 2000 }).catch(() => {});
    }
    const ascCard = page.locator('.card', { hasText: 'استيراد بيانات aSc Timetables كاملة' }).first();
    await ascCard.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.screenshot({
      path: path.join(root, 'tests', 'screenshots', '11-asc-import-report.png')
    });
    const reportsText = await ascCard.innerText();
    check(reportsText.includes('24 مادة'), 'import report shows the subject count');
    check(reportsText.includes('831'), 'import report shows the placement count');
    const backupsAfterAsc = await page.locator('.backup-card').count();
    check(
      backupsAfterAsc > backupsBeforeAsc,
      `aSc XML import creates a protective backup (${backupsBeforeAsc} → ${backupsAfterAsc})`
    );

    // A non-aSc XML file must be rejected without touching the imported project.
    const badXml = path.join(exportsDir, 'bad.xml');
    fs.writeFileSync(badXml, '<?xml version="1.0"?><root><item id="1"/></root>');
    await app.evaluate(({ dialog }, target) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
    }, badXml);
    await page.getByRole('button', { name: 'استيراد من aSc' }).first().click();
    await page.waitForSelector('.modal');
    await page.getByRole('button', { name: 'اختيار الملف واستيراده' }).click();
    await page.waitForTimeout(1500);
    const rejectToast = (await page.locator('.toast').allInnerTexts()).join(' ');
    check(
      rejectToast.includes('تعذر استيراد ملف aSc'),
      'a file that is not an aSc XML export is rejected with a clear Arabic message'
    );
    const stillImported = JSON.parse(
      fs.readFileSync(path.join(userData, 'project.json'), 'utf8')
    );
    check(stillImported.classes?.length === 27, 'rejected XML leaves the project untouched');
  }

  check(errors.length === 0, `no renderer runtime errors (${errors.length})`);
  if (errors.length) console.log(errors.join('\n'));

  await app.close();
  app = null;

  if (failures.length) {
    console.log(`[files] FAILED (${failures.length})`);
    for (const failure of failures) console.log(` - ${failure}`);
    process.exitCode = 1;
  } else {
    console.log(`[files] ALL ${checks.length} CHECKS PASSED`);
  }
}

main().catch(async (error) => {
  console.error(error);
  try {
    if (app) await app.close();
  } catch {}
  process.exit(1);
});
