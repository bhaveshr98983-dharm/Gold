import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ModalPortal } from './ModalPortal';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Lock,
  Pencil,
  Plus,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  AiSuggestedPair,
  BrokerAccount,
  CashTransaction,
  ExtractedScreenshotTrade,
  Language,
  LotRuleTier,
  TradeDirection,
  TradeEntry,
} from '../types';
import { t } from '../utils/i18n';
import {
  loadCustomTradingPairs,
  mergeTradingPairs,
  PairCategory,
  saveCustomTradingPairs,
  TradingPairOption,
} from '../utils/tradingPairs';
import {
  classifyTradeRisk,
  computeBalanceBeforeDate,
  evaluateAccountLossLimits,
  evaluateDailyTargetWithCarryover,
  formatInr,
  formatLot,
  formatUsd,
  getLocalDateStr,
  isFivePercentDailyLoss,
  resolveAllowedLot,
  round2,
} from '../utils/tradingMath';

export interface TradeSavePayload {
  accountId: string;
  tradeDate: string;
  tradeTime?: string;
  pair: string;
  direction: TradeDirection;
  lotSize: number;
  openPrice?: number;
  closePrice?: number;
  allowedLotAtTrade: number;
  balanceBeforeTrade: number;
  pnlUsd: number;
  riskStatus: 'safe' | 'risky' | 'high_risk';
  isOvertrade: boolean;
  notes: string;
}

export interface TradeUpdatePatch {
  tradeDate: string;
  tradeTime?: string;
  pair?: string;
  direction: TradeDirection;
  lotSize: number;
  openPrice?: number;
  closePrice?: number;
  allowedLotAtTrade: number;
  balanceBeforeTrade: number;
  pnlUsd: number;
  riskStatus: 'safe' | 'risky' | 'high_risk';
  isOvertrade: boolean;
  notes: string;
}

interface LogTradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  account: BrokerAccount;
  trades: TradeEntry[];
  cashTransactions?: CashTransaction[];
  lotRules: LotRuleTier[];
  lotStepAmount: number;
  lotStepIncrement: number;
  usdToInrRate: number;
  language: Language;
  initialDate?: string;
  editingTrade?: TradeEntry | null;
  onSave: (payload: TradeSavePayload) => Promise<void>;
  onUpdate?: (tradeId: string, patch: TradeUpdatePatch) => Promise<void>;
  onCommitted?: (savedDate: string) => void;
}

interface BatchReviewRow extends ExtractedScreenshotTrade {
  id: string;
  selected: boolean;
}

type ModalMode = 'quick' | 'screenshot';

function getCreatedSeconds(val: unknown): number {
  if (val && typeof val === 'object' && 'seconds' in val) {
    const s = (val as { seconds?: unknown }).seconds;
    return typeof s === 'number' ? s : 0;
  }
  return 0;
}

function isValidScreenshotFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|bmp|avif|svg|heic|heif)$/i.test(file.name || '');
}

