import React, { useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { Sidebar } from './components/layout/Sidebar';
import { Topbar } from './components/layout/Topbar';
import { ToastContainer } from './components/ui/ToastContainer';
import { AuthPage } from './components/auth/AuthPage';
import { OverviewPage } from './components/pages/OverviewPage';
import { DiscoveryPage } from './components/pages/DiscoveryPage';
import { DatabasePage } from './components/pages/DatabasePage';
import { ValidationPage } from './components/pages/ValidationPage';
import { ClassificationPage } from './components/pages/ClassificationPage';
import { DuplicatesPage } from './components/pages/DuplicatesPage';
import { OutreachPage } from './components/pages/OutreachPage';
import { CampaignsPage } from './components/pages/CampaignsPage';
import { ReportsPage } from './components/pages/ReportsPage';
import { SettingsPage } from './components/pages/SettingsPage';

const DashboardShell: React.FC = () => {
  const { user, authLoading, activeSection } = useApp();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Verifying session...
      </div>
    );
  }

  if (!user) {
    return <AuthPage />;
  }

  const renderSection = () => {
    switch (activeSection) {
      case 'overview':
        return <OverviewPage />;
      case 'discovery':
        return <DiscoveryPage />;
      case 'database':
        return <DatabasePage />;
      case 'validation':
        return <ValidationPage />;
      case 'classification':
        return <ClassificationPage />;
      case 'duplicates':
        return <DuplicatesPage />;
      case 'outreach':
        return <OutreachPage />;
      case 'campaigns':
        return <CampaignsPage />;
      case 'reports':
        return <ReportsPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <OverviewPage />;
    }
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />
      <div className="flex-1 flex flex-col min-w-0">
        <Topbar onOpenMobile={() => setMobileOpen(true)} />
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {renderSection()}
        </main>
      </div>
    </div>
  );
};

export function App() {
  return (
    <AppProvider>
      <DashboardShell />
      <ToastContainer />
    </AppProvider>
  );
}

export default App;
