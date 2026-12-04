import React, { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { useAppStore, type PageKey } from '../store/useAppStore';
import { relativeTime } from '../lib/format';
import { Button } from './ui';

export const pageMeta: Record<PageKey, { title: string; subtitle: string }> = {
  dashboard: { title: 'لوحة التحكم', subtitle: 'نظرة شاملة على أسبوعك الدراسي' },
  timetable: { title: 'الجدول الأسبوعي', subtitle: 'استعرض الحصص وحرّرها واطبعها' },
  lessons: { title: 'حصص المنهج', subtitle: 'حدّد نصاب كل شعبة ومعلّميها' },
  data: { title: 'بيانات المدرسة', subtitle: 'الشعب والمعلمون والمواد والقاعات' },
  constraints: { title: 'القيود والعلاقات', subtitle: 'اضبط التوفر والحدود وقواعد التوزيع' },
  analysis: { title: 'التحليل والجودة', subtitle: 'تحقّق من صحة الجدول وحسّن توزيعه' },
  backups: { title: 'النسخ الاحتياطي', subtitle: 'احفظ مشروعك واستعده بأمان' },
  settings: { title: 'الإعدادات', subtitle: 'هوية المدرسة وأيام الدراسة ومحرك الجدولة' }
};

export function TitleBar() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    let dispose: (() => void) | undefined;
    void window.jadawel.window.isMaximized().then(setMaximized);
    dispose = window.jadawel.window.onMaximized(setMaximized);
    return () => dispose?.();
  }, []);

  return (
    <div className="titlebar" onDoubleClick={() => void window.jadawel.window.toggleMaximize()}>
      <div className="titlebar-start">
        <span className="titlebar-mark">
          <span />
          <span />
          <span />
          <span />
        </span>
        <span className="titlebar-name">جداول</span>
        <span className="titlebar-divider" />
        <span className="titlebar-caption">منصة الجدول المدرسي</span>
      </div>
      <div className="titlebar-end">
        <button
          className="win-btn"
          onClick={() => void window.jadawel.window.minimize()}
          title="تصغير"
          aria-label="تصغير"
        >
          <Icon name="minimize" size={15} />
        </button>
        <button
          className="win-btn"
          onClick={() => void window.jadawel.window.toggleMaximize()}
          title={maximized ? 'استعادة' : 'تكبير'}
          aria-label={maximized ? 'استعادة' : 'تكبير'}
        >
          <Icon name={maximized ? 'copy' : 'maximize'} size={13} />
        </button>
        <button
          className="win-btn win-close"
          onClick={() => void window.jadawel.window.close()}
          title="إغلاق"
          aria-label="إغلاق"
        >
          <Icon name="close" size={15} />
        </button>
      </div>
    </div>
  );
}

export function Topbar() {
  const page = useAppStore((state) => state.page);
  const project = useAppStore((state) => state.project);
  const saving = useAppStore((state) => state.saving);
  const lastSavedAt = useAppStore((state) => state.lastSavedAt);
  const generate = useAppStore((state) => state.generate);
  const generation = useAppStore((state) => state.generation);
  const createBackup = useAppStore((state) => state.createBackup);
  const setPage = useAppStore((state) => state.setPage);

  const meta = pageMeta[page];
  return (
    <header className="topbar">
      <div className="topbar-title">
        <span className="topbar-eyebrow">جداول / {meta.title}</span>
        <h2>{meta.title}</h2>
      </div>
      <div className="topbar-actions">
        <span className={`save-chip ${saving ? 'is-saving' : ''}`} title="يُحفظ التغيير تلقائياً">
          <span className="save-dot" />
          {saving ? 'جارٍ الحفظ…' : relativeTime(lastSavedAt)}
        </span>
        <button className="icon-btn topbar-icon" onClick={() => void createBackup()} title="نسخة احتياطية سريعة">
          <Icon name="archive" size={18} />
        </button>
        <button className="icon-btn topbar-icon" onClick={() => setPage('backups')} title="النسخ الاحتياطي">
          <Icon name="clock" size={18} />
        </button>
        <Button
          icon="sparkles"
          size="sm"
          loading={generation.running && generation.kind === 'generate'}
          onClick={() => void generate({ quality: 'balanced' })}
          disabled={!project || generation.running}
        >
          توليد الجدول
        </Button>
      </div>
      {generation.running ? (
        <div className="topbar-progress" style={{ width: `${generation.progress}%` }} />
      ) : null}
    </header>
  );
}
