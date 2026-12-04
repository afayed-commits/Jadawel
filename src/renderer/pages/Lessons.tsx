import React, { useMemo, useState } from 'react';
import type { ID, Lesson, Project } from '@core/types';
import { validateLesson } from '@core/project';
import { makeId } from '@core/defaults';
import { useAppStore } from '../store/useAppStore';
import { Icon } from '../components/Icon';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  NumberInput,
  SearchInput,
  Select,
  TextInput
} from '../components/ui';
import { latn } from '../lib/format';

export function LessonsPage() {
  const project = useAppStore((state) => state.project)!;
  const mutate = useAppStore((state) => state.mutate);
  const toast = useAppStore((state) => state.toast);
  const [classFilter, setClassFilter] = useState('all');
  const [teacherFilter, setTeacherFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<{ item: Lesson | null } | null>(null);
  const [confirm, setConfirm] = useState<{ lesson: Lesson } | null>(null);

  const subjectName = (id: ID) => project.subjects.find((s) => s.id === id)?.name ?? '—';
  const subjectColor = (id: ID) => project.subjects.find((s) => s.id === id)?.color ?? '#0f766e';
  const teacherName = (id: ID) => project.teachers.find((t) => t.id === id)?.name ?? '—';
  const className = (id: ID) => project.classes.find((c) => c.id === id)?.name ?? '—';

  const filtered = useMemo(() => {
    const query = search.trim();
    return project.lessons.filter((lesson) => {
      if (classFilter !== 'all' && lesson.classId !== classFilter) return false;
      if (teacherFilter !== 'all' && lesson.teacherId !== teacherFilter) return false;
      if (query) {
        const haystack = `${subjectName(lesson.subjectId)} ${teacherName(lesson.teacherId)} ${className(lesson.classId)}`;
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.lessons, classFilter, teacherFilter, search, project.subjects, project.teachers, project.classes]);

  const grouped = useMemo(() => {
    const map = new Map<string, Lesson[]>();
    for (const lesson of filtered) {
      const list = map.get(lesson.classId) ?? [];
      list.push(lesson);
      map.set(lesson.classId, list);
    }
    return map;
  }, [filtered]);

  const totalSessions = project.lessons.reduce((sum, l) => sum + l.periodsPerWeek, 0);
  const filteredSessions = filtered.reduce((sum, l) => sum + l.periodsPerWeek, 0);
  const availableSlots = project.settings.activeDays.length * project.settings.periods.length;

  const saveLesson = (lesson: Lesson) => {
    const errors = validateLesson(project, lesson, editor?.item?.id);
    if (errors.some((item) => item.severity === 'error')) return;
    mutate((draft) => {
      const index = draft.lessons.findIndex((l) => l.id === lesson.id);
      const original = index >= 0 ? draft.lessons[index] : null;
      if (index >= 0) draft.lessons[index] = lesson;
      else draft.lessons.push(lesson);
      if (original) {
        const structural =
          original.classId !== lesson.classId ||
          original.teacherId !== lesson.teacherId ||
          original.subjectId !== lesson.subjectId ||
          original.pattern !== lesson.pattern ||
          original.periodsPerWeek !== lesson.periodsPerWeek ||
          JSON.stringify(original.roomIds) !== JSON.stringify(lesson.roomIds) ||
          JSON.stringify(original.groupIds) !== JSON.stringify(lesson.groupIds);
        if (structural) {
          draft.placements = draft.placements.filter((p) => p.lessonId !== lesson.id);
        }
      }
    });
    toast(editor?.item ? 'تم تحديث الحصة' : 'تمت إضافة الحصة', 'success', `${subjectName(lesson.subjectId)} — ${className(lesson.classId)}`);
    setEditor(null);
  };

  const deleteLesson = (lesson: Lesson) => {
    setConfirm({ lesson });
  };

  const toggleGroup = (classId: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(classId)) next.delete(classId);
      else next.add(classId);
      return next;
    });
  };

  return (
    <div className="page lessons-page">
      <div className="page-header">
        <div>
          <span className="eyebrow">حصص المنهج</span>
          <h1>نصاب الشعب والمعلمين</h1>
          <p>حدّد لكل شعبة موادها ومعلميها وعدد الحصص الأسبوعية، ثم دع المحرك يوزّعها.</p>
        </div>
        <div className="page-header-actions">
          <Button variant="secondary" icon={collapsed.size ? 'layers' : 'list'} onClick={() => setCollapsed(collapsed.size ? new Set() : new Set(project.classes.map((c) => c.id)))}>
            {collapsed.size ? 'توسيع الكل' : 'طي الكل'}
          </Button>
          <Button icon="plus" onClick={() => setEditor({ item: null })}>
            إضافة حصة
          </Button>
        </div>
      </div>

      <div className="stat-strip">
        <span className="stat-item"><Icon name="lessons" size={15} /> <strong>{latn(project.lessons.length)}</strong> حصة منهج</span>
        <span className="stat-item"><Icon name="layers" size={15} /> <strong>{latn(totalSessions)}</strong> فترة أسبوعياً</span>
        <span className="stat-item"><Icon name="grid" size={15} /> <strong>{latn(availableSlots)}</strong> فترة متاحة لكل شعبة</span>
        <span className="stat-item"><Icon name="book" size={15} /> <strong>{latn(project.subjects.length)}</strong> مادة</span>
        {filtered.length !== project.lessons.length ? (
          <span className="stat-item muted">المعروض: {latn(filtered.length)} حصة / {latn(filteredSessions)} فترة</span>
        ) : null}
      </div>

      <div className="table-toolbar">
        <div className="table-toolbar-start">
          <Select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} style={{ minWidth: 170 }}>
            <option value="all">كل الشعب</option>
            {project.classes.map((cls) => <option key={cls.id} value={cls.id}>{cls.name}</option>)}
          </Select>
          <Select value={teacherFilter} onChange={(e) => setTeacherFilter(e.target.value)} style={{ minWidth: 170 }}>
            <option value="all">كل المعلمين</option>
            {project.teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
          </Select>
        </div>
        <div className="table-toolbar-end">
          <SearchInput value={search} onChange={setSearch} placeholder="بحث في الحصص…" />
        </div>
      </div>

      {project.classes.map((cls) => {
        const classLessons = (grouped.get(cls.id) ?? []).slice();
        if ((classFilter !== 'all' && classFilter !== cls.id) || !classLessons.length) return null;
        const sessions = classLessons.reduce((sum, l) => sum + l.periodsPerWeek, 0);
        const isCollapsed = collapsed.has(cls.id);
        return (
          <div className="lesson-group" key={cls.id}>
            <div className="lesson-group-head" onClick={() => toggleGroup(cls.id)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') toggleGroup(cls.id); }}>
              <Icon name={isCollapsed ? 'chevronLeft' : 'chevronDown'} size={16} />
              <h3>{cls.name}</h3>
              <span className="pill">{latn(classLessons.length)} مادة</span>
              <span className={`badge ${sessions > availableSlots ? 'badge-danger' : 'badge-info'}`}>
                {latn(sessions)} / {latn(availableSlots)} فترة
              </span>
              <Button
                size="sm"
                variant="ghost"
                icon="plus"
                onClick={(event) => {
                  event.stopPropagation();
                  setEditor({ item: null });
                }}
              >
                حصة
              </Button>
            </div>
            {!isCollapsed ? (
              <div className="lesson-rows">
                {classLessons.map((lesson) => {
                  const subject = project.subjects.find((s) => s.id === lesson.subjectId);
                  const rooms = lesson.roomIds
                    .map((id) => project.classrooms.find((r) => r.id === id)?.short)
                    .filter(Boolean)
                    .join('، ');
                  return (
                    <div className="lesson-row" key={lesson.id}>
                      <div className="lesson-subject">
                        <i style={{ background: subject?.color ?? '#0f766e' }} />
                        <span>{subject?.name ?? 'مادة محذوفة'}</span>
                        {lesson.notes ? <Icon name="info" size={12} /> : null}
                      </div>
                      <div className="lesson-teacher">{teacherName(lesson.teacherId)}</div>
                      <div className="lesson-count"><strong>{latn(lesson.periodsPerWeek)}</strong> <span className="muted small">حصة</span></div>
                      <div className="lesson-pattern">
                        <Badge tone={lesson.pattern === 'double' ? 'warning' : 'neutral'}>
                          {lesson.pattern === 'double' ? 'مزدوجة' : 'فردية'}
                        </Badge>
                      </div>
                      <div className="lesson-rooms">
                        {rooms || 'قاعة الشعبة'}
                        {lesson.groupIds.length ? ` · ${latn(lesson.groupIds.length)} مجموعة` : ''}
                      </div>
                      <div className="lesson-actions">
                        <button className="icon-btn" onClick={() => setEditor({ item: lesson })} title="تعديل الحصة">
                          <Icon name="edit" size={15} />
                        </button>
                        <button className="icon-btn is-danger" onClick={() => deleteLesson(lesson)} title="حذف الحصة">
                          <Icon name="trash" size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}

      {!filtered.length ? (
        <EmptyState
          icon="lessons"
          title="لا توجد حصص مطابقة"
          description="جرّب تغيير عوامل التصفية أو أضف حصة جديدة لتبدأ بناء الجدول."
          action={<Button size="sm" icon="plus" onClick={() => setEditor({ item: null })}>إضافة حصة</Button>}
        />
      ) : null}

      <LessonEditor
        editor={editor}
        project={project}
        onClose={() => setEditor(null)}
        onSave={saveLesson}
      />

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (!confirm) return;
          mutate((draft) => {
            draft.lessons = draft.lessons.filter((l) => l.id !== confirm.lesson.id);
            draft.placements = draft.placements.filter((p) => p.lessonId !== confirm.lesson.id);
          });
          toast('تم حذف الحصة', 'info', `${subjectName(confirm.lesson.subjectId)} — ${className(confirm.lesson.classId)}`);
        }}
        title="حذف الحصة"
        message={
          confirm
            ? `سيتم حذف حصة «${subjectName(confirm.lesson.subjectId)}» لشعبة «${className(confirm.lesson.classId)}» وكل فتراتها من الجدول.`
            : ''
        }
        confirmLabel="حذف الحصة"
        danger
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Lesson editor                                                       */
/* ------------------------------------------------------------------ */

function LessonEditor({
  editor,
  project,
  onClose,
  onSave
}: {
  editor: { item: Lesson | null } | null;
  project: Project;
  onClose: () => void;
  onSave: (lesson: Lesson) => void;
}) {
  const build = (): Lesson =>
    editor?.item ?? {
      id: makeId('les'),
      classId: project.classes[0]?.id ?? '',
      subjectId: project.subjects[0]?.id ?? '',
      teacherId: project.teachers[0]?.id ?? '',
      groupIds: [],
      periodsPerWeek: 2,
      pattern: 'single',
      roomIds: [],
      locked: false,
      notes: ''
    };
  const [draft, setDraft] = useState<Lesson>(build());
  React.useEffect(() => {
    if (editor) setDraft(build());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  if (!editor) return null;
  const cls = project.classes.find((c) => c.id === draft.classId);
  const teacher = project.teachers.find((t) => t.id === draft.teacherId);
  const subject = project.subjects.find((s) => s.id === draft.subjectId);
  const validations = validateLesson(project, draft, editor.item?.id);
  const hasError = validations.some((v) => v.severity === 'error');

  const patch = (value: Partial<Lesson>) => setDraft((current) => ({ ...current, ...value }));

  const changeClass = (classId: string) => {
    const nextClass = project.classes.find((c) => c.id === classId);
    const allowed = new Set(nextClass?.groups.map((g) => g.id) ?? []);
    patch({
      classId,
      groupIds: draft.groupIds.filter((id) => allowed.has(id))
    });
  };

  const suggestedTeachers = project.teachers.filter(
    (t) => !t.subjectIds.length || t.subjectIds.includes(draft.subjectId)
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={editor.item ? 'تعديل الحصة' : 'إضافة حصة جديدة'}
      subtitle="حصة المنهج تحدد المادة والمعلم وعدد الفترات الأسبوعية"
      icon="lessons"
      width={700}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>إلغاء</Button>
          <Button icon="check" disabled={hasError || !draft.subjectId || !draft.teacherId} onClick={() => onSave(draft)}>
            {editor.item ? 'حفظ التعديلات' : 'إضافة الحصة'}
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="الشعبة">
          <Select value={draft.classId} onChange={(e) => changeClass(e.target.value)}>
            {project.classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
        </Field>
        <Field label="المادة">
          <Select value={draft.subjectId} onChange={(e) => patch({ subjectId: e.target.value })}>
            {project.subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select>
        </Field>
        <Field label="المعلم" hint={subject ? `مواد ${subject.name}: ${latn(project.teachers.filter((t) => t.subjectIds.includes(subject.id)).length)} معلم` : undefined}>
          <Select value={draft.teacherId} onChange={(e) => patch({ teacherId: e.target.value })}>
            <option value="">اختر المعلم</option>
            {suggestedTeachers.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
            {suggestedTeachers.length !== project.teachers.length ? (
              <optgroup label="معلمون آخرون">
                {project.teachers.filter((t) => !suggestedTeachers.includes(t)).map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </optgroup>
            ) : null}
          </Select>
        </Field>
        <Field label="عدد الحصص أسبوعياً">
          <NumberInput value={draft.periodsPerWeek} min={1} max={40} onChange={(value) => patch({ periodsPerWeek: value ?? 1 })} suffix="حصة" />
        </Field>
        <Field label="نمط التوزيع" hint="الحصة المزدوجة تُجدول في فترتين متتاليتين">
          <div className="segmented" style={{ width: '100%' }}>
            <button type="button" className={draft.pattern === 'single' ? 'is-active' : ''} onClick={() => patch({ pattern: 'single' })} style={{ flex: 1, justifyContent: 'center' }}>
              <Icon name="grid" size={14} /> فردية
            </button>
            <button type="button" className={draft.pattern === 'double' ? 'is-active' : ''} onClick={() => patch({ pattern: 'double' })} style={{ flex: 1, justifyContent: 'center' }}>
              <Icon name="layers" size={14} /> مزدوجة
            </button>
          </div>
        </Field>
        <Field label="ملاحظات">
          <TextInput value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} placeholder="اختياري" />
        </Field>

        {cls?.groups.length ? (
          <Field label="المجموعات المستهدفة" className="span-all" hint="اترك الكل فارغاً لتشمل الحصة جميع طلاب الشعبة">
            <div className="check-grid">
              {cls.groups.map((group) => (
                <label className="check-item" key={group.id}>
                  <input
                    type="checkbox"
                    checked={draft.groupIds.includes(group.id)}
                    onChange={(e) =>
                      patch({
                        groupIds: e.target.checked
                          ? [...draft.groupIds, group.id]
                          : draft.groupIds.filter((id) => id !== group.id)
                      })
                    }
                  />
                  {group.name}
                </label>
              ))}
            </div>
          </Field>
        ) : null}

        <Field label="القاعات" className="span-all" hint={`اتركها فارغة لاستخدام ${subject?.roomType ? `قاعات ${subject.roomType}` : 'قاعة الشعبة'}`}>
          <div className="check-grid">
            {project.classrooms.map((room) => (
              <label className="check-item" key={room.id}>
                <input
                  type="checkbox"
                  checked={draft.roomIds.includes(room.id)}
                  onChange={(e) =>
                    patch({
                      roomIds: e.target.checked
                        ? [...draft.roomIds, room.id]
                        : draft.roomIds.filter((id) => id !== room.id)
                    })
                  }
                />
                {room.name}
                {subject?.roomType && room.type !== subject.roomType ? (
                  <span className="muted" style={{ fontSize: 9 }}>({room.type})</span>
                ) : null}
              </label>
            ))}
          </div>
        </Field>
      </div>

      {teacher ? (
        <div className="info-banner" style={{ marginTop: 14 }}>
          <Icon name="user" size={16} />
          <span>
            {teacher.name} · {teacher.subjectIds.length ? teacher.subjectIds.map((id) => project.subjects.find((s) => s.id === id)?.short).join('، ') : 'لم تُسند مواد'}
          </span>
        </div>
      ) : null}

      {validations.length ? (
        <div className="stack" style={{ marginTop: 12 }}>
          {validations.map((item, index) => (
            <div key={index} className={`info-banner ${item.severity === 'error' ? 'is-danger' : 'is-warning'}`}>
              <Icon name={item.severity === 'error' ? 'alert' : 'info'} size={15} />
              <span>{item.message}</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="info-banner" style={{ marginTop: 14 }}>
          <Icon name="check" size={15} />
          <span>الحصة صالحة. سيُجدول لها {latn(draft.periodsPerWeek)} فترة {draft.pattern === 'double' ? 'في أزواج متتالية' : 'أسبوعياً'}.</span>
        </div>
      )}
    </Modal>
  );
}
