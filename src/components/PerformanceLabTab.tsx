import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  Calendar,
  Clock,
  Compass,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  BrokerAccount,
  CashTransaction,
  Language,
  LotRuleTier,
  TradeEntry,
} from '../types';
import {
  computeCurrentBalance,
  evaluateAccountLossLimits,
  formatInr,
  formatLot,
  formatUsd,
  getLocalDateStr,
  parseLocalDateStr,
  resolveAllowedLot,
  round2,
} from '../utils/tradingMath';
import { OverviewAnalyticsCharts } from './OverviewAnalyticsCharts';

interface PerformanceLabTabProps {
  account: BrokerAccount;
  trades: TradeEntry[];
  cashTransactions?: CashTransaction[];
  lotRules: LotRuleTier[];
  lotStepAmount: number;
  lotStepIncrement: number;
  usdToInrRate: number;
  language: Language;
  onOpenLogTrade: (date?: string) => void;
}

type SessionKey = 'asian' | 'london' | 'overlap' | 'newyork' | 'unscheduled';

interface InstrumentSpec {
  label: string;
  type: string;
  pipSize: number;
  pipValuePerLotUsd: number;
  contractSize: number;
  defaultEntry: number;
  defaultSl: number;
}

const INSTRUMENT_SPECS: Record<string, InstrumentSpec> = {
  XAUUSD: {
    label: 'XAUUSD',
    type: 'Commodity',
    pipSize: 0.01,
    pipValuePerLotUsd: 1, // $1 per 0.01 move on 1.00 lot (100 oz)
    contractSize: 100,
    defaultEntry: 2650.0,
    defaultSl: 2640.0,
  },
  EURUSD: {
    label: 'EURUSD',
    type: 'Forex Major',
    pipSize: 0.0001,
    pipValuePerLotUsd: 10,
    contractSize: 100000,
    defaultEntry: 1.085,
    defaultSl: 1.082,
  },
  GBPUSD: {
    label: 'GBPUSD',
    type: 'Forex Major',
    pipSize: 0.0001,
    pipValuePerLotUsd: 10,
    contractSize: 100000,
    defaultEntry: 1.265,
    defaultSl: 1.261,
  },
  USDJPY: {
    label: 'USDJPY',
    type: 'Forex Major',
    pipSize: 0.01,
    pipValuePerLotUsd: 6.7,
    contractSize: 100000,
    defaultEntry: 152.5,
    defaultSl: 152.0,
  },
  XAGUSD: {
    label: 'XAGUSD',
    type: 'Commodity',
    pipSize: 0.01,
    pipValuePerLotUsd: 50,
    contractSize: 5000,
    defaultEntry: 31.2,
    defaultSl: 30.8,
  },
  BTCUSD: {
    label: 'BTCUSD',
    type: 'Crypto',
    pipSize: 1,
    pipValuePerLotUsd: 1,
    contractSize: 1,
    defaultEntry: 92000,
    defaultSl: 91200,
  },
  US30: {
    label: 'US30',
    type: 'Index',
    pipSize: 1,
    pipValuePerLotUsd: 1,
    contractSize: 1,
    defaultEntry: 43500,
    defaultSl: 43350,
  },
  NAS100: {
    label: 'NAS100',
    type: 'Index',
    pipSize: 1,
    pipValuePerLotUsd: 1,
    contractSize: 1,
    defaultEntry: 20800,
    defaultSl: 20700,
  },
};

function parseStartHour(tradeTime?: string): number | null {
  const raw = String(tradeTime || '').trim();
  if (!raw) return null;
  const match = raw.match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const h = parseInt(match[1], 10);
  if (h < 0 || h > 23) return null;
  return h;
}

function classifySession(tradeTime?: string): SessionKey {
  const hour = parseStartHour(tradeTime);
  if (hour === null) return 'unscheduled';
  if (hour >= 0 && hour < 8) return 'asian';
  if (hour >= 8 && hour < 13) return 'london';
  if (hour >= 13 && hour < 17) return 'overlap';
  return 'newyork';
}

const SESSION_META: Record<SessionKey, { title: string; hours: string }> = {
  asian: { title: 'Asian / Tokyo', hours: '00:00 – 07:59' },
  london: { title: 'London Open', hours: '08:00 – 12:59' },
  overlap: { title: 'London + NY Overlap', hours: '13:00 – 16:59' },
  newyork: { title: 'New York / Late', hours: '17:00 – 23:59' },
  unscheduled: { title: 'Unrecorded Time', hours: 'Time not logged' },
};

