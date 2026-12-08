import { create } from 'zustand';
import type {
  Analysis,
  AppInfo,
  BackupEntry,
  GenerationOptions,
  GenerationResult,
  Project
} from '@core/types';
import { analyzeProject, computeSoftScore, deriveRunSeed, generateTimetable, optimizePlacements, pickBestGeneration } from '@core/solver';
import { cloneProject, normalizeProject } from '@core/project';
import { nowISO } from '@core/defaults';
import type { TimetableXmlImportReport } from '@core/timetableXml';

export type PageKey =
  | 'dashboard'
  | 'timetable'
  | 'data'
  | 'lessons'
  | 'constraints'
  | 'analysis'
  | 'backups'
  | 'settings';

export type TimetableView = 'class' | 'teacher' | 'room';
export type Theme = 'light' | 'dark';

export interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info' | 'warning';
  detail?: string;
}

export interface GenerationState {
  running: boolean;
  kind: 'generate' | 'optimize' | null;
  progress: number;
  phase: string;
}

interface AppState {
  project: Project | null;
  initialized: boolean;
  initError: string | null;
  page: PageKey;
  theme: Theme;
  navCollapsed: boolean;
  backups: BackupEntry[];
  appInfo: AppInfo | null;
  saving: boolean;
  lastSavedAt: string | null;
  generation: GenerationState;
  timetable: { view: TimetableView; id: string | null };
  toasts: Toast[];
  firstRun: boolean;
  lastTimetableXmlImportReport: TimetableXmlImportReport | null;

  init: () => Promise<void>;
  setPage: (page: PageKey) => void;
  setTheme: (theme: Theme) => void;
  toggleNav: () => void;
  setTimetable: (view: TimetableView, id: string | null) => void;
  openTimetable: (view: TimetableView, id: string) => void;
  mutate: (recipe: (project: Project) => void, options?: { immediate?: boolean }) => void;
  saveNow: () => Promise<void>;
  generate: (options?: GenerationOptions & { quality?: 'fast' | 'balanced' | 'thorough'; runs?: number }) => Promise<void>;
  optimize: () => Promise<void>;
  createBackup: (label?: string) => Promise<void>;
  refreshBackups: () => Promise<void>;
  restoreBackup: (fileName: string) => Promise<void>;
  deleteBackup: (fileName: string) => Promise<void>;
  exportProject: () => Promise<void>;
  importProject: () => Promise<void>;
  importTimetableXml: () => Promise<void>;
  toast: (message: string, type?: Toast['type'], detail?: string) => void;
  dismissToast: (id: string) => void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let progressTimer: ReturnType<typeof setInterval> | null = null;
let worker: Worker | null = null;
let requestId = 0;
const pending = new Map<
  number,
  {
    resolve: (value: unknown) => void;
    reject: (reason: Error) => void;
    onProgress?: (progress: number, phase: string) => void;
  }
>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('../../core/generator.worker.ts', import.meta.url), {
      type: 'module'
    });
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as {
        id: number;
        type: 'progress' | 'result' | 'error';
        progress?: number;
        phase?: string;
        result?: unknown;
        message?: string;
      };
      const entry = pending.get(data.id);
      if (!entry) return;
      if (data.type === 'progress') {
        entry.onProgress?.(data.progress ?? 0, data.phase ?? '');
      } else if (data.type === 'result') {
        pending.delete(data.id);
        entry.resolve(data.result);
      } else {
        pending.delete(data.id);
        entry.reject(new Error(data.message ?? 'فشل عامل الحساب'));
      }
    };
    worker.onerror = () => {
      for (const [, entry] of pending) entry.reject(new Error('تعذر تشغيل محرك التوليد'));
      pending.clear();
      worker = null;
    };
  }
  return worker;
}

