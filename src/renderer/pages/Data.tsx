import React, { useMemo, useState } from 'react';
import type { Classroom, Project, SchoolClass, Subject, Teacher } from '@core/types';
import { ROOM_TYPES } from '@core/types';
import { colorForIndex, makeId, SUBJECT_COLORS, TEACHER_COLORS } from '@core/defaults';
import { useAppStore } from '../store/useAppStore';
import { Icon } from '../components/Icon';
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  NumberInput,
  SearchInput,
  Select,
  TextInput,
  Tabs
} from '../components/ui';
import { latn } from '../lib/format';

type TabKey = 'classes' | 'teachers' | 'subjects' | 'rooms';

type EditorState =
  | { type: 'class'; item: SchoolClass | null }
  | { type: 'teacher'; item: Teacher | null }
  | { type: 'subject'; item: Subject | null }
  | { type: 'room'; item: Classroom | null }
  | null;

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  action: () => void;
}

const TABS: { key: TabKey; label: string; icon: 'graduation' | 'users' | 'book' | 'door' }[] = [
  { key: 'classes', label: 'الشعب', icon: 'graduation' },
  { key: 'teachers', label: 'المعلمون', icon: 'users' },
  { key: 'subjects', label: 'المواد', icon: 'book' },
  { key: 'rooms', label: 'القاعات', icon: 'door' }
];

