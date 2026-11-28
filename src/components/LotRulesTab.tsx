import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bot,
  Calculator,
  CheckCircle2,
  Coins,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import aiAdvisorImg from '../assets/images/ai_advisor_graphic_1794831487751.jpg';
import {
  AiAutoScalingResult,
  AiLotRulesAdvice,
  AutoScalingRiskMode,
  BrokerAccount,
  Language,
  LotRuleTier,
} from '../types';
import { t } from '../utils/i18n';
import { loadCustomTradingPairs, mergeTradingPairs } from '../utils/tradingPairs';
import { formatInr, formatLot, formatUsd, resolveAllowedLot, round2 } from '../utils/tradingMath';

interface LotRulesTabProps {
  account?: BrokerAccount;
  currentBalance?: number;
  lotRules: LotRuleTier[];
  lotStepAmount: number;
  lotStepIncrement: number;
  usdToInrRate: number;
  language: Language;
  onCreateRule: (input: {
    minBalance: number;
    maxBalance: number;
    lotSize: number;
    sortOrder: number;
  }) => Promise<void>;
  onUpdateRule: (
    ruleId: string,
    patch: { minBalance: number; maxBalance: number; lotSize: number; sortOrder: number }
  ) => Promise<void>;
  onDeleteRule: (ruleId: string) => Promise<void>;
  onResetDefaults: () => Promise<void>;
  onUpdateScaling: (stepAmount: number, stepIncrement: number) => Promise<void>;
}

function calculateRiskLot(capitalUsd: number, riskPercent: number, stopLossUsd: number): {
  riskBudgetUsd: number;
  rawLot: number;
  riskLot: number;
} {
  const safeCap = Math.max(1, capitalUsd);
  const safeRiskPct = Math.min(50, Math.max(0.1, riskPercent));
  const safeSl = Math.max(0.5, stopLossUsd);
  const riskBudgetUsd = round2(safeCap * (safeRiskPct / 100));
  // Standard XAUUSD / 100-unit contract math: 0.01 lot loses $1 per $1 SL move
  const microLots = Math.floor(riskBudgetUsd / safeSl + 1e-9);
  const riskLot = round2(Math.max(0.01, microLots * 0.01));
  const rawLot = round2(Math.max(0.01, (riskBudgetUsd / safeSl) * 0.01));
  return { riskBudgetUsd, rawLot, riskLot };
}

function buildLocalLotAdvice(params: {
  capitalUsd: number;
  usdToInrRate: number;
  pair: string;
  riskPercent: number;
  stopLossUsd: number;
  riskBudgetUsd: number;
  calculatedLot: number;
  dailyPct: number;
  monthlyPct: number;
  allowedLot: number;
  stepAmount: number;
  stepIncrement: number;
  language: Language;
}): AiLotRulesAdvice {
  const {
    capitalUsd,
    usdToInrRate,
    pair,
    riskPercent,
    stopLossUsd,
    riskBudgetUsd,
    calculatedLot,
    dailyPct,
    monthlyPct,
    allowedLot,
    stepAmount,
    stepIncrement,
    language,
  } = params;
  const safeUseLot = round2(Math.min(calculatedLot, allowedLot));
  const dailyUsd = round2(capitalUsd * (dailyPct / 100));
  const monthlyUsd = round2(capitalUsd * (monthlyPct / 100));
  const fivePctMaxLoss = round2(capitalUsd * 0.05);
  const safeBase = Math.max(100, Math.round(capitalUsd));

  const suggestedTiers = Array.from({ length: 5 }).map((_, i) => {
    const minBalance = i === 0 ? 1 : i * Math.max(200, Math.round(stepAmount));
    const maxBalance = (i + 1) * Math.max(200, Math.round(stepAmount)) - 1;
    const lotSize = round2(0.01 + i * Math.max(0.01, stepIncrement));
    return { minBalance, maxBalance, lotSize };
  });

  if (language === 'gu') {
    return {
      recommendedLotSummary: `${formatUsd(capitalUsd)} (${formatInr(capitalUsd, usdToInrRate)}) પર ${riskPercent}% રિસ્ક (= ${formatUsd(riskBudgetUsd)} મહત્તમ SL) અને $${stopLossUsd} સ્ટોપ-લોસ માટે ${pair} માં યોગ્ય લોટ ${formatLot(calculatedLot)} Lot છે (નિયમ મર્યાદા: ≤ ${formatLot(allowedLot)} Lot → વાપરવા માટે શ્રેષ્ઠ: ${formatLot(safeUseLot)} Lot). બેલેન્સ વધે તેમ લોટ આપમેળે વધશે અને ઘટે તો તરત ઓછી થશે.`,
      minimumXauusdStart: `XAUUSD (Gold) Standard એકાઉન્ટમાં 0.01 માઇક્રો લોટથી સુરક્ષિત શરૂઆત માટે ઓછામાં ઓછા $100 થી $300 (${formatInr(100, usdToInrRate)} – ${formatInr(300, usdToInrRate)}) જરૂરી છે. Cent એકાઉન્ટમાં $20 થી $50 થી પણ શીખી શકાય છે.`,
      howToTrade: [
        `એક સમયે ફક્ત 1 થી 2 ખુલ્લા ટ્રેડ રાખો અને ${formatLot(safeUseLot)} Lot થી વધારે પોઝિશન ન લો.`,
        `દરેક ટ્રેડમાં અગાઉથી $${stopLossUsd} મૂવ પ્રમાણે Stop-Loss લગાવો જેથી 1 ટ્રેડમાં ${riskPercent}% (${formatUsd(riskBudgetUsd)}) થી વધુ નુકસાન ન જાય.`,
        'હાઈ-ઇમ્પેક્ટ ન્યૂઝ (CPI / NFP / FOMC) સમયે સ્પ્રેડ વધે ત્યારે XAUUSD એન્ટ્રી ટાળો.',
      ],
      dailyMonthlyGoalPlan: [
        `દૈનિક ટાર્ગેટ (${dailyPct}%): રોજના ${formatUsd(dailyUsd)} (${formatInr(dailyUsd, usdToInrRate)}) — પૂરો થતા ટ્રેડિંગ બંધ કરો.`,
        `માસિક ટાર્ગેટ (${monthlyPct}%): મહિને ${formatUsd(monthlyUsd)} (${formatInr(monthlyUsd, usdToInrRate)}) સુરક્ષિત રીતે હાંસલ કરવા માટે 20–22 ટ્રેડિંગ દિવસો પર ફોકસ રાખો.`,
      ],
      precautions: [
        `દિવસનું મહત્તમ નુકસાન 5% (${formatUsd(-fivePctMaxLoss)}) સુધી સીમિત રાખો — તેનાથી વધુ નુકસાન રિસ્કી દિવસ ગણાય.`,
        'જો બેલેન્સ ઘટીને નીચલા ટાયરમાં જાય તો તરત જ લોટ સાઇઝ ઘટાડી દો (ક્યારેય લોસ કવર કરવા ડબલ લોટ ન લો).',
        `જ્યારે બેલેન્સ ${formatUsd(safeBase + stepAmount)} પર પહોંચે ત્યારે જ આગળનો લોટ ટાયર અનલોક કરો.`,
      ],
      withdrawalTiming: [
        'જ્યારે એકાઉન્ટમાં કુલ 10%–20% ચોખ્ખો નફો ભેગો થાય ત્યારે નફાના 50% ઉપાડીને બાકીના 50% થી બેલેન્સ વધારો.',
        'દર શુક્રવારે કે મહિનાના અંતે સુરક્ષિત નફો બેંક / UPI માં વિડ્રો કરવાથી મૂડી સુરક્ષિત રહે છે.',
      ],
      suggestedTiers,
      source: 'local',
    };
  }

  return {
    recommendedLotSummary: `On ${formatUsd(capitalUsd)} (${formatInr(capitalUsd, usdToInrRate)}) with ${riskPercent}% risk (${formatUsd(riskBudgetUsd)} max loss) & a $${stopLossUsd} SL move on ${pair}, math suggests ${formatLot(calculatedLot)} Lot (Rule cap: ≤ ${formatLot(allowedLot)} Lot → Best Lot to Use: ${formatLot(safeUseLot)} Lot). Lot scales UP as balance grows and scales DOWN if balance drops.`,
    minimumXauusdStart: `To start XAUUSD Gold safely on a Standard account (0.01 micro lot), keep at least $100–$300 (${formatInr(100, usdToInrRate)} – ${formatInr(300, usdToInrRate)}). For smaller $20–$50 practice, use a Cent account.`,
    howToTrade: [
      `Limit exposure to 1–2 concurrent positions totaling ≤ ${formatLot(safeUseLot)} Lot.`,
      `Place a hard Stop-Loss (~$${stopLossUsd} move) before entry so 1 trade never loses more than ${riskPercent}% (${formatUsd(riskBudgetUsd)}).`,
      'Avoid entering XAUUSD during extreme spread spikes around CPI, NFP, or FOMC releases.',
    ],
    dailyMonthlyGoalPlan: [
      `Daily Goal (${dailyPct}%): Aim for ${formatUsd(dailyUsd)} (${formatInr(dailyUsd, usdToInrRate)}) and stop trading immediately once reached.`,
      `Monthly Goal (${monthlyPct}%): Target ${formatUsd(monthlyUsd)} (${formatInr(monthlyUsd, usdToInrRate)}) over 20–22 disciplined trading days.`,
    ],
    precautions: [
      `Enforce a strict 5% daily loss circuit breaker (-${formatUsd(fivePctMaxLoss)}) — stop for the day if hit.`,
      'If balance drops into a lower bracket, immediately step your lot size down — never double lots to chase losses.',
      `Only step up your lot tier once equity stays sustainably above ${formatUsd(safeBase + stepAmount)}.`,
    ],
    withdrawalTiming: [
      'Withdraw 40%–50% of net profits every 10%–20% account gain or at month-end.',
      'Lock profits into your bank/wallet first while leaving compounding buffer inside the broker account.',
    ],
    suggestedTiers,
    source: 'local',
  };
}

