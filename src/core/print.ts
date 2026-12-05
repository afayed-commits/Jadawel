import { WEEK_DAYS } from './types';
import type { ID, Lesson, Placement, Project } from './types';

/* ------------------------------------------------------------------ */
/* Print — shared builders for the HTML export, the print preview and  */
/* the printed sheets. One rendering, three consumers: the export      */
/* builder in Timetable.tsx wraps the same fragment in a standalone    */
/* document, the preview modal renders it on screen, and the           */
/* print-only container renders it for window.print().                 */
/*                                                                      */
/* The target menu and the dialogs follow the reference                  */
/* print flow ("مطابقة الطباعة" / "إعداد الطباعة" / "خصائص التقرير" /  */
/* "فرز"): report kind -> filter (entities / days / periods) -> setup  */
/* (orientation / size mode) -> report properties (fit / hide-empty).  */
/* ------------------------------------------------------------------ */

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function latn(n: number): string {
  return new Intl.NumberFormat('ar-SA-u-nu-latn').format(n);
}

/** Kinds of one-entity timetable (days as columns, periods as rows). */
export type IndividualKind = 'class' | 'teacher' | 'room' | 'subject';

/** Kinds of multi-entity timetable (entities as columns, one table per day). */
export type MasterKind = 'master-classes' | 'master-teachers' | 'rooms-summary';

export type PrintTargetId =
  | 'current'
  | 'all-classes'
  | 'all-teachers'
  | 'all-rooms'
  | 'all-subjects'
  | 'master-classes'
  | 'master-teachers'
  | 'rooms-summary'
  | 'wall-classes'
  | 'wall-teachers';

export type PrintOrientation = 'landscape' | 'portrait';
export type PrintSizeMode = 'normal' | 'one-per-page' | 'custom';

/**
 * What part of the timetable is printed (the "فرز" filter): which days,
 * which period range, and whether empty columns / rows are hidden.
 */
export interface PrintScope {
  /** Days to include (subset of settings.activeDays). */
  days: number[];
  /** Inclusive period range (0-based indexes into settings.periods). */
  periodFrom: number;
  periodTo: number;
  hideEmptyColumns: boolean;
  hideEmptyRows: boolean;
  /** Print the school-name header on each sheet. */
  showSchoolHeader: boolean;
}

export interface PrintJobSettings {
  targetId: PrintTargetId;
  orientation: PrintOrientation;
  sizeMode: PrintSizeMode;
  /** Timetables across (columns) per page in custom size mode. */
  across: number;
  /** Timetables down (rows) per page in custom size mode. */
  down: number;
  fitWidth: boolean;
  fitHeight: boolean;
  scope: PrintScope;
  /** Selected entity ids for individual targets; null = all entities. */
  selectedIds: ID[] | null;
}

export type PrintJob = PrintJobSettings;

export function defaultPrintScope(project: Project): PrintScope {
  return {
    days: [...project.settings.activeDays],
    periodFrom: 0,
    periodTo: Math.max(0, project.settings.periods.length - 1),
    hideEmptyColumns: false,
    hideEmptyRows: false,
    showSchoolHeader: true
  };
}

export function defaultPrintJob(project: Project, targetId: PrintTargetId): PrintJobSettings {
  return {
    targetId,
    orientation: 'landscape',
    sizeMode: 'normal',
    across: 1,
    down: 1,
    fitWidth: false,
    fitHeight: false,
    scope: defaultPrintScope(project),
    selectedIds: null
  };
}

/** Timetables per printed page for a job + target (1 for locked targets). */
export function resolvePerPage(job: PrintJobSettings, target: PrintTarget): number {
  if (target.perPageLocked) return 1;
  if (job.sizeMode !== 'custom') return 1;
  return Math.max(1, job.across) * Math.max(1, job.down);
}

/** Effective fit flags ("one timetable per page" forces both fits on). */
export function resolveFit(job: PrintJobSettings): { fitWidth: boolean; fitHeight: boolean } {
  if (job.sizeMode === 'one-per-page') return { fitWidth: true, fitHeight: true };
  return { fitWidth: job.fitWidth, fitHeight: job.fitHeight };
}

export interface PrintSheet {
  /** Sheet title (entity name, or "master label — day"). */
  title: string;
  /** Header + table + footer fragment (same markup the HTML export uses). */
  html: string;
  /** Wall-board sheets render with the large layout. */
  large: boolean;
}

