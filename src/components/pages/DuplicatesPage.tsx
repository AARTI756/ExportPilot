import React, { useEffect, useState } from 'react';
import { CopyCheck, CheckCircle2, Info, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { StatusBadge, emailStatusVariant } from '../ui/StatusBadge';
import { EmptyState } from '../ui/EmptyState';
import { Modal } from '../ui/Modal';
import type { DuplicateGroup } from '../../types/buyer';

export const DuplicatesPage: React.FC = () => {
  const { duplicateGroups, resolveDuplicateGroup, addToast } = useApp();

  const [selectedKeep, setSelectedKeep] = useState<Record<string, string>>({});
  const [confirmGroup, setConfirmGroup] = useState<DuplicateGroup | null>(null);

  useEffect(() => {
    setSelectedKeep((prev) => {
      const next = { ...prev };
      duplicateGroups.forEach((g) => {
        if (!next[g.id] || !g.records.some((r) => r.id === next[g.id])) {
          // Default to the first record with valid email, or first record
          const preferred =
            g.records.find((r) => r.emailStatus === 'Valid format') ??
            g.records[0];
          next[g.id] = preferred.id;
        }
      });
      return next;
    });
  }, [duplicateGroups]);

  const handleConfirmResolve = () => {
    if (!confirmGroup) return;
    const keepId = selectedKeep[confirmGroup.id] ?? confirmGroup.records[0].id;
    const removeIds = confirmGroup.records
      .map((r) => r.id)
      .filter((id) => id !== keepId);

    resolveDuplicateGroup(keepId, removeIds, confirmGroup.matchType);
    addToast(
      'success',
      'Duplicate group resolved',
      `Retained record ${keepId} and removed ${removeIds.length} duplicate(s).`
    );
    setConfirmGroup(null);
  };

  return (
    <div className="space-y-5">
      {/* Explanation */}
      <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-4 flex items-start gap-3">
        <Info className="w-4.5 h-4.5 text-blue-600 shrink-0 mt-0.5" />
        <div className="text-xs text-blue-900 leading-relaxed">
          <span className="font-semibold">Manual Review Required:</span> ExportPilot
          detects potential duplicates using normalized email addresses, normalized
          website domains, and company name + country pairs. Records are never deleted
          automatically—select which record to retain for each group.
        </div>
      </div>

      {duplicateGroups.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title="No duplicate records detected"
          description="All records in your Buyer Database have unique emails, domains, and company + country combinations."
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
                          {group.matchType} Match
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
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Retain Selected & Remove Others
                  </button>
                </div>

                <div className="divide-y divide-slate-100">
                  {group.records.map((rec) => {
                    const isSelected = keepId === rec.id;
                    return (
                      <label
                        key={rec.id}
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3.5 cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-50/40' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="radio"
                            name={`keep-${group.id}`}
                            checked={isSelected}
                            onChange={() =>
                              setSelectedKeep((prev) => ({
                                ...prev,
                                [group.id]: rec.id,
                              }))
                            }
                            className="mt-1 text-blue-600"
                          />
                          <div className="text-xs space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-[11px] text-slate-500">
                                {rec.id}
                              </span>
                              <span className="font-semibold text-slate-900">
                                {rec.companyName}
                              </span>
                              {isSelected && (
                                <StatusBadge variant="info">Retain</StatusBadge>
                              )}
                            </div>
                            <p className="text-slate-600">
                              {rec.contactPerson} ({rec.designation}) • {rec.city},{' '}
                              {rec.state}, {rec.country}
                            </p>
                            <p className="text-slate-500">
                              Email: {rec.email || '—'} • Website:{' '}
                              {rec.website || '—'} • Source: {rec.leadSource}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 pl-6 sm:pl-0 shrink-0">
                          <StatusBadge
                            variant={emailStatusVariant(rec.emailStatus)}
                            dot
                          >
                            {rec.emailStatus}
                          </StatusBadge>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Confirmation Modal */}
      <Modal
        open={!!confirmGroup}
        onClose={() => setConfirmGroup(null)}
        title="Confirm Duplicate Resolution"
        maxWidth="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmGroup(null)}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmResolve}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-white bg-blue-600 hover:bg-blue-700"
            >
              Confirm Resolution
            </button>
          </>
        }
      >
        {confirmGroup && (
          <p className="text-sm text-slate-600">
            You are about to retain record{' '}
            <span className="font-semibold text-slate-900">
              {selectedKeep[confirmGroup.id]}
            </span>{' '}
            and remove{' '}
            <span className="font-semibold text-slate-900">
              {confirmGroup.records.length - 1}
            </span>{' '}
            duplicate record(s) from your local database.
          </p>
        )}
      </Modal>
    </div>
  );
};
