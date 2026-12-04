import React, { Component, useEffect, type ReactNode } from 'react';
import { useAppStore, type PageKey } from './store/useAppStore';
import { Sidebar } from './components/Sidebar';
import { TitleBar, Topbar } from './components/Chrome';
import { ToastHost, Button } from './components/ui';
import { GenerationOverlay } from './components/GenerationOverlay';
import { Icon } from './components/Icon';
import { DashboardPage } from './pages/Dashboard';
import { TimetablePage } from './pages/Timetable';
import { DataPage } from './pages/Data';
import { LessonsPage } from './pages/Lessons';
import { ConstraintsPage } from './pages/Constraints';
import { AnalysisPage } from './pages/Analysis';
import { BackupsPage } from './pages/Backups';
import { SettingsPage } from './pages/Settings';

function BootScreen({ error }: { error?: string | null }) {
  return (
    <div className="boot-screen">
      <div className="boot-card">
        <span className="boot-logo">
          <span className="boot-grid">
            {Array.from({ length: 9 }).map((_, index) => (
              <i key={index} style={{ animationDelay: `${index * 45}ms` }} />
            ))}
          </span>
        </span>
        <h1>جداول</h1>
        {error ? (
          <div className="boot-error">
            <p>تعذّر تحميل بيانات المشروع.</p>
            <div className="info-banner is-danger">
              <Icon name="alert" size={17} />
              <span>{error}</span>
            </div>
            <Button variant="secondary" icon="refresh" onClick={() => window.location.reload()}>
              إعادة المحاولة
            </Button>
          </div>
        ) : (
          <>
            <p>نُجهّز مساحة العمل…</p>
            <span className="boot-bar">
              <span />
            </span>
          </>
        )}
      </div>
    </div>
  );
}

class PageBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('Page error', error);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="page">
          <div className="info-banner is-danger">
            <Icon name="alert" size={18} />
            <span>
              حدث خطأ غير متوقع في هذه الصفحة: {this.state.error.message}
              <br />
              <button
                className="btn btn-sm btn-secondary"
                style={{ marginTop: 8 }}
                onClick={() => this.setState({ error: null })}
              >
                إعادة المحاولة
              </button>
            </span>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const PAGES: Record<PageKey, React.ComponentType> = {
  dashboard: DashboardPage,
  timetable: TimetablePage,
  lessons: LessonsPage,
  data: DataPage,
  constraints: ConstraintsPage,
  analysis: AnalysisPage,
  backups: BackupsPage,
  settings: SettingsPage
};

function PageHost() {
  const page = useAppStore((state) => state.page);
  const Current = PAGES[page] ?? DashboardPage;
  return (
    <PageBoundary key={page}>
      <Current />
    </PageBoundary>
  );
}

export function App() {
  const init = useAppStore((state) => state.init);
  const initialized = useAppStore((state) => state.initialized);
  const initError = useAppStore((state) => state.initError);
  const project = useAppStore((state) => state.project);
  const theme = useAppStore((state) => state.theme);
  const page = useAppStore((state) => state.page);
  const generate = useAppStore((state) => state.generate);
  const generation = useAppStore((state) => state.generation);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (typing) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'g') {
        event.preventDefault();
        if (!generation.running) void generate({ quality: 'balanced' });
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void useAppStore.getState().createBackup();
      }
      if (event.key === 'F5' && event.ctrlKey) {
        event.preventDefault();
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [generate, generation.running]);

  if (!initialized) return <BootScreen />;
  if (initError) return <BootScreen error={initError} />;
  if (!project) return <BootScreen />;

  return (
    <div className="app-frame" data-page={page}>
      <TitleBar />
      <div className="app-body">
        <Sidebar />
        <main className="main">
          <Topbar />
          <div className="content" id="content-scroll">
            <PageHost />
          </div>
        </main>
      </div>
      <GenerationOverlay />
      <ToastHost />
    </div>
  );
}
