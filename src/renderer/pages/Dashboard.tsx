import React, { useMemo } from 'react';
import { useAnalysis, useAppStore } from '../store/useAppStore';
import { WEEK_DAYS } from '@core/types';
import { AnimatedNumber, Badge, Button, Card, SectionHead } from '../components/ui';
import { Icon, type IconName } from '../components/Icon';
import { BarChart, DonutChart, Gauge, HBarList, Heatmap } from '../components/Charts';
import { formatDate, formatHijri, greeting, latn, relativeTime } from '../lib/format';
import { computeQuality } from '../lib/quality';

function KpiCard({
  icon,
  label,
  value,
  suffix,
  detail,
  tone,
  onClick
}: {
  icon: IconName;
  label: string;
  value: number;
  suffix?: string;
  detail: string;
  tone: string;
  onClick?: () => void;
}) {
  return (
    <button className="kpi-card" onClick={onClick} style={{ ['--kpi-tone' as string]: tone }}>
      <span className="kpi-icon">
        <Icon name={icon} size={21} />
      </span>
      <span className="kpi-copy">
        <span className="kpi-label">{label}</span>
        <strong className="kpi-value">
          <AnimatedNumber value={value} suffix={suffix} />
        </strong>
        <span className="kpi-detail">{detail}</span>
      </span>
      <span className="kpi-spark" aria-hidden="true">
        <i /><i /><i /><i />
      </span>
    </button>
  );
}

