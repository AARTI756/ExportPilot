import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type {
  ActivityItem,
  Buyer,
  Campaign,
  CampaignRecipientResult,
  DuplicateGroup,
  NavSection,
  ToastMessage,
  ToastType,
} from '../types/buyer';
import {
  SAMPLE_ACTIVITIES,
  SAMPLE_BUYERS,
  SAMPLE_CAMPAIGNS,
} from '../data/sampleData';
import { validateEmailFormat } from '../utils/validation';
import { classifyBuyerRuleBased } from '../utils/classification';
import { detectDuplicates } from '../utils/duplicates';

const STORAGE_KEYS = {
  BUYERS: 'exportpilot_buyers_v1',
  CAMPAIGNS: 'exportpilot_campaigns_v1',
  ACTIVITIES: 'exportpilot_activities_v1',
};

interface AppContextValue {
  buyers: Buyer[];
  campaigns: Campaign[];
  activities: ActivityItem[];
  duplicateGroups: DuplicateGroup[];
  activeSection: NavSection;
  setActiveSection: (section: NavSection) => void;
  toasts: ToastMessage[];
  addToast: (type: ToastType, title: string, message?: string) => void;
  dismissToast: (id: string) => void;
  addBuyer: (buyer: Omit<Buyer, 'id' | 'dateAdded' | 'emailStatus'>) => Buyer;
  addBuyersBulk: (newBuyers: Buyer[], sourceLabel?: string) => void;
  updateBuyer: (buyer: Buyer) => void;
  deleteBuyer: (id: string) => void;
  validateAllEmails: () => { valid: number; invalid: number; missing: number };
  classifyAllBuyers: (onlyUnclassified?: boolean) => {
    b2b: number;
    individual: number;
    unclassified: number;
    updatedCount: number;
  };
  resolveDuplicateGroup: (keepId: string, removeIds: string[], reason: string) => void;
  saveCampaignDraft: (
    draft: Omit<
      Campaign,
      'id' | 'createdAt' | 'status' | 'simulatedSentCount' | 'failedCount' | 'results'
    >
  ) => Campaign;
  simulateSendCampaign: (
    payload: Omit<
      Campaign,
      'id' | 'createdAt' | 'status' | 'simulatedSentCount' | 'failedCount' | 'results' | 'sentAt'
    >
  ) => Campaign;
  simulateDraftCampaign: (campaignId: string) => Campaign | null;
  resetDemoData: () => void;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [buyers, setBuyers] = useState<Buyer[]>(() =>
    loadFromStorage<Buyer[]>(STORAGE_KEYS.BUYERS, SAMPLE_BUYERS)
  );
  const [campaigns, setCampaigns] = useState<Campaign[]>(() =>
    loadFromStorage<Campaign[]>(STORAGE_KEYS.CAMPAIGNS, SAMPLE_CAMPAIGNS)
  );
  const [activities, setActivities] = useState<ActivityItem[]>(() =>
    loadFromStorage<ActivityItem[]>(STORAGE_KEYS.ACTIVITIES, SAMPLE_ACTIVITIES)
  );
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.BUYERS, JSON.stringify(buyers));
    } catch {
      // ignore quota errors
    }
  }, [buyers]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.CAMPAIGNS, JSON.stringify(campaigns));
    } catch {
      // ignore quota errors
    }
  }, [campaigns]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.ACTIVITIES, JSON.stringify(activities));
    } catch {
      // ignore quota errors
    }
  }, [activities]);

  const duplicateGroups = useMemo(() => detectDuplicates(buyers), [buyers]);

  const addToast = (type: ToastType, title: string, message?: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, title, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  const dismissToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const logActivity = (
    type: ActivityItem['type'],
    title: string,
    description: string
  ) => {
    const item: ActivityItem = {
      id: `ACT-${Date.now().toString().slice(-6)}`,
      type,
      title,
      description,
      timestamp: new Date().toISOString(),
    };
    setActivities((prev) => [item, ...prev].slice(0, 30));
  };

  const addBuyer = (
    input: Omit<Buyer, 'id' | 'dateAdded' | 'emailStatus'>
  ): Buyer => {
    let candidateId = `EXP-${Math.floor(1020 + Math.random() * 8900)}`;
    while (buyers.some((b) => b.id === candidateId)) {
      candidateId = `EXP-${Math.floor(1020 + Math.random() * 8900)}`;
    }
    const newBuyer: Buyer = {
      ...input,
      id: candidateId,
      dateAdded: new Date().toISOString().slice(0, 10),
      emailStatus: validateEmailFormat(input.email),
    };
    setBuyers((prev) => [newBuyer, ...prev]);
    logActivity(
      'database',
      'Buyer added',
      `Added ${newBuyer.companyName} (${newBuyer.country}) via ${newBuyer.leadSource}.`
    );
    return newBuyer;
  };

  const addBuyersBulk = (newBuyers: Buyer[], sourceLabel = 'CSV Import') => {
    setBuyers((prev) => [...newBuyers, ...prev]);
    logActivity(
      'database',
      `${sourceLabel} completed`,
      `Added ${newBuyers.length} buyer record${newBuyers.length === 1 ? '' : 's'} to database.`
    );
  };

  const updateBuyer = (updated: Buyer) => {
    const withValidatedEmail: Buyer = {
      ...updated,
      emailStatus: validateEmailFormat(updated.email),
    };
    setBuyers((prev) =>
      prev.map((b) => (b.id === withValidatedEmail.id ? withValidatedEmail : b))
    );
    logActivity(
      'database',
      'Buyer updated',
      `Updated record for ${withValidatedEmail.companyName} (${withValidatedEmail.id}).`
    );
  };

  const deleteBuyer = (id: string) => {
    const target = buyers.find((b) => b.id === id);
    setBuyers((prev) => prev.filter((b) => b.id !== id));
    if (target) {
      logActivity(
        'database',
        'Buyer removed',
        `Deleted ${target.companyName} (${target.id}) from buyer database.`
      );
    }
  };

  const validateAllEmails = () => {
    let valid = 0;
    let invalid = 0;
    let missing = 0;

    const nextBuyers = buyers.map((b) => {
      const status = validateEmailFormat(b.email);
      if (status === 'Valid format') valid += 1;
      else if (status === 'Invalid format') invalid += 1;
      else missing += 1;
      return { ...b, emailStatus: status };
    });

    setBuyers(nextBuyers);

    logActivity(
      'validation',
      'Email format validation run',
      `Checked ${nextBuyers.length} records: ${valid} valid format, ${invalid} invalid format, ${missing} missing email.`
    );

    return { valid, invalid, missing };
  };

  const classifyAllBuyers = (onlyUnclassified = false) => {
    let b2b = 0;
    let individual = 0;
    let unclassified = 0;
    let updatedCount = 0;

    const nextBuyers = buyers.map((b) => {
      if (onlyUnclassified && b.classificationStatus !== 'Unclassified') {
        if (b.classificationStatus === 'B2B') b2b += 1;
        else if (b.classificationStatus === 'Individual') individual += 1;
        return b;
      }
      const res = classifyBuyerRuleBased(b);
      updatedCount += 1;
      if (res.buyerType === 'B2B') b2b += 1;
      else if (res.buyerType === 'Individual') individual += 1;
      else unclassified += 1;

      return {
        ...b,
        buyerType: res.buyerType,
        classificationStatus: res.buyerType,
        buyerCategory: res.buyerCategory,
        classificationReason: res.reason,
      };
    });

    setBuyers(nextBuyers);
    logActivity(
      'classification',
      'Rule-based classification completed',
      `Classified ${updatedCount} record(s): ${b2b} B2B, ${individual} Individual, ${unclassified} Unclassified.`
    );

    return { b2b, individual, unclassified, updatedCount };
  };

  const resolveDuplicateGroup = (
    keepId: string,
    removeIds: string[],
    reason: string
  ) => {
    const keepRecord = buyers.find((b) => b.id === keepId);
    setBuyers((prev) => prev.filter((b) => !removeIds.includes(b.id)));
    logActivity(
      'duplicate',
      'Duplicate group resolved',
      `Retained ${keepRecord?.companyName ?? keepId} and removed ${removeIds.length} duplicate record(s) (${reason}).`
    );
  };

  const saveCampaignDraft: AppContextValue['saveCampaignDraft'] = (draft) => {
    const campaign: Campaign = {
      ...draft,
      id: `CMP-${Math.floor(100 + Math.random() * 899)}`,
      status: 'Draft',
      simulatedSentCount: 0,
      failedCount: 0,
      createdAt: new Date().toISOString(),
      results: [],
    };
    setCampaigns((prev) => [campaign, ...prev]);
    logActivity(
      'outreach',
      'Campaign draft saved',
      `Saved draft "${campaign.name}" with ${campaign.recipientCount} selected recipient(s).`
    );
    return campaign;
  };

  const simulateSendCampaign: AppContextValue['simulateSendCampaign'] = (payload) => {
    const selectedBuyers = buyers.filter((b) => payload.recipientIds.includes(b.id));
    const results: CampaignRecipientResult[] = selectedBuyers.map((b) => {
      const emailStatus = validateEmailFormat(b.email);
      if (emailStatus === 'Valid format') {
        return {
          buyerId: b.id,
          companyName: b.companyName,
          contactPerson: b.contactPerson,
          email: b.email,
          status: 'Simulated sent',
        };
      }
      return {
        buyerId: b.id,
        companyName: b.companyName,
        contactPerson: b.contactPerson,
        email: b.email || '(missing)',
        status: 'Failed / Invalid',
        reason: emailStatus === 'Missing email' ? 'Missing email address' : 'Invalid email syntax',
      };
    });

    const simulatedSentCount = results.filter((r) => r.status === 'Simulated sent').length;
    const failedCount = results.filter((r) => r.status === 'Failed / Invalid').length;
    const now = new Date().toISOString();

    const campaign: Campaign = {
      ...payload,
      id: `CMP-${Math.floor(100 + Math.random() * 899)}`,
      status: 'Simulated Sent',
      simulatedSentCount,
      failedCount,
      createdAt: now,
      sentAt: now,
      results,
    };

    setCampaigns((prev) => [campaign, ...prev]);

    // Update buyer outreach statuses
    const resultMap = new Map(results.map((r) => [r.buyerId, r.status]));
    setBuyers((prev) =>
      prev.map((b) => {
        const resStatus = resultMap.get(b.id);
        if (!resStatus) return b;
        return {
          ...b,
          outreachStatus: resStatus === 'Simulated sent' ? 'Simulated sent' : 'Failed / Invalid',
        };
      })
    );

    logActivity(
      'outreach',
      'Simulated campaign sent',
      `Campaign "${campaign.name}": ${simulatedSentCount} simulated sent, ${failedCount} failed/invalid.`
    );

    return campaign;
  };

  const simulateDraftCampaign = (campaignId: string): Campaign | null => {
    const draft = campaigns.find((c) => c.id === campaignId);
    if (!draft) return null;

    const selectedBuyers = buyers.filter((b) => draft.recipientIds.includes(b.id));
    const results: CampaignRecipientResult[] = selectedBuyers.map((b) => {
      const emailStatus = validateEmailFormat(b.email);
      if (emailStatus === 'Valid format') {
        return {
          buyerId: b.id,
          companyName: b.companyName,
          contactPerson: b.contactPerson,
          email: b.email,
          status: 'Simulated sent',
        };
      }
      return {
        buyerId: b.id,
        companyName: b.companyName,
        contactPerson: b.contactPerson,
        email: b.email || '(missing)',
        status: 'Failed / Invalid',
        reason: emailStatus === 'Missing email' ? 'Missing email address' : 'Invalid email syntax',
      };
    });

    const simulatedSentCount = results.filter((r) => r.status === 'Simulated sent').length;
    const failedCount = results.filter((r) => r.status === 'Failed / Invalid').length;
    const now = new Date().toISOString();

    const updated: Campaign = {
      ...draft,
      recipientCount: selectedBuyers.length,
      status: 'Simulated Sent',
      simulatedSentCount,
      failedCount,
      sentAt: now,
      results,
    };

    setCampaigns((prev) => prev.map((c) => (c.id === campaignId ? updated : c)));

    const resultMap = new Map(results.map((r) => [r.buyerId, r.status]));
    setBuyers((prev) =>
      prev.map((b) => {
        const resStatus = resultMap.get(b.id);
        if (!resStatus) return b;
        return {
          ...b,
          outreachStatus: resStatus === 'Simulated sent' ? 'Simulated sent' : 'Failed / Invalid',
        };
      })
    );

    logActivity(
      'outreach',
      'Draft campaign simulated',
      `Campaign "${updated.name}": ${simulatedSentCount} simulated sent, ${failedCount} failed/invalid.`
    );

    return updated;
  };

  const resetDemoData = () => {
    setBuyers(SAMPLE_BUYERS);
    setCampaigns(SAMPLE_CAMPAIGNS);
    setActivities(SAMPLE_ACTIVITIES);
    localStorage.setItem(STORAGE_KEYS.BUYERS, JSON.stringify(SAMPLE_BUYERS));
    localStorage.setItem(STORAGE_KEYS.CAMPAIGNS, JSON.stringify(SAMPLE_CAMPAIGNS));
    localStorage.setItem(STORAGE_KEYS.ACTIVITIES, JSON.stringify(SAMPLE_ACTIVITIES));
    addToast('info', 'Demo data restored', 'All sample buyers, campaigns, and logs were reset.');
  };

  return (
    <AppContext.Provider
      value={{
        buyers,
        campaigns,
        activities,
        duplicateGroups,
        activeSection,
        setActiveSection,
        toasts,
        addToast,
        dismissToast,
        addBuyer,
        addBuyersBulk,
        updateBuyer,
        deleteBuyer,
        validateAllEmails,
        classifyAllBuyers,
        resolveDuplicateGroup,
        saveCampaignDraft,
        simulateSendCampaign,
        simulateDraftCampaign,
        resetDemoData,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return ctx;
}