export interface PrintTarget {
  id: PrintTargetId;
  /** Menu label (reference wording where it applies). */
  label: string;
  /** Short count note, e.g. "15 جدولًا" or "5 صفحات — يوم لكل صفحة". */
  hint: string;
  /** Number of sheets this target produces (before scope filtering). */
  sheetCount: number;
  /**
   * Master / wall / summary sheets are full-page grids: the per-page
   * control is locked to 1 for them.
   */
  perPageLocked: boolean;
  /**
   * Which entity list the filter dialog shows for this target
   * (null = no entity filter: the current view, or a master/summary).
   */
  filterKind: IndividualKind | null;
  /** Builds the sheets lazily (only the selected target is built). */
  buildSheets: (scope: PrintScope, selectedIds: ID[] | null) => PrintSheet[];
}

export const PER_PAGE_PRESETS = [1, 2, 4] as const;

export function chunkIntoPages<T>(items: readonly T[], perPage: number): T[][] {
  const size = Math.max(1, Math.floor(perPage));
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    pages.push(items.slice(i, i + size));
  }
  return pages;
}

/* ------------------------------------------------------------------ */
/* Shared table builders                                               */
/* ------------------------------------------------------------------ */

interface Lookups {
  subjects: Map<ID, Project['subjects'][number]>;
  teachers: Map<ID, Project['teachers'][number]>;
  classes: Map<ID, Project['classes'][number]>;
  rooms: Map<ID, Project['classrooms'][number]>;
  lessons: Map<ID, Lesson>;
}

function lookupsOf(project: Project): Lookups {
  return {
    subjects: new Map(project.subjects.map((s) => [s.id, s])),
    teachers: new Map(project.teachers.map((t) => [t.id, t])),
    classes: new Map(project.classes.map((c) => [c.id, c])),
    rooms: new Map(project.classrooms.map((r) => [r.id, r])),
    lessons: new Map(project.lessons.map((l) => [l.id, l]))
  };
}

function chipHtml(
  color: string,
  strong: string,
  line2: string,
  line3: string
): string {
  return `<div class="chip" style="border-color:${color}55;background:${color}18">
    <strong>${escapeHtml(strong)}</strong>
    <span>${escapeHtml(line2)}</span>
    <small>${escapeHtml(line3)}</small>
  </div>`;
}

function chipForPlacement(
  look: Lookups,
  placement: Placement,
  kind: IndividualKind | MasterKind
): string {
  const lesson = look.lessons.get(placement.lessonId);
  if (!lesson) return '';
  const subject = look.subjects.get(lesson.subjectId);
  const teacher = look.teachers.get(lesson.teacherId);
  const cls = look.classes.get(lesson.classId);
  const room = look.rooms.get(placement.roomId);
  const color = subject?.color ?? '#0f766e';
  if (kind === 'teacher' || kind === 'master-teachers') {
    return chipHtml(color, subject?.name ?? '', cls?.name ?? '', room?.name ?? '');
  }
  if (kind === 'room' || kind === 'rooms-summary') {
    return chipHtml(color, subject?.name ?? '', teacher?.name ?? '', cls?.name ?? '');
  }
  if (kind === 'subject') {
    return chipHtml(
      color,
      subject?.name ?? '',
      cls?.name ?? '',
      [teacher?.name ?? '', room?.name ?? ''].filter(Boolean).join(' · ')
    );
  }
  // 'class' | 'master-classes'
  return chipHtml(color, subject?.name ?? '', teacher?.name ?? '', room?.name ?? '');
}

function sheetShell(
  project: Project,
  tag: string,
  tableHtml: string,
  showSchoolHeader: boolean
): string {
  const head = showSchoolHeader
    ? `<header><div><h1>${escapeHtml(project.settings.schoolName)}</h1><p>${escapeHtml(
        project.settings.academicYear
      )} · الجدول الأسبوعي</p></div><span class="tag">${escapeHtml(tag)}</span></header>`
    : `<div class="sheet-title">${escapeHtml(tag)}</div>`;
  return `${head}${tableHtml}<footer><span>أُنشئ بواسطة جداول</span><span>${new Date().toLocaleDateString(
    'ar-SA'
  )}</span></footer>`;
}

function placementsBySlot(placements: Placement[]): Map<string, Placement[]> {
  const map = new Map<string, Placement[]>();
  for (const placement of placements) {
    const key = `${placement.day}-${placement.period}`;
    const list = map.get(key) ?? [];
    list.push(placement);
    map.set(key, list);
  }
  return map;
}

/**
 * One-entity grid: days as columns, periods as rows — the exact table the
 * HTML export has always produced. `chipAt(day, period)` returns the chips
 * HTML for one cell (empty string for an empty cell). Days / periods are
 * limited to the scope; empty columns / rows are dropped when asked.
 */
