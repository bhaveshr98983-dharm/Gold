import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModalPortal } from './ModalPortal';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  Trophy,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import {
  AiAccountAnalysis,
  BrokerAccount,
  CashTransaction,
  InterestMode,
  Language,
  LotRuleTier,
  TradeEntry,
} from '../types';
import { t } from '../utils/i18n';
import {
  buildDailyPnlSeriesForRange,
  computeBalanceBeforeDate,
  computeClosingBalanceOnDate,
  computeCurrentBalance,
  computeFivePercentLossDateSet,
  computeMonthlyGoalTarget,
  computeOvertradeStats,
  evaluateAccountLossLimits,
  evaluateDailyTargetWithCarryover,
  evaluateLocalAccountRisk,
  formatInr,
  formatLot,
  formatUsd,
  getDailyTargetRange,
  getEffectiveTradingDays,
  getLocalDateStr,
  getLossLimitSettings,
  parseLocalDateStr,
  resolveAllowedLot,
  round2,
  simulateFixedDays,
} from '../utils/tradingMath';
import { KpiMountainWave, MiniScenicThumb } from './AlpineScenery';

interface OverviewTabProps {
  account: BrokerAccount;
  trades: TradeEntry[];
  cashTransactions?: CashTransaction[];
  lotRules: LotRuleTier[];
  lotStepAmount: number;
  lotStepIncrement: number;
  usdToInrRate: number;
  isLiveRate?: boolean;
  isFetchingLiveRate?: boolean;
  onRefreshLiveRate?: () => Promise<void>;
  language: Language;
  onOpenLogTrade: (date?: string) => void;
  onEditTrade: (trade: TradeEntry) => void;
  onUpdateAccount?: (
    accountId: string,
    patch: Partial<{
      openingBalance: number;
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
    }>
  ) => Promise<void>;
  onNavigateCalendar: () => void;
  onNavigateRules: () => void;
  onNavigateJourney: () => void;
  selectedDate?: string;
  onSelectedDateChange?: (dateStr: string) => void;
}

