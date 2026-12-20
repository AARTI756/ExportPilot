import React, { useEffect, useState } from 'react';
import { CopyCheck, CheckCircle2, Info, Trash2 } from 'lucide-react';
import { apiRequest } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { StatusBadge, emailStatusVariant } from '../ui/StatusBadge';
import { EmptyState } from '../ui/EmptyState';
import { Modal } from '../ui/Modal';
import type { DuplicateGroup } from '../../types/buyer';

export const DuplicatesPage: React.FC = () => {
  const { duplicateGroups, refreshAll, addToast } = useApp();
  const [selectedKeep, setSelectedKeep] = useState<Record<string, string>>({});
  const [confirmGroup, setConfirmGroup] = useState<DuplicateGroup | null>(null);

  useEffect(() => {
    setSelectedKeep((prev) => {
      const next = { ...prev };
      duplicateGroups.forEach((g) => {
        if (!next[g.id] || !g.records.some((r) => r.id === next[g.id])) {
          const preferred =
            g.records.find((r) => r.email_status === 'Verified email') ??
            g.records.find((r) => Boolean(r.email)) ??
            g.records[0];
          if (preferred) next[g.id] = preferred.id;
        }
      });
      return next;
    });
  }, [duplicateGroups]);

  const handleConfirmMerge = async () => {
    if (!confirmGroup) return;
    const keepId = selectedKeep[confirmGroup.id] ?? confirmGroup.records[0].id;
    const removeIds = confirmGroup.records
      .map((r) => r.id)
      .filter((id) => id !== keepId);

    try {
      await apiRequest('/api/buyers/duplicates/merge', {
        method: 'POST',
        body: JSON.stringify({ keepId, removeIds }),
      });
      setConfirmGroup(null);
      await refreshAll();
      addToast(
        'success',
        'Duplicates merged',
        `Retained primary company record and merged ${removeIds.length} duplicate(s) with source & contact history preserved.`
      );
    } catch (err) {
      addToast('error', 'Merge failed', err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-4 flex items-start gap-3">
        <Info className="w-4.5 h-4.5 text-blue-600 shrink-0 mt-0.5" />
        <div className="text-xs text-blue-900 leading-relaxed">
          <span className="font-semibold">Cross-Provider Deduplication:</span>{' '}
          Exact duplicates are automatically prevented on ingestion by Place ID, domain,
          and email. Fuzzy and secondary matches appear below for manual review and merging.
        </div>
      </div>

      {duplicateGroups.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="No duplicate groups pending review"
          description="All stored companies are unique across Place ID, domain, email, phone, and fuzzy name checks."
        />
      ) : (
        <div className="space-y-4">
          {duplicateGroups.map((group) => {
            const keepId = selectedKeep[group.id] ?? group.records[0].id;
            return (
              <div
                key={group.id}
                className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden"
              >
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <CopyCheck className="w-4 h-4 text-amber-600" />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          {group.matchType}
                        </span>
                        <StatusBadge variant="warning">
                          {group.records.length} records
                        </StatusBadge>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">{group.reason}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmGroup(group)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Merge Into Selected
                  </button>
                </div>

                <div className="divide-y divide-slate-100">
                  {group.records.map((rec) => {
                    const isSelected = keepId === rec.id;
                    return (
                      <label
                        key={rec.id}
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 cursor-pointer ${
                          isSelected ? 'bg-blue-50/40' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="radio"
                            name={`keep-${group.id}`}
                            checked={isSelected}
                            onChange={() =>
                              setSelectedKeep((prev) => ({ ...prev, [group.id]: rec.id }))
                            }
                            className="mt-1 text-blue-600"
                          />
                          <div className="text-xs space-y-0.5">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-slate-900">
                                {rec.company_name}
                              </span>
                              {isSelected && <StatusBadge variant="info">Retain</StatusBadge>}
                            </div>
                            <p className="text-slate-600">
                              {[rec.city, rec.state, rec.country].filter(Boolean).join(', ')} •{' '}
                              {rec.provider_source}
                            </p>
                            <p className="text-slate-500">
                              Email: {rec.email || '—'} • Website: {rec.website || '—'}
                            </p>
                          </div>
                        </div>
                        <StatusBadge variant={emailStatusVariant(rec.email_status)} dot>
                          {rec.email_status}
                        </StatusBadge>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={!!confirmGroup}
        onClose={() => setConfirmGroup(null)}
        title="Confirm Duplicate Merge"
        maxWidth="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmGroup(null)}
              className="px-3.5 py-2 rounded-lg text-xs border border-slate-200 text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmMerge}
              className="px-3.5 py-2 rounded-lg text-xs bg-blue-600 text-white hover:bg-blue-700"
            >
              Confirm Merge
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Merge {confirmGroup ? confirmGroup.records.length - 1 : 0} duplicate record(s)
          into the selected primary company? All linked contacts and source provenance
          records will be preserved.
        </p>
      </Modal>
    </div>
  );
};
