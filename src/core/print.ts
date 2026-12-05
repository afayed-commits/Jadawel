import { WEEK_DAYS } from './types';
import type { ID, Lesson, Placement, Project } from './types';

/* ------------------------------------------------------------------ */
/* Print — shared builders for the HTML export, the print preview and  */
/* the printed sheets. One rendering per consumer: the export builder  */
/* in Timetable.tsx wraps the export fragment in a standalone          */
/* document, the preview modal renders the print sheets on screen, and */
/* the print-only container renders them for window.print().           */
/*                                                                      */
/* Layout rule (print only): individual timetables render periods as   */
/* columns and days as rows (the transpose of the export table, which  */
/* keeps days as columns); master timetables render one wide sheet     */
/* with days as column groups — periods underneath each day — and      */
/* entities as rows. The target menu and the dialogs follow the        */
/* reference print flow ("مطابقة الطباعة" / "إعداد الطباعة" / "خصائص   */
/* التقرير" / "فرز"): report kind -> filter (entities / days /         */
/* periods) -> setup (orientation / size mode) -> report properties    */
/* (fit / hide-empty).                                                 */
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

/** Kinds of one-entity timetable. The HTML export renders days as columns
 * and periods as rows; the print sheets transpose it (periods as columns,
 * days as rows). */
export type IndividualKind = 'class' | 'teacher' | 'room' | 'subject';

/** Kinds of multi-entity timetable (entities as rows, one wide table). */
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
    orientation: orientationForTarget(targetId),
    sizeMode: 'normal',
    across: 1,
    down: 1,
    fitWidth: false,
    fitHeight: false,
    scope: defaultPrintScope(project),
    selectedIds: null
  };
}

/**
 * Page orientation for every print job: LANDSCAPE, unconditionally. Every
 * timetable is wider than tall — the individual table is 7 periods wide
 * against 5 days tall, the teachers master is 35 columns against 18
 * rows, the sections master 35 against 9 — and even 4 tables in a 2×2
 * grid stay wider than tall. The preview and the print job default to
 * this, and the owner picks landscape in the system dialog every time,
 * so @page always matches the paper and the rotation problem ends by
 * construction. The system dialog has its own orientation setting that
 * cannot be forced from here — the preview dialog tells the user to
 * match it (see PrintPreviewModal). The picker stays as a manual
 * override; the target id is kept so a per-target rule can return later.
 */
export function orientationForTarget(_targetId: PrintTargetId): PrintOrientation {
  return 'landscape';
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
  /** Sheet title (entity name, or the master label). */
  title: string;
  /** Header + table + footer fragment (same markup the HTML export uses). */
  html: string;
  /** Wall-board sheets render with the large layout. */
  large: boolean;
  /** Wide master sheets (all days in one table) render with small print. */
  wide?: boolean;
}

