import React from 'react';
import {
  LayoutDashboard,
  Search,
  Database,
  MailCheck,
  Sparkles,
  CopyCheck,
  Send,
  History,
  BarChart3,
  Settings,
  ChevronLeft,
  ChevronRight,
  Compass,
  X,
} from 'lucide-react';
import type { NavSection } from '../../types/buyer';
import { useApp } from '../../context/AppContext';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  badgeTone?: 'neutral' | 'amber';
}

export const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}) => {
  const { activeSection, setActiveSection, buyers, duplicateGroups } = useApp();

  const navItems: NavItem[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'discovery', label: 'Buyer Discovery', icon: Search },
    {
      id: 'database',
      label: 'Buyer Database',
      icon: Database,
      badge: buyers.length,
      badgeTone: 'neutral',
    },
    { id: 'validation', label: 'Email Validation', icon: MailCheck },
    { id: 'classification', label: 'AI Classification', icon: Sparkles },
    {
      id: 'duplicates',
      label: 'Duplicate Detection',
      icon: CopyCheck,
      badge: duplicateGroups.length > 0 ? duplicateGroups.length : undefined,
      badgeTone: 'amber',
    },
    { id: 'outreach', label: 'Outreach Studio', icon: Send },
    { id: 'campaigns', label: 'Campaign History', icon: History },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const handleSelect = (id: NavSection) => {
    setActiveSection(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      {/* Brand */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Compass className="w-4.5 h-4.5" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 tracking-tight truncate">
                ExportPilot
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                Buyer Intelligence
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleCollapse}
          className="hidden lg:flex p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <ChevronLeft className="w-4 h-4" />
          )}
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Corridor pill */}
      {!collapsed && (
        <div className="px-3 pt-3 pb-1">
          <div className="px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200/80 text-xs">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Active Export Corridor
            </div>
            <div className="mt-0.5 font-medium text-slate-700 truncate">
              India → United States
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              Product: Singing Bowls
            </div>
          </div>
        </div>
      )}

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                active
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-blue-600' : 'text-slate-400'
                  }`}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </div>

              {!collapsed && item.badge !== undefined && (
                <span
                  className={`px-1.5 py-0.5 text-[11px] font-medium rounded-md ${
                    item.badgeTone === 'amber'
                      ? 'bg-amber-100 text-amber-800'
                      : active
                      ? 'bg-blue-100 text-blue-700'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer */}
      {!collapsed && (
        <div className="p-3 border-t border-slate-200 text-[11px] text-slate-500">
          <div className="flex items-center justify-between">
            <span className="font-medium text-slate-700">Prototype Mode</span>
            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium">
              LocalStorage
            </span>
          </div>
          <p className="mt-1 text-slate-400">
            External APIs are simulated. Data persists in your browser.
          </p>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 ${
          collapsed ? 'w-[68px]' : 'w-64'
        }`}
      >
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
          />
          <div className="relative w-64 max-w-[80vw] h-full z-10">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};