export const PerformanceLabTab: React.FC<PerformanceLabTabProps> = ({
  account,
  trades,
  cashTransactions = [],
  lotRules,
  lotStepAmount,
  lotStepIncrement,
  usdToInrRate,
  language,
  onOpenLogTrade,
}) => {
  const todayStr = getLocalDateStr();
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

  const lotInfo = useMemo(
    () => resolveAllowedLot(currentBalance, lotRules, lotStepAmount, lotStepIncrement),
    [currentBalance, lotRules, lotStepAmount, lotStepIncrement]
  );

  const lossEval = useMemo(
    () => evaluateAccountLossLimits(account, accountTrades, todayStr, accountCash),
    [account, accountTrades, todayStr, accountCash]
  );

  // ==================== 1. HISTORICAL PROFIT PROJECTION TOOL (30-DAY) ====================
  const historicalBaseline = useMemo(() => {
    const totalCount = accountTrades.length;
    const wins = accountTrades.filter((tr) => tr.pnlUsd > 0);
    const losses = accountTrades.filter((tr) => tr.pnlUsd < 0);
    const totalDays = new Set(accountTrades.map((tr) => tr.tradeDate)).size;

    const rawWinRate = totalCount > 0 ? round2((wins.length / totalCount) * 100) : 60;
    const avgWinUsd =
      wins.length > 0 ? round2(wins.reduce((s, tr) => s + tr.pnlUsd, 0) / wins.length) : 20;
    const avgLossUsd =
      losses.length > 0
        ? round2(Math.abs(losses.reduce((s, tr) => s + tr.pnlUsd, 0)) / losses.length)
        : 12;
    const avgNetPerTradeUsd =
      totalCount > 0 ? round2(accountTrades.reduce((s, tr) => s + tr.pnlUsd, 0) / totalCount) : 10;
    const tradesPerDay = totalDays > 0 ? round2(Math.max(1, totalCount / totalDays)) : 2;

    return {
      totalCount,
      winRate: rawWinRate,
      avgWinUsd,
      avgLossUsd,
      avgNetPerTradeUsd,
      tradesPerDay,
      hasHistory: totalCount > 0,
    };
  }, [accountTrades]);

  const [projWinRate, setProjWinRate] = useState<string>(String(historicalBaseline.winRate));
  const [projAvgWin, setProjAvgWin] = useState<string>(String(historicalBaseline.avgWinUsd));
  const [projAvgLoss, setProjAvgLoss] = useState<string>(String(historicalBaseline.avgLossUsd));
  const [projTradesPerDay, setProjTradesPerDay] = useState<string>(
    String(historicalBaseline.tradesPerDay)
  );
  const [projDays, setProjDays] = useState<number>(30);
  const [projCompounding, setProjCompounding] = useState<boolean>(true);
  const [hoveredProjDay, setHoveredProjDay] = useState<number | null>(null);

  useEffect(() => {
    setProjWinRate(String(historicalBaseline.winRate));
    setProjAvgWin(String(historicalBaseline.avgWinUsd));
    setProjAvgLoss(String(historicalBaseline.avgLossUsd));
    setProjTradesPerDay(String(historicalBaseline.tradesPerDay));
  }, [
    account.id,
    historicalBaseline.winRate,
    historicalBaseline.avgWinUsd,
    historicalBaseline.avgLossUsd,
    historicalBaseline.tradesPerDay,
  ]);

  const resetProjectionToHistory = () => {
    setProjWinRate(String(historicalBaseline.winRate));
    setProjAvgWin(String(historicalBaseline.avgWinUsd));
    setProjAvgLoss(String(historicalBaseline.avgLossUsd));
    setProjTradesPerDay(String(historicalBaseline.tradesPerDay));
    setProjDays(30);
  };

  const projectionData = useMemo(() => {
    const startBal = Math.max(10, currentBalance);
    const wr = Math.min(99, Math.max(1, parseFloat(projWinRate) || 0)) / 100;
    const avgW = Math.max(0.01, parseFloat(projAvgWin) || 0);
    const avgL = Math.max(0, parseFloat(projAvgLoss) || 0);
    const tpd = Math.min(20, Math.max(0.25, parseFloat(projTradesPerDay) || 1));

    const expectancyPerTrade = round2(wr * avgW - (1 - wr) * avgL);
    const expectedDailyUsd = round2(expectancyPerTrade * tpd);
    const baseDailyReturnPct = startBal > 0 ? expectedDailyUsd / startBal : 0;

    // Conservative (-20% edge buffer) & Optimistic (+20% edge upside)
    const conservativeDailyPct =
      baseDailyReturnPct >= 0 ? baseDailyReturnPct * 0.72 : baseDailyReturnPct * 1.25;
    const optimisticDailyPct =
      baseDailyReturnPct >= 0 ? baseDailyReturnPct * 1.28 : Math.max(0.002, baseDailyReturnPct + 0.005);

    const points: {
      day: number;
      expectedBal: number;
      optimisticBal: number;
      conservativeBal: number;
      expectedProfit: number;
    }[] = [
      {
        day: 0,
        expectedBal: startBal,
        optimisticBal: startBal,
        conservativeBal: startBal,
        expectedProfit: 0,
      },
    ];

    let expBal = startBal;
    let optBal = startBal;
    let conBal = startBal;

    for (let d = 1; d <= projDays; d++) {
      if (projCompounding) {
        expBal = Math.max(0, round2(expBal * (1 + baseDailyReturnPct)));
        optBal = Math.max(0, round2(optBal * (1 + optimisticDailyPct)));
        conBal = Math.max(0, round2(conBal * (1 + conservativeDailyPct)));
      } else {
        expBal = Math.max(0, round2(startBal + expectedDailyUsd * d));
        optBal = Math.max(0, round2(startBal + startBal * optimisticDailyPct * d));
        conBal = Math.max(0, round2(startBal + startBal * conservativeDailyPct * d));
      }
      points.push({
        day: d,
        expectedBal: expBal,
        optimisticBal: optBal,
        conservativeBal: conBal,
        expectedProfit: round2(expBal - startBal),
      });
    }

    const finalPt = points[points.length - 1];
    const breakEvenWr = avgW + avgL > 0 ? round2((avgL / (avgW + avgL)) * 100) : 50;
    const roiPct = startBal > 0 ? round2((finalPt.expectedProfit / startBal) * 100) : 0;

    // SVG Geometry
    const W = 680;
    const H = 220;
    const padL = 62;
    const padR = 18;
    const padT = 18;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const allVals = points.flatMap((p) => [p.expectedBal, p.optimisticBal, p.conservativeBal]);
    const minVal = Math.min(...allVals);
    const maxVal = Math.max(...allVals);
    const span = Math.max(10, maxVal - minVal);
    const yMin = round2(Math.max(0, minVal - span * 0.1));
    const yMax = round2(maxVal + span * 0.12);
    const ySpan = Math.max(10, yMax - yMin);

    const toX = (day: number) => padL + (day / Math.max(1, projDays)) * plotW;
    const toY = (val: number) => padT + ((yMax - val) / ySpan) * plotH;

    const mapped = points.map((p) => ({
      ...p,
      x: toX(p.day),
      yExp: toY(p.expectedBal),
      yOpt: toY(p.optimisticBal),
      yCon: toY(p.conservativeBal),
    }));

    const expPath = mapped
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yExp.toFixed(1)}`)
      .join(' ');
    const optPath = mapped
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yOpt.toFixed(1)}`)
      .join(' ');
    const conPath = mapped
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.yCon.toFixed(1)}`)
      .join(' ');

    const areaPath =
      mapped.length > 1
        ? `${expPath} L ${mapped[mapped.length - 1].x.toFixed(1)} ${(H - padB).toFixed(1)} L ${mapped[0].x.toFixed(1)} ${(H - padB).toFixed(1)} Z`
        : '';

    const yTicks = [yMax, round2((yMax + yMin) / 2), yMin];

    return {
      startBal,
      expectancyPerTrade,
      expectedDailyUsd,
      finalBal: finalPt.expectedBal,
      finalProfit: finalPt.expectedProfit,
      optFinalBal: finalPt.optimisticBal,
      conFinalBal: finalPt.conservativeBal,
      roiPct,
      breakEvenWr,
      mapped,
      expPath,
      optPath,
      conPath,
      areaPath,
      yTicks,
      W,
      H,
      padL,
      padR,
      padT,
      padB,
      toY,
    };
  }, [
    currentBalance,
    projWinRate,
    projAvgWin,
    projAvgLoss,
    projTradesPerDay,
    projDays,
    projCompounding,
  ]);

  const activeProjPt =
    hoveredProjDay !== null && projectionData.mapped[hoveredProjDay]
      ? projectionData.mapped[hoveredProjDay]
      : null;

  // ==================== 2. POSITION CALCULATOR (SCREENSHOT-FAITHFUL) ====================
  const [calcPair, setCalcPair] = useState<string>('XAUUSD');
  const [calcDirection, setCalcDirection] = useState<'LONG' | 'SHORT'>('LONG');
  const [calcBalanceInput, setCalcBalanceInput] = useState<string>(
    String(Math.max(100, Math.round(currentBalance)))
  );
  const [calcRiskPctInput, setCalcRiskPctInput] = useState<string>('3');
  const [calcLeverageInput, setCalcLeverageInput] = useState<string>(() => {
    const lev = String(account.leverage || '1:100');
    const parsed = lev.split(':')[1] || '100';
    return parsed;
  });
  const [calcEntryInput, setCalcEntryInput] = useState<string>('2650.00');
  const [slMode, setSlMode] = useState<'price' | 'pips'>('price');
  const [slInput, setSlInput] = useState<string>('2640.00');
  const [tpMode, setTpMode] = useState<'price' | 'pips' | 'rr'>('rr');
  const [tpInput, setTpInput] = useState<string>('2');

  const handleInstrumentChange = (nextPair: string) => {
    setCalcPair(nextPair);
    const spec = INSTRUMENT_SPECS[nextPair] || INSTRUMENT_SPECS.XAUUSD;
    setCalcEntryInput(String(spec.defaultEntry));
    if (slMode === 'price') {
      setSlInput(
        calcDirection === 'LONG'
          ? String(spec.defaultSl)
          : String(round2(spec.defaultEntry + (spec.defaultEntry - spec.defaultSl)))
      );
    } else {
      const defaultPips = Math.round(Math.abs(spec.defaultEntry - spec.defaultSl) / spec.pipSize);
      setSlInput(String(defaultPips));
    }
  };

  const positionCalcResult = useMemo(() => {
    const spec = INSTRUMENT_SPECS[calcPair] || INSTRUMENT_SPECS.XAUUSD;
    const balance = Math.max(1, parseFloat(calcBalanceInput) || 5000);
    const riskPct = Math.min(50, Math.max(0.05, parseFloat(calcRiskPctInput) || 1));
    const leverage = Math.max(1, parseFloat(calcLeverageInput) || 100);
    const entry = Math.max(0.0001, parseFloat(calcEntryInput) || spec.defaultEntry);

    let slPrice = entry;
    let slPips = 0;

    if (slMode === 'price') {
      slPrice = Math.max(0, parseFloat(slInput) || 0);
      const priceDiff = Math.abs(entry - slPrice);
      slPips = priceDiff / spec.pipSize;
    } else {
      slPips = Math.max(0.1, parseFloat(slInput) || 100);
      const priceDiff = slPips * spec.pipSize;
      slPrice = calcDirection === 'LONG' ? entry - priceDiff : entry + priceDiff;
    }

    const safeSlPips = Math.max(1, slPips);
    const riskUsd = round2((balance * riskPct) / 100);
    const rawLot = riskUsd / (safeSlPips * spec.pipValuePerLotUsd);
    const recommendedLot = Math.max(0.01, Math.floor(rawLot * 100) / 100);

    // Take Profit computation
    const tpRaw = parseFloat(tpInput);
    let tpPrice: number | null = null;
    let tpPips = 0;
    let rrRatio = 0;

    if (Number.isFinite(tpRaw) && tpRaw > 0) {
      if (tpMode === 'rr') {
        rrRatio = tpRaw;
        tpPips = safeSlPips * rrRatio;
        const tpPriceDist = tpPips * spec.pipSize;
        tpPrice = calcDirection === 'LONG' ? entry + tpPriceDist : entry - tpPriceDist;
      } else if (tpMode === 'pips') {
        tpPips = tpRaw;
        const tpPriceDist = tpPips * spec.pipSize;
        tpPrice = calcDirection === 'LONG' ? entry + tpPriceDist : entry - tpPriceDist;
        rrRatio = safeSlPips > 0 ? round2(tpPips / safeSlPips) : 0;
      } else {
        tpPrice = tpRaw;
        tpPips = Math.abs(tpPrice - entry) / spec.pipSize;
        rrRatio = safeSlPips > 0 ? round2(tpPips / safeSlPips) : 0;
      }
    }

    const potentialProfitUsd = tpPips > 0 ? round2(recommendedLot * tpPips * spec.pipValuePerLotUsd) : 0;
    const notionalUsd = recommendedLot * spec.contractSize * entry;
    const marginRequiredUsd = round2(notionalUsd / leverage);

    const exceedsRule = recommendedLot > lotInfo.allowedLot;
    const exceedsDailyRemaining = riskUsd > lossEval.dailyRemainingSafeUsd;

    return {
      spec,
      balance,
      riskPct,
      leverage,
      entry,
      slPrice,
      slPips: round2(safeSlPips),
      tpPrice,
      tpPips: round2(tpPips),
      rrRatio: round2(rrRatio),
      riskUsd,
      potentialProfitUsd,
      recommendedLot,
      units: Math.round(recommendedLot * spec.contractSize),
      marginRequiredUsd,
      exceedsRule,
      exceedsDailyRemaining,
    };
  }, [
    calcPair,
    calcDirection,
    calcBalanceInput,
    calcRiskPctInput,
    calcLeverageInput,
    calcEntryInput,
    slMode,
    slInput,
    tpMode,
    tpInput,
    lotInfo.allowedLot,
    lossEval.dailyRemainingSafeUsd,
  ]);

  // ==================== 3. SESSION, DIRECTIONAL & WEEKDAY ANALYTICS ====================
  const sessionStats = useMemo(() => {
    const keys: SessionKey[] = ['asian', 'london', 'overlap', 'newyork', 'unscheduled'];
    const map = new Map<
      SessionKey,
      { key: SessionKey; count: number; wins: number; pnlUsd: number; lots: number }
    >();
    keys.forEach((k) => map.set(k, { key: k, count: 0, wins: 0, pnlUsd: 0, lots: 0 }));

    for (const tr of accountTrades) {
      const k = classifySession(tr.tradeTime);
      const cur = map.get(k)!;
      cur.count += 1;
      if (tr.pnlUsd > 0) cur.wins += 1;
      cur.pnlUsd = round2(cur.pnlUsd + tr.pnlUsd);
      cur.lots = round2(cur.lots + (tr.lotSize || 0));
    }

    return keys
      .map((k) => {
        const s = map.get(k)!;
        const winRate = s.count > 0 ? round2((s.wins / s.count) * 100) : 0;
        return {
          ...s,
          title: SESSION_META[k].title,
          hours: SESSION_META[k].hours,
          winRate,
        };
      })
      .filter((s) => s.count > 0 || s.key !== 'unscheduled');
  }, [accountTrades]);

  const directionEdge = useMemo(() => {
    const computeSide = (side: 'BUY' | 'SELL') => {
      const list = accountTrades.filter((tr) => tr.direction === side);
      const wins = list.filter((tr) => tr.pnlUsd > 0);
      const losses = list.filter((tr) => tr.pnlUsd < 0);
      const netPnl = round2(list.reduce((s, tr) => s + tr.pnlUsd, 0));
      const winRate = list.length > 0 ? round2((wins.length / list.length) * 100) : 0;
      const expectancy = list.length > 0 ? round2(netPnl / list.length) : 0;
      return {
        side,
        count: list.length,
        wins: wins.length,
        losses: losses.length,
        netPnl,
        winRate,
        expectancy,
      };
    };

    const totalNet = round2(accountTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
    const overallExpectancy =
      accountTrades.length > 0 ? round2(totalNet / accountTrades.length) : 0;
    return {
      buy: computeSide('BUY'),
      sell: computeSide('SELL'),
      overallExpectancy,
    };
  }, [accountTrades]);

  const weekdayStats = useMemo(() => {
    const names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const map = names.map((label, idx) => ({
      label,
      jsDay: idx === 6 ? 0 : idx + 1,
      count: 0,
      wins: 0,
      pnlUsd: 0,
    }));

    for (const tr of accountTrades) {
      const jsDay = parseLocalDateStr(tr.tradeDate).getDay();
      const target = map.find((m) => m.jsDay === jsDay);
      if (target) {
        target.count += 1;
        if (tr.pnlUsd > 0) target.wins += 1;
        target.pnlUsd = round2(target.pnlUsd + tr.pnlUsd);
      }
    }

    const maxAbs = Math.max(10, ...map.map((m) => Math.abs(m.pnlUsd)));
    return map.map((m) => ({
      ...m,
      winRate: m.count > 0 ? round2((m.wins / m.count) * 100) : 0,
      barPct: m.count > 0 ? Math.max(10, Math.round((Math.abs(m.pnlUsd) / maxAbs) * 100)) : 0,
    }));
  }, [accountTrades]);

  return (
    <div className="space-y-6">
      {/* Lab Top Context Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white px-6 py-4">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            {language === 'gu'
              ? 'પરફોર્મન્સ લેબ, 30-દિવસ પ્રોજેક્શન & પોઝિશન કેલ્ક્યુલેટર'
              : 'Performance Lab · Profit Projection & Position Calculator'}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {language === 'gu'
              ? 'તમારા પાછલા Win Rate અને Avg Gain પરથી 30 દિવસની ગ્રોથ ગણતરી અને પરફેક્ટ રિસ્ક લોટ કેલ્ક્યુલેટર.'
              : 'Estimate 30-day growth from your historical win rate & average gain, size positions precisely, and audit session edge.'}
          </p>
        </div>
        <div className="flex items-center gap-4 font-mono text-xs tabular-nums">
          <div className="text-right">
            <div className="text-[11px] text-slate-500">Hist. Expectancy</div>
            <div
              className={`font-bold ${
                directionEdge.overallExpectancy >= 0 ? 'text-emerald-700' : 'text-rose-600'
              }`}
            >
              {formatUsd(directionEdge.overallExpectancy, true)}/trade
            </div>
          </div>
          <span aria-hidden="true" className="text-slate-300">|</span>
          <div className="text-right">
            <div className="text-[11px] text-slate-500">Allowed Lot</div>
            <div className="font-bold text-amber-700">{formatLot(lotInfo.allowedLot)}</div>
          </div>
        </div>
      </div>

      {/* ==================== 1. 30-DAY PROFIT PROJECTION TOOL ==================== */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-emerald-600" />
              <h3 className="font-display text-lg font-bold text-slate-900">
                Profit Projection (Next {projDays} Days)
              </h3>
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                {historicalBaseline.hasHistory
                  ? `From ${historicalBaseline.totalCount} Historical Trades`
                  : 'Baseline Preset'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {language === 'gu'
                ? 'તમારા ઇતિહાસના Win Rate અને Avg Profit/Loss ના આધારે આગામી 30 દિવસનું અંદાજિત બેલેન્સ.'
                : 'Uses your historical average win rate, win/loss size, and trade frequency to project equity growth.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={resetProjectionToHistory}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Sync Historical Stats
            </button>
            <div className="flex items-center rounded-lg bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setProjCompounding(true)}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  projCompounding ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Compounding
              </button>
              <button
                type="button"
                onClick={() => setProjCompounding(false)}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  !projCompounding ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Fixed Size
              </button>
            </div>
          </div>
        </div>

        {/* Inputs Row */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Win Rate (%)
            </label>
            <input
              type="number"
              step="0.5"
              min="1"
              max="99"
              value={projWinRate}
              onChange={(e) => setProjWinRate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold tabular-nums text-slate-900 focus:border-[#0f2d5c] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Avg Win ($)
            </label>
            <input
              type="number"
              step="0.5"
              min="0.1"
              value={projAvgWin}
              onChange={(e) => setProjAvgWin(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold tabular-nums text-emerald-700 focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Avg Loss ($)
            </label>
            <input
              type="number"
              step="0.5"
              min="0"
              value={projAvgLoss}
              onChange={(e) => setProjAvgLoss(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold tabular-nums text-rose-600 focus:border-rose-600 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Trades / Day
            </label>
            <input
              type="number"
              step="0.5"
              min="0.25"
              max="20"
              value={projTradesPerDay}
              onChange={(e) => setProjTradesPerDay(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold tabular-nums text-slate-900 focus:border-[#0f2d5c] focus:outline-none"
            />
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Horizon
            </label>
            <select
              value={projDays}
              onChange={(e) => setProjDays(parseInt(e.target.value, 10) || 30)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold text-slate-900 focus:border-[#0f2d5c] focus:outline-none"
            >
              <option value={14}>14 Days</option>
              <option value={30}>30 Days</option>
              <option value={60}>60 Days</option>
              <option value={90}>90 Days</option>
            </select>
          </div>
        </div>

        {/* 4 Summary Metrics */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 font-mono tabular-nums">
            <div className="text-[11px] font-medium text-slate-500">
              Projected {projDays}D Balance
            </div>
            <div className="mt-1 text-xl font-bold text-slate-900">
              {formatUsd(projectionData.finalBal)}
            </div>
            <div className="text-[11px] text-slate-500">
              {formatInr(projectionData.finalBal, usdToInrRate)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 font-mono tabular-nums">
            <div className="text-[11px] font-medium text-slate-500">Est. {projDays}D Net Growth</div>
            <div
              className={`mt-1 text-xl font-bold ${
                projectionData.finalProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {formatUsd(projectionData.finalProfit, true)} ({projectionData.roiPct >= 0 ? '+' : ''}
              {projectionData.roiPct}%)
            </div>
            <div className="text-[11px] text-slate-500">
              {formatInr(projectionData.finalProfit, usdToInrRate, true)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 font-mono tabular-nums">
            <div className="text-[11px] font-medium text-slate-500">Expectancy / Trade</div>
            <div
              className={`mt-1 text-xl font-bold ${
                projectionData.expectancyPerTrade >= 0 ? 'text-emerald-600' : 'text-rose-600'
              }`}
            >
              {formatUsd(projectionData.expectancyPerTrade, true)}
            </div>
            <div className="text-[11px] text-slate-500">
              Daily avg: {formatUsd(projectionData.expectedDailyUsd, true)}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 font-mono tabular-nums">
            <div className="text-[11px] font-medium text-slate-500">Break-Even Win Rate</div>
            <div className="mt-1 text-xl font-bold text-slate-900">
              {projectionData.breakEvenWr.toFixed(1)}%
            </div>
            <div className="text-[11px] text-slate-500">
              Range: {formatUsd(projectionData.conFinalBal)} – {formatUsd(projectionData.optFinalBal)}
            </div>
          </div>
        </div>

        {/* Interactive SVG Projection Curve */}
        <div className="relative rounded-xl border border-slate-200 bg-slate-50/40 p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700">
              Projected Equity Curve ({formatUsd(projectionData.startBal)} →{' '}
              {formatUsd(projectionData.finalBal)})
            </span>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-3 bg-[#0f2d5c]" /> Expected
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-3 border-t-2 border-dashed border-emerald-500" /> Optimistic
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-3 border-t-2 border-dashed border-amber-500" /> Conservative
              </span>
            </div>
          </div>

          <svg
            viewBox={`0 0 ${projectionData.W} ${projectionData.H}`}
            className="h-52 w-full overflow-visible select-none"
            role="img"
            aria-label="30-day profit projection chart"
          >
            <defs>
              <linearGradient id="projAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0f2d5c" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#0f2d5c" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {projectionData.yTicks.map((tick, idx) => {
              const y = projectionData.toY(tick);
              return (
                <g key={`py-${idx}`}>
                  <line
                    x1={projectionData.padL}
                    y1={y}
                    x2={projectionData.W - projectionData.padR}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={projectionData.padL - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-500 font-mono text-[10px]"
                  >
                    ${Math.round(tick).toLocaleString('en-US')}
                  </text>
                </g>
              );
            })}

            {projectionData.areaPath && (
              <path d={projectionData.areaPath} fill="url(#projAreaGrad)" />
            )}
            <path
              d={projectionData.optPath}
              fill="none"
              stroke="#10b981"
              strokeWidth="1.6"
              strokeDasharray="4 4"
            />
            <path
              d={projectionData.conPath}
              fill="none"
              stroke="#f59e0b"
              strokeWidth="1.6"
              strokeDasharray="4 4"
            />
            <path
              d={projectionData.expPath}
              fill="none"
              stroke="#0f2d5c"
              strokeWidth="2.5"
              strokeLinecap="round"
            />

            {projectionData.mapped.map((pt) => {
              const showLabel =
                pt.day === 0 ||
                pt.day === projDays ||
                pt.day % Math.max(5, Math.round(projDays / 6)) === 0;
              return (
                <g
                  key={pt.day}
                  onMouseEnter={() => setHoveredProjDay(pt.day)}
                  onMouseLeave={() => setHoveredProjDay(null)}
                  onClick={() => setHoveredProjDay((prev) => (prev === pt.day ? null : pt.day))}
                  className="cursor-pointer"
                >
                  <rect
                    x={pt.x - 8}
                    y={projectionData.padT}
                    width={16}
                    height={projectionData.H - projectionData.padT - projectionData.padB}
                    fill="transparent"
                  />
                  {(hoveredProjDay === pt.day || pt.day === projDays || pt.day === 0) && (
                    <circle
                      cx={pt.x}
                      cy={pt.yExp}
                      r={hoveredProjDay === pt.day ? 5 : 3.5}
                      fill="#0f2d5c"
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    />
                  )}
                  {showLabel && (
                    <text
                      x={pt.x}
                      y={projectionData.H - 8}
                      textAnchor="middle"
                      className="fill-slate-500 font-mono text-[10px]"
                    >
                      D{pt.day}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {activeProjPt && (
            <div className="absolute right-4 top-10 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 font-mono text-[11px] tabular-nums shadow-md">
              <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
                <span>Day {activeProjPt.day} Projection</span>
                <button
                  type="button"
                  onClick={() => setHoveredProjDay(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <div className="font-semibold text-[#0f2d5c]">
                Expected: {formatUsd(activeProjPt.expectedBal)} ({formatUsd(activeProjPt.expectedProfit, true)})
              </div>
              <div className="text-emerald-700">Optimistic: {formatUsd(activeProjPt.optimisticBal)}</div>
              <div className="text-amber-700">Conservative: {formatUsd(activeProjPt.conservativeBal)}</div>
            </div>
          )}
        </div>
      </section>

      {/* ==================== 2. POSITION CALCULATOR (MATCHING SCREENSHOT) ==================== */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left 7 Cols: Exact Screenshot Controls */}
          <div className="space-y-5 lg:col-span-7">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <Calculator className="h-5 w-5 text-[#0f2d5c]" />
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    Position Calculator
                  </h3>
                  <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                    Beta
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Calculate your optimal position size based on risk parameters
                </p>
              </div>
            </div>

            {/* INSTRUMENT */}
            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Instrument
              </label>
              <select
                value={calcPair}
                onChange={(e) => handleInstrumentChange(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-sm font-semibold text-slate-900 focus:border-[#0f2d5c] focus:outline-none"
              >
                {Object.entries(INSTRUMENT_SPECS).map(([sym, spec]) => (
                  <option key={sym} value={sym}>
                    {spec.label}
                  </option>
                ))}
              </select>
              <div className="mt-1.5 flex items-center gap-4 text-xs text-slate-500">
                <span>
                  Pip: <strong className="font-mono text-slate-800">{positionCalcResult.spec.pipSize}</strong>
                </span>
                <span>
                  Type: <strong className="text-slate-800">{positionCalcResult.spec.type}</strong>
                </span>
              </div>
            </div>

            {/* DIRECTION */}
            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Direction
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setCalcDirection('LONG')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-sm font-semibold transition-colors ${
                    calcDirection === 'LONG'
                      ? 'border-emerald-500 bg-emerald-50/70 text-emerald-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <ArrowUpRight className="h-4 w-4" />
                  Long
                </button>
                <button
                  type="button"
                  onClick={() => setCalcDirection('SHORT')}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-sm font-semibold transition-colors ${
                    calcDirection === 'SHORT'
                      ? 'border-rose-500 bg-rose-50/70 text-rose-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <ArrowDownRight className="h-4 w-4" />
                  Short
                </button>
              </div>
            </div>

            {/* BALANCE + RISK % */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Balance
                </label>
                <div className="relative flex items-center">
                  <span className="pointer-events-none absolute left-3.5 font-mono text-sm text-slate-400">
                    $
                  </span>
                  <input
                    type="number"
                    min="1"
                    step="50"
                    value={calcBalanceInput}
                    onChange={(e) => setCalcBalanceInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-8 pr-3 font-mono text-sm font-semibold tabular-nums text-slate-900 focus:border-[#0f2d5c] focus:outline-none"
                  />
                </div>
                <div className="mt-2">
                  <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Quick Balance
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCalcBalanceInput(String(round2(currentBalance)))}
                      className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                    >
                      Live ({formatUsd(currentBalance)})
                    </button>
                    {[
                      { label: '$5k', val: '5000' },
                      { label: '$10k', val: '10000' },
                      { label: '$25k', val: '25000' },
                      { label: '$50k', val: '50000' },
                    ].map((b) => (
                      <button
                        key={b.label}
                        type="button"
                        onClick={() => setCalcBalanceInput(b.val)}
                        className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold ${
                          calcBalanceInput === b.val
                            ? 'border-[#0f2d5c] bg-[#0f2d5c]/10 text-[#0f2d5c]'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Risk %
                </label>
                <div className="relative flex items-center">
                  <input
                    type="number"
                    min="0.1"
                    max="25"
                    step="0.1"
                    value={calcRiskPctInput}
                    onChange={(e) => setCalcRiskPctInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-3.5 pr-8 font-mono text-sm font-semibold tabular-nums text-slate-900 focus:border-[#0f2d5c] focus:outline-none"
                  />
                  <span className="pointer-events-none absolute right-3.5 font-mono text-sm text-slate-400">
                    %
                  </span>
                </div>
                <div className="mt-2">
                  <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Risk Level
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {['0.5', '1', '2', '3'].map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setCalcRiskPctInput(r)}
                        className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold ${
                          calcRiskPctInput === r
                            ? 'border-[#0f2d5c] bg-[#0f2d5c]/10 text-[#0f2d5c]'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {r}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* LEVERAGE */}
            <div>
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Leverage
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex w-28 items-center">
                  <span className="pointer-events-none absolute left-3 font-mono text-xs text-slate-400">
                    1:
                  </span>
                  <input
                    type="number"
                    min="1"
                    max="2000"
                    value={calcLeverageInput}
                    onChange={(e) => setCalcLeverageInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-7 pr-2 font-mono text-sm font-semibold tabular-nums text-slate-900 focus:border-[#0f2d5c] focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {['2', '5', '10', '20', '30', '50', '100', '500'].map((lev) => (
                    <button
                      key={lev}
                      type="button"
                      onClick={() => setCalcLeverageInput(lev)}
                      className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold ${
                        calcLeverageInput === lev
                          ? 'border-[#0f2d5c] bg-[#0f2d5c]/10 text-[#0f2d5c]'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      1:{lev}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* ENTRY / STOP LOSS / TAKE PROFIT CONTAINER */}
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Entry
                </label>
                <input
                  type="number"
                  step="any"
                  value={calcEntryInput}
                  onChange={(e) => setCalcEntryInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-mono text-sm font-semibold tabular-nums text-slate-900 focus:border-[#0f2d5c] focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-rose-600">
                    Stop Loss
                  </label>
                  <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
                    {(['price', 'pips'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          if (m === slMode) return;
                          setSlMode(m);
                          if (m === 'pips') {
                            setSlInput(String(positionCalcResult.slPips));
                          } else {
                            setSlInput(String(round2(positionCalcResult.slPrice)));
                          }
                        }}
                        className={`rounded-md px-2 py-0.5 font-semibold capitalize ${
                          slMode === m ? 'bg-slate-900 text-white' : 'text-slate-600'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="number"
                  step="any"
                  value={slInput}
                  onChange={(e) => setSlInput(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-mono text-sm font-semibold tabular-nums text-slate-900 focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                      Take Profit
                    </label>
                    <span className="text-[11px] text-slate-400">(optional)</span>
                  </div>
                  <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-[11px]">
                    {(
                      [
                        { id: 'price', label: 'Price' },
                        { id: 'pips', label: 'Pips' },
                        { id: 'rr', label: 'R:R' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          if (m.id === tpMode) return;
                          setTpMode(m.id);
                          if (m.id === 'rr') {
                            setTpInput(String(positionCalcResult.rrRatio || 2));
                          } else if (m.id === 'pips') {
                            setTpInput(String(positionCalcResult.tpPips || positionCalcResult.slPips * 2));
                          } else {
                            setTpInput(
                              String(
                                round2(
                                  positionCalcResult.tpPrice ??
                                    positionCalcResult.entry + positionCalcResult.slPips * 2 * positionCalcResult.spec.pipSize
                                )
                              )
                            );
                          }
                        }}
                        className={`rounded-md px-2 py-0.5 font-semibold ${
                          tpMode === m.id ? 'bg-slate-900 text-white' : 'text-slate-600'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="relative flex items-center">
                  <input
                    type="number"
                    step="any"
                    value={tpInput}
                    onChange={(e) => setTpInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 pr-10 font-mono text-sm font-semibold tabular-nums text-slate-900 focus:border-emerald-600 focus:outline-none"
                  />
                  {tpMode === 'rr' && (
                    <span className="pointer-events-none absolute right-3.5 font-mono text-xs text-slate-400">
                      :1
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Right 5 Cols: Live Output Panel */}
          <div className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-6 lg:col-span-5">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Calculated Position
                </span>
                <span
                  className={`font-mono text-xs font-bold ${
                    calcDirection === 'LONG' ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {positionCalcResult.spec.label} · {calcDirection}
                </span>
              </div>

              <div className="rounded-xl bg-[#0f2d5c] p-5 text-white">
                <div className="text-xs font-medium text-sky-200">Optimal Lot Size</div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="font-mono text-3xl font-bold tabular-nums">
                    {formatLot(positionCalcResult.recommendedLot)} Lot
                  </span>
                  <span className="font-mono text-xs text-sky-200">
                    {positionCalcResult.units.toLocaleString('en-US')} units
                  </span>
                </div>
                <div className="mt-2 text-[11px] text-sky-100/80">
                  Your Account Tier Limit: {formatLot(lotInfo.allowedLot)} Lot
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="text-[10px] font-semibold uppercase text-slate-500">
                    Risk Amount
                  </div>
                  <div className="mt-1 text-lg font-bold text-rose-600">
                    -{formatUsd(positionCalcResult.riskUsd)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {formatInr(-positionCalcResult.riskUsd, usdToInrRate)}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="text-[10px] font-semibold uppercase text-slate-500">
                    Target Profit
                  </div>
                  <div className="mt-1 text-lg font-bold text-emerald-600">
                    +{formatUsd(positionCalcResult.potentialProfitUsd)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {formatInr(positionCalcResult.potentialProfitUsd, usdToInrRate)}
                  </div>
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 font-mono text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-500">Stop Loss Distance</span>
                  <span className="font-semibold text-slate-900">
                    {positionCalcResult.slPips} pips (@ {round2(positionCalcResult.slPrice)})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Take Profit Target</span>
                  <span className="font-semibold text-emerald-700">
                    {positionCalcResult.tpPrice !== null
                      ? `${round2(positionCalcResult.tpPrice)} (${positionCalcResult.rrRatio}:1)`
                      : 'Not set'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">
                    Margin Required (1:{positionCalcResult.leverage})
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatUsd(positionCalcResult.marginRequiredUsd)}
                  </span>
                </div>
              </div>
            </div>

            <div
              className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium ${
                positionCalcResult.exceedsRule || positionCalcResult.exceedsDailyRemaining
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-950'
              }`}
            >
              {positionCalcResult.exceedsRule || positionCalcResult.exceedsDailyRemaining ? (
                <>
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    {positionCalcResult.exceedsDailyRemaining
                      ? `Warning: Cash risk (${formatUsd(positionCalcResult.riskUsd)}) exceeds your remaining daily loss buffer (${formatUsd(lossEval.dailyRemainingSafeUsd)}).`
                      : `Caution: Calculated lot (${formatLot(positionCalcResult.recommendedLot)}) exceeds your allowed rule (${formatLot(lotInfo.allowedLot)}).`}
                  </span>
                </>
              ) : (
                <>
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                  <span>
                    Risk Guard Passed — Fits within your Lot Rule ({formatLot(lotInfo.allowedLot)}) and Daily Loss Buffer ({formatUsd(lossEval.dailyRemainingSafeUsd)} left).
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ==================== 3. SESSION, DIRECTIONAL & WEEKDAY ANALYTICS ==================== */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#0f2d5c]" />
              <h3 className="font-display text-base font-bold text-slate-900">
                Session Performance Edge
              </h3>
            </div>
            <span className="text-xs text-slate-500">Based on trade timestamp</span>
          </div>

          {accountTrades.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-slate-200 py-8 text-center">
              <p className="text-sm font-semibold text-slate-700">No trades logged yet</p>
              <button
                type="button"
                onClick={() => onOpenLogTrade(todayStr)}
                className="mt-3 rounded-lg bg-[#0f2d5c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163d7a]"
              >
                Log First Trade
              </button>
            </div>
          ) : (
            <div className="mt-4 space-y-2.5">
              {sessionStats.map((s) => (
                <div
                  key={s.key}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{s.title}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {s.hours} · {s.count} trades · {formatLot(s.lots)} lots
                    </div>
                  </div>
                  <div className="flex items-center gap-5 font-mono text-xs tabular-nums">
                    <div className="text-right">
                      <div className="text-[10px] text-slate-500">Win Rate</div>
                      <div className="font-bold text-slate-900">{s.winRate.toFixed(0)}%</div>
                    </div>
                    <div className="min-w-[90px] text-right">
                      <div
                        className={`text-sm font-bold ${
                          s.pnlUsd >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {formatUsd(s.pnlUsd, true)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {formatInr(s.pnlUsd, usdToInrRate, true)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div>
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 text-[#0f2d5c]" />
              <h3 className="font-display text-base font-bold text-slate-900">
                Long (BUY) vs Short (SELL)
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Compare directional edge, win rate, and per-trade expectancy.
            </p>

            <div className="mt-4 space-y-3">
              {[directionEdge.buy, directionEdge.sell].map((d) => (
                <div key={d.side} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-center justify-between">
                    <span
                      className={`font-mono text-sm font-bold ${
                        d.side === 'BUY' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {d.side === 'BUY' ? 'BUY (Long)' : 'SELL (Short)'}
                    </span>
                    <span
                      className={`font-mono text-base font-bold tabular-nums ${
                        d.netPnl >= 0 ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {formatUsd(d.netPnl, true)}
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-slate-100 pt-2.5 font-mono text-xs tabular-nums">
                    <div>
                      <div className="text-[10px] text-slate-500">Trades</div>
                      <div className="font-semibold text-slate-900">
                        {d.count} ({d.wins}W/{d.losses}L)
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Win Rate</div>
                      <div className="font-semibold text-slate-900">{d.winRate.toFixed(1)}%</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Expectancy</div>
                      <div
                        className={`font-semibold ${
                          d.expectancy >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {formatUsd(d.expectancy, true)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Day-of-Week Heatmap */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-[#0f2d5c]" />
            <h3 className="font-display text-base font-bold text-slate-900">
              Day-of-Week Performance
            </h3>
          </div>
          <span className="text-xs text-slate-500">
            Identify your strongest and weakest trading weekdays
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {weekdayStats.map((w) => (
            <div
              key={w.label}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/50 p-3.5"
            >
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-bold text-slate-700">{w.label}</span>
                <span className="font-mono text-[10px] text-slate-500">{w.count}x</span>
              </div>
              <div className="my-3 h-14 flex items-end">
                <div className="w-full h-full flex items-end rounded bg-slate-100 overflow-hidden">
                  {w.count > 0 && (
                    <div
                      className={`w-full rounded-t transition-all ${
                        w.pnlUsd >= 0 ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                      style={{ height: `${w.barPct}%` }}
                    />
                  )}
                </div>
              </div>
              <div className="font-mono tabular-nums">
                <div
                  className={`text-xs font-bold ${
                    w.count === 0
                      ? 'text-slate-400'
                      : w.pnlUsd >= 0
                        ? 'text-emerald-700'
                        : 'text-rose-600'
                  }`}
                >
                  {w.count > 0 ? formatUsd(w.pnlUsd, true) : '$0.00'}
                </div>
                <div className="text-[10px] text-slate-500">
                  {w.count > 0 ? `${w.winRate.toFixed(0)}% WR` : 'No trades'}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Deep Instrument Volume & Duration Box/Scatter Charts */}
      <OverviewAnalyticsCharts trades={accountTrades} usdToInrRate={usdToInrRate} />
    </div>
  );
};