function individualTableHtml(
  project: Project,
  scope: PrintScope,
  chipAt: (day: number, period: number) => string
): string {
  const periodCount = project.settings.periods.length;
  const from = Math.max(0, scope.periodFrom);
  const to = Math.min(periodCount - 1, scope.periodTo);
  let days = scope.days.filter((d) => project.settings.activeDays.includes(d));
  if (scope.hideEmptyColumns) {
    days = days.filter((day) => {
      for (let period = from; period <= to; period += 1) {
        if (chipAt(day, period)) return true;
      }
      return false;
    });
  }
  const rows: string[] = [];
  for (let period = from; period <= to; period += 1) {
    if (scope.hideEmptyRows && !days.some((day) => chipAt(day, period))) continue;
    const time = project.settings.periods[period];
    const cells = days
      .map((day) => {
        const inner = chipAt(day, period);
        return `<td>${inner || '<span class="empty">—</span>'}</td>`;
      })
      .join('');
    rows.push(
      `<tr><th class="time"><b>${latn(period + 1)}</b><span>${time?.start ?? ''}<br/>${time?.end ?? ''}</span></th>${cells}</tr>`
    );
    if (project.settings.breaksAfter.includes(period)) {
      rows.push(`<tr class="break"><td colspan="${days.length + 1}">استراحة</td></tr>`);
    }
  }
  return `<table><thead><tr><th class="time">الحصة</th>${days
    .map((day) => `<th>${WEEK_DAYS[day]}</th>`)
    .join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

/**
 * Builds one individual timetable sheet (single class / teacher / room /
 * subject). Returns null when the entity does not exist, or when it has no
 * placements inside the scope (empty sheets are skipped in bulk prints).
 */
export function buildIndividualSheet(
  project: Project,
  kind: IndividualKind,
  entityId: ID,
  scope: PrintScope
): PrintSheet | null {
  const look = lookupsOf(project);
  const title =
    kind === 'class'
      ? look.classes.get(entityId)?.name
      : kind === 'teacher'
        ? look.teachers.get(entityId)?.name
        : kind === 'room'
          ? look.rooms.get(entityId)?.name
          : look.subjects.get(entityId)?.name;
  if (!title) return null;
  const placements = project.placements.filter((p) => {
    const lesson = look.lessons.get(p.lessonId);
    if (!lesson) return false;
    if (p.period < scope.periodFrom || p.period > scope.periodTo) return false;
    if (!scope.days.includes(p.day)) return false;
    if (kind === 'class') return lesson.classId === entityId;
    if (kind === 'teacher') return lesson.teacherId === entityId;
    if (kind === 'subject') return lesson.subjectId === entityId;
    return p.roomId === entityId;
  });
  if (!placements.length) return null;
  const bySlot = placementsBySlot(placements);
  const table = individualTableHtml(project, scope, (day, period) =>
    (bySlot.get(`${day}-${period}`) ?? [])
      .map((p) => chipForPlacement(look, p, kind))
      .join('')
  );
  return { title, html: sheetShell(project, title, table, scope.showSchoolHeader), large: false };
}

/**
 * Builds the master / summary sheets: one table per day in the scope,
 * entities as columns, periods as rows. `large` marks wall-board sheets.
 */
export function buildMasterSheets(
  project: Project,
  kind: MasterKind,
  large: boolean,
  scope: PrintScope
): PrintSheet[] {
  const look = lookupsOf(project);
  const columns =
    kind === 'master-classes'
      ? project.classes.map((c) => ({ id: c.id, name: c.name }))
      : kind === 'master-teachers'
        ? project.teachers.map((t) => ({ id: t.id, name: t.name }))
        : project.classrooms.map((r) => ({ id: r.id, name: r.name }));
  const label =
    kind === 'master-classes'
      ? 'الجدول العام للشعب الدراسية'
      : kind === 'master-teachers'
        ? 'الجدول العام للمعلمين'
        : 'ملخص جداول حصص الغرف الدراسية';
  const periodCount = project.settings.periods.length;
  const from = Math.max(0, scope.periodFrom);
  const to = Math.min(periodCount - 1, scope.periodTo);
  return scope.days
    .filter((day) => project.settings.activeDays.includes(day))
    .map((day) => {
      let visibleColumns = columns;
      if (scope.hideEmptyColumns) {
        visibleColumns = columns.filter((column) =>
          project.placements.some((p) => {
            if (p.day !== day || p.period < from || p.period > to) return false;
            const lesson = look.lessons.get(p.lessonId);
            if (!lesson) return false;
            if (kind === 'master-classes') return lesson.classId === column.id;
            if (kind === 'master-teachers') return lesson.teacherId === column.id;
            return p.roomId === column.id;
          })
        );
      }
      const rows: string[] = [];
      for (let period = from; period <= to; period += 1) {
        const atSlot = (columnId: ID): Placement[] =>
          project.placements.filter((p) => {
            if (p.day !== day || p.period !== period) return false;
            const lesson = look.lessons.get(p.lessonId);
            if (!lesson) return false;
            if (kind === 'master-classes') return lesson.classId === columnId;
            if (kind === 'master-teachers') return lesson.teacherId === columnId;
            return p.roomId === columnId;
          });
        if (scope.hideEmptyRows && !visibleColumns.some((c) => atSlot(c.id).length)) {
          continue;
        }
        const time = project.settings.periods[period];
        const cells = visibleColumns
          .map((column) => {
            const inner = atSlot(column.id)
              .map((p) => chipForPlacement(look, p, kind))
              .join('');
            return `<td>${inner || '<span class="empty">—</span>'}</td>`;
          })
          .join('');
        rows.push(
          `<tr><th class="time"><b>${latn(period + 1)}</b><span>${time?.start ?? ''}<br/>${time?.end ?? ''}</span></th>${cells}</tr>`
        );
        if (project.settings.breaksAfter.includes(period)) {
          rows.push(
            `<tr class="break"><td colspan="${visibleColumns.length + 1}">استراحة</td></tr>`
          );
        }
      }
      const table = `<table><thead><tr><th class="time">الحصة</th>${visibleColumns
        .map((column) => `<th>${escapeHtml(column.name)}</th>`)
        .join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
      const title = `${label} — ${WEEK_DAYS[day]}`;
      return {
        title,
        html: sheetShell(project, WEEK_DAYS[day], table, scope.showSchoolHeader),
        large
      };
    });
}