function getMidnightCountdown(): string {
  const now = new Date();
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0);
  const diffSec = Math.max(0, Math.floor((midnight.getTime() - now.getTime()) / 1000));
  const hrs = String(Math.floor(diffSec / 3600)).padStart(2, '0');
  const mins = String(Math.floor((diffSec % 3600) / 60)).padStart(2, '0');
  const secs = String(diffSec % 60).padStart(2, '0');
  return `${hrs}:${mins}:${secs}`;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  account,
  trades,
  cashTransactions = [],
  lotRules,
  lotStepAmount,
  lotStepIncrement,
  usdToInrRate,
  isLiveRate = false,
  isFetchingLiveRate = false,
  onRefreshLiveRate,
  language,
  onOpenLogTrade,
  onEditTrade,
  onUpdateAccount,
  onNavigateCalendar,
  onNavigateRules,
  onNavigateJourney,
  selectedDate: controlledSelectedDate,
  onSelectedDateChange,
}) => {
  const copy = t(language);
  const todayStr = getLocalDateStr();
  const [internalSelectedDate, setInternalSelectedDate] = useState(todayStr);
  const selectedDate = controlledSelectedDate || internalSelectedDate;
  const setSelectedDate = useCallback(
    (nextDate: string) => {
      setInternalSelectedDate(nextDate);
      onSelectedDateChange?.(nextDate);
    },
    [onSelectedDateChange]
  );

  // Search & Chart State
  const [tradeSearch, setTradeSearch] = useState('');
  const [chartTab, setChartTab] = useState<'balance' | 'daily'>('balance');
  const [rangePreset, setRangePreset] = useState<'7D' | '14D' | '30D' | 'ALL' | 'CUSTOM'>('14D');
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [customStartDate, setCustomStartDate] = useState(() => `${todayStr.slice(0, 7)}-01`);
  const [customEndDate, setCustomEndDate] = useState(todayStr);

  const [hoveredBalIdx, setHoveredBalIdx] = useState<number | null>(null);
  const [hoveredDailyIdx, setHoveredDailyIdx] = useState<number | null>(null);
  const balSvgRef = useRef<SVGSVGElement | null>(null);
  const dailySvgRef = useRef<SVGSVGElement | null>(null);
  const dailyTouchMovedRef = useRef(false);

  // Countdown to midnight reset
  const [resetCountdown, setResetCountdown] = useState(() => getMidnightCountdown());
  useEffect(() => {
    const timer = setInterval(() => {
      setResetCountdown(getMidnightCountdown());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // In-place Pop-up Modal for Risk Shield, Lot Milestones & Targets
  const [shieldPopupTab, setShieldPopupTab] = useState<'loss' | 'lots' | 'targets' | null>(null);
  const [popupSavedMsg, setPopupSavedMsg] = useState('');

  // Editable Daily & Monthly/Overall Loss Circuit Breaker state
  const lossLimitDefaults = getLossLimitSettings(account);
  const [dailyLossDraft, setDailyLossDraft] = useState(String(lossLimitDefaults.dailyLossPct));
  const [monthlyLossDraft, setMonthlyLossDraft] = useState(String(lossLimitDefaults.monthlyLossPct));
  const [enforceLockDraft, setEnforceLockDraft] = useState(lossLimitDefaults.enforceLossLock);
  const [savingLimits, setSavingLimits] = useState(false);

  // Editable Daily & Monthly Targets state
  const initDailyRange = getDailyTargetRange(account);
  const [dailyTargetDraft, setDailyTargetDraft] = useState(String(initDailyRange.maxPct));
  const [monthlyTargetDraft, setMonthlyTargetDraft] = useState(
    String(account.monthlyTargetMaxPercent || account.monthlyTargetPercent || 25)
  );
  const [dailyModeDraft, setDailyModeDraft] = useState<InterestMode>(account.dailyInterestMode);
  const [monthlyModeDraft, setMonthlyModeDraft] = useState<InterestMode>(account.monthlyInterestMode);
  const [savingTargets, setSavingTargets] = useState(false);

  useEffect(() => {
    const nextLimits = getLossLimitSettings(account);
    setDailyLossDraft(String(nextLimits.dailyLossPct));
    setMonthlyLossDraft(String(nextLimits.monthlyLossPct));
    setEnforceLockDraft(nextLimits.enforceLossLock);
    const nextDailyRange = getDailyTargetRange(account);
    setDailyTargetDraft(String(nextDailyRange.maxPct));
    setMonthlyTargetDraft(
      String(account.monthlyTargetMaxPercent || account.monthlyTargetPercent || 25)
    );
    setDailyModeDraft(account.dailyInterestMode);
    setMonthlyModeDraft(account.monthlyInterestMode);
  }, [
    account,
    account.id,
    account.dailyLossLimitPercent,
    account.monthlyLossLimitPercent,
    account.enforceLossLock,
    account.dailyTargetPercent,
    account.dailyTargetMaxPercent,
    account.monthlyTargetPercent,
    account.monthlyTargetMaxPercent,
    account.dailyInterestMode,
    account.monthlyInterestMode,
  ]);

  useEffect(() => {
    if (!shieldPopupTab) return;
    setPopupSavedMsg('');
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShieldPopupTab(null);
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [shieldPopupTab]);

  const [aiAnalysis, setAiAnalysis] = useState<AiAccountAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  const selectedDateObj = useMemo(() => {
    const [y, m, d] = selectedDate.split('-').map((n) => parseInt(n, 10));
    if (!y || !m || !d) return new Date();
    return new Date(y, m - 1, d);
  }, [selectedDate]);

  const currentYear = selectedDateObj.getFullYear();
  const currentMonthIdx = selectedDateObj.getMonth();
  const monthPrefix = `${currentYear}-${String(currentMonthIdx + 1).padStart(2, '0')}`;

  const shiftSelectedDate = (deltaDays: number) => {
    const next = new Date(
      selectedDateObj.getFullYear(),
      selectedDateObj.getMonth(),
      selectedDateObj.getDate() + deltaDays
    );
    setSelectedDate(getLocalDateStr(next));
  };

  const accountTrades = useMemo(
    () => trades.filter((tr) => tr.accountId === account.id),
    [trades, account.id]
  );

  const accountCash = useMemo(
    () => cashTransactions.filter((tx) => tx.accountId === account.id),
    [cashTransactions, account.id]
  );

  const upToViewingTrades = useMemo(
    () => accountTrades.filter((tr) => tr.tradeDate <= selectedDate),
    [accountTrades, selectedDate]
  );

  const upToViewingCash = useMemo(
    () => accountCash.filter((tx) => tx.txDate <= selectedDate),
    [accountCash, selectedDate]
  );

  const filteredRecentTrades = useMemo(() => {
    const q = tradeSearch.trim().toLowerCase();
    if (!q) return upToViewingTrades;
    return upToViewingTrades.filter(
      (tr) =>
        tr.pair.toLowerCase().includes(q) ||
        tr.direction.toLowerCase().includes(q) ||
        tr.tradeDate.includes(q) ||
        (tr.notes || '').toLowerCase().includes(q)
    );
  }, [tradeSearch, upToViewingTrades]);

  const metrics = useMemo(() => {
    const currentBalance = computeCurrentBalance(account.openingBalance, accountTrades, accountCash);
    const closingBalanceOnSelectedDate = computeClosingBalanceOnDate(
      account.openingBalance,
      accountTrades,
      selectedDate,
      accountCash
    );
    const totalNetPnl = round2(upToViewingTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
    const lotInfo = resolveAllowedLot(
      closingBalanceOnSelectedDate,
      lotRules,
      lotStepAmount,
      lotStepIncrement
    );

    const sortedLotTiers = [...lotRules].sort((a, b) => a.minBalance - b.minBalance);
    const safeStepAmt = lotStepAmount > 0 ? lotStepAmount : 300;
    const safeStepInc = lotStepIncrement > 0 ? lotStepIncrement : 0.01;
    let currentTierMin = 1;
    let prevLowerLot = 0.01;
    if (sortedLotTiers.length === 0) {
      const steps = Math.max(0, Math.floor((Math.max(0, closingBalanceOnSelectedDate) - 1) / safeStepAmt));
      currentTierMin = steps * safeStepAmt + 1;
      prevLowerLot = round2(Math.max(0.01, lotInfo.allowedLot - safeStepInc));
    } else {
      const topTier = sortedLotTiers[sortedLotTiers.length - 1];
      if (closingBalanceOnSelectedDate > topTier.maxBalance) {
        const excess = closingBalanceOnSelectedDate - topTier.maxBalance;
        const stepIdx = Math.max(1, Math.ceil(excess / safeStepAmt));
        currentTierMin = topTier.maxBalance + (stepIdx - 1) * safeStepAmt + 1;
        prevLowerLot =
          stepIdx > 1
            ? round2(topTier.lotSize + (stepIdx - 1) * safeStepInc)
            : round2(topTier.lotSize);
      } else {
        let matchedIdx = 0;
        for (let i = 0; i < sortedLotTiers.length; i++) {
          if (closingBalanceOnSelectedDate >= sortedLotTiers[i].minBalance) {
            matchedIdx = i;
          }
        }
        currentTierMin = sortedLotTiers[matchedIdx]?.minBalance ?? 1;
        prevLowerLot =
          matchedIdx > 0
            ? round2(sortedLotTiers[matchedIdx - 1].lotSize)
            : round2(Math.max(0.01, (sortedLotTiers[0]?.lotSize ?? lotInfo.allowedLot) - safeStepInc));
      }
    }
    const twoPctRiskUsd = round2(Math.max(0, closingBalanceOnSelectedDate) * 0.02);

    const dailyRange = getDailyTargetRange(account);
    const effectiveMonthDays = getEffectiveTradingDays(currentYear, currentMonthIdx, account);

    const carryoverEval = evaluateDailyTargetWithCarryover(
      account,
      accountTrades,
      selectedDate,
      accountCash
    );

    const lossEval = evaluateAccountLossLimits(account, accountTrades, selectedDate, accountCash);

    const todayMaxTargetUsd = carryoverEval.adjustedTargetUsd;
    const todayNetPnl = carryoverEval.dayNetPnlUsd;
    const todayTradeCount = carryoverEval.dayTradeCount;
    const isDailyMaxReached =
      todayMaxTargetUsd === 0
        ? carryoverEval.carryoverCreditInUsd > 0
        : todayNetPnl >= todayMaxTargetUsd;

    const startOfMonthBalance = computeBalanceBeforeDate(
      account.openingBalance,
      accountTrades,
      `${monthPrefix}-01`,
      accountCash
    );
    const monthlyBaseCapital =
      account.monthlyInterestMode === 'compounding'
        ? Math.max(0, startOfMonthBalance)
        : Math.max(0, account.openingBalance);

    const monthlyPlan = simulateFixedDays(
      monthlyBaseCapital,
      dailyRange.minPct,
      effectiveMonthDays,
      account.monthlyInterestMode
    );
    const monthlyGoal = computeMonthlyGoalTarget({
      monthlyBaseCapital,
      account,
      simulatedTotalProfit: monthlyPlan.totalProfit,
    });
    const monthlyTrades = upToViewingTrades.filter((tr) => tr.tradeDate.startsWith(monthPrefix));
    const monthlyNetPnl = round2(monthlyTrades.reduce((sum, tr) => sum + tr.pnlUsd, 0));

    const fivePctLossDates = computeFivePercentLossDateSet(
      account.openingBalance,
      upToViewingTrades,
      upToViewingCash
    );
    const overtradeStats = computeOvertradeStats(upToViewingTrades);

    const winTrades = upToViewingTrades.filter((tr) => tr.pnlUsd > 0);
    const lossTrades = upToViewingTrades.filter((tr) => tr.pnlUsd < 0);
    const grossWinUsd = round2(winTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
    const grossLossAbsUsd = round2(Math.abs(lossTrades.reduce((s, tr) => s + tr.pnlUsd, 0)));

    const avgWinUsd = winTrades.length > 0 ? round2(grossWinUsd / winTrades.length) : 0;
    const avgLossUsd = lossTrades.length > 0 ? round2(grossLossAbsUsd / lossTrades.length) : 0;
    const winRate =
      upToViewingTrades.length > 0 ? round2((winTrades.length / upToViewingTrades.length) * 100) : 0;
    const profitFactor = grossLossAbsUsd > 0 ? round2(grossWinUsd / grossLossAbsUsd) : null;

    const safeTrades = upToViewingTrades.filter(
      (tr) => tr.riskStatus === 'safe' && !fivePctLossDates.has(tr.tradeDate)
    ).length;
    const riskyTrades = upToViewingTrades.filter((tr) => tr.riskStatus === 'risky').length;
    const highRiskTrades = upToViewingTrades.filter((tr) => tr.riskStatus === 'high_risk').length;
    const disciplineScore =
      upToViewingTrades.length > 0 ? round2((safeTrades / upToViewingTrades.length) * 100) : 100;

    const returnPct =
      account.openingBalance > 0
        ? round2((totalNetPnl / account.openingBalance) * 100)
        : 0;

    // Pair performance breakdown for Top Skills/Pairs bar card
    const byPair = new Map<string, { wins: number; count: number }>();
    for (const tr of upToViewingTrades) {
      const p = (tr.pair || 'XAUUSD').toUpperCase();
      const cur = byPair.get(p) || { wins: 0, count: 0 };
      cur.count += 1;
      if (tr.pnlUsd > 0) cur.wins += 1;
      byPair.set(p, cur);
    }
    const topPairs = Array.from(byPair.entries())
      .map(([pair, s]) => ({
        pair,
        winPct: Math.round((s.wins / Math.max(1, s.count)) * 100),
        count: s.count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 2);

    return {
      currentBalance,
      closingBalanceOnSelectedDate,
      totalNetPnl,
      returnPct,
      lotInfo,
      currentTierMin,
      prevLowerLot,
      twoPctRiskUsd,
      dailyRange,
      lossEval,
      todayTradeCount,
      todayNetPnl,
      todayMaxTargetUsd,
      isDailyMaxReached,
      monthlyGoal,
      monthlyNetPnl,
      fivePctLossDates,
      winCount: winTrades.length,
      lossCount: lossTrades.length,
      avgWinUsd,
      avgLossUsd,
      winRate,
      profitFactor,
      riskyTrades,
      highRiskTrades,
      overtrades: overtradeStats.overtradeTradesCount,
      disciplineScore,
      topPairs,
    };
  }, [
    account,
    accountTrades,
    accountCash,
    upToViewingTrades,
    upToViewingCash,
    lotRules,
    lotStepAmount,
    lotStepIncrement,
    selectedDate,
    currentYear,
    currentMonthIdx,
    monthPrefix,
  ]);

  const localBaselineAnalysis = useMemo(
    () =>
      evaluateLocalAccountRisk({
        openingBalance: account.openingBalance,
        currentBalance: metrics.closingBalanceOnSelectedDate,
        riskyCount: metrics.riskyTrades,
        highRiskCount: metrics.highRiskTrades,
        overtradeCount: metrics.overtrades,
        totalTrades: upToViewingTrades.length,
        dailyTargetPercent: metrics.dailyRange.maxPct,
        language,
      }),
    [
      account.openingBalance,
      metrics.dailyRange.maxPct,
      metrics.closingBalanceOnSelectedDate,
      metrics.riskyTrades,
      metrics.highRiskTrades,
      metrics.overtrades,
      upToViewingTrades.length,
      language,
    ]
  );

  useEffect(() => {
    setAiAnalysis(null);
    setAiError('');
  }, [account.id, language]);

  useEffect(() => {
    setHoveredBalIdx(null);
    setHoveredDailyIdx(null);
  }, [selectedDate, rangePreset]);

  const handleSaveLossLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateAccount) return;
    setSavingLimits(true);
    setPopupSavedMsg('');
    try {
      const dLoss = round2(Math.min(100, Math.max(0.1, parseFloat(dailyLossDraft) || 2)));
      const mLoss = round2(Math.min(100, Math.max(0.5, parseFloat(monthlyLossDraft) || 12)));
      await onUpdateAccount(account.id, {
        dailyLossLimitPercent: dLoss,
        monthlyLossLimitPercent: mLoss,
        enforceLossLock: enforceLockDraft,
      });
      setDailyLossDraft(String(dLoss));
      setMonthlyLossDraft(String(mLoss));
      setPopupSavedMsg(language === 'gu' ? 'લોસ લિમિટ સેવ થઈ ગઈ!' : 'Loss limits updated!');
    } finally {
      setSavingLimits(false);
    }
  };

  const handleSaveTargets = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateAccount) return;
    setSavingTargets(true);
    setPopupSavedMsg('');
    try {
      const dPct = round2(Math.min(100, Math.max(0.1, parseFloat(dailyTargetDraft) || 1)));
      const mPct = round2(Math.min(500, Math.max(0.5, parseFloat(monthlyTargetDraft) || 25)));
      await onUpdateAccount(account.id, {
        dailyTargetPercent: dPct,
        dailyTargetMinPercent: dPct,
        dailyTargetMaxPercent: dPct,
        monthlyTargetPercent: mPct,
        monthlyTargetMinPercent: mPct,
        monthlyTargetMaxPercent: mPct,
        dailyInterestMode: dailyModeDraft,
        monthlyInterestMode: monthlyModeDraft,
      });
      setDailyTargetDraft(String(dPct));
      setMonthlyTargetDraft(String(mPct));
      setPopupSavedMsg(
        language === 'gu' ? 'Today અને Monthly ટાર્ગેટ સેવ થઈ ગયા!' : 'Today & Monthly targets saved!'
      );
    } finally {
      setSavingTargets(false);
    }
  };

  const runAiAnalysis = useCallback(async () => {
    setAiLoading(true);
    setAiError('');
    try {
      const res = await fetch('/api/ai/analyze-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountLabel: account.accountLabel,
          openingBalance: account.openingBalance,
          currentBalance: metrics.currentBalance,
          dailyTargetPercent: metrics.dailyRange.maxPct,
          dailyInterestMode: account.dailyInterestMode,
          monthlyInterestMode: account.monthlyInterestMode,
          allowedLot: metrics.lotInfo.allowedLot,
          matchedRangeLabel: metrics.lotInfo.matchedRangeLabel,
          totalTrades: accountTrades.length,
          todayTradesCount: metrics.todayTradeCount,
          todayNetPnl: metrics.todayNetPnl,
          todayTargetUsd: metrics.todayMaxTargetUsd,
          riskyCount: metrics.riskyTrades,
          highRiskCount: metrics.highRiskTrades,
          overtradeCount: metrics.overtrades,
          winRate: metrics.winRate,
          monthlyNetPnl: metrics.monthlyNetPnl,
          monthlyTargetUsd: metrics.monthlyGoal.maxGoalUsd,
          language,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'AI service unavailable');
      }
      const data = (await res.json()) as AiAccountAnalysis;
      setAiAnalysis(data);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach AI analyzer');
    } finally {
      setAiLoading(false);
    }
  }, [account, accountTrades.length, metrics, language]);

  // Shared Date Range Window
  const rangeWindow = useMemo(() => {
    if (rangePreset === 'CUSTOM') {
      const rawA = customStartDate || selectedDate;
      const rawB = customEndDate || selectedDate;
      const startDateStr = rawA <= rawB ? rawA : rawB;
      const endDateStr = rawA <= rawB ? rawB : rawA;
      return {
        startDateStr,
        endDateStr,
        label: `${startDateStr.slice(5)} → ${endDateStr.slice(5)}`,
      };
    }

    if (rangePreset === 'ALL') {
      const allDates = [
        ...accountTrades.filter((tr) => tr.tradeDate <= selectedDate).map((tr) => tr.tradeDate),
        ...accountCash.filter((tx) => tx.txDate <= selectedDate).map((tx) => tx.txDate),
      ].sort((a, b) => a.localeCompare(b));
      const endObj = parseLocalDateStr(selectedDate);
      const fallbackStart = getLocalDateStr(
        new Date(endObj.getFullYear(), endObj.getMonth(), endObj.getDate() - 13)
      );
      const startDateStr =
        allDates.length > 0 && allDates[0] < selectedDate ? allDates[0] : fallbackStart;
      return {
        startDateStr,
        endDateStr: selectedDate,
        label: 'All Time',
      };
    }

    const days = rangePreset === '7D' ? 7 : rangePreset === '30D' ? 30 : 14;
    const endObj = parseLocalDateStr(selectedDate);
    const startObj = new Date(endObj.getFullYear(), endObj.getMonth(), endObj.getDate() - (days - 1));
    return {
      startDateStr: getLocalDateStr(startObj),
      endDateStr: selectedDate,
      label: `Last ${days}D`,
    };
  }, [rangePreset, customStartDate, customEndDate, selectedDate, accountTrades, accountCash]);

  // Balance Curve Series
  const balanceSeries = useMemo(() => {
    const startObj = parseLocalDateStr(rangeWindow.startDateStr);
    const endObj = parseLocalDateStr(rangeWindow.endDateStr);
    const safeStart = startObj <= endObj ? startObj : endObj;
    const diffDays = Math.min(
      90,
      Math.max(1, Math.round((endObj.getTime() - safeStart.getTime()) / 86400000))
    );
    const effectiveStart = new Date(
      endObj.getFullYear(),
      endObj.getMonth(),
      endObj.getDate() - diffDays
    );

    const dates: string[] = [];
    for (let i = 0; i <= diffDays; i++) {
      const d = new Date(
        effectiveStart.getFullYear(),
        effectiveStart.getMonth(),
        effectiveStart.getDate() + i
      );
      dates.push(getLocalDateStr(d));
    }

    return dates.map((dateStr) => {
      const dObj = parseLocalDateStr(dateStr);
      const balanceUsd = computeClosingBalanceOnDate(
        account.openingBalance,
        accountTrades,
        dateStr,
        accountCash
      );
      const dayPnlUsd = round2(
        accountTrades.filter((tr) => tr.tradeDate === dateStr).reduce((s, tr) => s + tr.pnlUsd, 0)
      );
      return {
        dateStr,
        shortLabel: dObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        balanceUsd,
        dayPnlUsd,
      };
    });
  }, [account.openingBalance, accountTrades, accountCash, rangeWindow]);

  const balanceChart = useMemo(() => {
    const width = 680;
    const height = 220;
    const padLeft = 64;
    const padRight = 22;
    const padTop = 18;
    const padBottom = 28;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const vals = balanceSeries.map((p) => p.balanceUsd);
    const rawMin = vals.length > 0 ? Math.min(...vals) : account.openingBalance;
    const rawMax = vals.length > 0 ? Math.max(...vals) : account.openingBalance;
    const pad = Math.max(10, (rawMax - rawMin) * 0.25 || rawMax * 0.02 || 50);
    const minVal = rawMin - pad;
    const maxVal = rawMax + pad;
    const span = maxVal - minVal || 100;

    const toY = (v: number) => padTop + ((maxVal - v) / span) * plotH;

    const pts = balanceSeries.map((p, idx) => {
      const x =
        balanceSeries.length <= 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (balanceSeries.length - 1)) * plotW;
      const y = toY(p.balanceUsd);
      return { ...p, x, y };
    });

    const linePath = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      pts.length > 1
        ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(height - padBottom).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(height - padBottom).toFixed(1)} Z`
        : '';

    const gridTicks = [maxVal, round2(minVal + span * 0.66), round2(minVal + span * 0.33), minVal];
    const labelStep = pts.length > 20 ? 5 : pts.length > 10 ? 3 : 1;

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      pts,
      linePath,
      areaPath,
      gridTicks,
      toY,
      labelStep,
    };
  }, [balanceSeries, account.openingBalance]);

  const dailySeries = useMemo(
    () =>
      buildDailyPnlSeriesForRange(
        account,
        accountTrades,
        rangeWindow.startDateStr,
        rangeWindow.endDateStr,
        accountCash
      ),
    [account, accountTrades, accountCash, rangeWindow]
  );

  const dailyChart = useMemo(() => {
    const width = 680;
    const height = 220;
    const padLeft = 62;
    const padRight = 20;
    const padTop = 18;
    const padBottom = 28;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const vals = dailySeries.flatMap((d) => [d.pnlUsd, d.cumPnlUsd, d.targetUsd, 0]);
    const rawMin = vals.length > 0 ? Math.min(...vals, 0) : 0;
    const rawMax = vals.length > 0 ? Math.max(...vals, 1) : 10;
    const pad = Math.max(2, (rawMax - rawMin) * 0.12);
    const minVal = rawMin < 0 ? rawMin - pad : Math.min(0, rawMin);
    const maxVal = rawMax + pad;
    const span = maxVal - minVal || 10;

    const toY = (v: number) => padTop + ((maxVal - v) / span) * plotH;
    const zeroY = toY(0);
    const refTargetUsd =
      dailySeries.length > 0
        ? dailySeries[dailySeries.length - 1].targetUsd
        : metrics.todayMaxTargetUsd;
    const targetY = toY(refTargetUsd);
    const colWidth = plotW / Math.max(1, dailySeries.length);
    const barW = Math.max(6, Math.min(26, colWidth * 0.6));

    const bars = dailySeries.map((pt, idx) => {
      const cx = padLeft + idx * colWidth + colWidth / 2;
      const valY = toY(pt.pnlUsd);
      const cumY = toY(pt.cumPnlUsd);
      const y = pt.pnlUsd >= 0 ? valY : zeroY;
      const h = pt.tradeCount === 0 ? 2 : Math.max(3, Math.abs(valY - zeroY));
      return { ...pt, cx, x: cx - barW / 2, y, h, barW, cumY };
    });

    const cumPath = bars
      .map((b, i) => `${i === 0 ? 'M' : 'L'} ${b.cx.toFixed(1)} ${b.cumY.toFixed(1)}`)
      .join(' ');

    const periodNetPnlUsd = round2(dailySeries.reduce((s, d) => s + d.pnlUsd, 0));
    const gridTicks = [maxVal, round2((maxVal + minVal) / 2), minVal];
    const labelStep = dailySeries.length > 22 ? 5 : dailySeries.length > 10 ? 3 : 1;

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      zeroY,
      targetY,
      refTargetUsd,
      periodNetPnlUsd,
      bars,
      cumPath,
      gridTicks,
      toY,
      labelStep,
    };
  }, [dailySeries, metrics.todayMaxTargetUsd]);

  const activeAnalysis = aiAnalysis || localBaselineAnalysis;
  const hoveredBal = hoveredBalIdx !== null ? balanceChart.pts[hoveredBalIdx] : null;
  const hoveredDaily = hoveredDailyIdx !== null ? dailyChart.bars[hoveredDailyIdx] : null;

  const handleBalTouch = useCallback(
    (e: React.TouchEvent<SVGSVGElement>) => {
      const svg = balSvgRef.current;
      const touch = e.touches[0];
      if (!svg || !touch || balanceChart.pts.length === 0) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0) return;
      const svgX = ((touch.clientX - rect.left) / rect.width) * balanceChart.width;
      let nearestIdx = 0;
      let minDist = Infinity;
      for (let i = 0; i < balanceChart.pts.length; i++) {
        const dist = Math.abs(balanceChart.pts[i].x - svgX);
        if (dist < minDist) {
          minDist = dist;
          nearestIdx = i;
        }
      }
      setHoveredBalIdx(nearestIdx);
    },
    [balanceChart]
  );

  const handleDailyTouch = useCallback(
    (e: React.TouchEvent<SVGSVGElement>, isMove = false) => {
      dailyTouchMovedRef.current = isMove;
      const svg = dailySvgRef.current;
      const touch = e.touches[0];
      if (!svg || !touch || dailyChart.bars.length === 0) return;
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0) return;
      const svgX = ((touch.clientX - rect.left) / rect.width) * dailyChart.width;
      let nearestIdx = 0;
      let minDist = Infinity;
      for (let i = 0; i < dailyChart.bars.length; i++) {
        const dist = Math.abs(dailyChart.bars[i].cx - svgX);
        if (dist < minDist) {
          minDist = dist;
          nearestIdx = i;
        }
      }
      setHoveredDailyIdx(nearestIdx);
    },
    [dailyChart]
  );

  const dailyGoalPct =
    metrics.todayMaxTargetUsd > 0
      ? Math.min(100, Math.max(0, round2((metrics.todayNetPnl / metrics.todayMaxTargetUsd) * 100)))
      : metrics.todayNetPnl > 0
        ? 100
        : 0;

  const monthlyGoalTarget = Math.max(metrics.monthlyGoal.maxGoalUsd, 1);
  const monthlyGoalPct = Math.min(
    100,
    Math.max(0, round2((metrics.monthlyNetPnl / monthlyGoalTarget) * 100))
  );

  const dailyLossUsagePct =
    metrics.lossEval.dailyMaxLossUsd > 0
      ? Math.min(
          100,
          Math.max(0, round2((metrics.lossEval.dailyLossUsedUsd / metrics.lossEval.dailyMaxLossUsd) * 100))
        )
      : 0;

  // Donut Ring Math (matches Training Progress donut in reference photo)
  const donutRadius = 54;
  const donutCirc = 2 * Math.PI * donutRadius;
  const achievedArcPct = Math.max(0, Math.min(100, monthlyGoalPct));
  const riskArcPct = Math.max(0, Math.min(100 - achievedArcPct, Math.round(dailyLossUsagePct * 0.25)));
  const remainingArcPct = Math.max(0, round2(100 - achievedArcPct - riskArcPct));

  const achievedLen = (achievedArcPct / 100) * donutCirc;
  const riskLen = (riskArcPct / 100) * donutCirc;
  const remainingLen = Math.max(0, donutCirc - achievedLen - riskLen);

  // Ranked 5 bars for "Top Skills" / Performance card matching reference photo
  const rankedBars = useMemo(() => {
    const items: { label: string; pct: number; color: string }[] = [
      {
        label: language === 'gu' ? 'વિન રેશિયો (Win Rate)' : 'Win Ratio',
        pct: Math.round(metrics.winRate),
        color: '#1E6B7B',
      },
      {
        label: language === 'gu' ? 'નિયમ શિસ્ત (Discipline)' : 'Rule Discipline',
        pct: Math.round(metrics.disciplineScore),
        color: '#5B806C',
      },
      {
        label: language === 'gu' ? 'દૈનિક ટાર્ગેટ ગતિ' : 'Daily Target Pace',
        pct: Math.round(dailyGoalPct),
        color: '#E5954B',
      },
      {
        label: language === 'gu' ? 'માસિક લક્ષ્ય પ્રગતિ' : 'Monthly Goal Pace',
        pct: Math.round(monthlyGoalPct),
        color: '#8D81A8',
      },
    ];

    if (metrics.topPairs[0]) {
      items.push({
        label: `${metrics.topPairs[0].pair} (${metrics.topPairs[0].count} trades)`,
        pct: metrics.topPairs[0].winPct,
        color: '#6C9CA8',
      });
    } else {
      const pfScore =
        metrics.profitFactor !== null ? Math.min(100, Math.round(metrics.profitFactor * 35)) : 100;
      items.push({
        label: language === 'gu' ? 'જોખમ સુરક્ષા સ્તર' : 'Account Safety Score',
        pct: pfScore,
        color: '#6C9CA8',
      });
    }
    return items;
  }, [dailyGoalPct, language, metrics, monthlyGoalPct]);

  return (
    <div className="space-y-6">
      {/* ==================== EDITORIAL HERO HEADER (MATCHING PHOTO) ==================== */}
      <div className="flex flex-col gap-5 pt-2 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#4F6C75]">
            <span className="font-semibold text-[#164452]">{account.brokerName}</span>
            <span aria-hidden="true">·</span>
            <span>{account.leverage || '1:500'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-semibold tabular-nums text-[#164452]">
              1$ = ₹{usdToInrRate.toFixed(2)}
            </span>
            <span className={isLiveRate ? 'font-bold text-[#1E6B7B]' : 'text-[#6A828A]'}>
              {isLiveRate ? 'LIVE' : 'FX'}
            </span>
            {onRefreshLiveRate && (
              <button
                type="button"
                onClick={() => void onRefreshLiveRate()}
                disabled={isFetchingLiveRate}
                title="Refresh live USD/INR rate"
                className="rounded-full border border-[#DFD4BF] bg-[#FAF5EB]/90 p-1 text-[#4F6C75] hover:text-[#133A46]"
              >
                <RefreshCw className={`h-3 w-3 ${isFetchingLiveRate ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>

          <h1 className="font-editorial text-3xl font-bold leading-tight tracking-tight text-[#123B48] sm:text-4xl">
            {account.accountLabel}
          </h1>

          <div className="flex items-center gap-3 pt-0.5 text-xs font-medium tracking-wide text-[#45636C]">
            <span className="h-px w-8 bg-[#D4AE74]" />
            <span>
              {language === 'gu'
                ? 'યોજના · સુરક્ષા · વૃદ્ધિ'
                : 'Plan · Protect · Grow'}
            </span>
            <span className="h-px w-8 bg-[#D4AE74]" />
          </div>
        </div>

        {/* Right Controls: Date Pill + Search Pill + Log Trade CTA */}
        <div className="flex flex-col items-stretch gap-2.5 sm:items-end">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1 rounded-2xl border border-[#DFD4BF] bg-[#FAF5EB]/95 px-2 py-1 shadow-[0_6px_18px_rgba(18,59,72,0.06)]">
              <button
                type="button"
                onClick={() => shiftSelectedDate(-1)}
                className="rounded-xl p-1 text-[#4F6C75] hover:bg-[#EFE7D6] hover:text-[#133A46]"
                aria-label="Previous date"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <Calendar className="ml-1 h-3.5 w-3.5 text-[#1E6B7B]" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) setSelectedDate(e.target.value);
                }}
                aria-label={copy.activeDateLabel}
                className="bg-transparent px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-[#133A46] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => shiftSelectedDate(1)}
                className="rounded-xl p-1 text-[#4F6C75] hover:bg-[#EFE7D6] hover:text-[#133A46]"
                aria-label="Next date"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              {selectedDate !== todayStr && (
                <button
                  type="button"
                  onClick={() => setSelectedDate(todayStr)}
                  className="rounded-xl bg-[#EFE7D6] px-2 py-0.5 text-[11px] font-semibold text-[#133A46] hover:bg-[#E4D9C4]"
                >
                  Today
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => onOpenLogTrade(selectedDate)}
              className={`inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-semibold text-[#FAF5EB] shadow-[0_8px_20px_rgba(22,68,82,0.22)] transition-colors whitespace-nowrap ${
                metrics.lossEval.isTradingStopped
                  ? 'bg-[#B93848] hover:bg-[#9E2D3B]'
                  : 'bg-[#164452] hover:bg-[#113642]'
              }`}
            >
              {metrics.lossEval.isTradingStopped ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <Plus className="h-3.5 w-3.5 text-[#F7D9A8]" />
              )}
              {metrics.lossEval.isTradingStopped ? copy.tradingStoppedLabel : copy.logTrade}
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5A747C]" />
            <input
              type="text"
              value={tradeSearch}
              onChange={(e) => setTradeSearch(e.target.value)}
              placeholder={
                language === 'gu'
                  ? 'ટ્રેડ, પેર અથવા તારીખ શોધો...'
                  : 'Search pairs, dates, notes...'
              }
              className="w-full rounded-2xl border border-[#DFD4BF] bg-[#FAF5EB]/95 py-2 pl-9 pr-8 text-xs text-[#133A46] placeholder:text-[#6D858D] shadow-[0_6px_18px_rgba(18,59,72,0.05)] focus:border-[#1E6B7B] focus:outline-none"
            />
            {tradeSearch && (
              <button
                type="button"
                onClick={() => setTradeSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[#5A747C] hover:text-[#133A46]"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Circuit Breaker Alert Banner */}
      {metrics.lossEval.isTradingStopped && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-300 bg-rose-50/95 px-5 py-3.5 text-rose-950 shadow-sm">
          <div className="flex items-center gap-3">
            <Lock className="h-5 w-5 shrink-0 text-rose-700" />
            <div className="text-xs leading-relaxed">
              <strong className="font-bold">
                {metrics.lossEval.breachReason === 'overall'
                  ? copy.overallLossStopHitTitle
                  : copy.dailyLossStopHitTitle}
              </strong>{' '}
              · Daily -{metrics.lossEval.dailyLossUsedPct}% · Overall -
              {metrics.lossEval.effectiveOverallLossUsedPct}%
            </div>
          </div>
          {onUpdateAccount && (
            <button
              type="button"
              onClick={() => setShieldPopupTab('loss')}
              className="rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100"
            >
              {copy.editLimitsBtn}
            </button>
          )}
        </div>
      )}

      {!metrics.lossEval.isTradingStopped && metrics.isDailyMaxReached && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#B7D5CB] bg-[#EAF4F0] px-5 py-3 text-xs text-[#133A46]">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1E6B7B]" />
            <span>
              <strong>{copy.maxGoalAchieved}!</strong> {copy.dailyTargetAchieved}
            </span>
          </div>
          <span className="font-mono font-bold tabular-nums text-[#1E6B7B]">
            {formatUsd(metrics.todayNetPnl, true)}
          </span>
        </div>
      )}

      {/* ==================== ROW 1: 4 MOUNTAIN-WAVE KPI CARDS ==================== */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Current Balance (Lavender Mountain Wave) */}
        <div className="relative overflow-hidden rounded-[22px] border border-[#E5DAC6] bg-[#FAF5EB] p-5 pb-16 shadow-[0_10px_26px_rgba(19,58,70,0.07)]">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#164452] text-[#FAF5EB]">
            <Wallet className="h-4 w-4" />
          </div>
          <div className="mt-3 text-xs font-medium text-[#5A747C]">{copy.currentBalance}</div>
          <div className="mt-0.5 font-mono text-2xl font-bold tracking-tight tabular-nums text-[#123B48]">
            {formatUsd(metrics.closingBalanceOnSelectedDate)}
          </div>
          <div
            className={`mt-1 font-mono text-xs font-semibold tabular-nums ${
              metrics.returnPct >= 0 ? 'text-[#2D7A5E]' : 'text-rose-700'
            }`}
          >
            {metrics.returnPct >= 0 ? '↑' : '↓'} {Math.abs(metrics.returnPct)}% ·{' '}
            <span className="text-[#5A747C] font-normal">
              {formatInr(metrics.closingBalanceOnSelectedDate, usdToInrRate)}
            </span>
          </div>
          <KpiMountainWave variant="lavender" />
        </div>

        {/* Card 2: Today Net P&L & Today Target (Peach / Terracotta Mountain Wave) */}
        <div
          onClick={() => setShieldPopupTab('targets')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setShieldPopupTab('targets');
          }}
          className="relative cursor-pointer overflow-hidden rounded-[22px] border border-[#E5DAC6] bg-[#FAF5EB] p-5 pb-16 shadow-[0_10px_26px_rgba(19,58,70,0.07)] transition-transform hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#164452] text-[#FAF5EB]">
              <Target className="h-4 w-4" />
            </div>
            <span className="font-mono text-[11px] font-bold text-[#B45D3A] tabular-nums">
              {language === 'gu' ? 'ટાર્ગેટ' : 'Target'}: {formatUsd(metrics.todayMaxTargetUsd)}
            </span>
          </div>
          <div className="mt-3 text-xs font-medium text-[#5A747C]">{copy.todayPnl}</div>
          <div
            className={`mt-0.5 font-mono text-2xl font-bold tracking-tight tabular-nums ${
              metrics.todayNetPnl >= 0 ? 'text-[#123B48]' : 'text-rose-700'
            }`}
          >
            {formatUsd(metrics.todayNetPnl, true)}
          </div>
          <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-[#B45D3A]">
            {dailyGoalPct.toFixed(0)}% goal ({metrics.dailyRange.maxPct}%) · {metrics.todayTradeCount} trades
          </div>
          <KpiMountainWave variant="peach" />
        </div>

        {/* Card 3: Monthly Target / Profit (Sage Pine Mountain Wave) */}
        <div
          onClick={() => setShieldPopupTab('targets')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setShieldPopupTab('targets');
          }}
          className="relative cursor-pointer overflow-hidden rounded-[22px] border border-[#E5DAC6] bg-[#FAF5EB] p-5 pb-16 shadow-[0_10px_26px_rgba(19,58,70,0.07)] transition-transform hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#164452] text-[#FAF5EB]">
              <Clock className="h-4 w-4" />
            </div>
            <span className="font-mono text-[11px] font-bold text-[#3E6A52] tabular-nums">
              {language === 'gu' ? 'P&L' : 'Net'}: {formatUsd(metrics.monthlyNetPnl, true)}
            </span>
          </div>
          <div className="mt-3 text-xs font-medium text-[#5A747C]">{copy.monthlyTarget}</div>
          <div className="mt-0.5 font-mono text-2xl font-bold tracking-tight tabular-nums text-[#123B48]">
            {formatUsd(monthlyGoalTarget)}
          </div>
          <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-[#3E6A52]">
            ↑ {monthlyGoalPct.toFixed(0)}% done · {formatInr(monthlyGoalTarget, usdToInrRate)}
          </div>
          <KpiMountainWave variant="sage" />
        </div>

        {/* Card 4: Today's Allowed Safe Lot (Deep Teal Mountain Wave) */}
        <div
          onClick={() => setShieldPopupTab('lots')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setShieldPopupTab('lots');
          }}
          className="relative cursor-pointer overflow-hidden rounded-[22px] border border-[#E5DAC6] bg-[#FAF5EB] p-5 pb-16 shadow-[0_10px_26px_rgba(19,58,70,0.07)] transition-transform hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#164452] text-[#FAF5EB]">
              <Trophy className="h-4 w-4" />
            </div>
            <span className="font-mono text-[11px] font-bold text-[#1E6B7B] tabular-nums">
              {language === 'gu' ? '2% રિસ્ક' : '2% Risk'}: {formatUsd(metrics.twoPctRiskUsd)}
            </span>
          </div>
          <div className="mt-3 text-xs font-medium text-[#5A747C]">
            {language === 'gu' ? 'આજે રાખવાની લોટ સાઇઝ' : "Today's Safe Lot"}
          </div>
          <div className="mt-0.5 font-mono text-2xl font-bold tracking-tight tabular-nums text-[#123B48]">
            {formatLot(metrics.lotInfo.allowedLot)} Lot
          </div>
          <div className="mt-1 font-mono text-[11px] font-semibold tabular-nums text-[#1E6B7B]">
            ↑ {formatLot(metrics.lotInfo.nextTierLot)} @ ${metrics.lotInfo.nextTierMinBalance} · ↓{' '}
            {formatLot(metrics.prevLowerLot)} &lt; ${metrics.currentTierMin}
          </div>
          <KpiMountainWave variant="teal" />
        </div>
      </div>

      {/* ==================== TODAY TARGET & MONTHLY TARGET TRACKER STRIP ==================== */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Today Target Box */}
        <div className="rounded-[22px] border border-[#E5DAC6] bg-[#FAF5EB] p-4 shadow-[0_8px_22px_rgba(19,58,70,0.06)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#164452] text-[#F7D9A8]">
                <Target className="h-4 w-4" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#123B48]">
                  {language === 'gu' ? 'આજનો ટાર્ગેટ (Today Target)' : 'Today Target'}
                </h3>
                <p className="font-mono text-[11px] text-[#5A747C] tabular-nums">
                  {metrics.dailyRange.maxPct}% {account.dailyInterestMode === 'compounding' ? 'Compounding' : 'Simple'} ·{' '}
                  {formatInr(metrics.todayMaxTargetUsd, usdToInrRate)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShieldPopupTab('targets')}
              className="inline-flex items-center gap-1 rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-2.5 py-1 text-xs font-semibold text-[#123B48] hover:bg-[#EAE0CE]"
            >
              <Pencil className="h-3 w-3 text-[#1E6B7B]" />
              <span>{language === 'gu' ? 'બદલો' : 'Edit'}</span>
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 font-mono tabular-nums">
            <div>
              <span className="text-lg font-bold text-[#123B48]">
                {formatUsd(metrics.todayMaxTargetUsd)}
              </span>
              <span className="ml-2 text-xs text-[#5A747C]">
                {language === 'gu' ? 'પ્રાપ્ત:' : 'Earned:'}{' '}
                <strong className={metrics.todayNetPnl >= 0 ? 'text-[#2D7A5E]' : 'text-rose-700'}>
                  {formatUsd(metrics.todayNetPnl, true)}
                </strong>
              </span>
            </div>
            <span className="text-xs font-bold text-[#1E6B7B]">
              {metrics.todayNetPnl >= metrics.todayMaxTargetUsd
                ? language === 'gu'
                  ? 'ટાર્ગેટ પૂર્ણ!'
                  : 'Target Hit!'
                : `${language === 'gu' ? 'બાકી' : 'Left'}: ${formatUsd(
                    Math.max(0, round2(metrics.todayMaxTargetUsd - metrics.todayNetPnl))
                  )} (${dailyGoalPct.toFixed(0)}%)`}
            </span>
          </div>

          <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E8DFCE]">
            <div
              className="h-full rounded-full bg-[#1E6B7B] transition-all duration-300"
              style={{ width: `${Math.max(dailyGoalPct > 0 ? 4 : 0, dailyGoalPct)}%` }}
            />
          </div>
        </div>

        {/* Monthly Target Box */}
        <div className="rounded-[22px] border border-[#E5DAC6] bg-[#FAF5EB] p-4 shadow-[0_8px_22px_rgba(19,58,70,0.06)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#3E6A52] text-[#FAF5EB]">
                <Calendar className="h-4 w-4" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold text-[#123B48]">
                  {language === 'gu' ? 'માસિક ટાર્ગેટ (Monthly Target)' : 'Monthly Target'}
                </h3>
                <p className="font-mono text-[11px] text-[#5A747C] tabular-nums">
                  {account.monthlyTargetMaxPercent || account.monthlyTargetPercent || 25}% Goal ·{' '}
                  {formatInr(monthlyGoalTarget, usdToInrRate)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShieldPopupTab('targets')}
              className="inline-flex items-center gap-1 rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-2.5 py-1 text-xs font-semibold text-[#123B48] hover:bg-[#EAE0CE]"
            >
              <Pencil className="h-3 w-3 text-[#3E6A52]" />
              <span>{language === 'gu' ? 'બદલો' : 'Edit'}</span>
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 font-mono tabular-nums">
            <div>
              <span className="text-lg font-bold text-[#123B48]">
                {formatUsd(monthlyGoalTarget)}
              </span>
              <span className="ml-2 text-xs text-[#5A747C]">
                {language === 'gu' ? 'પ્રાપ્ત:' : 'Earned:'}{' '}
                <strong className={metrics.monthlyNetPnl >= 0 ? 'text-[#2D7A5E]' : 'text-rose-700'}>
                  {formatUsd(metrics.monthlyNetPnl, true)}
                </strong>
              </span>
            </div>
            <span className="text-xs font-bold text-[#3E6A52]">
              {metrics.monthlyNetPnl >= monthlyGoalTarget
                ? language === 'gu'
                  ? 'માસિક ટાર્ગેટ પૂર્ણ!'
                  : 'Monthly Hit!'
                : `${language === 'gu' ? 'બાકી' : 'Left'}: ${formatUsd(
                    Math.max(0, round2(monthlyGoalTarget - metrics.monthlyNetPnl))
                  )} (${monthlyGoalPct.toFixed(0)}%)`}
            </span>
          </div>

          <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E8DFCE]">
            <div
              className="h-full rounded-full bg-[#5B806C] transition-all duration-300"
              style={{ width: `${Math.max(monthlyGoalPct > 0 ? 4 : 0, monthlyGoalPct)}%` }}
            />
          </div>
        </div>
      </div>

      {/* ==================== TODAY'S LOT SIZE & AUTO UP/DOWN SCALING STRIP ==================== */}
      <div className="flex flex-col gap-3 rounded-[22px] border border-[#E5DAC6] bg-[#FAF5EB] px-5 py-4 shadow-[0_8px_22px_rgba(19,58,70,0.06)] lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#164452] text-[#F7D9A8]">
            <Scale className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-sm font-bold text-[#123B48]">
                {language === 'gu'
                  ? 'આજે રાખવાની લોટ સાઇઝ (ઓટો વધ-ઘટ):'
                  : "Today's Lot Size (Auto-Scales Up & Down):"}
              </span>
              <span className="font-mono text-base font-extrabold text-[#164452] tabular-nums">
                {formatLot(metrics.lotInfo.allowedLot)} Lot
              </span>
            </div>
            <p className="text-xs text-[#5A747C]">
              {language === 'gu'
                ? `બેલેન્સ ${formatUsd(metrics.closingBalanceOnSelectedDate)} (${metrics.lotInfo.matchedRangeLabel}) · 2% મહત્તમ રિસ્ક = ${formatUsd(metrics.twoPctRiskUsd)}`
                : `Balance ${formatUsd(metrics.closingBalanceOnSelectedDate)} (${metrics.lotInfo.matchedRangeLabel}) · 2% Max Trade Risk = ${formatUsd(metrics.twoPctRiskUsd)}`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono tabular-nums">
          <div className="rounded-xl border border-rose-200/80 bg-rose-50/70 px-3 py-1.5 text-rose-800">
            ↓ {language === 'gu' ? 'ઘટે' : 'Drops'} &lt; ${metrics.currentTierMin}:{' '}
            <strong>{formatLot(metrics.prevLowerLot)}L</strong>
          </div>
          <div className="rounded-xl border border-emerald-300/80 bg-emerald-50/70 px-3 py-1.5 text-[#2D7A5E]">
            ↑ {language === 'gu' ? 'વધે' : 'Grows'} ≥ ${metrics.lotInfo.nextTierMinBalance}:{' '}
            <strong>{formatLot(metrics.lotInfo.nextTierLot)}L</strong>
          </div>
          <button
            type="button"
            onClick={onNavigateRules}
            className="inline-flex items-center gap-1 rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-3 py-1.5 font-sans text-xs font-semibold text-[#123B48] hover:bg-[#EAE0CE]"
          >
            <span>{language === 'gu' ? 'કેલ્ક્યુલેટર' : 'Calculator'}</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#1E6B7B]" />
          </button>
        </div>
      </div>

      {/* ==================== ROW 2: DONUT PROGRESS + SCENIC MILESTONE LIST ==================== */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        {/* Left 6 Cols: Donut Progress Card (matching "Training Progress") */}
        <section className="flex flex-col justify-between rounded-[24px] border border-[#E5DAC6] bg-[#FAF5EB] p-6 shadow-[0_10px_26px_rgba(19,58,70,0.07)] lg:col-span-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <BarChart3 className="h-4 w-4 text-[#164452]" />
              <h2 className="font-display text-base font-bold text-[#123B48]">
                {language === 'gu' ? 'માસિક અને જોખમ પ્રગતિ' : 'Goal & Risk Progress'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShieldPopupTab('targets')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E6B7B] hover:text-[#123B48]"
            >
              <span>{language === 'gu' ? 'વિગત જુઓ' : 'View Details'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="my-auto flex flex-col items-center gap-6 py-4 sm:flex-row sm:justify-around">
            {/* Clean SVG Donut Chart */}
            <div className="relative flex h-40 w-40 shrink-0 items-center justify-center">
              <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
                <circle
                  cx="70"
                  cy="70"
                  r={donutRadius}
                  fill="none"
                  stroke="#DDD1BD"
                  strokeWidth="15"
                />
                {achievedLen > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={donutRadius}
                    fill="none"
                    stroke="#1E6B7B"
                    strokeWidth="15"
                    strokeLinecap="round"
                    strokeDasharray={`${achievedLen} ${donutCirc}`}
                    strokeDashoffset={0}
                  />
                )}
                {riskLen > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={donutRadius}
                    fill="none"
                    stroke="#E5954B"
                    strokeWidth="15"
                    strokeDasharray={`${riskLen} ${donutCirc}`}
                    strokeDashoffset={-achievedLen}
                  />
                )}
                {remainingLen > 0 && achievedLen === 0 && riskLen === 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={donutRadius}
                    fill="none"
                    stroke="#DDD1BD"
                    strokeWidth="15"
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-mono text-2xl font-bold tabular-nums text-[#123B48]">
                  {monthlyGoalPct.toFixed(0)}%
                </span>
                <span className="text-[11px] font-medium leading-tight text-[#5A747C]">
                  {language === 'gu' ? 'માસિક\nલક્ષ્ય' : 'Monthly\nGoal'}
                </span>
              </div>
            </div>

            {/* 3-Row Legend matching photo */}
            <div className="w-full max-w-[230px] space-y-3.5 text-xs">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[#123B48]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#1E6B7B]" />
                  <span className="font-medium">
                    {language === 'gu' ? 'પ્રાપ્ત નફો' : 'Goal Achieved'}
                  </span>
                </div>
                <span className="font-mono font-bold tabular-nums text-[#123B48]">
                  {achievedArcPct.toFixed(0)}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[#123B48]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#D8CCB8]" />
                  <span className="font-medium">
                    {language === 'gu' ? 'બાકી લક્ષ્ય' : 'Remaining Goal'}
                  </span>
                </div>
                <span className="font-mono font-bold tabular-nums text-[#123B48]">
                  {remainingArcPct.toFixed(0)}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-[#123B48]">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#E5954B]" />
                  <span className="font-medium">
                    {language === 'gu' ? 'વપરાયેલ રિસ્ક' : 'Daily Risk Used'}
                  </span>
                </div>
                <span className="font-mono font-bold tabular-nums text-[#123B48]">
                  {dailyLossUsagePct.toFixed(0)}%
                </span>
              </div>

              <div className="border-t border-[#E5DAC6] pt-2.5 font-mono text-[11px] text-[#5A747C]">
                {formatUsd(metrics.monthlyNetPnl, true)} / {formatUsd(monthlyGoalTarget)}
              </div>
            </div>
          </div>
        </section>

        {/* Right 6 Cols: Risk Shield & Milestones with Scenic Thumbnails (Opens In-Place Pop-up) */}
        <section className="flex flex-col justify-between rounded-[24px] border border-[#E5DAC6] bg-[#FAF5EB] p-6 shadow-[0_10px_26px_rgba(19,58,70,0.07)] lg:col-span-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-[#164452]" />
              <h2 className="font-display text-base font-bold text-[#123B48]">
                {language === 'gu' ? 'રિસ્ક શીલ્ડ અને ટાયર માઇલસ્ટોન' : 'Risk Shield & Milestones'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShieldPopupTab('loss')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E6B7B] hover:text-[#123B48]"
            >
              <Pencil className="h-3 w-3" />
              <span>{language === 'gu' ? 'પોપ-અપ જુઓ' : 'View & Edit'}</span>
            </button>
          </div>

          <div className="mt-4 divide-y divide-[#ECE3D2]">
            <button
              type="button"
              onClick={() => setShieldPopupTab('loss')}
              className="flex w-full items-center justify-between gap-3 rounded-xl px-1.5 py-2.5 text-left transition-colors hover:bg-[#F3EBDC]/60"
            >
              <div className="flex min-w-0 items-center gap-3">
                <MiniScenicThumb variant="lavender" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-[#123B48]">
                    Daily Loss Guard (-{metrics.lossEval.dailyLossPct}%)
                  </div>
                  <div className="truncate font-mono text-[11px] text-[#5A747C]">
                    {formatUsd(metrics.lossEval.dailyRemainingSafeUsd)} left · Resets in {resetCountdown}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#6D858D]" />
            </button>

            <button
              type="button"
              onClick={() => setShieldPopupTab('lots')}
              className="flex w-full items-center justify-between gap-3 rounded-xl px-1.5 py-2.5 text-left transition-colors hover:bg-[#F3EBDC]/60"
            >
              <div className="flex min-w-0 items-center gap-3">
                <MiniScenicThumb variant="peach" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-[#123B48]">
                    Next Lot Tier ({formatLot(metrics.lotInfo.nextTierLot)} Lot)
                  </div>
                  <div className="truncate font-mono text-[11px] text-[#5A747C]">
                    Unlocks @ ${metrics.lotInfo.nextTierMinBalance} ({formatInr(metrics.lotInfo.nextTierMinBalance, usdToInrRate)})
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#6D858D]" />
            </button>

            <button
              type="button"
              onClick={() => setShieldPopupTab('loss')}
              className="flex w-full items-center justify-between gap-3 rounded-xl px-1.5 py-2.5 text-left transition-colors hover:bg-[#F3EBDC]/60"
            >
              <div className="flex min-w-0 items-center gap-3">
                <MiniScenicThumb variant="teal" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-[#123B48]">
                    Overall Drawdown Guard (-{metrics.lossEval.monthlyLossPct}%)
                  </div>
                  <div className="truncate font-mono text-[11px] text-[#5A747C]">
                    {formatUsd(metrics.lossEval.overallRemainingSafeUsd)} safe ·{' '}
                    {metrics.lossEval.enforceLossLock ? 'Lock ON' : 'Lock OFF'}
                  </div>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[#6D858D]" />
            </button>
          </div>
        </section>
      </div>

      {/* ==================== ROW 3: TRENDS CHART + TOP METRICS BARS ==================== */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        {/* Left 7 Cols: Balance & Daily P&L Trends (matching "Learning Trends") */}
        <section className="flex flex-col rounded-[24px] border border-[#E5DAC6] bg-[#FAF5EB] p-6 shadow-[0_10px_26px_rgba(19,58,70,0.07)] lg:col-span-7">
          <div className="relative flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <TrendingUp className="h-4 w-4 text-[#164452]" />
              <h2 className="font-display text-base font-bold text-[#123B48]">
                {chartTab === 'balance'
                  ? language === 'gu'
                    ? 'બેલેન્સ ટ્રેન્ડ'
                    : 'Account Balance Trends'
                  : `Daily P&L Trends (${rangeWindow.label})`}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center rounded-xl bg-[#EDE4D3] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setChartTab('balance')}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                    chartTab === 'balance'
                      ? 'bg-[#FAF5EB] text-[#123B48] shadow-xs'
                      : 'text-[#5A747C] hover:text-[#123B48]'
                  }`}
                >
                  Balance
                </button>
                <button
                  type="button"
                  onClick={() => setChartTab('daily')}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition-colors ${
                    chartTab === 'daily'
                      ? 'bg-[#FAF5EB] text-[#123B48] shadow-xs'
                      : 'text-[#5A747C] hover:text-[#123B48]'
                  }`}
                >
                  Daily P&amp;L
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowDatePicker((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-2.5 py-1 text-xs font-medium text-[#123B48] hover:bg-[#EAE1CF]"
              >
                <Calendar className="h-3.5 w-3.5 text-[#1E6B7B]" />
                <span>{rangeWindow.label}</span>
              </button>

              {showDatePicker && (
                <div className="absolute right-0 top-10 z-20 w-72 max-w-[calc(100vw-2.5rem)] max-h-[70dvh] overflow-y-auto rounded-2xl border border-[#DFD4BF] bg-[#FAF5EB] p-4 shadow-xl">
                  <div className="flex items-center justify-between border-b border-[#E5DAC6] pb-2">
                    <span className="text-xs font-bold text-[#123B48]">Pick Date Range</span>
                    <button
                      type="button"
                      onClick={() => setShowDatePicker(false)}
                      className="rounded p-1 text-[#5A747C] hover:text-[#123B48]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {(['7D', '14D', '30D', 'ALL'] as const).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setRangePreset(preset);
                          setShowDatePicker(false);
                        }}
                        className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold ${
                          rangePreset === preset
                            ? 'border-[#164452] bg-[#164452] text-[#FAF5EB]'
                            : 'border-[#DFD4BF] text-[#123B48] hover:bg-[#EFE7D6]'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        const monthStart = `${monthPrefix}-01`;
                        const lastDay = new Date(currentYear, currentMonthIdx + 1, 0).getDate();
                        const monthEnd = `${monthPrefix}-${String(lastDay).padStart(2, '0')}`;
                        setCustomStartDate(monthStart);
                        setCustomEndDate(monthEnd);
                        setRangePreset('CUSTOM');
                        setShowDatePicker(false);
                      }}
                      className="rounded-lg border border-[#DFD4BF] px-2.5 py-1 text-xs font-semibold text-[#123B48] hover:bg-[#EFE7D6]"
                    >
                      This Month
                    </button>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-[#5A747C]">Start</label>
                      <input
                        type="date"
                        value={customStartDate}
                        onChange={(e) => {
                          setCustomStartDate(e.target.value);
                          setRangePreset('CUSTOM');
                        }}
                        className="mt-1 w-full rounded-lg border border-[#DFD4BF] bg-white px-2 py-1 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-[#5A747C]">End</label>
                      <input
                        type="date"
                        value={customEndDate}
                        onChange={(e) => {
                          setCustomEndDate(e.target.value);
                          setRangePreset('CUSTOM');
                        }}
                        className="mt-1 w-full rounded-lg border border-[#DFD4BF] bg-white px-2 py-1 font-mono text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {chartTab === 'balance' ? (
            <div className="relative mt-4 flex-1">
              <div className="mb-2 flex items-center justify-end gap-4 text-[11px] font-medium text-[#5A747C]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#1E6B7B]" /> Equity Curve
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#E5954B]" /> Selected Point
                </span>
              </div>

              <svg
                ref={balSvgRef}
                viewBox={`0 0 ${balanceChart.width} ${balanceChart.height}`}
                onTouchStart={handleBalTouch}
                onTouchMove={handleBalTouch}
                className="h-52 w-full overflow-visible touch-pan-y select-none"
                role="img"
                aria-label="Account balance curve"
              >
                <defs>
                  <linearGradient id="balAlpineArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1E6B7B" stopOpacity="0.18" />
                    <stop offset="100%" stopColor="#E5954B" stopOpacity="0.02" />
                  </linearGradient>
                </defs>

                {balanceChart.gridTicks.map((tick, idx) => {
                  const y = balanceChart.toY(tick);
                  return (
                    <g key={`bg-${idx}`}>
                      <line
                        x1={balanceChart.padLeft}
                        y1={y}
                        x2={balanceChart.width - balanceChart.padRight}
                        y2={y}
                        stroke="#E6DBC7"
                      />
                      <text
                        x={balanceChart.padLeft - 8}
                        y={y + 3}
                        textAnchor="end"
                        className="fill-[#5A747C] font-mono text-[10px]"
                      >
                        ${Math.round(tick).toLocaleString('en-US')}
                      </text>
                    </g>
                  );
                })}

                {balanceChart.areaPath && (
                  <path d={balanceChart.areaPath} fill="url(#balAlpineArea)" />
                )}
                {balanceChart.linePath && (
                  <path
                    d={balanceChart.linePath}
                    fill="none"
                    stroke="#1E6B7B"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                  />
                )}

                {hoveredBal && (
                  <line
                    x1={hoveredBal.x}
                    y1={balanceChart.padTop}
                    x2={hoveredBal.x}
                    y2={balanceChart.height - balanceChart.padBottom}
                    stroke="#E5954B"
                    strokeWidth="1.2"
                    strokeDasharray="3 3"
                    pointerEvents="none"
                  />
                )}

                {balanceChart.pts.map((pt, idx) => (
                  <g
                    key={pt.dateStr}
                    onMouseEnter={() => setHoveredBalIdx(idx)}
                    onMouseLeave={() => setHoveredBalIdx(null)}
                    onClick={() => setHoveredBalIdx((prev) => (prev === idx ? null : idx))}
                    className="cursor-pointer"
                  >
                    <rect
                      x={pt.x - 10}
                      y={balanceChart.padTop}
                      width={20}
                      height={balanceChart.height - balanceChart.padTop - balanceChart.padBottom}
                      fill="transparent"
                    />
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={hoveredBalIdx === idx ? '5.5' : '3.8'}
                      fill={hoveredBalIdx === idx ? '#E5954B' : '#1E6B7B'}
                      stroke="#FAF5EB"
                      strokeWidth="1.6"
                    />
                    {(idx % balanceChart.labelStep === 0 || idx === balanceChart.pts.length - 1) && (
                      <text
                        x={pt.x}
                        y={balanceChart.height - 8}
                        textAnchor="middle"
                        className="fill-[#5A747C] font-mono text-[10px]"
                      >
                        {pt.shortLabel}
                      </text>
                    )}
                  </g>
                ))}
              </svg>

              {hoveredBal && (
                <div className="pointer-events-auto absolute right-2 top-8 rounded-2xl border border-[#DFD4BF] bg-[#FAF5EB]/95 px-3 py-2 font-mono text-[11px] tabular-nums shadow-md">
                  <div className="flex items-center justify-between gap-2 font-bold text-[#123B48]">
                    <span>{hoveredBal.dateStr}</span>
                    <button
                      type="button"
                      onClick={() => setHoveredBalIdx(null)}
                      className="rounded p-0.5 text-[#5A747C] hover:text-[#123B48]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="font-semibold text-[#1E6B7B]">
                    Bal: {formatUsd(hoveredBal.balanceUsd)}
                  </div>
                  <div className="text-[#5A747C]">
                    {formatInr(hoveredBal.balanceUsd, usdToInrRate)}
                  </div>
                  {hoveredBal.dayPnlUsd !== 0 && (
                    <div className={hoveredBal.dayPnlUsd >= 0 ? 'text-[#2D7A5E]' : 'text-rose-600'}>
                      Day: {formatUsd(hoveredBal.dayPnlUsd, true)}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedDate(hoveredBal.dateStr)}
                    className="mt-1.5 w-full rounded-lg bg-[#164452] px-2 py-1 text-center font-sans text-[10px] font-semibold text-[#FAF5EB] hover:bg-[#113642]"
                  >
                    Open {hoveredBal.dateStr}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="relative mt-4 flex-1">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span
                  className={`font-mono font-bold tabular-nums ${
                    dailyChart.periodNetPnlUsd >= 0 ? 'text-[#2D7A5E]' : 'text-rose-600'
                  }`}
                >
                  Period P&amp;L: {formatUsd(dailyChart.periodNetPnlUsd, true)} (
                  {formatInr(dailyChart.periodNetPnlUsd, usdToInrRate, true)})
                </span>
                <div className="flex items-center gap-3 text-[11px] text-[#5A747C]">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#1E6B7B]" /> Profit
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#D46A5E]" /> Loss
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-0.5 w-3 border-t-2 border-dashed border-[#E5954B]" /> Target
                  </span>
                </div>
              </div>

              <svg
                ref={dailySvgRef}
                viewBox={`0 0 ${dailyChart.width} ${dailyChart.height}`}
                onTouchStart={(e) => handleDailyTouch(e, false)}
                onTouchMove={(e) => handleDailyTouch(e, true)}
                className="h-52 w-full overflow-visible touch-pan-y select-none"
                role="img"
                aria-label="Daily P&L chart"
              >
                {dailyChart.gridTicks.map((tick, idx) => {
                  const y = dailyChart.toY(tick);
                  return (
                    <g key={`dg-${idx}`}>
                      <line
                        x1={dailyChart.padLeft}
                        y1={y}
                        x2={dailyChart.width - dailyChart.padRight}
                        y2={y}
                        stroke="#E6DBC7"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={dailyChart.padLeft - 8}
                        y={y + 3}
                        textAnchor="end"
                        className="fill-[#5A747C] font-mono text-[10px]"
                      >
                        {formatUsd(tick)}
                      </text>
                    </g>
                  );
                })}

                <line
                  x1={dailyChart.padLeft}
                  y1={dailyChart.zeroY}
                  x2={dailyChart.width - dailyChart.padRight}
                  y2={dailyChart.zeroY}
                  stroke="#B8AC97"
                />
                <line
                  x1={dailyChart.padLeft}
                  y1={dailyChart.targetY}
                  x2={dailyChart.width - dailyChart.padRight}
                  y2={dailyChart.targetY}
                  stroke="#E5954B"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />

                {dailyChart.bars.map((bar, idx) => {
                  const fill =
                    bar.tradeCount === 0
                      ? '#DDD1BD'
                      : bar.pnlUsd >= 0
                        ? '#1E6B7B'
                        : '#D46A5E';
                  return (
                    <g
                      key={bar.dateStr}
                      onMouseEnter={() => setHoveredDailyIdx(idx)}
                      onMouseLeave={() => setHoveredDailyIdx(null)}
                      onClick={() => {
                        if (dailyTouchMovedRef.current) {
                          dailyTouchMovedRef.current = false;
                          return;
                        }
                        setHoveredDailyIdx((prev) => (prev === idx ? null : idx));
                      }}
                      className="cursor-pointer"
                    >
                      <rect
                        x={bar.cx - Math.max(bar.barW, 14) / 2}
                        y={dailyChart.padTop}
                        width={Math.max(bar.barW, 14)}
                        height={dailyChart.height - dailyChart.padTop - dailyChart.padBottom}
                        fill="transparent"
                      />
                      <rect
                        x={bar.x}
                        y={bar.y}
                        width={bar.barW}
                        height={bar.h}
                        rx="4"
                        fill={fill}
                        opacity={hoveredDailyIdx === idx ? 1 : 0.9}
                      />
                      {(idx % dailyChart.labelStep === 0 || idx === dailyChart.bars.length - 1) && (
                        <text
                          x={bar.cx}
                          y={dailyChart.height - 8}
                          textAnchor="middle"
                          className="fill-[#5A747C] font-mono text-[10px]"
                        >
                          {bar.shortLabel}
                        </text>
                      )}
                    </g>
                  );
                })}

                {dailyChart.cumPath && (
                  <path
                    d={dailyChart.cumPath}
                    fill="none"
                    stroke="#E5954B"
                    strokeWidth="2"
                    pointerEvents="none"
                  />
                )}
              </svg>

              {hoveredDaily && (
                <div className="pointer-events-auto absolute right-2 top-8 z-10 rounded-2xl border border-[#DFD4BF] bg-[#FAF5EB]/95 px-3 py-2 font-mono text-[11px] tabular-nums shadow-md">
                  <div className="flex items-center justify-between gap-2 font-bold text-[#123B48]">
                    <span>
                      {hoveredDaily.dateStr} ({hoveredDaily.tradeCount}x)
                    </span>
                    <button
                      type="button"
                      onClick={() => setHoveredDailyIdx(null)}
                      className="rounded p-0.5 text-[#5A747C] hover:text-[#123B48]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                  <div className={hoveredDaily.pnlUsd >= 0 ? 'text-[#2D7A5E]' : 'text-rose-600'}>
                    Day: {formatUsd(hoveredDaily.pnlUsd, true)}
                  </div>
                  <div className="text-[#1E6B7B]">Cum: {formatUsd(hoveredDaily.cumPnlUsd, true)}</div>
                  <button
                    type="button"
                    onClick={() => setSelectedDate(hoveredDaily.dateStr)}
                    className="mt-1.5 w-full rounded-lg bg-[#164452] px-2 py-1 text-center font-sans text-[10px] font-semibold text-[#FAF5EB] hover:bg-[#113642]"
                  >
                    Open {hoveredDaily.dateStr}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right 5 Cols: Ranked Top Metrics & Pairs Bars (matching "Top Skills") */}
        <section className="flex flex-col justify-between rounded-[24px] border border-[#E5DAC6] bg-[#FAF5EB] p-6 shadow-[0_10px_26px_rgba(19,58,70,0.07)] lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Star className="h-4 w-4 text-[#E5954B]" />
                <h2 className="font-display text-base font-bold text-[#123B48]">
                  {language === 'gu' ? 'ટોચના પ્રદર્શન આંકડા' : 'Top Trading Metrics'}
                </h2>
              </div>
              <button
                type="button"
                onClick={onNavigateJourney}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E6B7B] hover:text-[#123B48]"
              >
                <span>View All</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {rankedBars.map((item, idx) => (
                <div key={item.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-[11px] font-bold text-[#6D858D]">
                        {idx + 1}
                      </span>
                      <span className="truncate font-semibold text-[#123B48]">{item.label}</span>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-[#123B48]">
                      {Math.max(0, Math.min(100, item.pct))}%
                    </span>
                  </div>
                  <div className="ml-5 h-2 overflow-hidden rounded-full bg-[#E8DFCE]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.max(item.pct > 0 ? 6 : 0, Math.min(100, item.pct))}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2 border-t border-[#E5DAC6] pt-4 text-center font-mono text-[11px] tabular-nums">
            <div>
              <div className="text-[#5A747C]">Avg Win</div>
              <div className="font-bold text-[#2D7A5E]">{formatUsd(metrics.avgWinUsd)}</div>
            </div>
            <div>
              <div className="text-[#5A747C]">Avg Loss</div>
              <div className="font-bold text-[#B93848]">
                {metrics.avgLossUsd > 0 ? formatUsd(-metrics.avgLossUsd) : '$0.00'}
              </div>
            </div>
            <div>
              <div className="text-[#5A747C]">Factor</div>
              <div className="font-bold text-[#123B48]">
                {metrics.profitFactor !== null ? metrics.profitFactor.toFixed(2) : '--'}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* ==================== ROW 4: RECENT TRADES + AI MENTOR ==================== */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
        <div className="flex flex-col rounded-[24px] border border-[#E5DAC6] bg-[#FAF5EB] shadow-[0_10px_26px_rgba(19,58,70,0.07)] lg:col-span-7">
          <div className="flex items-center justify-between border-b border-[#E5DAC6] px-6 py-4">
            <div>
              <h3 className="font-display text-base font-bold text-[#123B48]">
                {copy.recentTrades}
              </h3>
              <p className="text-xs text-[#5A747C]">
                {filteredRecentTrades.length} logged up to {selectedDate}
                {tradeSearch ? ` · filter "${tradeSearch}"` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenLogTrade(selectedDate)}
              className="inline-flex items-center gap-1 rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-3 py-1.5 text-xs font-semibold text-[#123B48] hover:bg-[#EAE0CE]"
            >
              <Plus className="h-3.5 w-3.5" />
              {copy.logTrade}
            </button>
          </div>

          {filteredRecentTrades.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
              <p className="text-sm font-semibold text-[#123B48]">{copy.noTradesYet}</p>
              <p className="mt-1 max-w-md text-xs text-[#5A747C]">{copy.noTradesDesc}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E5DAC6] bg-[#F4EEE2]/80 text-xs font-medium text-[#5A747C]">
                  <tr>
                    <th className="px-6 py-3">{copy.date}</th>
                    <th className="px-4 py-3">Pair</th>
                    <th className="px-4 py-3 text-right">Lot</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">{copy.pnlUsd}</th>
                    <th className="px-6 py-3 text-right">Edit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE3D2]">
                  {filteredRecentTrades.slice(0, 6).map((trade) => {
                    const isFivePctDay = metrics.fivePctLossDates.has(trade.tradeDate);
                    return (
                      <tr key={trade.id} className="hover:bg-[#F3EBDC]/60">
                        <td className="px-6 py-2.5 font-mono text-xs tabular-nums text-[#45636C] whitespace-nowrap">
                          {trade.tradeDate}
                        </td>
                        <td className="px-4 py-2.5 text-xs font-semibold text-[#123B48] whitespace-nowrap">
                          {trade.pair} ·{' '}
                          <span
                            className={
                              trade.direction === 'BUY' ? 'text-[#2D7A5E]' : 'text-rose-600'
                            }
                          >
                            {trade.direction}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-[#123B48] whitespace-nowrap">
                          {formatLot(trade.lotSize)}
                        </td>
                        <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                          {trade.riskStatus === 'high_risk' ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                              <ShieldAlert className="h-3.5 w-3.5" /> High Risk
                            </span>
                          ) : trade.riskStatus === 'risky' || isFivePctDay ? (
                            <span className="inline-flex items-center gap-1 font-medium text-[#B45D3A]">
                              <AlertTriangle className="h-3.5 w-3.5" /> Risky
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-[#2D7A5E]">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Safe
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <span
                            className={`font-mono text-xs font-semibold tabular-nums ${
                              trade.pnlUsd >= 0 ? 'text-[#2D7A5E]' : 'text-rose-600'
                            }`}
                          >
                            {formatUsd(trade.pnlUsd, true)}
                          </span>
                        </td>
                        <td className="px-6 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onEditTrade(trade)}
                            aria-label={copy.editTrade}
                            className="rounded-lg p-1.5 text-[#5A747C] hover:bg-[#EAE0CE] hover:text-[#123B48]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* AI Mentor + Quick Actions */}
        <div className="flex flex-col justify-between rounded-[24px] border border-[#E5DAC6] bg-[#FAF5EB] p-6 shadow-[0_10px_26px_rgba(19,58,70,0.07)] lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#123B48]">
                <Sparkles className="h-4 w-4 text-[#1E6B7B]" />
                <span>
                  {copy.aiAnalysisTitle} ·{' '}
                  <span
                    className={
                      activeAnalysis.status === 'SAFE'
                        ? 'text-[#2D7A5E]'
                        : activeAnalysis.status === 'NEAR_RISKY'
                          ? 'text-[#B45D3A]'
                          : 'text-rose-700'
                    }
                  >
                    {activeAnalysis.status === 'SAFE'
                      ? copy.statusSafe
                      : activeAnalysis.status === 'NEAR_RISKY'
                        ? copy.statusNearRisky
                        : copy.statusRisky}
                  </span>
                </span>
              </div>
              <button
                type="button"
                disabled={aiLoading}
                onClick={() => void runAiAnalysis()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-2.5 py-1 text-xs font-semibold text-[#123B48] hover:bg-[#EAE0CE]"
              >
                <RefreshCw className={`h-3 w-3 ${aiLoading ? 'animate-spin' : ''}`} />
                {aiLoading ? copy.analyzingAi : copy.analyzeWithAi}
              </button>
            </div>

            <h3 className="mt-3 font-display text-sm font-bold text-[#123B48]">
              {activeAnalysis.headline}
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[#5A747C]">{activeAnalysis.summary}</p>
            {aiError && <p className="mt-1.5 text-xs text-rose-700">{aiError}</p>}

            {activeAnalysis.actionItems.length > 0 && (
              <ul className="mt-4 space-y-1.5 border-t border-[#E5DAC6] pt-3 text-xs text-[#123B48]">
                {activeAnalysis.actionItems.slice(0, 3).map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="font-mono text-[11px] font-semibold text-[#1E6B7B]">
                      0{idx + 1}.
                    </span>
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5DAC6] pt-4">
            <button
              type="button"
              onClick={onNavigateRules}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-3 py-1.5 text-xs font-semibold text-[#123B48] hover:bg-[#EAE0CE]"
            >
              <Scale className="h-3.5 w-3.5" />
              {copy.navRules}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onNavigateCalendar}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-3 py-1.5 text-xs font-semibold text-[#123B48] hover:bg-[#EAE0CE]"
              >
                <Calendar className="h-3.5 w-3.5" />
                {copy.navCalendar}
              </button>
              <button
                type="button"
                onClick={onNavigateJourney}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#164452] px-3 py-1.5 text-xs font-semibold text-[#FAF5EB] hover:bg-[#113642]"
              >
                <Compass className="h-3.5 w-3.5 text-[#F7D9A8]" />
                {copy.navJourney} <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ==================== IN-PLACE POP-UP: RISK SHIELD, LOT MILESTONES & TARGETS ==================== */}
      {shieldPopupTab && (
        <ModalPortal
          onClose={() => setShieldPopupTab(null)}
          backdropClassName="animate-backdrop-fade bg-[#0C252E]/60 backdrop-blur-sm"
          ariaLabel="Risk Shield, Lot Milestones & Targets"
        >
          <div className="animate-modal-pop my-auto flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-[22px] sm:rounded-[26px] border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] text-[var(--t-text,#133A46)] shadow-[0_28px_70px_rgba(10,36,44,0.34)]">
            {/* Deep Teal Header */}
            <div className="flex shrink-0 items-center justify-between gap-3 bg-[#164452] px-5 py-4 text-[#FAF5EB]">
              <div>
                <h2 className="font-editorial text-lg font-bold tracking-tight">
                  {language === 'gu'
                    ? 'રિસ્ક શીલ્ડ, માઇલસ્ટોન અને ટાર્ગેટ'
                    : 'Risk Shield, Milestones & Targets'}
                </h2>
                <p className="text-xs text-[#C7DCE0]">
                  {account.accountLabel} · {formatUsd(metrics.closingBalanceOnSelectedDate)} (
                  {formatInr(metrics.closingBalanceOnSelectedDate, usdToInrRate)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShieldPopupTab(null)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-[#FAF5EB] hover:bg-white/20"
                aria-label="Close popup"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 3 Segmented Tabs */}
            <div className="shrink-0 border-b border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/60 px-5 py-2.5">
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--t-subtle,#EFE7D6)] p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setShieldPopupTab('loss');
                    setPopupSavedMsg('');
                  }}
                  className={`rounded-lg py-1.5 transition-all whitespace-nowrap ${
                    shieldPopupTab === 'loss'
                      ? 'bg-[var(--t-surface,#FAF5EB)] text-[var(--t-text,#133A46)] shadow-sm'
                      : 'text-[var(--t-muted,#5A747C)]'
                  }`}
                >
                  {language === 'gu' ? 'લોસ શીલ્ડ' : 'Loss Shield'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShieldPopupTab('lots');
                    setPopupSavedMsg('');
                  }}
                  className={`rounded-lg py-1.5 transition-all whitespace-nowrap ${
                    shieldPopupTab === 'lots'
                      ? 'bg-[var(--t-surface,#FAF5EB)] text-[var(--t-text,#133A46)] shadow-sm'
                      : 'text-[var(--t-muted,#5A747C)]'
                  }`}
                >
                  {language === 'gu' ? 'લોટ ટાયર' : 'Lot Tiers'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShieldPopupTab('targets');
                    setPopupSavedMsg('');
                  }}
                  className={`rounded-lg py-1.5 transition-all whitespace-nowrap ${
                    shieldPopupTab === 'targets'
                      ? 'bg-[var(--t-surface,#FAF5EB)] text-[var(--t-text,#133A46)] shadow-sm'
                      : 'text-[var(--t-muted,#5A747C)]'
                  }`}
                >
                  {language === 'gu' ? 'ટાર્ગેટ' : 'Targets'}
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              {popupSavedMsg && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{popupSavedMsg}</span>
                </div>
              )}

              {shieldPopupTab === 'loss' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-2xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/45 p-3.5">
                      <div className="text-xs font-semibold text-[var(--t-muted,#5A747C)]">
                        Daily Loss Guard (-{metrics.lossEval.dailyLossPct}%)
                      </div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                        {formatUsd(metrics.lossEval.dailyRemainingSafeUsd)} left
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[var(--t-muted,#5A747C)] tabular-nums">
                        Used: -{formatUsd(metrics.lossEval.dailyLossUsedUsd)} / -
                        {formatUsd(metrics.lossEval.dailyMaxLossUsd)}
                      </div>
                      <div className="mt-1 text-[11px] font-medium text-[#1E6B7B]">
                        Resets in {resetCountdown}
                      </div>
                    </div>

                    <div className="rounded-2xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/45 p-3.5">
                      <div className="text-xs font-semibold text-[var(--t-muted,#5A747C)]">
                        Overall Guard (-{metrics.lossEval.monthlyLossPct}%)
                      </div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                        {formatUsd(metrics.lossEval.overallRemainingSafeUsd)} safe
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[var(--t-muted,#5A747C)] tabular-nums">
                        Used: -{formatUsd(metrics.lossEval.effectiveOverallLossUsedUsd)} / -
                        {formatUsd(metrics.lossEval.effectiveOverallMaxLossUsd)}
                      </div>
                      <div className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-[#164452]">
                        {metrics.lossEval.enforceLossLock ? (
                          <>
                            <Lock className="h-3 w-3" /> Auto-Lock ON
                          </>
                        ) : (
                          <>
                            <Unlock className="h-3 w-3" /> Auto-Lock OFF
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {onUpdateAccount && (
                    <form
                      onSubmit={handleSaveLossLimits}
                      className="space-y-3 rounded-2xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/35 p-4"
                    >
                      <div className="text-xs font-bold">
                        {language === 'gu' ? 'લોસ લિમિટ એડિટ કરો' : 'Edit Loss Stop Limits'}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[var(--t-muted,#5A747C)]">
                            Daily Stop (%)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            min="0.1"
                            max="100"
                            value={dailyLossDraft}
                            onChange={(e) => setDailyLossDraft(e.target.value)}
                            className="w-full rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-3 py-1.5 font-mono text-xs font-bold focus:border-[#1E6B7B] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[var(--t-muted,#5A747C)]">
                            Overall Stop (%)
                          </label>
                          <input
                            type="number"
                            step="0.5"
                            min="0.5"
                            max="100"
                            value={monthlyLossDraft}
                            onChange={(e) => setMonthlyLossDraft(e.target.value)}
                            className="w-full rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-3 py-1.5 font-mono text-xs font-bold focus:border-[#1E6B7B] focus:outline-none"
                          />
                        </div>
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={enforceLockDraft}
                          onChange={(e) => setEnforceLockDraft(e.target.checked)}
                          className="h-3.5 w-3.5 rounded accent-[#164452]"
                        />
                        <span>{copy.enforceLossLockLabel}</span>
                      </label>
                      <button
                        type="submit"
                        disabled={savingLimits}
                        className="w-full rounded-xl bg-[#164452] py-2 text-xs font-bold text-[#FAF5EB] hover:bg-[#113642] disabled:opacity-50"
                      >
                        {savingLimits ? '...' : copy.saveChanges}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {shieldPopupTab === 'lots' && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/45 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[var(--t-muted,#5A747C)]">
                          {language === 'gu' ? 'આજે રાખવાની લોટ સાઇઝ' : "Today's Allowed Lot"} ({metrics.lotInfo.matchedRangeLabel})
                        </div>
                        <div className="mt-0.5 font-mono text-2xl font-bold text-[#123B48] tabular-nums">
                          {formatLot(metrics.lotInfo.allowedLot)} Lot
                        </div>
                      </div>
                      <div className="text-right font-mono text-xs tabular-nums">
                        <div className="font-bold text-[#1E6B7B]">
                          2% Max Risk: {formatUsd(metrics.twoPctRiskUsd)}
                        </div>
                        <div className="text-[11px] text-[var(--t-muted,#5A747C)]">
                          ↑ {formatLot(metrics.lotInfo.nextTierLot)}L @ ${metrics.lotInfo.nextTierMinBalance} (Need{' '}
                          {formatUsd(
                            Math.max(
                              0,
                              round2(
                                metrics.lotInfo.nextTierMinBalance -
                                  metrics.closingBalanceOnSelectedDate
                              )
                            )
                          )}
                          )
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 border-t border-[var(--t-border,#E5DAC6)] pt-2.5 text-[11px] font-mono tabular-nums">
                      <div className="rounded-lg bg-rose-50/80 px-2.5 py-1.5 text-rose-800">
                        ↓ {language === 'gu' ? 'બેલેન્સ ઘટે' : 'Balance Drops'} (&lt; ${metrics.currentTierMin}):{' '}
                        <strong>{formatLot(metrics.prevLowerLot)}L</strong>
                      </div>
                      <div className="rounded-lg bg-emerald-50/80 px-2.5 py-1.5 text-[#2D7A5E]">
                        ↑ {language === 'gu' ? 'બેલેન્સ વધે' : 'Balance Grows'} (${metrics.lotInfo.nextTierMinBalance}+):{' '}
                        <strong>{formatLot(metrics.lotInfo.nextTierLot)}L</strong>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span>{language === 'gu' ? 'લોટ ટાયર નિયમો' : 'Lot Scaling Tiers'}</span>
                      <span className="font-mono text-[11px] font-normal text-[var(--t-muted,#5A747C)]">
                        Auto +${lotStepAmount} → +{lotStepIncrement}L
                      </span>
                    </div>

                    <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                      {[...lotRules]
                        .sort((a, b) => a.minBalance - b.minBalance)
                        .map((tier) => {
                          const isCurrent =
                            metrics.closingBalanceOnSelectedDate >= tier.minBalance &&
                            metrics.closingBalanceOnSelectedDate <= tier.maxBalance;
                          const isNext = tier.minBalance === metrics.lotInfo.nextTierMinBalance;
                          return (
                            <div
                              key={tier.id}
                              className={`flex items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-mono tabular-nums ${
                                isCurrent
                                  ? 'border-[#164452] bg-[#164452] text-[#FAF5EB]'
                                  : isNext
                                    ? 'border-[#E5954B] bg-[#F7D9A8]/35 text-[#123B48]'
                                    : 'border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)]'
                              }`}
                            >
                              <span>
                                ${tier.minBalance} – ${tier.maxBalance}
                                {isCurrent ? ' (Active)' : isNext ? ' (Next)' : ''}
                              </span>
                              <span className="font-bold">{formatLot(tier.lotSize)} Lot</span>
                            </div>
                          );
                        })}
                    </div>
                  </div>

                  <div className="flex justify-end border-t border-[var(--t-border,#E5DAC6)] pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setShieldPopupTab(null);
                        onNavigateRules();
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E6B7B] hover:underline"
                    >
                      <Scale className="h-3.5 w-3.5" />
                      {language === 'gu' ? 'પૂર્ણ લોટ નિયમો એડિટ કરો' : 'Open Full Lot Rules Page'}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {shieldPopupTab === 'targets' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-2xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/45 p-3.5">
                      <div className="text-xs font-semibold text-[var(--t-muted,#5A747C)]">
                        {language === 'gu' ? 'આજનો ટાર્ગેટ' : 'Today Target'} ({metrics.dailyRange.maxPct}%)
                      </div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                        {formatUsd(metrics.todayMaxTargetUsd)}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[var(--t-muted,#5A747C)] tabular-nums">
                        Earned: {formatUsd(metrics.todayNetPnl, true)} ({dailyGoalPct.toFixed(0)}%)
                      </div>
                    </div>

                    <div className="rounded-2xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/45 p-3.5">
                      <div className="text-xs font-semibold text-[var(--t-muted,#5A747C)]">
                        {language === 'gu' ? 'માસિક ટાર્ગેટ' : 'Monthly Target'}
                      </div>
                      <div className="mt-1 font-mono text-lg font-bold tabular-nums">
                        {formatUsd(monthlyGoalTarget)}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[var(--t-muted,#5A747C)] tabular-nums">
                        Earned: {formatUsd(metrics.monthlyNetPnl, true)} ({monthlyGoalPct.toFixed(0)}%)
                      </div>
                    </div>
                  </div>

                  {onUpdateAccount && (
                    <form
                      onSubmit={handleSaveTargets}
                      className="space-y-3 rounded-2xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/35 p-4"
                    >
                      <div className="text-xs font-bold">
                        {language === 'gu'
                          ? 'Today અને Monthly ટાર્ગેટ સેટ કરો'
                          : 'Set Today & Monthly Targets'}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[var(--t-muted,#5A747C)]">
                            Daily Target (%)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            min="0.1"
                            max="100"
                            value={dailyTargetDraft}
                            onChange={(e) => setDailyTargetDraft(e.target.value)}
                            className="w-full rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-3 py-1.5 font-mono text-xs font-bold focus:border-[#1E6B7B] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[var(--t-muted,#5A747C)]">
                            Monthly Target (%)
                          </label>
                          <input
                            type="number"
                            step="0.5"
                            min="0.5"
                            max="500"
                            value={monthlyTargetDraft}
                            onChange={(e) => setMonthlyTargetDraft(e.target.value)}
                            className="w-full rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-3 py-1.5 font-mono text-xs font-bold focus:border-[#1E6B7B] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[var(--t-muted,#5A747C)]">
                            Daily Mode
                          </label>
                          <select
                            value={dailyModeDraft}
                            onChange={(e) => setDailyModeDraft(e.target.value as InterestMode)}
                            className="w-full rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-2.5 py-1.5 text-xs font-semibold focus:border-[#1E6B7B] focus:outline-none"
                          >
                            <option value="compounding">Compounding</option>
                            <option value="simple">Simple</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-[var(--t-muted,#5A747C)]">
                            Monthly Mode
                          </label>
                          <select
                            value={monthlyModeDraft}
                            onChange={(e) => setMonthlyModeDraft(e.target.value as InterestMode)}
                            className="w-full rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-2.5 py-1.5 text-xs font-semibold focus:border-[#1E6B7B] focus:outline-none"
                          >
                            <option value="compounding">Compounding</option>
                            <option value="simple">Simple</option>
                          </select>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={savingTargets}
                        className="w-full rounded-xl bg-[#164452] py-2 text-xs font-bold text-[#FAF5EB] hover:bg-[#113642] disabled:opacity-50"
                      >
                        {savingTargets ? '...' : copy.saveChanges}
                      </button>
                    </form>
                  )}

                  <div className="flex justify-end border-t border-[var(--t-border,#E5DAC6)] pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setShieldPopupTab(null);
                        onNavigateCalendar();
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1E6B7B] hover:underline"
                    >
                      <Calendar className="h-3.5 w-3.5" />
                      {language === 'gu' ? 'માસિક કેલેન્ડર ખોલો' : 'Open Monthly Calendar'}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
