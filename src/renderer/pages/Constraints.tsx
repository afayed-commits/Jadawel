import React, { useMemo, useState } from 'react';
import type { ID, Project, Relation, RelationType, Subject, Teacher } from '@core/types';
import { WEEK_DAYS } from '@core/types';
import { makeId } from '@core/defaults';
import { useAppStore } from '../store/useAppStore';
import { Icon } from '../components/Icon';
import {
  Avatar,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  Modal,
  NumberInput,
  Select,
  TextInput,
  Toggle,
  Tabs
} from '../components/ui';
import { latn } from '../lib/format';

type TabKey = 'teachers' | 'relations' | 'timeoff' | 'engine';

const RELATION_LABELS: Record<RelationType, string> = {
  notSameDay: 'ليستا في اليوم نفسه',
  notConsecutive: 'غير متتاليتين',
  mustFollow: 'تتبع إحداهما الأخرى'
};

const WEIGHTS: { key: keyof Project['settings']['weights']; label: string; hint: string }[] = [
  { key: 'teacherGap', label: 'فراغات المعلمين', hint: 'تقليل الفراغات في يوم المعلم' },
  { key: 'classGap', label: 'فراغات الشعب', hint: 'منع الفراغات داخل يوم الشعبة' },
  { key: 'spread', label: 'توزيع المادة', hint: 'توزيع حصص المادة على أيام مختلفة' },
  { key: 'consecutive', label: 'الحصص المتتالية', hint: 'تجنّب سلاسل طويلة متصلة' },
  { key: 'roomPreference', label: 'تفضيل القاعات', hint: 'استخدام القاعات المفضلة للمادة' },
  { key: 'dailyBalance', label: 'توازن الأيام', hint: 'توزيع الحصص بالتساوي على الأيام' }
];