/* ------------------------------------------------------------------ */
/* Target menu (reference "مطابقة الطباعة" model)                       */
/* ------------------------------------------------------------------ */

export function getPrintTargets(
  project: Project,
  current: { view: IndividualKind; id: ID | null }
): PrintTarget[] {
  const targets: PrintTarget[] = [];
  if (current.id) {
    const currentSheet = (scope: PrintScope): PrintSheet | null =>
      buildIndividualSheet(project, current.view, current.id as ID, scope);
    targets.push({
      id: 'current',
      label: 'الجدول المعروض حاليًا',
      hint: currentSheet(defaultPrintScope(project))?.title ?? '',
      sheetCount: 1,
      perPageLocked: false,
      filterKind: null,
      buildSheets: (scope) => {
        const sheet = currentSheet(scope);
        return sheet ? [sheet] : [];
      }
    });
  }
  const individual = (
    id: PrintTargetId,
    label: string,
    kind: IndividualKind,
    entities: { id: ID }[]
  ): void => {
    targets.push({
      id,
      label,
      hint: `${latn(entities.length)} ${entities.length === 1 ? 'جدول' : 'جدولًا'}`,
      sheetCount: entities.length,
      perPageLocked: false,
      filterKind: kind,
      buildSheets: (scope, selectedIds) => {
        const ids =
          selectedIds == null
            ? entities
            : entities.filter((e) => selectedIds.includes(e.id));
        return ids.flatMap((entity) => {
          const sheet = buildIndividualSheet(project, kind, entity.id, scope);
          return sheet ? [sheet] : [];
        });
      }
    });
  };
  individual('all-classes', 'جداول حصص مفردة للشعب الدراسية', 'class', project.classes);
  individual('all-teachers', 'جداول حصص مفردة للمعلمين', 'teacher', project.teachers);
  individual('all-rooms', 'جداول حصص الغرف الدراسية على حدة', 'room', project.classrooms);
  individual('all-subjects', 'جدول حصص لكل مادة', 'subject', project.subjects);
  const master = (
    id: PrintTargetId,
    label: string,
    kind: MasterKind,
    large: boolean
  ): void => {
    const sheetCount = project.settings.activeDays.length;
    targets.push({
      id,
      label,
      hint: `${latn(sheetCount)} صفحات — يوم لكل صفحة`,
      sheetCount,
      perPageLocked: true,
      filterKind: null,
      buildSheets: (scope) => buildMasterSheets(project, kind, large, scope)
    });
  };
  master('master-classes', 'الجدول العام للشعب الدراسية', 'master-classes', false);
  master('master-teachers', 'الجدول العام للمعلمين', 'master-teachers', false);
  master('rooms-summary', 'ملخص جداول حصص الغرف الدراسية', 'rooms-summary', false);
  master('wall-classes', 'لوحة تعلق على الحائط للفصول', 'master-classes', true);
  master('wall-teachers', 'لوحة تعلق على الحائط للمدرسين', 'master-teachers', true);
  return targets;
}
