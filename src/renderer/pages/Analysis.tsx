import React, { useMemo, useState } from 'react';
import { WEEK_DAYS } from '@core/types';
import { useAnalysis, useAppStore } from '../store/useAppStore';
import { Icon } from '../components/Icon';
import {
  Badge,
  Button,
  Card,
  SectionHead,
  Select
} from '../components/ui';
import { Gauge, Heatmap, HBarList, UtilizationGrid } from '../components/Charts';
import { formatDateTime, latn, percent } from '../lib/format';
import { computeQuality } from '../lib/quality';

type SeverityFilter = 'all' | 'error' | 'warning' | 'info';

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function AnalysisPage() {
  const project = useAppStore((state) => state.project)!;
  const analysis = useAnalysis()!;
  const generate = useAppStore((state) => state.generate);
  const optimize = useAppStore((state) => state.optimize);
  const generation = useAppStore((state) => state.generation);
  const toast = useAppStore((state) => state.toast);
  const openTimetable = useAppStore((state) => state.openTimetable);
  const createBackup = useAppStore((state) => state.createBackup);
  const [severity, setSeverity] = useState<SeverityFilter>('all');
  const [codeFilter, setCodeFilter] = useState('all');

  const metrics = analysis.metrics;

  // P2-11 — normalized, size-aware quality, shared with the dashboard so
  // both pages always agree. See src/renderer/lib/quality.ts.
  const { quality, conflictFree, gapFree } = computeQuality(metrics, analysis.teacherLoads);

  const errorCount = metrics.errors;
  const warningCount = metrics.warnings;
  const infoCount = analysis.issues.filter((i) => i.severity === 'info').length;

  const codes = useMemo(() => {
    const map = new Map<string, number>();
    for (const issue of analysis.issues) map.set(issue.code, (map.get(issue.code) ?? 0) + 1);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [analysis.issues]);

  const filteredIssues = analysis.issues.filter((issue) => {
    if (severity !== 'all' && issue.severity !== severity) return false;
    if (codeFilter !== 'all' && issue.code !== codeFilter) return false;
    return true;
  });

  const teacherWindows = useMemo(
    () =>
      analysis.teacherLoads
        .slice()
        .sort((a, b) => b.windows - a.windows)
        .slice(0, 8)
        .map((load) => {
          const teacher = project.teachers.find((t) => t.id === load.teacherId);
          return {
            label: teacher?.name ?? '—',
            value: load.windows,
            color: teacher?.color ?? '#0f766e',
            meta: `${latn(load.days)} أيام · ${latn(load.periods)} حصة`
          };
        }),
    [analysis.teacherLoads, project.teachers]
  );

  const heatValues: Record<string, number> = {};
  for (const load of analysis.classDayLoads) {
    const index = project.settings.activeDays.indexOf(load.day);
    if (index >= 0) heatValues[`${load.classId}|${index}`] = load.lessons;
  }

  const roomLoads = analysis.roomLoads
    .map((load) => {
      const room = project.classrooms.find((r) => r.id === load.roomId);
      return { name: room?.name ?? '—', utilization: load.utilization, periods: load.periods };
    })
    .sort((a, b) => b.utilization - a.utilization);

  const dayVariance = useMemo(() => {
    const values = analysis.dayLoads.map((d) => d.lessons);
    if (!values.length) return 0;
    const avg = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + Math.pow(value - avg, 2), 0) / values.length;
    return Math.sqrt(variance);
  }, [analysis.dayLoads]);

  const components = [
    { label: 'نسبة التعبئة', value: metrics.fillRate, color: 'var(--primary)' },
    { label: 'خلوّ التعارضات', value: Math.round(conflictFree), color: 'var(--success)' },
    { label: 'قلة الفراغات', value: Math.round(gapFree), color: 'var(--gold)' },
    { label: 'توازن الأيام', value: Math.max(0, Math.round(100 - dayVariance * 9)), color: 'var(--info)' }
  ];

  const verify = () => {
    if (!analysis.issues.length) {
      toast('الجدول سليم تماماً', 'success', `تم فحص ${latn(metrics.placedSessions)} حصة دون أي تعارض أو ملاحظة.`);
    } else if (errorCount > 0) {
      toast('تم الفحص: توجد تعارضات', 'error', `${latn(errorCount)} خطأ و${latn(warningCount)} ملاحظة تحتاج مراجعة.`);
    } else {
      toast('تم الفحص: الجدول صالح', 'success', `لا أخطاء صارمة، مع ${latn(warningCount)} ملاحظة تحسين.`);
    }
  };

  const exportReport = async () => {
    const rows = analysis.issues
      .map(
        (issue) =>
          `<tr><td>${issue.severity === 'error' ? 'خطأ' : issue.severity === 'warning' ? 'ملاحظة' : 'معلومة'}</td><td>${escapeHtml(issue.message)}</td><td dir="ltr">${escapeHtml(issue.code)}</td></tr>`
      )
      .join('');
    const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تقرير جودة الجدول</title>
    <style>body{font-family:'Segoe UI',Tahoma,sans-serif;margin:26px;color:#12211f}
    h1{font-size:20px;margin:0 0 2px}p.sub{font-size:11px;color:#5b6b66;margin:0 0 16px}
    .stats{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px}
    .stat{border:1px solid #d8e0d7;border-radius:8px;padding:8px 12px;font-size:11px;min-width:100px}
    .stat b{display:block;font-size:18px}
    table{width:100%;border-collapse:collapse;font-size:11px}
    th,td{border:1px solid #d8e0d7;padding:6px;text-align:start}th{background:#f2f7f2}
    footer{margin-top:14px;font-size:9px;color:#7b8c86}@page{size:A4;margin:10mm}</style></head><body>
    <h1>تقرير جودة الجدول</h1>
    <p class="sub">${escapeHtml(project.settings.schoolName)} · ${escapeHtml(project.settings.academicYear)} · ${formatDateTime(new Date().toISOString())}</p>
    <div class="stats">
      <div class="stat">الحصص المجدولة<b>${latn(metrics.placedSessions)}</b></div>
      <div class="stat">نسبة التعبئة<b>${latn(metrics.fillRate)}٪</b></div>
      <div class="stat">الأخطاء<b>${latn(errorCount)}</b></div>
      <div class="stat">الملاحظات<b>${latn(warningCount)}</b></div>
      <div class="stat">فراغات المعلمين<b>${latn(metrics.teacherWindows)}</b></div>
      <div class="stat">مؤشر الجودة<b>${latn(quality)}</b></div>
    </div>
    <table><thead><tr><th style="width:70px">النوع</th><th>الوصف</th><th style="width:130px">الرمز</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="3">لا توجد ملاحظات</td></tr>'}</tbody></table>
    <footer>أُنشئ بواسطة جداول — نسخة محلية دون إنترنت</footer></body></html>`;
    try {
      const result = await window.jadawel.exportFile({
        content: html,
        defaultName: 'تقرير-جودة-الجدول.html',
        filters: [{ name: 'تقرير HTML', extensions: ['html'] }]
      });
      if (!result.canceled) toast('تم تصدير التقرير', 'success', result.filePath);
    } catch (error) {
      toast('تعذر تصدير التقرير', 'error', error instanceof Error ? error.message : String(error));
    }
  };

  const focusIssue = (issue: (typeof analysis.issues)[number]) => {
    if (issue.classId) openTimetable('class', issue.classId);
    else if (issue.teacherId) openTimetable('teacher', issue.teacherId);
    else if (issue.roomId) openTimetable('room', issue.roomId);
  };

  return (
    <div className="page analysis-page">
      <div className="page-header">
        <div>
          <span className="eyebrow">التحليل والجودة</span>
          <h1>افحص جدولك قبل اعتماده</h1>
          <p>فحص شامل للتعارضات والقيود والفراغات، مع إمكانية تحسين التوزيع وإصدار تقرير.</p>
        </div>
        <div className="page-header-actions">
          <Button variant="ghost" icon="printer" onClick={() => window.print()}>طباعة التقرير</Button>
          <Button variant="secondary" icon="download" onClick={() => void exportReport()}>تصدير التقرير</Button>
          <Button variant="secondary" icon="shield" onClick={verify}>فحص الآن</Button>
          <Button icon="wand" loading={generation.running && generation.kind === 'optimize'} onClick={() => void optimize()} disabled={generation.running}>
            تحسين التوزيع
          </Button>
        </div>
      </div>

      <div className="analysis-banner">
        <Gauge value={quality} size={170} label="من 100" caption={quality >= 90 ? 'جدول ممتاز' : quality >= 75 ? 'جيد جداً' : 'يحتاج مراجعة'} />
        <div className="analysis-banner-copy">
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <Badge tone={errorCount ? 'danger' : 'success'} dot>
              {errorCount ? `${latn(errorCount)} تعارض حرج` : 'لا تعارضات صارمة'}
            </Badge>
            <Badge tone={warningCount ? 'warning' : 'neutral'}>{latn(warningCount)} ملاحظة تحسين</Badge>
            <Badge tone="info">{percent(metrics.fillRate)} مكتمل</Badge>
          </div>
          <h2>
            {metrics.pendingSessions > 0
              ? `تبقّت ${latn(metrics.pendingSessions)} حصة غير مجدولة`
              : errorCount > 0
                ? 'هناك تعارضات تحتاج إصلاحاً'
                : 'الجدول سليم وجاهز للاعتماد'}
          </h2>
          <p>
            {metrics.pendingSessions > 0
              ? 'قد تكون القيود متشددة أو عدد الفترات غير كافٍ. جرّب توليداً شاملاً أو خفّف القيود.'
              : errorCount > 0
                ? 'راجع القائمة أدناه، ويمكنك الانتقال مباشرة إلى موضع المشكلة في الجدول.'
                : `تم توزيع ${latn(metrics.placedSessions)} حصة على ${latn(metrics.classes)} شعب و${latn(metrics.teachers)} معلماً بنجاح.`}
          </p>
        </div>
        <div className="analysis-banner-actions">
          <Button variant="secondary" icon="refresh" onClick={() => void generate({ quality: 'thorough' })} disabled={generation.running}>
            إعادة توليد شامل
          </Button>
          <Button variant="soft" icon="archive" onClick={() => void createBackup('نسخة قبل اعتماد الجدول')}>
            حفظ نسخة معتمدة
          </Button>
        </div>
      </div>

      <div className="metric-tiles">
        <div className="metric-tile" style={{ ['--tile-tone' as string]: 'var(--primary)' }}>
          <span>حصص مجدولة</span>
          <strong>{latn(metrics.placedSessions)}</strong>
          <small>من أصل {latn(metrics.totalRequiredSessions)} فترة</small>
        </div>
        <div className="metric-tile" style={{ ['--tone' as string]: 'var(--success)' }}>
          <span>أخطاء صارمة</span>
          <strong style={{ color: errorCount ? 'var(--danger)' : 'var(--success)' }}>{latn(errorCount)}</strong>
          <small>{errorCount ? 'تحتاج إصلاحاً فورياً' : 'جميع القيود محترمة'}</small>
        </div>
        <div className="metric-tile">
          <span>ملاحظات تحسين</span>
          <strong style={{ color: 'var(--gold)' }}>{latn(warningCount)}</strong>
          <small>لا تمنع اعتماد الجدول</small>
        </div>
        <div className="metric-tile">
          <span>فراغات المعلمين</span>
          <strong>{latn(metrics.teacherWindows)}</strong>
          <small>انخفاضها يعني يوماً أكثر انتظاماً</small>
        </div>
        <div className="metric-tile">
          <span>إشغال القاعات</span>
          <strong>{percent(metrics.roomUtilization)}</strong>
          <small>{latn(metrics.rooms)} قاعة متاحة</small>
        </div>
        <div className="metric-tile">
          <span>متوسط نصاب المعلم</span>
          <strong>{latn(metrics.averageTeacherLoad)}</strong>
          <small>فترة أسبوعياً</small>
        </div>
        <div className="metric-tile">
          <span>فراغات الشعب</span>
          <strong>{latn(metrics.classGaps)}</strong>
          <small>داخل اليوم الدراسي</small>
        </div>
        <div className="metric-tile">
          <span>الجاهزية</span>
          <strong style={{ color: 'var(--primary)' }}>{latn(metrics.readiness)}٪</strong>
          <small>اكتمال البيانات والجدول</small>
        </div>
      </div>

      <div className="dash-grid two-one">
        <Card>
          <SectionHead
            title="سجل الملاحظات والتحقق"
            subtitle={`${latn(filteredIssues.length)} نتيجة من أصل ${latn(analysis.issues.length)}`}
            icon="shield"
            actions={
              <div className="segmented">
                {(['all', 'error', 'warning', 'info'] as SeverityFilter[]).map((value) => (
                  <button key={value} className={severity === value ? 'is-active' : ''} onClick={() => setSeverity(value)}>
                    {value === 'all' ? 'الكل' : value === 'error' ? `أخطاء ${latn(errorCount)}` : value === 'warning' ? `ملاحظات ${latn(warningCount)}` : `معلومات ${latn(infoCount)}`}
                  </button>
                ))}
              </div>
            }
          />
          <div className="issue-toolbar">
            <span className="muted small">انقر على الملاحظة للانتقال إلى موضعها في الجدول.</span>
            <Select value={codeFilter} onChange={(event) => setCodeFilter(event.target.value)} style={{ width: 210 }}>
              <option value="all">كل الأنواع ({latn(analysis.issues.length)})</option>
              {codes.map(([code, count]) => (
                <option key={code} value={code}>{code} ({count})</option>
              ))}
            </Select>
          </div>
          <div className="issue-list">
            {filteredIssues.map((issue) => (
              <button
                key={issue.id}
                className={`issue-item is-${issue.severity}`}
                onClick={() => focusIssue(issue)}
                style={{ textAlign: 'start' }}
              >
                <span className="issue-badge">
                  <Icon name={issue.severity === 'error' ? 'alert' : issue.severity === 'warning' ? 'info' : 'check'} size={15} />
                </span>
                <span className="issue-body">
                  <strong>{issue.message}</strong>
                  <small>
                    {issue.day != null ? `${WEEK_DAYS[issue.day]} · ` : ''}
                    {issue.period != null ? `الحصة ${latn(issue.period + 1)} · ` : ''}
                    {issue.classId ? project.classes.find((c) => c.id === issue.classId)?.name ?? '' : ''}
                    {issue.teacherId ? project.teachers.find((t) => t.id === issue.teacherId)?.name ?? '' : ''}
                    {issue.roomId ? project.classrooms.find((r) => r.id === issue.roomId)?.name ?? '' : ''}
                  </small>
                  <span className="issue-code">{issue.code}</span>
                </span>
                {issue.classId || issue.teacherId || issue.roomId ? <Icon name="chevronLeft" size={14} /> : null}
              </button>
            ))}
            {!filteredIssues.length ? (
              <div className="issue-line is-clear">
                <Icon name="check" size={16} />
                <span>لا توجد ملاحظات في هذا التصنيف — الجدول نظيف.</span>
              </div>
            ) : null}
          </div>
        </Card>

        <div className="dash-side">
          <Card>
            <SectionHead title="مكوّنات الجودة" subtitle="كيف حُسب مؤشر الجودة" icon="chart" />
            <div className="score-bars">
              {components.map((component) => (
                <div className="score-bar" key={component.label}>
                  <span>{component.label}</span>
                  <span className="score-bar-track">
                    <div className="score-bar-fill" style={{ width: `${component.value}%`, ['--bar-tone' as string]: component.color }} />
                  </span>
                  <strong>{latn(component.value)}٪</strong>
                </div>
              ))}
            </div>
            <div className="info-banner" style={{ marginTop: 12 }}>
              <Icon name="info" size={15} />
              <span>
                درجة التوزيع الحالية <strong>{latn(Math.round(analysis.softScore))}</strong> (الأقل أفضل). يحاول
                المحرك تقليلها عند التحسين.
              </span>
            </div>
          </Card>

          <Card>
            <SectionHead title="أكثر المعلمين فراغات" subtitle="فراغات داخل اليوم الدراسي" icon="coffee" />
            <HBarList data={teacherWindows} unit="فراغ" />
          </Card>
        </div>
      </div>

      <div className="dash-grid one-one">
        <Card>
          <SectionHead title="خريطة إشغال الشعب" subtitle="عدد الحصص لكل شعبة في كل يوم" icon="grid" actions={<Badge tone="neutral">{latn(project.classes.length)} شعب</Badge>} />
          <Heatmap
            rows={project.classes.map((cls) => ({ id: cls.id, label: cls.name }))}
            days={project.settings.activeDays.map((day) => WEEK_DAYS[day])}
            values={heatValues}
            max={project.settings.periods.length}
          />
        </Card>
        <Card>
          <SectionHead title="إشغال القاعات" subtitle="نسبة استخدام كل قاعة من الفترات الأسبوعية" icon="door" />
          <UtilizationGrid rooms={roomLoads.slice(0, 10)} />
        </Card>
      </div>

      <Card>
        <SectionHead
          title="ملخص التقرير"
          subtitle="جاهز للطباعة أو التصدير كملف HTML مستقل"
          icon="file"
          actions={
            <>
              <Button size="sm" variant="ghost" icon="printer" onClick={() => window.print()}>طباعة</Button>
              <Button size="sm" variant="secondary" icon="download" onClick={() => void exportReport()}>تصدير</Button>
            </>
          }
        />
        <div className="metric-tiles">
          <div className="metric-tile"><span>آخر توليد</span><strong style={{ fontSize: 13 }}>{formatDateTime(project.meta.generatedAt ?? null)}</strong><small>وقت إنشاء الجدول</small></div>
          <div className="metric-tile"><span>آخر تعديل</span><strong style={{ fontSize: 13 }}>{formatDateTime(project.meta.updatedAt)}</strong><small>حفظ تلقائي</small></div>
          <div className="metric-tile"><span>العلاقات</span><strong>{latn(project.relations.filter((r) => r.enabled).length)}</strong><small>{latn(project.relations.filter((r) => r.hard).length)} صلبة</small></div>
          <div className="metric-tile"><span>الحصص المقفلة</span><strong>{latn(project.placements.filter((p) => p.locked).length)}</strong><small>لا يحركها التحسين</small></div>
        </div>
      </Card>
    </div>
  );
}
