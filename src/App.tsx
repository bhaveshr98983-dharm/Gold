import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Briefcase,
  Calendar,
  ChevronDown,
  Compass,
  FolderOpen,
  LayoutDashboard,
  Lock,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Scale,
  Settings,
  Share2,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import {
  AlpineBottomBanner,
  AlpineTopBackdrop,
  LotusMark,
} from './components/AlpineScenery';
import traderEmblemImg from './assets/images/trader_profile_emblem_1794831488395.jpg';
import { AiInsightsTab } from './components/AiInsightsTab';
import { BrokerAccountsTab } from './components/BrokerAccountsTab';
import { FundsTab } from './components/FundsTab';
import { LogTradeModal } from './components/LogTradeModal';
import { LotRulesTab } from './components/LotRulesTab';
import { MonthlyCalendarTab } from './components/MonthlyCalendarTab';
import { OverviewTab } from './components/OverviewTab';
import { PerformanceLabTab } from './components/PerformanceLabTab';
import { SettingsMenuModal } from './components/SettingsMenuModal';
import { SettingsPageTab } from './components/SettingsPageTab';
import { ShareAppModal } from './components/ShareAppModal';
import { TradeJournalTab } from './components/TradeJournalTab';
import { TradeJourneyTab } from './components/TradeJourneyTab';
import {
  createBrokerAccount,
  createCashTransaction,
  createLotRule,
  createTradeEntry,
  deleteBrokerAccount,
  deleteCashTransaction,
  deleteLotRule,
  deleteTradeEntry,
  ensureLocalWorkspaceSeeded,
  LOCAL_TRADER_PROFILE,
  resetDefaultLotRules,
  subscribeBrokerAccounts,
  subscribeCashTransactions,
  subscribeLotRules,
  subscribeSyncStatus,
  subscribeTrades,
  subscribeWorkspace,
  SyncStatusState,
  updateBrokerAccount,
  updateLotRule,
  updateTradeEntry,
  updateWorkspace,
} from './services/localWorkspaceService';
import {
  BrokerAccount,
  CashTransaction,
  Language,
  LotRuleTier,
  NavTab,
  ThemeId,
  TradeEntry,
  UserWorkspace,
} from './types';
import { t } from './utils/i18n';
import { getFontDefinition, getThemeDefinition, hexToRgba } from './utils/themes';
import {
  computeCurrentBalance,
  evaluateAccountLossLimits,
  formatInr,
  formatUsd,
  getLocalDateStr,
  round2,
} from './utils/tradingMath';

interface SidebarNavItem {
  id: NavTab;
  label: string;
  icon: React.ReactNode;
  accentClass: string;
}

interface SidebarCategoryGroup {
  id: string;
  title: string;
  items: SidebarNavItem[];
}