export function DashboardPage() {
  const project = useAppStore((state) => state.project)!;
  const analysis = useAnalysis()!;
  const setPage = useAppStore((state) => state.setPage);
  const generate = useAppStore((state) => state.generate);
  const generation = useAppStore((state) => state.generation);
  const createBackup = useAppStore((state) => state.createBackup);

  const metrics = analysis.metrics;
  const days = project.settings.activeDays.map((day) => WEEK_DAYS[day]);

  const dayData = useMemo(
    () =>
      analysis.dayLoads.map((item, index) => ({
        label: WEEK_DAYS[item.day],
        value: item.lessons,
        color: index % 2 === 0 ? 'var(--primary)' : 'var(--primary-soft)'
      })),
    [analysis.dayLoads]
  );

  const subjectData = useMemo(
    () =>
      analysis.subjectLoads
        .slice()
        .sort((a, b) => b.periods - a.periods)
        .map((item) => {
          const subject = project.subjects.find((s) => s.id === item.subjectId);
          return {
            label: subject?.name ?? '—',
            value: item.periods,
            color: subject?.color ?? '#0f766e'
          };
        }),
    [analysis.subjectLoads, project.subjects]
  );

  const teacherData = useMemo(
    () =>
      analysis.teacherLoads
        .slice()
        .sort((a, b) => b.periods - a.periods)
        .slice(0, 6)
        .map((load) => {
          const teacher = project.teachers.find((t) => t.id === load.teacherId);
          return {
            label: teacher?.name ?? '—',
            value: load.periods,
            color: teacher?.color ?? '#0f766e',
            meta: `${latn(load.days)} أيام · ${latn(load.windows)} فراغ`
          };
        }),
    [analysis.teacherLoads, project.teachers]
  );

  const roomData = useMemo(
    () =>
      analysis.roomLoads
        .slice()
        .sort((a, b) => b.utilization - a.utilization)
        .filter((r) => r.periods > 0)
        .slice(0, 5)
        .map((load) => {
          const room = project.classrooms.find((r) => r.id === load.roomId);
          return {
            label: room?.name ?? '—',
            value: load.utilization,
            color: load.utilization > 70 ? 'var(--gold)' : 'var(--primary)',
            meta: `${latn(load.periods)} حصة أسبوعياً`
          };
        }),
    [analysis.roomLoads, project.classrooms]
  );

  // P2-11 — normalized, size-aware quality, shared with the analysis page
  // so both pages always agree. See src/renderer/lib/quality.ts.
  const { quality } = computeQuality(metrics, analysis.teacherLoads);

  const heatValues: Record<string, number> = {};
  for (const load of analysis.classDayLoads) {
    const dayIndex = project.settings.activeDays.indexOf(load.day);
    if (dayIndex >= 0) heatValues[`${load.classId}|${dayIndex}`] = load.lessons;
  }

  const topIssues = analysis.issues.filter((i) => i.severity !== 'info').slice(0, 3);
  const generated = Boolean(project.meta.generatedAt);
  const teacherOfWeek = teacherData[0];
  const now = new Date().toISOString();

  return (
    <div className="page dashboard-page">
      <section className="hero">
        <div className="hero-glow hero-glow-a" />
        <div className="hero-glow hero-glow-b" />
        <div className="hero-grid" aria-hidden="true" />
        <div className="hero-copy">
          <div className="hero-topline">
            <span className="hero-date">
              <Icon name="calendar" size={15} />
              {formatDate(now)}
            </span>
            <span className="hero-hijri">{formatHijri()}</span>
            <Badge tone={generated ? 'success' : 'warning'} dot>
              {generated ? 'الجدول مولّد وجاهز' : 'بانتظار أول توليد'}
            </Badge>
          </div>
          <h1>
            {greeting()}، <span className="gradient-text">لنصنع أسبوعاً متوازناً</span>
          </h1>
          <p className="hero-sub">
            {project.settings.schoolName} · {project.settings.academicYear}
            <br />
            {metrics.pendingSessions > 0
              ? `تبقّت ${latn(metrics.pendingSessions)} حصة غير مجدولة. راجع القيود ثم أعد التوليد.`
              : 'كل الحصص موزعة، والفراغات تحت السيطرة. يمكنك التحسين أو الطباعة الآن.'}
          </p>
          <div className="hero-actions">
            <Button
              size="lg"
              icon="sparkles"
              loading={generation.running}
              onClick={() => void generate({ quality: 'balanced' })}
            >
              {generated ? 'إعادة توليد الجدول' : 'توليد الجدول الآن'}
            </Button>
            <Button size="lg" variant="glass" icon="calendar" onClick={() => setPage('timetable')}>
              استعراض الجدول
            </Button>
            <button className="hero-link" onClick={() => void createBackup('نسخة سريعة من اللوحة')}>
              <Icon name="archive" size={16} /> حفظ نسخة
            </button>
          </div>
        </div>

        <div className="hero-visual" aria-hidden="true">
          <div className="mini-board">
            <div className="mini-board-head">
              <span className="mini-dots"><i /><i /><i /></span>
              <span>أسبوع مدرسي متوازن</span>
            </div>
            <div className="mini-grid">
              {['#0f766e', '#2563eb', '#ca8a04', '#c026d3', '#0e7490', '#dc2626', '#65a30d', '#7c3aed', '#db2777', '#ea580c', '#16a34a', '#0f766e'].map(
                (color, index) => (
                  <span
                    key={index}
                    style={{
                      background: `${color}22`,
                      borderColor: `${color}55`,
                      animationDelay: `${index * 60}ms`
                    }}
                  >
                    <i style={{ background: color }} />
                  </span>
                )
              )}
            </div>
            <div className="mini-board-foot">
              <span><Icon name="check" size={13} /> {latn(metrics.fillRate)}٪ مكتمل</span>
              <span>{latn(metrics.placedSessions)} حصة</span>
            </div>
          </div>
          <div className="floating-chip chip-a">
            <Icon name="users" size={16} />
            <span><strong>{latn(metrics.teachers)}</strong> معلماً</span>
          </div>
          <div className="floating-chip chip-b">
            <Icon name="coffee" size={16} />
            <span><strong>{latn(metrics.teacherWindows)}</strong> فراغاً</span>
          </div>
          <div className="floating-chip chip-c">
            <Icon name="award" size={16} />
            <span>جودة <strong>{latn(quality)}٪</strong></span>
          </div>
        </div>
      </section>

      <div className="kpi-grid">
        <KpiCard
          icon="layers"
          label="الحصص المجدولة"
          value={metrics.placedSessions}
          detail={`من أصل ${latn(metrics.totalLessons)} حصة مطلوبة`}
          tone="#0f766e"
          onClick={() => setPage('timetable')}
        />
        <KpiCard
          icon="users"
          label="المعلمون"
          value={metrics.teachers}
          detail={`متوسط النصاب ${latn(metrics.averageTeacherLoad)} حصة`}
          tone="#2563eb"
          onClick={() => setPage('data')}
        />
        <KpiCard
          icon="graduation"
          label="الشعب الدراسية"
          value={metrics.classes}
          detail={`${latn(metrics.subjects)} مادة · ${latn(metrics.rooms)} قاعة`}
          tone="#ca8a04"
          onClick={() => setPage('data')}
        />
        <KpiCard
          icon="grid"
          label="نسبة الإشغال"
          value={metrics.fillRate}
          suffix="٪"
          detail={metrics.fillRate === 100 ? 'اكتمال تام للجدول' : `${latn(metrics.pendingSessions)} حصة متبقية`}
          tone={metrics.fillRate === 100 ? '#16a34a' : '#dc2626'}
          onClick={() => setPage('analysis')}
        />
      </div>

      <div className="dash-grid two-one">
        <Card className="dash-chart-card">
          <SectionHead
            title="إيقاع الأسبوع"
            subtitle="عدد الحصص الموزعة في كل يوم دراسي"
            icon="chart"
            actions={
              <Badge tone="info">
                {latn(metrics.periodsPerWeek)} فترة أسبوعياً
              </Badge>
            }
          />
          <BarChart data={dayData} height={190} unit="حصة" />
          <div className="chart-foot">
            <span><span className="legend-dot" style={{ background: 'var(--primary)' }} /> حصص مجدولة</span>
            <span>متوسط اليوم {latn(Math.round(metrics.placedSessions / Math.max(1, days.length)))} حصة</span>
          </div>
        </Card>

        <Card className="quality-card">
          <SectionHead title="صحة الجدول" subtitle="مؤشر مدروس للجودة والتوازن" icon="shield" />
          <div className="quality-layout">
            <Gauge value={quality} label="من 100" caption={quality >= 90 ? 'ممتاز' : quality >= 75 ? 'جيد جداً' : 'يحتاج مراجعة'} />
            <div className="quality-facts">
              <div>
                <span className="dot dot-success" />
                <strong>{latn(metrics.errors === 0 ? metrics.placedSessions : metrics.placedSessions - metrics.errors)}</strong>
                <small>حصة سليمة</small>
              </div>
              <div>
                <span className="dot dot-warning" />
                <strong>{latn(metrics.warnings)}</strong>
                <small>ملاحظة تحسين</small>
              </div>
              <div>
                <span className="dot dot-danger" />
                <strong>{latn(metrics.errors)}</strong>
                <small>تعارض حرج</small>
              </div>
              <div>
                <span className="dot dot-info" />
                <strong>{latn(metrics.teacherWindows)}</strong>
                <small>فراغ معلّم</small>
              </div>
            </div>
          </div>
          <div className="quality-issues">
            {topIssues.length ? (
              topIssues.map((issue) => (
                <button key={issue.id} className="issue-line" onClick={() => setPage('analysis')}>
                  <Icon name={issue.severity === 'error' ? 'alert' : 'info'} size={15} />
                  <span>{issue.message}</span>
                  <Icon name="chevronLeft" size={14} />
                </button>
              ))
            ) : (
              <div className="issue-line is-clear">
                <Icon name="check" size={15} />
                <span>لا تعارضات — الجدول متوافق مع جميع القيود الصارمة.</span>
              </div>
            )}
          </div>
          <Button variant="soft" size="sm" icon="wand" className="full-width" onClick={() => void useAppStore.getState().optimize()}>
            تحسين التوزيع الحالي
          </Button>
        </Card>
      </div>

      <div className="dash-grid two-one">
        <Card>
          <SectionHead
            title="توزيع المواد"
            subtitle="النصاب الأسبوعي لكل مادة على مستوى المدرسة"
            icon="book"
            actions={<Button variant="ghost" size="sm" icon="book" onClick={() => setPage('lessons')}>إدارة الحصص</Button>}
          />
          <div className="subject-chart">
            <DonutChart data={subjectData.slice(0, 8)} centerValue={latn(metrics.totalLessons)} centerLabel="حصة أسبوعياً" />
            <div className="donut-legend">
              {subjectData.slice(0, 8).map((item) => (
                <div key={item.label} className="legend-row">
                  <span className="legend-dot" style={{ background: item.color }} />
                  <span className="legend-label">{item.label}</span>
                  <strong>{latn(item.value)}</strong>
                  <small>{Math.round((item.value / Math.max(1, metrics.totalLessons)) * 100)}٪</small>
                </div>
              ))}
            </div>
          </div>
        </Card>

        <Card>
          <SectionHead
            title="نصاب المعلمين"
            subtitle="أعلى الأحمال هذا الأسبوع"
            icon="user"
            actions={<Button variant="ghost" size="sm" icon="users" onClick={() => setPage('data')}>الكل</Button>}
          />
          <HBarList data={teacherData} unit="حصة" />
          <div className="teacher-of-week">
            <span className="avatar avatar-gold"><Icon name="award" size={18} /></span>
            <div>
              <strong>{teacherOfWeek?.label ?? '—'}</strong>
              <small>أعلى نصاب · {latn(teacherOfWeek?.value ?? 0)} حصة أسبوعياً</small>
            </div>
            <Icon name="arrowLeft" size={16} />
          </div>
        </Card>
      </div>

      <div className="dash-grid two-one">
        <Card>
          <SectionHead
            title="خريطة إشغال الشعب"
            subtitle="كثافة الحصص لكل شعبة على أيام الأسبوع"
            icon="grid"
            actions={<Badge tone="neutral">{latn(project.classes.length)} شعب</Badge>}
          />
          <Heatmap
            rows={project.classes.map((c) => ({ id: c.id, label: c.name }))}
            days={days}
            values={heatValues}
            max={project.settings.periods.length}
          />
          <div className="heat-legend">
            <span>أقل</span>
            <i style={{ background: 'rgba(15,118,110,0.12)' }} />
            <i style={{ background: 'rgba(15,118,110,0.38)' }} />
            <i style={{ background: 'rgba(15,118,110,0.62)' }} />
            <i style={{ background: 'rgba(15,118,110,0.86)' }} />
            <span>أكثر</span>
          </div>
        </Card>

        <div className="dash-side">
          <Card className="quick-card">
            <SectionHead title="خطوات سريعة" subtitle="أنجز مهامك اليومية" icon="sparkles" />
            <div className="quick-actions">
              <button onClick={() => setPage('lessons')}>
                <span className="quick-icon"><Icon name="plus" size={18} /></span>
                <span><strong>إضافة حصة</strong><small>حدّد نصاباً جديداً</small></span>
              </button>
              <button onClick={() => setPage('constraints')}>
                <span className="quick-icon"><Icon name="sliders" size={18} /></span>
                <span><strong>ضبط القيود</strong><small>توفر وعلاقات</small></span>
              </button>
              <button onClick={() => setPage('analysis')}>
                <span className="quick-icon"><Icon name="shield" size={18} /></span>
                <span><strong>فحص الجدول</strong><small>كشف التعارضات</small></span>
              </button>
              <button onClick={() => void createBackup()}>
                <span className="quick-icon"><Icon name="archive" size={18} /></span>
                <span><strong>نسخة احتياطية</strong><small>حفظ آمن فوري</small></span>
              </button>
            </div>
            <div className="last-saved">
              <Icon name="clock" size={15} />
              <span>آخر حفظ {relativeTime(project.meta.updatedAt)}</span>
            </div>
          </Card>
          <Card className="rooms-mini-card">
            <SectionHead title="إشغال القاعات" subtitle="أعلى القاعات استخداماً" icon="door" />
            <HBarList data={roomData} unit="٪" max={100} compact />
          </Card>
        </div>
      </div>
    </div>
  );
}
