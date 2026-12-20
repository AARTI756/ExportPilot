import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { apiRequest, getAuthToken, setAuthToken } from '../api/client';
import type {
  ActivityItem,
  AuthUser,
  Buyer,
  Campaign,
  DuplicateGroup,
  NavSection,
  ProviderInfo,
  SearchHistoryItem,
  SenderProfile,
  ToastMessage,
  ToastType,
  UserLocation,
} from '../types/buyer';

export interface OverviewKpis {
  totalUniqueCompanies: number;
  newlyDiscovered: number;
  emailsAvailable: number;
  validFormatEmails: number;
  providerVerifiedEmails: number;
  missingEmails: number;
  invalidEmails: number;
  duplicatesPrevented: number;
  contactsEnriched: number;
  outreachCampaigns: number;
  smtpAccepted: number;
  failedMessages: number;
}

export interface AnalyticsAggregations {
  byCountry: { name: string; count: number }[];
  byCategory: { name: string; count: number }[];
  byProvider: { name: string; count: number }[];
  byCity: { name: string; count: number }[];
  byEmailStatus: { name: string; count: number }[];
  byClassification: { name: string; count: number }[];
  filterOptions: { countries: string[]; providers: string[] };
}

const EMPTY_AGGREGATIONS: AnalyticsAggregations = {
  byCountry: [],
  byCategory: [],
  byProvider: [],
  byCity: [],
  byEmailStatus: [],
  byClassification: [],
  filterOptions: { countries: [], providers: [] },
};

const EMPTY_KPIS: OverviewKpis = {
  totalUniqueCompanies: 0,
  newlyDiscovered: 0,
  emailsAvailable: 0,
  validFormatEmails: 0,
  providerVerifiedEmails: 0,
  missingEmails: 0,
  invalidEmails: 0,
  duplicatesPrevented: 0,
  contactsEnriched: 0,
  outreachCampaigns: 0,
  smtpAccepted: 0,
  failedMessages: 0,
};

