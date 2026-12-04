import React, { useEffect, useMemo, useState } from 'react';
import type { ID, Lesson, Placement, Project } from '@core/types';
import { WEEK_DAYS } from '@core/types';
import { expandSessions } from '@core/solver';
import { sanitizeFileName } from '@core/project';
import { useAppStore } from '../store/useAppStore';
import { Icon } from '../components/Icon';
import {
  Button,
  Badge,
  Card,
  Field,
  Modal,
  Select,
  Toggle,
  TextInput
} from '../components/ui';
import { latn } from '../lib/format';

type ViewKind = 'class' | 'teacher' | 'room';

interface ChipData {
  placement: Placement;
  lesson: Lesson;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slotOf(placement: Placement): string {
  return `${placement.day}-${placement.period}`;
}

export function TimetablePage() {
  const project = useAppStore((state) => state.project)!;
  const view = useAppStore((state) => state.timetable.view);
  const selectedId = useAppStore((state) => state.timetable.id);
  const setTimetable = useAppStore((state) => state.setTimetable);
  const mutate = useAppStore((state) => state.mutate);
  const toast = useAppStore((state) => state.toast);
  const generate = useAppStore((state) => state.generate);
  const optimize = useAppStore((state) => state.optimize);
  const createBackup = useAppStore((state) => state.createBackup);
  const generation = useAppStore((state) => state.generation);

  const [editor, setEditor] = useState<{ lessonId: ID; block: number } | null>(null);
  const [dropCell, setDropCell] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{ lessonId: ID; block: number } | null>(null);

  const days = project.settings.activeDays;
  const periodCount = project.settings.periods.length;

  const entities = useMemo(() => {
    if (view === 'class') return project.classes.map((c) => ({ id: c.id, name: c.name, meta: `${latn(c.students)} طالباً` }));
    if (view === 'teacher') return project.teachers.map((t) => ({ id: t.id, name: t.name, meta: `${latn(t.subjectIds.length)} مواد` }));
    return project.classrooms.map((r) => ({ id: r.id, name: r.name, meta: r.type }));
  }, [view, project.classes, project.teachers, project.classrooms]);

  const currentId = entities.some((e) => e.id === selectedId) ? selectedId : entities[0]?.id ?? null;

  useEffect(() => {
    if (currentId && currentId !== selectedId) setTimetable(view, currentId);
  }, [currentId, selectedId, setTimetable, view]);

  const subjects = useMemo(() => new Map(project.subjects.map((s) => [s.id, s])), [project.subjects]);
  const teachers = useMemo(() => new Map(project.teachers.map((t) => [t.id, t])), [project.teachers]);
  const classes = useMemo(() => new Map(project.classes.map((c) => [c.id, c])), [project.classes]);
  const rooms = useMemo(() => new Map(project.classrooms.map((r) => [r.id, r])), [project.classrooms]);
  const lessons = useMemo(() => new Map(project.lessons.map((l) => [l.id, l])), [project.lessons]);

  const visiblePlacements = useMemo(() => {
    if (!currentId) return [];
    return project.placements.filter((p) => {
      const lesson = lessons.get(p.lessonId);
      if (!lesson) return false;
      if (view === 'class') return lesson.classId === currentId;
      if (view === 'teacher') return lesson.teacherId === currentId;
      return p.roomId === currentId;
    });
  }, [project.placements, lessons, view, currentId]);

  const placementsBySlot = useMemo(() => {
    const map = new Map<string, ChipData[]>();
    for (const placement of visiblePlacements) {
      const lesson = lessons.get(placement.lessonId);
      if (!lesson) continue;
      const key = slotOf(placement);
      const list = map.get(key) ?? [];
      list.push({ placement, lesson });
      map.set(key, list);
    }
    return map;
  }, [visiblePlacements, lessons]);

  const pending = useMemo(() => {
    const placed = new Set(project.placements.map((p) => p.key));
    const sessions = expandSessions(project);
    return sessions.filter((s) => !placed.has(s.key));
  }, [project]);

  const dayCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const p of visiblePlacements) counts[p.day] = (counts[p.day] ?? 0) + 1;
    return counts;
  }, [visiblePlacements]);

  const viewTitle =
    view === 'class'
      ? classes.get(currentId ?? '')?.name
      : view === 'teacher'
        ? teachers.get(currentId ?? '')?.name
        : rooms.get(currentId ?? '')?.name;

  const editorLesson = editor ? lessons.get(editor.lessonId) : undefined;
  const editorPlacements = useMemo(() => {
    if (!editor) return [];
    return project.placements.filter(
      (p) => p.lessonId === editor.lessonId && p.block === editor.block
    );
  }, [editor, project.placements]);

  /* ---------------------------------------------------------------- */
  /* Placement operations                                              */
  /* ---------------------------------------------------------------- */

  const blockPlacements = (lessonId: ID, block: number) =>
    project.placements.filter((p) => p.lessonId === lessonId && p.block === block);

  const checkMove = (
    lessonId: ID,
    block: number,
    day: number,
    period: number,
    roomId: ID,
    ignoreKeys: Set<string>
  ): string | null => {
    const lesson = lessons.get(lessonId);
    if (!lesson) return 'الحصة غير موجودة';
    const blockItems = blockPlacements(lessonId, block).slice().sort((a, b) => a.period - b.period);
    const length = Math.max(1, blockItems.length);
    if (period < 0 || period + length > periodCount) return 'يتجاوز الوقت المتاح في اليوم';
    for (let i = 0; i < length - 1; i += 1) {
      if (project.settings.breaksAfter.includes(period + i)) {
        return 'الحصة المزدوجة لا يمكن أن تتقاطع مع الاستراحة';
      }
    }
    const teacher = teachers.get(lesson.teacherId);
    const cls = classes.get(lesson.classId);
    const room = rooms.get(roomId);
    if (!teacher || !cls || !room) return 'بيانات الحصة غير مكتملة';
    if (teacher.constraints.avoidFirst && period === 0) return `${teacher.name} يتجنّب الحصة الأولى`;
    if (teacher.constraints.avoidLast && period + length - 1 === periodCount - 1) {
      return `${teacher.name} يتجنّب الحصة الأخيرة`;
    }
    const groupIds = lesson.groupIds.length ? lesson.groupIds : cls.groups.map((g) => g.id);
    const others = project.placements.filter((p) => !ignoreKeys.has(p.key));
    for (let i = 0; i < length; i += 1) {
      const targetPeriod = period + i;
      const slot = `${day}-${targetPeriod}`;
      if (teacher.blockedSlots.includes(slot)) return `${teacher.name} غير متاح في هذا الوقت`;
      if (cls.blockedSlots.includes(slot)) return `${cls.name} غير متاحة في هذا الوقت`;
      if (room.blockedSlots.includes(slot)) return `${room.name} غير متاحة في هذا الوقت`;
      for (const p of others) {
        if (p.day !== day || p.period !== targetPeriod) continue;
        const other = lessons.get(p.lessonId);
        if (!other) continue;
        if (other.teacherId === lesson.teacherId) return `تعارض: ${teacher.name} لديه حصة أخرى`;
        if (p.roomId === roomId) return `تعارض: ${room.name} محجوزة`;
        if (other.classId === lesson.classId) {
          const otherClass = classes.get(other.classId);
          const otherGroups = other.groupIds.length
            ? other.groupIds
            : otherClass?.groups.map((g) => g.id) ?? [];
          if (!otherGroups.length || groupIds.some((g) => otherGroups.includes(g))) {
            return `تعارض: ${cls.name} لديها حصة أخرى`;
          }
        }
      }
    }
    const teacherDayCount = others.filter((p) => {
      const l = lessons.get(p.lessonId);
      return l?.teacherId === lesson.teacherId && p.day === day;
    }).length;
    if (
      teacher.constraints.maxLessonsDay != null &&
      teacherDayCount + length > teacher.constraints.maxLessonsDay
    ) {
      return `${teacher.name} سيتجاوز الحد اليومي (${teacher.constraints.maxLessonsDay})`;
    }
    const classDayCount = others.filter((p) => {
      const l = lessons.get(p.lessonId);
      return l?.classId === lesson.classId && p.day === day;
    }).length;
    const classMax = cls.maxLessonsDay ?? project.settings.defaultMaxLessonsPerDay;
    if (classDayCount + length > classMax) return `${cls.name} ستتجاوز الحد اليومي (${classMax})`;
    const subject = subjects.get(lesson.subjectId);
    const subjectCount = others.filter((p) => {
      const l = lessons.get(p.lessonId);
      return l?.classId === lesson.classId && l.subjectId === lesson.subjectId && p.day === day;
    }).length;
    if (subject && subjectCount + length > subject.maxPerDay) {
      return `${subject.name} ستتجاوز الحد اليومي (${subject.maxPerDay})`;
    }
    return null;
  };

  const moveBlock = (lessonId: ID, block: number, day: number, period: number, roomId: ID): boolean => {
    const items = blockPlacements(lessonId, block);
    if (!items.length) return false;
    const ignore = new Set(items.map((p) => p.key));
    const error = checkMove(lessonId, block, day, period, roomId, ignore);
    if (error) {
      toast('تعذر نقل الحصة', 'error', error);
      return false;
    }
    const sorted = items.slice().sort((a, b) => a.period - b.period);
    mutate((draft) => {
      const map = new Map(sorted.map((p, index) => [p.key, index]));
      draft.placements = draft.placements.map((p) => {
        const index = map.get(p.key);
        if (index == null) return p;
        return { ...p, day, period: period + index, roomId };
      });
    });
    toast('تم نقل الحصة', 'success', `${WEEK_DAYS[day]} — الحصة ${latn(period + 1)}`);
    return true;
  };

  const toggleLock = (lessonId: ID, block: number) => {
    const items = blockPlacements(lessonId, block);
    if (!items.length) return;
    const nextLocked = !items.every((p) => p.locked);
    mutate((draft) => {
      draft.placements = draft.placements.map((p) =>
        p.lessonId === lessonId && p.block === block ? { ...p, locked: nextLocked } : p
      );
    });
    toast(nextLocked ? 'تم قفل الحصة' : 'تم فك قفل الحصة', 'info');
  };

  const removeBlock = (lessonId: ID, block: number) => {
    mutate((draft) => {
      draft.placements = draft.placements.filter(
        (p) => !(p.lessonId === lessonId && p.block === block)
      );
    });
    toast('أُزيلت الحصة من الجدول', 'info', 'يمكنك إعادة توزيعها بالتوليد أو التحرير.');
    setEditor(null);
  };

  /* ---------------------------------------------------------------- */
  /* Export / print                                                    */
  /* ---------------------------------------------------------------- */

  const exportHtml = async () => {
    const rows: string[] = [];
    for (let period = 0; period < periodCount; period += 1) {
      const time = project.settings.periods[period];
      const cells = days
        .map((day) => {
          const list = placementsBySlot.get(`${day}-${period}`) ?? [];
          const inner = list
            .map(({ lesson, placement }) => {
              const subject = subjects.get(lesson.subjectId);
              const teacher = teachers.get(lesson.teacherId);
              const cls = classes.get(lesson.classId);
              const room = rooms.get(placement.roomId);
              return `<div class="chip" style="border-color:${subject?.color ?? '#0f766e'}55;background:${subject?.color ?? '#0f766e'}18">
                <strong>${escapeHtml(subject?.name ?? '')}</strong>
                <span>${escapeHtml(view === 'teacher' ? cls?.name ?? '' : teacher?.name ?? '')}</span>
                <small>${escapeHtml(view === 'room' ? cls?.name ?? '' : room?.name ?? '')}</small>
              </div>`;
            })
            .join('');
          return `<td>${inner || '<span class="empty">—</span>'}</td>`;
        })
        .join('');
      rows.push(
        `<tr><th class="time"><b>${latn(period + 1)}</b><span>${time?.start ?? ''}<br/>${time?.end ?? ''}</span></th>${cells}</tr>`
      );
      if (project.settings.breaksAfter.includes(period)) {
        rows.push(
          `<tr class="break"><td colspan="${days.length + 1}">استراحة</td></tr>`
        );
      }
    }
    const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${escapeHtml(
      project.settings.schoolName
    )} — ${escapeHtml(viewTitle ?? '')}</title><style>
      *{box-sizing:border-box}
      body{font-family:'Segoe UI',Tahoma,sans-serif;margin:24px;color:#12211f;background:#fff}
      header{display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:2px solid #0f766e;padding-bottom:10px;margin-bottom:14px}
      h1{font-size:20px;margin:0}
      header p{margin:2px 0 0;font-size:11px;color:#5b6b66}
      .tag{background:#e6f4f1;color:#0f766e;padding:4px 12px;border-radius:20px;font-size:11px;font-weight:600}
      table{width:100%;border-collapse:collapse;font-size:11px}
      th,td{border:1px solid #d8e0d7;padding:4px;vertical-align:top}
      thead th{background:#f2f7f2;padding:8px 4px;font-size:11px}
      th.time{width:62px;background:#f7faf6;text-align:center;font-weight:400}
      th.time b{display:block;font-size:12px;color:#0f766e}
      th.time span{font-size:8px;color:#6b7c76;line-height:1.5}
      td{height:54px}
      .chip{border:1px solid;border-radius:6px;padding:3px 5px;margin-bottom:2px;line-height:1.5}
      .chip strong{display:block;font-size:10px}
      .chip span{display:block;font-size:8.5px;color:#43544f}
      .chip small{display:block;font-size:8px;color:#7b8c86}
      .empty{display:block;text-align:center;color:#b9c4b8;padding-top:12px}
      tr.break td{background:#fdf7ec;color:#b45309;text-align:center;font-size:9px;height:auto;padding:3px}
      footer{margin-top:12px;font-size:9px;color:#7b8c86;display:flex;justify-content:space-between}
      @page{size:A4 landscape;margin:8mm}
    </style></head><body>
      <header><div><h1>${escapeHtml(project.settings.schoolName)}</h1><p>${escapeHtml(
        project.settings.academicYear
      )} · الجدول الأسبوعي</p></div><span class="tag">${escapeHtml(viewTitle ?? '')}</span></header>
      <table><thead><tr><th class="time">الحصة</th>${days
        .map((day) => `<th>${WEEK_DAYS[day]}</th>`)
        .join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>
      <footer><span>أُنشئ بواسطة جداول</span><span>${new Date().toLocaleDateString('ar-SA')}</span></footer>
    </body></html>`;
    try {
      const result = await window.jadawel.exportFile({
        content: html,
        defaultName: `${sanitizeFileName(`جدول-${viewTitle ?? 'المدرسة'}`)}.html`,
        filters: [{ name: 'صفحة HTML', extensions: ['html'] }]
      });
      if (!result.canceled) toast('تم تصدير الجدول', 'success', result.filePath);
    } catch (error) {
      toast('تعذر التصدير', 'error', error instanceof Error ? error.message : String(error));
    }
  };

  const print = () => {
    window.print();
  };

  const PlaceChip = ({ data }: { data: ChipData }) => {
    const { placement, lesson } = data;
    const subject = subjects.get(lesson.subjectId);
    const teacher = teachers.get(lesson.teacherId);
    const cls = classes.get(lesson.classId);
    const room = rooms.get(placement.roomId);
    const color = subject?.color ?? '#0f766e';
    return (
      <button
        type="button"
        className={`tt-chip ${placement.locked ? 'is-locked' : ''}`}
        draggable
        onDragStart={(event) => {
          setDragging({ lessonId: lesson.id, block: placement.block });
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', `${lesson.id}|${placement.block}`);
        }}
        onDragEnd={() => {
          setDragging(null);
          setDropCell(null);
        }}
        onClick={() => setEditor({ lessonId: lesson.id, block: placement.block })}
        style={{
          background: `color-mix(in srgb, ${color} 13%, var(--surface))`,
          borderColor: `color-mix(in srgb, ${color} 40%, var(--surface))`
        }}
        title={`${subject?.name ?? ''} — ${teacher?.name ?? ''} — ${room?.name ?? ''}`}
      >
        <span className="tt-chip-subject">
          <i style={{ background: color }} />
          {subject?.name ?? 'مادة'}
        </span>
        <span className="tt-chip-meta">
          {view === 'teacher' ? cls?.name : teacher?.name}
        </span>
        <span className="tt-chip-room">
          {view === 'room' ? `${cls?.name ?? ''} · ${teacher?.name ?? ''}` : room?.name}
        </span>
      </button>
    );
  };

  return (
    <div className="page timetable-page">
      <div className="tt-toolbar">
        <div className="tt-toolbar-start">
          <div className="segmented" role="tablist" aria-label="نوع العرض">
            <button
              className={view === 'class' ? 'is-active' : ''}
              onClick={() => setTimetable('class', project.classes[0]?.id ?? null)}
            >
              <Icon name="graduation" size={15} /> الشعب
            </button>
            <button
              className={view === 'teacher' ? 'is-active' : ''}
              onClick={() => setTimetable('teacher', project.teachers[0]?.id ?? null)}
            >
              <Icon name="users" size={15} /> المعلمون
            </button>
            <button
              className={view === 'room' ? 'is-active' : ''}
              onClick={() => setTimetable('room', project.classrooms[0]?.id ?? null)}
            >
              <Icon name="door" size={15} /> القاعات
            </button>
          </div>
          <div className="tt-picker">
            <Select
              value={currentId ?? ''}
              onChange={(event) => setTimetable(view, event.target.value)}
              aria-label="اختيار الجهة"
            >
              {entities.map((entity) => (
                <option key={entity.id} value={entity.id}>
                  {entity.name} — {entity.meta}
                </option>
              ))}
            </Select>
          </div>
        </div>
        <div className="tt-toolbar-end">
          <Button size="sm" variant="ghost" icon="printer" onClick={print}>
            طباعة
          </Button>
          <Button size="sm" variant="ghost" icon="download" onClick={() => void exportHtml()}>
            تصدير HTML
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon="wand"
            onClick={() => void optimize()}
            disabled={generation.running || !project.placements.length}
          >
            تحسين
          </Button>
          <Button
            size="sm"
            icon="sparkles"
            loading={generation.running && generation.kind === 'generate'}
            onClick={() => void generate({ quality: 'balanced' })}
            disabled={generation.running}
          >
            توليد
          </Button>
        </div>
      </div>

      <div className="tt-summary">
        <span>
          <strong>{latn(visiblePlacements.length)}</strong> حصة معروضة
        </span>
        <span>
          <strong>{latn(pending.length)}</strong> حصة غير مجدولة
        </span>
        <span>
          <strong>{latn(days.length)}</strong> أيام · <strong>{latn(periodCount)}</strong> فترات
        </span>
        <span className="muted">اسحب الحصة إلى خانة أخرى لنقلها، أو انقر عليها للتحرير.</span>
        <button className="btn btn-sm btn-ghost" onClick={() => void createBackup('نسخة من صفحة الجدول')}>
          <Icon name="archive" size={14} /> نسخة احتياطية
        </button>
      </div>

      <div className="tt-card">
        <div className="tt-print-head">
          <div>
            <h2>{project.settings.schoolName}</h2>
            <small>{project.settings.academicYear} · {project.settings.principal}</small>
          </div>
          <small>
            {view === 'class' ? 'جدول الشعبة' : view === 'teacher' ? 'جدول المعلم' : 'جدول القاعة'} — {viewTitle}
          </small>
        </div>
        <div className="tt-scroll">
          <div
            className="tt-grid"
            style={{ gridTemplateColumns: `72px repeat(${days.length}, minmax(142px, 1fr))` }}
          >
            <div className="tt-corner">الحصة / الوقت</div>
            {days.map((day) => (
              <div className="tt-head" key={day}>
                <span>{WEEK_DAYS[day]}</span>
                <small>{latn(dayCounts[day] ?? 0)} حصة</small>
              </div>
            ))}

            {Array.from({ length: periodCount }).map((_, period) => {
              const time = project.settings.periods[period];
              return (
                <React.Fragment key={period}>
                  <div className="tt-time">
                    <span className="tt-period">{latn(period + 1)}</span>
                    <span className="tt-clock">{time?.start}</span>
                    <span className="tt-clock">{time?.end}</span>
                  </div>
                  {days.map((day) => {
                    const key = `${day}-${period}`;
                    const list = placementsBySlot.get(key) ?? [];
                    return (
                      <div
                        key={key}
                        className={`tt-cell ${dropCell === key ? 'is-drop' : ''}`}
                        onDragOver={(event) => {
                          if (!dragging) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = 'move';
                          setDropCell(key);
                        }}
                        onDragLeave={() => setDropCell((current) => (current === key ? null : current))}
                        onDrop={(event) => {
                          event.preventDefault();
                          setDropCell(null);
                          if (!dragging) return;
                          const roomId =
                            dragging
                              ? project.placements.find(
                                  (p) => p.lessonId === dragging.lessonId && p.block === dragging.block
                                )?.roomId
                              : null;
                          if (roomId) moveBlock(dragging.lessonId, dragging.block, day, period, roomId);
                          setDragging(null);
                        }}
                      >
                        {list.length ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                            {list.map((data) => (
                              <PlaceChip key={data.placement.key} data={data} />
                            ))}
                          </div>
                        ) : (
                          <span className="tt-empty">+</span>
                        )}
                      </div>
                    );
                  })}
                  {project.settings.breaksAfter.includes(period) ? (
                    <div className="tt-break-row">
                      <Icon name="coffee" size={12} /> استراحة
                    </div>
                  ) : null}
                </React.Fragment>
              );
            })}
          </div>
        </div>
        <div className="tt-legend">
          <span><i style={{ background: 'var(--primary)' }} /> حصة مجدولة</span>
          <span><i style={{ background: 'var(--surface-3)', border: '1px solid var(--border)' }} /> خانة متاحة</span>
          <span><Icon name="lock" size={11} /> حصة مقفلة لا يحركها المحرك</span>
          <span><Icon name="coffee" size={11} /> استراحة بين الحصص</span>
        </div>
      </div>

      {pending.length > 0 ? (
        <div className="tt-pending">
          <Icon name="alert" size={16} />
          <span>
            <strong>{latn(pending.length)}</strong> حصة لم تُجدول بعد. قد يكون السبب تضارب القيود أو تغيير
            عدد الفترات.
          </span>
          <Button size="sm" variant="gold" icon="sparkles" onClick={() => void generate({ quality: 'thorough' })}>
            إعادة التوزيع
          </Button>
        </div>
      ) : null}

      <PlacementEditor
        open={Boolean(editor)}
        onClose={() => setEditor(null)}
        project={project}
        lesson={editorLesson}
        block={editor?.block ?? 0}
        placements={editorPlacements}
        onMove={(day, period, roomId) => {
          if (!editor) return;
          if (moveBlock(editor.lessonId, editor.block, day, period, roomId)) setEditor(null);
        }}
        onDelete={() => {
          if (editor) removeBlock(editor.lessonId, editor.block);
        }}
        onToggleLock={() => {
          if (editor) toggleLock(editor.lessonId, editor.block);
        }}
        view={view}
        viewTitle={viewTitle ?? ''}
        validate={checkMove}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Placement editor                                                    */
/* ------------------------------------------------------------------ */

function PlacementEditor({
  open,
  onClose,
  project,
  lesson,
  block,
  placements,
  onMove,
  onDelete,
  onToggleLock,
  view,
  viewTitle,
  validate
}: {
  open: boolean;
  onClose: () => void;
  project: Project;
  lesson?: Lesson;
  block: number;
  placements: Placement[];
  onMove: (day: number, period: number, roomId: ID) => void;
  onDelete: () => void;
  onToggleLock: () => void;
  view: ViewKind;
  viewTitle: string;
  validate: (lessonId: ID, block: number, day: number, period: number, roomId: ID, ignore: Set<string>) => string | null;
}) {
  const days = project.settings.activeDays;
  const first = placements[0];
  const [day, setDay] = useState(first?.day ?? days[0] ?? 0);
  const [period, setPeriod] = useState(first?.period ?? 0);
  const [roomId, setRoomId] = useState<ID>(first?.roomId ?? project.classrooms[0]?.id ?? '');

  useEffect(() => {
    if (!open) return;
    const current = placements[0];
    setDay(current?.day ?? days[0] ?? 0);
    setPeriod(current?.period ?? 0);
    setRoomId(current?.roomId ?? project.classrooms[0]?.id ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lesson?.id, block]);

  if (!lesson) return null;
  const subject = project.subjects.find((s) => s.id === lesson.subjectId);
  const teacher = project.teachers.find((t) => t.id === lesson.teacherId);
  const cls = project.classes.find((c) => c.id === lesson.classId);
  const length = Math.max(1, placements.length);
  const locked = placements.length > 0 && placements.every((p) => p.locked);
  const error = validate(lesson.id, block, day, period, roomId, new Set(placements.map((p) => p.key)));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="تحرير الحصة"
      subtitle="انقل الحصة أو غيّر قاعتها أو اقفلها"
      icon="calendar"
      width={600}
      footer={
        <>
          <Button variant="danger" size="sm" icon="trash" onClick={onDelete}>
            إزالة من الجدول
          </Button>
          <Button variant="ghost" size="sm" icon={locked ? 'unlock' : 'lock'} onClick={onToggleLock}>
            {locked ? 'فك القفل' : 'قفل الحصة'}
          </Button>
          <span style={{ flex: 1 }} />
          <Button variant="ghost" onClick={onClose}>
            إلغاء
          </Button>
          <Button
            icon="check"
            onClick={() => onMove(day, period, roomId)}
            disabled={Boolean(error)}
            title={error ?? undefined}
          >
            حفظ التغيير
          </Button>
        </>
      }
    >
      <div className="placement-meta">
        <span className="avatar" style={{ background: `${subject?.color ?? '#0f766e'}1f`, color: subject?.color, borderColor: `${subject?.color ?? '#0f766e'}45` }}>
          {subject?.short?.slice(0, 2) ?? '؟'}
        </span>
        <div style={{ flex: 1 }}>
          <strong>{subject?.name ?? 'مادة'}</strong>
          <small>
            {cls?.name} · {teacher?.name} · {view === 'room' ? viewTitle : ''}
          </small>
        </div>
        <Badge tone={locked ? 'warning' : 'success'} dot>
          {locked ? 'مقفلة' : 'قابلة للنقل'}
        </Badge>
      </div>

      <div className="placement-grid">
        <Field label="اليوم">
          <Select value={day} onChange={(event) => setDay(Number(event.target.value))}>
            {days.map((value) => (
              <option key={value} value={value}>
                {WEEK_DAYS[value]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="الحصة" hint={length > 1 ? `تشغل ${latn(length)} فترات متتالية` : undefined}>
          <Select value={period} onChange={(event) => setPeriod(Number(event.target.value))}>
            {project.settings.periods.map((time, index) => (
              <option key={index} value={index} disabled={index + length > project.settings.periods.length}>
                {latn(index + 1)} · {time.start}–{time.end}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="القاعة" className="span-2">
          <Select value={roomId} onChange={(event) => setRoomId(event.target.value)}>
            {project.classrooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name} — {room.type} (سعة {room.capacity})
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {error ? (
        <div className="info-banner is-danger" style={{ marginTop: 14 }}>
          <Icon name="alert" size={16} />
          <span>{error}</span>
        </div>
      ) : (
        <div className="info-banner" style={{ marginTop: 14 }}>
          <Icon name="check" size={16} />
          <span>الموقع الجديد متاح ولا يتعارض مع المعلم أو الشعبة أو القاعة.</span>
        </div>
      )}
    </Modal>
  );
}
