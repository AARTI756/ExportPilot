import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, CheckCircle2, AlertCircle, Clock, RefreshCw, Play, ChevronDown } from 'lucide-react';
import { apiRequest } from '../../api/client';
import type { ProviderInfo } from '../../types/buyer';
import { useApp } from '../../context/AppContext';

const MONITORED_KEYS = ['osm_overpass', 'serpapi', 'apify', 'gemini', 'firecrawl', 'smtp', 'database'];

function getBadgeStyle(status: string): {
  dot: string;
  badge: string;
  label: string;
} {
  const s = status.toLowerCase();
  if (s === 'connected') {
    return {
      dot: 'bg-emerald-500',
      badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      label: 'Connected',
    };
  }
  if (
    s === 'error' ||
    s === 'disconnected' ||
    s.includes('authentication error') ||
    s.includes('rate limited') ||
    s.includes('usage limit') ||
    s.includes('temporarily unavailable') ||
    s.includes('temporary service error')
  ) {
    return {
      dot: 'bg-rose-500',
      badge: 'bg-rose-50 text-rose-700 border-rose-200',
      label: status,
    };
  }
  if (s.includes('not configured')) {
    return {
      dot: 'bg-slate-400',
      badge: 'bg-slate-100 text-slate-600 border-slate-200',
      label: 'Not Configured',
    };
  }
  return {
    dot: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    label: status.includes('untested') ? 'Review / Untested' : status,
  };
}

function formatTime(iso?: string): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Never';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export const ApiStatusPanel: React.FC = () => {
  const { addToast } = useApp();
  const [open, setOpen] = useState(false);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [testingAll, setTestingAll] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const loadStatuses = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ providers: ProviderInfo[] }>('/api/settings/providers');
      setProviders(res.providers.filter((p) => MONITORED_KEYS.includes(p.key)));
    } catch {
      // silent background load failure
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatuses();
    const timer = window.setInterval(() => {
      void loadStatuses();
    }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [loadStatuses]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const handleTestOne = async (key: string) => {
    setTestingKey(key);
    try {
      const res = await apiRequest<ProviderInfo & { provider: string }>(
        `/api/settings/providers/${key}/test`,
        { method: 'POST' }
      );
      setProviders((prev) =>
        prev.map((p) =>
          p.key === key
            ? {
                ...p,
                status: res.status,
                message: res.message,
                lastCheckedAt: res.lastCheckedAt,
                lastSuccessfulRequest: res.lastSuccessfulRequest ?? p.lastSuccessfulRequest,
                quotaNote: res.quotaNote ?? p.quotaNote,
              }
            : p
        )
      );
      addToast(
        res.status === 'Connected' ? 'success' : 'warning',
        `${res.provider}: ${res.status}`,
        res.message
      );
    } catch (err) {
      addToast('error', 'Connection test failed', err instanceof Error ? err.message : undefined);
    } finally {
      setTestingKey(null);
    }
  };

  const handleTestAll = async () => {
    setTestingAll(true);
    try {
      const res = await apiRequest<{
        testedAt: string;
        results: (ProviderInfo & { key: string; provider: string })[];
      }>('/api/settings/providers/test-all', { method: 'POST' });

      setProviders((prev) =>
        prev.map((p) => {
          const match = res.results.find((r) => r.key === p.key);
          if (!match) return p;
          return {
            ...p,
            status: match.status,
            message: match.message,
            lastCheckedAt: match.lastCheckedAt,
            lastSuccessfulRequest: match.lastSuccessfulRequest ?? p.lastSuccessfulRequest,
            quotaNote: match.quotaNote ?? p.quotaNote,
          };
        })
      );
      const okCount = res.results.filter((r) => r.status === 'Connected').length;
      addToast(
        okCount === res.results.length ? 'success' : 'info',
        'All API Connections Tested',
        `${okCount} of ${res.results.length} monitored services connected.`
      );
    } catch (err) {
      addToast('error', 'Test All failed', err instanceof Error ? err.message : undefined);
    } finally {
      setTestingAll(false);
    }
  };

  const connectedCount = providers.filter((p) => p.status === 'Connected').length;
  const errorCount = providers.filter((p) => ['Error', 'Disconnected'].includes(p.status)).length;
  const untestedCount = providers.filter((p) => p.status.includes('untested')).length;

  const overallDot =
    errorCount > 0
      ? 'bg-rose-500'
      : untestedCount > 0
      ? 'bg-amber-500'
      : connectedCount > 0
      ? 'bg-emerald-500'
      : 'bg-slate-400';

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
        title="Global API & Service Health"
      >
        <span className={`w-2 h-2 rounded-full ${overallDot}`} />
        <Activity className="w-3.5 h-3.5 text-slate-500 hidden sm:inline" />
        <span className="hidden md:inline">API Status</span>
        <span className="text-[11px] text-slate-500 font-semibold">
          {connectedCount}/{MONITORED_KEYS.length}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-[360px] sm:w-[420px] max-w-[92vw] bg-white rounded-xl border border-slate-200 shadow-xl z-50 overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-slate-900">
                API & Service Health Monitor
              </h3>
              <p className="text-[11px] text-slate-500">
                Live backend connectivity (no credentials exposed)
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void loadStatuses()}
                disabled={loading}
                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                title="Refresh cached status"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={handleTestAll}
                disabled={testingAll}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-[11px] font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                <Play className="w-3 h-3" />
                {testingAll ? 'Testing...' : 'Test All Connections'}
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
            {providers.map((p) => {
              const style = getBadgeStyle(p.status);
              const isTesting = testingKey === p.key || testingAll;
              return (
                <div key={p.key} className="p-3.5 space-y-1.5 hover:bg-slate-50/70">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${style.dot}`} />
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {p.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium ${style.badge}`}
                      >
                        {p.status === 'Connected' ? (
                          <CheckCircle2 className="w-2.5 h-2.5" />
                        ) : ['Error', 'Disconnected'].includes(p.status) ? (
                          <AlertCircle className="w-2.5 h-2.5" />
                        ) : (
                          <Clock className="w-2.5 h-2.5" />
                        )}
                        {style.label}
                      </span>
                      <button
                        type="button"
                        disabled={isTesting}
                        onClick={() => void handleTestOne(p.key)}
                        className="px-2 py-0.5 rounded border border-slate-200 bg-white text-[10px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        {testingKey === p.key ? '...' : 'Test'}
                      </button>
                    </div>
                  </div>

                  {p.message && (
                    <p className="text-[11px] text-slate-600 leading-snug break-words">
                      {p.message}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-500">
                    <span>Last checked: {formatTime(p.lastCheckedAt)}</span>
                    <span>Last ok: {formatTime(p.lastSuccessfulRequest)}</span>
                    {p.quotaNote && (
                      <span className="text-blue-700 font-medium">{p.quotaNote}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