export interface PrintTarget {
  id: PrintTargetId;
  /** Menu label (reference wording where it applies). */
  label: string;
  /** Short count note, e.g. "15 جدولًا" or "صفحة واحدة — كل الأيام". */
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

/**
 * One-line chip for master tables: the row already says whose lesson it
 * is, so only the remaining half is shown — the section for a teacher
 * row, the teacher for a section row, the section for a room row. The
 * subject name is dropped (it only made the cells wider and taller);
 * the subject colour is kept, so the colour still tells the subject.
 */
function chipMinimal(color: string, text: string): string {
  return `<div class="chip" style="border-color:${color}55;background:${color}18"><strong>${escapeHtml(text)}</strong></div>`;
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
  // Master tables: minimal cells (see chipMinimal). Individual tables
  // and the HTML export keep the full three-line chips below.
  if (kind === 'master-teachers') {
    return chipMinimal(color, cls?.name ?? subject?.name ?? '');
  }
  if (kind === 'master-classes') {
    return chipMinimal(color, teacher?.name ?? subject?.name ?? '');
  }
  if (kind === 'rooms-summary') {
    return chipMinimal(color, cls?.name ?? subject?.name ?? '');
  }
  if (kind === 'teacher') {
    return chipHtml(color, subject?.name ?? '', cls?.name ?? '', room?.name ?? '');
  }
  if (kind === 'room') {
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
  // 'class'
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
 * One-entity grid for PRINT ONLY: the transpose of the export table —
 * periods as columns, days as rows. A «فسحة» column follows every period
 * listed in settings.breaksAfter (the same positions as the export's
 * break rows). `hideEmptyColumns` drops empty period columns,
 * `hideEmptyRows` drops empty day rows.
 */
function individualPrintTableHtml(
  project: Project,
  scope: PrintScope,
  chipAt: (day: number, period: number) => string
): string {
  const periodCount = project.settings.periods.length;
  const from = Math.max(0, scope.periodFrom);
  const to = Math.min(periodCount - 1, scope.periodTo);
  const breaks = project.settings.breaksAfter.filter((p) => p >= from && p <= to);
  let days = scope.days.filter((d) => project.settings.activeDays.includes(d));
  if (scope.hideEmptyRows) {
    days = days.filter((day) => {
      for (let period = from; period <= to; period += 1) {
        if (chipAt(day, period)) return true;
      }
      return false;
    });
  }
  const periods: number[] = [];
  for (let period = from; period <= to; period += 1) {
    if (scope.hideEmptyColumns && !days.some((day) => chipAt(day, period))) continue;
    periods.push(period);
  }
  // Fixed-layout column widths (percentages of the table width, summing
  // to 100): the table can never grow wider than its page or grid cell,
  // however long the chip text is. Day 13%, each break 5%, the periods
  // share the rest equally.
  const pct = (n: number): string => `${n.toFixed(3)}%`;
  const periodWidth = (100 - 13 - 5 * breaks.length) / Math.max(1, periods.length);
  const colgroup = `<colgroup><col style="width:${pct(13)}">${periods
    .map((period) => {
      const col = `<col style="width:${pct(periodWidth)}">`;
      return breaks.includes(period) ? `${col}<col style="width:${pct(5)}">` : col;
    })
    .join('')}</colgroup>`;
  const headCells = periods
    .map((period) => {
      const time = project.settings.periods[period];
      const th = `<th class="time"><b>${latn(period + 1)}</b><span>${time?.start ?? ''}<br/>${time?.end ?? ''}</span></th>`;
      return breaks.includes(period) ? `${th}<th class="break-col">فسحة</th>` : th;
    })
    .join('');
  const rows = days
    .map((day) => {
      const cells = periods
        .map((period) => {
          const inner = chipAt(day, period);
          const td = `<td>${inner || '<span class="empty">—</span>'}</td>`;
          return breaks.includes(period) ? `${td}<td class="break-col"></td>` : td;
        })
        .join('');
      return `<tr><th class="day">${WEEK_DAYS[day]}</th>${cells}</tr>`;
    })
    .join('');
  return `<table class="print-table">${colgroup}<thead><tr><th class="day">اليوم</th>${headCells}</tr></thead><tbody>${rows}</tbody></table>`;
}

/**
 * Builds one individual timetable sheet (single class / teacher / room /
 * subject). Returns null when the entity does not exist, or when it has no
 * placements inside the scope (empty sheets are skipped in bulk prints).
 * `tableBuilder` picks the layout: the export table (days as columns) or
 * the print table (periods as columns, days as rows).
 */
function buildIndividualSheetWith(
  project: Project,
  kind: IndividualKind,
  entityId: ID,
  scope: PrintScope,
  tableBuilder: (
    project: Project,
    scope: PrintScope,
    chipAt: (day: number, period: number) => string
  ) => string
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
  const table = tableBuilder(project, scope, (day, period) =>
    (bySlot.get(`${day}-${period}`) ?? [])
      .map((p) => chipForPlacement(look, p, kind))
      .join('')
  );
  return { title, html: sheetShell(project, title, table, scope.showSchoolHeader), large: false };
}

/**
 * Builds one individual timetable sheet in the EXPORT layout (days as
 * columns, periods as rows). Used by the HTML export in Timetable.tsx —
 * its output must not change.
 */
export function buildIndividualSheet(
  project: Project,
  kind: IndividualKind,
  entityId: ID,
  scope: PrintScope
): PrintSheet | null {
  return buildIndividualSheetWith(project, kind, entityId, scope, individualTableHtml);
}

/**
 * Builds one individual timetable sheet for PRINT (transposed layout:
 * periods as columns, days as rows, «فسحة» column after the break
 * periods). Used by the print targets; the export keeps the layout above.
 */
export function buildIndividualPrintSheet(
  project: Project,
  kind: IndividualKind,
  entityId: ID,
  scope: PrintScope
): PrintSheet | null {
  return buildIndividualSheetWith(project, kind, entityId, scope, individualPrintTableHtml);
}

/**
 * Builds the master / summary sheets: ONE wide sheet with all days —
 * days as column groups (period numbers underneath each day), entities
 * as rows. `large` marks wall-board sheets. `hideEmptyColumns` drops
 * (day, period) columns with no chips; `hideEmptyRows` drops entities
 * with no chips at all in the scope. A day group disappears when it
 * has no visible period columns left.
 */
export function buildMasterSheets(
  project: Project,
  kind: MasterKind,
  large: boolean,
  scope: PrintScope
): PrintSheet[] {
  const look = lookupsOf(project);
  const entityLabel =
    kind === 'master-classes' ? 'الشعبة' : kind === 'master-teachers' ? 'المعلم' : 'القاعة';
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
  const days = scope.days.filter((day) => project.settings.activeDays.includes(day));
  const chipAt = (columnId: ID, day: number, period: number): string =>
    project.placements
      .filter((p) => {
        if (p.day !== day || p.period !== period) return false;
        const lesson = look.lessons.get(p.lessonId);
        if (!lesson) return false;
        if (kind === 'master-classes') return lesson.classId === columnId;
        if (kind === 'master-teachers') return lesson.teacherId === columnId;
        return p.roomId === columnId;
      })
      .map((p) => chipForPlacement(look, p, kind))
      .join('');
  let visibleColumns = columns;
  if (scope.hideEmptyRows) {
    visibleColumns = columns.filter((column) =>
      days.some((day) => {
        for (let period = from; period <= to; period += 1) {
          if (chipAt(column.id, day, period)) return true;
        }
        return false;
      })
    );
  }
  const dayGroups = days
    .map((day) => {
      const periods: number[] = [];
      for (let period = from; period <= to; period += 1) {
        if (
          scope.hideEmptyColumns &&
          !visibleColumns.some((column) => chipAt(column.id, day, period))
        ) {
          continue;
        }
        periods.push(period);
      }
      return { day, periods };
    })
    .filter((group) => group.periods.length > 0);
  const headTop = `<th rowspan="2" class="entity">${entityLabel}</th>${dayGroups
    .map((group) => `<th colspan="${group.periods.length}">${WEEK_DAYS[group.day]}</th>`)
    .join('')}`;
  const headPeriods = dayGroups
    .flatMap((group) =>
      group.periods.map((period) => `<th class="time"><b>${latn(period + 1)}</b></th>`)
    )
    .join('');
  const rows = visibleColumns
    .map((column) => {
      const cells = dayGroups
        .flatMap((group) =>
          group.periods.map((period) => {
            const inner = chipAt(column.id, group.day, period);
            return `<td>${inner || '<span class="empty">—</span>'}</td>`;
          })
        )
        .join('');
      return `<tr><th class="entity">${escapeHtml(column.name)}</th>${cells}</tr>`;
    })
    .join('');
  // Fixed-layout column widths: entity 10%, the period columns share the
  // remaining 90% equally — the wide table is exactly the printable
  // width, never wider, however long the cell text is.
  const totalPeriods = dayGroups.reduce((sum, group) => sum + group.periods.length, 0);
  const masterPeriodWidth = totalPeriods > 0 ? 90 / totalPeriods : 0;
  const colgroup = `<colgroup><col style="width:10.000%">${dayGroups
    .flatMap((group) =>
      group.periods.map(() => `<col style="width:${masterPeriodWidth.toFixed(3)}%">`)
    )
    .join('')}</colgroup>`;
  const table = `<table class="print-table">${colgroup}<thead><tr>${headTop}</tr><tr>${headPeriods}</tr></thead><tbody>${rows}</tbody></table>`;
  return [
    { title: label, html: sheetShell(project, label, table, scope.showSchoolHeader), large, wide: true }
  ];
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
      buildIndividualPrintSheet(project, current.view, current.id as ID, scope);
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
          const sheet = buildIndividualPrintSheet(project, kind, entity.id, scope);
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
    targets.push({
      id,
      label,
      hint: 'صفحة واحدة — كل الأيام',
      sheetCount: 1,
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
