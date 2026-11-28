import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ModalPortal } from './ModalPortal';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  Table2,
  Wallet,
  X,
} from 'lucide-react';
import {
  BrokerAccount,
  CashTransaction,
  InterestMode,
  Language,
  LotRuleTier,
  MonthlyDayRow,
  TradeEntry,
} from '../types';
import { t } from '../utils/i18n';
import {
  computeClosingBalanceOnDate,
  computeCurrentBalance,
  countMonthTradingDays,
  formatInr,
  formatLot,
  formatUsd,
  generateMonthCalendarRows,
  getDailyTargetRange,
  getLocalDateStr,
  getMonthlyTargetRange,
  round2,
  simulateFixedDays,
} from '../utils/tradingMath';

interface MonthlyCalendarTabProps {
  account: BrokerAccount;
  trades: TradeEntry[];
  cashTransactions?: CashTransaction[];
  lotRules: LotRuleTier[];
  lotStepAmount: number;
  lotStepIncrement: number;
  usdToInrRate: number;
  language: Language;
  onUpdateAccount: (
    accountId: string,
    patch: Partial<{
      dailyTargetPercent: number;
      dailyTargetMinPercent: number;
      dailyTargetMaxPercent: number;
      monthlyTargetPercent: number;
      monthlyTargetMinPercent: number;
      monthlyTargetMaxPercent: number;
      dailyInterestMode: InterestMode;
      monthlyInterestMode: InterestMode;
      monthlyTradingDays: number;
      autoTradingDays: boolean;
      includeWeekends: boolean;
    }>
  ) => Promise<void>;
  onOpenLogTrade: (dateStr: string) => void;
  onEditTrade?: (trade: TradeEntry) => void;
  onNavigateFunds?: () => void;
}

interface SemiGaugeProps {
  greenRatio: number;
  redRatio: number;
  centerLabel: string;
  centerValue: string;
  centerSub?: string;
}

const SemiGauge: React.FC<SemiGaugeProps> = ({
  greenRatio,
  redRatio,
  centerLabel,
  centerValue,
  centerSub,
}) => {
  const radius = 92;
  const arcLen = Math.PI * radius;
  const clampedGreen = Math.max(0, Math.min(1, greenRatio));
  const clampedRed = Math.max(0, Math.min(1 - clampedGreen, redRatio));
  const greenLen = clampedGreen * arcLen;
  const redLen = clampedRed * arcLen;
  const hasSegments = greenLen > 0 || redLen > 0;

  return (
    <div className="relative mx-auto flex w-full max-w-[260px] flex-col items-center pt-2">
      <svg
        viewBox="0 0 240 128"
        className="w-full overflow-visible"
        role="img"
        aria-label={`${centerLabel}: ${centerValue}`}
      >
        {/* Base neutral arc */}
        <path
          d="M 28 122 A 92 92 0 0 1 212 122"
          fill="none"
          stroke="#e2e8f0"
          strokeWidth="20"
          strokeLinecap="butt"
        />

        {/* Win / Profit arc (Green) */}
        {hasSegments && greenLen > 0 && (
          <path
            d="M 28 122 A 92 92 0 0 1 212 122"
            fill="none"
            stroke="#067638"
            strokeWidth="20"
            strokeLinecap="butt"
            strokeDasharray={`${greenLen.toFixed(2)} ${arcLen.toFixed(2)}`}
            strokeDashoffset="0"
          />
        )}

        {/* Loss arc (Red) */}
        {hasSegments && redLen > 0 && (
          <path
            d="M 28 122 A 92 92 0 0 1 212 122"
            fill="none"
            stroke="#dc2626"
            strokeWidth="20"
            strokeLinecap="butt"
            strokeDasharray={`${redLen.toFixed(2)} ${arcLen.toFixed(2)}`}
            strokeDashoffset={(-greenLen).toFixed(2)}
          />
        )}
      </svg>

      <div className="pointer-events-none -mt-14 pb-3 text-center">
        <div className="text-xs font-medium text-slate-500">{centerLabel}</div>
        <div className="mt-0.5 font-mono text-2xl font-bold tracking-tight tabular-nums text-slate-900">
          {centerValue}
        </div>
        {centerSub && (
          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
            {centerSub}
          </div>
        )}
      </div>
    </div>
  );
};