export function DataPage() {
  const project = useAppStore((state) => state.project)!;
  const mutate = useAppStore((state) => state.mutate);
  const toast = useAppStore((state) => state.toast);
  const [tab, setTab] = useState<TabKey>('classes');
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState<EditorState>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const query = search.trim();
  const matches = (value: string) => !query || value.includes(query);

  const filtered = useMemo(() => {
    if (tab === 'classes') return project.classes.filter((c) => matches(c.name) || matches(c.grade));
    if (tab === 'teachers') return project.teachers.filter((t) => matches(t.name));
    if (tab === 'subjects') return project.subjects.filter((s) => matches(s.name) || matches(s.short));
    return project.classrooms.filter((r) => matches(r.name) || matches(r.building));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, query, project]);

  const totalSessions = project.lessons.reduce((sum, l) => sum + l.periodsPerWeek, 0);

  /* -------------------------------------------------------------- */
  /* Mutations                                                      */
  /* -------------------------------------------------------------- */

  const saveSubject = (subject: Subject) => {
    mutate((draft) => {
      const index = draft.subjects.findIndex((s) => s.id === subject.id);
      if (index >= 0) draft.subjects[index] = subject;
      else draft.subjects.push(subject);
    });
    toast('تم حفظ المادة', 'success', subject.name);
    setEditor(null);
  };

  const saveRoom = (room: Classroom) => {
    mutate((draft) => {
      const index = draft.classrooms.findIndex((r) => r.id === room.id);
      if (index >= 0) draft.classrooms[index] = room;
      else draft.classrooms.push(room);
    });
    toast('تم حفظ القاعة', 'success', room.name);
    setEditor(null);
  };

  const saveTeacher = (teacher: Teacher) => {
    mutate((draft) => {
      const index = draft.teachers.findIndex((t) => t.id === teacher.id);
      if (index >= 0) draft.teachers[index] = teacher;
      else draft.teachers.push(teacher);
    });
    toast('تم حفظ بيانات المعلم', 'success', teacher.name);
    setEditor(null);
  };

  const saveClass = (cls: SchoolClass) => {
    mutate((draft) => {
      const index = draft.classes.findIndex((c) => c.id === cls.id);
      if (index >= 0) draft.classes[index] = cls;
      else draft.classes.push(cls);
    });
    toast('تم حفظ الشعبة', 'success', cls.name);
    setEditor(null);
  };

  const deleteClass = (cls: SchoolClass) => {
    setConfirm({
      title: 'حذف الشعبة',
      message: `سيتم حذف «${cls.name}» وكل حصصها وجدولها المرتبط. لا يمكن التراجع، لكن يمكنك استعادة نسخة احتياطية.`,
      confirmLabel: 'حذف الشعبة',
      action: () => {
        mutate((draft) => {
          const lessonIds = new Set(
            draft.lessons.filter((l) => l.classId === cls.id).map((l) => l.id)
          );
          draft.lessons = draft.lessons.filter((l) => l.classId !== cls.id);
          draft.placements = draft.placements.filter((p) => !lessonIds.has(p.lessonId));
          draft.relations = draft.relations.map((r) => ({
            ...r,
            classIds: r.classIds.filter((id) => id !== cls.id)
          }));
          draft.classes = draft.classes.filter((c) => c.id !== cls.id);
        });
        toast('تم حذف الشعبة', 'info', cls.name);
      }
    });
  };

  const deleteTeacher = (teacher: Teacher) => {
    const used = project.lessons.some((l) => l.teacherId === teacher.id);
    if (used) {
      toast(
        'لا يمكن حذف المعلم',
        'error',
        'هذا المعلم مرتبط بحصص. احذف حصصه أو أسندها لمعلم آخر أولاً.'
      );
      return;
    }
    setConfirm({
      title: 'حذف المعلم',
      message: `سيتم حذف «${teacher.name}» من بيانات المدرسة. لا توجد حصص مرتبطة به حالياً.`,
      confirmLabel: 'حذف المعلم',
      action: () => {
        mutate((draft) => {
          draft.teachers = draft.teachers.filter((t) => t.id !== teacher.id);
          draft.classes = draft.classes.map((c) =>
            c.classTeacherId === teacher.id ? { ...c, classTeacherId: null } : c
          );
        });
        toast('تم حذف المعلم', 'info', teacher.name);
      }
    });
  };

  const deleteSubject = (subject: Subject) => {
    const count = project.lessons.filter((l) => l.subjectId === subject.id).length;
    setConfirm({
      title: 'حذف المادة',
      message:
        count > 0
          ? `المادة «${subject.name}» مرتبطة بـ ${latn(count)} حصة. سيتم حذف هذه الحصص وجدولها والعلاقات المرتبطة بها.`
          : `سيتم حذف «${subject.name}» من المواد.`,
      confirmLabel: 'حذف المادة',
      action: () => {
        mutate((draft) => {
          const lessonIds = new Set(
            draft.lessons.filter((l) => l.subjectId === subject.id).map((l) => l.id)
          );
          draft.lessons = draft.lessons.filter((l) => l.subjectId !== subject.id);
          draft.placements = draft.placements.filter((p) => !lessonIds.has(p.lessonId));
          draft.relations = draft.relations.filter(
            (r) => r.subjectAId !== subject.id && r.subjectBId !== subject.id
          );
          draft.teachers = draft.teachers.map((t) => ({
            ...t,
            subjectIds: t.subjectIds.filter((id) => id !== subject.id)
          }));
          draft.subjects = draft.subjects.filter((s) => s.id !== subject.id);
        });
        toast('تم حذف المادة', 'info', subject.name);
      }
    });
  };

  const deleteRoom = (room: Classroom) => {
    const usedPlacements = project.placements.filter((p) => p.roomId === room.id).length;
    setConfirm({
      title: 'حذف القاعة',
      message:
        usedPlacements > 0
          ? `سيتم حذف «${room.name}» وإزالة ${latn(usedPlacements)} حصة من الجدول لأنها كانت فيها.`
          : `سيتم حذف «${room.name}» من القاعات.`,
      confirmLabel: 'حذف القاعة',
      action: () => {
        mutate((draft) => {
          draft.placements = draft.placements.filter((p) => p.roomId !== room.id);
          draft.lessons = draft.lessons.map((l) => ({
            ...l,
            roomIds: l.roomIds.filter((id) => id !== room.id)
          }));
          draft.classes = draft.classes.map((c) =>
            c.homeRoomId === room.id ? { ...c, homeRoomId: null } : c
          );
          draft.subjects = draft.subjects.map((s) => ({
            ...s,
            preferredRoomIds: s.preferredRoomIds.filter((id) => id !== room.id)
          }));
          draft.classrooms = draft.classrooms.filter((r) => r.id !== room.id);
        });
        toast('تم حذف القاعة', 'info', room.name);
      }
    });
  };

  const addNew = () => {
    if (tab === 'classes') setEditor({ type: 'class', item: null });
    if (tab === 'teachers') setEditor({ type: 'teacher', item: null });
    if (tab === 'subjects') setEditor({ type: 'subject', item: null });
    if (tab === 'rooms') setEditor({ type: 'room', item: null });
  };

  const tabLabel = TABS.find((item) => item.key === tab)?.label ?? '';

  return (
    <div className="page data-page">
      <div className="page-header">
        <div>
          <span className="eyebrow">بيانات المدرسة</span>
          <h1>الشعب والمعلمون والمواد والقاعات</h1>
          <p>أضف وعدّل بيانات المدرسة الأساسية التي يعتمد عليها محرك الجدولة.</p>
        </div>
        <div className="page-header-actions">
          <Button variant="secondary" icon="archive" onClick={() => void useAppStore.getState().createBackup()}>
            نسخة احتياطية
          </Button>
          <Button icon="plus" onClick={addNew}>
            إضافة {tabLabel === 'الشعب' ? 'شعبة' : tabLabel === 'المعلمون' ? 'معلماً' : tabLabel === 'المواد' ? 'مادة' : 'قاعة'}
          </Button>
        </div>
      </div>

      <div className="stat-strip">
        <span className="stat-item"><Icon name="graduation" size={15} /> <strong>{latn(project.classes.length)}</strong> شعبة</span>
        <span className="stat-item"><Icon name="users" size={15} /> <strong>{latn(project.teachers.length)}</strong> معلماً</span>
        <span className="stat-item"><Icon name="book" size={15} /> <strong>{latn(project.subjects.length)}</strong> مادة</span>
        <span className="stat-item"><Icon name="door" size={15} /> <strong>{latn(project.classrooms.length)}</strong> قاعة</span>
        <span className="stat-item"><Icon name="layers" size={15} /> <strong>{latn(totalSessions)}</strong> حصة أسبوعياً</span>
      </div>

      <div className="table-toolbar">
        <Tabs
          tabs={TABS.map((item) => ({
            ...item,
            count:
              item.key === 'classes'
                ? project.classes.length
                : item.key === 'teachers'
                  ? project.teachers.length
                  : item.key === 'subjects'
                    ? project.subjects.length
                    : project.classrooms.length
          }))}
          value={tab}
          onChange={(key) => setTab(key as TabKey)}
        />
        <div className="table-toolbar-end">
          <SearchInput value={search} onChange={setSearch} placeholder={`بحث في ${tabLabel}…`} />
        </div>
      </div>

      {tab === 'classes' ? (
        <div className="data-grid">
          {(filtered as SchoolClass[]).map((cls, index) => {
            const classLessons = project.lessons.filter((l) => l.classId === cls.id);
            const sessions = classLessons.reduce((sum, l) => sum + l.periodsPerWeek, 0);
            return (
              <div className="entity-card" key={cls.id} style={{ animationDelay: `${index * 35}ms` }}>
                <div className="entity-card-head">
                  <Avatar name={cls.name} color="#0f766e" size={38} />
                  <div className="entity-card-title">
                    <strong>{cls.name}</strong>
                    <small>{cls.grade} · {latn(cls.students)} طالباً</small>
                  </div>
                  <div className="entity-card-actions">
                    <button className="icon-btn" onClick={() => setEditor({ type: 'class', item: cls })} title="تعديل">
                      <Icon name="edit" size={16} />
                    </button>
                    <button className="icon-btn is-danger" onClick={() => deleteClass(cls)} title="حذف">
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                </div>
                <div className="entity-tags">
                  <span className="mini-tag">
                    قاعة: {project.classrooms.find((r) => r.id === cls.homeRoomId)?.name ?? 'غير محددة'}
                  </span>
                  <span className="mini-tag">
                    مربي: {project.teachers.find((t) => t.id === cls.classTeacherId)?.short ?? 'غير محدد'}
                  </span>
                  {cls.groups.map((group) => (
                    <span className="mini-tag" key={group.id}>{group.name}</span>
                  ))}
                </div>
                <div className="entity-metrics">
                  <span><strong>{latn(classLessons.length)}</strong> حصة منهج</span>
                  <span><strong>{latn(sessions)}</strong> فترة أسبوعياً</span>
                  <span>الحد اليومي <strong>{latn(cls.maxLessonsDay ?? project.settings.defaultMaxLessonsPerDay)}</strong></span>
                </div>
              </div>
            );
          })}
          {!filtered.length ? <EmptyState icon="graduation" title="لا توجد شعب" action={<Button size="sm" icon="plus" onClick={addNew}>إضافة شعبة</Button>} /> : null}
        </div>
      ) : null}

      {tab === 'teachers' ? (
        <div className="data-grid">
          {(filtered as Teacher[]).map((teacher, index) => {
            const teacherLessons = project.lessons.filter((l) => l.teacherId === teacher.id);
            const periods = teacherLessons.reduce((sum, l) => sum + l.periodsPerWeek, 0);
            return (
              <div className="entity-card" key={teacher.id} style={{ animationDelay: `${index * 30}ms`, ['--entity-tone' as string]: teacher.color }}>
                <div className="entity-card-head">
                  <Avatar name={teacher.name} color={teacher.color} size={38} />
                  <div className="entity-card-title">
                    <strong>{teacher.name}</strong>
                    <small>{teacher.subjectIds.map((id) => project.subjects.find((s) => s.id === id)?.short).filter(Boolean).join(' · ') || 'لم تُسند مواد'}</small>
                  </div>
                  <div className="entity-card-actions">
                    <button className="icon-btn" onClick={() => setEditor({ type: 'teacher', item: teacher })} title="تعديل">
                      <Icon name="edit" size={16} />
                    </button>
                    <button className="icon-btn is-danger" onClick={() => deleteTeacher(teacher)} title="حذف">
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                </div>
                <div className="entity-tags">
                  {teacher.constraints.maxDays != null ? <span className="mini-tag">أيام محدودة: {latn(teacher.constraints.maxDays)}</span> : null}
                  {teacher.constraints.maxConsecutive != null ? <span className="mini-tag">متتالية: {latn(teacher.constraints.maxConsecutive)}</span> : null}
                  {teacher.constraints.avoidFirst ? <span className="mini-tag">لا أولى</span> : null}
                  {teacher.blockedSlots.length ? <span className="mini-tag">أوقات عدم توفر: {latn(teacher.blockedSlots.length)}</span> : null}
                </div>
                <div className="entity-metrics">
                  <span><strong>{latn(teacherLessons.length)}</strong> حصة منهج</span>
                  <span><strong>{latn(periods)}</strong> فترة أسبوعياً</span>
                  <span>نصاب <strong>{latn(teacher.subjectIds.length)}</strong> مواد</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {tab === 'subjects' ? (
        <div className="data-grid">
          {(filtered as Subject[]).map((subject, index) => {
            const sessions = project.lessons
              .filter((l) => l.subjectId === subject.id)
              .reduce((sum, l) => sum + l.periodsPerWeek, 0);
            return (
              <div className="entity-card" key={subject.id} style={{ animationDelay: `${index * 30}ms`, ['--entity-tone' as string]: subject.color }}>
                <div className="entity-card-head">
                  <span className="avatar" style={{ width: 38, height: 38, background: `${subject.color}1c`, color: subject.color, borderColor: `${subject.color}44`, fontSize: 12 }}>
                    {subject.short.slice(0, 2)}
                  </span>
                  <div className="entity-card-title">
                    <strong>{subject.name}</strong>
                    <small>{subject.roomType ?? 'قاعة عادية'} · {subject.maxPerDay} كحد أقصى يومياً</small>
                  </div>
                  <div className="entity-card-actions">
                    <button className="icon-btn" onClick={() => setEditor({ type: 'subject', item: subject })} title="تعديل">
                      <Icon name="edit" size={16} />
                    </button>
                    <button className="icon-btn is-danger" onClick={() => deleteSubject(subject)} title="حذف">
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                </div>
                <div className="entity-tags">
                  <span className="mini-tag">
                    {subject.difficulty === 3 ? 'صعبة' : subject.difficulty === 2 ? 'متوسطة' : 'سهلة'}
                  </span>
                  {subject.preferredRoomIds.length ? (
                    <span className="mini-tag">{latn(subject.preferredRoomIds.length)} قاعات مفضلة</span>
                  ) : null}
                </div>
                <div className="entity-metrics">
                  <span><strong>{latn(sessions)}</strong> فترة / أسبوع</span>
                  <span><strong>{latn(project.lessons.filter((l) => l.subjectId === subject.id).length)}</strong> حصة منهج</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {tab === 'rooms' ? (
        <div className="data-grid">
          {(filtered as Classroom[]).map((room, index) => {
            const used = project.placements.filter((p) => p.roomId === room.id).length;
            return (
              <div className="entity-card" key={room.id} style={{ animationDelay: `${index * 30}ms` }}>
                <div className="entity-card-head">
                  <span className="avatar" style={{ width: 38, height: 38, background: 'var(--gold-ghost)', color: 'var(--gold)', borderColor: 'transparent' }}>
                    <Icon name="door" size={17} />
                  </span>
                  <div className="entity-card-title">
                    <strong>{room.name}</strong>
                    <small>{room.type} · {room.building}</small>
                  </div>
                  <div className="entity-card-actions">
                    <button className="icon-btn" onClick={() => setEditor({ type: 'room', item: room })} title="تعديل">
                      <Icon name="edit" size={16} />
                    </button>
                    <button className="icon-btn is-danger" onClick={() => deleteRoom(room)} title="حذف">
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                </div>
                <div className="entity-tags">
                  <span className="mini-tag">سعة {latn(room.capacity)}</span>
                  {room.blockedSlots.length ? <span className="mini-tag">محجوزة جزئياً</span> : null}
                </div>
                <div className="entity-metrics">
                  <span><strong>{latn(used)}</strong> حصة مجدولة</span>
                  <span>الاستخدام <strong>{latn(Math.round((used / Math.max(1, project.settings.activeDays.length * project.settings.periods.length)) * 100))}٪</strong></span>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {filtered.length > 0 && query ? (
        <span className="muted small">عرض {latn(filtered.length)} نتيجة للبحث «{query}»</span>
      ) : null}

      <SubjectEditor
        editor={editor?.type === 'subject' ? editor : null}
        project={project}
        onClose={() => setEditor(null)}
        onSave={saveSubject}
      />
      <RoomEditor
        editor={editor?.type === 'room' ? editor : null}
        onClose={() => setEditor(null)}
        onSave={saveRoom}
      />
      <TeacherEditor
        editor={editor?.type === 'teacher' ? editor : null}
        project={project}
        onClose={() => setEditor(null)}
        onSave={saveTeacher}
      />
      <ClassEditor
        editor={editor?.type === 'class' ? editor : null}
        project={project}
        onClose={() => setEditor(null)}
        onSave={saveClass}
      />

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => confirm?.action()}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.confirmLabel}
        danger
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Subject editor                                                      */
/* ------------------------------------------------------------------ */

function SubjectEditor({
  editor,
  project,
  onClose,
  onSave
}: {
  editor: { type: 'subject'; item: Subject | null } | null;
  project: Project;
  onClose: () => void;
  onSave: (subject: Subject) => void;
}) {
  const initial: Subject = editor?.item ?? {
    id: makeId('sub'),
    name: '',
    short: '',
    color: colorForIndex(project?.subjects.length ?? 0, SUBJECT_COLORS),
    difficulty: 1,
    maxPerDay: 2,
    roomType: null,
    preferredRoomIds: [],
    notes: ''
  };
  const [draft, setDraft] = useState<Subject>(initial);
  React.useEffect(() => {
    if (editor) setDraft(editor.item ?? { ...initial, id: makeId('sub'), color: colorForIndex(project?.subjects.length ?? 0, SUBJECT_COLORS) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  if (!editor) return null;
  const patch = (value: Partial<Subject>) => setDraft((current) => ({ ...current, ...value }));
  const valid = draft.name.trim().length > 0 && draft.short.trim().length > 0;

  return (
    <Modal
      open
      onClose={onClose}
      title={editor.item ? 'تعديل المادة' : 'إضافة مادة'}
      icon="book"
      width={620}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>إلغاء</Button>
          <Button icon="check" disabled={!valid} onClick={() => onSave({ ...draft, name: draft.name.trim(), short: draft.short.trim() })}>
            حفظ المادة
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="اسم المادة">
          <TextInput value={draft.name} onChange={(e) => patch({ name: e.target.value })} placeholder="مثال: الرياضيات" />
        </Field>
        <Field label="الاسم المختصر" hint="يظهر داخل خلايا الجدول">
          <TextInput value={draft.short} onChange={(e) => patch({ short: e.target.value })} placeholder="رياضيات" />
        </Field>
        <Field label="مستوى الصعوبة" hint="يُستخدم لتفضيل الفترات الصباحية للمواد الصعبة">
          <Select value={draft.difficulty} onChange={(e) => patch({ difficulty: Number(e.target.value) as 1 | 2 | 3 })}>
            <option value={1}>سهلة</option>
            <option value={2}>متوسطة</option>
            <option value={3}>صعبة</option>
          </Select>
        </Field>
        <Field label="الحد الأقصى في اليوم">
          <NumberInput value={draft.maxPerDay} min={1} max={8} onChange={(value) => patch({ maxPerDay: value ?? 1 })} suffix="حصة" />
        </Field>
        <Field label="نوع القاعة المطلوب">
          <Select value={draft.roomType ?? ''} onChange={(e) => patch({ roomType: (e.target.value || null) as Subject['roomType'] })}>
            <option value="">بدون تخصيص</option>
            {ROOM_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
          </Select>
        </Field>
        <Field label="اللون">
          <div className="color-picker">
            {SUBJECT_COLORS.slice(0, 8).map((color) => (
              <button key={color} type="button" className={`color-swatch ${draft.color === color ? 'is-active' : ''}`} style={{ background: color }} onClick={() => patch({ color })} aria-label={color} />
            ))}
            <input className="color-input" type="color" value={draft.color} onChange={(e) => patch({ color: e.target.value })} aria-label="لون مخصص" />
          </div>
        </Field>
        <Field label="قاعات مفضلة" className="span-all" hint="عند تركها فارغة يستخدم المحرك قاعة الشعبة أو قاعة من نوع المادة">
          <div className="check-grid">
            {project?.classrooms.map((room) => (
              <label className="check-item" key={room.id}>
                <input
                  type="checkbox"
                  checked={draft.preferredRoomIds.includes(room.id)}
                  onChange={(e) =>
                    patch({
                      preferredRoomIds: e.target.checked
                        ? [...draft.preferredRoomIds, room.id]
                        : draft.preferredRoomIds.filter((id) => id !== room.id)
                    })
                  }
                />
                {room.name}
              </label>
            ))}
          </div>
        </Field>
        <Field label="ملاحظات" className="span-all">
          <textarea className="input" value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} placeholder="ملاحظات اختيارية عن المادة" />
        </Field>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Room editor                                                         */
/* ------------------------------------------------------------------ */

function RoomEditor({
  editor,
  onClose,
  onSave
}: {
  editor: { type: 'room'; item: Classroom | null } | null;
  onClose: () => void;
  onSave: (room: Classroom) => void;
}) {
  const [draft, setDraft] = useState<Classroom>(
    editor?.item ?? {
      id: makeId('room'),
      name: '',
      short: '',
      capacity: 30,
      type: 'عادي',
      building: 'المبنى الرئيسي',
      blockedSlots: []
    }
  );
  React.useEffect(() => {
    if (editor) {
      setDraft(
        editor.item ?? {
          id: makeId('room'),
          name: '',
          short: '',
          capacity: 30,
          type: 'عادي',
          building: 'المبنى الرئيسي',
          blockedSlots: []
        }
      );
    }
  }, [editor]);

  if (!editor) return null;
  const patch = (value: Partial<Classroom>) => setDraft((current) => ({ ...current, ...value }));
  const valid = draft.name.trim().length > 0;

  return (
    <Modal
      open
      onClose={onClose}
      title={editor.item ? 'تعديل القاعة' : 'إضافة قاعة'}
      icon="door"
      width={560}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>إلغاء</Button>
          <Button icon="check" disabled={!valid} onClick={() => onSave({ ...draft, name: draft.name.trim(), short: (draft.short || draft.name).trim() })}>
            حفظ القاعة
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="اسم القاعة">
          <TextInput value={draft.name} onChange={(e) => patch({ name: e.target.value })} placeholder="مثال: مختبر العلوم" />
        </Field>
        <Field label="الاسم المختصر">
          <TextInput value={draft.short} onChange={(e) => patch({ short: e.target.value })} placeholder="مختبر" />
        </Field>
        <Field label="السعة">
          <NumberInput value={draft.capacity} min={1} max={500} onChange={(value) => patch({ capacity: value ?? 1 })} suffix="طالب" />
        </Field>
        <Field label="نوع القاعة">
          <Select value={draft.type} onChange={(e) => patch({ type: e.target.value as Classroom['type'] })}>
            {ROOM_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
          </Select>
        </Field>
        <Field label="المبنى" className="span-all">
          <TextInput value={draft.building} onChange={(e) => patch({ building: e.target.value })} placeholder="المبنى الرئيسي" />
        </Field>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Teacher editor                                                      */
/* ------------------------------------------------------------------ */

function TeacherEditor({
  editor,
  project,
  onClose,
  onSave
}: {
  editor: { type: 'teacher'; item: Teacher | null } | null;
  project: Project;
  onClose: () => void;
  onSave: (teacher: Teacher) => void;
}) {
  const build = (): Teacher =>
    editor?.item ?? {
      id: makeId('tea'),
      name: '',
      short: '',
      color: colorForIndex(project?.teachers.length ?? 0, TEACHER_COLORS),
      subjectIds: [],
      constraints: {
        maxWindowsWeek: null,
        maxWindowsDay: null,
        maxDays: null,
        maxConsecutive: null,
        minLessonsDay: null,
        maxLessonsDay: null,
        avoidFirst: false,
        avoidLast: false
      },
      blockedSlots: [],
      notes: ''
    };
  const [draft, setDraft] = useState<Teacher>(build());
  React.useEffect(() => {
    if (editor) setDraft(build());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  if (!editor) return null;
  const patch = (value: Partial<Teacher>) => setDraft((current) => ({ ...current, ...value }));
  const valid = draft.name.trim().length > 0;

  return (
    <Modal
      open
      onClose={onClose}
      title={editor.item ? 'تعديل المعلم' : 'إضافة معلم'}
      icon="user"
      width={620}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>إلغاء</Button>
          <Button icon="check" disabled={!valid} onClick={() => onSave({ ...draft, name: draft.name.trim(), short: (draft.short || draft.name.replace('أ. ', '')).trim() })}>
            حفظ المعلم
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="اسم المعلم">
          <TextInput value={draft.name} onChange={(e) => patch({ name: e.target.value })} placeholder="أ. محمد العتيبي" />
        </Field>
        <Field label="الاسم المختصر" hint="يظهر في خلايا الجدول">
          <TextInput value={draft.short} onChange={(e) => patch({ short: e.target.value })} placeholder="العتيبي" />
        </Field>
        <Field label="اللون" className="span-2">
          <div className="color-picker">
            {TEACHER_COLORS.map((color) => (
              <button key={color} type="button" className={`color-swatch ${draft.color === color ? 'is-active' : ''}`} style={{ background: color }} onClick={() => patch({ color })} aria-label={color} />
            ))}
            <input className="color-input" type="color" value={draft.color} onChange={(e) => patch({ color: e.target.value })} aria-label="لون مخصص" />
          </div>
        </Field>
        <Field label="المواد التي يدرّسها" className="span-all" hint="يُنبّه النظام إذا أسندت له حصة خارج مواده">
          <div className="check-grid">
            {project?.subjects.map((subject) => (
              <label className="check-item" key={subject.id}>
                <input
                  type="checkbox"
                  checked={draft.subjectIds.includes(subject.id)}
                  onChange={(e) =>
                    patch({
                      subjectIds: e.target.checked
                        ? [...draft.subjectIds, subject.id]
                        : draft.subjectIds.filter((id) => id !== subject.id)
                    })
                  }
                />
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <i style={{ width: 6, height: 6, borderRadius: 2, background: subject.color }} />
                  {subject.name}
                </span>
              </label>
            ))}
          </div>
        </Field>
        <Field label="ملاحظات" className="span-all">
          <textarea className="input" value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} placeholder="ملاحظات اختيارية" />
        </Field>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Class editor                                                        */
/* ------------------------------------------------------------------ */

function ClassEditor({
  editor,
  project,
  onClose,
  onSave
}: {
  editor: { type: 'class'; item: SchoolClass | null } | null;
  project: Project;
  onClose: () => void;
  onSave: (cls: SchoolClass) => void;
}) {
  const build = (): SchoolClass =>
    editor?.item ?? {
      id: makeId('cls'),
      name: '',
      short: '',
      grade: '',
      students: 25,
      homeRoomId: project?.classrooms[0]?.id ?? null,
      classTeacherId: null,
      groups: [],
      blockedSlots: [],
      maxLessonsDay: null
    };
  const [draft, setDraft] = useState<SchoolClass>(build());
  React.useEffect(() => {
    if (editor) setDraft(build());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  if (!editor) return null;
  const patch = (value: Partial<SchoolClass>) => setDraft((current) => ({ ...current, ...value }));
  const valid = draft.name.trim().length > 0;

  return (
    <Modal
      open
      onClose={onClose}
      title={editor.item ? 'تعديل الشعبة' : 'إضافة شعبة'}
      icon="graduation"
      width={640}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>إلغاء</Button>
          <Button icon="check" disabled={!valid} onClick={() => onSave({ ...draft, name: draft.name.trim(), short: (draft.short || draft.name).trim() })}>
            حفظ الشعبة
          </Button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="اسم الشعبة">
          <TextInput value={draft.name} onChange={(e) => patch({ name: e.target.value })} placeholder="مثال: سابع / أ" />
        </Field>
        <Field label="الاسم المختصر">
          <TextInput value={draft.short} onChange={(e) => patch({ short: e.target.value })} placeholder="سابع-أ" />
        </Field>
        <Field label="الصف">
          <TextInput value={draft.grade} onChange={(e) => patch({ grade: e.target.value })} placeholder="الصف السابع" />
        </Field>
        <Field label="عدد الطلاب">
          <NumberInput value={draft.students} min={1} max={200} onChange={(value) => patch({ students: value ?? 1 })} suffix="طالب" />
        </Field>
        <Field label="القاعة الأساسية">
          <Select value={draft.homeRoomId ?? ''} onChange={(e) => patch({ homeRoomId: e.target.value || null })}>
            <option value="">بدون قاعة</option>
            {project?.classrooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
          </Select>
        </Field>
        <Field label="مربي الشعبة">
          <Select value={draft.classTeacherId ?? ''} onChange={(e) => patch({ classTeacherId: e.target.value || null })}>
            <option value="">بدون مربي</option>
            {project?.teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)}
          </Select>
        </Field>
        <Field label="الحد الأقصى للحصص اليومية" hint="اتركه فارغاً لاستخدام الافتراضي">
          <NumberInput value={draft.maxLessonsDay} min={1} max={12} placeholder="افتراضي" onChange={(value) => patch({ maxLessonsDay: value })} suffix="حصة" />
        </Field>
        <Field label="المجموعات" className="span-all" hint="تُستخدم لتقسيم الشعبة إلى مجموعات في بعض الحصص">
          <div className="group-list">
            {draft.groups.map((group, index) => (
              <div className="group-row" key={group.id}>
                <Icon name="layers" size={14} />
                <input
                  className="input"
                  style={{ height: 32 }}
                  value={group.name}
                  onChange={(e) => {
                    const groups = draft.groups.slice();
                    groups[index] = { ...group, name: e.target.value };
                    patch({ groups });
                  }}
                  placeholder="اسم المجموعة"
                />
                <button className="icon-btn is-danger" onClick={() => patch({ groups: draft.groups.filter((g) => g.id !== group.id) })} title="حذف المجموعة">
                  <Icon name="trash" size={14} />
                </button>
              </div>
            ))}
            <Button
              size="sm"
              variant="secondary"
              icon="plus"
              onClick={() => patch({ groups: [...draft.groups, { id: makeId('grp'), name: `المجموعة ${String.fromCharCode(65 + draft.groups.length)}` }] })}
            >
              إضافة مجموعة
            </Button>
          </div>
        </Field>
      </div>
    </Modal>
  );
}
