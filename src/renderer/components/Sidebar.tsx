import React from 'react';
import { Icon, type IconName } from './Icon';
import { useAppStore, type PageKey } from '../store/useAppStore';

const navGroups: { label: string; items: { key: PageKey; label: string; icon: IconName }[] }[] = [
  {
    label: 'مساحة العمل',
    items: [
      { key: 'dashboard', label: 'لوحة التحكم', icon: 'dashboard' },
      { key: 'timetable', label: 'الجدول الأسبوعي', icon: 'calendar' },
      { key: 'lessons', label: 'حصص المنهج', icon: 'lessons' }
    ]
  },
  {
    label: 'بيانات المدرسة',
    items: [
      { key: 'data', label: 'الشعب والمعلمين', icon: 'book' },
      { key: 'constraints', label: 'القيود والعلاقات', icon: 'sliders' },
      { key: 'analysis', label: 'التحليل والجودة', icon: 'chart' }
    ]
  },
  {
    label: 'النظام',
    items: [
      { key: 'backups', label: 'النسخ الاحتياطي', icon: 'archive' },
      { key: 'settings', label: 'الإعدادات', icon: 'settings' }
    ]
  }
];

export function Sidebar() {
  const page = useAppStore((state) => state.page);
  const setPage = useAppStore((state) => state.setPage);
  const collapsed = useAppStore((state) => state.navCollapsed);
  const toggleNav = useAppStore((state) => state.toggleNav);
  const project = useAppStore((state) => state.project);
  const theme = useAppStore((state) => state.theme);
  const setTheme = useAppStore((state) => state.setTheme);
  const generation = useAppStore((state) => state.generation);
  const appInfo = useAppStore((state) => state.appInfo);

  return (
    <aside className={`sidebar ${collapsed ? 'is-collapsed' : ''}`}>
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <span className="brand-grid">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
        </span>
        <span className="brand-text">
          <strong>جداول</strong>
          <small>الجدول المدرسي الذكي</small>
        </span>
      </div>

      <div className="school-chip">
        <span className="school-icon">
          <Icon name="school" size={18} />
        </span>
        <span className="school-meta">
          <strong>{project?.settings.schoolName ?? 'مدرستي'}</strong>
          <small>{project?.settings.academicYear ?? '—'}</small>
        </span>
      </div>

      <nav className="nav">
        {navGroups.map((group) => (
          <div className="nav-group" key={group.label}>
            <span className="nav-group-label">{group.label}</span>
            {group.items.map((item) => (
              <button
                key={item.key}
                className={`nav-item ${page === item.key ? 'is-active' : ''}`}
                onClick={() => setPage(item.key)}
                title={collapsed ? item.label : undefined}
              >
                <span className="nav-icon">
                  <Icon name={item.icon} size={20} />
                </span>
                <span className="nav-label">{item.label}</span>
                <span className="nav-active-bar" />
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="sidebar-foot">
        <div className={`gen-status ${generation.running ? 'is-running' : ''}`}>
          <span className="gen-dot" />
          <span>
            <strong>{generation.running ? 'جارٍ الحساب…' : 'محرك الجدولة جاهز'}</strong>
            <small>{generation.running ? generation.phase : 'يعمل دون إنترنت'}</small>
          </span>
        </div>
        <div className="sidebar-tools">
          <button
            className="theme-switch"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            title={theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}
          >
            <span className={`theme-option ${theme === 'light' ? 'is-active' : ''}`}>
              <Icon name="sun" size={16} />
            </span>
            <span className={`theme-option ${theme === 'dark' ? 'is-active' : ''}`}>
              <Icon name="moon" size={16} />
            </span>
          </button>
          <button className="icon-btn collapse-btn" onClick={toggleNav} title={collapsed ? 'توسيع القائمة' : 'طي القائمة'}>
            <Icon name={collapsed ? 'chevronLeft' : 'chevronRight'} size={17} />
          </button>
        </div>
        <span className="version">إصدار {appInfo?.version ?? '—'} · عربي بالكامل</span>
      </div>
    </aside>
  );
}
