import React, { useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { Icon } from '../components/Icon';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  SectionHead,
  TextInput,
  Toggle
} from '../components/ui';
import { formatBytes, formatDateTime, latn, relativeTime } from '../lib/format';

export function BackupsPage() {
  const project = useAppStore((state) => state.project)!;
  const backups = useAppStore((state) => state.backups);
  const appInfo = useAppStore((state) => state.appInfo);
  const refreshBackups = useAppStore((state) => state.refreshBackups);
  const createBackup = useAppStore((state) => state.createBackup);
  const restoreBackup = useAppStore((state) => state.restoreBackup);
  const deleteBackup = useAppStore((state) => state.deleteBackup);
  const exportProject = useAppStore((state) => state.exportProject);
  const importProject = useAppStore((state) => state.importProject);
  const importTimetableXml = useAppStore((state) => state.importTimetableXml);
  const lastTimetableXmlImportReport = useAppStore((state) => state.lastTimetableXmlImportReport);
  const mutate = useAppStore((state) => state.mutate);
  const toast = useAppStore((state) => state.toast);

  const [label, setLabel] = useState('');
  const [confirm, setConfirm] = useState<{
    kind: 'restore' | 'delete' | 'xml';
    fileName: string;
    title: string;
    message: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void refreshBackups();
  }, [refreshBackups]);

  const totalSize = backups.reduce((sum, item) => sum + item.size, 0);

  const create = async () => {
    setBusy(true);
    await createBackup(label.trim() || undefined);
    setLabel('');
    setBusy(false);
  };

  const doRestore = async (fileName: string) => {
    setBusy(true);
    await restoreBackup(fileName);
    setBusy(false);
  };

  const doDelete = async (fileName: string) => {
    setBusy(true);
    await deleteBackup(fileName);
    setBusy(false);
  };

  return (
    <div className="page backups-page">
      <div className="page-header">
        <div>
          <span className="eyebrow">النسخ الاحتياطي</span>
          <h1>بياناتك محفوظة محلياً وبأمان</h1>
          <p>تُحفظ نسخة تلقائية قبل التوليد والاستعادة، ويمكنك إنشاء نسخ مسماة وتصدير المشروع بالكامل.</p>
        </div>
        <div className="page-header-actions">
          <Button variant="secondary" icon="upload" onClick={() => void importProject()}>استيراد مشروع</Button>
          <Button
            variant="secondary"
            icon="upload"
            onClick={() =>
              setConfirm({
                kind: 'xml',
                fileName: '',
                title: 'استيراد بيانات XML للجداول',
                message:
                  'اختر ملف XML لبيانات الجداول. سيُستورد المشروع الحالي كاملاً (المواد والمعلمين والشعب والقاعات والحصص والتوزيع) بعد أخذ نسخة احتياطية من وضعك الحالي.'
              })
            }
          >
            استيراد ملف XML
          </Button>
          <Button variant="secondary" icon="download" onClick={() => void exportProject()}>تصدير المشروع</Button>
          <Button icon="plus" loading={busy} onClick={() => void create()}>نسخة جديدة</Button>
        </div>
      </div>

      <div className="dash-grid two-one">
        <Card>
          <SectionHead
            title="إنشاء نسخة احتياطية"
            subtitle="تُخزّن نسخة كاملة من البيانات والجدول في مجلد التطبيق"
            icon="archive"
            actions={<Badge tone={project.settings.autoBackup ? 'success' : 'warning'} dot>{project.settings.autoBackup ? 'تلقائي مفعّل' : 'تلقائي معطّل'}</Badge>}
          />
          <div className="form-grid">
            <Field label="اسم النسخة" hint="مثال: قبل اعتماد جدول الفصل الأول">
              <TextInput value={label} onChange={(event) => setLabel(event.target.value)} placeholder="نسخة يدوية" />
            </Field>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 9 }}>
              <Button icon="archive" loading={busy} onClick={() => void create()} style={{ flex: 1 }}>
                حفظ نسخة الآن
              </Button>
              <Button variant="secondary" icon="clock" onClick={() => void refreshBackups()} title="تحديث القائمة" />
            </div>
          </div>
          <div className="row-between" style={{ marginTop: 14 }}>
            <Toggle
              checked={project.settings.autoBackup}
              onChange={(value) =>
                mutate((draft) => {
                  draft.settings.autoBackup = value;
                })
              }
              label="نسخة تلقائية قبل كل توليد"
              hint="يُحفظ الوضع السابق تلقائياً قبل العمليات الكبيرة"
            />
          </div>
          <div className="storage-path" style={{ marginTop: 14 }}>
            <Icon name="folder" size={15} />
            <span>{appInfo?.dataDir ?? '—'}</span>
            <Button size="sm" variant="ghost" icon="folder" onClick={() => void window.jadawel.openDataFolder()}>
              فتح
            </Button>
          </div>
        </Card>

        <Card>
          <SectionHead title="حالة المشروع" subtitle="ملخص ما ستحتويه النسخة" icon="shield" />
          <div className="metric-tiles">
            <div className="metric-tile">
              <span>الحصص المجدولة</span>
              <strong>{latn(project.placements.length)}</strong>
              <small>فترة موزعة</small>
            </div>
            <div className="metric-tile">
              <span>إجمالي النسخ</span>
              <strong>{latn(backups.length)}</strong>
              <small>{formatBytes(totalSize)}</small>
            </div>
            <div className="metric-tile">
              <span>آخر تعديل</span>
              <strong style={{ fontSize: 12 }}>{relativeTime(project.meta.updatedAt)}</strong>
              <small>حفظ تلقائي محلي</small>
            </div>
            <div className="metric-tile">
              <span>آخر نسخة</span>
              <strong style={{ fontSize: 12 }}>{backups[0] ? relativeTime(backups[0].createdAt) : 'لا يوجد'}</strong>
              <small>{backups[0]?.label ?? 'أنشئ أول نسخة'}</small>
            </div>
          </div>
          <div className="info-banner" style={{ marginTop: 12 }}>
            <Icon name="info" size={15} />
            <span>
              عند استعادة أي نسخة، ينشئ التطبيق أولاً نسخة تلقائية من الوضع الحالي حتى تستطيع الرجوع عنه.
            </span>
          </div>
          <Button variant="soft" size="sm" icon="folder" className="full-width" style={{ marginTop: 10 }} onClick={() => void window.jadawel.openBackupsFolder()}>
            فتح مجلد النسخ الاحتياطي
          </Button>
        </Card>
      </div>

      <Card>
        <SectionHead
          title="النسخ المحفوظة"
          subtitle={`${latn(backups.length)} نسخة · ${formatBytes(totalSize)}`}
          icon="archive"
          actions={<Button size="sm" variant="ghost" icon="refresh" onClick={() => void refreshBackups()}>تحديث</Button>}
        />
        {backups.length ? (
          <div className="backup-grid">
            {backups.map((backup, index) => (
              <div className="backup-card" key={backup.fileName} style={{ animationDelay: `${index * 30}ms` }}>
                <div className="backup-head">
                  <span className="backup-icon"><Icon name="file" size={17} /></span>
                  <div className="backup-info">
                    <strong>{backup.label}</strong>
                    <small>{backup.schoolName}</small>
                  </div>
                  <Badge tone={backup.sessions > 0 ? 'success' : 'neutral'}>
                    {latn(backup.sessions)} حصة
                  </Badge>
                </div>
                <div className="backup-facts">
                  <span><Icon name="clock" size={12} /> {formatDateTime(backup.createdAt)}</span>
                  <span><Icon name="archive" size={12} /> {formatBytes(backup.size)}</span>
                  {backup.generatedAt ? <span><Icon name="sparkles" size={12} /> جدول مولّد</span> : null}
                </div>
                <div className="backup-actions">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon="refresh"
                    onClick={() =>
                      setConfirm({
                        kind: 'restore',
                        fileName: backup.fileName,
                        title: 'استعادة النسخة الاحتياطية',
                        message: `سيتم استبدال المشروع الحالي بمحتوى «${backup.label}» بتاريخ ${formatDateTime(backup.createdAt)}. ستُنشأ نسخة تلقائية من الوضع الحالي أولاً.`
                      })
                    }
                  >
                    استعادة
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon="trash"
                    onClick={() =>
                      setConfirm({
                        kind: 'delete',
                        fileName: backup.fileName,
                        title: 'حذف النسخة الاحتياطية',
                        message: `سيتم حذف «${backup.label}» نهائياً. لا يمكن التراجع عن حذف ملف النسخة.`
                      })
                    }
                  >
                    حذف
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon="archive"
            title="لا توجد نسخ احتياطية بعد"
            description="أنشئ نسخة الآن قبل تجربة تغييرات كبيرة على الجدول أو البيانات."
            action={<Button size="sm" icon="plus" onClick={() => void create()}>إنشاء أول نسخة</Button>}
          />
        )}
      </Card>

      <Card>
        <SectionHead
          title="استيراد بيانات XML للجداول كاملة"
          subtitle="يقرأ ملف XML لبيانات الجداول ويستورد قاعدة البيانات والجدول معاً"
          icon="upload"
          actions={<Badge tone="info" dot>بيانات كاملة</Badge>}
        />
        <div className="dash-grid one-one">
          <div className="stack">
            <div className="info-banner">
              <Icon name="info" size={15} />
              <span>
                اختر ملف XML لبيانات الجداول،
                ثم استورد الملف الناتج هنا. يُستورد الصفوف والمواد والمعلمون والشعب والمجموعات والقاعات
                والحصص الأسبوعية وتوزيع الجدول، مع ربط الحصص المشتركة كما هي في الملف.
              </span>
            </div>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <Button
                variant="secondary"
                icon="upload"
                onClick={() =>
                  setConfirm({
                    kind: 'xml',
                    fileName: '',
                    title: 'استيراد بيانات XML للجداول',
                    message:
                      'اختر ملف XML لبيانات الجداول. سيُستورد المشروع الحالي كاملاً بعد أخذ نسخة احتياطية من وضعك الحالي.'
                  })
                }
              >
                اختيار ملف XML واستيراده
              </Button>
              <Badge tone="neutral">XML للجداول</Badge>
            </div>
            <span className="muted small">
              لا يستورد التطبيق ملفات المشاريع الداخلية؛ صيغة XML هي صيغة التصدير الكاملة.
              الملفات غير الصالحة تُرفض برسالة واضحة دون المساس بمشروعك.
            </span>
          </div>
          <div className="stack">
            {lastTimetableXmlImportReport ? (
              <>
                <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <Badge tone="success">{latn(lastTimetableXmlImportReport.counts.subjects)} مادة</Badge>
                  <Badge tone="success">{latn(lastTimetableXmlImportReport.counts.teachers)} معلماً</Badge>
                  <Badge tone="success">{latn(lastTimetableXmlImportReport.counts.classes)} شعبة</Badge>
                  <Badge tone="success">{latn(lastTimetableXmlImportReport.counts.classrooms)} قاعة</Badge>
                  <Badge tone="info">{latn(lastTimetableXmlImportReport.counts.lessons)} حصة أسبوعية</Badge>
                  <Badge tone="info">{latn(lastTimetableXmlImportReport.counts.placements)} توزيعاً</Badge>
                  {lastTimetableXmlImportReport.counts.sourceLessons !==
                  lastTimetableXmlImportReport.counts.lessons ? (
                    <Badge tone="neutral">
                      {latn(lastTimetableXmlImportReport.counts.sourceLessons)} سطر حصص في ملف XML
                    </Badge>
                  ) : null}
                  {lastTimetableXmlImportReport.counts.pendingSessions ? (
                    <Badge tone="warning">
                      {latn(lastTimetableXmlImportReport.counts.pendingSessions)} حصة غير موزعة
                    </Badge>
                  ) : null}
                </div>
                <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <Badge tone="neutral">{lastTimetableXmlImportReport.format}</Badge>
                  {lastTimetableXmlImportReport.formatVersion ? (
                    <Badge tone="neutral">الإصدار {lastTimetableXmlImportReport.formatVersion}</Badge>
                  ) : null}
                  <Badge tone="neutral">{lastTimetableXmlImportReport.encoding}</Badge>
                  <Badge tone="neutral">{lastTimetableXmlImportReport.fileName}</Badge>
                </div>
                <div className="stack" style={{ gap: 6 }}>
                  {lastTimetableXmlImportReport.warnings.map((warning, index) => (
                    <span className="muted small" key={`${index}-${warning}`}>
                      <Icon name="info" size={12} /> {warning}
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <div className="info-banner">
                <Icon name="school" size={15} />
                <span>
                  لم يتم استيراد ملف XML بعد. بعد الاستيراد ستظهر هنا تفاصيل ما تم قراءته والملاحظات المهمة.
                </span>
              </div>
            )}
          </div>
        </div>
      </Card>

      <div className="dash-grid one-one">
        <Card>
          <SectionHead title="الاستيراد والتصدير" subtitle="نقل المشروع بين الأجهزة أو أرشفته خارج التطبيق" icon="upload" />
          <div className="stack">
            <div className="info-banner">
              <Icon name="download" size={15} />
              <span>التصدير يحفظ ملف JSON يحتوي البيانات والجدول والإعدادات. يمكن استيراده لاحقاً أو على جهاز آخر.</span>
            </div>
            <div className="row">
              <Button variant="secondary" icon="download" onClick={() => void exportProject()}>تصدير المشروع كاملاً</Button>
              <Button variant="secondary" icon="upload" onClick={() => void importProject()}>استيراد ملف مشروع</Button>
            </div>
            <span className="muted small">
              قبل الاستيراد تُنشأ نسخة تلقائية من المشروع الحالي حمايةً لك.
            </span>
          </div>
        </Card>

        <Card>
          <SectionHead title="الاستعادة الذكية" subtitle="ماذا يحدث عند تعطّل ملف المشروع؟" icon="shield" />
          <div className="stack">
            <div className="info-banner">
              <Icon name="shield" size={15} />
              <span>
                يحفظ التطبيق الملف الأساسي بطريقة آمنة (كتابة ثم استبدال)، ويحتفظ بنسخة من الملف السابق.
                إذا تعذّرت قراءة الملف الأساسي عند التشغيل، يستعيد تلقائياً أحدث نسخة احتياطية سليمة.
              </span>
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <Badge tone="success" dot>حفظ آمن</Badge>
              <Badge tone="info" dot>نسخة قبل الاستعادة</Badge>
              <Badge tone="neutral" dot>نسخة قبل التوليد</Badge>
            </div>
            <Button
              variant="ghost"
              size="sm"
              icon="folder"
              onClick={() => {
                if (appInfo?.dataDir) void window.jadawel.revealFile(appInfo.dataDir);
                else toast('مسار البيانات غير متاح', 'warning');
              }}
            >
              عرض مجلد البيانات في المستكشف
            </Button>
          </div>
        </Card>
      </div>

      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          if (!confirm) return;
          if (confirm.kind === 'restore') void doRestore(confirm.fileName);
          else if (confirm.kind === 'xml') {
            setConfirm(null);
            void importTimetableXml();
          } else void doDelete(confirm.fileName);
        }}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={
          confirm?.kind === 'restore'
            ? 'استعادة النسخة'
            : confirm?.kind === 'xml'
              ? 'اختيار الملف واستيراده'
              : 'حذف نهائي'
        }
        danger={confirm?.kind === 'delete'}
        icon={confirm?.kind === 'restore' ? 'refresh' : confirm?.kind === 'xml' ? 'upload' : 'trash'}
      />
    </div>
  );
}