export function ConstraintsPage() {
  const project = useAppStore((state) => state.project)!;
  const mutate = useAppStore((state) => state.mutate);
  const toast = useAppStore((state) => state.toast);
  const generate = useAppStore((state) => state.generate);
  const [tab, setTab] = useState<TabKey>('teachers');
  const [teacherId, setTeacherId] = useState<ID>(project.teachers[0]?.id ?? '');
  const [relationEditor, setRelationEditor] = useState<{ item: Relation | null } | null>(null);
  const [confirmRelation, setConfirmRelation] = useState<Relation | null>(null);
  const [resetOpen, setResetOpen] = useState(false);

  const currentTeacher = project.teachers.find((t) => t.id === teacherId) ?? project.teachers[0];

  const patchTeacher = (recipe: (teacher: Teacher) => void) => {
    if (!currentTeacher) return;
    mutate((draft) => {
      const teacher = draft.teachers.find((t) => t.id === currentTeacher.id);
      if (teacher) recipe(teacher);
    });
  };

  const patchSettings = (recipe: (settings: Project['settings']) => void) => {
    mutate((draft) => recipe(draft.settings));
  };

  return (
    <div className="page constraints-page">
      <div className="page-header">
        <div>
          <span className="eyebrow">القيود والعلاقات</span>
          <h1>اضبط قواعد الجدولة</h1>
          <p>القيود الصارمة لا يمكن للمحرك خرقها، أما الأوزان فتوجّهه نحو جدول أكثر توازناً.</p>
        </div>
        <div className="page-header-actions">
          <Button variant="secondary" icon="refresh" onClick={() => setResetOpen(true)}>
            إعادة القيود للافتراضي
          </Button>
          <Button icon="sparkles" onClick={() => void generate({ quality: 'thorough' })}>
            توليد بالقيود الحالية
          </Button>
        </div>
      </div>

      <Tabs
        tabs={[
          { key: 'teachers', label: 'قيود المعلمين', icon: 'user' },
          { key: 'relations', label: 'علاقات المواد', icon: 'layers', count: project.relations.length },
          { key: 'timeoff', label: 'أوقات عدم التوفر', icon: 'clock' },
          { key: 'engine', label: 'إعدادات المحرك', icon: 'sliders' }
        ]}
        value={tab}
        onChange={(key) => setTab(key as TabKey)}
      />

      {tab === 'teachers' && currentTeacher ? (
        <div className="split-panel">
          <Card padded={false} style={{ overflow: 'hidden' } as React.CSSProperties}>
            <div className="section-head" style={{ padding: '13px 14px 8px', marginBottom: 0 }}>
              <div className="section-head-text">
                <span className="section-icon"><Icon name="users" size={18} /></span>
                <div>
                  <h2>المعلمون</h2>
                  <p>{latn(project.teachers.length)} معلماً</p>
                </div>
              </div>
            </div>
            <div className="entity-list">
              {project.teachers.map((teacher) => {
                const count = project.lessons
                  .filter((l) => l.teacherId === teacher.id)
                  .reduce((sum, l) => sum + l.periodsPerWeek, 0);
                return (
                  <button
                    key={teacher.id}
                    className={`entity-item ${teacher.id === currentTeacher.id ? 'is-active' : ''}`}
                    onClick={() => setTeacherId(teacher.id)}
                  >
                    <Avatar name={teacher.name} color={teacher.color} size={30} />
                    <span>{teacher.name}</span>
                    <small>{latn(count)}</small>
                  </button>
                );
              })}
            </div>
          </Card>

          <div className="dash-side">
            <Card>
              <div className="row-between" style={{ marginBottom: 14 }}>
                <div className="row">
                  <Avatar name={currentTeacher.name} color={currentTeacher.color} size={44} />
                  <div>
                    <h2 style={{ fontSize: 16 }}>{currentTeacher.name}</h2>
                    <span className="muted small">
                      {currentTeacher.subjectIds.map((id) => project.subjects.find((s) => s.id === id)?.name).filter(Boolean).join(' · ') || 'لم تُسند مواد'}
                    </span>
                  </div>
                </div>
                <Badge tone="info">{latn(project.lessons.filter((l) => l.teacherId === currentTeacher.id).reduce((sum, l) => sum + l.periodsPerWeek, 0))} حصة</Badge>
              </div>

              <div className="constraint-form">
                <div className="constraint-grid">
                  <Field label="أقصى عدد أيام التدريس" hint="اتركه فارغاً بلا حد">
                    <NumberInput
                      value={currentTeacher.constraints.maxDays}
                      min={1}
                      max={7}
                      placeholder="بلا حد"
                      onChange={(value) => patchTeacher((t) => { t.constraints.maxDays = value; })}
                      suffix="يوم"
                    />
                  </Field>
                  <Field label="أقصى حصص في اليوم">
                    <NumberInput
                      value={currentTeacher.constraints.maxLessonsDay}
                      min={1}
                      max={14}
                      placeholder="بلا حد"
                      onChange={(value) => patchTeacher((t) => { t.constraints.maxLessonsDay = value; })}
                      suffix="حصة"
                    />
                  </Field>
                  <Field label="أدنى حصص في اليوم">
                    <NumberInput
                      value={currentTeacher.constraints.minLessonsDay}
                      min={1}
                      max={14}
                      placeholder="بلا حد"
                      onChange={(value) => patchTeacher((t) => { t.constraints.minLessonsDay = value; })}
                      suffix="حصة"
                    />
                  </Field>
                  <Field label="أقصى حصص متتالية">
                    <NumberInput
                      value={currentTeacher.constraints.maxConsecutive}
                      min={1}
                      max={14}
                      placeholder="افتراضي"
                      onChange={(value) => patchTeacher((t) => { t.constraints.maxConsecutive = value; })}
                      suffix="حصة"
                    />
                  </Field>
                  <Field label="أقصى فراغات أسبوعياً">
                    <NumberInput
                      value={currentTeacher.constraints.maxWindowsWeek}
                      min={0}
                      max={40}
                      placeholder="بلا حد"
                      onChange={(value) => patchTeacher((t) => { t.constraints.maxWindowsWeek = value; })}
                      suffix="فراغ"
                    />
                  </Field>
                  <Field label="أقصى فراغات في اليوم">
                    <NumberInput
                      value={currentTeacher.constraints.maxWindowsDay}
                      min={0}
                      max={12}
                      placeholder="بلا حد"
                      onChange={(value) => patchTeacher((t) => { t.constraints.maxWindowsDay = value; })}
                      suffix="فراغ"
                    />
                  </Field>
                </div>

                <div className="constraint-toggles">
                  <Toggle
                    checked={currentTeacher.constraints.avoidFirst}
                    onChange={(value) => patchTeacher((t) => { t.constraints.avoidFirst = value; })}
                    label="تجنّب الحصة الأولى"
                    hint="يفضّل المحرك عدم جدولة المعلم في أول فترة"
                  />
                  <Toggle
                    checked={currentTeacher.constraints.avoidLast}
                    onChange={(value) => patchTeacher((t) => { t.constraints.avoidLast = value; })}
                    label="تجنّب الحصة الأخيرة"
                    hint="يفضّل المحرك عدم جدولة المعلم في آخر فترة"
                  />
                </div>

                <div className="info-banner">
                  <Icon name="info" size={16} />
                  <span>
                    هذه القيود تُطبّق أثناء توليد الجدول وتحسينه، وتظهر أي مخالفات في صفحة التحليل. الحدود
                    المتتالية واليومية صارمة، أما تفضيل أول/آخر اليوم فمرن ويُحسب ضمن جودة التوزيع.
                  </span>
                </div>
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === 'relations' ? (
        <>
          <div className="row-between">
            <div className="row">
              <span className="badge badge-info">{latn(project.relations.filter((r) => r.hard && r.enabled).length)} صلبة</span>
              <span className="badge badge-warning">{latn(project.relations.filter((r) => !r.hard && r.enabled).length)} مرنة</span>
              <span className="muted small">العلاقات الصلبة يمنعها المحرك، والمرنة تُحسّن فقط.</span>
            </div>
            <Button icon="plus" onClick={() => setRelationEditor({ item: null })}>إضافة علاقة</Button>
          </div>

          <div className="grid-2">
            {project.relations.map((relation) => {
              const subjectA = project.subjects.find((s) => s.id === relation.subjectAId);
              const subjectB = project.subjects.find((s) => s.id === relation.subjectBId);
              const scope = relation.classIds.length
                ? relation.classIds.map((id) => project.classes.find((c) => c.id === id)?.name).filter(Boolean).join('، ')
                : 'جميع الشعب';
              return (
                <div className={`relation-card ${relation.enabled ? '' : 'is-disabled'}`} key={relation.id}>
                  <div className="relation-head">
                    <div className="relation-subjects">
                      <span className="relation-subject">
                        <i style={{ background: subjectA?.color ?? '#0f766e' }} />
                        {subjectA?.name ?? '—'}
                      </span>
                      <span className="relation-arrow"><Icon name="arrowLeft" size={13} /></span>
                      <span className="relation-subject">
                        <i style={{ background: subjectB?.color ?? '#d97706' }} />
                        {subjectB?.name ?? '—'}
                      </span>
                    </div>
                    <div className="relation-actions">
                      <button className="icon-btn" onClick={() => setRelationEditor({ item: relation })} title="تعديل">
                        <Icon name="edit" size={15} />
                      </button>
                      <button className="icon-btn is-danger" onClick={() => setConfirmRelation(relation)} title="حذف">
                        <Icon name="trash" size={15} />
                      </button>
                    </div>
                  </div>
                  <div className="relation-meta">
                    <Badge tone={relation.type === 'notSameDay' ? 'info' : 'neutral'}>{RELATION_LABELS[relation.type]}</Badge>
                    <Badge tone={relation.hard ? 'danger' : 'warning'}>{relation.hard ? 'صلبة' : 'مرنة'}</Badge>
                    <span>{scope}</span>
                  </div>
                  {relation.notes ? <p className="relation-note">{relation.notes}</p> : null}
                  <div className="row-between" style={{ marginTop: 2 }}>
                    <span className="muted" style={{ fontSize: 9.5 }}>
                      {relation.enabled ? 'العلاقة مفعّلة' : 'العلاقة معطّلة'}
                    </span>
                    <Toggle
                      checked={relation.enabled}
                      onChange={(value) =>
                        mutate((draft) => {
                          const target = draft.relations.find((r) => r.id === relation.id);
                          if (target) target.enabled = value;
                        })
                      }
                    />
                  </div>
                </div>
              );
            })}
            {!project.relations.length ? (
              <div className="empty-state">
                <span className="empty-icon"><Icon name="layers" size={26} /></span>
                <h3>لا توجد علاقات بعد</h3>
                <p>أضف علاقة بين مادتين مثل منع اجتماع الرياضيات والعلوم في اليوم نفسه.</p>
                <div className="empty-action">
                  <Button size="sm" icon="plus" onClick={() => setRelationEditor({ item: null })}>إضافة علاقة</Button>
                </div>
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      {tab === 'timeoff' ? <TimeOffPanel project={project} mutate={mutate} toast={toast} /> : null}

      {tab === 'engine' ? (
        <div className="settings-grid">
          <Card>
            <div className="section-head">
              <div className="section-head-text">
                <span className="section-icon"><Icon name="sliders" size={18} /></span>
                <div>
                  <h2>أوزان التحسين</h2>
                  <p>كلما زاد الوزن زادت أهمية هذا المعيار في ترتيب الجدول</p>
                </div>
              </div>
            </div>
            <div>
              {WEIGHTS.map((weight) => (
                <div className="weight-row" key={weight.key}>
                  <label>
                    <strong>{weight.label}</strong>
                    <small>{weight.hint}</small>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={20}
                    step={1}
                    value={project.settings.weights[weight.key]}
                    onChange={(event) =>
                      patchSettings((settings) => {
                        settings.weights[weight.key] = Number(event.target.value);
                      })
                    }
                  />
                  <output>{latn(project.settings.weights[weight.key])}</output>
                </div>
              ))}
            </div>
            <div className="info-banner" style={{ marginTop: 12 }}>
              <Icon name="info" size={15} />
              <span>تُستخدم هذه الأوزان في التوليد والتحسين ولا تمنع الحصص، بل تجعل التوزيع أقرب لتفضيلاتك.</span>
            </div>
          </Card>

          <Card>
            <div className="section-head">
              <div className="section-head-text">
                <span className="section-icon"><Icon name="shield" size={18} /></span>
                <div>
                  <h2>الحدود الافتراضية</h2>
                  <p>تُطبّق على الشعب والمعلمين الذين لم تُحدد لهم حدود خاصة</p>
                </div>
              </div>
            </div>
            <div className="form-grid">
              <Field label="أقصى حصص متتالية للمعلم">
                <NumberInput
                  value={project.settings.defaultMaxConsecutive}
                  min={1}
                  max={14}
                  onChange={(value) => patchSettings((settings) => { settings.defaultMaxConsecutive = value ?? 4; })}
                  suffix="حصة"
                />
              </Field>
              <Field label="أقصى حصص يومية للشعبة">
                <NumberInput
                  value={project.settings.defaultMaxLessonsPerDay}
                  min={1}
                  max={14}
                  onChange={(value) => patchSettings((settings) => { settings.defaultMaxLessonsPerDay = value ?? 7; })}
                  suffix="حصة"
                />
              </Field>
            </div>
            <div style={{ marginTop: 14 }}>
              <Toggle
                checked={project.settings.autoBackup}
                onChange={(value) => patchSettings((settings) => { settings.autoBackup = value; })}
                label="نسخة احتياطية تلقائية قبل التوليد"
                hint="يُحفظ وضع الجدول السابق قبل أي عملية توليد كبيرة"
              />
            </div>
            <div className="info-banner is-warning" style={{ marginTop: 12 }}>
              <Icon name="alert" size={15} />
              <span>إذا تعذّر توزيع بعض الحصص، جرّب تخفيف القيود أو زيادة عدد القاعات أو تقليل الحصص الأسبوعية.</span>
            </div>
          </Card>
        </div>
      ) : null}

      <RelationEditor
        editor={relationEditor}
        project={project}
        onClose={() => setRelationEditor(null)}
        onSave={(relation) => {
          mutate((draft) => {
            const index = draft.relations.findIndex((r) => r.id === relation.id);
            if (index >= 0) draft.relations[index] = relation;
            else draft.relations.push(relation);
          });
          toast('تم حفظ العلاقة', 'success', RELATION_LABELS[relation.type]);
          setRelationEditor(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmRelation)}
        onClose={() => setConfirmRelation(null)}
        onConfirm={() => {
          if (!confirmRelation) return;
          mutate((draft) => {
            draft.relations = draft.relations.filter((r) => r.id !== confirmRelation.id);
          });
          toast('تم حذف العلاقة', 'info');
        }}
        title="حذف العلاقة"
        message="سيتم حذف هذه العلاقة من قواعد الجدولة. لن تتأثر الحصص الحالية إلا عند إعادة التوليد أو التحليل."
        confirmLabel="حذف"
        danger
      />

      <ConfirmDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={() => {
          mutate((draft) => {
            draft.teachers = draft.teachers.map((teacher) => ({
              ...teacher,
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
              blockedSlots: []
            }));
            draft.settings.weights = {
              teacherGap: 6,
              classGap: 9,
              spread: 5,
              consecutive: 3,
              roomPreference: 2,
              dailyBalance: 3
            };
            draft.settings.defaultMaxConsecutive = 4;
            draft.settings.defaultMaxLessonsPerDay = 7;
          });
          toast('تمت إعادة القيود الافتراضية', 'success');
        }}
        title="إعادة القيود للافتراضي"
        message="سيتم مسح القيود الخاصة بجميع المعلمين وأوقات عدم التوفر وإعادة أوزان المحرك للقيم الافتراضية. لن يتأثر الجدول الحالي حتى تعيد توليده."
        confirmLabel="إعادة الضبط"
        danger
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Relation editor                                                     */
/* ------------------------------------------------------------------ */

function RelationEditor({
  editor,
  project,
  onClose,
  onSave
}: {
  editor: { item: Relation | null } | null;
  project: Project;
  onClose: () => void;
  onSave: (relation: Relation) => void;
}) {
  const build = (): Relation =>
    editor?.item ?? {
      id: makeId('rel'),
      subjectAId: project.subjects[0]?.id ?? '',
      subjectBId: project.subjects[1]?.id ?? project.subjects[0]?.id ?? '',
      classIds: [],
      type: 'notSameDay',
      hard: true,
      enabled: true,
      notes: ''
    };
  const [draft, setDraft] = useState<Relation>(build());
  React.useEffect(() => {
    if (editor) setDraft(build());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  if (!editor) return null;
  const patch = (value: Partial<Relation>) => setDraft((current) => ({ ...current, ...value }));
  const valid = draft.subjectAId && draft.subjectBId && draft.subjectAId !== draft.subjectBId;

  return (
    <Modal
      open
      onClose={onClose}
      title={editor.item ? 'تعديل العلاقة' : 'إضافة علاقة بين مادتين'}
      subtitle="تُطبّق العلاقة على الشعبة أو الشعب المحددة فقط"
      icon="layers"
      width={640}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>إلغاء</Button>
          <Button icon="check" disabled={!valid} onClick={() => onSave(draft)}>حفظ العلاقة</Button>
        </>
      }
    >
      <div className="form-grid">
        <Field label="المادة الأولى">
          <Select value={draft.subjectAId} onChange={(e) => patch({ subjectAId: e.target.value })}>
            {project.subjects.map((subject: Subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
          </Select>
        </Field>
        <Field label="المادة الثانية">
          <Select value={draft.subjectBId} onChange={(e) => patch({ subjectBId: e.target.value })}>
            {project.subjects.map((subject: Subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
          </Select>
        </Field>
        <Field label="نوع العلاقة" className="span-all" hint="مثال: منع أن تكون الرياضيات والعلوم في اليوم نفسه أو متتاليتين، أو أن تسبق الأولى الثانية في أيام الأسبوع">
          <Select value={draft.type} onChange={(e) => patch({ type: e.target.value as RelationType })}>
            <option value="notSameDay">ألا تكونا في اليوم نفسه</option>
            <option value="notConsecutive">ألا تكونا متتاليتين</option>
            <option value="mustFollow">أن تسبق الأولى الثانية في أيام الأسبوع</option>
          </Select>
        </Field>
        <Field label="الشعب المستهدفة" className="span-all" hint="اترك الكل فارغاً لتطبيق العلاقة على جميع الشعب">
          <div className="check-grid">
            {project.classes.map((cls) => (
              <label className="check-item" key={cls.id}>
                <input
                  type="checkbox"
                  checked={draft.classIds.includes(cls.id)}
                  onChange={(e) =>
                    patch({
                      classIds: e.target.checked
                        ? [...draft.classIds, cls.id]
                        : draft.classIds.filter((id) => id !== cls.id)
                    })
                  }
                />
                {cls.name}
              </label>
            ))}
          </div>
        </Field>
        <div className="constraint-toggles span-all">
          <Toggle
            checked={draft.hard}
            onChange={(value) => patch({ hard: value })}
            label="علاقة صارمة"
            hint="يمنعها المحرك أثناء التوليد، وتظهر كخطأ إذا خُرقت"
          />
          <Toggle
            checked={draft.enabled}
            onChange={(value) => patch({ enabled: value })}
            label="مفعّلة"
            hint="يمكن تعطيل العلاقة مؤقتاً دون حذفها"
          />
        </div>
        <Field label="ملاحظات" className="span-all">
          <TextInput value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} placeholder="سبب العلاقة أو توجيه إضافي" />
        </Field>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Time off panel                                                      */
/* ------------------------------------------------------------------ */

function TimeOffPanel({
  project,
  mutate,
  toast
}: {
  project: Project;
  mutate: ReturnType<typeof useAppStore.getState>['mutate'];
  toast: ReturnType<typeof useAppStore.getState>['toast'];
}) {
  const [kind, setKind] = useState<'teacher' | 'class' | 'room'>('teacher');
  const entities = useMemo(() => {
    if (kind === 'teacher') return project.teachers.map((t) => ({ id: t.id, name: t.name, blocked: t.blockedSlots }));
    if (kind === 'class') return project.classes.map((c) => ({ id: c.id, name: c.name, blocked: c.blockedSlots }));
    return project.classrooms.map((r) => ({ id: r.id, name: r.name, blocked: r.blockedSlots }));
  }, [kind, project.teachers, project.classes, project.classrooms]);

  const [entityId, setEntityId] = useState<ID>(entities[0]?.id ?? '');
  const current = entities.find((entity) => entity.id === entityId) ?? entities[0];
  const days = project.settings.activeDays;
  const periods = project.settings.periods;

  const occupied = useMemo(() => {
    const set = new Set<string>();
    for (const placement of project.placements) {
      const lesson = project.lessons.find((l) => l.id === placement.lessonId);
      if (!lesson) continue;
      let match = false;
      if (kind === 'teacher') match = lesson.teacherId === current?.id;
      else if (kind === 'class') match = lesson.classId === current?.id;
      else match = placement.roomId === current?.id;
      if (match) set.add(`${placement.day}-${placement.period}`);
    }
    return set;
  }, [project.placements, project.lessons, kind, current?.id]);

  const toggleSlot = (day: number, period: number) => {
    if (!current) return;
    const slot = `${day}-${period}`;
    const blocked = current.blocked.includes(slot);
    mutate((draft) => {
      const list =
        kind === 'teacher'
          ? draft.teachers.find((t) => t.id === current.id)
          : kind === 'class'
            ? draft.classes.find((c) => c.id === current.id)
            : draft.classrooms.find((r) => r.id === current.id);
      if (!list) return;
      list.blockedSlots = blocked
        ? list.blockedSlots.filter((value) => value !== slot)
        : [...list.blockedSlots, slot];
    });
    if (!blocked && occupied.has(slot)) {
      toast('تم حجز وقت فيه حصة', 'warning', 'أعد توليد الجدول أو انقل الحصة لإزالة التعارض الظاهر في التحليل.');
    }
  };

  const clearAll = () => {
    if (!current) return;
    mutate((draft) => {
      const entity =
        kind === 'teacher'
          ? draft.teachers.find((t) => t.id === current.id)
          : kind === 'class'
            ? draft.classes.find((c) => c.id === current.id)
            : draft.classrooms.find((r) => r.id === current.id);
      if (entity) entity.blockedSlots = [];
    });
    toast('تم مسح أوقات عدم التوفر', 'info');
  };

  return (
    <div className="dash-side">
      <Card>
        <div className="section-head">
          <div className="section-head-text">
            <span className="section-icon"><Icon name="clock" size={18} /></span>
            <div>
              <h2>أوقات عدم التوفر</h2>
              <p>انقر على أي خانة لحجبها على المعلم أو الشعبة أو القاعة</p>
            </div>
          </div>
          <div className="section-head-actions">
            <Button size="sm" variant="ghost" icon="refresh" onClick={clearAll}>مسح الكل</Button>
          </div>
        </div>

        <div className="table-toolbar">
          <div className="segmented">
            <button className={kind === 'teacher' ? 'is-active' : ''} onClick={() => { setKind('teacher'); setEntityId(project.teachers[0]?.id ?? ''); }}>
              <Icon name="user" size={14} /> معلم
            </button>
            <button className={kind === 'class' ? 'is-active' : ''} onClick={() => { setKind('class'); setEntityId(project.classes[0]?.id ?? ''); }}>
              <Icon name="graduation" size={14} /> شعبة
            </button>
            <button className={kind === 'room' ? 'is-active' : ''} onClick={() => { setKind('room'); setEntityId(project.classrooms[0]?.id ?? ''); }}>
              <Icon name="door" size={14} /> قاعة
            </button>
          </div>
          <Select value={current?.id ?? ''} onChange={(e) => setEntityId(e.target.value)} style={{ minWidth: 220 }}>
            {entities.map((entity) => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
          </Select>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <div className="timeoff-grid" style={{ gridTemplateColumns: `84px repeat(${days.length}, minmax(80px, 1fr))` }}>
            <div className="timeoff-head">الحصة</div>
            {days.map((day) => <div className="timeoff-head" key={day}>{WEEK_DAYS[day]}</div>)}
            {periods.map((time, period) => (
              <React.Fragment key={period}>
                <div className="timeoff-head" style={{ textAlign: 'center' }}>
                  {latn(period + 1)}
                  <br />
                  <span style={{ fontSize: 8 }}>{time.start}</span>
                </div>
                {days.map((day) => {
                  const slot = `${day}-${period}`;
                  const isBlocked = current?.blocked.includes(slot);
                  const hasLesson = occupied.has(slot);
                  return (
                    <button
                      key={slot}
                      className={`timeoff-slot ${isBlocked ? 'is-blocked' : hasLesson ? 'has-lesson' : ''}`}
                      onClick={() => toggleSlot(day, period)}
                      title={`${WEEK_DAYS[day]} — الحصة ${latn(period + 1)}${hasLesson ? ' · فيها حصة' : ''}`}
                    >
                      {isBlocked ? <Icon name="lock" size={13} /> : hasLesson ? <Icon name="check" size={13} /> : ''}
                    </button>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        </div>

        <div className="tt-legend" style={{ borderTop: '1px solid var(--border)', marginTop: 12, borderRadius: 8 }}>
          <span><i style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }} /> متاح</span>
          <span><i style={{ background: 'var(--primary-ghost)' }} /> حصة مجدولة</span>
          <span><i style={{ background: 'var(--danger-ghost)' }} /> محجوب</span>
        </div>
      </Card>
    </div>
  );
}
