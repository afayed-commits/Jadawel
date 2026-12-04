import React, { useState } from 'react';
import type { Period, Project } from '@core/types';
import { WEEK_DAYS } from '@core/types';
import { createDemoProject, nowISO } from '@core/defaults';
import { useAppStore } from '../store/useAppStore';
import { Icon } from '../components/Icon';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Field,
  SectionHead,
  Tabs,
  TextInput,
  Toggle
} from '../components/ui';
import { formatDateTime, latn, relativeTime } from '../lib/format';

type SettingsTab = 'school' | 'calendar' | 'engine' | 'data' | 'about';

const WEIGHT_ROWS: { key: keyof Project['settings']['weights']; label: string; hint: string }[] = [
  { key: 'teacherGap', label: 'فراغات المعلمين', hint: 'تقليل الفراغات في يوم المعلم' },
  { key: 'classGap', label: 'فراغات الشعب', hint: 'منع الفراغات داخل يوم الشعبة' },
  { key: 'spread', label: 'توزيع المادة', hint: 'توزيع حصص المادة على أيام مختلفة' },
  { key: 'consecutive', label: 'الحصص المتتالية', hint: 'تجنّب سلاسل طويلة متصلة' },
  { key: 'roomPreference', label: 'تفضيل القاعات', hint: 'استخدام القاعات المفضلة للمادة' },
  { key: 'dailyBalance', label: 'توازن الأيام', hint: 'توزيع الحصص بالتساوي على الأيام' }
];

const THEME_OPTIONS: { key: 'light' | 'dark'; label: string; hint: string; icon: 'sun' | 'moon' }[] = [
  { key: 'light', label: 'النهاري', hint: 'ورقي دافئ ومريح للطباعة', icon: 'sun' },
  { key: 'dark', label: 'الليلي', hint: 'عميق ومريح للعين ليلاً', icon: 'moon' }
];

function pad(value: number): string {
  return value.toString().padStart(2, '0');
}

function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time;
  const total = Math.min(23 * 60 + 59, Math.max(0, h * 60 + m + minutes));
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