export default function App() {
  const user = LOCAL_TRADER_PROFILE;

  const [workspace, setWorkspace] = useState<UserWorkspace | null>(null);
  const [lotRules, setLotRules] = useState<LotRuleTier[]>([]);
  const [accounts, setAccounts] = useState<BrokerAccount[]>([]);
  const [trades, setTrades] = useState<TradeEntry[]>([]);
  const [cashTransactions, setCashTransactions] = useState<CashTransaction[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState('');

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('vaadon_collapsed_nav_cats_v1');
      return saved ? (JSON.parse(saved) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('vaadon_desktop_sidebar_open_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [logModalDate, setLogModalDate] = useState<string | undefined>(undefined);
  const [editingTrade, setEditingTrade] = useState<TradeEntry | null>(null);
  const [menuModalOpen, setMenuModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [appUpdateAvailable, setAppUpdateAvailable] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatusState>({
    syncId: null,
    connected: false,
    syncing: false,
    lastSyncedAt: null,
    revision: 0,
    error: null,
  });
  const [rateDraft, setRateDraft] = useState('92.98');
  const [fetchingRate, setFetchingRate] = useState(false);
  const [isLiveRate, setIsLiveRate] = useState(false);
  const [viewingDate, setViewingDate] = useState(() => getLocalDateStr());
  const [emblemFailed, setEmblemFailed] = useState(false);

  useEffect(() => {
    void ensureLocalWorkspaceSeeded().finally(() => setDataLoading(false));

    const handleErr = (err: Error) => {
      setDataError(err.message);
    };

    const u1 = subscribeWorkspace(
      user.uid,
      (ws) => {
        setWorkspace(ws);
        if (ws?.usdToInrRate) {
          setRateDraft(ws.usdToInrRate.toFixed(2));
        }
      },
      handleErr
    );
    const u2 = subscribeLotRules(user.uid, setLotRules, handleErr);
    const u3 = subscribeBrokerAccounts(user.uid, setAccounts, handleErr);
    const u4 = subscribeTrades(user.uid, setTrades, handleErr);
    const u5 = subscribeCashTransactions(user.uid, setCashTransactions, handleErr);
    const u6 = subscribeSyncStatus(setSyncStatus);

    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
    };
  }, [user.uid]);

  // Automatic App Update Detector: reloads shared URL clients seamlessly whenever app code is updated
  useEffect(() => {
    let initialBootId: string | null = null;
    let disposed = false;

    const checkAppVersion = async () => {
      try {
        const res = await fetch('/api/app-meta', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { bootId?: string };
        if (!data?.bootId || disposed) return;
        if (!initialBootId) {
          initialBootId = data.bootId;
        } else if (data.bootId !== initialBootId) {
          setAppUpdateAvailable(true);
          setTimeout(() => {
            if (!disposed) {
              window.location.reload();
            }
          }, 1500);
        }
      } catch {
        // ignore transient network check errors
      }
    };

    void checkAppVersion();
    const timer = window.setInterval(() => {
      void checkAppVersion();
    }, 30_000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkAppVersion();
      }
    };
    window.addEventListener('focus', checkAppVersion);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', checkAppVersion);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const themeId: ThemeId = workspace?.themeId || 'alpine-serenity';
  const activeThemeDef = getThemeDefinition(themeId);
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', themeId);
    const themeDef = getThemeDefinition(themeId);

    const hasCustomColors = Boolean(
      workspace?.customCanvasBg ||
        workspace?.customSurfaceBg ||
        workspace?.customTextColor ||
        workspace?.customAccentColor
    );
    if (hasCustomColors) {
      root.setAttribute('data-custom-theme', 'true');
    } else {
      root.removeAttribute('data-custom-theme');
    }

    const setOrClear = (prop: string, val?: string) => {
      if (val && val.trim()) {
        root.style.setProperty(prop, val.trim());
      } else {
        root.style.removeProperty(prop);
      }
    };

    setOrClear('--t-canvas', workspace?.customCanvasBg);
    setOrClear('--t-surface', workspace?.customSurfaceBg);
    setOrClear('--t-text', workspace?.customTextColor);
    setOrClear('--t-accent', workspace?.customAccentColor);

    const blur = typeof workspace?.glassBlur === 'number' ? workspace.glassBlur : 18;
    const opacity = typeof workspace?.glassOpacity === 'number' ? workspace.glassOpacity : 76;
    const alpha = Math.max(0.1, Math.min(1, opacity / 100));
    const surfaceHex = workspace?.customSurfaceBg || themeDef.swatchSurface;

    root.style.setProperty('--t-glass-blur', `${blur}px`);
    root.style.setProperty('--t-glass-alpha', `${alpha}`);
    root.style.setProperty('--t-surface-glass', hexToRgba(surfaceHex, alpha));

    if (typeof workspace?.cardRadiusPx === 'number') {
      root.setAttribute('data-custom-radius', 'true');
      root.style.setProperty('--t-radius', `${workspace.cardRadiusPx}px`);
    } else if (themeDef.defaultRadiusPx) {
      root.setAttribute('data-custom-radius', 'true');
      root.style.setProperty('--t-radius', `${themeDef.defaultRadiusPx}px`);
    } else {
      root.removeAttribute('data-custom-radius');
      root.style.removeProperty('--t-radius');
    }

    const fontDef = getFontDefinition(workspace?.fontFamily);
    root.style.setProperty('--t-font-sans', fontDef.sansStack);
    root.style.setProperty('--t-font-display', fontDef.displayStack);
    const fontScale = typeof workspace?.fontScale === 'number' ? workspace.fontScale : 100;
    root.style.setProperty('--t-font-size', `${fontScale}%`);
  }, [
    themeId,
    workspace?.customCanvasBg,
    workspace?.customSurfaceBg,
    workspace?.customTextColor,
    workspace?.customAccentColor,
    workspace?.glassBlur,
    workspace?.glassOpacity,
    workspace?.cardRadiusPx,
    workspace?.fontFamily,
    workspace?.fontScale,
  ]);

  const language: Language = workspace?.language || 'en';
  const copy = t(language);
  const usdToInrRate = workspace?.usdToInrRate || 92.98;
  const lotStepAmount = workspace?.lotStepAmount || 300;
  const lotStepIncrement = workspace?.lotStepIncrement || 0.01;

  const activeAccountsList = useMemo(
    () => accounts.filter((a) => (a.status || 'active') === 'active'),
    [accounts]
  );

  const activeAccount = useMemo(() => {
    if (accounts.length === 0) return null;
    const chosen = accounts.find((a) => a.id === workspace?.activeAccountId);
    if (chosen && (chosen.status || 'active') === 'active') return chosen;
    return activeAccountsList[0] || accounts[0];
  }, [accounts, activeAccountsList, workspace?.activeAccountId]);

  const activeLossEval = useMemo(() => {
    if (!activeAccount) return null;
    return evaluateAccountLossLimits(
      activeAccount,
      trades.filter((tr) => tr.accountId === activeAccount.id),
      viewingDate,
      cashTransactions.filter((tx) => tx.accountId === activeAccount.id)
    );
  }, [activeAccount, trades, viewingDate, cashTransactions]);

  const handleCommitRate = async () => {
    if (!user) return;
    const num = parseFloat(rateDraft);
    if (!Number.isFinite(num) || num <= 0) {
      setRateDraft(usdToInrRate.toFixed(2));
      return;
    }
    setIsLiveRate(false);
    await updateWorkspace(user.uid, { usdToInrRate: round2(num) });
  };

  const handleFetchLiveInrRate = React.useCallback(
    async (forceFresh: boolean = false) => {
      if (!user) return;
      setFetchingRate(true);
      try {
        let liveRate: number | undefined;
        try {
          const apiRes = await fetch(
            `/api/fx/usd-inr?${forceFresh ? 'force=1&' : ''}t=${Date.now()}`,
            { cache: 'no-store' }
          );
          if (apiRes.ok) {
            const json = (await apiRes.json()) as { rate?: number };
            if (json?.rate && Number.isFinite(json.rate) && json.rate > 10) {
              liveRate = json.rate;
            }
          }
        } catch {
          // fallback to direct CORS-enabled FX APIs
        }

        if (!liveRate) {
          const clientProviders: Array<{
            url: string;
            extract: (d: unknown) => number | undefined;
          }> = [
            {
              url: 'https://api.fxratesapi.com/latest?base=USD&currencies=INR',
              extract: (d) => (d as { rates?: { INR?: number } })?.rates?.INR,
            },
            {
              url: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
              extract: (d) => (d as { usd?: { inr?: number } })?.usd?.inr,
            },
            {
              url: 'https://api.frankfurter.app/latest?from=USD&to=INR',
              extract: (d) => (d as { rates?: { INR?: number } })?.rates?.INR,
            },
            {
              url: 'https://open.er-api.com/v6/latest/USD',
              extract: (d) => (d as { rates?: { INR?: number } })?.rates?.INR,
            },
          ];

          for (const p of clientProviders) {
            try {
              const res = await fetch(p.url, { cache: 'no-store' });
              if (!res.ok) continue;
              const json = (await res.json()) as unknown;
              const extracted = p.extract(json);
              if (
                typeof extracted === 'number' &&
                Number.isFinite(extracted) &&
                extracted > 10 &&
                extracted < 500
              ) {
                liveRate = extracted;
                break;
              }
            } catch {
              // try next provider
            }
          }
        }

        if (liveRate && Number.isFinite(liveRate)) {
          const rounded = round2(liveRate);
          setRateDraft(rounded.toFixed(2));
          setIsLiveRate(true);
          await updateWorkspace(user.uid, { usdToInrRate: rounded });
        }
      } catch {
        // Keep current rate if offline
      } finally {
        setFetchingRate(false);
      }
    },
    [user]
  );

  useEffect(() => {
    if (dataLoading) return;
    void handleFetchLiveInrRate(true);
    const interval = setInterval(() => {
      void handleFetchLiveInrRate(true);
    }, 60 * 1000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void handleFetchLiveInrRate(true);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [dataLoading, handleFetchLiveInrRate]);

  const openLogTrade = (dateStr?: string, tradeToEdit?: TradeEntry) => {
    setEditingTrade(tradeToEdit || null);
    setLogModalDate(dateStr);
    setLogModalOpen(true);
  };

  const navCategories: SidebarCategoryGroup[] = useMemo(
    () => [
      {
        id: 'analytics',
        title: copy.catAnalytics,
        items: [
          {
            id: 'overview',
            label: copy.navOverview,
            icon: <LayoutDashboard className="h-4 w-4" />,
            accentClass: 'text-[#0f2d5c] bg-sky-50 border-sky-200',
          },
          {
            id: 'calendar',
            label: copy.navCalendar,
            icon: <Calendar className="h-4 w-4" />,
            accentClass: 'text-sky-700 bg-sky-50 border-sky-200',
          },
          {
            id: 'lab',
            label: copy.navLab,
            icon: <Activity className="h-4 w-4" />,
            accentClass: 'text-indigo-700 bg-indigo-50 border-indigo-200',
          },
        ],
      },
      {
        id: 'trading',
        title: copy.catTrading,
        items: [
          {
            id: 'journal',
            label: copy.navJournal,
            icon: <BookOpen className="h-4 w-4" />,
            accentClass: 'text-emerald-700 bg-emerald-50 border-emerald-200',
          },
          {
            id: 'journey',
            label: copy.navJourney,
            icon: <Compass className="h-4 w-4" />,
            accentClass: 'text-indigo-700 bg-indigo-50 border-indigo-200',
          },
          {
            id: 'ai',
            label: copy.navAiInsights,
            icon: <Sparkles className="h-4 w-4" />,
            accentClass: 'text-amber-700 bg-amber-50 border-amber-200',
          },
        ],
      },
      {
        id: 'capital',
        title: copy.catCapital,
        items: [
          {
            id: 'funds',
            label: copy.navFunds,
            icon: <Wallet className="h-4 w-4" />,
            accentClass: 'text-emerald-700 bg-emerald-50 border-emerald-200',
          },
          {
            id: 'rules',
            label: copy.navRules,
            icon: <Scale className="h-4 w-4" />,
            accentClass: 'text-sky-700 bg-sky-50 border-sky-200',
          },
        ],
      },
      {
        id: 'workspace',
        title: copy.catWorkspace,
        items: [
          {
            id: 'accounts',
            label: copy.navAccounts,
            icon: <Briefcase className="h-4 w-4" />,
            accentClass: 'text-amber-700 bg-amber-50 border-amber-200',
          },
          {
            id: 'settings',
            label: copy.navSettings,
            icon: <Settings className="h-4 w-4" />,
            accentClass: 'text-slate-900 bg-slate-100 border-slate-300',
          },
        ],
      },
    ],
    [copy]
  );

  const flatNavItems = useMemo(
    () => navCategories.flatMap((cat) => cat.items.map((item) => ({ ...item, categoryTitle: cat.title }))),
    [navCategories]
  );

  const activeNavMeta = flatNavItems.find((item) => item.id === activeTab) || flatNavItems[0];

  const handleSelectNavTab = (tab: NavTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const toggleDesktopSidebar = () => {
    setDesktopSidebarOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('vaadon_desktop_sidebar_open_v1', String(next));
      } catch {
        // ignore storage failures
      }
      return next;
    });
  };

  const toggleCategory = (categoryId: string) => {
    setCollapsedCategories((prev) => {
      const next = { ...prev, [categoryId]: !prev[categoryId] };
      try {
        localStorage.setItem('vaadon_collapsed_nav_cats_v1', JSON.stringify(next));
      } catch {
        // ignore storage failures
      }
      return next;
    });
  };

  const renderNavCategories = () => (
    <div className="space-y-3">
      {navCategories.map((group) => {
        const isCollapsed = Boolean(collapsedCategories[group.id]);
        const hasActiveChild = group.items.some((item) => item.id === activeTab);

        return (
          <div key={group.id} className="rounded-xl">
            <button
              type="button"
              onClick={() => toggleCategory(group.id)}
              aria-expanded={!isCollapsed}
              className="group flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left transition-colors hover:bg-white/10"
            >
              <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#9BC0C9] group-hover:text-white">
                <span>{group.title}</span>
                {isCollapsed && hasActiveChild && (
                  <span className="h-1.5 w-1.5 rounded-full bg-[#F7D9A8]" />
                )}
              </span>
              <span className="flex items-center gap-1 text-[#89B0BA] group-hover:text-white">
                {isCollapsed && (
                  <span className="font-mono text-[10px] font-semibold text-[#9BC0C9]">
                    {group.items.length}
                  </span>
                )}
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                    isCollapsed ? '-rotate-90' : 'rotate-0'
                  }`}
                />
              </span>
            </button>

            <div
              className={`grid transition-all duration-200 ease-out ${
                isCollapsed ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100 mt-1'
              }`}
            >
              <div className="overflow-hidden">
                <div className="space-y-1">
                  {group.items.map((item) => {
                    const isSelected = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectNavTab(item.id)}
                        className={`flex w-full items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                          isSelected
                            ? 'bg-[#F7D9A8] text-[#133A46] shadow-[0_4px_14px_rgba(0,0,0,0.16)]'
                            : 'text-[#E3F0F2] hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <span className={isSelected ? 'text-[#133A46]' : 'text-[#BEE0E6]'}>
                          {item.icon}
                        </span>
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="theme-canvas relative flex h-[100dvh] w-full overflow-hidden bg-[#F4EEE2] text-[#133A46] transition-colors">
      {/* Desktop Left Floating Deep-Teal Capsule Sidebar (Fixed in place, slides smoothly in/out) */}
      <aside
        aria-hidden={!desktopSidebarOpen}
        className={`hidden lg:flex lg:shrink-0 lg:flex-col lg:overflow-hidden lg:transition-[width,opacity,margin] lg:duration-300 lg:ease-in-out ${
          desktopSidebarOpen
            ? 'lg:my-3 lg:ml-3 lg:h-[calc(100dvh-1.5rem)] lg:w-64 lg:rounded-[30px] lg:opacity-100 lg:shadow-[0_18px_40px_rgba(15,48,58,0.22)]'
            : 'lg:my-0 lg:ml-0 lg:h-[100dvh] lg:w-0 lg:opacity-0 lg:pointer-events-none'
        } bg-gradient-to-b from-[#174857] via-[#14404E] to-[#0E323E] text-[#EDF5F6]`}
      >
        <div className="flex h-full w-64 shrink-0 flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="h-9 w-9 shrink-0 overflow-hidden rounded-xl border border-[#F7D9A8]/45 bg-[#1D5566]">
                {!emblemFailed ? (
                  <img
                    src={traderEmblemImg}
                    alt="Desk emblem"
                    referrerPolicy="no-referrer"
                    onError={() => setEmblemFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[#F7D9A8]">
                    <Sparkles className="h-4 w-4" />
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <button
                  type="button"
                  onClick={() => handleSelectNavTab('overview')}
                  className="block truncate font-editorial text-base font-bold tracking-tight text-white"
                >
                  {copy.brand}
                </button>
                <div className="truncate text-[10px] font-medium text-[#A8CCD5]">
                  Pro XAUUSD Risk Desk
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={toggleDesktopSidebar}
              title={language === 'gu' ? 'મેનુ અંદર કરો' : 'Slide menu in'}
              aria-label="Collapse sidebar menu"
              className="rounded-xl p-1.5 text-[#A8CCD5] hover:bg-white/10 hover:text-white transition-colors shrink-0"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto p-3" aria-label="Workspace modules">
            {renderNavCategories()}
          </nav>

          {/* Editorial Quote & Lotus Emblem matching photo */}
          <div className="flex flex-col items-center border-t border-white/10 px-4 py-4 text-center space-y-2.5">
            <p className="font-editorial text-xs italic leading-relaxed text-[#E7D8BE]">
              {language === 'gu' ? 'શિસ્ત જાળવો,\nસ્થિર વૃદ્ધિ કરો.' : 'Stay disciplined,\nkeep growing.'}
            </p>
            <LotusMark className="h-6 w-9" />
            <button
              type="button"
              disabled={!activeAccount}
              onClick={() => setMenuModalOpen(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-white/20 disabled:opacity-40 whitespace-nowrap"
            >
              <Settings className="h-3.5 w-3.5 text-[#F7D9A8]" />
              Quick Preferences
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Slide-Over Deep-Teal Capsule Menu Drawer */}
      <div
        className={`fixed inset-0 z-[90] flex lg:hidden transition-opacity duration-300 ${
          mobileMenuOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
        aria-hidden={!mobileMenuOpen}
        role="dialog"
        aria-modal="true"
        aria-label="Categorized navigation menu"
      >
        <div
          className="fixed inset-0 bg-[#0D2730]/55 backdrop-blur-xs"
          onClick={() => setMobileMenuOpen(false)}
        />
        <div
          className={`relative z-10 flex h-full w-72 max-w-[85vw] flex-col rounded-r-[30px] bg-gradient-to-b from-[#174857] via-[#14404E] to-[#0E323E] text-[#EDF5F6] shadow-2xl transition-transform duration-300 ease-out ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 overflow-hidden rounded-xl border border-[#F7D9A8]/45 bg-[#1D5566]">
                {!emblemFailed ? (
                  <img
                    src={traderEmblemImg}
                    alt="Desk emblem"
                    referrerPolicy="no-referrer"
                    onError={() => setEmblemFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[#F7D9A8]">
                    <Sparkles className="h-4 w-4" />
                  </div>
                )}
              </div>
              <div>
                <div className="font-editorial text-sm font-bold text-white">{copy.brand}</div>
                <div className="text-[10px] text-[#A8CCD5]">All Sections</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="rounded-lg p-1.5 text-[#A8CCD5] hover:bg-white/10 hover:text-white"
              aria-label="Close navigation menu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto p-3">{renderNavCategories()}</nav>

          <div className="flex flex-col items-center gap-2 border-t border-white/10 p-3 text-center">
            <LotusMark className="h-5 w-8" />
            <div className="flex w-full items-center justify-between text-xs text-[#BEE0E6]">
              <span>1 USD = ₹{usdToInrRate.toFixed(2)}</span>
              <span className="font-mono text-[10px] font-semibold text-[#F7D9A8]">
                {language === 'gu' ? 'ગુજરાતી' : 'ENGLISH'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Column */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Clean 1-Row Fixed Top Header */}
        <header className="relative z-30 shrink-0 border-b border-[#E5DAC6] bg-[#FAF5EB]/95 backdrop-blur-md">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
            {/* Zone 1: Menu Slide Toggle (Desktop & Mobile) + Category / Page Title */}
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="inline-flex lg:hidden items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-700 hover:bg-slate-100"
                aria-label="Toggle navigation menu"
              >
                <Menu className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={toggleDesktopSidebar}
                title={
                  desktopSidebarOpen
                    ? language === 'gu'
                      ? 'મેનુ અંદર કરો'
                      : 'Collapse menu'
                    : language === 'gu'
                    ? 'મેનુ બહાર લાવો'
                    : 'Expand menu'
                }
                aria-label={desktopSidebarOpen ? 'Collapse menu' : 'Expand menu'}
                className="hidden lg:inline-flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-700 hover:bg-slate-100 transition-colors"
              >
                {desktopSidebarOpen ? (
                  <PanelLeftClose className="h-4 w-4" />
                ) : (
                  <PanelLeftOpen className="h-4 w-4" />
                )}
              </button>
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs font-medium text-slate-400">
                  {activeNavMeta.categoryTitle} /
                </span>
                <span className="font-display text-base font-bold text-slate-900 whitespace-nowrap">
                  {activeNavMeta.label}
                </span>
              </div>
            </div>

            {/* Zone 2: Account Switcher + Live USD/INR */}
            <div className="flex flex-wrap items-center gap-2.5">
              {accounts.length > 0 && activeAccount && (
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label={copy.activeAccount}
                    value={activeAccount.id}
                    onChange={(e) =>
                      void updateWorkspace(user.uid, { activeAccountId: e.target.value })
                    }
                    className="max-w-[200px] sm:max-w-[240px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-indigo-600 focus:outline-none"
                  >
                    {accounts.map((acc) => {
                      const accStatus = acc.status || 'active';
                      const bal = computeCurrentBalance(
                        acc.openingBalance,
                        trades.filter((tr) => tr.accountId === acc.id),
                        cashTransactions.filter((tx) => tx.accountId === acc.id)
                      );
                      const statusSuffix =
                        accStatus === 'pending'
                          ? ` [${copy.statusPending}]`
                          : accStatus === 'rejected'
                            ? ` [${copy.statusRejected}]`
                            : '';
                      return (
                        <option
                          key={acc.id}
                          value={acc.id}
                          disabled={accStatus !== 'active'}
                        >
                          {acc.accountLabel} ({acc.brokerName}) — {formatUsd(bal)} /{' '}
                          {formatInr(bal, usdToInrRate)}
                          {statusSuffix}
                        </option>
                      );
                    })}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleSelectNavTab('accounts')}
                    className="hidden md:inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-indigo-500 hover:text-indigo-700 whitespace-nowrap"
                    title={copy.openAccount}
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-amber-700" />
                    {copy.openAccount}
                  </button>
                </div>
              )}

              <div className="hidden sm:flex items-center gap-1 text-xs">
                <span className="font-mono text-[11px] font-semibold text-slate-500">1$=₹</span>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  value={rateDraft}
                  onChange={(e) => setRateDraft(e.target.value)}
                  onBlur={() => void handleCommitRate()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCommitRate();
                  }}
                  aria-label="USD to INR exchange rate"
                  className="w-16 rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleFetchLiveInrRate(true)}
                  disabled={fetchingRate}
                  title="Refresh live USD/INR rate"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-1.5 py-1 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${fetchingRate ? 'animate-spin' : ''}`} />
                  {isLiveRate && (
                    <span className="font-mono text-[10px] font-semibold text-emerald-700">
                      LIVE
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Zone 3: Share URL + Settings Button + Primary Log Trade CTA */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShareModalOpen(true)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  syncStatus.syncId
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
                title={language === 'gu' ? 'એપ URL લિંક શેર કરો' : 'Share App URL & Live Sync'}
              >
                <Share2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {syncStatus.syncId
                    ? language === 'gu'
                      ? 'લાઇવ શેર'
                      : 'Live Link'
                    : language === 'gu'
                    ? 'લિંક શેર'
                    : 'Share URL'}
                </span>
                {syncStatus.syncId && syncStatus.connected && (
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleSelectNavTab('settings')}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activeTab === 'settings'
                    ? 'border-[#0f2d5c] bg-[#0f2d5c] text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
                title={copy.navSettings}
              >
                <Settings className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Settings</span>
              </button>

              <button
                type="button"
                disabled={!activeAccount}
                onClick={() => openLogTrade()}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-40 whitespace-nowrap ${
                  activeLossEval?.isTradingStopped
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-[#0f2d5c] hover:bg-[#163d7a]'
                }`}
              >
                {activeLossEval?.isTradingStopped ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                {activeLossEval?.isTradingStopped ? copy.tradingStoppedLabel : copy.logTrade}
              </button>
            </div>
          </div>
        </header>

        {/* Workspace Scrollable Main Viewport */}
        <main className="relative z-10 flex-1 overflow-y-auto overscroll-contain">
          {!activeThemeDef.isDark && <AlpineTopBackdrop />}
          <div className="relative z-10 mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
            {dataError && (
              <div className="mb-6 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                {dataError}
              </div>
            )}

          {dataLoading || !activeAccount ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-white"
                />
              ))}
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewTab
                  account={activeAccount}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  lotRules={lotRules}
                  lotStepAmount={lotStepAmount}
                  lotStepIncrement={lotStepIncrement}
                  usdToInrRate={usdToInrRate}
                  isLiveRate={isLiveRate}
                  isFetchingLiveRate={fetchingRate}
                  onRefreshLiveRate={() => handleFetchLiveInrRate(true)}
                  language={language}
                  selectedDate={viewingDate}
                  onSelectedDateChange={setViewingDate}
                  onOpenLogTrade={(d) => openLogTrade(d)}
                  onEditTrade={(trade) => openLogTrade(trade.tradeDate, trade)}
                  onUpdateAccount={(id, patch) => updateBrokerAccount(user.uid, id, patch)}
                  onNavigateCalendar={() => handleSelectNavTab('calendar')}
                  onNavigateRules={() => handleSelectNavTab('rules')}
                  onNavigateJourney={() => handleSelectNavTab('journey')}
                />
              )}

              {activeTab === 'lab' && (
                <PerformanceLabTab
                  account={activeAccount}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  lotRules={lotRules}
                  lotStepAmount={lotStepAmount}
                  lotStepIncrement={lotStepIncrement}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onOpenLogTrade={(d) => openLogTrade(d)}
                />
              )}

              {activeTab === 'journey' && (
                <TradeJourneyTab
                  account={activeAccount}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onOpenLogTrade={(d) => openLogTrade(d)}
                  onEditTrade={(trade) => openLogTrade(trade.tradeDate, trade)}
                />
              )}

              {activeTab === 'calendar' && (
                <MonthlyCalendarTab
                  account={activeAccount}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  lotRules={lotRules}
                  lotStepAmount={lotStepAmount}
                  lotStepIncrement={lotStepIncrement}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onUpdateAccount={(id, patch) => updateBrokerAccount(user.uid, id, patch)}
                  onOpenLogTrade={(d) => openLogTrade(d)}
                  onEditTrade={(trade) => openLogTrade(trade.tradeDate, trade)}
                  onNavigateFunds={() => handleSelectNavTab('funds')}
                />
              )}

              {activeTab === 'journal' && (
                <TradeJournalTab
                  account={activeAccount}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onOpenLogTrade={() => openLogTrade()}
                  onEditTrade={(trade) => openLogTrade(trade.tradeDate, trade)}
                  onDeleteTrade={(id) => deleteTradeEntry(user.uid, id)}
                />
              )}

              {activeTab === 'ai' && (
                <AiInsightsTab
                  account={activeAccount}
                  accounts={accounts}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onEditTrade={(trade) => openLogTrade(trade.tradeDate, trade)}
                />
              )}

              {activeTab === 'funds' && (
                <FundsTab
                  account={activeAccount}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  lotRules={lotRules}
                  lotStepAmount={lotStepAmount}
                  lotStepIncrement={lotStepIncrement}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onCreateCashTx={async (payload) => {
                    await createCashTransaction(user.uid, payload);
                  }}
                  onDeleteCashTx={(txId) => deleteCashTransaction(user.uid, txId)}
                />
              )}

              {activeTab === 'accounts' && (
                <BrokerAccountsTab
                  accounts={accounts}
                  activeAccountId={activeAccount.id}
                  currentUserId={user.uid}
                  currentUserEmail={user.email || ''}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  lotRules={lotRules}
                  lotStepAmount={lotStepAmount}
                  lotStepIncrement={lotStepIncrement}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onSelectAccount={(id) => updateWorkspace(user.uid, { activeAccountId: id })}
                  onCreateAccount={async (payload) => {
                    const newId = await createBrokerAccount(user.uid, payload);
                    if (payload.status === 'active') {
                      await updateWorkspace(user.uid, { activeAccountId: newId });
                    }
                  }}
                  onUpdateAccount={(id, patch) => updateBrokerAccount(user.uid, id, patch)}
                  onDeleteAccount={async (id) => {
                    await deleteBrokerAccount(user.uid, id);
                    if (activeAccount.id === id) {
                      const remaining =
                        accounts.find((a) => a.id !== id && (a.status || 'active') === 'active') ||
                        accounts.find((a) => a.id !== id);
                      if (remaining) {
                        await updateWorkspace(user.uid, { activeAccountId: remaining.id });
                      }
                    }
                  }}
                />
              )}

              {activeTab === 'rules' && (
                <LotRulesTab
                  account={activeAccount}
                  currentBalance={
                    activeLossEval
                      ? round2(activeLossEval.overallCapitalBase + activeLossEval.overallNetPnlUsd)
                      : activeAccount.openingBalance
                  }
                  lotRules={lotRules}
                  lotStepAmount={lotStepAmount}
                  lotStepIncrement={lotStepIncrement}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onCreateRule={async (input) => {
                    await createLotRule(user.uid, input);
                  }}
                  onUpdateRule={(id, patch) => updateLotRule(user.uid, id, patch)}
                  onDeleteRule={(id) => deleteLotRule(user.uid, id)}
                  onResetDefaults={() => resetDefaultLotRules(user.uid, lotRules)}
                  onUpdateScaling={(stepAmt, stepInc) =>
                    updateWorkspace(user.uid, {
                      lotStepAmount: stepAmt,
                      lotStepIncrement: stepInc,
                    })
                  }
                />
              )}

              {activeTab === 'settings' && (
                <SettingsPageTab
                  account={activeAccount}
                  workspace={workspace}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  language={language}
                  themeId={themeId}
                  usdToInrRate={usdToInrRate}
                  isLiveRate={isLiveRate}
                  syncStatus={syncStatus}
                  onOpenShareModal={() => setShareModalOpen(true)}
                  onUpdateWorkspace={(patch) => updateWorkspace(user.uid, patch)}
                  onFetchLiveRate={handleFetchLiveInrRate}
                  onUpdateAccount={(id, patch) => updateBrokerAccount(user.uid, id, patch)}
                  onNavigateTab={handleSelectNavTab}
                />
              )}
            </>
          )}
          {!activeThemeDef.isDark && (
            <AlpineBottomBanner
              motto={
                language === 'gu'
                  ? 'શિસ્ત કેળવો. વધુ લક્ષ્ય હાંસલ કરો.'
                  : 'Build discipline. Achieve more.'
              }
            />
          )}
          </div>
        </main>
      </div>

      {appUpdateAvailable && (
        <div className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-xl border border-indigo-200 bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-xl">
          <RefreshCw className="h-4 w-4 animate-spin text-emerald-400" />
          <span>
            {language === 'gu'
              ? 'નવું અપડેટ ઉપલબ્ધ છે! એપ અપડેટ થઈ રહી છે...'
              : 'New app update detected! Refreshing to latest version...'}
          </span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md bg-white px-2.5 py-1 text-[11px] font-bold text-slate-900"
          >
            {language === 'gu' ? 'અપડેટ કરો' : 'Reload'}
          </button>
        </div>
      )}

      <ShareAppModal
        open={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        language={language}
        syncStatus={syncStatus}
      />

      {activeAccount && (
        <>
          <LogTradeModal
            isOpen={logModalOpen}
            onClose={() => {
              setLogModalOpen(false);
              setEditingTrade(null);
            }}
            account={activeAccount}
            trades={trades}
            cashTransactions={cashTransactions}
            lotRules={lotRules}
            lotStepAmount={lotStepAmount}
            lotStepIncrement={lotStepIncrement}
            usdToInrRate={usdToInrRate}
            language={language}
            initialDate={logModalDate}
            editingTrade={editingTrade}
            onSave={async (payload) => {
              await createTradeEntry(user.uid, payload);
            }}
            onUpdate={async (tradeId, patch) => {
              await updateTradeEntry(user.uid, tradeId, patch);
            }}
            onCommitted={(savedDate) => {
              if (savedDate) {
                setViewingDate(savedDate);
              }
            }}
          />

          <SettingsMenuModal
            isOpen={menuModalOpen}
            onClose={() => setMenuModalOpen(false)}
            account={activeAccount}
            workspace={workspace}
            trades={trades}
            cashTransactions={cashTransactions}
            language={language}
            themeId={themeId}
            usdToInrRate={usdToInrRate}
            onUpdateWorkspace={(patch) => updateWorkspace(user.uid, patch)}
            onFetchLiveRate={handleFetchLiveInrRate}
            onUpdateAccount={(id, patch) => updateBrokerAccount(user.uid, id, patch)}
            onNavigateTab={handleSelectNavTab}
          />
        </>
      )}
    </div>
  );
}