export const LotRulesTab: React.FC<LotRulesTabProps> = ({
  account,
  currentBalance,
  lotRules,
  lotStepAmount,
  lotStepIncrement,
  usdToInrRate,
  language,
  onCreateRule,
  onUpdateRule,
  onDeleteRule,
  onResetDefaults,
  onUpdateScaling,
}) => {
  const copy = t(language);
  const liveBal = round2(currentBalance ?? account?.openingBalance ?? 500);

  const [editingDrafts, setEditingDrafts] = useState<
    Record<string, { min: string; max: string; lot: string }>
  >({});
  const [newMin, setNewMin] = useState('1300');
  const [newMax, setNewMax] = useState('1599');
  const [newLot, setNewLot] = useState('0.05');
  const [advisorImgFailed, setAdvisorImgFailed] = useState(false);
  const [stepAmountInput, setStepAmountInput] = useState(String(lotStepAmount));
  const [stepIncInput, setStepIncInput] = useState(String(lotStepIncrement));
  const [busy, setBusy] = useState(false);

  // Simple Risk % Lot Calculator + AI Advisor State
  const [advisorCapitalInput, setAdvisorCapitalInput] = useState(
    String(Math.max(10, Math.round(liveBal || 500)))
  );
  const [riskPercentInput, setRiskPercentInput] = useState('2');
  const [stopLossInput, setStopLossInput] = useState('5');
  const [advisorPair, setAdvisorPair] = useState('XAUUSD');
  const [aiAdvice, setAiAdvice] = useState<AiLotRulesAdvice | null>(null);
  const [aiAdviceLoading, setAiAdviceLoading] = useState(false);
  const [aiAdviceError, setAiAdviceError] = useState('');
  const [tiersAppliedMsg, setTiersAppliedMsg] = useState('');

  // Auto-Scaling Above Top Tier State
  const [scalingRiskMode, setScalingRiskMode] = useState<AutoScalingRiskMode>('balanced');
  const [aiScalingInfo, setAiScalingInfo] = useState<AiAutoScalingResult | null>(() => {
    try {
      const saved = localStorage.getItem(
        `vaadon_ai_scaling_${account?.id || 'default'}_${language}`
      );
      return saved ? (JSON.parse(saved) as AiAutoScalingResult) : null;
    } catch {
      return null;
    }
  });
  const [aiScalingLoading, setAiScalingLoading] = useState(false);
  const [aiScalingError, setAiScalingError] = useState('');
  const [showManualScalingEdit, setShowManualScalingEdit] = useState(false);
  const [scaleInputMode, setScaleInputMode] = useState<'add' | 'total'>('add');
  const [customScaleAmountInput, setCustomScaleAmountInput] = useState('500');
  const refreshCounterRef = useRef(0);
  const autoSyncedSignatureRef = useRef<string>('');

  const availablePairs = useMemo(() => mergeTradingPairs(loadCustomTradingPairs()), []);

  useEffect(() => {
    setStepAmountInput(String(lotStepAmount));
    setStepIncInput(String(lotStepIncrement));
  }, [lotStepAmount, lotStepIncrement]);

  useEffect(() => {
    setAiAdvice(null);
    setAiAdviceError('');
    setAdvisorCapitalInput(String(Math.max(10, Math.round(liveBal || 500))));
    try {
      const saved = localStorage.getItem(
        `vaadon_ai_scaling_${account?.id || 'default'}_${language}`
      );
      setAiScalingInfo(saved ? (JSON.parse(saved) as AiAutoScalingResult) : null);
    } catch {
      setAiScalingInfo(null);
    }
  }, [account?.id, language, liveBal]);

  const sortedRules = useMemo(
    () => [...lotRules].sort((a, b) => a.minBalance - b.minBalance),
    [lotRules]
  );

  const effectiveStepAmt = Math.max(1, parseFloat(stepAmountInput) || lotStepAmount);
  const effectiveStepInc = Math.max(0.01, parseFloat(stepIncInput) || lotStepIncrement);

  // Next 4 incremental tiers above top defined tier
  const autoScalePreview = useMemo(() => {
    const topMax = sortedRules.length > 0 ? sortedRules[sortedRules.length - 1].maxBalance : 0;
    const topLot = sortedRules.length > 0 ? sortedRules[sortedRules.length - 1].lotSize : 0;
    return Array.from({ length: 4 }).map((_, idx) => {
      const minB = topMax + idx * effectiveStepAmt + 1;
      const maxB = topMax + (idx + 1) * effectiveStepAmt;
      const lot = round2(topLot + (idx + 1) * effectiveStepInc);
      return { minB, maxB, lot };
    });
  }, [sortedRules, effectiveStepAmt, effectiveStepInc]);

  const parsedCustomScaleVal = Math.max(0, parseFloat(customScaleAmountInput) || 0);
  const effectiveScaleTargetBalance = useMemo(() => {
    if (scaleInputMode === 'add') {
      return round2(Math.max(0, liveBal) + parsedCustomScaleVal);
    }
    return round2(parsedCustomScaleVal);
  }, [liveBal, parsedCustomScaleVal, scaleInputMode]);

  const targetLotSuggestion = useMemo(
    () => resolveAllowedLot(effectiveScaleTargetBalance, sortedRules, effectiveStepAmt, effectiveStepInc),
    [effectiveScaleTargetBalance, sortedRules, effectiveStepAmt, effectiveStepInc]
  );

  // Risk % Calculator Math
  const advisorCapital = Math.max(1, parseFloat(advisorCapitalInput) || 500);
  const riskPercent = Math.min(50, Math.max(0.1, parseFloat(riskPercentInput) || 2));
  const stopLossUsd = Math.max(0.5, parseFloat(stopLossInput) || 5);

  const riskCalc = useMemo(
    () => calculateRiskLot(advisorCapital, riskPercent, stopLossUsd),
    [advisorCapital, riskPercent, stopLossUsd]
  );

  const advisorLotInfo = useMemo(
    () => resolveAllowedLot(advisorCapital, sortedRules, effectiveStepAmt, effectiveStepInc),
    [advisorCapital, sortedRules, effectiveStepAmt, effectiveStepInc]
  );

  const recommendedSafeLot = round2(Math.min(riskCalc.riskLot, advisorLotInfo.allowedLot));

  // Up / Down Dynamic Balance Scaling Showcase
  const scalingUpDown = useMemo(() => {
    const downBal = Math.max(1, round2(advisorCapital * 0.7));
    const downLotInfo = resolveAllowedLot(downBal, sortedRules, effectiveStepAmt, effectiveStepInc);
    const downRiskLot = calculateRiskLot(downBal, riskPercent, stopLossUsd).riskLot;

    const upBal = Math.max(advisorLotInfo.nextTierMinBalance, round2(advisorCapital + effectiveStepAmt));
    const upLotInfo = resolveAllowedLot(upBal, sortedRules, effectiveStepAmt, effectiveStepInc);
    const upRiskLot = calculateRiskLot(upBal, riskPercent, stopLossUsd).riskLot;

    return {
      downBal,
      downRuleLot: downLotInfo.allowedLot,
      downRiskLot,
      downBestLot: round2(Math.min(downLotInfo.allowedLot, downRiskLot)),
      upBal,
      upRuleLot: upLotInfo.allowedLot,
      upRiskLot,
      upBestLot: round2(Math.min(upLotInfo.allowedLot, upRiskLot)),
    };
  }, [
    advisorCapital,
    advisorLotInfo.nextTierMinBalance,
    effectiveStepAmt,
    effectiveStepInc,
    riskPercent,
    sortedRules,
    stopLossUsd,
  ]);

  const localAdviceFallback = useMemo(
    () =>
      buildLocalLotAdvice({
        capitalUsd: advisorCapital,
        usdToInrRate,
        pair: advisorPair,
        riskPercent,
        stopLossUsd,
        riskBudgetUsd: riskCalc.riskBudgetUsd,
        calculatedLot: riskCalc.riskLot,
        dailyPct: account?.dailyTargetPercent ?? 1.0,
        monthlyPct: account?.monthlyTargetPercent ?? 15,
        allowedLot: advisorLotInfo.allowedLot,
        stepAmount: effectiveStepAmt,
        stepIncrement: effectiveStepInc,
        language,
      }),
    [
      advisorCapital,
      usdToInrRate,
      advisorPair,
      riskPercent,
      stopLossUsd,
      riskCalc.riskBudgetUsd,
      riskCalc.riskLot,
      account?.dailyTargetPercent,
      account?.monthlyTargetPercent,
      advisorLotInfo.allowedLot,
      effectiveStepAmt,
      effectiveStepInc,
      language,
    ]
  );

  const activeAdvice = aiAdvice || localAdviceFallback;

  const getDraft = (rule: LotRuleTier) =>
    editingDrafts[rule.id] || {
      min: String(rule.minBalance),
      max: String(rule.maxBalance),
      lot: String(rule.lotSize),
    };

  const setDraftField = (rule: LotRuleTier, field: 'min' | 'max' | 'lot', value: string) => {
    const current = getDraft(rule);
    setEditingDrafts((prev) => ({
      ...prev,
      [rule.id]: { ...current, [field]: value },
    }));
  };

  const handleSaveTier = async (rule: LotRuleTier) => {
    const d = getDraft(rule);
    const minB = Math.max(0, parseFloat(d.min) || 0);
    const maxB = Math.max(minB, parseFloat(d.max) || minB);
    const lot = Math.max(0.01, parseFloat(d.lot) || 0.01);
    setBusy(true);
    try {
      await onUpdateRule(rule.id, {
        minBalance: minB,
        maxBalance: maxB,
        lotSize: lot,
        sortOrder: rule.sortOrder,
      });
      setEditingDrafts((prev) => {
        const next = { ...prev };
        delete next[rule.id];
        return next;
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddTier = async (e: React.FormEvent) => {
    e.preventDefault();
    const minB = Math.max(0, parseFloat(newMin) || 0);
    const maxB = Math.max(minB, parseFloat(newMax) || minB);
    const lot = Math.max(0.01, parseFloat(newLot) || 0.01);
    setBusy(true);
    try {
      await onCreateRule({
        minBalance: minB,
        maxBalance: maxB,
        lotSize: lot,
        sortOrder: sortedRules.length + 1,
      });
      setNewMin(String(maxB + 1));
      setNewMax(String(maxB + effectiveStepAmt));
      setNewLot(String(round2(lot + effectiveStepInc)));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveScaling = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onUpdateScaling(
        Math.max(1, parseFloat(stepAmountInput) || 300),
        Math.max(0.01, parseFloat(stepIncInput) || 0.01)
      );
      setShowManualScalingEdit(false);
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshAiAutoScaling = useCallback(
    async (modeOverride?: AutoScalingRiskMode, targetBalanceOverride?: number) => {
      const targetMode = modeOverride || scalingRiskMode;
      if (modeOverride) {
        setScalingRiskMode(modeOverride);
      }
      setAiScalingLoading(true);
      setAiScalingError('');
      refreshCounterRef.current += 1;

      const topRule =
        sortedRules.length > 0
          ? sortedRules[sortedRules.length - 1]
          : { minBalance: 1000, maxBalance: 1299, lotSize: 0.04 };

      const targetBalanceToSend =
        typeof targetBalanceOverride === 'number' && targetBalanceOverride > 0
          ? targetBalanceOverride
          : effectiveScaleTargetBalance > 0
            ? effectiveScaleTargetBalance
            : undefined;

      try {
        const res = await fetch('/api/ai/auto-scaling-rule', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accountType: account?.accountType || 'Standard',
            openingBalance: account?.openingBalance ?? 300,
            currentBalance: liveBal,
            targetScalingBalance: targetBalanceToSend,
            leverage: account?.leverage || '1:200',
            dailyTargetPercent: account?.dailyTargetPercent ?? 1,
            monthlyTargetPercent: account?.monthlyTargetPercent ?? 15,
            dailyLossLimitPercent: account?.dailyLossLimitPercent ?? 2,
            monthlyLossLimitPercent: account?.monthlyLossLimitPercent ?? 12,
            pair: advisorPair,
            topTier: {
              minBalance: topRule.minBalance,
              maxBalance: topRule.maxBalance,
              lotSize: topRule.lotSize,
            },
            allTiers: sortedRules.map((r) => ({
              minBalance: r.minBalance,
              maxBalance: r.maxBalance,
              lotSize: r.lotSize,
            })),
            riskMode: targetMode,
            refreshNonce: refreshCounterRef.current,
            language,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as AiAutoScalingResult & {
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Unable to generate AI auto-scaling rule.');
        }

        const nextStepAmt = Math.max(10, Math.round(Number(data.stepAmount) || 300));
        const nextStepInc = Math.max(0.01, round2(Number(data.stepIncrement) || 0.01));

        setStepAmountInput(String(nextStepAmt));
        setStepIncInput(String(nextStepInc));
        setAiScalingInfo({
          ...data,
          stepAmount: nextStepAmt,
          stepIncrement: nextStepInc,
        });
        try {
          localStorage.setItem(
            `vaadon_ai_scaling_${account?.id || 'default'}_${language}`,
            JSON.stringify({
              ...data,
              stepAmount: nextStepAmt,
              stepIncrement: nextStepInc,
            })
          );
        } catch {
          // ignore localStorage write failures
        }
        await onUpdateScaling(nextStepAmt, nextStepInc);
      } catch (err) {
        setAiScalingError(
          err instanceof Error ? err.message : 'Unable to reach AI auto-scaling engine.'
        );
      } finally {
        setAiScalingLoading(false);
      }
    },
    [
      account?.accountType,
      account?.dailyLossLimitPercent,
      account?.dailyTargetPercent,
      account?.id,
      account?.leverage,
      account?.monthlyLossLimitPercent,
      account?.monthlyTargetPercent,
      account?.openingBalance,
      advisorPair,
      effectiveScaleTargetBalance,
      language,
      liveBal,
      onUpdateScaling,
      scalingRiskMode,
      sortedRules,
    ]
  );

  useEffect(() => {
    const topRule = sortedRules[sortedRules.length - 1];
    const signature = `${account?.id || 'default'}:${language}:${topRule?.maxBalance || 0}:${topRule?.lotSize || 0}`;
    if (autoSyncedSignatureRef.current === signature) return;

    const looksUncalibrated = lotStepAmount < 25 || lotStepIncrement >= 0.25;
    const matchesSavedAi =
      aiScalingInfo &&
      aiScalingInfo.stepAmount === lotStepAmount &&
      round2(aiScalingInfo.stepIncrement) === round2(lotStepIncrement);

    if (!matchesSavedAi || looksUncalibrated) {
      autoSyncedSignatureRef.current = signature;
      void handleRefreshAiAutoScaling();
    } else {
      autoSyncedSignatureRef.current = signature;
    }
  }, [
    account?.id,
    aiScalingInfo,
    handleRefreshAiAutoScaling,
    language,
    lotStepAmount,
    lotStepIncrement,
    sortedRules,
  ]);

  const handleResetDefaults = async () => {
    setBusy(true);
    try {
      await onResetDefaults();
      setEditingDrafts({});
    } finally {
      setBusy(false);
    }
  };

  const handleFetchAiAdvice = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiAdviceLoading(true);
    setAiAdviceError('');
    setTiersAppliedMsg('');
    try {
      const res = await fetch('/api/ai/lot-rules-advisor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          capitalUsd: advisorCapital,
          usdToInrRate,
          pair: advisorPair,
          riskPercent,
          stopLossUsd,
          calculatedLot: riskCalc.riskLot,
          currentRules: sortedRules.map((r) => ({
            minBalance: r.minBalance,
            maxBalance: r.maxBalance,
            lotSize: r.lotSize,
          })),
          dailyTargetPercent: account?.dailyTargetPercent ?? 1.0,
          monthlyTargetPercent: account?.monthlyTargetPercent ?? 15,
          interestMode: account?.dailyInterestMode ?? 'compounding',
          language,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as AiLotRulesAdvice & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'AI Lot Rules advisor unavailable.');
      }
      setAiAdvice(data);
    } catch (err) {
      setAiAdviceError(err instanceof Error ? err.message : 'Unable to reach AI advisor.');
    } finally {
      setAiAdviceLoading(false);
    }
  };

  const handleApplySuggestedTiers = async () => {
    const tiers = activeAdvice.suggestedTiers;
    if (!tiers || tiers.length === 0) return;
    setBusy(true);
    setTiersAppliedMsg('');
    try {
      const cleanTiers = [...tiers]
        .map((tier, idx) => ({
          minBalance: Math.max(0, Math.round(tier.minBalance)),
          maxBalance: Math.max(Math.round(tier.minBalance), Math.round(tier.maxBalance)),
          lotSize: Math.max(0.01, round2(tier.lotSize)),
          sortOrder: idx + 1,
        }))
        .sort((a, b) => a.minBalance - b.minBalance);

      for (let i = 0; i < cleanTiers.length; i++) {
        const tItem = cleanTiers[i];
        if (i < sortedRules.length) {
          await onUpdateRule(sortedRules[i].id, tItem);
        } else {
          await onCreateRule(tItem);
        }
      }
      if (sortedRules.length > cleanTiers.length) {
        for (let i = cleanTiers.length; i < sortedRules.length; i++) {
          await onDeleteRule(sortedRules[i].id);
        }
      }
      setEditingDrafts({});
      setTiersAppliedMsg(
        language === 'gu'
          ? 'AI સૂચવેલા લોટ નિયમો સફળતાપૂર્વક અપડેટ થઈ ગયા!'
          : 'Suggested lot brackets applied to your account rules!'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ==================== SIMPLE HEADER ==================== */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[22px] border border-[#E5DAC6] bg-[#FAF5EB] p-5 shadow-[0_8px_22px_rgba(19,58,70,0.06)]">
        <div>
          <h2 className="font-editorial text-2xl font-bold tracking-tight text-[#123B48]">
            {copy.lotRulesTitle}
          </h2>
          <p className="mt-0.5 text-xs text-[#5A747C]">
            {language === 'gu'
              ? 'કેટલા $ માં કેટલા % રિસ્ક પર કઈ લોટ સાઇઝ રાખવી + બેલેન્સ મુજબ ઓટો વધ-ઘટ નિયમો'
              : 'Simple Risk-% Lot Calculator, AI Strategy Advice & Auto Up/Down Balance Scaling'}
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleResetDefaults()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-3.5 py-2 text-xs font-semibold text-[#123B48] hover:bg-[#EAE0CE] disabled:opacity-50 whitespace-nowrap"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {copy.resetDefaultRules}
        </button>
      </div>

      {/* ==================== 1. SIMPLE RISK-% LOT CALCULATOR + UP/DOWN SCALING ==================== */}
      <section className="rounded-[24px] border border-[#E5DAC6] bg-[#FAF5EB] p-6 shadow-[0_10px_26px_rgba(19,58,70,0.07)] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#164452] text-[#F7D9A8]">
              <Calculator className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-[#123B48]">
                {language === 'gu'
                  ? 'કેટલા $ માં કેટલા % રિસ્ક = કઈ લોટ સાઇઝ?'
                  : 'Risk-% Lot Size Calculator & Live Scaling'}
              </h3>
              <p className="text-xs text-[#5A747C]">
                {language === 'gu'
                  ? 'દા.ત. $500 માં 2% રિસ્ક (= $10) અને $5 SL પર 0.02 Lot — બેલેન્સ વધે તો વધે, ઘટે તો ઘટે.'
                  : 'Example: $500 at 2% risk ($10 max SL) & $5 move = 0.02 Lot — scales automatically up or down.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setAdvisorCapitalInput(String(Math.max(10, Math.round(liveBal || 500))))}
            className="rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-3 py-1.5 font-mono text-xs font-semibold text-[#123B48] hover:bg-[#EAE0CE]"
          >
            {language === 'gu' ? 'લાઈવ બેલેન્સ:' : 'Live Balance:'} {formatUsd(liveBal)}
          </button>
        </div>

        {/* Clean 4-Field Inputs + Presets */}
        <form onSubmit={handleFetchAiAdvice} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
            {/* Balance ($) */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#123B48]">
                {language === 'gu' ? 'બેલેન્સ ($ USD)' : 'Balance ($ USD)'}
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#5A747C]">
                  $
                </span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={advisorCapitalInput}
                  onChange={(e) => setAdvisorCapitalInput(e.target.value)}
                  className="w-full rounded-xl border border-[#DFD4BF] bg-white py-2.5 pl-7 pr-3 font-mono text-sm font-bold tabular-nums text-[#123B48] focus:border-[#1E6B7B] focus:outline-none"
                />
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {[100, 300, 500, 1000, 2500].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setAdvisorCapitalInput(String(amt))}
                    className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      Math.round(advisorCapital) === amt
                        ? 'border-[#164452] bg-[#164452] text-[#FAF5EB]'
                        : 'border-[#DFD4BF] bg-white text-[#5A747C] hover:text-[#123B48]'
                    }`}
                  >
                    ${amt}
                  </button>
                ))}
              </div>
            </div>

            {/* Risk % */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#123B48]">
                {language === 'gu' ? 'ટ્રેડ રિસ્ક (%)' : 'Risk per Trade (%)'}
              </label>
              <div className="relative">
                <input
                  type="number"
                  min="0.1"
                  max="50"
                  step="0.5"
                  required
                  value={riskPercentInput}
                  onChange={(e) => setRiskPercentInput(e.target.value)}
                  className="w-full rounded-xl border border-[#DFD4BF] bg-white py-2.5 pl-3 pr-7 font-mono text-sm font-bold tabular-nums text-[#123B48] focus:border-[#1E6B7B] focus:outline-none"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#5A747C]">
                  %
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {[1, 2, 3, 5].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setRiskPercentInput(String(pct))}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      riskPercent === pct
                        ? 'border-[#164452] bg-[#164452] text-[#FAF5EB]'
                        : 'border-[#DFD4BF] bg-white text-[#5A747C] hover:text-[#123B48]'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>

            {/* Stop Loss Move ($) */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#123B48]">
                {language === 'gu' ? 'સ્ટોપ-લોસ અંતર ($)' : 'Stop-Loss Move ($)'}
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#5A747C]">
                  $
                </span>
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  required
                  value={stopLossInput}
                  onChange={(e) => setStopLossInput(e.target.value)}
                  className="w-full rounded-xl border border-[#DFD4BF] bg-white py-2.5 pl-7 pr-3 font-mono text-sm font-bold tabular-nums text-[#123B48] focus:border-[#1E6B7B] focus:outline-none"
                />
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {[3, 5, 10].map((sl) => (
                  <button
                    key={sl}
                    type="button"
                    onClick={() => setStopLossInput(String(sl))}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      stopLossUsd === sl
                        ? 'border-[#164452] bg-[#164452] text-[#FAF5EB]'
                        : 'border-[#DFD4BF] bg-white text-[#5A747C] hover:text-[#123B48]'
                    }`}
                  >
                    ${sl} SL
                  </button>
                ))}
              </div>
            </div>

            {/* Pair */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#123B48]">
                {copy.pairLabel}
              </label>
              <select
                value={advisorPair}
                onChange={(e) => setAdvisorPair(e.target.value)}
                className="w-full rounded-xl border border-[#DFD4BF] bg-white px-3 py-2.5 font-mono text-sm font-semibold text-[#123B48] focus:border-[#1E6B7B] focus:outline-none"
              >
                {availablePairs.map((p) => (
                  <option key={p.symbol} value={p.symbol}>
                    {p.symbol} ({p.category})
                  </option>
                ))}
              </select>
              <div className="mt-1.5 text-[10px] text-[#5A747C]">
                {language === 'gu' ? 'XAUUSD: $1 મૂવ = $1/0.01L' : 'XAUUSD: $1 move = $1 on 0.01L'}
              </div>
            </div>

            {/* Get AI Advice CTA */}
            <div>
              <button
                type="submit"
                disabled={aiAdviceLoading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#164452] px-4 py-2.5 text-xs font-bold text-[#FAF5EB] shadow-sm transition-colors hover:bg-[#113642] disabled:opacity-50"
              >
                {aiAdviceLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#F7D9A8]" />
                ) : (
                  <Sparkles className="h-4 w-4 text-[#F7D9A8]" />
                )}
                <span>
                  {aiAdviceLoading
                    ? language === 'gu'
                      ? 'AI સલાહ લાવે છે...'
                      : 'Asking AI...'
                    : language === 'gu'
                      ? 'AI સલાહ લો (Get AI Advice)'
                      : copy.aiGetAdviceBtn}
                </span>
              </button>
              <div className="mt-1.5 text-center text-[10px] font-medium text-[#5A747C]">
                {formatUsd(advisorCapital)} · {riskPercent}% Risk · ${stopLossUsd} SL
              </div>
            </div>
          </div>
        </form>

        {/* Clear Visual Result Cards: Risk Budget, Recommended Lot Size, Rule Cap */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-2xl border border-[#E5DAC6] bg-[#F4EEE2]/70 p-4">
            <div className="text-[11px] font-semibold text-[#5A747C]">
              {language === 'gu'
                ? `${riskPercent}% મહત્તમ રિસ્ક (SL બજેટ)`
                : `${riskPercent}% Max Risk per Trade`}
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#123B48]">
              {formatUsd(riskCalc.riskBudgetUsd)}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[#5A747C]">
              {formatInr(riskCalc.riskBudgetUsd, usdToInrRate)} · ${stopLossUsd} SL distance
            </div>
          </div>

          <div className="rounded-2xl border-2 border-[#164452] bg-[#164452] p-4 text-[#FAF5EB] shadow-sm">
            <div className="flex items-center justify-between text-[11px] font-semibold text-[#F7D9A8]">
              <span>
                {language === 'gu' ? 'રાખવાની યોગ્ય લોટ સાઇઝ' : 'Recommended Safe Lot Size'}
              </span>
              <span>{advisorPair}</span>
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums">
              {formatLot(recommendedSafeLot)} Lot
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[#C7DCE0]">
              {riskCalc.riskLot > advisorLotInfo.allowedLot
                ? language === 'gu'
                  ? `રિસ્ક ગણતરી: ${formatLot(riskCalc.riskLot)}L (નિયમ કેપ ≤ ${formatLot(advisorLotInfo.allowedLot)}L)`
                  : `Risk calc: ${formatLot(riskCalc.riskLot)}L (capped at ≤ ${formatLot(advisorLotInfo.allowedLot)}L rule)`
                : language === 'gu'
                  ? `પરફેક્ટ મેચ (${formatUsd(riskCalc.riskBudgetUsd)} ÷ $${stopLossUsd} SL)`
                  : `Exact match (${formatUsd(riskCalc.riskBudgetUsd)} ÷ $${stopLossUsd} SL)`}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E5DAC6] bg-[#F4EEE2]/70 p-4">
            <div className="text-[11px] font-semibold text-[#5A747C]">
              {language === 'gu' ? 'બેલેન્સ મુજબ નિયમ મર્યાદા' : 'Account Bracket Rule Cap'}
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#1E6B7B]">
              ≤ {formatLot(advisorLotInfo.allowedLot)} Lot
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-[#5A747C]">
              {advisorLotInfo.matchedRangeLabel}
            </div>
          </div>
        </div>

        {/* Up & Down Balance Scaling Clarity Bar */}
        <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#DFD4BF] bg-[#F4EEE2]/50 p-3.5 sm:grid-cols-3">
          <div className="flex items-center justify-between rounded-xl border border-rose-200/70 bg-white/80 px-3.5 py-2.5">
            <div>
              <div className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700">
                <ArrowDownRight className="h-3.5 w-3.5" />
                {language === 'gu' ? 'બેલેન્સ ઘટે તો (-30%)' : 'If Balance Drops (-30%)'}
              </div>
              <div className="font-mono text-xs text-[#5A747C] tabular-nums">
                {formatUsd(scalingUpDown.downBal)}
              </div>
            </div>
            <div className="text-right font-mono tabular-nums">
              <div className="text-sm font-bold text-rose-700">
                {formatLot(scalingUpDown.downBestLot)} Lot
              </div>
              <div className="text-[10px] text-[#5A747C]">
                {language === 'gu' ? 'લોટ ઘટશે ↓' : 'Lot drops ↓'}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-[#164452]/30 bg-white px-3.5 py-2.5">
            <div>
              <div className="text-[11px] font-bold text-[#123B48]">
                {language === 'gu' ? 'હાલનું પસંદ કરેલ' : 'Current Selected'}
              </div>
              <div className="font-mono text-xs text-[#5A747C] tabular-nums">
                {formatUsd(advisorCapital)} ({riskPercent}% risk)
              </div>
            </div>
            <div className="text-right font-mono tabular-nums">
              <div className="text-sm font-bold text-[#164452]">
                {formatLot(recommendedSafeLot)} Lot
              </div>
              <div className="text-[10px] text-[#1E6B7B]">Active</div>
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-emerald-300/70 bg-white/80 px-3.5 py-2.5">
            <div>
              <div className="inline-flex items-center gap-1 text-[11px] font-bold text-[#2D7A5E]">
                <ArrowUpRight className="h-3.5 w-3.5" />
                {language === 'gu' ? 'બેલેન્સ વધે તો' : 'As Balance Grows'}
              </div>
              <div className="font-mono text-xs text-[#5A747C] tabular-nums">
                {formatUsd(scalingUpDown.upBal)}+
              </div>
            </div>
            <div className="text-right font-mono tabular-nums">
              <div className="text-sm font-bold text-[#2D7A5E]">
                {formatLot(scalingUpDown.upBestLot)} Lot
              </div>
              <div className="text-[10px] text-[#5A747C]">
                {language === 'gu' ? 'લોટ વધશે ↑' : 'Lot grows ↑'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ==================== 2. AI LOT SIZE & CAPITAL STRATEGY ADVISOR ==================== */}
      <section className="rounded-[24px] border border-[#E5DAC6] bg-[#FAF5EB] p-6 shadow-[0_10px_26px_rgba(19,58,70,0.07)] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-[#DFD4BF] bg-[#164452] text-[#F7D9A8]">
              {!advisorImgFailed ? (
                <img
                  src={aiAdvisorImg}
                  alt="AI lot advisor visual"
                  referrerPolicy="no-referrer"
                  onError={() => setAdvisorImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Sparkles className="h-5 w-5" />
                </div>
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-base font-bold text-[#123B48]">
                  {copy.aiLotAdvisorTitle}
                </h3>
                <span className="font-mono text-[11px] font-semibold text-[#1E6B7B]">
                  · {activeAdvice.source === 'ai' ? 'Gemini AI' : 'Instant Plan'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#5A747C]">{copy.aiLotAdvisorDesc}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={aiAdviceLoading}
            onClick={(e) => void handleFetchAiAdvice(e)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-3.5 py-2 text-xs font-semibold text-[#123B48] hover:bg-[#EAE0CE] disabled:opacity-50 whitespace-nowrap"
          >
            {aiAdviceLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 text-[#1E6B7B]" />
            )}
            <span>{language === 'gu' ? 'AI સલાહ અપડેટ કરો' : 'Refresh AI Advice'}</span>
          </button>
        </div>

        {aiAdviceError && <p className="text-xs font-medium text-rose-700">{aiAdviceError}</p>}
        {tiersAppliedMsg && (
          <p className="text-xs font-semibold text-[#2D7A5E]">{tiersAppliedMsg}</p>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {/* Card 1: Recommended Lot Size */}
          <div className="rounded-2xl border border-[#DFD4BF] bg-white/85 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#2D7A5E]">
              <ShieldCheck className="h-4 w-4" />
              <span>
                {language === 'gu'
                  ? '૧. યોગ્ય લોટ સાઇઝ અને રિસ્ક નિયમ'
                  : '1. Recommended Lot & Risk Rule'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[#133A46]">
              {activeAdvice.recommendedLotSummary}
            </p>
          </div>

          {/* Card 2: Minimum $ for XAUUSD */}
          <div className="rounded-2xl border border-[#DFD4BF] bg-white/85 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#B45D3A]">
              <Coins className="h-4 w-4" />
              <span>
                {language === 'gu'
                  ? '૨. XAUUSD શરૂ કરવાની લઘુતમ રકમ ($)'
                  : '2. Minimum $ to Start XAUUSD'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[#133A46]">
              {activeAdvice.minimumXauusdStart}
            </p>
          </div>

          {/* Card 3: How to Trade */}
          <div className="rounded-2xl border border-[#DFD4BF] bg-white/85 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#123B48]">
              <TrendingUp className="h-4 w-4 text-[#1E6B7B]" />
              <span>
                {language === 'gu' ? '૩. ટ્રેડ કેવી રીતે કરવા' : '3. How to Trade Safely'}
              </span>
            </div>
            <ul className="space-y-1 text-xs leading-relaxed text-[#45636C]">
              {activeAdvice.howToTrade.map((item, idx) => (
                <li key={idx}>• {item}</li>
              ))}
            </ul>
          </div>

          {/* Card 4: Daily & Monthly Goals */}
          <div className="rounded-2xl border border-[#DFD4BF] bg-white/85 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#123B48]">
              <Target className="h-4 w-4 text-[#2D7A5E]" />
              <span>
                {language === 'gu'
                  ? '૪. દૈનિક અને માસિક ગોલ પ્લાન'
                  : '4. Daily & Monthly Goal Setup'}
              </span>
            </div>
            <ul className="space-y-1 text-xs leading-relaxed text-[#45636C]">
              {activeAdvice.dailyMonthlyGoalPlan.map((item, idx) => (
                <li key={idx}>• {item}</li>
              ))}
            </ul>
          </div>

          {/* Card 5: Precautions */}
          <div className="rounded-2xl border border-rose-200/80 bg-white/85 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-rose-800">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              <span>
                {language === 'gu'
                  ? '૫. કઈ બાબતોનું ખાસ ધ્યાન રાખવું'
                  : '5. Key Precautions & Risk Rules'}
              </span>
            </div>
            <ul className="space-y-1 text-xs leading-relaxed text-[#45636C]">
              {activeAdvice.precautions.map((item, idx) => (
                <li key={idx}>• {item}</li>
              ))}
            </ul>
          </div>

          {/* Card 6: When to Withdraw Profit */}
          <div className="rounded-2xl border border-[#DFD4BF] bg-white/85 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#123B48]">
              <CheckCircle2 className="h-4 w-4 text-[#1E6B7B]" />
              <span>
                {language === 'gu'
                  ? '૬. પ્રોફિટ ક્યારે અને કેવી રીતે ઉપાડવો'
                  : '6. Profit Withdrawal Strategy'}
              </span>
            </div>
            <ul className="space-y-1 text-xs leading-relaxed text-[#45636C]">
              {activeAdvice.withdrawalTiming.map((item, idx) => (
                <li key={idx}>• {item}</li>
              ))}
            </ul>
          </div>
        </div>

        {/* Suggested Tiers Preview + Apply Button */}
        {activeAdvice.suggestedTiers && activeAdvice.suggestedTiers.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DFD4BF] bg-[#F4EEE2]/70 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-[#123B48]">
                {language === 'gu' ? 'AI સૂચવેલા લોટ બ્રેકેટ્સ:' : 'Suggested Lot Brackets:'}
              </span>
              {activeAdvice.suggestedTiers.map((tier, idx) => (
                <span
                  key={idx}
                  className="rounded-lg border border-[#DFD4BF] bg-white px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#123B48]"
                >
                  ${tier.minBalance}–${tier.maxBalance}: {formatLot(tier.lotSize)}L
                </span>
              ))}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleApplySuggestedTiers()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#164452] px-3.5 py-1.5 text-xs font-semibold text-[#FAF5EB] hover:bg-[#113642] disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[#F7D9A8]" />
              {language === 'gu' ? 'આ નિયમો લાગુ કરો' : 'Apply Suggested Tiers'}
            </button>
          </div>
        )}
      </section>

      {/* ==================== 3. SIMPLE 2-COLUMN RULES & AUTO-SCALING ==================== */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Editable Rule Tiers Table */}
        <div className="overflow-hidden rounded-[24px] border border-[#E5DAC6] bg-[#FAF5EB] shadow-[0_10px_26px_rgba(19,58,70,0.07)] lg:col-span-7">
          <div className="border-b border-[#E5DAC6] px-6 py-4">
            <h3 className="font-display text-base font-bold text-[#123B48]">
              {language === 'gu' ? 'બેલેન્સ પ્રમાણે લોટ ટાયર (Brackets)' : 'Balance Brackets'}
            </h3>
            <p className="text-xs text-[#5A747C]">
              {language === 'gu'
                ? 'બેલેન્સ વધે કે ઘટે ત્યારે કયા લેવલ પર કઈ લોટ વાપરવી તે અહીંથી બદલી શકો.'
                : 'Your lot size automatically moves up or down based on these balance brackets.'}
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E5DAC6] bg-[#F4EEE2]/80 text-xs font-medium text-[#5A747C]">
                <tr>
                  <th className="px-5 py-3">Min ($)</th>
                  <th className="px-4 py-3">Max ($)</th>
                  <th className="px-4 py-3">Lot</th>
                  <th className="px-4 py-3 text-right">INR Range</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE3D2]">
                {sortedRules.map((rule) => {
                  const d = getDraft(rule);
                  const isDirty = Boolean(editingDrafts[rule.id]);
                  const isLiveActive = liveBal >= rule.minBalance && liveBal <= rule.maxBalance;
                  return (
                    <tr key={rule.id} className={isLiveActive ? 'bg-[#EAF4F0]/70' : undefined}>
                      <td className="px-5 py-2.5">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={d.min}
                          onChange={(e) => setDraftField(rule, 'min', e.target.value)}
                          className="w-24 rounded-lg border border-[#DFD4BF] bg-white px-2.5 py-1 text-xs font-mono tabular-nums focus:border-[#1E6B7B] focus:outline-none"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={d.max}
                          onChange={(e) => setDraftField(rule, 'max', e.target.value)}
                          className="w-24 rounded-lg border border-[#DFD4BF] bg-white px-2.5 py-1 text-xs font-mono tabular-nums focus:border-[#1E6B7B] focus:outline-none"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={d.lot}
                          onChange={(e) => setDraftField(rule, 'lot', e.target.value)}
                          className="w-20 rounded-lg border border-[#DFD4BF] bg-white px-2.5 py-1 text-xs font-mono font-bold tabular-nums text-[#164452] focus:border-[#1E6B7B] focus:outline-none"
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[11px] tabular-nums text-[#5A747C] whitespace-nowrap">
                        {formatInr(parseFloat(d.min) || 0, usdToInrRate)} –{' '}
                        {formatInr(parseFloat(d.max) || 0, usdToInrRate)}
                      </td>
                      <td className="px-5 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!isDirty || busy}
                            onClick={() => void handleSaveTier(rule)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                              isDirty
                                ? 'bg-[#164452] text-[#FAF5EB] hover:bg-[#113642]'
                                : 'bg-[#EFE7D6] text-[#8DA0A6]'
                            }`}
                          >
                            <Save className="h-3 w-3" /> Save
                          </button>
                          {sortedRules.length > 1 && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onDeleteRule(rule.id)}
                              className="rounded-lg p-1.5 text-[#6D858D] hover:bg-rose-50 hover:text-rose-600"
                              aria-label="Delete tier"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Add New Tier Form */}
          <form
            onSubmit={handleAddTier}
            className="flex flex-wrap items-end gap-3 border-t border-[#E5DAC6] bg-[#F4EEE2]/70 px-5 py-4"
          >
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5A747C]">Min ($)</label>
              <input
                type="number"
                min="0"
                required
                value={newMin}
                onChange={(e) => setNewMin(e.target.value)}
                className="w-24 rounded-lg border border-[#DFD4BF] bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5A747C]">Max ($)</label>
              <input
                type="number"
                min="0"
                required
                value={newMax}
                onChange={(e) => setNewMax(e.target.value)}
                className="w-24 rounded-lg border border-[#DFD4BF] bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#5A747C]">Lot</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={newLot}
                onChange={(e) => setNewLot(e.target.value)}
                className="w-20 rounded-lg border border-[#DFD4BF] bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-xl bg-[#164452] px-3.5 py-1.5 text-xs font-semibold text-[#FAF5EB] hover:bg-[#113642] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              {copy.addRuleTier}
            </button>
          </form>
        </div>

        {/* Auto-Scaling Above Top Tier (Simplified) */}
        <div className="rounded-[24px] border border-[#E5DAC6] bg-[#FAF5EB] p-6 shadow-[0_10px_26px_rgba(19,58,70,0.07)] space-y-4 lg:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display text-base font-bold text-[#123B48]">
                  {copy.autoScaleTitle}
                </h3>
                <span className="inline-flex items-center gap-1 rounded-md border border-[#DFD4BF] bg-[#F4EEE2] px-2 py-0.5 text-[10px] font-bold text-[#164452]">
                  <Bot className="h-3 w-3 text-[#1E6B7B]" /> AI Auto
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#5A747C]">
                {language === 'gu'
                  ? 'ટોચના ટાયર પછી ઓટોમેટિક લોટ વધારો'
                  : 'Automatic lot progression beyond your top tier'}
              </p>
            </div>
            <button
              type="button"
              disabled={aiScalingLoading || busy}
              onClick={() => void handleRefreshAiAutoScaling()}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-2.5 py-1.5 text-xs font-semibold text-[#123B48] hover:bg-[#EAE0CE] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${aiScalingLoading ? 'animate-spin text-[#1E6B7B]' : ''}`}
              />
              <span>{language === 'gu' ? 'રીફ્રેશ' : 'Refresh'}</span>
            </button>
          </div>

          {/* 3 Risk Modes */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#EDE4D3] p-1">
            {(
              [
                { id: 'conservative', labelEn: 'Safe', labelGu: 'સુરક્ષિત' },
                { id: 'balanced', labelEn: 'Balanced', labelGu: 'સંતુલિત' },
                { id: 'growth', labelEn: 'Growth', labelGu: 'ગ્રોથ' },
              ] as const
            ).map((mode) => {
              const active = scalingRiskMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  disabled={aiScalingLoading || busy}
                  onClick={() => void handleRefreshAiAutoScaling(mode.id)}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition-all ${
                    active
                      ? 'bg-[#FAF5EB] text-[#123B48] shadow-sm'
                      : 'text-[#5A747C] hover:text-[#123B48]'
                  } disabled:opacity-60`}
                >
                  {language === 'gu' ? mode.labelGu : mode.labelEn}
                </button>
              );
            })}
          </div>

          {/* Step & Lot Summary */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#DFD4BF] bg-white/80 p-3">
              <div className="text-[11px] text-[#5A747C]">{copy.stepAmountLabel}</div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#123B48]">
                {aiScalingLoading ? '...' : `$${effectiveStepAmt}`}
              </div>
            </div>
            <div className="rounded-xl border border-[#DFD4BF] bg-white/80 p-3">
              <div className="text-[11px] text-[#5A747C]">{copy.stepIncrementLabel}</div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[#2D7A5E]">
                {aiScalingLoading ? '...' : `+${formatLot(effectiveStepInc)}L`}
              </div>
            </div>
          </div>

          {aiScalingError && <p className="text-xs text-rose-700">{aiScalingError}</p>}

          {/* Compact Custom $ Auto-Scaling Target Checker */}
          <div className="rounded-2xl border border-[#DFD4BF] bg-[#F4EEE2]/60 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#123B48]">
                {language === 'gu' ? 'કસ્ટમ $ ઓટો-સ્કેલ ચેક' : 'Custom $ Target Check'}
              </span>
              <div className="inline-flex rounded-lg bg-[#EDE4D3] p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setScaleInputMode('add');
                    setCustomScaleAmountInput('500');
                  }}
                  className={`rounded-md px-2 py-0.5 ${
                    scaleInputMode === 'add' ? 'bg-[#FAF5EB] text-[#123B48] shadow-xs' : 'text-[#5A747C]'
                  }`}
                >
                  +$ Add
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScaleInputMode('total');
                    const topMax =
                      sortedRules.length > 0 ? sortedRules[sortedRules.length - 1].maxBalance : 1299;
                    setCustomScaleAmountInput(String(Math.max(2000, Math.round(topMax + 700))));
                  }}
                  className={`rounded-md px-2 py-0.5 ${
                    scaleInputMode === 'total' ? 'bg-[#FAF5EB] text-[#123B48] shadow-xs' : 'text-[#5A747C]'
                  }`}
                >
                  Total $
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-[#5A747C]">
                  {scaleInputMode === 'add' ? '+$' : '$'}
                </span>
                <input
                  type="number"
                  min="0"
                  step="10"
                  value={customScaleAmountInput}
                  onChange={(e) => setCustomScaleAmountInput(e.target.value)}
                  className={`w-full rounded-xl border border-[#DFD4BF] bg-white py-1.5 pr-3 font-mono text-xs font-bold tabular-nums text-[#123B48] focus:border-[#1E6B7B] focus:outline-none ${
                    scaleInputMode === 'add' ? 'pl-7' : 'pl-6'
                  }`}
                />
              </div>
              <div className="text-right font-mono text-xs tabular-nums">
                <div className="font-bold text-[#164452]">
                  {formatLot(targetLotSuggestion.allowedLot)} Lot
                </div>
                <div className="text-[10px] text-[#5A747C]">
                  @ {formatUsd(effectiveScaleTargetBalance)}
                </div>
              </div>
            </div>
          </div>

          {/* Next 4 Brackets Preview */}
          <div className="space-y-1.5 border-t border-[#E5DAC6] pt-3">
            <div className="text-[11px] font-semibold text-[#5A747C]">
              {language === 'gu' ? 'આગળના ઓટો-સ્કેલ ટાયર્સ:' : 'Next Auto-Scale Brackets:'}
            </div>
            {autoScalePreview.map((row) => (
              <div
                key={row.minB}
                className="flex items-center justify-between rounded-lg bg-[#F4EEE2]/70 px-3 py-1.5 font-mono text-xs tabular-nums"
              >
                <span className="text-[#45636C]">
                  ${row.minB} – ${row.maxB}
                </span>
                <span className="font-bold text-[#123B48]">{formatLot(row.lot)} Lot</span>
              </div>
            ))}
          </div>

          {/* Optional Manual Override */}
          <div className="border-t border-[#E5DAC6] pt-2">
            <button
              type="button"
              onClick={() => setShowManualScalingEdit((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#5A747C] hover:text-[#123B48]"
            >
              <SlidersHorizontal className="h-3 w-3" />
              {showManualScalingEdit
                ? language === 'gu'
                  ? 'મેન્યુઅલ એડિટ છુપાવો'
                  : 'Hide Manual Override'
                : language === 'gu'
                  ? 'મેન્યુઅલ ફેરફાર (વૈકલ્પિક)'
                  : 'Manual Override (Optional)'}
            </button>

            {showManualScalingEdit && (
              <form onSubmit={handleSaveScaling} className="mt-3 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#5A747C]">
                      {copy.stepAmountLabel}
                    </label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={stepAmountInput}
                      onChange={(e) => setStepAmountInput(e.target.value)}
                      className="w-full rounded-xl border border-[#DFD4BF] bg-white px-3 py-1.5 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#5A747C]">
                      {copy.stepIncrementLabel}
                    </label>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={stepIncInput}
                      onChange={(e) => setStepIncInput(e.target.value)}
                      className="w-full rounded-xl border border-[#DFD4BF] bg-white px-3 py-1.5 text-xs font-mono tabular-nums"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] py-1.5 text-xs font-semibold text-[#123B48] hover:bg-[#EAE0CE]"
                >
                  {copy.saveChanges}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