interface AppContextValue {
  user: AuthUser | null;
  authLoading: boolean;
  dataLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (
    email: string,
    password: string,
    fullName: string,
    companyName?: string
  ) => Promise<void>;
  logout: () => void;
  buyers: Buyer[];
  campaigns: Campaign[];
  searchHistory: SearchHistoryItem[];
  activities: ActivityItem[];
  duplicateGroups: DuplicateGroup[];
  providers: ProviderInfo[];
  senderProfile: SenderProfile;
  kpis: OverviewKpis;
  aggregations: AnalyticsAggregations;
  totalBuyers: number;
  userLocation: UserLocation | null;
  setUserLocation: (loc: UserLocation | null) => void;
  activeSection: NavSection;
  setActiveSection: (section: NavSection) => void;
  toasts: ToastMessage[];
  addToast: (type: ToastType, title: string, message?: string) => void;
  dismissToast: (id: string) => void;
  refreshAll: () => Promise<void>;
  refreshBuyers: () => Promise<void>;
  refreshDuplicates: () => Promise<void>;
  refreshCampaigns: () => Promise<void>;
  refreshProviders: () => Promise<void>;
  updateSenderProfile: (profile: SenderProfile) => Promise<void>;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);

  const [buyers, setBuyers] = useState<Buyer[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryItem[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [duplicateGroups, setDuplicateGroups] = useState<DuplicateGroup[]>([]);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [kpis, setKpis] = useState<OverviewKpis>(EMPTY_KPIS);
  const [aggregations, setAggregations] = useState<AnalyticsAggregations>(EMPTY_AGGREGATIONS);
  const [totalBuyers, setTotalBuyers] = useState<number>(0);
  const [senderProfile, setSenderProfile] = useState<SenderProfile>({
    senderName: '',
    senderEmail: '',
    companyName: '',
    replyTo: '',
    signature: '',
  });
  const [userLocation, setUserLocation] = useState<UserLocation | null>(null);

  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const addToast = useCallback(
    (type: ToastType, title: string, message?: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev, { id, type, title, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshBuyers = useCallback(async () => {
    const res = await apiRequest<{ buyers: Buyer[]; total: number }>(
      '/api/buyers?pageSize=200'
    );
    setBuyers(res.buyers);
    setTotalBuyers(res.total);
  }, []);

  const refreshDuplicates = useCallback(async () => {
    const res = await apiRequest<{ groups: DuplicateGroup[] }>(
      '/api/buyers/duplicates/groups'
    );
    setDuplicateGroups(res.groups);
  }, []);

  const refreshCampaigns = useCallback(async () => {
    const res = await apiRequest<{ campaigns: Campaign[] }>('/api/campaigns');
    setCampaigns(res.campaigns);
  }, []);

  const refreshProviders = useCallback(async () => {
    const res = await apiRequest<{ providers: ProviderInfo[] }>(
      '/api/settings/providers'
    );
    setProviders(res.providers);
  }, []);

  const refreshAll = useCallback(async () => {
    if (!getAuthToken()) return;
    setDataLoading(true);
    try {
      const [
        buyersRes,
        campaignsRes,
        historyRes,
        dupRes,
        provRes,
        analyticsRes,
        profileRes,
      ] = await Promise.all([
        apiRequest<{ buyers: Buyer[]; total: number }>('/api/buyers?pageSize=200'),
        apiRequest<{ campaigns: Campaign[] }>('/api/campaigns'),
        apiRequest<{ history: SearchHistoryItem[] }>('/api/discovery/history'),
        apiRequest<{ groups: DuplicateGroup[] }>(
          '/api/buyers/duplicates/groups'
        ),
        apiRequest<{ providers: ProviderInfo[] }>('/api/settings/providers'),
        apiRequest<{
          kpis: OverviewKpis;
          aggregations: AnalyticsAggregations;
          activities: ActivityItem[];
        }>('/api/settings/analytics/overview'),
        apiRequest<{ profile: SenderProfile }>('/api/auth/sender-profile'),
      ]);

      setBuyers(buyersRes.buyers);
      setTotalBuyers(buyersRes.total);
      setCampaigns(campaignsRes.campaigns);
      setSearchHistory(historyRes.history);
      setDuplicateGroups(dupRes.groups);
      setProviders(provRes.providers);
      setKpis(analyticsRes.kpis);
      setAggregations(analyticsRes.aggregations ?? EMPTY_AGGREGATIONS);
      setActivities(analyticsRes.activities);
      setSenderProfile(profileRes.profile);
    } catch (err) {
      addToast(
        'error',
        'Failed to load workspace data',
        err instanceof Error ? err.message : undefined
      );
    } finally {
      setDataLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setAuthLoading(false);
      return;
    }

    apiRequest<{ user: AuthUser }>('/api/auth/me')
      .then((res) => {
        setUser(res.user);
      })
      .catch(() => {
        setAuthToken(null);
        setUser(null);
      })
      .finally(() => setAuthLoading(false));
  }, []);

  useEffect(() => {
    if (user) {
      refreshAll();
    }
  }, [user, refreshAll]);

  const login = async (email: string, password: string) => {
    const res = await apiRequest<{ token: string; user: AuthUser }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      }
    );
    setAuthToken(res.token);
    setUser(res.user);
  };

  const register = async (
    email: string,
    password: string,
    fullName: string,
    companyName = ''
  ) => {
    const res = await apiRequest<{ token: string; user: AuthUser }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: JSON.stringify({ email, password, fullName, companyName }),
      }
    );
    setAuthToken(res.token);
    setUser(res.user);
  };

  const logout = () => {
    setAuthToken(null);
    setUser(null);
    setBuyers([]);
    setCampaigns([]);
    setSearchHistory([]);
    setActivities([]);
    setDuplicateGroups([]);
    setKpis(EMPTY_KPIS);
  };

  const updateSenderProfile = async (profile: SenderProfile) => {
    const res = await apiRequest<{ profile: SenderProfile }>(
      '/api/auth/sender-profile',
      {
        method: 'PUT',
        body: JSON.stringify(profile),
      }
    );
    setSenderProfile(res.profile);
  };

  return (
    <AppContext.Provider
      value={{
        user,
        authLoading,
        dataLoading,
        login,
        register,
        logout,
        buyers,
        campaigns,
        searchHistory,
        activities,
        duplicateGroups,
        providers,
        senderProfile,
        kpis,
        aggregations,
        totalBuyers,
        userLocation,
        setUserLocation,
        activeSection,
        setActiveSection,
        toasts,
        addToast,
        dismissToast,
        refreshAll,
        refreshBuyers,
        refreshDuplicates,
        refreshCampaigns,
        refreshProviders,
        updateSenderProfile,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within an AppProvider');
  return ctx;
}
