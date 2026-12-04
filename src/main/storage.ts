import fs from 'node:fs';
import path from 'node:path';
import type { BackupEntry, Project } from '../core/types';
import { normalizeProject } from '../core/project';
import { nowISO } from '../core/defaults';

export type { BackupEntry };

export class ProjectStorage {
  readonly root: string;
  readonly projectPath: string;
  readonly backupsDir: string;
  readonly appVersion: string;
  private seed: unknown;

  constructor(root: string, seed: unknown, appVersion = 'dev') {
    this.root = root;
    this.projectPath = path.join(root, 'project.json');
    this.backupsDir = path.join(root, 'backups');
    this.seed = seed;
    this.appVersion = appVersion;
  }

  ensure(): void {
    fs.mkdirSync(this.root, { recursive: true });
    fs.mkdirSync(this.backupsDir, { recursive: true });
  }

  seedProject(): Project {
    const project = normalizeProject(this.seed);
    project.meta.createdAt = nowISO();
    project.meta.updatedAt = nowISO();
    return project;
  }

  load(): { project: Project; firstRun: boolean; recovered: boolean } {
    this.ensure();
    if (!fs.existsSync(this.projectPath)) {
      const project = this.seedProject();
      this.writeAtomic(project);
      return { project, firstRun: true, recovered: false };
    }
    try {
      const raw = JSON.parse(fs.readFileSync(this.projectPath, 'utf8')) as unknown;
      const project = normalizeProject(raw);
      return { project, firstRun: false, recovered: false };
    } catch (error) {
      const corruptPath = path.join(
        this.root,
        `project.corrupt-${Date.now()}.json`
      );
      try {
        fs.copyFileSync(this.projectPath, corruptPath);
      } catch {
        /* ignore */
      }
      const latest = this.list()[0];
      if (latest) {
        try {
          const restored = this.readBackupFile(latest.fileName);
          this.writeAtomic(restored);
          return { project: restored, firstRun: false, recovered: true };
        } catch {
          /* fall through */
        }
      }
      const project = this.seedProject();
      this.writeAtomic(project);
      return { project, firstRun: false, recovered: true };
    }
  }

  save(raw: unknown): { savedAt: string; project: Project } {
    this.ensure();
    const project = normalizeProject(raw);
    project.meta.updatedAt = nowISO();
    if (fs.existsSync(this.projectPath)) {
      try {
        fs.copyFileSync(this.projectPath, path.join(this.root, 'project.prev.json'));
      } catch {
        /* ignore backup error */
      }
    }
    this.writeAtomic(project);
    return { savedAt: project.meta.updatedAt, project };
  }

  writeAtomic(project: Project): void {
    this.ensure();
    const tmp = `${this.projectPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(project, null, 2), 'utf8');
    fs.renameSync(tmp, this.projectPath);
  }

  createBackup(raw: unknown, label = 'نسخة يدوية'): BackupEntry {
    this.ensure();
    const project = normalizeProject(raw);
    const createdAt = nowISO();
    const stamp = createdAt.replace(/[:.]/g, '-');
    const fileName = `backup-${stamp}.json`;
    const payload = {
      kind: 'jadawel-backup',
      schemaVersion: 1,
      appVersion: this.appVersion,
      createdAt,
      label,
      project
    };
    fs.writeFileSync(
      path.join(this.backupsDir, fileName),
      JSON.stringify(payload, null, 2),
      'utf8'
    );
    return {
      fileName,
      createdAt,
      label,
      schoolName: project.settings.schoolName,
      size: fs.statSync(path.join(this.backupsDir, fileName)).size,
      generatedAt: project.meta.generatedAt,
      sessions: project.placements.length
    };
  }

  list(): BackupEntry[] {
    this.ensure();
    if (!fs.existsSync(this.backupsDir)) return [];
    const entries: BackupEntry[] = [];
    for (const fileName of fs.readdirSync(this.backupsDir)) {
      if (!fileName.toLowerCase().endsWith('.json')) continue;
      const full = path.join(this.backupsDir, fileName);
      try {
        const stat = fs.statSync(full);
        const raw = JSON.parse(fs.readFileSync(full, 'utf8')) as {
          createdAt?: string;
          label?: string;
          project?: Partial<Project>;
        };
        const project = (raw.project ?? raw) as Partial<Project>;
        entries.push({
          fileName,
          createdAt: raw.createdAt ?? stat.mtime.toISOString(),
          label: raw.label ?? 'نسخة احتياطية',
          schoolName: project.settings?.schoolName ?? '—',
          size: stat.size,
          generatedAt: project.meta?.generatedAt ?? null,
          sessions: Array.isArray(project.placements) ? project.placements.length : 0
        });
      } catch {
        /* ignore broken backups */
      }
    }
    return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  readBackupFile(fileName: string): Project {
    if (!/^[a-zA-Z0-9._-]+\.json$/.test(fileName)) {
      throw new Error('اسم ملف النسخة الاحتياطية غير صالح');
    }
    const full = path.join(this.backupsDir, fileName);
    if (!fs.existsSync(full)) throw new Error('النسخة الاحتياطية غير موجودة');
    const raw = JSON.parse(fs.readFileSync(full, 'utf8')) as {
      project?: unknown;
    };
    return normalizeProject(raw.project ?? raw);
  }

  restore(fileName: string): Project {
    const project = this.readBackupFile(fileName);
    this.createBackup(
      JSON.parse(fs.readFileSync(this.projectPath, 'utf8')) as unknown,
      'نسخة تلقائية قبل الاستعادة'
    );
    this.writeAtomic(project);
    return project;
  }

  deleteBackup(fileName: string): boolean {
    if (!/^[a-zA-Z0-9._-]+\.json$/.test(fileName)) return false;
    const full = path.join(this.backupsDir, fileName);
    if (!fs.existsSync(full)) return false;
    fs.unlinkSync(full);
    return true;
  }

  writeExport(target: string, content: string): void {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, 'utf8');
  }

  readProjectFile(target: string): Project {
    const raw = JSON.parse(fs.readFileSync(target, 'utf8')) as {
      project?: unknown;
    };
    return normalizeProject(raw.project ?? raw);
  }
}
