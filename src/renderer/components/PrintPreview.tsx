import React, { useMemo, useState } from 'react';
import type { ID, Project } from '@core/types';
import { WEEK_DAYS } from '@core/types';
import {
  chunkIntoPages,
  getPrintTargets,
  orientationForTarget,
  resolveFit,
  resolvePerPage
} from '@core/print';
import type {
  PrintJobSettings,
  PrintOrientation,
  PrintSheet,
  PrintSizeMode,
  PrintTargetId
} from '@core/print';
import { Button, Field, Modal, Select, Toggle } from './ui';
import { latn } from '../lib/format';

/* ------------------------------------------------------------------ */
/* PrintPages — renders sheets grouped into printable pages. Used by   */
/* the preview modal (on screen) and by the print-only container in    */
/* TimetablePage (for window.print()).                                  */
/* ------------------------------------------------------------------ */

export function PrintPages({
  sheets,
  perPage,
  columns = 1,
  fitWidth = false,
  fitHeight = false,
  showLabels = false,
  orientationLabel
}: {
  sheets: PrintSheet[];
  perPage: number;
  /** Sheets side by side per page (the "across" count of the size mode). */
  columns?: number;
  fitWidth?: boolean;
  fitHeight?: boolean;
  showLabels?: boolean;
  orientationLabel?: string;
}) {
  const pages = chunkIntoPages(sheets, perPage);
  return (
    <>
      {pages.map((page, pageIndex) => (
        <div
          className={[
            'print-page',
            columns === 2 ? 'is-grid-2' : '',
            columns === 3 ? 'is-grid-3' : '',
            columns > 3 ? 'is-grid-3' : ''
          ]
            .filter(Boolean)
            .join(' ')}
          key={pageIndex}
        >
          {showLabels ? (
            <div className="preview-page-label">
              الصفحة {latn(pageIndex + 1)} من {latn(pages.length)} — {latn(page.length)}{' '}
              {page.length === 1 ? 'جدول' : 'جداول'}
              {orientationLabel ? ` · ${orientationLabel}` : ''}
            </div>
          ) : null}
          {page.map((sheet) => (
            <div
              key={sheet.title}
              className={[
                'print-sheet',
                sheet.large ? 'is-large' : '',
                sheet.wide ? 'is-wide' : '',
                perPage === 2 ? 'is-compact-2' : '',
                perPage === 4 ? 'is-compact-4' : '',
                perPage > 4 ? 'is-compact-4' : '',
                fitWidth ? 'is-fit-width' : '',
                fitHeight ? 'is-fit-height' : ''
              ]
                .filter(Boolean)
                .join(' ')}
              dangerouslySetInnerHTML={{ __html: sheet.html }}
            />
          ))}
        </div>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* PrintPreviewModal — reference-style print dialog: report -> filter -> */
/* setup (orientation / size) -> report properties (fit / hide-empty)  */
/* -> live preview of the paginated sheets.                             */
/* ------------------------------------------------------------------ */

const SIZE_MODES: { id: PrintSizeMode; label: string; hint: string }[] = [
  { id: 'normal', label: 'عادية', hint: 'حجم طبيعي، جدول واحد في الصفحة' },
  { id: 'one-per-page', label: 'جدول في صفحة واحدة', hint: 'يُضبط ليملأ الصفحة' },
  { id: 'custom', label: 'تحديد العدد للصفحة الواحدة', hint: 'اختَر عدد الجداول عرضًا وطولًا' }
];

export function PrintPreviewModal({
  open,
  onClose,
  project,
  current,
  onPrint
}: {
  open: boolean;
  onClose: () => void;
  project: Project;
  current: { view: 'class' | 'teacher' | 'room'; id: string | null };
  onPrint: (job: PrintJobSettings) => void;
}) {
  const periodCount = project.settings.periods.length;
  const targets = useMemo(
    () => getPrintTargets(project, current),
    [project, current.view, current.id]
  );
  const [targetId, setTargetId] = useState<PrintTargetId>('current');
  // Default orientation follows the report layout (every timetable is
  // landscape — see orientationForTarget).
  const [orientation, setOrientation] = useState<PrintOrientation>('landscape');
  const [sizeMode, setSizeMode] = useState<PrintSizeMode>('normal');
  const [across, setAcross] = useState(1);
  const [down, setDown] = useState(1);
  const [showSchoolHeader, setShowSchoolHeader] = useState(true);
  const [fitWidth, setFitWidth] = useState(false);
  const [fitHeight, setFitHeight] = useState(false);
  const [hideEmptyColumns, setHideEmptyColumns] = useState(false);
  const [hideEmptyRows, setHideEmptyRows] = useState(false);
  const [selectedIds, setSelectedIds] = useState<ID[] | null>(null);
  const [daySel, setDaySel] = useState<number | 'all'>('all');
  const [periodFrom, setPeriodFrom] = useState(0);
  const [periodTo, setPeriodTo] = useState(Math.max(0, periodCount - 1));

  const target = targets.find((t) => t.id === targetId) ?? targets[0];
  const recommendedOrientation = target ? orientationForTarget(target.id) : 'landscape';
  const fitForced = sizeMode === 'one-per-page';
  const effectiveFit = fitForced ? { fitWidth: true, fitHeight: true } : { fitWidth, fitHeight };

  const scope = useMemo(
    () => ({
      days: daySel === 'all' ? [...project.settings.activeDays] : [daySel],
      periodFrom,
      periodTo,
      hideEmptyColumns,
      hideEmptyRows,
      showSchoolHeader
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [daySel, periodFrom, periodTo, hideEmptyColumns, hideEmptyRows, showSchoolHeader, project]
  );
  const scopeKey = JSON.stringify(scope);
  const sheets = useMemo(
    () => target?.buildSheets(scope, selectedIds) ?? [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [target, scopeKey, selectedIds]
  );
  const job: PrintJobSettings = {
    targetId: target?.id ?? 'current',
    orientation,
    sizeMode,
    across,
    down,
    fitWidth: effectiveFit.fitWidth,
    fitHeight: effectiveFit.fitHeight,
    scope,
    selectedIds
  };
  const perPage = target ? resolvePerPage(job, target) : 1;
  const pages = chunkIntoPages(sheets, perPage);

  const filterEntities = useMemo(() => {
    if (target?.filterKind === 'class') {
      return project.classes.map((c) => ({ id: c.id, name: c.name }));
    }
    if (target?.filterKind === 'teacher') {
      return project.teachers.map((t) => ({ id: t.id, name: t.name }));
    }
    if (target?.filterKind === 'room') {
      return project.classrooms.map((r) => ({ id: r.id, name: r.name }));
    }
    if (target?.filterKind === 'subject') {
      return project.subjects.map((s) => ({ id: s.id, name: s.name }));
    }
    return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, project]);
  const allSelected = selectedIds === null || selectedIds.length === filterEntities.length;
  const clearFilter = () => {
    setSelectedIds(null);
    setDaySel('all');
    setPeriodFrom(0);
    setPeriodTo(Math.max(0, periodCount - 1));
  };
  const toggleEntity = (id: ID, checked: boolean) => {
    const base = selectedIds === null ? filterEntities.map((e) => e.id) : selectedIds;
    setSelectedIds(
      checked ? [...base, id] : base.filter((current) => current !== id)
    );
  };

  if (!open) return null;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="معاينة الطباعة"
      subtitle="اختر التقرير والفرز وإعدادات الصفحة، ثم اطبع"
      icon="printer"
      width={1180}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
          <span style={{ flex: 1 }} />
          <span className="muted" style={{ fontSize: 12 }}>
            {latn(sheets.length)} {sheets.length === 1 ? 'جدول' : 'جداول'} ·{' '}
            {latn(pages.length)} {pages.length === 1 ? 'صفحة' : 'صفحات'} · الاتجاه:{' '}
            {orientation === 'landscape' ? 'أفقي' : 'عمودي'}
          </span>
          <Button
            icon="printer"
            onClick={() => target && onPrint(job)}
            disabled={!target || sheets.length === 0}
          >
            طباعة
          </Button>
        </>
      }
    >
      <div className="print-dialog-grid">
        <Field label="التقرير">
          <Select
            value={target?.id ?? ''}
            onChange={(event) => {
              const next = event.target.value as PrintTargetId;
              setTargetId(next);
              setOrientation(orientationForTarget(next));
              setSelectedIds(null);
            }}
            aria-label="اختيار التقرير"
          >
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label} — {t.hint}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="الأيام">
          <Select
            value={daySel === 'all' ? 'all' : String(daySel)}
            onChange={(event) =>
              setDaySel(event.target.value === 'all' ? 'all' : Number(event.target.value))
            }
            aria-label="اختيار الأيام"
          >
            <option value="all">جميع الأيام</option>
            {project.settings.activeDays.map((day) => (
              <option key={day} value={day}>
                {WEEK_DAYS[day]} فقط
              </option>
            ))}
          </Select>
        </Field>
        <Field label="الحصص">
          <span className="print-range">
            <Select
              value={periodFrom}
              onChange={(event) => {
                const next = Number(event.target.value);
                setPeriodFrom(next);
                if (next > periodTo) setPeriodTo(next);
              }}
              aria-label="من الحصة"
            >
              {project.settings.periods.map((_, index) => (
                <option key={index} value={index} disabled={index > periodTo}>
                  من الحصة {latn(index + 1)}
                </option>
              ))}
            </Select>
            <Select
              value={periodTo}
              onChange={(event) => {
                const next = Number(event.target.value);
                setPeriodTo(next);
                if (next < periodFrom) setPeriodFrom(next);
              }}
              aria-label="إلى الحصة"
            >
              {project.settings.periods.map((_, index) => (
                <option key={index} value={index} disabled={index < periodFrom}>
                  إلى الحصة {latn(index + 1)}
                </option>
              ))}
            </Select>
          </span>
        </Field>
        <Field label="اتجاه الورقة">
          <div className="segmented" role="tablist" aria-label="اتجاه الورقة">
            <button
              type="button"
              className={orientation === 'landscape' ? 'is-active' : ''}
              onClick={() => setOrientation('landscape')}
            >
              أفقي
            </button>
            <button
              type="button"
              className={orientation === 'portrait' ? 'is-active' : ''}
              onClick={() => setOrientation('portrait')}
            >
              عمودي
            </button>
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
            كل الجداول أفقي — اختر «أفقي» في حوار طباعة النظام وإلا ظهرت الصفحات مائلة.
          </div>
          {orientation !== recommendedOrientation ? (
            <div style={{ fontSize: 12, marginTop: 6, fontWeight: 700, color: '#b45309' }}>
              تنبيه: الاتجاه المختار ({orientation === 'portrait' ? 'عمودي' : 'أفقي'})
              يختلف عن المناسب لهذا التقرير (
              {recommendedOrientation === 'portrait' ? 'عمودي' : 'أفقي'}) — قد تظهر
              الصفحات مائلة. اختر الاتجاه المناسب وطابقه في حوار النظام.
            </div>
          ) : null}
        </Field>
        <Field label="حجم الجدول" className="span-2">
          <span className="radio-col">
            {SIZE_MODES.map((mode) => (
              <label key={mode.id} className="radio-row">
                <input
                  type="radio"
                  name="print-size-mode"
                  checked={sizeMode === mode.id}
                  onChange={() => setSizeMode(mode.id)}
                />
                <span>
                  <strong>{mode.label}</strong> <small>— {mode.hint}</small>
                </span>
              </label>
            ))}
          </span>
          {sizeMode === 'custom' ? (
            <span className="print-custom-counts">
              <label>
                للعرض
                <Select
                  value={across}
                  onChange={(event) => setAcross(Number(event.target.value))}
                  aria-label="عدد الجداول للعرض"
                >
                  {[1, 2, 3].map((n) => (
                    <option key={n} value={n}>
                      {latn(n)}
                    </option>
                  ))}
                </Select>
              </label>
              <label>
                للارتفاع
                <Select
                  value={down}
                  onChange={(event) => setDown(Number(event.target.value))}
                  aria-label="عدد الجداول للارتفاع"
                >
                  {[1, 2, 3].map((n) => (
                    <option key={n} value={n}>
                      {latn(n)}
                    </option>
                  ))}
                </Select>
              </label>
              <span className="segmented" role="tablist" aria-label="اختصارات سريعة">
                {(
                  [
                    { n: 1, a: 1, d: 1 },
                    { n: 2, a: 2, d: 1 },
                    { n: 4, a: 2, d: 2 }
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.n}
                    type="button"
                    className={across === preset.a && down === preset.d ? 'is-active' : ''}
                    onClick={() => {
                      setAcross(preset.a);
                      setDown(preset.d);
                    }}
                    title={`${latn(preset.n)} في الصفحة`}
                  >
                    {latn(preset.n)}
                  </button>
                ))}
              </span>
            </span>
          ) : null}
        </Field>
        <div className="print-toggles span-2">
          <Toggle
            checked={showSchoolHeader}
            onChange={setShowSchoolHeader}
            label="طباعة اسم المدرسة في الترويسة"
          />
          <span style={fitForced ? { opacity: 0.55, pointerEvents: 'none' } : undefined}>
            <Toggle
              checked={effectiveFit.fitWidth}
              onChange={setFitWidth}
              label="ملائمة العرض في صفحة واحدة"
              hint={fitForced ? 'مفعّلة مع «جدول في صفحة واحدة»' : undefined}
            />
          </span>
          <span style={fitForced ? { opacity: 0.55, pointerEvents: 'none' } : undefined}>
            <Toggle
              checked={effectiveFit.fitHeight}
              onChange={setFitHeight}
              label="ملائمة الارتفاع في صفحة واحدة"
              hint={fitForced ? 'مفعّلة مع «جدول في صفحة واحدة»' : undefined}
            />
          </span>
          <Toggle
            checked={hideEmptyColumns}
            onChange={setHideEmptyColumns}
            label="إخفاء الأعمدة الفارغة"
          />
          <Toggle
            checked={hideEmptyRows}
            onChange={setHideEmptyRows}
            label="إخفاء الصفوف الفارغة"
          />
        </div>
      </div>

      {target?.filterKind ? (
        <div className="print-filter">
          <div className="print-filter-head">
            <strong>
              الفرز —{' '}
              {target.filterKind === 'class'
                ? 'الشعب الدراسية'
                : target.filterKind === 'teacher'
                  ? 'المعلمون'
                  : target.filterKind === 'room'
                    ? 'الغرف الدراسية'
                    : 'المواد'}
            </strong>
            <Button size="sm" variant="ghost" onClick={clearFilter}>
              إزالة الفرز — طباعة جميع العناصر
            </Button>
          </div>
          <label className="filter-check">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={(event) =>
                setSelectedIds(
                  event.target.checked ? null : []
                )
              }
            />
            <span>الكل ({latn(filterEntities.length)})</span>
          </label>
          <div className="filter-list">
            {filterEntities.map((entity) => {
              const checked =
                selectedIds === null || selectedIds.includes(entity.id);
              return (
                <label key={entity.id} className="filter-check">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) => toggleEntity(entity.id, event.target.checked)}
                  />
                  <span>{entity.name}</span>
                </label>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="print-preview-pages">
        {sheets.length === 0 ? (
          <p className="muted">لا توجد جداول لطباعتها في هذا الفرز.</p>
        ) : (
          <PrintPages
            sheets={sheets}
            perPage={perPage}
            columns={perPage > 1 ? across : 1}
            fitWidth={effectiveFit.fitWidth}
            fitHeight={effectiveFit.fitHeight}
            showLabels
            orientationLabel={orientation === 'landscape' ? 'أفقي' : 'عمودي'}
          />
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* PrintJobSheets — the print-only container rendered by TimetablePage  */
/* while a print job is active. Hidden on screen; @media print shows   */
/* it (and the page hides its own grid). The <style> sets the @page    */
/* size from the job orientation.                                       */
/* ------------------------------------------------------------------ */

export function PrintJobSheets({
  job,
  project,
  current
}: {
  job: PrintJobSettings;
  project: Project;
  current: { view: 'class' | 'teacher' | 'room'; id: string | null };
}) {
  const targets = useMemo(
    () => getPrintTargets(project, current),
    [project, current.view, current.id]
  );
  const target = targets.find((t) => t.id === job.targetId) ?? targets[0];
  const sheets = useMemo(
    () => target?.buildSheets(job.scope, job.selectedIds) ?? [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [target, JSON.stringify(job.scope), job.selectedIds]
  );
  if (!target) return null;
  const perPage = resolvePerPage(job, target);
  const fit = resolveFit(job);
  return (
    <div className="print-sheets">
      <style>{`@page { size: A4 ${job.orientation}; margin: 9mm; }`}</style>
      <PrintPages
        sheets={sheets}
        perPage={perPage}
        columns={perPage > 1 ? job.across : 1}
        fitWidth={fit.fitWidth}
        fitHeight={fit.fitHeight}
      />
    </div>
  );
}
