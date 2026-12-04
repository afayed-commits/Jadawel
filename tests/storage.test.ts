import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProjectStorage } from '../src/main/storage';
import { normalizeProject } from '../src/core/project';
import seed from '../src/main/seed.json';

let root: string;
let storage: ProjectStorage;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'jadawel-storage-test-'));
  storage = new ProjectStorage(root, seed);
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('project storage', () => {
  it('seeds a first run and then loads the saved project', () => {
    const first = storage.load();
    expect(first.firstRun).toBe(true);
    expect(first.recovered).toBe(false);
    expect(first.project.placements).toHaveLength(186);
    expect(fs.existsSync(path.join(root, 'project.json'))).toBe(true);

    first.project.settings.schoolName = 'مدرسة الحفظ';
    storage.save(first.project);
    const second = storage.load();
    expect(second.firstRun).toBe(false);
    expect(second.project.settings.schoolName).toBe('مدرسة الحفظ');
    expect(second.project.placements).toHaveLength(186);

    // Saving again keeps the previous file as a fallback.
    storage.save(second.project);
    expect(fs.existsSync(path.join(root, 'project.prev.json'))).toBe(true);
  });

  it('creates, lists, restores and deletes backups', () => {
    const project = normalizeProject(seed);
    project.settings.schoolName = 'النسخة الأصلية';
    storage.save(project);
    const backup = storage.createBackup(project, 'قبل التعديل');
    expect(backup.label).toBe('قبل التعديل');
    expect(backup.sessions).toBe(186);
    expect(backup.size).toBeGreaterThan(1000);

    const list = storage.list();
    expect(list).toHaveLength(1);
    expect(list[0].fileName).toBe(backup.fileName);
    expect(list[0].schoolName).toBe('النسخة الأصلية');

    const changed = normalizeProject(seed);
    changed.settings.schoolName = 'اسم معدّل';
    changed.placements = [];
    storage.save(changed);
    expect(storage.load().project.settings.schoolName).toBe('اسم معدّل');

    const restored = storage.restore(backup.fileName);
    expect(restored.settings.schoolName).toBe('النسخة الأصلية');
    expect(restored.placements).toHaveLength(186);
    expect(storage.load().project.settings.schoolName).toBe('النسخة الأصلية');
    // A protective backup of the state before restoring must exist.
    expect(storage.list().some((entry) => entry.label === 'نسخة تلقائية قبل الاستعادة')).toBe(true);

    expect(storage.deleteBackup(backup.fileName)).toBe(true);
    expect(storage.deleteBackup(backup.fileName)).toBe(false);
    expect(storage.list().some((entry) => entry.fileName === backup.fileName)).toBe(false);
  });

  it('rejects unsafe backup file names', () => {
    expect(() => storage.readBackupFile('../project.json')).toThrow();
    expect(storage.deleteBackup('../../project.json')).toBe(false);
  });

  it('recovers from a corrupt project file using the latest backup', () => {
    const project = normalizeProject(seed);
    project.settings.schoolName = 'مدرسة الاستعادة';
    storage.save(project);
    storage.createBackup(project, 'نسخة سليمة');
    fs.writeFileSync(path.join(root, 'project.json'), '{ this is not json', 'utf8');

    const result = storage.load();
    expect(result.recovered).toBe(true);
    expect(result.project.settings.schoolName).toBe('مدرسة الاستعادة');
    expect(result.project.placements).toHaveLength(186);
    // The corrupt file is preserved for inspection.
    expect(fs.readdirSync(root).some((name) => name.startsWith('project.corrupt-'))).toBe(true);
  });

  it('round-trips exported project files', () => {
    const project = normalizeProject(seed);
    project.settings.schoolName = 'مدرسة التصدير';
    const target = path.join(root, 'exports', 'project.json');
    storage.writeExport(target, JSON.stringify(project, null, 2));
    const imported = storage.readProjectFile(target);
    expect(imported.settings.schoolName).toBe('مدرسة التصدير');
    expect(imported.placements).toHaveLength(186);
  });
});