export function SettingsPage() {
  const project = useAppStore((state) => state.project)!;
  const mutate = useAppStore((state) => state.mutate);
  const toast = useAppStore((state) => state.toast);
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);
  const appInfo = useAppStore((state) => state.appInfo);
  const saveNow = useAppStore((state) => state.saveNow);
  const lastSavedAt = useAppStore((state) => state.lastSavedAt);
  const [tab, setTab] = useState<SettingsTab>('school');
  const [confirm, setConfirm] = useState<'demo' | 'empty' | 'timetable' | null>(null);

  const settings = project.settings;
  const totalSlots = settings.activeDays.length * settings.periods.length;
  const sessions = project.lessons.reduce((sum, lesson) => sum + lesson.periodsPerWeek, 0);

  /* -------------------------------------------------------------- */
  /* Settings mutations                                             */
  /* -------------------------------------------------------------- */

  const patchSettings = (recipe: (draft: Project['settings']) => void) => {
    mutate((draft) => recipe(draft.settings));
  };

  const toggleDay = (day: number) => {
    const active = settings.activeDays.includes(day);
    if (active && settings.activeDays.length <= 1) {
      toast('يجب أن يبقى يوم دراسي واحد على الأقل', 'warning');
      return;
    }
    mutate((draft) => {
      draft.settings.activeDays = active
        ? draft.settings.activeDays.filter((value) => value !== day)
        : [...draft.settings.activeDays, day].sort((a, b) => a - b);
      if (active) {
        draft.placements = draft.placements.filter((placement) => placement.day !== day);
      }
    });
    if (active) {
      toast('أُزيل اليوم', 'info', 'حُذفت حصص هذا اليوم من الجدول الحالي. أعد التوليد لتوزيعها من جديد.');
    }
  };

  const updatePeriod = (index: number, value: Partial<Period>) => {
    patchSettings((draft) => {
      draft.periods[index] = { ...draft.periods[index], ...value };
    });
  };

  const addPeriod = () => {
    patchSettings((draft) => {
      const last = draft.periods[draft.periods.length - 1];
      const start = last ? addMinutes(last.end, 5) : '07:30';
      draft.periods.push({ start, end: addMinutes(start, 45) });
    });
    toast('أُضيفت فترة جديدة', 'success', 'ستحتاج إلى إعادة التوليد أو تحرير الجدول لاستخدامها.');
  };

  const removePeriod = (index: number) => {
    if (settings.periods.length <= 1) {
      toast('يجب أن تبقى فترة واحدة على الأقل', 'warning');
      return;
    }
    mutate((draft) => {
      draft.settings.periods.splice(index, 1);
      draft.settings.breaksAfter = draft.settings.breaksAfter
        .filter((value) => value !== index)
        .map((value) => (value > index ? value - 1 : value));
      draft.placements = draft.placements
        .filter((placement) => placement.period !== index)
        .map((placement) =>
          placement.period > index ? { ...placement, period: placement.period - 1 } : placement
        );
    });
    toast('حُذفت الفترة', 'info', 'حُذفت الحصص الواقعة فيها وأُزيحت الفترات اللاحقة.');
  };

  const toggleBreak = (index: number) => {
    patchSettings((draft) => {
      draft.breaksAfter = draft.breaksAfter.includes(index)
        ? draft.breaksAfter.filter((value) => value !== index)
        : [...draft.breaksAfter, index].sort((a, b) => a - b);
    });
  };

  const updateWeight = (key: keyof Project['settings']['weights'], value: number) => {
    patchSettings((draft) => {
      draft.weights[key] = value;
    });
  };

  /* -------------------------------------------------------------- */
  /* Destructive actions                                            */
  /* -------------------------------------------------------------- */

  const applyDemo = () => {
    mutate((draft) => {
      Object.assign(draft, createDemoProject());
    }, { immediate: true });
    toast('تم تحميل المشروع التجريبي', 'success', 'استُبدلت البيانات الحالية بالبيانات التجريبية الكاملة.');
  };

  const applyEmpty = () => {
    const currentSettings = project.settings;
    mutate((draft) => {
      draft.placements = [];
      draft.lessons = [];
      draft.relations = [];
      draft.teachers = [];
      draft.classes = [];
      draft.subjects = [];
      draft.classrooms = [];
      draft.settings = currentSettings;
      draft.meta.generatedAt = null;
      draft.meta.updatedAt = nowISO();
    }, { immediate: true });
    toast('تم إفراغ بيانات المدرسة', 'success', 'احتفظنا بإعدادات الأيام والفترات والهوية.');
  };

  const clearTimetable = () => {
    mutate((draft) => {
      draft.placements = [];
      draft.meta.generatedAt = null;
    }, { immediate: true });
    toast('تم مسح الجدول', 'info', 'البيانات والحصص المنهجية محفوظة، ويمكنك التوليد من جديد.');
  };

  return (
    <div className="page settings-page">
      <div className="page-header">
        <div>
          <span className="eyebrow">إعدادات التطبيق</span>
          <h1>هوية المدرسة والتقويم والمحرك</h1>
          <p>اضبط الأيام والفترات والاستراحات وأوزان الجدولة، وأدر بيانات التطبيق المحلية.</p>
        </div>
        <div className="page-header-actions">
          <Badge tone="neutral" dot>
            آخر حفظ: {relativeTime(lastSavedAt ?? project.meta.updatedAt)}
          </Badge>
          <Button variant="secondary" icon="archive" onClick={() => void saveNow()}>
            حفظ الآن
          </Button>
        </div>
      </div>

      <Tabs
        tabs={[
          { key: 'school', label: 'هوية المدرسة', icon: 'school' },
          { key: 'calendar', label: 'الأيام والفترات', icon: 'calendar', count: settings.periods.length },
          { key: 'engine', label: 'المحرك والافتراضات', icon: 'sliders' },
          { key: 'data', label: 'البيانات والتطبيق', icon: 'archive' },
          { key: 'about', label: 'عن البرنامج', icon: 'info' }
        ]}
        value={tab}
        onChange={(key) => setTab(key as SettingsTab)}
      />

      {tab === 'school' ? (
        <div className="settings-grid">
          <Card>
            <SectionHead
              title="بيانات المدرسة"
              subtitle="تظهر في رأس الجداول والتقارير المطبوعة"
              icon="school"
            />
            <div className="settings-section">
              <Field label="اسم المدرسة">
                <TextInput
                  value={settings.schoolName}
                  onChange={(event) => patchSettings((draft) => { draft.schoolName = event.target.value; })}
                  placeholder="مثال: مدرسة الأفق الأهلية"
                />
              </Field>
              <Field label="العام الدراسي">
                <TextInput
                  value={settings.academicYear}
                  onChange={(event) => patchSettings((draft) => { draft.academicYear = event.target.value; })}
                  placeholder="1448هـ / 2026–2027م"
                />
              </Field>
              <Field label="مدير المدرسة" hint="يظهر في ترويسة الجدول عند الطباعة">
                <TextInput
                  value={settings.principal}
                  onChange={(event) => patchSettings((draft) => { draft.principal = event.target.value; })}
                  placeholder="اسم مدير المدرسة"
                />
              </Field>
            </div>
          </Card>

          <Card>
            <SectionHead
              title="المظهر"
              subtitle="يُحفظ اختيارك تلقائياً على هذا الجهاز"
              icon="palette"
            />
            <div className="stack">
              <div className="grid-2" style={{ gap: 10 }}>
                {THEME_OPTIONS.map((option) => (
                  <button
                    key={option.key}
                    type="button"
                    className={`day-toggle ${theme === option.key ? 'is-active' : ''}`}
                    onClick={() => setTheme(option.key)}
                    style={{ alignItems: 'flex-start', minWidth: 0, padding: '13px 14px', textAlign: 'start' }}
                  >
                    <span className="row" style={{ width: '100%', justifyContent: 'space-between' }}>
                      <span className="row" style={{ gap: 7 }}>
                        <Icon name={option.icon} size={17} />
                        <strong style={{ fontSize: 12.5 }}>{option.label}</strong>
                      </span>
                      {theme === option.key ? <Icon name="check" size={15} /> : null}
                    </span>
                    <small style={{ fontSize: 10, lineHeight: 1.5 }}>{option.hint}</small>
                  </button>
                ))}
              </div>
              <div className="info-banner">
                <Icon name="info" size={15} />
                <span>
                  الواجهة عربية بالكامل ومهيأة للاتجاه من اليمين إلى اليسار، وتعمل دون اتصال بالإنترنت
                  بخطوط محلية.
                </span>
              </div>
              <div className="stat-strip" style={{ padding: '10px 12px' }}>
                <span className="stat-item"><Icon name="book" size={14} /> <strong>{latn(project.subjects.length)}</strong> مادة</span>
                <span className="stat-item"><Icon name="users" size={14} /> <strong>{latn(project.teachers.length)}</strong> معلماً</span>
                <span className="stat-item"><Icon name="graduation" size={14} /> <strong>{latn(project.classes.length)}</strong> شعبة</span>
                <span className="stat-item"><Icon name="layers" size={14} /> <strong>{latn(sessions)}</strong> فترة</span>
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {tab === 'calendar' ? (
        <div className="settings-grid">
          <Card>
            <SectionHead
              title="أيام الدراسة"
              subtitle="اختر الأيام التي تُجدول فيها الحصص"
              icon="calendar"
              actions={<Badge tone="info">{latn(settings.activeDays.length)} أيام</Badge>}
            />
            <div className="day-toggles">
              {WEEK_DAYS.map((day, index) => {
                const active = settings.activeDays.includes(index);
                return (
                  <button
                    key={day}
                    type="button"
                    className={`day-toggle ${active ? 'is-active' : ''}`}
                    onClick={() => toggleDay(index)}
                    aria-pressed={active}
                  >
                    <span>{day}</span>
                    <small>{active ? 'دراسة' : 'إجازة'}</small>
                  </button>
                );
              })}
            </div>
            <div className="info-banner" style={{ marginTop: 14 }}>
              <Icon name="info" size={15} />
              <span>
                إزالة يومٍ ما تحذف حصصه الحالية من الجدول. أعد التوليد أو حرّر الحصص المتبقية بعد التغيير.
              </span>
            </div>
            <div className="metric-tiles" style={{ marginTop: 14 }}>
              <div className="metric-tile">
                <span>فترات في اليوم</span>
                <strong>{latn(settings.periods.length)}</strong>
                <small>تشمل فترات ما بعد الاستراحة</small>
              </div>
              <div className="metric-tile">
                <span>خانات أسبوعية</span>
                <strong>{latn(totalSlots)}</strong>
                <small>لكل شعبة</small>
              </div>
              <div className="metric-tile">
                <span>حصص مطلوبة</span>
                <strong>{latn(sessions)}</strong>
                <small>{sessions > totalSlots ? 'تتجاوز الخانات المتاحة' : 'ضمن الخانات المتاحة'}</small>
              </div>
            </div>
          </Card>

          <Card>
            <SectionHead
              title="الفترات والاستراحات"
              subtitle="عدّل أوقات الحصص وحدّد موضع الاستراحة"
              icon="clock"
              actions={
                <Button size="sm" variant="secondary" icon="plus" onClick={addPeriod}>
                  إضافة فترة
                </Button>
              }
            />
            <div className="period-editor">
              <div className="row" style={{ fontSize: 9.5, color: 'var(--text-3)', paddingInline: 3 }}>
                <span style={{ width: 34, textAlign: 'center' }}>#</span>
                <span style={{ flex: 1 }}>البداية</span>
                <span style={{ flex: 1 }}>النهاية</span>
                <span style={{ width: 64, textAlign: 'center' }}>استراحة</span>
                <span style={{ width: 32 }} />
              </div>
              {settings.periods.map((period, index) => (
                <div className="period-row" key={index}>
                  <span className="period-no">{latn(index + 1)}</span>
                  <input
                    className="input"
                    type="time"
                    value={period.start}
                    onChange={(event) => updatePeriod(index, { start: event.target.value })}
                    aria-label={`بداية الفترة ${index + 1}`}
                  />
                  <input
                    className="input"
                    type="time"
                    value={period.end}
                    onChange={(event) => updatePeriod(index, { end: event.target.value })}
                    aria-label={`نهاية الفترة ${index + 1}`}
                  />
                  <label className="break-toggle" title="استراحة بعد هذه الفترة">
                    <input
                      type="checkbox"
                      checked={settings.breaksAfter.includes(index)}
                      onChange={() => toggleBreak(index)}
                    />
                    <span>{settings.breaksAfter.includes(index) ? 'بعدها' : '—'}</span>
                  </label>
                  <button
                    type="button"
                    className="icon-btn is-danger"
                    onClick={() => removePeriod(index)}
                    title="حذف الفترة"
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              ))}
            </div>
            <div className="info-banner is-warning" style={{ marginTop: 14 }}>
              <Icon name="alert" size={15} />
              <span>
                تغيير عدد الفترات قد يُزيل حصصاً من الجدول الحالي. راجع صفحة الجدول بعد التعديل قبل الاعتماد.
              </span>
            </div>
            <div className="storage-path" style={{ marginTop: 12 }}>
              <Icon name="clock" size={15} />
              <span dir="rtl" style={{ fontFamily: 'inherit' }}>
                بداية اليوم {settings.periods[0]?.start ?? '—'} · نهاية اليوم{' '}
                {settings.periods[settings.periods.length - 1]?.end ?? '—'}
              </span>
            </div>
          </Card>
        </div>
      ) : null}

      {tab === 'engine' ? (
        <div className="settings-grid">
          <Card>
            <SectionHead
              title="الحدود الافتراضية"
              subtitle="تُطبّق على المعلمين والشعب التي لم تُحدد لها حدود خاصة"
              icon="shield"
            />
            <div className="form-grid">
              <Field label="أقصى حصص متتالية للمعلم">
                <TextInput
                  type="number"
                  min={1}
                  max={14}
                  value={settings.defaultMaxConsecutive}
                  onChange={(event) =>
                    patchSettings((draft) => {
                      draft.defaultMaxConsecutive = Math.max(1, Math.min(14, Number(event.target.value) || 1));
                    })
                  }
                />
              </Field>
              <Field label="أقصى حصص يومية للشعبة">
                <TextInput
                  type="number"
                  min={1}
                  max={14}
                  value={settings.defaultMaxLessonsPerDay}
                  onChange={(event) =>
                    patchSettings((draft) => {
                      draft.defaultMaxLessonsPerDay = Math.max(1, Math.min(14, Number(event.target.value) || 1));
                    })
                  }
                />
              </Field>
            </div>
            <div style={{ marginTop: 14 }}>
              <Toggle
                checked={settings.autoBackup}
                onChange={(value) => patchSettings((draft) => { draft.autoBackup = value; })}
                label="نسخة احتياطية تلقائية قبل التوليد"
                hint="تُحفظ نسخة من الوضع السابق قبل كل عملية توليد كبيرة"
              />
            </div>
            <div className="info-banner" style={{ marginTop: 14 }}>
              <Icon name="info" size={15} />
              <span>
                الحدود الصارمة تمنع التوزيع عند تجاوزها، بينما تُستخدم الأوزان لتوجيه المحرك نحو جدول
                أكثر انتظاماً دون منع الحصص.
              </span>
            </div>
          </Card>

          <Card>
            <SectionHead
              title="أوزان التحسين"
              subtitle="ارفع وزن المعيار الذي يهمّك أكثر في التوزيع"
              icon="sliders"
            />
            <div>
              {WEIGHT_ROWS.map((row) => (
                <div className="weight-row" key={row.key}>
                  <label>
                    <strong>{row.label}</strong>
                    <small>{row.hint}</small>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={20}
                    step={1}
                    value={settings.weights[row.key]}
                    onChange={(event) => updateWeight(row.key, Number(event.target.value))}
                  />
                  <output>{latn(settings.weights[row.key])}</output>
                </div>
              ))}
            </div>
            <div className="info-banner" style={{ marginTop: 12 }}>
              <Icon name="info" size={15} />
              <span>يمكنك أيضاً ضبط القيود المفصّلة لكل معلم من صفحة «القيود والعلاقات».</span>
            </div>
          </Card>
        </div>
      ) : null}

      {tab === 'data' ? (
        <>
          <div className="settings-grid">
            <Card>
              <SectionHead
                title="مواقع البيانات"
                subtitle="كل شيء محفوظ محلياً على هذا الجهاز دون إنترنت"
                icon="folder"
              />
              <div className="stack">
                <Field label="مجلد بيانات التطبيق">
                  <div className="storage-path">
                    <Icon name="folder" size={15} />
                    <span>{appInfo?.dataDir ?? '—'}</span>
                  </div>
                </Field>
                <div className="row" style={{ flexWrap: 'wrap' }}>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="folder"
                    onClick={() => void window.jadawel.openDataFolder()}
                  >
                    فتح مجلد البيانات
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="archive"
                    onClick={() => void window.jadawel.openBackupsFolder()}
                  >
                    مجلد النسخ الاحتياطي
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="file"
                    onClick={() => {
                      if (appInfo?.dataDir) void window.jadawel.revealFile(appInfo.dataDir);
                    }}
                  >
                    عرض في المستكشف
                  </Button>
                </div>
                <div className="info-banner">
                  <Icon name="shield" size={15} />
                  <span>
                    يُحفظ المشروع بطريقة كتابة آمنة مع نسخة من الملف السابق، وتُحفظ النسخ الاحتياطية داخل
                    مجلد التطبيق. لا تُرسل أي بيانات إلى الخارج.
                  </span>
                </div>
                <div className="row-between" style={{ fontSize: 10.5, color: 'var(--text-3)' }}>
                  <span>آخر حفظ: {formatDateTime(lastSavedAt ?? project.meta.updatedAt)}</span>
                  <span>{relativeTime(project.meta.updatedAt)}</span>
                </div>
              </div>
            </Card>
          </div>

          <Card className="danger-zone">
            <SectionHead
              title="منطقة الخطر"
              subtitle="هذه الإجراءات تغيّر المشروع الحالي؛ أنشئ نسخة احتياطية أولاً"
              icon="alert"
            />
            <div>
              <div className="danger-row">
                <div>
                  <strong>مسح الجدول الحالي فقط</strong>
                  <small>يبقي الشعب والمعلمين والمواد والحصص المنهجية والإعدادات.</small>
                </div>
                <Button size="sm" variant="secondary" icon="refresh" onClick={() => setConfirm('timetable')}>
                  مسح الجدول
                </Button>
              </div>
              <div className="danger-row">
                <div>
                  <strong>إفراغ بيانات المدرسة</strong>
                  <small>يحذف الشعب والمعلمين والمواد والقاعات والحصص والجدول، ويُبقي الهوية والفترات.</small>
                </div>
                <Button size="sm" variant="secondary" icon="trash" onClick={() => setConfirm('empty')}>
                  إفراغ البيانات
                </Button>
              </div>
              <div className="danger-row">
                <div>
                  <strong>استعادة المشروع التجريبي</strong>
                  <small>يستبدل المشروع الحالي بمثال «مدرسة الأفق الأهلية» الكامل مع جدول جاهز.</small>
                </div>
                <Button size="sm" variant="danger" icon="sparkles" onClick={() => setConfirm('demo')}>
                  تحميل المثال
                </Button>
              </div>
            </div>
          </Card>
        </>
      ) : null}

      {tab === 'about' ? (
        <div className="settings-grid">
          <Card>
            <SectionHead
              title="عن البرنامج"
              subtitle="معلومات المطوّر ووسائل التواصل"
              icon="info"
            />
            <div className="developer-card">
              <span className="developer-avatar" aria-hidden="true">
                <Icon name="user" size={22} />
              </span>
              <div className="developer-body">
                <span className="developer-label">المطوّر</span>
                <strong className="developer-name">عمرو فايد</strong>
                <p className="developer-note">
                  للدعم والاستفسارات والملاحظات حول جداول، تواصل مباشرة عبر:
                </p>
                <div className="developer-contacts">
                  <button
                    type="button"
                    className="contact-chip"
                    onClick={() => void window.jadawel.openContact('tel:+966562032005')}
                    title="اتصال هاتفي"
                  >
                    <Icon name="phone" size={14} />
                    <span dir="ltr">+966 56 203 2005</span>
                  </button>
                  <button
                    type="button"
                    className="contact-chip"
                    onClick={() => void window.jadawel.openContact('mailto:aiomf@yahoo.com')}
                    title="إرسال بريد إلكتروني"
                  >
                    <Icon name="mail" size={14} />
                    <span dir="ltr">aiomf@yahoo.com</span>
                  </button>
                </div>
              </div>
            </div>
            <div className="info-banner" style={{ marginTop: 14 }}>
              <Icon name="sparkles" size={15} />
              <span>
                جداول — منصة الجدول المدرسي. تطبيق مكتبي مستقل يعمل دون اتصال، بواجهة عربية كاملة
                ودعم للطباعة والتصدير.
              </span>
            </div>
          </Card>

          <Card>
            <SectionHead title="معلومات التطبيق" subtitle="بيئة التشغيل الحالية" icon="settings" />
            <div className="about-grid">
              <div className="about-item"><span>اسم التطبيق</span><strong>Jadawel</strong></div>
              <div className="about-item"><span>الإصدار</span><strong>{appInfo?.version ?? '—'}</strong></div>
              <div className="about-item"><span>Electron</span><strong>{appInfo?.electron ?? '—'}</strong></div>
              <div className="about-item"><span>Chromium</span><strong>{appInfo?.chrome ?? '—'}</strong></div>
              <div className="about-item"><span>Node</span><strong>{appInfo?.node ?? '—'}</strong></div>
              <div className="about-item"><span>النظام</span><strong>{appInfo?.platform ?? '—'}</strong></div>
              <div className="about-item"><span>نوع التوزيع</span><strong>{appInfo?.isPackaged ? 'مثبّت' : 'تطوير'}</strong></div>
              <div className="about-item"><span>المخطط</span><strong>v{project.schemaVersion}</strong></div>
            </div>
          </Card>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirm === 'timetable'}
        onClose={() => setConfirm(null)}
        onConfirm={clearTimetable}
        title="مسح الجدول الحالي"
        message="سيتم حذف كل الحصص المجدولة مع الاحتفاظ بالبيانات والحصص المنهجية. يمكنك التوليد من جديد في أي وقت."
        confirmLabel="مسح الجدول"
        danger
        icon="refresh"
      />
      <ConfirmDialog
        open={confirm === 'empty'}
        onClose={() => setConfirm(null)}
        onConfirm={applyEmpty}
        title="إفراغ بيانات المدرسة"
        message="سيتم حذف جميع الشعب والمعلمين والمواد والقاعات والحصص والعلاقات والجدول. لا يمكن التراجع إلا من نسخة احتياطية. هل أنت متأكد؟"
        confirmLabel="حذف كل البيانات"
        danger
        icon="trash"
      />
      <ConfirmDialog
        open={confirm === 'demo'}
        onClose={() => setConfirm(null)}
        onConfirm={applyDemo}
        title="تحميل المشروع التجريبي"
        message="سيستبدل المشروع الحالي بالكامل بمشروع «مدرسة الأفق الأهلية» التجريبي. أنشئ نسخة احتياطية أولاً إن كنت تريد حفظ بياناتك."
        confirmLabel="استبدال بالمثال"
        danger
        icon="sparkles"
      />
    </div>
  );
}