function runWorker<T>(
  kind: 'generate' | 'optimize',
  project: Project,
  options: object,
  onProgress?: (progress: number, phase: string) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    requestId += 1;
    const id = requestId;
    pending.set(id, {
      resolve: resolve as (value: unknown) => void,
      reject,
      onProgress
    });
    try {
      getWorker().postMessage({ id, kind, project, options });
    } catch (error) {
      pending.delete(id);
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

function startProgress(get: () => AppState, set: (partial: Partial<AppState>) => void, kind: 'generate' | 'optimize') {
  if (progressTimer) clearInterval(progressTimer);
  set({
    generation: {
      running: true,
      kind,
      progress: 5,
      phase: kind === 'generate' ? 'تجهيز بيانات المدرسة' : 'قراءة الجدول الحالي'
    }
  });
  progressTimer = setInterval(() => {
    const current = get().generation;
    if (!current.running) return;
    const next = Math.min(89, current.progress + Math.max(0.4, (90 - current.progress) * 0.06));
    set({ generation: { ...current, progress: next } });
  }, 220);
}

function stopProgress(set: (partial: Partial<AppState>) => void) {
  if (progressTimer) clearInterval(progressTimer);
  progressTimer = null;
  set({
    generation: { running: false, kind: null, progress: 100, phase: 'اكتمل' }
  });
}

const DEFAULT_OPTIONS: Record<'fast' | 'balanced' | 'thorough', GenerationOptions> = {
  fast: { maxAttempts: 12, optimizeIterations: 600 },
  balanced: { maxAttempts: 35, optimizeIterations: 1600 },
  thorough: { maxAttempts: 70, optimizeIterations: 3200 }
};

export const useAppStore = create<AppState>((set, get) => {
  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    set({ saving: true });
    saveTimer = setTimeout(() => {
      void get().saveNow();
    }, 550);
  };

  return {
    project: null,
    initialized: false,
    initError: null,
    page: 'dashboard',
    theme: (() => {
      const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('jadawel-theme') : null;
      return stored === 'dark' ? 'dark' : 'light';
    })(),
    navCollapsed: false,
    backups: [],
    appInfo: null,
    saving: false,
    lastSavedAt: null,
    generation: { running: false, kind: null, progress: 0, phase: '' },
    timetable: { view: 'class', id: null },
    toasts: [],
    firstRun: false,
    lastTimetableXmlImportReport: null,

    init: async () => {
      try {
        document.documentElement.dataset.theme = get().theme;
        const result = await window.jadawel.loadProject();
        const project = normalizeProject(result.project);
        const backups = await window.jadawel.listBackups();
        const appInfo = await window.jadawel.appInfo();
        const firstClass = project.classes[0]?.id ?? null;
        set({
          project,
          backups,
          appInfo,
          initialized: true,
          firstRun: result.firstRun,
          lastSavedAt: result.project.meta.updatedAt,
          timetable: { view: 'class', id: firstClass },
          initError: null
        });
        if (result.recovered) {
          get().toast(
            'تم استعادة البيانات',
            'warning',
            'تعذرت قراءة الملف الأساسي، فاستعاد التطبيق أحدث نسخة احتياطية سليمة.'
          );
        } else if (result.firstRun) {
          get().toast(
            'مرحباً بك في جداول',
            'success',
            'جهّزنا لك مشروعاً تجريبياً كاملاً. يمكنك استبداله ببيانات مدرستك في أي وقت.'
          );
        }
      } catch (error) {
        set({
          initError: error instanceof Error ? error.message : String(error),
          initialized: true
        });
      }
    },

    setPage: (page) => set({ page }),
    setTheme: (theme) => {
      set({ theme });
      document.documentElement.dataset.theme = theme;
      try {
        localStorage.setItem('jadawel-theme', theme);
      } catch {
        /* ignore */
      }
    },
    toggleNav: () => set({ navCollapsed: !get().navCollapsed }),
    setTimetable: (view, id) => set({ timetable: { view, id } }),
    openTimetable: (view, id) => set({ page: 'timetable', timetable: { view, id } }),

    mutate: (recipe, options) => {
      const project = get().project;
      if (!project) return;
      const next = cloneProject(project);
      recipe(next);
      next.meta.updatedAt = nowISO();
      set({ project: next });
      if (options?.immediate) void get().saveNow();
      else scheduleSave();
    },

    saveNow: async () => {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      const project = get().project;
      if (!project) return;
      set({ saving: true });
      try {
        const result = await window.jadawel.saveProject(project);
        set({ saving: false, lastSavedAt: result.savedAt });
      } catch (error) {
        set({ saving: false });
        get().toast('تعذر الحفظ', 'error', error instanceof Error ? error.message : String(error));
      }
    },

    generate: async (options = {}) => {
      const project = get().project;
      if (!project || get().generation.running) return;
      startProgress(get, set, 'generate');
      const quality = options.quality ?? 'balanced';
      const { quality: _quality, runs: _runs, ...rest } = options;
      // P0-4 — a fresh random seed for every generation run, so pressing
      // «توليد» again actually explores a new timetable instead of
      // reproducing the identical one (the solver default stays fixed for
      // tests). An explicitly passed seed is respected.
      const seed = rest.seed ?? ((Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0);
      const base: GenerationOptions = { ...DEFAULT_OPTIONS[quality], ...rest, seed };
      // P1-5 — best-of-N: run the engine K times with different seeds and
      // keep the best result (fewest unplaced, then lowest soft score).
      // One run is a single throw of the dice; K runs make «توليد» a
      // methodical search instead. Costs ~K× the time of one generation.
      const runCount = Math.max(1, Math.min(5, Math.floor(options.runs ?? 3)));
      const startedAt = Date.now();
      try {
        if (project.settings.autoBackup) {
          try {
            await window.jadawel.createBackup(project, 'نسخة قبل توليد الجدول');
            await get().refreshBackups();
          } catch {
            /* backup is best-effort */
          }
        }
        const runs: { result: GenerationResult; seed: number }[] = [];
        let lastError: unknown = null;
        for (let run = 0; run < runCount; run += 1) {
          const runSeed = deriveRunSeed(seed, run);
          const runOptions: GenerationOptions = { ...base, seed: runSeed };
          try {
            const runResult = await runWorker<GenerationResult>('generate', project, runOptions, (progress, phase) => {
              const state = get().generation;
              // Map this run's 0–100 progress onto its slice of the whole
              // best-of-N job so the bar moves steadily across all runs.
              const overall = Math.min(90, Math.floor((run * 100 + progress) / runCount));
              set({
                generation: {
                  ...state,
                  progress: Math.max(state.progress, overall),
                  phase: runCount > 1 ? `المحاولة ${run + 1} من ${runCount} — ${phase}` : phase || state.phase
                }
              });
            });
            runs.push({ result: runResult, seed: runSeed });
          } catch {
            // Worker failed for this run (as before): run it on the main
            // thread instead. A run that fails both ways is skipped; the
            // remaining runs still decide the result.
            try {
              runs.push({ result: generateTimetable(project, runOptions), seed: runSeed });
            } catch (error) {
              lastError = error;
            }
          }
        }
        if (!runs.length) throw lastError ?? new Error('تعذر توليد الجدول');
        const best = pickBestGeneration(runs.map((r) => r.result))!;
        const bestIndex = runs.findIndex((r) => r.result === best);
        const result = best;
        const next = cloneProject(project);
        next.placements = result.placements;
        next.meta.generatedAt = nowISO();
        // Store the winning run's seed so this exact timetable can be
        // reproduced by re-running with it.
        next.meta.generationSeed = runs[bestIndex].seed;
        next.meta.updatedAt = nowISO();
        set({ project: next });
        await window.jadawel.saveProject(next);
        set({ lastSavedAt: next.meta.updatedAt });
        set({
          generation: {
            running: false,
            kind: null,
            progress: 100,
            phase: 'تم التوليد'
          }
        });
        const placed = result.placements.length;
        const pendingCount = result.unplaced.length;
        const totalSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);
        // Show every run's score so the user can see the best-of-N search
        // happened and which run won (P1-5).
        const runSummary =
          runCount > 1
            ? ` — ${runs.map((r, i) => `المحاولة ${i + 1}: ${r.result.unplaced.length} غير موزعة، درجة ${Math.round(r.result.score)}`).join('؛ ')} (الأفضل: المحاولة ${bestIndex + 1})`
            : '';
        if (pendingCount > 0) {
          get().toast(
            'اكتمل التوليد جزئياً',
            'warning',
            `تم توزيع ${placed} حصة، وبقيت ${pendingCount} حصة تحتاج مراجعة القيود، في ${totalSeconds} ثانية.${runSummary}`
          );
        } else {
          get().toast(
            'تم توليد الجدول بنجاح',
            'success',
            `تم توزيع ${placed} حصة دون تعارضات في ${totalSeconds} ثانية.${runSummary}`
          );
        }
      } catch (error) {
        stopProgress(set);
        get().toast('تعذر توليد الجدول', 'error', error instanceof Error ? error.message : String(error));
      } finally {
        if (progressTimer) {
          clearInterval(progressTimer);
          progressTimer = null;
        }
        const state = get().generation;
        if (state.running) {
          set({ generation: { ...state, running: false } });
        }
      }
    },

    optimize: async () => {
      const project = get().project;
      if (!project || get().generation.running) return;
      if (!project.placements.length) {
        get().toast('لا يوجد جدول لتحسينه', 'info', 'ولّد الجدول أولاً ثم اطلب تحسين التوزيع.');
        return;
      }
      startProgress(get, set, 'optimize');
      try {
        const before = computeSoftScore(project, project.placements);
        let placements;
        try {
          const result = await runWorker<{ placements: typeof project.placements }>(
            'optimize',
            project,
            // P1-7 — standalone «تحسين التوزيع» budget: ~8000 iterations /
            // 6000ms (runs in the Web Worker, UI stays responsive).
            { iterations: 8000, timeLimitMs: 6000 },
            (progress, phase) => {
              const state = get().generation;
              set({
                generation: {
                  ...state,
                  progress: Math.max(state.progress, Math.min(90, progress)),
                  phase: phase || state.phase
                }
              });
            }
          );
          placements = result.placements;
        } catch {
          placements = optimizePlacements(project, project.placements, {
            iterations: 8000,
            timeLimitMs: 6000
          });
        }
        const next = cloneProject(project);
        next.placements = placements;
        next.meta.updatedAt = nowISO();
        const after = computeSoftScore(next, next.placements);
        set({ project: next });
        await window.jadawel.saveProject(next);
        set({ lastSavedAt: next.meta.updatedAt });
        stopProgress(set);
        const improvement = before > 0 ? Math.max(0, Math.round(((before - after) / before) * 100)) : 0;
        get().toast(
          'اكتمل تحسين الجدول',
          'success',
          improvement > 0
            ? `انخفضت مؤشرات الازدحام بنسبة ${improvement}% مع الحفاظ على الحصص المقفلة.`
            : 'الجدول في أفضل حالاته ضمن هذه القيود.'
        );
      } catch (error) {
        stopProgress(set);
        get().toast('تعذر تحسين الجدول', 'error', error instanceof Error ? error.message : String(error));
      }
    },

    createBackup: async (label) => {
      const project = get().project;
      if (!project) return;
      try {
        const backup = await window.jadawel.createBackup(project, label || 'نسخة يدوية');
        await get().refreshBackups();
        get().toast('تم إنشاء نسخة احتياطية', 'success', `${backup.label} • ${backup.sessions} حصة`);
      } catch (error) {
        get().toast('تعذر إنشاء النسخة', 'error', error instanceof Error ? error.message : String(error));
      }
    },

    refreshBackups: async () => {
      try {
        const backups = await window.jadawel.listBackups();
        set({ backups });
      } catch {
        /* ignore */
      }
    },

    restoreBackup: async (fileName) => {
      try {
        const result = await window.jadawel.restoreBackup(fileName);
        set({ project: normalizeProject(result.project), lastSavedAt: result.savedAt });
        await get().refreshBackups();
        get().toast('تم استعادة النسخة', 'success', 'أُنشئت نسخة تلقائية من الحالة السابقة قبل الاستعادة.');
      } catch (error) {
        get().toast('تعذر الاستعادة', 'error', error instanceof Error ? error.message : String(error));
      }
    },

    deleteBackup: async (fileName) => {
      try {
        await window.jadawel.deleteBackup(fileName);
        await get().refreshBackups();
        get().toast('تم حذف النسخة', 'info');
      } catch (error) {
        get().toast('تعذر الحذف', 'error', error instanceof Error ? error.message : String(error));
      }
    },

    exportProject: async () => {
      const project = get().project;
      if (!project) return;
      try {
        const content = JSON.stringify(
          {
            kind: 'jadawel-project',
            schemaVersion: project.schemaVersion,
            exportedAt: nowISO(),
            project
          },
          null,
          2
        );
        const result = await window.jadawel.exportFile({
          content,
          defaultName: `جداول-${project.settings.schoolName}-${new Date().toISOString().slice(0, 10)}.json`,
          filters: [{ name: 'مشروع جداول', extensions: ['json'] }]
        });
        if (!result.canceled) get().toast('تم تصدير المشروع', 'success', result.filePath);
      } catch (error) {
        get().toast('تعذر التصدير', 'error', error instanceof Error ? error.message : String(error));
      }
    },

    importProject: async () => {
      try {
        const result = await window.jadawel.importProject();
        if (result.canceled || !result.project) return;
        const project = normalizeProject(result.project);
        const current = get().project;
        if (current) await window.jadawel.createBackup(current, 'نسخة قبل استيراد مشروع');
        set({ project });
        await window.jadawel.saveProject(project);
        set({ lastSavedAt: nowISO() });
        await get().refreshBackups();
        get().toast('تم استيراد المشروع', 'success', result.filePath);
      } catch (error) {
        get().toast('تعذر الاستيراد', 'error', error instanceof Error ? error.message : String(error));
      }
    },

    importTimetableXml: async () => {
      try {
        const result = await window.jadawel.importTimetableXml();
        if (result.canceled) return;
        if (result.error || !result.project) {
          get().toast(
            'تعذر استيراد ملف XML',
            'error',
            result.error ?? 'الملف لا يحتوي بيانات XML للجداول قابلة للقراءة.'
          );
          return;
        }
        const project = normalizeProject(result.project);
        const current = get().project;
        if (current) {
          await window.jadawel.createBackup(current, 'نسخة قبل استيراد بيانات XML');
        }
        set({
          project,
          lastTimetableXmlImportReport: result.report ?? null,
          lastSavedAt: nowISO(),
          page: 'data',
          timetable: { view: 'class', id: project.classes[0]?.id ?? null }
        });
        await window.jadawel.saveProject(project);
        await get().refreshBackups();
        const counts = result.report?.counts;
        const summary = counts
          ? `${counts.subjects} مادة، ${counts.teachers} معلماً، ${counts.classes} شعبة، ${counts.classrooms} قاعة، ${counts.lessons} حصة أسبوعية، ${counts.placements} توزيعاً.`
          : 'تم استيراد بيانات XML كاملة.';
        get().toast(
          'تم استيراد بيانات XML',
          'success',
          `${summary} راجع تفاصيل الاستيراد في صفحة النسخ الاحتياطي.`
        );
        if (result.report?.warnings.length) {
          get().toast(
            'ملاحظات الاستيراد',
            'warning',
            'راجع تفاصيل الاستيراد في صفحة النسخ الاحتياطي.'
          );
        }
      } catch (error) {
        get().toast('تعذر استيراد ملف XML', 'error', error instanceof Error ? error.message : String(error));
      }
    },

    toast: (message, type = 'info', detail) => {
      const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      set({ toasts: [...get().toasts, { id, message, type, detail }] });
      setTimeout(() => get().dismissToast(id), 5200);
    },

    dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) })
  };
});

export function useProject(): Project {
  const project = useAppStore((state) => state.project);
  if (!project) throw new Error('Project not loaded');
  return project;
}

export function useAnalysis(): Analysis | null {
  const project = useAppStore((state) => state.project);
  return project ? analyzeProject(project) : null;
}