async function prepareScreenshotPayload(
  file: File
): Promise<{ imageBase64: string; mimeType: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) {
        reject(new Error('Screenshot file appears to be empty.'));
        return;
      }
      const img = new Image();
      img.onerror = () => {
        if (file.type && file.type.startsWith('image/') && file.size <= 4 * 1024 * 1024) {
          resolve({
            imageBase64: dataUrl,
            mimeType: file.type,
            previewUrl: dataUrl,
          });
          return;
        }
        reject(new Error('Unsupported or corrupted screenshot image. Please use PNG or JPG.'));
      };
      img.onload = () => {
        const maxDim = 2048;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({
            imageBase64: dataUrl,
            mimeType: file.type || 'image/jpeg',
            previewUrl: dataUrl,
          });
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.92);
        resolve({
          imageBase64: compressedUrl,
          mimeType: 'image/jpeg',
          previewUrl: compressedUrl,
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

const QUICK_PAIRS = ['XAUUSD', 'EURUSD', 'GBPUSD', 'BTCUSD'];

export const LogTradeModal: React.FC<LogTradeModalProps> = ({
  isOpen,
  onClose,
  account,
  trades,
  cashTransactions = [],
  lotRules,
  lotStepAmount,
  lotStepIncrement,
  usdToInrRate,
  language,
  initialDate,
  editingTrade = null,
  onSave,
  onUpdate,
  onCommitted,
}) => {
  const copy = t(language);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const amountInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<ModalMode>('quick');
  const [showMoreDetails, setShowMoreDetails] = useState(false);

  const [activeEditingTrade, setActiveEditingTrade] = useState<TradeEntry | null>(editingTrade);
  const [tradeDate, setTradeDate] = useState(initialDate || getLocalDateStr());
  const [tradeTime, setTradeTime] = useState('');
  const [pair, setPair] = useState('XAUUSD');
  const [pairCategory, setPairCategory] = useState<PairCategory>('all');
  const [customPairs, setCustomPairs] = useState<TradingPairOption[]>(() => loadCustomTradingPairs());
  const [showAiPairBar, setShowAiPairBar] = useState(false);
  const [aiPairQuery, setAiPairQuery] = useState('');
  const [aiPairLoading, setAiPairLoading] = useState(false);
  const [aiPairError, setAiPairError] = useState('');
  const [aiSuggestedPairs, setAiSuggestedPairs] = useState<AiSuggestedPair[]>([]);

  const [direction, setDirection] = useState<TradeDirection>('BUY');
  const [openPriceStr, setOpenPriceStr] = useState('');
  const [closePriceStr, setClosePriceStr] = useState('');
  const [outcome, setOutcome] = useState<'profit' | 'loss'>('profit');
  const [amountStr, setAmountStr] = useState('1.00');
  const [lotStr, setLotStr] = useState('0.01');
  const [notes, setNotes] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [justSavedMsg, setJustSavedMsg] = useState('');

  // AI Screenshot Scanner State
  const [aiScanning, setAiScanning] = useState(false);
  const [aiScanError, setAiScanError] = useState('');
  const [aiScanSummary, setAiScanSummary] = useState('');
  const [screenshotPreview, setScreenshotPreview] = useState('');
  const [batchRows, setBatchRows] = useState<BatchReviewRow[]>([]);
  const [dragActive, setDragActive] = useState(false);

  const allPairs = useMemo(() => mergeTradingPairs(customPairs), [customPairs]);
  const filteredPairOptions = useMemo(() => {
    if (pairCategory === 'all') return allPairs;
    return allPairs.filter((p) => p.category === pairCategory);
  }, [allPairs, pairCategory]);

  const applyTradeToForm = useCallback((tr: TradeEntry | null, fallbackDate?: string) => {
    setActiveEditingTrade(tr);
    if (tr) {
      setTradeDate(tr.tradeDate);
      setTradeTime(tr.tradeTime || '');
      setPair(tr.pair || 'XAUUSD');
      setDirection(tr.direction);
      setOpenPriceStr(tr.openPrice && tr.openPrice > 0 ? String(tr.openPrice) : '');
      setClosePriceStr(tr.closePrice && tr.closePrice > 0 ? String(tr.closePrice) : '');
      setOutcome(tr.pnlUsd >= 0 ? 'profit' : 'loss');
      setAmountStr(Math.abs(tr.pnlUsd).toFixed(2));
      setLotStr(tr.lotSize.toFixed(2));
      setNotes(tr.notes || '');
      setAcknowledged(false);
      setErrorMsg('');
      setJustSavedMsg('');
      setShowMoreDetails(
        Boolean(tr.tradeTime || (tr.openPrice && tr.openPrice > 0) || (tr.closePrice && tr.closePrice > 0) || tr.notes)
      );
      setMode('quick');
    } else {
      setTradeDate(fallbackDate || getLocalDateStr());
      setTradeTime('');
      setPair('XAUUSD');
      setDirection('BUY');
      setOpenPriceStr('');
      setClosePriceStr('');
      setOutcome('profit');
      setAmountStr('1.00');
      setLotStr('0.01');
      setNotes('');
      setAcknowledged(false);
      setErrorMsg('');
      setJustSavedMsg('');
      setShowMoreDetails(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    applyTradeToForm(editingTrade, initialDate);
    setMode('quick');
    setAiScanning(false);
    setAiScanError('');
    setAiScanSummary('');
    setScreenshotPreview('');
    setBatchRows([]);
    setShowAiPairBar(false);
    setAiPairError('');

    // Focus amount input smoothly once modal pops in
    const timer = window.setTimeout(() => {
      amountInputRef.current?.focus();
      amountInputRef.current?.select();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [isOpen, initialDate, editingTrade, applyTradeToForm]);

  // Escape key to close & body scroll lock for clean popup behavior
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, submitting]);

  const handleAiSuggestPairs = async () => {
    setAiPairLoading(true);
    setAiPairError('');
    try {
      const res = await fetch('/api/ai/suggest-pairs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: aiPairQuery.trim(),
          category: pairCategory,
          language,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        pairs?: AiSuggestedPair[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to fetch AI trading pairs.');
      }
      const list = Array.isArray(data.pairs) ? data.pairs : [];
      setAiSuggestedPairs(list);

      if (list.length > 0) {
        const mapped: TradingPairOption[] = list.map((p) => ({
          symbol: p.symbol.trim().toUpperCase(),
          name: p.name,
          nameGu: p.name,
          category: p.category,
          lotTip: p.lotTip,
        }));
        setCustomPairs((prev) => {
          const bySym = new Map<string, TradingPairOption>();
          prev.forEach((item) => bySym.set(item.symbol.toUpperCase(), item));
          mapped.forEach((item) => bySym.set(item.symbol.toUpperCase(), item));
          const merged = Array.from(bySym.values());
          saveCustomTradingPairs(merged);
          return merged;
        });
      }
    } catch (err) {
      setAiPairError(err instanceof Error ? err.message : 'Unable to suggest pairs.');
    } finally {
      setAiPairLoading(false);
    }
  };

  const applyExtractedToSingleForm = useCallback((item: ExtractedScreenshotTrade) => {
    setActiveEditingTrade(null);
    setTradeDate(item.tradeDate);
    setTradeTime(item.tradeTime || '');
    setPair(item.pair || 'XAUUSD');
    setDirection(item.direction);
    setOpenPriceStr(item.openPrice > 0 ? String(item.openPrice) : '');
    setClosePriceStr(item.closePrice > 0 ? String(item.closePrice) : '');
    setOutcome(item.pnlUsd >= 0 ? 'profit' : 'loss');
    setAmountStr(Math.abs(item.pnlUsd).toFixed(2));
    setLotStr(item.lotSize.toFixed(2));
    setNotes(item.notes || '');
    setAcknowledged(false);
    setErrorMsg('');
    setShowMoreDetails(
      Boolean(item.tradeTime || item.openPrice > 0 || item.closePrice > 0 || item.notes)
    );
    setMode('quick');
  }, []);

  const handleScanScreenshotFile = useCallback(
    async (file: File) => {
      if (aiScanning) return;
      if (!isValidScreenshotFile(file)) {
        setAiScanError(
          language === 'gu'
            ? 'કૃપા કરીને માન્ય ઈમેજ / સ્ક્રીનશોટ ફાઈલ (PNG, JPG, WebP) પસંદ કરો.'
            : 'Please select a valid image or screenshot file (PNG, JPG, WebP).'
        );
        return;
      }

      setMode('screenshot');
      setAiScanning(true);
      setAiScanError('');
      setAiScanSummary('');
      setBatchRows([]);
      setErrorMsg('');

      try {
        const prepared = await prepareScreenshotPayload(file);
        setScreenshotPreview(prepared.previewUrl);

        const res = await fetch('/api/ai/parse-trade-screenshot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: prepared.imageBase64,
            mimeType: prepared.mimeType,
            defaultDate: tradeDate,
            language,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          detectedSummary?: string;
          trades?: ExtractedScreenshotTrade[];
        };

        if (!res.ok) {
          throw new Error(data.error || `Server error (${res.status}) while scanning screenshot.`);
        }

        const extracted = Array.isArray(data.trades) ? data.trades : [];
        if (extracted.length === 0) {
          throw new Error(
            language === 'gu'
              ? 'ફોટોમાં કોઈ ટ્રેડ એન્ટ્રી મળી નથી. સ્પષ્ટ ટ્રેડ હિસ્ટ્રી સ્ક્રીનશોટ અપલોડ કરો.'
              : 'No trade entries were detected in this screenshot. Try a clearer crop of your trade row(s).'
          );
        }

        if (extracted.length === 1) {
          applyExtractedToSingleForm(extracted[0]);
          setAiScanSummary(
            data.detectedSummary ||
              (language === 'gu'
                ? '1 ટ્રેડ ઓળખાયો — વિગતો ઓટો-ફિલ થઈ ગઈ છે, તપાસીને Save કરો.'
                : 'Detected 1 trade — fields auto-filled, review and click Save.')
          );
        } else {
          setAiScanSummary(
            data.detectedSummary || `Detected ${extracted.length} trade(s) from screenshot.`
          );
          setBatchRows(
            extracted.map((tr, idx) => ({
              ...tr,
              id: `ai_row_${idx}_${Date.now()}`,
              selected: true,
            }))
          );
        }
      } catch (err) {
        setAiScanError(err instanceof Error ? err.message : 'Unable to analyze screenshot.');
      } finally {
        setAiScanning(false);
      }
    },
    [aiScanning, tradeDate, language, applyExtractedToSingleForm]
  );

  // Support Ctrl+V / Cmd+V screenshot paste while modal is open
  useEffect(() => {
    if (!isOpen) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/') || item.kind === 'file') {
          const blob = item.getAsFile();
          if (blob && isValidScreenshotFile(blob)) {
            e.preventDefault();
            void handleScanScreenshotFile(blob);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen, handleScanScreenshotFile]);

  const accountTrades = useMemo(
    () => trades.filter((tr) => tr.accountId === account.id),
    [trades, account.id]
  );

  const accountCash = useMemo(
    () => cashTransactions.filter((tx) => tx.accountId === account.id),
    [cashTransactions, account.id]
  );

  const parsedAmount = Math.abs(parseFloat(amountStr) || 0);
  const signedPnl = outcome === 'profit' ? round2(parsedAmount) : round2(-parsedAmount);
  const parsedOpenPrice = parseFloat(openPriceStr);
  const parsedClosePrice = parseFloat(closePriceStr);

  const evaluation = useMemo(() => {
    const otherTrades = activeEditingTrade
      ? accountTrades.filter((tr) => tr.id !== activeEditingTrade.id)
      : accountTrades;

    const startOfDayBal = computeBalanceBeforeDate(
      account.openingBalance,
      otherTrades,
      tradeDate,
      accountCash
    );

    const sameDayOthersSorted = otherTrades
      .filter((tr) => tr.tradeDate === tradeDate)
      .sort((a, b) => getCreatedSeconds(a.createdAt) - getCreatedSeconds(b.createdAt));

    const editCreatedSec = activeEditingTrade
      ? getCreatedSeconds(activeEditingTrade.createdAt)
      : Infinity;
    const priorTradesOnDay =
      activeEditingTrade && activeEditingTrade.tradeDate === tradeDate && editCreatedSec > 0
        ? sameDayOthersSorted.filter((tr) => getCreatedSeconds(tr.createdAt) <= editCreatedSec)
        : sameDayOthersSorted;

    const entryNumber = activeEditingTrade
      ? priorTradesOnDay.length + 1
      : sameDayOthersSorted.length + 1;

    const priorDayNetPnl = round2(priorTradesOnDay.reduce((s, tr) => s + tr.pnlUsd, 0));
    const fullSameDayOtherNet = round2(sameDayOthersSorted.reduce((s, tr) => s + tr.pnlUsd, 0));
    const balanceBeforeThisTrade = round2(startOfDayBal + priorDayNetPnl);

    const lotRes = resolveAllowedLot(
      balanceBeforeThisTrade,
      lotRules,
      lotStepAmount,
      lotStepIncrement
    );
    const enteredLot = Math.max(0.01, parseFloat(lotStr) || 0.01);
    const lotRiskStatus = classifyTradeRisk(enteredLot, lotRes.allowedLot);

    const projectedDayNetPnl = round2(
      (activeEditingTrade && activeEditingTrade.tradeDate === tradeDate
        ? priorDayNetPnl
        : fullSameDayOtherNet) + signedPnl
    );
    const triggersFivePctLoss = isFivePercentDailyLoss(startOfDayBal, projectedDayNetPnl);
    const effectiveRiskStatus =
      triggersFivePctLoss && lotRiskStatus === 'safe' ? 'risky' : lotRiskStatus;

    const carryoverEval = evaluateDailyTargetWithCarryover(
      account,
      otherTrades,
      tradeDate,
      accountCash
    );
    const dailyTargetUsd = carryoverEval.adjustedTargetUsd;
    const isOvertrade =
      dailyTargetUsd === 0
        ? carryoverEval.carryoverCreditInUsd > 0 && priorTradesOnDay.length > 0
        : priorDayNetPnl >= dailyTargetUsd;

    const lossLimitEval = evaluateAccountLossLimits(
      account,
      otherTrades,
      tradeDate,
      accountCash
    );
    const simulatedWithNewTrade: TradeEntry[] = [
      ...otherTrades,
      {
        id: '__projected__',
        userId: account.userId,
        accountId: account.id,
        tradeDate,
        pair: pair || 'XAUUSD',
        direction,
        lotSize: enteredLot,
        allowedLotAtTrade: lotRes.allowedLot,
        balanceBeforeTrade: balanceBeforeThisTrade,
        pnlUsd: signedPnl,
        riskStatus: effectiveRiskStatus,
        isOvertrade,
        notes,
      },
    ];
    const projectedLossEval = evaluateAccountLossLimits(
      account,
      simulatedWithNewTrade,
      tradeDate,
      accountCash
    );

    return {
      startOfDayBal,
      sameDayTrades: sameDayOthersSorted,
      entryNumber,
      priorDayNetPnl,
      projectedDayNetPnl,
      balanceBeforeThisTrade,
      allowedLot: lotRes.allowedLot,
      matchedRangeLabel: lotRes.matchedRangeLabel,
      enteredLot,
      lotRiskStatus,
      triggersFivePctLoss,
      effectiveRiskStatus,
      dailyTargetUsd,
      isOvertrade,
      lossLimitEval,
      projectedLossEval,
    };
  }, [
    account,
    accountTrades,
    accountCash,
    tradeDate,
    lotRules,
    lotStepAmount,
    lotStepIncrement,
    lotStr,
    activeEditingTrade,
    signedPnl,
    pair,
    direction,
    notes,
  ]);

  const batchEvaluations = useMemo(() => {
    if (batchRows.length === 0)
      return new Map<
        string,
        { allowedLot: number; riskStatus: 'safe' | 'risky' | 'high_risk'; isOvertrade: boolean; is5PctLoss: boolean }
      >();

    const map = new Map<
      string,
      { allowedLot: number; riskStatus: 'safe' | 'risky' | 'high_risk'; isOvertrade: boolean; is5PctLoss: boolean }
    >();
    const simulatedTrades: TradeEntry[] = [...accountTrades];

    for (const row of batchRows) {
      const startOfDayBal = computeBalanceBeforeDate(
        account.openingBalance,
        simulatedTrades,
        row.tradeDate,
        accountCash
      );
      const sameDayExisting = simulatedTrades.filter((t) => t.tradeDate === row.tradeDate);
      const priorDayNet = round2(sameDayExisting.reduce((s, t) => s + t.pnlUsd, 0));
      const balBefore = round2(startOfDayBal + priorDayNet);

      const lotRes = resolveAllowedLot(balBefore, lotRules, lotStepAmount, lotStepIncrement);
      const lotRisk = classifyTradeRisk(row.lotSize, lotRes.allowedLot);
      const projectedDayNet = round2(priorDayNet + row.pnlUsd);
      const is5Pct = isFivePercentDailyLoss(startOfDayBal, projectedDayNet);
      const effRisk = is5Pct && lotRisk === 'safe' ? 'risky' : lotRisk;

      const carryoverEval = evaluateDailyTargetWithCarryover(
        account,
        simulatedTrades,
        row.tradeDate,
        accountCash
      );
      const targetUsd = carryoverEval.adjustedTargetUsd;
      const isOvertrade =
        targetUsd === 0
          ? carryoverEval.carryoverCreditInUsd > 0 && sameDayExisting.length > 0
          : priorDayNet >= targetUsd;

      map.set(row.id, {
        allowedLot: lotRes.allowedLot,
        riskStatus: effRisk,
        isOvertrade,
        is5PctLoss: is5Pct,
      });

      if (row.selected) {
        simulatedTrades.push({
          id: row.id,
          userId: account.userId,
          accountId: account.id,
          tradeDate: row.tradeDate,
          tradeTime: row.tradeTime,
          pair: row.pair,
          direction: row.direction,
          lotSize: row.lotSize,
          openPrice: row.openPrice,
          closePrice: row.closePrice,
          allowedLotAtTrade: lotRes.allowedLot,
          balanceBeforeTrade: balBefore,
          pnlUsd: row.pnlUsd,
          riskStatus: effRisk,
          isOvertrade,
          notes: row.notes,
        });
      }
    }
    return map;
  }, [batchRows, account, accountTrades, accountCash, lotRules, lotStepAmount, lotStepIncrement]);

  if (!isOpen) return null;

  const isBlockedByLossStop = !activeEditingTrade && evaluation.lossLimitEval.isTradingStopped;
  const willTriggerLossStop =
    !activeEditingTrade &&
    !evaluation.lossLimitEval.isTradingStopped &&
    evaluation.projectedLossEval.isTradingStopped;
  const needsAcknowledge =
    evaluation.effectiveRiskStatus !== 'safe' || evaluation.isOvertrade || willTriggerLossStop;
  const selectedBatchRows = batchRows.filter((r) => r.selected);

  const resetScannerAndTransientState = () => {
    setScreenshotPreview('');
    setAiScanSummary('');
    setAiScanError('');
    setBatchRows([]);
    setAcknowledged(false);
    setErrorMsg('');
  };

  const submitTrade = async (keepOpenForNext: boolean) => {
    if (isBlockedByLossStop) {
      setErrorMsg(
        language === 'gu'
          ? 'લોસ લિમિટ આવી ગઈ હોવાથી ટ્રેડિંગ બંધ (LOCKED) છે. નવો ટ્રેડ ઉમેરવા લિમિટ એડિટ કરો.'
          : 'Trading is stopped because your daily or overall loss limit was hit. Adjust limits to unlock.'
      );
      return;
    }
    if (amountStr.trim() === '' || (!Number.isFinite(parseFloat(amountStr)) && amountStr !== '0')) {
      setErrorMsg(
        language === 'gu'
          ? 'કૃપા કરીને નફો અથવા નુકસાનની માન્ય રકમ ($) દાખલ કરો.'
          : 'Enter a valid profit or loss amount ($).'
      );
      return;
    }
    if (needsAcknowledge && !acknowledged) {
      setErrorMsg(copy.acknowledgeRisk);
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    setJustSavedMsg('');
    try {
      const cleanOpen =
        Number.isFinite(parsedOpenPrice) && parsedOpenPrice > 0 ? parsedOpenPrice : undefined;
      const cleanClose =
        Number.isFinite(parsedClosePrice) && parsedClosePrice > 0 ? parsedClosePrice : undefined;
      const activePair = pair.trim().toUpperCase() || 'XAUUSD';

      if (activeEditingTrade && onUpdate) {
        await onUpdate(activeEditingTrade.id, {
          tradeDate,
          tradeTime: tradeTime.trim(),
          pair: activePair,
          direction,
          lotSize: evaluation.enteredLot,
          openPrice: cleanOpen ?? 0,
          closePrice: cleanClose ?? 0,
          allowedLotAtTrade: evaluation.allowedLot,
          balanceBeforeTrade: evaluation.balanceBeforeThisTrade,
          pnlUsd: signedPnl,
          riskStatus: evaluation.effectiveRiskStatus,
          isOvertrade: evaluation.isOvertrade,
          notes,
        });
        onCommitted?.(tradeDate);
        resetScannerAndTransientState();
        applyTradeToForm(null, tradeDate);
        onClose();
      } else {
        const savedIndex = evaluation.entryNumber;
        await onSave({
          accountId: account.id,
          tradeDate,
          tradeTime: tradeTime.trim() || undefined,
          pair: activePair,
          direction,
          lotSize: evaluation.enteredLot,
          openPrice: cleanOpen,
          closePrice: cleanClose,
          allowedLotAtTrade: evaluation.allowedLot,
          balanceBeforeTrade: evaluation.balanceBeforeThisTrade,
          pnlUsd: signedPnl,
          riskStatus: evaluation.effectiveRiskStatus,
          isOvertrade: evaluation.isOvertrade,
          notes,
        });

        onCommitted?.(tradeDate);

        if (keepOpenForNext) {
          resetScannerAndTransientState();
          setAmountStr('');
          setNotes('');
          setTradeTime('');
          setOpenPriceStr('');
          setClosePriceStr('');
          setJustSavedMsg(
            language === 'gu'
              ? `એન્ટ્રી #${savedIndex} સેવ થઈ — હવે #${savedIndex + 1} દાખલ કરો`
              : `Saved Entry #${savedIndex} — Ready for #${savedIndex + 1}`
          );
          window.setTimeout(() => amountInputRef.current?.focus(), 40);
        } else {
          resetScannerAndTransientState();
          applyTradeToForm(null, tradeDate);
          onClose();
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save trade.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveBatchSelected = async () => {
    if (selectedBatchRows.length === 0 || isBlockedByLossStop) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const runningTrades: TradeEntry[] = [...accountTrades];
      let latestBatchDate = tradeDate;
      for (const row of selectedBatchRows) {
        if (row.tradeDate) latestBatchDate = row.tradeDate;
        const startOfDayBal = computeBalanceBeforeDate(
          account.openingBalance,
          runningTrades,
          row.tradeDate,
          accountCash
        );
        const sameDayExisting = runningTrades.filter((t) => t.tradeDate === row.tradeDate);
        const priorDayNet = round2(sameDayExisting.reduce((s, t) => s + t.pnlUsd, 0));
        const balBefore = round2(startOfDayBal + priorDayNet);

        const lotRes = resolveAllowedLot(balBefore, lotRules, lotStepAmount, lotStepIncrement);
        const safeLot = Math.max(0.01, round2(row.lotSize || 0.01));
        const lotRisk = classifyTradeRisk(safeLot, lotRes.allowedLot);
        const projectedDayNet = round2(priorDayNet + row.pnlUsd);
        const is5Pct = isFivePercentDailyLoss(startOfDayBal, projectedDayNet);
        const effRisk = is5Pct && lotRisk === 'safe' ? 'risky' : lotRisk;

        const carryoverEval = evaluateDailyTargetWithCarryover(
          account,
          runningTrades,
          row.tradeDate,
          accountCash
        );
        const targetUsd = carryoverEval.adjustedTargetUsd;
        const isOvertrade =
          targetUsd === 0
            ? carryoverEval.carryoverCreditInUsd > 0 && sameDayExisting.length > 0
            : priorDayNet >= targetUsd;

        await onSave({
          accountId: account.id,
          tradeDate: row.tradeDate,
          tradeTime: row.tradeTime?.trim() || undefined,
          pair: row.pair?.trim().toUpperCase() || 'XAUUSD',
          direction: row.direction,
          lotSize: safeLot,
          openPrice: row.openPrice > 0 ? row.openPrice : undefined,
          closePrice: row.closePrice > 0 ? row.closePrice : undefined,
          allowedLotAtTrade: lotRes.allowedLot,
          balanceBeforeTrade: balBefore,
          pnlUsd: round2(row.pnlUsd),
          riskStatus: effRisk,
          isOvertrade,
          notes: row.notes || 'AI Screenshot Import',
        });

        runningTrades.push({
          id: `saved_${row.id}`,
          userId: account.userId,
          accountId: account.id,
          tradeDate: row.tradeDate,
          tradeTime: row.tradeTime,
          pair: row.pair || 'XAUUSD',
          direction: row.direction,
          lotSize: safeLot,
          openPrice: row.openPrice,
          closePrice: row.closePrice,
          allowedLotAtTrade: lotRes.allowedLot,
          balanceBeforeTrade: balBefore,
          pnlUsd: round2(row.pnlUsd),
          riskStatus: effRisk,
          isOvertrade,
          notes: row.notes,
        });
      }
      onCommitted?.(latestBatchDate);
      setBatchRows([]);
      setScreenshotPreview('');
      setAiScanSummary('');
      setMode('quick');
      setJustSavedMsg(
        language === 'gu'
          ? `સ્ક્રીનશોટમાંથી ${selectedBatchRows.length} ટ્રેડ્સ ઉમેરાઈ ગયા!`
          : `Added ${selectedBatchRows.length} trades from screenshot!`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save extracted trades.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitTrade(false);
  };

  return (
    <ModalPortal
      onClose={onClose}
      closeOnBackdrop={!submitting}
      backdropClassName="animate-backdrop-fade bg-[#0C252E]/60 backdrop-blur-sm"
      ariaLabelledBy="log-trade-title"
    >
      <div className="animate-modal-pop my-auto flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-[22px] sm:rounded-[26px] border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] text-[var(--t-text,#133A46)] shadow-[0_28px_70px_rgba(10,36,44,0.34)]">
        {/* Clean Deep-Teal Pop-up Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 bg-[#164452] px-5 py-4 text-[#FAF5EB]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2
                id="log-trade-title"
                className="font-editorial inline-flex items-center gap-1.5 truncate text-xl font-bold tracking-tight text-[#FAF5EB]"
              >
                {activeEditingTrade && <Pencil className="h-4 w-4 text-[#F7D9A8]" />}
                {activeEditingTrade ? copy.editTrade : copy.logTrade}
              </h2>
              <span className="shrink-0 rounded-md bg-[#F7D9A8] px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#133A46]">
                #{evaluation.entryNumber}
              </span>
              {activeEditingTrade && (
                <button
                  type="button"
                  onClick={() => applyTradeToForm(null, tradeDate)}
                  className="shrink-0 rounded-md border border-white/25 bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-[#FAF5EB] hover:bg-white/20 whitespace-nowrap"
                >
                  {copy.aiSwitchNewEntry}
                </button>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-[#C7DCE0]">
              {account.accountLabel} · {copy.currentBalance}:{' '}
              <span className="font-mono font-semibold tabular-nums text-[#F7D9A8]">
                {formatUsd(evaluation.balanceBeforeThisTrade)}
              </span>{' '}
              <span className="opacity-80">
                ({formatInr(evaluation.balanceBeforeThisTrade, usdToInrRate)})
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/10 text-[#FAF5EB] transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-[#F7D9A8]"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs: Quick Entry vs AI Screenshot */}
        <div className="shrink-0 border-b border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/60 px-5 py-2.5">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--t-subtle,#EFE7D6)] p-1">
            <button
              type="button"
              onClick={() => setMode('quick')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                mode === 'quick'
                  ? 'bg-[var(--t-surface,#FAF5EB)] text-[var(--t-text,#133A46)] shadow-sm'
                  : 'text-[var(--t-muted,#5A747C)] hover:text-[var(--t-text,#133A46)]'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              {language === 'gu' ? 'ઝડપી એન્ટ્રી' : 'Quick Entry'}
            </button>
            <button
              type="button"
              onClick={() => setMode('screenshot')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-all whitespace-nowrap ${
                mode === 'screenshot'
                  ? 'bg-[var(--t-surface,#FAF5EB)] text-[var(--t-text,#133A46)] shadow-sm'
                  : 'text-[var(--t-muted,#5A747C)] hover:text-[var(--t-text,#133A46)]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-[#E5954B]" />
              {language === 'gu' ? 'AI સ્ક્રીનશોટ' : 'AI Screenshot'}
              {batchRows.length > 0 && (
                <span className="rounded bg-[#164452] px-1.5 py-0.5 font-mono text-[10px] text-[#F7D9A8]">
                  {batchRows.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {mode === 'screenshot' ? (
            <div className="space-y-4">
              {/* Drag & Drop / Upload / Ctrl+V Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleScanScreenshotFile(file);
                }}
                className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
                  dragActive
                    ? 'border-[#1E6B7B] bg-[#1E6B7B]/10'
                    : 'border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/45'
                }`}
              >
                <input
                  id="ai-screenshot-file-input"
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  disabled={aiScanning}
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleScanScreenshotFile(file);
                    e.target.value = '';
                  }}
                />
                <div className="mx-auto mb-2.5 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#164452] text-[#F7D9A8]">
                  {aiScanning ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <Camera className="h-5 w-5" />
                  )}
                </div>
                <h3 className="text-sm font-bold">{copy.aiScreenshotTitle}</h3>
                <p className="mx-auto mt-1 max-w-sm text-xs text-[var(--t-muted,#5A747C)]">
                  {copy.aiScreenshotDesc}
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <label
                    htmlFor="ai-screenshot-file-input"
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[var(--t-btn-bg,#164452)] px-4 py-2 text-xs font-semibold text-[var(--t-btn-text,#FAF5EB)] transition-opacity hover:opacity-90 whitespace-nowrap ${
                      aiScanning ? 'pointer-events-none opacity-50' : ''
                    }`}
                  >
                    {aiScanning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {aiScanning ? copy.aiScanningScreenshot : copy.aiUploadScreenshot}
                  </label>
                  <button
                    type="button"
                    onClick={() => setMode('quick')}
                    className="rounded-xl border border-[var(--t-border,#E5DAC6)] px-3.5 py-2 text-xs font-semibold hover:bg-[var(--t-subtle,#EFE7D6)] whitespace-nowrap"
                  >
                    {language === 'gu' ? 'મેન્યુઅલ ફોર્મ' : 'Back to Form'}
                  </button>
                </div>
              </div>

              {(screenshotPreview || aiScanSummary || aiScanError) && (
                <div className="flex items-center gap-3 rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/50 p-3">
                  {screenshotPreview && (
                    <img
                      src={screenshotPreview}
                      alt="Uploaded trade screenshot"
                      className="h-12 w-12 shrink-0 rounded-lg border border-[var(--t-border,#E5DAC6)] object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1 text-xs break-words">
                    {aiScanError ? (
                      <p className="font-medium text-rose-700">{aiScanError}</p>
                    ) : aiScanning ? (
                      <p className="font-medium text-[#1E6B7B]">{copy.aiScanningScreenshot}</p>
                    ) : (
                      <p className="font-semibold text-emerald-700">{aiScanSummary}</p>
                    )}
                  </div>
                  {screenshotPreview && !aiScanning && (
                    <button
                      type="button"
                      onClick={() => {
                        setScreenshotPreview('');
                        setAiScanSummary('');
                        setAiScanError('');
                        setBatchRows([]);
                      }}
                      className="shrink-0 text-xs font-semibold text-[var(--t-muted,#5A747C)] hover:text-[var(--t-text,#133A46)]"
                    >
                      Clear
                    </button>
                  )}
                </div>
              )}

              {/* Multi-Trade AI Batch Review List */}
              {batchRows.length > 0 && (
                <div className="space-y-3 rounded-2xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/40 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold">
                        {batchRows.length} Trades Detected
                      </h4>
                      <p className="text-[11px] text-[var(--t-muted,#5A747C)]">
                        Edit inline or open any row in Quick Entry.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={submitting || selectedBatchRows.length === 0 || isBlockedByLossStop}
                      onClick={() => void handleSaveBatchSelected()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-40 whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {copy.aiSaveAllSelected} ({selectedBatchRows.length})
                    </button>
                  </div>

                  <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                    {batchRows.map((row, idx) => {
                      const ev = batchEvaluations.get(row.id);
                      return (
                        <div
                          key={row.id}
                          className={`rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] p-2.5 text-xs transition-opacity ${
                            row.selected ? 'opacity-100' : 'opacity-55'
                          }`}
                        >
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold">
                              <input
                                type="checkbox"
                                checked={row.selected}
                                onChange={(e) =>
                                  setBatchRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id ? { ...r, selected: e.target.checked } : r
                                    )
                                  )
                                }
                                className="h-3.5 w-3.5 rounded accent-[#164452]"
                              />
                              <span>#{idx + 1}</span>
                              {ev && (
                                <span
                                  className={`font-mono text-[10px] font-bold ${
                                    ev.riskStatus === 'high_risk' || ev.isOvertrade
                                      ? 'text-rose-700'
                                      : ev.riskStatus === 'risky'
                                        ? 'text-amber-700'
                                        : 'text-emerald-700'
                                  }`}
                                >
                                  {ev.riskStatus.toUpperCase()}
                                  {ev.isOvertrade ? ' · OVERTRADE' : ''}
                                  {ev.is5PctLoss ? ' · 5%+ LOSS' : ''}
                                </span>
                              )}
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                applyExtractedToSingleForm(row);
                                setBatchRows((prev) => prev.filter((r) => r.id !== row.id));
                              }}
                              className="rounded-lg border border-[var(--t-border,#E5DAC6)] px-2 py-0.5 text-[11px] font-semibold hover:bg-[var(--t-subtle,#EFE7D6)]"
                            >
                              Edit in Form
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                            <input
                              type="text"
                              value={row.pair}
                              maxLength={20}
                              onChange={(e) =>
                                setBatchRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, pair: e.target.value.toUpperCase() } : r
                                  )
                                )
                              }
                              className="rounded-lg border border-[var(--t-border,#E5DAC6)] bg-transparent px-2 py-1 font-mono text-[11px] font-semibold uppercase"
                            />
                            <input
                              type="date"
                              value={row.tradeDate}
                              onChange={(e) =>
                                setBatchRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id ? { ...r, tradeDate: e.target.value } : r
                                  )
                                )
                              }
                              className="rounded-lg border border-[var(--t-border,#E5DAC6)] bg-transparent px-2 py-1 font-mono text-[11px]"
                            />
                            <select
                              value={row.direction}
                              onChange={(e) =>
                                setBatchRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id
                                      ? { ...r, direction: e.target.value as TradeDirection }
                                      : r
                                  )
                                )
                              }
                              className="rounded-lg border border-[var(--t-border,#E5DAC6)] bg-transparent px-2 py-1 font-mono text-[11px] font-semibold"
                            >
                              <option value="BUY">BUY</option>
                              <option value="SELL">SELL</option>
                            </select>
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              value={row.lotSize}
                              onChange={(e) =>
                                setBatchRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id
                                      ? { ...r, lotSize: parseFloat(e.target.value) || 0.01 }
                                      : r
                                  )
                                )
                              }
                              className="rounded-lg border border-[var(--t-border,#E5DAC6)] bg-transparent px-2 py-1 font-mono text-[11px]"
                            />
                            <input
                              type="number"
                              step="0.01"
                              value={row.pnlUsd}
                              onChange={(e) =>
                                setBatchRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id
                                      ? { ...r, pnlUsd: parseFloat(e.target.value) || 0 }
                                      : r
                                  )
                                )
                              }
                              className={`rounded-lg border border-[var(--t-border,#E5DAC6)] bg-transparent px-2 py-1 font-mono text-[11px] font-bold ${
                                row.pnlUsd >= 0 ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <form id="log-trade-quick-form" onSubmit={handleSubmit} className="space-y-4">
              {/* AI Auto-Fill Confirmation Strip */}
              {aiScanSummary && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-900">
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    {aiScanSummary}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAiScanSummary('')}
                    className="shrink-0 text-[11px] font-semibold underline"
                  >
                    OK
                  </button>
                </div>
              )}

              {/* Success Feedback When Using Save & Add Next */}
              {justSavedMsg && (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{justSavedMsg}</span>
                </div>
              )}

              {/* Same-Day Existing Entries Strip (Compact Click-to-Edit) */}
              {evaluation.sameDayTrades.length > 0 && (
                <div className="rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/55 px-3 py-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">
                      {tradeDate} · {evaluation.sameDayTrades.length} logged
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        evaluation.priorDayNetPnl >= 0 ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      Net: {formatUsd(evaluation.priorDayNetPnl, true)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex gap-1.5 overflow-x-auto pb-0.5 font-mono text-[11px] tabular-nums">
                    {evaluation.sameDayTrades.map((tr, idx) => (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() => applyTradeToForm(tr)}
                        title={copy.editTrade}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-0.5 transition-colors ${
                          activeEditingTrade?.id === tr.id
                            ? 'ring-2 ring-[#164452]'
                            : ''
                        } ${
                          tr.pnlUsd >= 0
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-rose-300 bg-rose-50 text-rose-700'
                        }`}
                      >
                        <span>
                          #{idx + 1} {tr.pair || 'XAUUSD'} {formatUsd(tr.pnlUsd, true)}
                        </span>
                        <Pencil className="h-2.5 w-2.5 opacity-70" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Loss Stop / Risk Banners (Only Shown When Active) */}
              {isBlockedByLossStop && (
                <div className="flex items-start gap-2.5 rounded-xl border-2 border-rose-500 bg-rose-50 p-3 text-xs text-rose-950">
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                  <div>
                    <p className="font-bold text-rose-900">
                      {evaluation.lossLimitEval.breachReason === 'overall'
                        ? copy.overallLossStopHitTitle
                        : copy.dailyLossStopHitTitle}
                    </p>
                    <p className="mt-0.5 text-rose-800">
                      {language === 'gu'
                        ? 'લોસ લિમિટ પૂરી થઈ ગઈ હોવાથી ટ્રેડિંગ બંધ છે.'
                        : 'New trade logging is locked to protect your capital.'}
                    </p>
                  </div>
                </div>
              )}

              {willTriggerLossStop && (
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-400 bg-rose-50 p-3 text-xs text-rose-950">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
                  <p className="font-semibold text-rose-900">
                    {language === 'gu'
                      ? 'આ ટ્રેડ સેવ કરતા જ લોસ લિમિટ પૂરી થઈ જશે'
                      : 'Saving this loss hits your Loss Stop Limit'}
                  </p>
                </div>
              )}

              {evaluation.isOvertrade && (
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div>
                    <p className="font-semibold">{copy.overtradingTitle}</p>
                    <p className="mt-0.5 text-[11px] font-mono tabular-nums">
                      Target: {formatUsd(evaluation.dailyTargetUsd)} · Prior:{' '}
                      {formatUsd(evaluation.priorDayNetPnl, true)}
                    </p>
                  </div>
                </div>
              )}

              {evaluation.triggersFivePctLoss && (
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div>
                    <p className="font-semibold">{copy.dailyLoss5Title}</p>
                    <p className="mt-0.5 text-[11px] font-mono tabular-nums">
                      Projected Day: {formatUsd(evaluation.projectedDayNetPnl, true)}
                    </p>
                  </div>
                </div>
              )}

              {evaluation.lotRiskStatus === 'high_risk' && (
                <div className="flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div>
                    <p className="font-semibold">{copy.riskHighTitle}</p>
                    <p className="mt-0.5 text-[11px] font-mono tabular-nums">
                      Allowed max {formatLot(evaluation.allowedLot)}L · Entered{' '}
                      {formatLot(evaluation.enteredLot)}L
                    </p>
                  </div>
                </div>
              )}

              {evaluation.lotRiskStatus === 'risky' && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <p className="font-semibold">{copy.riskRiskyTitle}</p>
                    <p className="mt-0.5 text-[11px] font-mono tabular-nums">
                      Allowed max {formatLot(evaluation.allowedLot)}L · Entered{' '}
                      {formatLot(evaluation.enteredLot)}L
                    </p>
                  </div>
                </div>
              )}

              {/* STEP 1: Profit / Loss + Big Amount Input */}
              <div className="rounded-2xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/45 p-3.5">
                <div className="mb-2.5 grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--t-subtle,#EFE7D6)] p-1">
                  <button
                    type="button"
                    onClick={() => setOutcome('profit')}
                    className={`rounded-lg py-2 text-xs font-bold tracking-wide transition-all whitespace-nowrap ${
                      outcome === 'profit'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-[var(--t-muted,#5A747C)] hover:text-[var(--t-text,#133A46)]'
                    }`}
                  >
                    + {copy.profitLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutcome('loss')}
                    className={`rounded-lg py-2 text-xs font-bold tracking-wide transition-all whitespace-nowrap ${
                      outcome === 'loss'
                        ? 'bg-rose-600 text-white shadow-sm'
                        : 'text-[var(--t-muted,#5A747C)] hover:text-[var(--t-text,#133A46)]'
                    }`}
                  >
                    - {copy.lossLabel}
                  </button>
                </div>

                <div className="flex items-center gap-3 rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-3.5 py-2.5 focus-within:border-[#1E6B7B]">
                  <span
                    className={`font-mono text-xl font-bold ${
                      outcome === 'profit' ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {outcome === 'profit' ? '+$' : '-$'}
                  </span>
                  <input
                    ref={amountInputRef}
                    type="number"
                    step="0.01"
                    min="0"
                    max="1000000"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    required
                    placeholder="0.00"
                    className="min-w-0 flex-1 bg-transparent font-mono text-2xl font-bold tabular-nums outline-none"
                  />
                  <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--t-muted,#5A747C)]">
                    {formatInr(signedPnl, usdToInrRate, true)}
                  </span>
                </div>
              </div>

              {/* STEP 2: Clean 2x2 Essential Grid (Pair, Direction, Lot Size, Date) */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* Pair Selector */}
                <div className="rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] p-3">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[var(--t-muted,#5A747C)]">
                      {copy.pairLabel}
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowAiPairBar((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E6B7B] hover:underline whitespace-nowrap"
                    >
                      <Sparkles className="h-3 w-3" />
                      {copy.aiFindPairsBtn}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      maxLength={20}
                      value={pair}
                      onChange={(e) => setPair(e.target.value.toUpperCase())}
                      placeholder="XAUUSD"
                      className="min-w-0 flex-1 rounded-lg border border-[var(--t-border,#E5DAC6)] bg-transparent px-2.5 py-1.5 font-mono text-xs font-bold uppercase focus:border-[#1E6B7B] focus:outline-none"
                    />
                    <select
                      aria-label="Pick pair from list"
                      value={filteredPairOptions.some((p) => p.symbol === pair) ? pair : ''}
                      onChange={(e) => {
                        if (e.target.value) setPair(e.target.value);
                      }}
                      className="w-24 shrink-0 rounded-lg border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-1.5 py-1.5 font-mono text-[11px] font-semibold focus:border-[#1E6B7B] focus:outline-none"
                    >
                      <option value="">List...</option>
                      {filteredPairOptions.map((opt) => (
                        <option key={opt.symbol} value={opt.symbol}>
                          {opt.symbol}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1">
                    {QUICK_PAIRS.map((sym) => (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => setPair(sym)}
                        className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                          pair === sym
                            ? 'border-[#164452] bg-[#164452] text-[#FAF5EB]'
                            : 'border-[var(--t-border,#E5DAC6)] text-[var(--t-muted,#5A747C)] hover:text-[var(--t-text,#133A46)]'
                        }`}
                      >
                        {sym}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Direction (BUY / SELL) & Date */}
                <div className="flex flex-col justify-between gap-2.5 rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] p-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[var(--t-muted,#5A747C)]">
                      {copy.direction}
                    </label>
                    <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[var(--t-subtle,#EFE7D6)] p-1">
                      {(['BUY', 'SELL'] as TradeDirection[]).map((dir) => (
                        <button
                          key={dir}
                          type="button"
                          onClick={() => setDirection(dir)}
                          className={`rounded-md py-1.5 text-xs font-bold transition-all whitespace-nowrap ${
                            direction === dir
                              ? dir === 'BUY'
                                ? 'bg-emerald-600 text-white shadow-sm'
                                : 'bg-rose-600 text-white shadow-sm'
                              : 'text-[var(--t-muted,#5A747C)] hover:text-[var(--t-text,#133A46)]'
                          }`}
                        >
                          {dir}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[var(--t-muted,#5A747C)]">
                      {copy.date}
                    </label>
                    <input
                      type="date"
                      value={tradeDate}
                      onChange={(e) => {
                        setTradeDate(e.target.value);
                        setJustSavedMsg('');
                      }}
                      required
                      className="w-full rounded-lg border border-[var(--t-border,#E5DAC6)] bg-transparent px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-[#1E6B7B] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* AI Pair Discovery Drawer (Only when clicked) */}
              {showAiPairBar && (
                <div className="space-y-2 rounded-xl border border-[#E5954B]/50 bg-[var(--t-subtle,#EFE7D6)]/50 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { id: 'all', label: copy.pairCatAll },
                          { id: 'metals', label: copy.pairCatMetals },
                          { id: 'forex', label: copy.pairCatForex },
                          { id: 'crypto', label: copy.pairCatCrypto },
                        ] as const
                      ).map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setPairCategory(cat.id)}
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            pairCategory === cat.id
                              ? 'bg-[#164452] text-[#FAF5EB]'
                              : 'text-[var(--t-muted,#5A747C)]'
                          }`}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={aiPairQuery}
                      onChange={(e) => setAiPairQuery(e.target.value)}
                      placeholder={
                        language === 'gu'
                          ? 'દા.ત. Silver, JPY pairs, Crypto...'
                          : 'e.g. Silver, JPY crosses, Altcoins...'
                      }
                      className="min-w-0 flex-1 rounded-lg border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-2.5 py-1.5 text-xs focus:border-[#1E6B7B] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={aiPairLoading}
                      onClick={() => void handleAiSuggestPairs()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#164452] px-3 py-1.5 text-xs font-semibold text-[#FAF5EB] disabled:opacity-50 whitespace-nowrap"
                    >
                      {aiPairLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-[#F7D9A8]" />
                      )}
                      Search
                    </button>
                  </div>
                  {aiPairError && <p className="text-[11px] text-rose-600">{aiPairError}</p>}
                  {aiSuggestedPairs.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {aiSuggestedPairs.map((item) => (
                        <button
                          key={item.symbol}
                          type="button"
                          onClick={() => setPair(item.symbol.toUpperCase())}
                          className="rounded-md border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-2 py-0.5 font-mono text-[11px] font-semibold hover:border-[#1E6B7B]"
                        >
                          {item.symbol}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 3: Lot Size + Safe Lot Quick-Fill */}
              <div className="rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] p-3">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[var(--t-muted,#5A747C)]">
                    {copy.lotSize}
                  </label>
                  <button
                    type="button"
                    onClick={() => setLotStr(evaluation.allowedLot.toFixed(2))}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums transition-colors ${
                      evaluation.effectiveRiskStatus === 'safe'
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-amber-50 text-amber-900'
                    }`}
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    Safe Max: {formatLot(evaluation.allowedLot)}L
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="100"
                    value={lotStr}
                    onChange={(e) => setLotStr(e.target.value)}
                    required
                    className="w-28 rounded-lg border border-[var(--t-border,#E5DAC6)] bg-transparent px-3 py-1.5 font-mono text-sm font-bold tabular-nums focus:border-[#1E6B7B] focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[0.01, 0.02, 0.03, 0.05, 0.1].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setLotStr(preset.toFixed(2))}
                        className={`rounded-lg border px-2 py-1 font-mono text-xs tabular-nums transition-colors ${
                          Math.abs(parseFloat(lotStr) - preset) < 0.001
                            ? 'border-[#164452] bg-[#164452] font-bold text-[#FAF5EB]'
                            : 'border-[var(--t-border,#E5DAC6)] text-[var(--t-muted,#5A747C)] hover:text-[var(--t-text,#133A46)]'
                        }`}
                      >
                        {preset.toFixed(2)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Collapsible Optional Details (Time, Open Price, Close Price, Notes) */}
              <div className="rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/30">
                <button
                  type="button"
                  onClick={() => setShowMoreDetails((v) => !v)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-[var(--t-muted,#5A747C)] hover:text-[var(--t-text,#133A46)]"
                >
                  <span>
                    {language === 'gu'
                      ? 'વધુ વિગતો (સમય, ભાવ, નોંધ) — વૈકલ્પિક'
                      : 'More Details (Time, Prices, Notes) — Optional'}
                  </span>
                  {showMoreDetails ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>

                {showMoreDetails && (
                  <div className="space-y-3 border-t border-[var(--t-border,#E5DAC6)] p-3.5">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[var(--t-muted,#5A747C)]">
                          {copy.tradeTimeLabel}
                        </label>
                        <input
                          type="text"
                          maxLength={40}
                          value={tradeTime}
                          onChange={(e) => setTradeTime(e.target.value)}
                          placeholder="09:15 → 09:42"
                          className="w-full rounded-lg border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-[#1E6B7B] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[var(--t-muted,#5A747C)]">
                          {copy.openPriceLabel}
                        </label>
                        <input
                          type="number"
                          step="0.001"
                          min="0"
                          value={openPriceStr}
                          onChange={(e) => setOpenPriceStr(e.target.value)}
                          placeholder="2645.50"
                          className="w-full rounded-lg border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-[#1E6B7B] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[var(--t-muted,#5A747C)]">
                          {copy.closePriceLabel}
                        </label>
                        <input
                          type="number"
                          step="0.001"
                          min="0"
                          value={closePriceStr}
                          onChange={(e) => setClosePriceStr(e.target.value)}
                          placeholder="2652.10"
                          className="w-full rounded-lg border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-[#1E6B7B] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[var(--t-muted,#5A747C)]">
                        {copy.notes}
                      </label>
                      <input
                        type="text"
                        maxLength={300}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="e.g. London session breakout, SL respected"
                        className="w-full rounded-lg border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-3 py-1.5 text-xs focus:border-[#1E6B7B] focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              {needsAcknowledge && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                  <input
                    type="checkbox"
                    checked={acknowledged}
                    onChange={(e) => setAcknowledged(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-[#164452]"
                  />
                  <span>{copy.acknowledgeRisk}</span>
                </label>
              )}

              {errorMsg && <p className="text-xs font-semibold text-rose-600">{errorMsg}</p>}
            </form>
          )}
        </div>

        {/* Clean Sticky Footer (Quick Entry Mode) */}
        {mode === 'quick' && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-[var(--t-border,#E5DAC6)] bg-[var(--t-subtle,#EFE7D6)]/45 px-5 py-3.5">
            {!activeEditingTrade ? (
              <button
                type="button"
                disabled={submitting || isBlockedByLossStop}
                onClick={() => void submitTrade(true)}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--t-border,#E5DAC6)] bg-[var(--t-surface,#FAF5EB)] px-3 py-2 text-xs font-semibold transition-colors hover:bg-[var(--t-subtle,#EFE7D6)] disabled:opacity-50 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                {copy.saveAndAddNext} #{evaluation.entryNumber + 1}
              </button>
            ) : (
              <span className="text-xs text-[var(--t-muted,#5A747C)]">
                Editing #{evaluation.entryNumber} ({tradeDate})
              </span>
            )}

            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="rounded-xl border border-[var(--t-border,#E5DAC6)] px-3.5 py-2 text-xs font-semibold text-[var(--t-muted,#5A747C)] transition-colors hover:text-[var(--t-text,#133A46)] whitespace-nowrap"
              >
                {copy.cancel}
              </button>
              <button
                type="submit"
                form="log-trade-quick-form"
                disabled={submitting || isBlockedByLossStop}
                className="rounded-xl bg-[var(--t-btn-bg,#164452)] px-5 py-2 text-xs font-bold text-[var(--t-btn-text,#FAF5EB)] shadow-sm transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              >
                {submitting
                  ? '...'
                  : isBlockedByLossStop
                    ? copy.tradingStoppedLabel
                    : activeEditingTrade
                      ? copy.saveChanges
                      : `${copy.saveChanges} (#${evaluation.entryNumber})`}
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalPortal>
  );
};
