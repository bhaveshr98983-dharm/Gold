import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Calendar,
  Check,
  Coins,
  Copy,
  Database,
  Download,
  FileDown,
  FileSpreadsheet,
  Globe,
  Link2,
  Palette,
  RefreshCw,
  RotateCcw,
  Scale,
  Share2,
  Sparkles,
  Target,
  Type as TypeIcon,
  Upload,
  Wifi,
} from 'lucide-react';
import {
  exportWorkspaceBackup,
  getShareableAppUrl,
  importWorkspaceBackup,
  parseBackupPayload,
  SyncStatusState,
} from '../services/localWorkspaceService';
import {
  BrokerAccount,
  CashTransaction,
  FontPresetId,
  InterestMode,
  Language,
  NavTab,
  ThemeId,
  TradeEntry,
  UserWorkspace,
} from '../types';
import { t } from '../utils/i18n';
import { exportAccountPdfStatement } from '../utils/pdfExport';
import {
  APP_THEMES,
  FONT_PRESETS,
  getFontDefinition,
  getThemeDefinition,
} from '../utils/themes';
import {
  countMonthTradingDays,
  getDailyTargetRange,
  getLocalDateStr,
  getLossLimitSettings,
  getMonthlyTargetRange,
  round2,
} from '../utils/tradingMath';

type SettingsSection = 'general' | 'plans' | 'themes' | 'fonts' | 'backup' | 'pdf';

interface SettingsPageTabProps {
  account: BrokerAccount;
  workspace: UserWorkspace | null;
  trades: TradeEntry[];
  cashTransactions: CashTransaction[];
  language: Language;
  themeId: ThemeId;
  usdToInrRate: number;
  isLiveRate?: boolean;
  syncStatus?: SyncStatusState;
  onOpenShareModal?: () => void;
  onUpdateWorkspace: (
    patch: Partial<
      Pick<
        UserWorkspace,
        | 'language'
        | 'usdToInrRate'
        | 'themeId'
        | 'customCanvasBg'
        | 'customSurfaceBg'
        | 'customTextColor'
        | 'customAccentColor'
        | 'glassBlur'
        | 'glassOpacity'
        | 'cardRadiusPx'
        | 'fontFamily'
        | 'fontScale'
      >
    >
  ) => Promise<void>;
  onFetchLiveRate: () => Promise<void>;
  onUpdateAccount: (
    accountId: string,
    patch: Partial<{
      dailyTargetPercent: number;
      dailyTargetMinPercent: number;
      dailyTargetMaxPercent: number;
      monthlyTargetPercent: number;
      monthlyTargetMinPercent: number;
      monthlyTargetMaxPercent: number;
      dailyLossLimitPercent: number;
      monthlyLossLimitPercent: number;
      enforceLossLock: boolean;
      dailyInterestMode: InterestMode;
      monthlyInterestMode: InterestMode;
      monthlyTradingDays: number;
      autoTradingDays: boolean;
      includeWeekends: boolean;
    }>
  ) => Promise<void>;
  onNavigateTab: (tab: NavTab) => void;
}