export const MonthlyCalendarTab: React.FC<MonthlyCalendarTabProps> = ({
  account,
  trades,
  cashTransactions = [],
  lotRules,
  lotStepAmount,
  lotStepIncrement,
  usdToInrRate,
  language,
  onUpdateAccount,
  onOpenLogTrade,
  onEditTrade,
  onNavigateFunds,
}) => {
  const copy = t(language);
  const todayStr = getLocalDateStr();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [monthIdx, setMonthIdx] = useState(now.getMonth());
  const [viewMode, setViewMode] = useState<'calendar' | 'table'>('calendar');
  const [showPlanSettings, setShowPlanSettings] = useState(false);
  const [selectedDayDateStr, setSelectedDayDateStr] = useState<string | null>(null);
  const [hoveredDayInfo, setHoveredDayInfo] = useState<{
    row: MonthlyDayRow;
    rect: DOMRect;
  } | null>(null);
  const [capitalBasis, setCapitalBasis] = useState<'opening' | 'current' | 'custom'>('opening');
  const [customCapitalStr, setCustomCapitalStr] = useState(String(account.openingBalance));

  useEffect(() => {
    if (!hoveredDayInfo) return;
    const clearHover = () => setHoveredDayInfo(null);
    window.addEventListener('scroll', clearHover, true);
    window.addEventListener('resize', clearHover);
    return () => {
      window.removeEventListener('scroll', clearHover, true);
      window.removeEventListener('resize', clearHover);
    };
  }, [hoveredDayInfo]);

  const dRange = getDailyTargetRange(account);
  const mRange = getMonthlyTargetRange(account);

  const [dailyMinInput, setDailyMinInput] = useState(String(dRange.minPct));
  const [dailyMaxInput, setDailyMaxInput] = useState(String(dRange.maxPct));
  const [monthlyMinInput, setMonthlyMinInput] = useState(String(mRange.minPct));
  const [monthlyMaxInput, setMonthlyMaxInput] = useState(String(mRange.maxPct));
  const [tradingDaysInput, setTradingDaysInput] = useState(String(account.monthlyTradingDays));

  const includeWeekends = Boolean(account.includeWeekends);
  const isAutoTradingDays = account.autoTradingDays !== false;

  React.useEffect(() => {
    const dr = getDailyTargetRange(account);
    const mr = getMonthlyTargetRange(account);
    setDailyMinInput(String(dr.minPct));
    setDailyMaxInput(String(dr.maxPct));
    setMonthlyMinInput(String(mr.minPct));
    setMonthlyMaxInput(String(mr.maxPct));
    setTradingDaysInput(String(account.monthlyTradingDays));
  }, [
    account.id,
    account.dailyTargetPercent,
    account.dailyTargetMinPercent,
    account.dailyTargetMaxPercent,
    account.monthlyTargetPercent,
    account.monthlyTargetMinPercent,
    account.monthlyTargetMaxPercent,
    account.monthlyTradingDays,
  ]);

  const autoDaysForViewedMonth = useMemo(
    () => countMonthTradingDays(year, monthIdx, includeWeekends),
    [year, monthIdx, includeWeekends]
  );

  const effectiveTradingDays = isAutoTradingDays
    ? autoDaysForViewedMonth
    : Math.min(31, Math.max(1, parseInt(tradingDaysInput, 10) || account.monthlyTradingDays || 22));

  const accountTrades = useMemo(
    () => trades.filter((tr) => tr.accountId === account.id),
    [trades, account.id]
  );

  const accountCash = useMemo(
    () => cashTransactions.filter((tx) => tx.accountId === account.id),
    [cashTransactions, account.id]
  );

  const currentBalance = useMemo(
    () => computeCurrentBalance(account.openingBalance, accountTrades, accountCash),
    [account.openingBalance, accountTrades, accountCash]
  );

  const startCapital = useMemo(() => {
    if (capitalBasis === 'current') return Math.max(0, currentBalance);
    if (capitalBasis === 'custom') return Math.max(0, parseFloat(customCapitalStr) || 0);
    return Math.max(0, account.openingBalance);
  }, [capitalBasis, currentBalance, customCapitalStr, account.openingBalance]);

  const parsedDailyMin = Math.min(100, Math.max(0.01, parseFloat(dailyMinInput) || 0.5));
  const parsedDailyMax = Math.min(
    100,
    Math.max(parsedDailyMin, parseFloat(dailyMaxInput) || parsedDailyMin)
  );
  const parsedMonthlyMin = Math.min(10000, Math.max(0.01, parseFloat(monthlyMinInput) || 10));
  const parsedMonthlyMax = Math.min(
    10000,
    Math.max(parsedMonthlyMin, parseFloat(monthlyMaxInput) || parsedMonthlyMin)
  );

  const calendarData = useMemo(
    () =>
      generateMonthCalendarRows({
        year,
        monthZeroIndexed: monthIdx,
        startCapital,
        dailyTargetPercent: parsedDailyMin,
        mode: account.monthlyInterestMode,
        tradingDaysTarget: effectiveTradingDays,
        includeWeekends,
        rules: lotRules,
        stepAmount: lotStepAmount,
        stepIncrement: lotStepIncrement,
        trades: accountTrades,
        cashTransactions: accountCash,
      }),
    [
      year,
      monthIdx,
      startCapital,
      parsedDailyMin,
      account.monthlyInterestMode,
      effectiveTradingDays,
      includeWeekends,
      lotRules,
      lotStepAmount,
      lotStepIncrement,
      accountTrades,
      accountCash,
    ]
  );

  const monthPrefix = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;

  // Monthly Analytics for Short Analysis & Profitability gauges
  const monthAnalytics = useMemo(() => {
    const monthTrades = accountTrades.filter((tr) => tr.tradeDate.startsWith(monthPrefix));
    const wins = monthTrades.filter((tr) => tr.pnlUsd > 0);
    const losses = monthTrades.filter((tr) => tr.pnlUsd < 0);

    const winsUsd = round2(wins.reduce((s, tr) => s + tr.pnlUsd, 0));
    const lossesUsd = round2(Math.abs(losses.reduce((s, tr) => s + tr.pnlUsd, 0)));
    const netPnlUsd = round2(monthTrades.reduce((s, tr) => s + tr.pnlUsd, 0));

    const totalTrades = monthTrades.length;
    const winCount = wins.length;
    const lossCount = losses.length;
    const winRatePct = totalTrades > 0 ? Math.round((winCount / totalTrades) * 100) : 0;
    const lossRatePct = totalTrades > 0 ? Math.max(0, 100 - winRatePct) : 0;

    const totalGrossVolume = winsUsd + lossesUsd;
    const profitGaugeGreenRatio = totalGrossVolume > 0 ? winsUsd / totalGrossVolume : 0;
    const profitGaugeRedRatio = totalGrossVolume > 0 ? lossesUsd / totalGrossVolume : 0;
    const countGaugeGreenRatio = totalTrades > 0 ? winCount / totalTrades : 0;
    const countGaugeRedRatio = totalTrades > 0 ? lossCount / totalTrades : 0;

    return {
      totalTrades,
      winCount,
      lossCount,
      winsUsd,
      lossesUsd,
      netPnlUsd,
      winRatePct,
      lossRatePct,
      profitGaugeGreenRatio,
      profitGaugeRedRatio,
      countGaugeGreenRatio,
      countGaugeRedRatio,
    };
  }, [accountTrades, monthPrefix]);

  const monthCashSummary = useMemo(() => {
    const deposits = round2(calendarData.rows.reduce((s, r) => s + (r.depositUsd || 0), 0));
    const withdrawals = round2(calendarData.rows.reduce((s, r) => s + (r.withdrawalUsd || 0), 0));
    return {
      deposits,
      withdrawals,
      net: round2(deposits - withdrawals),
    };
  }, [calendarData.rows]);

  const comparison = useMemo(() => {
    const activeDays = calendarData.rows.filter((r) => r.isTradingDay).length;
    const comp = simulateFixedDays(startCapital, parsedDailyMin, activeDays, 'compounding');
    const simp = simulateFixedDays(startCapital, parsedDailyMin, activeDays, 'simple');
    const compMax = simulateFixedDays(startCapital, parsedDailyMax, activeDays, 'compounding');
    const day1Min = round2(startCapital * (parsedDailyMin / 100));
    const day1Max = round2(startCapital * (parsedDailyMax / 100));
    return {
      activeDays,
      comp,
      simp,
      compMax,
      advantage: round2(comp.totalProfit - simp.totalProfit),
      day1Min,
      day1Max,
    };
  }, [calendarData.rows, startCapital, parsedDailyMin, parsedDailyMax]);

  const monthTitle = new Date(year, monthIdx, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  // Sunday-first grid offset (S M T W T F S -> 0..6) matching reference calendar screenshot
  const sundayFirstOffset = useMemo(() => new Date(year, monthIdx, 1).getDay(), [year, monthIdx]);

  const shiftMonth = (delta: number) => {
    const next = new Date(year, monthIdx + delta, 1);
    setYear(next.getFullYear());
    setMonthIdx(next.getMonth());
    setSelectedDayDateStr(null);
  };

  const jumpToCurrentMonth = () => {
    const cur = new Date();
    setYear(cur.getFullYear());
    setMonthIdx(cur.getMonth());
  };

  const commitDailyRange = async (nextMin: number, nextMax: number) => {
    const minC = round2(Math.min(100, Math.max(0.01, nextMin)));
    const maxC = round2(Math.min(100, Math.max(minC, nextMax)));
    setDailyMinInput(String(minC));
    setDailyMaxInput(String(maxC));
    await onUpdateAccount(account.id, {
      dailyTargetPercent: minC,
      dailyTargetMinPercent: minC,
      dailyTargetMaxPercent: maxC,
    });
  };

  const commitMonthlyRange = async (nextMin: number, nextMax: number) => {
    const minC = round2(Math.min(10000, Math.max(0.01, nextMin)));
    const maxC = round2(Math.min(10000, Math.max(minC, nextMax)));
    setMonthlyMinInput(String(minC));
    setMonthlyMaxInput(String(maxC));
    await onUpdateAccount(account.id, {
      monthlyTargetPercent: minC,
      monthlyTargetMinPercent: minC,
      monthlyTargetMaxPercent: maxC,
    });
  };

  const commitTradingDays = async (val: number) => {
    const clamped = Math.round(Math.min(31, Math.max(1, val)));
    setTradingDaysInput(String(clamped));
    await onUpdateAccount(account.id, {
      autoTradingDays: false,
      monthlyTradingDays: clamped,
    });
  };

  const monthlyMinGoalUsd = round2(startCapital * (parsedMonthlyMin / 100));
  const monthlyMaxGoalUsd = round2(startCapital * (parsedMonthlyMax / 100));

  // Selected Day Modal Data
  const selectedDayDetails = useMemo(() => {
    if (!selectedDayDateStr) return null;
    const row: MonthlyDayRow | undefined = calendarData.rows.find(
      (r) => r.dateStr === selectedDayDateStr
    );
    const dayTrades = accountTrades.filter((tr) => tr.tradeDate === selectedDayDateStr);
    const dayCash = accountCash.filter((tx) => tx.txDate === selectedDayDateStr);
    const closingBal = computeClosingBalanceOnDate(
      account.openingBalance,
      accountTrades,
      selectedDayDateStr,
      accountCash
    );
    const totalLotTraded = round2(dayTrades.reduce((s, tr) => s + (tr.lotSize || 0), 0));
    const dayNetPnl = round2(dayTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
    const depositUsd = round2(
      dayCash.filter((c) => c.type === 'deposit').reduce((s, c) => s + c.amountUsd, 0)
    );
    const withdrawalUsd = round2(
      dayCash.filter((c) => c.type === 'withdrawal').reduce((s, c) => s + c.amountUsd, 0)
    );
    const [y, m, d] = selectedDayDateStr.split('-').map((n) => parseInt(n, 10));
    const formattedHeader =
      y && m && d
        ? new Date(y, m - 1, d).toLocaleDateString('en-US', {
            weekday: 'short',
            month: 'long',
            day: 'numeric',
            year: 'numeric',
          })
        : selectedDayDateStr;

    return {
      dateStr: selectedDayDateStr,
      formattedHeader,
      row,
      dayTrades,
      dayCash,
      closingBal,
      totalLotTraded,
      dayNetPnl,
      depositUsd,
      withdrawalUsd,
    };
  }, [selectedDayDateStr, calendarData.rows, accountTrades, accountCash, account.openingBalance]);

  const isViewingCurrentMonth =
    year === now.getFullYear() && monthIdx === now.getMonth();

  return (
    <div className="space-y-6">
      {/* Top Toolbar: Month Navigator + View Switch + Plan Settings Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h2 className="min-w-[165px] text-center font-display text-lg font-bold text-slate-900">
              {monthTitle}
            </h2>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            {!isViewingCurrentMonth && (
              <button
                type="button"
                onClick={jumpToCurrentMonth}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                Today
              </button>
            )}
          </div>

          <div className="hidden xl:flex items-center gap-2 border-l border-slate-200 pl-3 font-mono text-xs text-slate-500 tabular-nums">
            <span className="font-sans font-semibold text-slate-700">
              {account.monthlyInterestMode === 'compounding'
                ? copy.compounding
                : copy.simpleInterest}
            </span>
            <span aria-hidden="true">·</span>
            <span>{comparison.activeDays}d</span>
            <span aria-hidden="true">·</span>
            <span>
              {parsedDailyMin}%–{parsedDailyMax}%/d
            </span>
            {(monthCashSummary.deposits > 0 || monthCashSummary.withdrawals > 0) && (
              <>
                <span aria-hidden="true">·</span>
                {monthCashSummary.deposits > 0 && (
                  <span className="font-semibold text-emerald-700">
                    +Fund {formatUsd(monthCashSummary.deposits, true)}
                  </span>
                )}
                {monthCashSummary.withdrawals > 0 && (
                  <span className="font-semibold text-amber-800">
                    W/D {formatUsd(-monthCashSummary.withdrawals)}
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onNavigateFunds && (
            <button
              type="button"
              onClick={onNavigateFunds}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
            >
              <Wallet className="h-3.5 w-3.5" />
              {copy.navFunds}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowPlanSettings((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              showPlanSettings
                ? 'border-amber-500 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {copy.planSettingsBtn}
          </button>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'calendar'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarIcon className="h-3.5 w-3.5" />
              {copy.calendarGrid}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              {copy.scheduleTable}
            </button>
          </div>
        </div>
      </div>

      {/* Expandable Plan Calculator & Compounding vs Simple Drawer */}
      {showPlanSettings && (
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-display text-sm font-bold text-slate-900">
                {copy.monthCalendarTitle} — {copy.planSettingsBtn}
              </h3>
              <p className="text-xs text-slate-500">
                {language === 'gu'
                  ? 'દરેક મહિનાના ટ્રેડિંગ દિવસ ઓટો ગણાય છે. દૈનિક & માસિક ટાર્ગેટ રેન્જ અને ચક્રવૃદ્ધિ/સાદા વ્યાજનું પ્લાનિંગ સેટ કરો.'
                  : 'Configure starting capital, daily/monthly % ranges, trading days, and compounding vs simple interest.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPlanSettings(false)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
              aria-label="Close plan settings"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
            {/* Capital Basis */}
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Starting Capital ($)
              </label>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
                {(
                  [
                    { id: 'opening', label: 'Opening' },
                    { id: 'current', label: 'Current' },
                    { id: 'custom', label: 'Custom' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCapitalBasis(item.id)}
                    className={`rounded-md py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      capitalBasis === item.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {capitalBasis === 'custom' ? (
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  value={customCapitalStr}
                  onChange={(e) => setCustomCapitalStr(e.target.value)}
                  className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm tabular-nums focus:border-amber-600 focus:outline-none"
                />
              ) : (
                <p className="mt-2 font-mono text-sm font-semibold tabular-nums text-slate-900">
                  {formatUsd(startCapital)} · {formatInr(startCapital, usdToInrRate)}
                </p>
              )}
            </div>

            {/* Daily & Monthly Target Ranges */}
            <div className="space-y-3">
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">
                    {copy.dailyTargetRange}
                  </label>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-amber-700">
                    {formatUsd(comparison.day1Min)}–{formatUsd(comparison.day1Max)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="100"
                    value={dailyMinInput}
                    onChange={(e) => setDailyMinInput(e.target.value)}
                    onBlur={() =>
                      void commitDailyRange(
                        parseFloat(dailyMinInput) || 0.5,
                        parseFloat(dailyMaxInput) || 1.5
                      )
                    }
                    aria-label="Daily min target %"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-amber-600 focus:outline-none"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="100"
                    value={dailyMaxInput}
                    onChange={(e) => setDailyMaxInput(e.target.value)}
                    onBlur={() =>
                      void commitDailyRange(
                        parseFloat(dailyMinInput) || 0.5,
                        parseFloat(dailyMaxInput) || 1.5
                      )
                    }
                    aria-label="Daily max target %"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-amber-600 focus:outline-none"
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {[
                    { min: 0.5, max: 1.5 },
                    { min: 1, max: 2 },
                    { min: 2, max: 5 },
                  ].map((preset) => (
                    <button
                      key={`${preset.min}-${preset.max}`}
                      type="button"
                      onClick={() => void commitDailyRange(preset.min, preset.max)}
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                        Math.abs(parsedDailyMin - preset.min) < 0.01 &&
                        Math.abs(parsedDailyMax - preset.max) < 0.01
                          ? 'border-amber-600 bg-amber-50 font-semibold text-amber-800'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {preset.min}%–{preset.max}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-100 pt-2.5">
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">
                    {copy.monthlyTargetRange}
                  </label>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-emerald-700">
                    {formatUsd(monthlyMinGoalUsd)}–{formatUsd(monthlyMaxGoalUsd)}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="10000"
                    value={monthlyMinInput}
                    onChange={(e) => setMonthlyMinInput(e.target.value)}
                    onBlur={() =>
                      void commitMonthlyRange(
                        parseFloat(monthlyMinInput) || 10,
                        parseFloat(monthlyMaxInput) || 25
                      )
                    }
                    aria-label="Monthly min target %"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1 font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="10000"
                    value={monthlyMaxInput}
                    onChange={(e) => setMonthlyMaxInput(e.target.value)}
                    onBlur={() =>
                      void commitMonthlyRange(
                        parseFloat(monthlyMinInput) || 10,
                        parseFloat(monthlyMaxInput) || 25
                      )
                    }
                    aria-label="Monthly max target %"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1 font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Daily & Monthly Mode Controls */}
            <div className="space-y-2.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {copy.dailyMode}
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                  {(['compounding', 'simple'] as InterestMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void onUpdateAccount(account.id, { dailyInterestMode: mode })}
                      className={`rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        account.dailyInterestMode === mode
                          ? 'bg-white text-slate-900 shadow-sm font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {mode === 'compounding' ? copy.compounding : copy.simpleInterest}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {copy.monthlyMode}
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                  {(['compounding', 'simple'] as InterestMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void onUpdateAccount(account.id, { monthlyInterestMode: mode })}
                      className={`rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                        account.monthlyInterestMode === mode
                          ? 'bg-white text-slate-900 shadow-sm font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {mode === 'compounding' ? copy.compounding : copy.simpleInterest}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Auto Month Trading Days & Weekend Inclusion */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">{copy.tradingDays}</label>
                <span className="font-mono text-[11px] font-semibold text-indigo-700">
                  {isAutoTradingDays
                    ? `Auto: ${autoDaysForViewedMonth}d (${monthTitle.slice(0, 3)})`
                    : `Manual: ${effectiveTradingDays}d`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="1"
                  max="31"
                  disabled={isAutoTradingDays}
                  value={isAutoTradingDays ? autoDaysForViewedMonth : tradingDaysInput}
                  onChange={(e) => setTradingDaysInput(e.target.value)}
                  onBlur={() => void commitTradingDays(parseInt(tradingDaysInput, 10) || 22)}
                  className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm tabular-nums focus:border-amber-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                />
                {!isAutoTradingDays && (
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateAccount(account.id, {
                        autoTradingDays: true,
                        monthlyTradingDays: autoDaysForViewedMonth,
                      })
                    }
                    className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
                  >
                    Use Auto ({autoDaysForViewedMonth}d)
                  </button>
                )}
              </div>

              <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={isAutoTradingDays}
                  onChange={(e) =>
                    void onUpdateAccount(account.id, {
                      autoTradingDays: e.target.checked,
                      monthlyTradingDays: e.target.checked
                        ? autoDaysForViewedMonth
                        : account.monthlyTradingDays,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                <span>{copy.autoTradingDaysLabel}</span>
              </label>

              <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={includeWeekends}
                  onChange={(e) => {
                    const nextWk = e.target.checked;
                    const nextAutoDays = countMonthTradingDays(year, monthIdx, nextWk);
                    void onUpdateAccount(account.id, {
                      includeWeekends: nextWk,
                      ...(isAutoTradingDays ? { monthlyTradingDays: nextAutoDays } : {}),
                    });
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-amber-600"
                />
                <span>{copy.includeWeekends}</span>
              </label>
            </div>
          </div>

          {/* Compounding vs Simple Interest Summary Strip */}
          <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 md:grid-cols-3">
            <div className="space-y-0.5">
              <div className="text-xs font-medium text-slate-500">
                {copy.compounding} ({comparison.activeDays}d @ {parsedDailyMin}%–{parsedDailyMax}%)
              </div>
              <div className="font-mono text-lg font-bold tabular-nums text-slate-900">
                {formatUsd(comparison.comp.endBalance)}
              </div>
              <div className="font-mono text-xs font-semibold tabular-nums text-emerald-700">
                {formatUsd(comparison.comp.totalProfit, true)} · +{comparison.comp.growthPercent}%
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="text-xs font-medium text-slate-500">
                {copy.simpleInterest} ({comparison.activeDays}d)
              </div>
              <div className="font-mono text-lg font-bold tabular-nums text-slate-900">
                {formatUsd(comparison.simp.endBalance)}
              </div>
              <div className="font-mono text-xs font-semibold tabular-nums text-emerald-700">
                {formatUsd(comparison.simp.totalProfit, true)} · +{comparison.simp.growthPercent}%
              </div>
            </div>

            <div className="space-y-0.5">
              <div className="text-xs font-medium text-amber-800">{copy.compoundingAdvantage}</div>
              <div className="font-mono text-lg font-bold tabular-nums text-amber-700">
                {formatUsd(comparison.advantage, true)}
              </div>
              <div className="font-mono text-xs tabular-nums text-slate-500">
                Goal: {formatUsd(monthlyMinGoalUsd)} – {formatUsd(monthlyMaxGoalUsd)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content: Calendar Split (Desktop 8/4) or Schedule Table */}
      {viewMode === 'calendar' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Left 8 Cols: Clean Sunday-First Monthly Calendar Grid */}
          <section
            aria-label={copy.monthCalendarTitle}
            className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 lg:col-span-8"
          >
            {/* S M T W T F S Header Row */}
            <div className="mb-3 grid grid-cols-7 gap-1.5 sm:gap-2.5 text-center text-xs font-semibold text-slate-500">
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((letter, idx) => (
                <div key={`wd-${idx}`} className="py-1">
                  {letter}
                </div>
              ))}
            </div>

            {/* Calendar Cells Grid */}
            <div className="grid grid-cols-7 gap-1.5 sm:gap-2.5">
              {Array.from({ length: sundayFirstOffset }).map((_, i) => (
                <div key={`empty_${i}`} className="min-h-[78px] sm:min-h-[104px]" />
              ))}

              {calendarData.rows.map((row) => {
                const isToday = row.dateStr === todayStr;
                const hasTrades = row.actualTradeCount > 0;
                const depositUsd = row.depositUsd || 0;
                const withdrawalUsd = row.withdrawalUsd || 0;
                const hasCash = depositUsd > 0 || withdrawalUsd > 0;
                const isActiveCell = isToday || hasTrades || hasCash;
                const isHovered = hoveredDayInfo?.row.dateStr === row.dateStr;

                return (
                  <button
                    key={row.dateStr}
                    type="button"
                    onClick={() => {
                      setHoveredDayInfo(null);
                      setSelectedDayDateStr(row.dateStr);
                    }}
                    onMouseEnter={(e) =>
                      setHoveredDayInfo({
                        row,
                        rect: e.currentTarget.getBoundingClientRect(),
                      })
                    }
                    onMouseLeave={() =>
                      setHoveredDayInfo((cur) => (cur?.row.dateStr === row.dateStr ? null : cur))
                    }
                    onFocus={(e) =>
                      setHoveredDayInfo({
                        row,
                        rect: e.currentTarget.getBoundingClientRect(),
                      })
                    }
                    onBlur={() =>
                      setHoveredDayInfo((cur) => (cur?.row.dateStr === row.dateStr ? null : cur))
                    }
                    className={`group relative flex min-h-[78px] sm:min-h-[104px] flex-col justify-between rounded-xl border p-2 sm:p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-indigo-600 ${
                      isHovered ? 'z-20 shadow-md ring-2 ring-indigo-500/20' : ''
                    } ${
                      isToday
                        ? 'border-slate-300 bg-slate-100 hover:border-slate-400'
                        : hasTrades
                          ? row.actualPnl >= 0
                            ? 'border-emerald-200 bg-white hover:border-emerald-400'
                            : 'border-rose-200 bg-white hover:border-rose-400'
                          : hasCash
                            ? 'border-sky-200 bg-white hover:border-sky-400'
                            : 'border-slate-200/80 bg-white hover:border-slate-300'
                    }`}
                  >

                    {/* Top Row: Day Number + Risk Alert Icon */}
                    <div className="flex w-full items-start justify-between gap-1">
                      <span
                        className={`font-mono text-sm sm:text-base tabular-nums leading-none ${
                          isToday
                            ? 'font-bold text-slate-900'
                            : isActiveCell
                              ? 'font-semibold text-slate-900'
                              : 'font-normal text-slate-400 group-hover:text-slate-700'
                        }`}
                      >
                        {row.dayOfMonth}
                      </span>

                      {(row.hasHighRiskTrade || row.hasOvertrade) && (
                        <ShieldAlert
                          className="h-3.5 w-3.5 shrink-0 text-rose-600"
                          aria-label="High risk or overtrade"
                        />
                      )}
                      {!row.hasHighRiskTrade && !row.hasOvertrade && row.hasRiskyTrade && (
                        <AlertTriangle
                          className="h-3.5 w-3.5 shrink-0 text-amber-600"
                          aria-label="Risky lot size"
                        />
                      )}
                    </div>

                    {/* Middle / Bottom Content: Add Fund & W/D + Compact Trades Count & P/L */}
                    <div className="mt-1.5 flex w-full flex-col items-end gap-1">
                      {hasCash && (
                        <div className="flex w-full flex-col gap-0.5 text-left font-mono text-[9px] sm:text-[10px] font-semibold tabular-nums leading-tight">
                          {depositUsd > 0 && (
                            <span className="truncate text-emerald-700">
                              +{formatUsd(depositUsd)}
                            </span>
                          )}
                          {withdrawalUsd > 0 && (
                            <span className="truncate text-amber-800">
                              -{formatUsd(withdrawalUsd)}
                            </span>
                          )}
                        </div>
                      )}

                      {hasTrades && (
                        <div className="flex w-full flex-col items-end">
                          <div className="inline-flex items-center gap-1 font-mono text-[11px] font-medium tabular-nums text-slate-700">
                            <span>{row.actualTradeCount}</span>
                            <ArrowLeftRight className="h-3 w-3 text-slate-500" />
                          </div>
                          <div
                            className={`mt-0.5 max-w-full truncate font-mono text-[11px] sm:text-xs font-bold tabular-nums ${
                              row.actualPnl >= 0 ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {row.actualPnl < 0
                              ? `-$${Math.abs(row.actualPnl).toLocaleString('en-US', {
                                  minimumFractionDigits:
                                    Math.abs(row.actualPnl % 1) > 0.009 ? 2 : 0,
                                  maximumFractionDigits: 2,
                                })}`
                              : `$${row.actualPnl.toLocaleString('en-US', {
                                  minimumFractionDigits:
                                    Math.abs(row.actualPnl % 1) > 0.009 ? 2 : 0,
                                  maximumFractionDigits: 2,
                                })}`}
                          </div>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Right 4 Cols: Stacked Short Analysis & Profitability Gauge Cards */}
          <aside
            aria-label="Monthly Trade Analytics"
            className="flex flex-col gap-6 lg:col-span-4"
          >
            {/* Card 1: Short Analysis */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-slate-900">
                  {copy.shortAnalysisTitle}
                </h3>
                <span className="font-mono text-xs text-slate-500">
                  {monthTitle.slice(0, 3)} {year}
                </span>
              </div>

              <div className="mt-3">
                <SemiGauge
                  greenRatio={monthAnalytics.profitGaugeGreenRatio}
                  redRatio={monthAnalytics.profitGaugeRedRatio}
                  centerLabel={
                    monthAnalytics.netPnlUsd >= 0 ? 'Profit' : 'Net Loss'
                  }
                  centerValue={formatUsd(monthAnalytics.netPnlUsd)}
                  centerSub={formatInr(monthAnalytics.netPnlUsd, usdToInrRate, true)}
                />
              </div>

              <div className="grid grid-cols-3 gap-2 border-t border-slate-200 pt-4 text-center">
                <div>
                  <div className="text-xs text-slate-500">
                    {copy.winsLabel} ({monthAnalytics.winCount})
                  </div>
                  <div className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900">
                    {formatUsd(monthAnalytics.winsUsd)}
                  </div>
                </div>

                <div>
                  <div className="text-xs text-slate-500">{copy.winRate}</div>
                  <div className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900">
                    {monthAnalytics.winRatePct}%
                  </div>
                </div>

                <div>
                  <div className="text-xs text-slate-500">
                    {copy.lossesLabel} ({monthAnalytics.lossCount})
                  </div>
                  <div className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900">
                    {formatUsd(monthAnalytics.lossesUsd)}
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2: Profitability */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-slate-900">
                  {copy.profitabilityTitle}
                </h3>
                <span className="font-mono text-xs text-slate-500">
                  {account.accountLabel}
                </span>
              </div>

              <div className="mt-3">
                <SemiGauge
                  greenRatio={monthAnalytics.countGaugeGreenRatio}
                  redRatio={monthAnalytics.countGaugeRedRatio}
                  centerLabel={copy.totalTradesLabel}
                  centerValue={String(monthAnalytics.totalTrades)}
                />
              </div>

              <div className="grid grid-cols-2 gap-4 border-t border-slate-200 pt-4 text-center">
                <div>
                  <div className="font-mono text-base font-bold tabular-nums text-slate-900">
                    {monthAnalytics.winRatePct}%
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {copy.winsLabel}: {monthAnalytics.winCount}
                  </div>
                </div>

                <div>
                  <div className="font-mono text-base font-bold tabular-nums text-slate-900">
                    {monthAnalytics.lossRatePct}%
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {copy.lossesLabel}: {monthAnalytics.lossCount}
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      ) : (
        /* Schedule Table Mode (Preserved Day-by-Day Table) */
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">Day</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Start Balance</th>
                  <th className="px-4 py-3 text-right">Min Target ($ / ₹)</th>
                  <th className="px-4 py-3 text-right">Projected End ($ / ₹)</th>
                  <th className="px-4 py-3 text-right">Allowed Lot</th>
                  <th className="px-4 py-3 text-right">Add Fund / W/D</th>
                  <th className="px-6 py-3 text-right">Actual Logged P/L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {calendarData.rows
                  .filter(
                    (r) =>
                      r.isTradingDay || r.actualTradeCount > 0 || (r.cashTxCount || 0) > 0
                  )
                  .map((row) => {
                    const depositUsd = row.depositUsd || 0;
                    const withdrawalUsd = row.withdrawalUsd || 0;
                    return (
                      <tr
                        key={row.dateStr}
                        onClick={() => setSelectedDayDateStr(row.dateStr)}
                        className="cursor-pointer hover:bg-slate-50"
                      >
                        <td className="px-6 py-2.5 font-mono text-xs font-semibold tabular-nums text-slate-900">
                          {row.isTradingDay ? `Day ${row.dayIndex}` : 'Off'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-slate-600">
                          {row.dateStr} ({row.weekdayLabel})
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700">
                          {formatUsd(row.startBalance)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                          {row.isTradingDay ? (
                            <>
                              <span className="font-semibold text-emerald-700">
                                {formatUsd(row.targetProfit, true)}
                              </span>
                              <span className="ml-1.5 text-slate-500">
                                ({formatInr(row.targetProfit, usdToInrRate, true)})
                              </span>
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                          <span className="font-semibold text-slate-900">
                            {formatUsd(row.endBalance)}
                          </span>
                          <span className="ml-1.5 text-slate-500">
                            ({formatInr(row.endBalance, usdToInrRate)})
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs font-medium tabular-nums text-amber-800">
                          {formatLot(row.allowedLot)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                          {depositUsd > 0 || withdrawalUsd > 0 ? (
                            <div className="flex flex-col items-end gap-0.5">
                              {depositUsd > 0 && (
                                <span className="font-semibold text-emerald-700">
                                  +Fund: {formatUsd(depositUsd, true)}
                                </span>
                              )}
                              {withdrawalUsd > 0 && (
                                <span className="font-semibold text-amber-800">
                                  W/D: {formatUsd(-withdrawalUsd)}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-6 py-2.5 text-right font-mono text-xs tabular-nums">
                          {row.actualTradeCount > 0 ? (
                            <span
                              className={`font-semibold ${
                                row.actualPnl >= 0 ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {formatUsd(row.actualPnl, true)} ({row.actualTradeCount}x)
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Portal Floating Date Hover Popover (viewport-clamped, never clipped at top) */}
      {hoveredDayInfo &&
        typeof document !== 'undefined' &&
        (() => {
          const { row, rect } = hoveredDayInfo;
          const isToday = row.dateStr === todayStr;
          const hasTrades = row.actualTradeCount > 0;
          const depositUsd = row.depositUsd || 0;
          const withdrawalUsd = row.withdrawalUsd || 0;
          const viewportW = window.innerWidth;
          const viewportH = window.innerHeight;
          const popoverWidth = Math.min(256, Math.max(200, viewportW - 24));
          const idealLeft = rect.left + rect.width / 2 - popoverWidth / 2;
          const clampedLeft = Math.max(12, Math.min(idealLeft, viewportW - popoverWidth - 12));
          const spaceAbove = rect.top - 12;
          const spaceBelow = viewportH - rect.bottom - 12;
          const openBelow = spaceBelow >= 235 || spaceBelow >= spaceAbove;
          const posStyle: React.CSSProperties = openBelow
            ? {
                position: 'fixed',
                top: Math.max(12, rect.bottom + 8),
                left: clampedLeft,
                width: popoverWidth,
                maxHeight: Math.max(140, viewportH - Math.max(12, rect.bottom + 8) - 12),
              }
            : {
                position: 'fixed',
                bottom: Math.max(12, viewportH - rect.top + 8),
                left: clampedLeft,
                width: popoverWidth,
                maxHeight: Math.max(140, rect.top - 20),
              };

          return createPortal(
            <div
              role="tooltip"
              style={posStyle}
              className="pointer-events-none z-[95] overflow-y-auto rounded-xl border border-slate-200 bg-white/95 p-3.5 text-left shadow-xl backdrop-blur-md"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div>
                  <div className="font-display text-xs font-bold text-slate-900">
                    {row.weekdayLabel}, {monthTitle.slice(0, 3)} {row.dayOfMonth}
                  </div>
                  <div className="font-mono text-[10px] text-slate-400">{row.dateStr}</div>
                </div>
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                    isToday
                      ? 'bg-slate-900 text-white'
                      : row.isTradingDay
                        ? 'bg-indigo-50 text-indigo-700'
                        : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {isToday ? 'TODAY' : row.isTradingDay ? 'TRADING' : 'OFF DAY'}
                </span>
              </div>

              <div className="mt-2.5 space-y-1.5 text-[11px] font-mono tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="font-sans text-slate-500">
                    {language === 'gu' ? 'દિવસનો P&L:' : 'Day P&L:'}
                  </span>
                  <span
                    className={`font-bold ${
                      !hasTrades
                        ? 'text-slate-400'
                        : row.actualPnl >= 0
                          ? 'text-emerald-700'
                          : 'text-rose-600'
                    }`}
                  >
                    {hasTrades
                      ? `${formatUsd(row.actualPnl, true)} (${formatInr(row.actualPnl, usdToInrRate, true)})`
                      : language === 'gu'
                        ? 'કોઈ ટ્રેડ નથી'
                        : 'No trades'}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="font-sans text-slate-500">
                    {language === 'gu' ? 'ટ્રેડ્સ / લોટ નિયમ:' : 'Trades · Safe Lot:'}
                  </span>
                  <span className="font-semibold text-slate-900">
                    {row.actualTradeCount} · {formatLot(row.allowedLot)} Lot
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="font-sans text-slate-500">
                    {language === 'gu' ? 'દૈનિક ટાર્ગેટ:' : 'Daily Goal:'}
                  </span>
                  <span className="font-semibold text-amber-700">+{formatUsd(row.targetProfit)}</span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="font-sans text-slate-500">
                    {language === 'gu' ? 'ક્લોઝિંગ બેલેન્સ:' : 'Est. Balance:'}
                  </span>
                  <span className="font-semibold text-slate-900">{formatUsd(row.endBalance)}</span>
                </div>

                {depositUsd > 0 && (
                  <div className="flex items-center justify-between text-emerald-700">
                    <span className="font-sans font-medium">
                      {language === 'gu' ? 'ફંડ ઉમેર્યું (+):' : 'Add Fund (+):'}
                    </span>
                    <span className="font-bold">{formatUsd(depositUsd, true)}</span>
                  </div>
                )}

                {withdrawalUsd > 0 && (
                  <div className="flex items-center justify-between text-amber-800">
                    <span className="font-sans font-medium">
                      {language === 'gu' ? 'વિડ્રોઅલ (-):' : 'Withdrawal (-):'}
                    </span>
                    <span className="font-bold">-{formatUsd(withdrawalUsd)}</span>
                  </div>
                )}
              </div>

              {(row.hasHighRiskTrade || row.hasOvertrade || row.hasRiskyTrade) && (
                <div className="mt-2 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-semibold text-rose-700">
                  {row.hasHighRiskTrade || row.hasOvertrade
                    ? language === 'gu'
                      ? 'હાઈ-રિસ્ક / ઓવરટ્રેડ ચેતવણી'
                      : 'High-Risk / Overtrade Alert'
                    : language === 'gu'
                      ? 'રિસ્કી લોટ સાઇઝ ચેતવણી'
                      : 'Risky Lot Size Warning'}
                </div>
              )}

              <div className="mt-2 border-t border-slate-100 pt-1.5 text-[10px] font-medium text-indigo-600">
                {language === 'gu'
                  ? 'વિગત ખોલવા અથવા ટ્રેડ ઉમેરવા ક્લિક કરો'
                  : 'Click date to open / log trades'}
              </div>
            </div>,
            document.body
          );
        })()}

      {/* Day Detail Popup Modal */}
      {selectedDayDetails && (
        <ModalPortal
          onClose={() => setSelectedDayDateStr(null)}
          backdropClassName="animate-backdrop-fade bg-slate-900/55 backdrop-blur-xs"
          ariaLabel={selectedDayDetails.formattedHeader}
        >
          <div className="animate-modal-pop my-auto flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            {/* Sticky Modal Header */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 bg-white px-5 py-4 sm:px-6">
              <div className="min-w-0 flex-1">
                <h3 className="font-display truncate text-lg font-bold text-slate-900">
                  {selectedDayDetails.formattedHeader}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDayDateStr(null)}
                aria-label="Close day details"
                className="shrink-0 rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
              {/* 2x2 Summary Stat Tiles */}
              <div className="grid grid-cols-2 gap-3.5">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs font-medium text-slate-500">Balance</div>
                  <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-900">
                    {formatUsd(selectedDayDetails.closingBal)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                    {formatInr(selectedDayDetails.closingBal, usdToInrRate)}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs font-medium text-slate-500">Lot Size</div>
                  <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-900">
                    {selectedDayDetails.dayTrades.length > 0
                      ? formatLot(selectedDayDetails.totalLotTraded)
                      : '0'}
                  </div>
                  {selectedDayDetails.row && (
                    <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                      Allowed: {formatLot(selectedDayDetails.row.allowedLot)}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs font-medium text-slate-500">Profit</div>
                  <div
                    className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
                      selectedDayDetails.dayNetPnl > 0
                        ? 'text-emerald-600'
                        : selectedDayDetails.dayNetPnl < 0
                          ? 'text-rose-600'
                          : 'text-slate-900'
                    }`}
                  >
                    {formatUsd(selectedDayDetails.dayNetPnl)}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                    {formatInr(selectedDayDetails.dayNetPnl, usdToInrRate, true)}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs font-medium text-slate-500">Trades</div>
                  <div className="mt-1.5 font-mono text-xl font-bold tabular-nums text-slate-900">
                    {selectedDayDetails.dayTrades.length}
                  </div>
                  {selectedDayDetails.row?.isTradingDay && (
                    <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                      Target: {formatUsd(selectedDayDetails.row.targetProfit, true)}
                    </div>
                  )}
                </div>
              </div>

              {/* Add Fund & Withdrawal Breakdown for Selected Date */}
              {selectedDayDetails.dayCash.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                  <div className="text-xs font-semibold text-slate-700">
                    Add Fund &amp; Withdrawal ({selectedDayDetails.dateStr})
                  </div>
                  {selectedDayDetails.dayCash.map((tx) => (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2 font-medium text-slate-800">
                        {tx.type === 'deposit' ? (
                          <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-700" />
                        ) : (
                          <ArrowUpRight className="h-3.5 w-3.5 text-amber-700" />
                        )}
                        <span>{tx.type === 'deposit' ? copy.addFundLabel : copy.withdrawLabel}</span>
                        {tx.method && <span className="text-slate-500">· {tx.method}</span>}
                      </div>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          tx.type === 'deposit' ? 'text-emerald-700' : 'text-amber-800'
                        }`}
                      >
                        {tx.type === 'deposit'
                          ? formatUsd(tx.amountUsd, true)
                          : formatUsd(-tx.amountUsd)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Logged Trades List for Selected Date */}
              {selectedDayDetails.dayTrades.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                  <div className="text-xs font-semibold text-slate-700">
                    Logged Trades ({selectedDayDetails.dayTrades.length})
                  </div>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {selectedDayDetails.dayTrades.map((tr) => (
                      <div
                        key={tr.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">{tr.pair}</span>
                          <span
                            className={`font-mono text-[11px] font-semibold ${
                              tr.direction === 'BUY' ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {tr.direction}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-slate-500">
                            {formatLot(tr.lotSize)}L
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              tr.pnlUsd >= 0 ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {formatUsd(tr.pnlUsd, true)}
                          </span>
                          {onEditTrade && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDayDateStr(null);
                                onEditTrade(tr);
                              }}
                              aria-label={copy.editTrade}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-700"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Sticky Modal Footer Actions */}
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5 sm:px-6">
              {onNavigateFunds && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDayDateStr(null);
                    onNavigateFunds();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Wallet className="h-3.5 w-3.5 text-emerald-700" />
                  {copy.navFunds}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const target = selectedDayDetails.dateStr;
                  setSelectedDayDateStr(null);
                  onOpenLogTrade(target);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                {copy.logTrade}
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