export const SettingsPageTab: React.FC<SettingsPageTabProps> = ({
  account,
  workspace,
  trades,
  cashTransactions,
  language,
  themeId,
  usdToInrRate,
  isLiveRate = false,
  syncStatus,
  onOpenShareModal,
  onUpdateWorkspace,
  onFetchLiveRate,
  onUpdateAccount,
  onNavigateTab,
}) => {
  const copy = t(language);
  const [copiedShareUrl, setCopiedShareUrl] = useState(false);
  const now = new Date();
  const todayStr = getLocalDateStr(now);
  const [section, setSection] = useState<SettingsSection>('general');

  const dRange = getDailyTargetRange(account);
  const mRange = getMonthlyTargetRange(account);
  const lossLimits = getLossLimitSettings(account);
  const autoCurrentMonthDays = countMonthTradingDays(
    now.getFullYear(),
    now.getMonth(),
    Boolean(account.includeWeekends)
  );

  const [rateInput, setRateInput] = useState(usdToInrRate.toFixed(2));
  const [fetchingRate, setFetchingRate] = useState(false);
  const [dailyMinInput, setDailyMinInput] = useState(String(dRange.minPct));
  const [dailyMaxInput, setDailyMaxInput] = useState(String(dRange.maxPct));
  const [monthlyMinInput, setMonthlyMinInput] = useState(String(mRange.minPct));
  const [monthlyMaxInput, setMonthlyMaxInput] = useState(String(mRange.maxPct));
  const [dailyLossInput, setDailyLossInput] = useState(String(lossLimits.dailyLossPct));
  const [monthlyLossInput, setMonthlyLossInput] = useState(String(lossLimits.monthlyLossPct));
  const [monthlyDaysInput, setMonthlyDaysInput] = useState(String(account.monthlyTradingDays));
  const [pdfStartDate, setPdfStartDate] = useState(`${todayStr.slice(0, 7)}-01`);
  const [pdfEndDate, setPdfEndDate] = useState(todayStr);

  const activeThemeDef = getThemeDefinition(themeId);
  const [canvasBgInput, setCanvasBgInput] = useState(
    workspace?.customCanvasBg || activeThemeDef.swatchBg
  );
  const [surfaceBgInput, setSurfaceBgInput] = useState(
    workspace?.customSurfaceBg || activeThemeDef.swatchSurface
  );
  const [textColorInput, setTextColorInput] = useState(
    workspace?.customTextColor || activeThemeDef.swatchPrimary
  );
  const [accentColorInput, setAccentColorInput] = useState(
    workspace?.customAccentColor || activeThemeDef.swatchAccent
  );
  const [glassBlurInput, setGlassBlurInput] = useState(workspace?.glassBlur ?? 18);
  const [glassOpacityInput, setGlassOpacityInput] = useState(workspace?.glassOpacity ?? 76);
  const [cardRadiusInput, setCardRadiusInput] = useState(
    workspace?.cardRadiusPx ?? activeThemeDef.defaultRadiusPx ?? 16
  );

  const activeFontId: FontPresetId = workspace?.fontFamily || 'jakarta';
  const activeFontDef = getFontDefinition(activeFontId);
  const [fontScaleInput, setFontScaleInput] = useState(workspace?.fontScale ?? 100);

  // Data Backup & Add Data State
  const [backupJsonText, setBackupJsonText] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [backupFeedback, setBackupFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [copiedBackupJson, setCopiedBackupJson] = useState(false);

  const parsedBackupPreview = useMemo(() => {
    if (!backupJsonText.trim()) return null;
    try {
      const obj = JSON.parse(backupJsonText);
      const parsed = parseBackupPayload(obj);
      return {
        ok: true as const,
        accounts: Array.isArray(parsed.brokerAccounts) ? parsed.brokerAccounts.length : 0,
        trades: Array.isArray(parsed.trades) ? parsed.trades.length : 0,
        cash: Array.isArray(parsed.cashTransactions) ? parsed.cashTransactions.length : 0,
        rules: Array.isArray(parsed.lotRules) ? parsed.lotRules.length : 0,
        raw: obj as unknown,
      };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : 'Invalid JSON',
      };
    }
  }, [backupJsonText]);

  useEffect(() => {
    setFontScaleInput(workspace?.fontScale ?? 100);
  }, [workspace?.fontScale]);

  useEffect(() => {
    setRateInput(usdToInrRate.toFixed(2));
  }, [usdToInrRate]);

  useEffect(() => {
    const dr = getDailyTargetRange(account);
    const mr = getMonthlyTargetRange(account);
    const ll = getLossLimitSettings(account);
    setDailyMinInput(String(dr.minPct));
    setDailyMaxInput(String(dr.maxPct));
    setMonthlyMinInput(String(mr.minPct));
    setMonthlyMaxInput(String(mr.maxPct));
    setDailyLossInput(String(ll.dailyLossPct));
    setMonthlyLossInput(String(ll.monthlyLossPct));
    setMonthlyDaysInput(String(account.monthlyTradingDays));
  }, [
    account.id,
    account.dailyTargetPercent,
    account.dailyTargetMinPercent,
    account.dailyTargetMaxPercent,
    account.monthlyTargetPercent,
    account.monthlyTargetMinPercent,
    account.monthlyTargetMaxPercent,
    account.dailyLossLimitPercent,
    account.monthlyLossLimitPercent,
    account.monthlyTradingDays,
  ]);

  useEffect(() => {
    const def = getThemeDefinition(themeId);
    setCanvasBgInput(workspace?.customCanvasBg || def.swatchBg);
    setSurfaceBgInput(workspace?.customSurfaceBg || def.swatchSurface);
    setTextColorInput(workspace?.customTextColor || def.swatchPrimary);
    setAccentColorInput(workspace?.customAccentColor || def.swatchAccent);
    setGlassBlurInput(workspace?.glassBlur ?? 16);
    setGlassOpacityInput(workspace?.glassOpacity ?? 68);
  }, [
    themeId,
    workspace?.customCanvasBg,
    workspace?.customSurfaceBg,
    workspace?.customTextColor,
    workspace?.customAccentColor,
    workspace?.glassBlur,
    workspace?.glassOpacity,
  ]);

  const commitRate = async () => {
    const val = parseFloat(rateInput);
    if (Number.isFinite(val) && val >= 1) {
      await onUpdateWorkspace({ usdToInrRate: round2(val) });
    } else {
      setRateInput(usdToInrRate.toFixed(2));
    }
  };

  const handleRefreshRate = async () => {
    setFetchingRate(true);
    try {
      await onFetchLiveRate();
    } finally {
      setFetchingRate(false);
    }
  };

  const commitDailyRange = async (minVal: number, maxVal: number) => {
    const minC = round2(Math.min(100, Math.max(0.01, minVal)));
    const maxC = round2(Math.min(100, Math.max(minC, maxVal)));
    setDailyMinInput(String(minC));
    setDailyMaxInput(String(maxC));
    await onUpdateAccount(account.id, {
      dailyTargetPercent: minC,
      dailyTargetMinPercent: minC,
      dailyTargetMaxPercent: maxC,
    });
  };

  const commitMonthlyRange = async (minVal: number, maxVal: number) => {
    const minC = round2(Math.min(10000, Math.max(0.01, minVal)));
    const maxC = round2(Math.min(10000, Math.max(minC, maxVal)));
    setMonthlyMinInput(String(minC));
    setMonthlyMaxInput(String(maxC));
    await onUpdateAccount(account.id, {
      monthlyTargetPercent: minC,
      monthlyTargetMinPercent: minC,
      monthlyTargetMaxPercent: maxC,
    });
  };

  const handleSetAllDatesPreset = () => {
    const accDates = [
      ...trades.filter((tr) => tr.accountId === account.id).map((tr) => tr.tradeDate),
      ...cashTransactions.filter((tx) => tx.accountId === account.id).map((tx) => tx.txDate),
    ].sort();
    setPdfStartDate(accDates[0] || todayStr);
    setPdfEndDate(accDates[accDates.length - 1] || todayStr);
  };

  const navItems: { id: SettingsSection; label: string; icon: React.ReactNode }[] = [
    {
      id: 'general',
      label: language === 'gu' ? 'ભાષા & ડોલર ભાવ' : 'Language & FX Rate',
      icon: <Globe className="h-4 w-4" />,
    },
    {
      id: 'plans',
      label: language === 'gu' ? 'ટાર્ગેટ & લોસ લિમિટ' : 'Targets & Risk Limits',
      icon: <Target className="h-4 w-4" />,
    },
    {
      id: 'themes',
      label: language === 'gu' ? 'થીમ સ્ટુડિયો' : 'Themes',
      icon: <Palette className="h-4 w-4" />,
    },
    {
      id: 'fonts',
      label: language === 'gu' ? 'ફોન્ટ મેનુ' : 'Fonts',
      icon: <TypeIcon className="h-4 w-4" />,
    },
    {
      id: 'backup',
      label: language === 'gu' ? 'ડેટા બેકઅપ & એડ' : 'Data Backup & Add',
      icon: <Database className="h-4 w-4" />,
    },
    {
      id: 'pdf',
      label: copy.pdfExportTitle,
      icon: <FileDown className="h-4 w-4" />,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Category Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-6 py-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">{copy.navSettings}</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {language === 'gu'
              ? 'ભાષા (English/ગુજરાતી), લાઇવ USD/INR ભાવ, થીમ અને એકાઉન્ટ નિયમો એક જ જગ્યાએ મેનેજ કરો.'
              : 'Manage app language, live USD/INR exchange rate, themes, risk rules, and PDF statements.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                section === item.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Section 1: General (Language + Live USD/INR) */}
      {section === 'general' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-[#0f2d5c]" />
              <h3 className="font-display text-base font-bold text-slate-900">
                App Language / ભાષા
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              {language === 'gu'
                ? 'સંપૂર્ણ એપ્લિકેશન અને AI રિપોર્ટની ભાષા પસંદ કરો.'
                : 'Switch all menus, calendars, and AI coaching between English and Gujarati.'}
            </p>
            <div className="grid grid-cols-2 gap-3">
              {(
                [
                  { id: 'en', title: 'English', subtitle: 'International Standard' },
                  { id: 'gu', title: 'ગુજરાતી', subtitle: 'Gujarati Workspace' },
                ] as const
              ).map((lang) => (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => void onUpdateWorkspace({ language: lang.id })}
                  className={`flex flex-col items-start rounded-xl border p-4 text-left transition-all ${
                    language === lang.id
                      ? 'border-[#0f2d5c] bg-slate-50 ring-1 ring-[#0f2d5c]/20'
                      : 'border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <span className="font-display text-sm font-bold text-slate-900">
                      {lang.title}
                    </span>
                    {language === lang.id && <Check className="h-4 w-4 text-[#0f2d5c]" />}
                  </div>
                  <span className="mt-0.5 text-xs text-slate-500">{lang.subtitle}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Coins className="h-4 w-4 text-amber-700" />
                <h3 className="font-display text-base font-bold text-slate-900">
                  {copy.usdInrRate} Exchange Rate
                </h3>
              </div>
              <span
                className={`font-mono text-xs font-semibold ${
                  isLiveRate ? 'text-emerald-700' : 'text-slate-500'
                }`}
              >
                {isLiveRate ? 'LIVE FEED' : 'MANUAL / SAVED'}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              {language === 'gu'
                ? 'દરેક ડેશબોર્ડ, કેલેન્ડર અને PDF સ્ટેટમેન્ટમાં આ દરથી ₹ INR ગણતરી થાય છે.'
                : 'Used across all dashboards, calendars, and PDF statements to convert USD into INR.'}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                step="0.01"
                min="1"
                value={rateInput}
                onChange={(e) => setRateInput(e.target.value)}
                onBlur={() => void commitRate()}
                className="w-36 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm font-bold tabular-nums text-slate-900 focus:border-[#0f2d5c] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void commitRate()}
                className="rounded-lg bg-[#0f2d5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163d7a]"
              >
                {copy.saveChanges}
              </button>
              <button
                type="button"
                onClick={() => void handleRefreshRate()}
                disabled={fetchingRate}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${fetchingRate ? 'animate-spin' : ''}`} />
                Sync Live Rate
              </button>
            </div>

            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => onNavigateTab('accounts')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Briefcase className="h-3.5 w-3.5 text-amber-700" />
                {copy.navAccounts}
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('rules')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Scale className="h-3.5 w-3.5 text-sky-700" />
                {copy.navRules}
              </button>
            </div>
          </div>

          {/* Share App URL & Live Auto-Update Card */}
          <div className="rounded-2xl border border-indigo-200 bg-white p-6 space-y-4 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Link2 className="h-4 w-4 text-indigo-600" />
                <h3 className="font-display text-base font-bold text-slate-900">
                  {language === 'gu'
                    ? 'એપ URL લિંક અને ઓટો-અપડેટ શેરિંગ'
                    : 'Share App URL & Live Auto-Sync'}
                </h3>
              </div>
              {syncStatus?.syncId ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-[11px] font-bold text-emerald-700">
                  <Wifi className="h-3.5 w-3.5" />
                  {syncStatus.connected ? 'LIVE SYNC ACTIVE' : 'RECONNECTING...'}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-600">
                  Auto Code Updates Enabled
                </span>
              )}
            </div>

            <p className="text-xs text-slate-600">
              {language === 'gu'
                ? 'આ URL લિંક શેર કરો: જ્યારે તમે એપમાં કોઈ પણ નવું અપડેટ કરશો, ત્યારે આ લિંક વાપરનાર બધાના ફોન/કમ્પ્યુટરમાં આપમેળે અપડેટ થઈ જશે. લાઇવ ટ્રેડ ડેટા પણ શેર કરવા માટે Live Sync ચાલુ કરો.'
                : 'Share this URL with anyone: every time you update the app, everyone using this link receives the update automatically. Enable Live Sync to also share real-time trades, rules & theme edits.'}
            </p>

            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                readOnly
                value={getShareableAppUrl(Boolean(syncStatus?.syncId))}
                onClick={(e) => (e.target as HTMLInputElement).select()}
                className="min-w-[240px] flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 font-mono text-xs text-slate-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const url = getShareableAppUrl(Boolean(syncStatus?.syncId));
                  void navigator.clipboard?.writeText(url);
                  setCopiedShareUrl(true);
                  setTimeout(() => setCopiedShareUrl(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {copiedShareUrl ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    {language === 'gu' ? 'કોપી થયું' : 'Copied URL'}
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    {language === 'gu' ? 'URL કોપી કરો' : 'Copy URL'}
                  </>
                )}
              </button>
              {onOpenShareModal && (
                <button
                  type="button"
                  onClick={onOpenShareModal}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-4 py-2.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  {syncStatus?.syncId
                    ? language === 'gu'
                      ? 'લાઇવ સિંક સેટિંગ્સ'
                      : 'Manage Live Sync'
                    : language === 'gu'
                    ? 'લાઇવ ડેટા સિંક ચાલુ કરો'
                    : 'Enable Live Data Sync'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Section 2: Daily & Monthly Targets + Risk Limits */}
      {section === 'plans' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-emerald-700" />
              <h3 className="font-display text-base font-bold text-slate-900">
                {copy.dailyPlanSettings}
              </h3>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <span className="mb-1 block text-[11px] text-slate-500">{copy.minTarget}</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="100"
                  value={dailyMinInput}
                  onChange={(e) => setDailyMinInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
              </div>
              <div>
                <span className="mb-1 block text-[11px] text-slate-500">{copy.maxTarget}</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="100"
                  value={dailyMaxInput}
                  onChange={(e) => setDailyMaxInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() =>
                    void commitDailyRange(
                      parseFloat(dailyMinInput) || 0.5,
                      parseFloat(dailyMaxInput) || 1.5
                    )
                  }
                  className="w-full rounded-lg bg-[#0f2d5c] px-3 py-2 text-xs font-semibold text-white hover:bg-[#163d7a]"
                >
                  {copy.saveChanges}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1">
              {(['compounding', 'simple'] as InterestMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => void onUpdateAccount(account.id, { dailyInterestMode: mode })}
                  className={`rounded-md py-1.5 text-xs font-medium ${
                    account.dailyInterestMode === mode
                      ? 'bg-white font-semibold text-slate-900 shadow-sm'
                      : 'text-slate-600'
                  }`}
                >
                  {mode === 'compounding' ? copy.compounding : copy.simpleInterest}
                </button>
              ))}
            </div>

            <div className="border-t border-slate-200 pt-4">
              <label className="mb-1.5 block text-xs font-semibold text-rose-800">
                {copy.dailyLossLimitLabel}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="100"
                  value={dailyLossInput}
                  onChange={(e) => setDailyLossInput(e.target.value)}
                  className="w-28 rounded-lg border border-rose-300 px-3 py-2 font-mono text-sm tabular-nums text-rose-800"
                />
                <button
                  type="button"
                  onClick={() => {
                    const val = round2(Math.min(100, Math.max(0.1, parseFloat(dailyLossInput) || 2)));
                    setDailyLossInput(String(val));
                    void onUpdateAccount(account.id, { dailyLossLimitPercent: val });
                  }}
                  className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800"
                >
                  {copy.saveChanges}
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-sky-700" />
              <h3 className="font-display text-base font-bold text-slate-900">
                {copy.monthlyPlanSettings}
              </h3>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <span className="mb-1 block text-[11px] text-slate-500">{copy.minTarget}</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="10000"
                  value={monthlyMinInput}
                  onChange={(e) => setMonthlyMinInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
              </div>
              <div>
                <span className="mb-1 block text-[11px] text-slate-500">{copy.maxTarget}</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="10000"
                  value={monthlyMaxInput}
                  onChange={(e) => setMonthlyMaxInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() =>
                    void commitMonthlyRange(
                      parseFloat(monthlyMinInput) || 10,
                      parseFloat(monthlyMaxInput) || 25
                    )
                  }
                  className="w-full rounded-lg bg-[#0f2d5c] px-3 py-2 text-xs font-semibold text-white hover:bg-[#163d7a]"
                >
                  {copy.saveChanges}
                </button>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4">
              <label className="mb-1.5 block text-xs font-semibold text-rose-800">
                {copy.monthlyLossLimitLabel}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="100"
                  value={monthlyLossInput}
                  onChange={(e) => setMonthlyLossInput(e.target.value)}
                  className="w-28 rounded-lg border border-rose-300 px-3 py-2 font-mono text-sm tabular-nums text-rose-800"
                />
                <button
                  type="button"
                  onClick={() => {
                    const val = round2(Math.min(100, Math.max(0.5, parseFloat(monthlyLossInput) || 12)));
                    setMonthlyLossInput(String(val));
                    void onUpdateAccount(account.id, { monthlyLossLimitPercent: val });
                  }}
                  className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-800"
                >
                  {copy.saveChanges}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-xs">
              <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={account.autoTradingDays !== false}
                  onChange={(e) =>
                    void onUpdateAccount(account.id, {
                      autoTradingDays: e.target.checked,
                      monthlyTradingDays: e.target.checked
                        ? autoCurrentMonthDays
                        : parseInt(monthlyDaysInput, 10) || 22,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-[#0f2d5c]"
                />
                <span>{copy.autoTradingDaysLabel} ({autoCurrentMonthDays}d)</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-slate-600">
                <input
                  type="checkbox"
                  checked={Boolean(account.includeWeekends)}
                  onChange={(e) => {
                    const nextWk = e.target.checked;
                    const nextAutoDays = countMonthTradingDays(now.getFullYear(), now.getMonth(), nextWk);
                    void onUpdateAccount(account.id, {
                      includeWeekends: nextWk,
                      ...(account.autoTradingDays !== false ? { monthlyTradingDays: nextAutoDays } : {}),
                    });
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-amber-600"
                />
                <span>{copy.includeWeekends}</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Section 3: Themes & Full OS Customizer (Apple iOS, Android Material You, Hybrid OS) */}
      {section === 'themes' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                {language === 'gu'
                  ? 'Apple iOS, Android Material You & Hybrid થીમ સ્ટુડિયો'
                  : 'OS Theme Studio — Apple iOS, Android Material You & Hybrid'}
              </h3>
              <p className="text-xs text-slate-500">
                {language === 'gu'
                  ? 'તમારા મનપસંદ Apple, નવું Android અથવા બંનેનું Hybrid મિક્સ પસંદ કરો અને કલર/રાઉન્ડનેસ/ગ્લાસ ફૂલ કસ્ટમાઇઝ કરો.'
                  : 'Switch between Apple Cupertino, Android 16 Material You, Apple × Android Hybrid, or fully customize colors, glass blur, and corner radius.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {APP_THEMES.map((theme) => {
              const isSelected = themeId === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => {
                    const nextRad = theme.defaultRadiusPx ?? 16;
                    setCardRadiusInput(nextRad);
                    setCanvasBgInput(theme.swatchBg);
                    setSurfaceBgInput(theme.swatchSurface);
                    setTextColorInput(theme.swatchPrimary);
                    setAccentColorInput(theme.swatchAccent);
                    void onUpdateWorkspace({
                      themeId: theme.id,
                      customCanvasBg: '',
                      customSurfaceBg: '',
                      customTextColor: '',
                      customAccentColor: '',
                      cardRadiusPx: theme.defaultRadiusPx,
                    });
                  }}
                  className={`flex flex-col items-start rounded-xl border p-3.5 text-left transition-all ${
                    isSelected
                      ? 'border-[#0f2d5c] ring-2 ring-[#0f2d5c]/20'
                      : 'border-slate-200 hover:border-slate-400'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-4 w-4 rounded-full border border-slate-300"
                        style={{ backgroundColor: theme.swatchBg }}
                      />
                      <span
                        className="h-4 w-4 rounded-full"
                        style={{ backgroundColor: theme.swatchAccent }}
                      />
                      {theme.isGlass && <Sparkles className="h-3.5 w-3.5 text-sky-600" />}
                    </div>
                    {isSelected && <Check className="h-3.5 w-3.5 text-[#0f2d5c]" />}
                  </div>
                  {theme.tag && (
                    <span className="mt-2 font-mono text-[9px] font-bold uppercase tracking-wider text-indigo-600">
                      {theme.tag}
                    </span>
                  )}
                  <span className="mt-1 text-xs font-semibold text-slate-900">
                    {language === 'gu' ? theme.nameGu : theme.name}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900">{copy.customThemeTitle}</div>
              <button
                type="button"
                onClick={() => {
                  setGlassBlurInput(18);
                  setGlassOpacityInput(76);
                  setCardRadiusInput(16);
                  void onUpdateWorkspace({
                    customCanvasBg: '',
                    customSurfaceBg: '',
                    customTextColor: '',
                    customAccentColor: '',
                    glassBlur: 18,
                    glassOpacity: 76,
                    cardRadiusPx: undefined,
                  });
                }}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
              >
                <RotateCcw className="h-3 w-3" />
                {copy.resetThemeColors}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'Canvas BG', val: canvasBgInput, key: 'customCanvasBg', setter: setCanvasBgInput },
                { label: 'Card Surface', val: surfaceBgInput, key: 'customSurfaceBg', setter: setSurfaceBgInput },
                { label: 'Primary Text', val: textColorInput, key: 'customTextColor', setter: setTextColorInput },
                { label: 'Accent Color', val: accentColorInput, key: 'customAccentColor', setter: setAccentColorInput },
              ].map((c) => (
                <label key={c.key} className="flex flex-col gap-1 text-[11px] font-medium text-slate-700">
                  <span>{c.label}</span>
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1">
                    <input
                      type="color"
                      value={c.val}
                      onChange={(e) => {
                        c.setter(e.target.value);
                        void onUpdateWorkspace({ [c.key]: e.target.value });
                      }}
                      className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-[10px] text-slate-600">{c.val}</span>
                  </div>
                </label>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-3 sm:grid-cols-3">
              <div>
                <div className="mb-1 flex justify-between text-xs font-medium text-slate-700">
                  <span>{copy.glassBlurLabel}</span>
                  <span className="font-mono font-semibold">{glassBlurInput}px</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="36"
                  value={glassBlurInput}
                  onChange={(e) => setGlassBlurInput(parseInt(e.target.value, 10))}
                  onMouseUp={() => void onUpdateWorkspace({ glassBlur: glassBlurInput })}
                  onTouchEnd={() => void onUpdateWorkspace({ glassBlur: glassBlurInput })}
                  className="w-full accent-sky-600"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs font-medium text-slate-700">
                  <span>{copy.glassOpacityLabel}</span>
                  <span className="font-mono font-semibold">{glassOpacityInput}%</span>
                </div>
                <input
                  type="range"
                  min="25"
                  max="95"
                  value={glassOpacityInput}
                  onChange={(e) => setGlassOpacityInput(parseInt(e.target.value, 10))}
                  onMouseUp={() => void onUpdateWorkspace({ glassOpacity: glassOpacityInput })}
                  onTouchEnd={() => void onUpdateWorkspace({ glassOpacity: glassOpacityInput })}
                  className="w-full accent-sky-600"
                />
              </div>
              <div>
                <div className="mb-1 flex justify-between text-xs font-medium text-slate-700">
                  <span>{language === 'gu' ? 'કાર્ડ રાઉન્ડનેસ (Corner)' : 'Corner Radius (iOS / Android)'}</span>
                  <span className="font-mono font-semibold">{cardRadiusInput}px</span>
                </div>
                <input
                  type="range"
                  min="8"
                  max="28"
                  value={cardRadiusInput}
                  onChange={(e) => setCardRadiusInput(parseInt(e.target.value, 10))}
                  onMouseUp={() => void onUpdateWorkspace({ cardRadiusPx: cardRadiusInput })}
                  onTouchEnd={() => void onUpdateWorkspace({ cardRadiusPx: cardRadiusInput })}
                  className="w-full accent-indigo-600"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Section 4: PDF Statement Export */}
      {section === 'pdf' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void exportAccountPdfStatement({
                  reportType: 'daily',
                  account,
                  trades,
                  cashTransactions,
                  usdToInrRate,
                  language,
                  selectedDate: todayStr,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f2d5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163d7a]"
            >
              <FileDown className="h-3.5 w-3.5" />
              {copy.pdfDailyBtn} ({todayStr})
            </button>
            <button
              type="button"
              onClick={() =>
                void exportAccountPdfStatement({
                  reportType: 'monthly',
                  account,
                  trades,
                  cashTransactions,
                  usdToInrRate,
                  language,
                  selectedMonth: todayStr.slice(0, 7),
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <FileDown className="h-3.5 w-3.5" />
              {copy.pdfMonthlyBtn}
            </button>
            <button
              type="button"
              onClick={() =>
                void exportAccountPdfStatement({
                  reportType: 'all',
                  account,
                  trades,
                  cashTransactions,
                  usdToInrRate,
                  language,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <FileDown className="h-3.5 w-3.5" />
              {copy.pdfAllDaysBtn}
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">
                {language === 'gu' ? 'કસ્ટમ તારીખ PDF (Start → End)' : 'Custom Date Range PDF'}
              </span>
              <button
                type="button"
                onClick={handleSetAllDatesPreset}
                className="text-xs font-semibold text-[#0f2d5c] hover:underline"
              >
                {copy.allDatesBtn}
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="date"
                value={pdfStartDate}
                onChange={(e) => setPdfStartDate(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
              />
              <input
                type="date"
                value={pdfEndDate}
                onChange={(e) => setPdfEndDate(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() =>
                  void exportAccountPdfStatement({
                    reportType: 'range',
                    account,
                    trades,
                    cashTransactions,
                    usdToInrRate,
                    language,
                    startDate: pdfStartDate,
                    endDate: pdfEndDate,
                  })
                }
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0f2d5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163d7a]"
              >
                <FileDown className="h-3.5 w-3.5" />
                Download Range PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Section 5: Fonts Menu */}
      {section === 'fonts' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <TypeIcon className="h-4 w-4 text-indigo-600" />
                <h3 className="font-display text-base font-bold text-slate-900">
                  {language === 'gu'
                    ? 'એપ ફોન્ટ સ્ટુડિયો (વિવિધ ફોન્ટ પસંદ કરો)'
                    : 'App Typography & Fonts Menu'}
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {language === 'gu'
                  ? 'આખી એપ્લિકેશન, ડેશબોર્ડ અને નંબર્સ માટે તમારી પસંદનો ફોન્ટ અને સાઇઝ પસંદ કરો.'
                  : 'Choose your preferred typeface and comfortable text size across the entire trading workspace.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setFontScaleInput(100);
                void onUpdateWorkspace({ fontFamily: 'jakarta', fontScale: 100 });
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {language === 'gu' ? 'ડિફોલ્ટ ફોન્ટ' : 'Reset Default Font'}
            </button>
          </div>

          {/* Live Typography Preview Card */}
          <div
            className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-2"
            style={{ fontFamily: activeFontDef.sansStack }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-indigo-700">
                LIVE PREVIEW · {activeFontDef.name} ({fontScaleInput}%)
              </span>
              <span className="font-mono text-xs font-bold text-emerald-700">
                XAUUSD +$148.50 (₹12,548) · 0.05 Lot
              </span>
            </div>
            <div
              className="text-lg font-bold text-slate-900"
              style={{ fontFamily: activeFontDef.displayStack }}
            >
              {language === 'gu'
                ? 'Vaadon Trade AI — સુરક્ષિત ગોલ્ડ ટ્રેડિંગ અને રિસ્ક કંટ્રોલ'
                : 'Vaadon Trade AI — Disciplined Gold P&L & Risk Terminal'}
            </div>
            <p className="text-xs text-slate-600">{activeFontDef.sampleNote}</p>
          </div>

          {/* Font Size Scale Slider */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-800">
              <span>
                {language === 'gu' ? 'ફોન્ટ સાઇઝ (Text Scale)' : 'Global Text Size Scale'}
              </span>
              <span className="font-mono font-bold text-indigo-700">{fontScaleInput}%</span>
            </div>
            <input
              type="range"
              min="90"
              max="115"
              step="1"
              value={fontScaleInput}
              onChange={(e) => setFontScaleInput(parseInt(e.target.value, 10))}
              onMouseUp={() => void onUpdateWorkspace({ fontScale: fontScaleInput })}
              onTouchEnd={() => void onUpdateWorkspace({ fontScale: fontScaleInput })}
              className="w-full accent-indigo-600"
            />
            <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-400">
              <span>90% Compact</span>
              <span>100% Standard</span>
              <span>115% Large</span>
            </div>
          </div>

          {/* Font Family Grid */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FONT_PRESETS.map((font) => {
              const selected = activeFontId === font.id;
              return (
                <button
                  key={font.id}
                  type="button"
                  onClick={() => void onUpdateWorkspace({ fontFamily: font.id })}
                  className={`flex flex-col items-start rounded-xl border p-4 text-left transition-all ${
                    selected
                      ? 'border-[#0f2d5c] bg-slate-50 ring-2 ring-[#0f2d5c]/20'
                      : 'border-slate-200 bg-white hover:border-slate-400'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="font-mono text-[9px] font-bold uppercase tracking-wider text-indigo-600">
                      {font.tag}
                    </span>
                    {selected && <Check className="h-4 w-4 text-[#0f2d5c]" />}
                  </div>
                  <div
                    className="mt-1.5 text-base font-bold text-slate-900"
                    style={{ fontFamily: font.displayStack }}
                  >
                    {language === 'gu' ? font.nameGu : font.name}
                  </div>
                  <div
                    className="mt-1 text-xs text-slate-600"
                    style={{ fontFamily: font.sansStack }}
                  >
                    Aa Bb 123 · $1,250.00 · ગુજરાતી
                  </div>
                  <div className="mt-1.5 text-[11px] text-slate-400">{font.sampleNote}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Section 6: Data Backup & Add Data (Import / Restore) */}
      {section === 'backup' && (
        <div className="space-y-6">
          {/* Current Stored Data Overview */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-medium text-slate-500">
                {language === 'gu' ? 'કુલ ટ્રેડ્સ' : 'Saved Trades'}
              </div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
                {trades.length}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-medium text-slate-500">
                {language === 'gu' ? 'ફંડ / વિડ્રોઅલ' : 'Fund Entries'}
              </div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
                {cashTransactions.length}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-medium text-slate-500">
                {language === 'gu' ? 'એક્ટિવ એકાઉન્ટ' : 'Active Account'}
              </div>
              <div className="mt-1 truncate text-sm font-bold text-slate-900">
                {account.accountLabel}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-medium text-slate-500">
                {language === 'gu' ? 'ફોર્મેટ' : 'Backup Format'}
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-emerald-700">
                JSON + CSV
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Left Card: Export / Backup Data */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Download className="h-4 w-4 text-emerald-700" />
                <h3 className="font-display text-base font-bold text-slate-900">
                  {language === 'gu'
                    ? '૧. ડેટા બેકઅપ લો (Download Backup)'
                    : '1. Data Backup (Export & Save)'}
                </h3>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                {language === 'gu'
                  ? 'તમારા બધા ટ્રેડ્સ, ફંડ/વિડ્રોઅલ, બ્રોકર એકાઉન્ટ્સ, લોટ નિયમો અને થીમ સેટિંગ્સની સુરક્ષિત બેકઅપ ફાઇલ ડાઉનલોડ કરો.'
                  : 'Download a complete backup file containing all broker accounts, trades, fund transactions, lot rules, and workspace settings.'}
              </p>

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const payload = exportWorkspaceBackup();
                    const blob = new Blob([JSON.stringify(payload, null, 2)], {
                      type: 'application/json',
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `vaadon-trade-backup-${todayStr}.json`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                    setBackupFeedback({
                      type: 'success',
                      message:
                        language === 'gu'
                          ? 'પૂર્ણ ડેટા બેકઅપ (.json) ડાઉનલોડ થઈ ગયો!'
                          : 'Full workspace backup (.json) downloaded!',
                    });
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <Download className="h-4 w-4" />
                  {language === 'gu'
                    ? 'પૂર્ણ ડેટા બેકઅપ ડાઉનલોડ (.JSON)'
                    : 'Download Full Backup (.JSON)'}
                </button>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      const payload = exportWorkspaceBackup();
                      void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
                      setCopiedBackupJson(true);
                      setTimeout(() => setCopiedBackupJson(false), 2000);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    {copiedBackupJson ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                        {language === 'gu' ? 'કોપી થયું' : 'Copied JSON'}
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        {language === 'gu' ? 'બેકઅપ કોપી કરો' : 'Copy Backup JSON'}
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const headers = [
                        'Date',
                        'Time',
                        'Pair',
                        'Direction',
                        'LotSize',
                        'OpenPrice',
                        'ClosePrice',
                        'PnlUSD',
                        'RiskStatus',
                        'Notes',
                      ];
                      const rows = trades.map((tr) =>
                        [
                          tr.tradeDate,
                          tr.tradeTime || '',
                          tr.pair,
                          tr.direction,
                          tr.lotSize,
                          tr.openPrice ?? '',
                          tr.closePrice ?? '',
                          tr.pnlUsd,
                          tr.riskStatus,
                          `"${String(tr.notes || '').replace(/"/g, '""')}"`,
                        ].join(',')
                      );
                      const csv = [headers.join(','), ...rows].join('\n');
                      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `vaadon-trades-${todayStr}.csv`;
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                      URL.revokeObjectURL(url);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                    {language === 'gu' ? 'ટ્રેડ્સ CSV (Excel)' : 'Export Trades (.CSV)'}
                  </button>
                </div>
              </div>
            </div>

            {/* Right Card: Add / Import / Restore Data */}
            <div className="rounded-2xl border border-indigo-200 bg-white p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Upload className="h-4 w-4 text-indigo-600" />
                <h3 className="font-display text-base font-bold text-slate-900">
                  {language === 'gu'
                    ? '૨. ડેટા એડ / રિસ્ટોર કરો (Import Data)'
                    : '2. Add Data / Restore Backup'}
                </h3>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                {language === 'gu'
                  ? 'તમારી જૂની બેકઅપ ફાઇલ (.json) અપલોડ કરો અથવા JSON પેસ્ટ કરો. તમે જૂનો ડેટા રાખીને નવો ડેટા ઉમેરી (Merge) શકો છો અથવા પૂરો રિસ્ટોર કરી શકો છો.'
                  : 'Upload a .json backup file or paste JSON below. Choose Merge to add missing entries safely, or Replace to do a full restore.'}
              </p>

              {/* Merge vs Replace Mode Selector */}
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
                <button
                  type="button"
                  onClick={() => setImportMode('merge')}
                  className={`rounded-lg py-2 text-xs font-semibold transition-all ${
                    importMode === 'merge'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {language === 'gu' ? 'નવો ડેટા એડ કરો (Merge)' : 'Add / Merge Data'}
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode('replace')}
                  className={`rounded-lg py-2 text-xs font-semibold transition-all ${
                    importMode === 'replace'
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {language === 'gu' ? 'પૂરો રિસ્ટોર (Replace)' : 'Full Restore (Replace)'}
                </button>
              </div>

              {/* File Picker */}
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-3 text-xs font-semibold text-slate-700 hover:border-indigo-400 hover:bg-indigo-50/40">
                <Upload className="h-4 w-4 text-indigo-600" />
                <span>
                  {language === 'gu'
                    ? 'બેકઅપ ફાઇલ પસંદ કરો (.JSON)'
                    : 'Choose Backup File (.JSON)'}
                </span>
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      setBackupJsonText(String(reader.result || ''));
                      setBackupFeedback(null);
                    };
                    reader.readAsText(file);
                    e.target.value = '';
                  }}
                />
              </label>

              {/* Paste JSON Area */}
              <textarea
                rows={4}
                value={backupJsonText}
                onChange={(e) => {
                  setBackupJsonText(e.target.value);
                  setBackupFeedback(null);
                }}
                placeholder={
                  language === 'gu'
                    ? 'અથવા અહીં બેકઅપ JSON કોડ પેસ્ટ કરો...'
                    : 'Or paste backup JSON content here...'
                }
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />

              {/* Parsed Preview */}
              {parsedBackupPreview && (
                <div
                  className={`rounded-lg border px-3 py-2 text-[11px] ${
                    parsedBackupPreview.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-red-200 bg-red-50 text-red-700'
                  }`}
                >
                  {parsedBackupPreview.ok ? (
                    <span className="font-mono font-semibold">
                      Ready: {parsedBackupPreview.accounts} Accounts ·{' '}
                      {parsedBackupPreview.trades} Trades · {parsedBackupPreview.cash} Funds ·{' '}
                      {parsedBackupPreview.rules} Rules
                    </span>
                  ) : (
                    <span>{parsedBackupPreview.error}</span>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={backupBusy || !parsedBackupPreview?.ok}
                onClick={async () => {
                  if (!parsedBackupPreview?.ok) return;
                  setBackupBusy(true);
                  setBackupFeedback(null);
                  try {
                    const summary = await importWorkspaceBackup(
                      parsedBackupPreview.raw,
                      importMode
                    );
                    setBackupFeedback({
                      type: 'success',
                      message:
                        language === 'gu'
                          ? `સફળતાપૂર્વક અપડેટ થયું: +${summary.tradesAdded} ટ્રેડ્સ, +${summary.cashAdded} ફંડ એન્ટ્રી, +${summary.accountsAdded} એકાઉન્ટ્સ.`
                          : `Imported successfully: ${summary.tradesAdded} trades, ${summary.cashAdded} fund entries, ${summary.accountsAdded} accounts.`,
                    });
                    setBackupJsonText('');
                  } catch (err) {
                    setBackupFeedback({
                      type: 'error',
                      message:
                        err instanceof Error ? err.message : 'Unable to import backup data.',
                    });
                  } finally {
                    setBackupBusy(false);
                  }
                }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Database className="h-4 w-4" />
                {importMode === 'merge'
                  ? language === 'gu'
                    ? 'ડેટા એડ કરો (Add to Workspace)'
                    : 'Add Data to Workspace'
                  : language === 'gu'
                  ? 'પૂરો બેકઅપ રિસ્ટોર કરો'
                  : 'Restore Full Backup'}
              </button>

              {backupFeedback && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                    backupFeedback.type === 'success'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-red-200 bg-red-50 text-red-700'
                  }`}
                >
                  {backupFeedback.message}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
