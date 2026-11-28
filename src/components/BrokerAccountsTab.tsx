import React, { useEffect, useState } from 'react';
import { ModalPortal } from './ModalPortal';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Gauge,
  Mail,
  Pencil,
  Phone,
  Plus,
  Shield,
  Target,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import traderEmblemImg from '../assets/images/trader_profile_emblem_1794831488395.jpg';
import {
  AccountType,
  BrokerAccount,
  BrokerAccountStatus,
  CashTransaction,
  InterestMode,
  Language,
  LotRuleTier,
  TradeEntry,
} from '../types';
import { t } from '../utils/i18n';
import {
  computeCurrentBalance,
  countMonthTradingDays,
  formatInr,
  formatLot,
  formatUsd,
  getDailyTargetRange,
  getEffectiveTradingDays,
  getLossLimitSettings,
  getMonthlyTargetRange,
  resolveAllowedLot,
  round2,
} from '../utils/tradingMath';

interface AccountFormPayload {
  accountLabel: string;
  brokerName: string;
  serverName: string;
  accountNumber: string;
  accountPassword: string;
  accountType: AccountType;
  openingBalance: number;
  dailyTargetPercent: number;
  dailyTargetMinPercent: number;
  dailyTargetMaxPercent: number;
  monthlyTargetPercent: number;
  monthlyTargetMinPercent: number;
  monthlyTargetMaxPercent: number;
  dailyLossLimitPercent?: number;
  monthlyLossLimitPercent?: number;
  enforceLossLock?: boolean;
  dailyInterestMode: InterestMode;
  monthlyInterestMode: InterestMode;
  monthlyTradingDays: number;
  autoTradingDays: boolean;
  includeWeekends: boolean;
  mobileNumber: string;
  gmailId: string;
  leverage: string;
  status?: BrokerAccountStatus;
  gmailVerified?: boolean;
  otpVerifiedAt?: string;
  approvedAt?: string;
}

interface BrokerAccountsTabProps {
  accounts: BrokerAccount[];
  activeAccountId: string;
  currentUserId: string;
  currentUserEmail: string;
  trades: TradeEntry[];
  cashTransactions?: CashTransaction[];
  lotRules: LotRuleTier[];
  lotStepAmount: number;
  lotStepIncrement: number;
  usdToInrRate: number;
  language: Language;
  onSelectAccount: (accountId: string) => Promise<void>;
  onCreateAccount: (payload: AccountFormPayload) => Promise<void>;
  onUpdateAccount: (accountId: string, patch: Partial<AccountFormPayload>) => Promise<void>;
  onDeleteAccount: (accountId: string) => Promise<void>;
}

const LEVERAGE_PRESETS = ['1:100', '1:200', '1:500', '1:1000', '1:2000', 'Unlimited'];

function buildEmptyForm() {
  const now = new Date();
  const autoDays = countMonthTradingDays(now.getFullYear(), now.getMonth(), false);
  return {
    accountLabel: '',
    brokerName: 'Exness',
    serverName: 'Exness-MT5Real',
    accountNumber: '',
    accountPassword: '',
    accountType: 'Standard' as AccountType,
    leverage: '1:500',
    mobileNumber: '',
    gmailId: '',
    openingBalance: '100',
    dailyTargetMinPercent: '0.50',
    dailyTargetMaxPercent: '1.50',
    monthlyTargetMinPercent: '10.00',
    monthlyTargetMaxPercent: '25.00',
    dailyLossLimitPercent: '2.00',
    monthlyLossLimitPercent: '12.00',
    enforceLossLock: true,
    dailyInterestMode: 'compounding' as InterestMode,
    monthlyInterestMode: 'compounding' as InterestMode,
    autoTradingDays: true,
    includeWeekends: false,
    monthlyTradingDays: String(autoDays),
  };
}

export const BrokerAccountsTab: React.FC<BrokerAccountsTabProps> = ({
  accounts,
  activeAccountId,
  currentUserEmail,
  trades,
  cashTransactions = [],
  lotRules,
  lotStepAmount,
  lotStepIncrement,
  usdToInrRate,
  language,
  onSelectAccount,
  onCreateAccount,
  onUpdateAccount,
  onDeleteAccount,
}) => {
  const copy = t(language);
  const now = new Date();
  const [emblemFailed, setEmblemFailed] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  const [wizardError, setWizardError] = useState('');
  const [form, setForm] = useState(buildEmptyForm);
  const [saving, setSaving] = useState(false);
  const [visiblePasswords, setVisiblePasswords] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Owner approval & destructive action confirmation state
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'reject' | 'delete';
    account: BrokerAccount;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [bannerNotice, setBannerNotice] = useState('');

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  const openAddModal = () => {
    setEditingId(null);
    setForm(buildEmptyForm());
    setWizardStep(1);
    setWizardError('');
    setModalOpen(true);
  };

  const openEditModal = (acc: BrokerAccount) => {
    const dRange = getDailyTargetRange(acc);
    const mRange = getMonthlyTargetRange(acc);
    const lossLimits = getLossLimitSettings(acc);
    const isAuto = acc.autoTradingDays !== false;
    const incWk = Boolean(acc.includeWeekends);
    const effDays = isAuto
      ? countMonthTradingDays(now.getFullYear(), now.getMonth(), incWk)
      : acc.monthlyTradingDays;

    setEditingId(acc.id);
    setForm({
      accountLabel: acc.accountLabel,
      brokerName: acc.brokerName,
      serverName: acc.serverName,
      accountNumber: acc.accountNumber,
      accountPassword: acc.accountPassword,
      accountType: acc.accountType,
      leverage: acc.leverage || '1:500',
      mobileNumber: acc.mobileNumber || '',
      gmailId: acc.gmailId || '',
      openingBalance: String(acc.openingBalance),
      dailyTargetMinPercent: dRange.minPct.toFixed(2),
      dailyTargetMaxPercent: dRange.maxPct.toFixed(2),
      monthlyTargetMinPercent: mRange.minPct.toFixed(2),
      monthlyTargetMaxPercent: mRange.maxPct.toFixed(2),
      dailyLossLimitPercent: lossLimits.dailyLossPct.toFixed(2),
      monthlyLossLimitPercent: lossLimits.monthlyLossPct.toFixed(2),
      enforceLossLock: lossLimits.enforceLossLock,
      dailyInterestMode: acc.dailyInterestMode,
      monthlyInterestMode: acc.monthlyInterestMode,
      autoTradingDays: isAuto,
      includeWeekends: incWk,
      monthlyTradingDays: String(effDays),
    });
    setWizardStep(1);
    setWizardError('');
    setModalOpen(true);
  };

  const validateStep = (step: 1 | 2 | 3 | 4): boolean => {
    setWizardError('');
    if (step === 1) {
      if (!form.accountLabel.trim()) {
        setWizardError(
          language === 'gu'
            ? 'કૃપા કરીને Account Label લખો.'
            : 'Please enter an Account Label.'
        );
        return false;
      }
      if (!form.brokerName.trim()) {
        setWizardError(
          language === 'gu' ? 'કૃપા કરીને Broker Name લખો.' : 'Please enter a Broker Name.'
        );
        return false;
      }
    }
    if (step === 3) {
      if (!form.accountNumber.trim()) {
        setWizardError(
          language === 'gu'
            ? 'કૃપા કરીને Broker Account ID / Number લખો.'
            : 'Please enter your Account ID / Number.'
        );
        return false;
      }
      const openBal = parseFloat(form.openingBalance);
      if (!Number.isFinite(openBal) || openBal < 0) {
        setWizardError(
          language === 'gu'
            ? 'કૃપા કરીને યોગ્ય Opening Balance લખો.'
            : 'Please enter a valid Opening Balance.'
        );
        return false;
      }
    }
    return true;
  };

  const handleNextStep = () => {
    if (!validateStep(wizardStep)) return;
    setWizardStep((prev) => (prev < 4 ? ((prev + 1) as 1 | 2 | 3 | 4) : 4));
  };

  const handlePrevStep = () => {
    setWizardError('');
    setWizardStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3 | 4) : 1));
  };



  const handleApproveAccount = async (acc: BrokerAccount) => {
    setApprovalBusyId(acc.id);
    try {
      await onUpdateAccount(acc.id, {
        status: 'active',
        approvedAt: new Date().toISOString(),
      });
      await onSelectAccount(acc.id);
      setBannerNotice(
        language === 'gu'
          ? `${acc.accountLabel} ને Approval મળી ગયું અને Active થઈ ગયું છે!`
          : `${acc.accountLabel} has been approved and activated as your Active Desk.`
      );
      window.setTimeout(() => setBannerNotice(''), 5000);
    } finally {
      setApprovalBusyId(null);
    }
  };

  const handleConfirmRejectOrDelete = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    try {
      if (confirmAction.type === 'reject') {
        await onUpdateAccount(confirmAction.account.id, { status: 'rejected' });
        setBannerNotice(
          language === 'gu'
            ? `${confirmAction.account.accountLabel} વિનંતી Rejected માર્ક થઈ.`
            : `${confirmAction.account.accountLabel} request marked as rejected.`
        );
      } else {
        await onDeleteAccount(confirmAction.account.id);
      }
      setConfirmAction(null);
      window.setTimeout(() => setBannerNotice(''), 4000);
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleToggleAutoDays = (checked: boolean) => {
    const autoDays = countMonthTradingDays(now.getFullYear(), now.getMonth(), form.includeWeekends);
    setForm((prev) => ({
      ...prev,
      autoTradingDays: checked,
      monthlyTradingDays: checked ? String(autoDays) : prev.monthlyTradingDays,
    }));
  };

  const handleToggleIncludeWeekends = (checked: boolean) => {
    const autoDays = countMonthTradingDays(now.getFullYear(), now.getMonth(), checked);
    setForm((prev) => ({
      ...prev,
      includeWeekends: checked,
      monthlyTradingDays: prev.autoTradingDays ? String(autoDays) : prev.monthlyTradingDays,
    }));
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (wizardStep < 4) {
      handleNextStep();
      return;
    }
    if (saving) return;
    if (!validateStep(1) || !validateStep(3)) return;
    setSaving(true);
    try {
      const dMin = round2(Math.min(100, Math.max(0.01, parseFloat(form.dailyTargetMinPercent) || 0.5)));
      const dMax = round2(
        Math.min(100, Math.max(dMin, parseFloat(form.dailyTargetMaxPercent) || dMin))
      );
      const mMin = round2(
        Math.min(10000, Math.max(0.01, parseFloat(form.monthlyTargetMinPercent) || 10))
      );
      const mMax = round2(
        Math.min(10000, Math.max(mMin, parseFloat(form.monthlyTargetMaxPercent) || mMin))
      );
      const dLoss = round2(
        Math.min(100, Math.max(0.1, parseFloat(form.dailyLossLimitPercent) || 2))
      );
      const mLoss = round2(
        Math.min(100, Math.max(0.5, parseFloat(form.monthlyLossLimitPercent) || 12))
      );
      const effDays = form.autoTradingDays
        ? countMonthTradingDays(now.getFullYear(), now.getMonth(), form.includeWeekends)
        : Math.min(31, Math.max(1, parseInt(form.monthlyTradingDays, 10) || 22));

      const payload: AccountFormPayload = {
        accountLabel: form.accountLabel.trim() || `${form.brokerName} Gold`,
        brokerName: form.brokerName.trim() || 'Exness',
        serverName: form.serverName.trim(),
        accountNumber: form.accountNumber.trim() || '000000',
        accountPassword: form.accountPassword,
        accountType: form.accountType,
        openingBalance: Math.max(0, parseFloat(form.openingBalance) || 0),
        dailyTargetPercent: dMin,
        dailyTargetMinPercent: dMin,
        dailyTargetMaxPercent: dMax,
        monthlyTargetPercent: mMin,
        monthlyTargetMinPercent: mMin,
        monthlyTargetMaxPercent: mMax,
        dailyLossLimitPercent: dLoss,
        monthlyLossLimitPercent: mLoss,
        enforceLossLock: form.enforceLossLock,
        dailyInterestMode: form.dailyInterestMode,
        monthlyInterestMode: form.monthlyInterestMode,
        monthlyTradingDays: effDays,
        autoTradingDays: form.autoTradingDays,
        includeWeekends: form.includeWeekends,
        mobileNumber: form.mobileNumber.trim().slice(0, 24),
        gmailId: form.gmailId.trim().slice(0, 120),
        leverage: (form.leverage.trim() || '1:500').slice(0, 20),
      };

      if (editingId) {
        await onUpdateAccount(editingId, payload);
      } else {
        payload.status = 'active';
        payload.approvedAt = new Date().toISOString();
        await onCreateAccount(payload);
        setBannerNotice(
          language === 'gu'
            ? `${payload.accountLabel} બની ગયું છે અને હવે Active છે!`
            : `${payload.accountLabel} has been created and activated!`
        );
        window.setTimeout(() => setBannerNotice(''), 5000);
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Clipboard blocked in sandboxed context; ignore silently
    }
  };

  const pendingAccounts = accounts.filter((a) => a.status === 'pending');

  return (
    <div className="space-y-6">
      {/* Redesigned Broker Account Hub Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-white p-6">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-amber-200 bg-gradient-to-br from-amber-500 to-indigo-700">
            {!emblemFailed ? (
              <img
                src={traderEmblemImg}
                alt="Broker desk emblem"
                referrerPolicy="no-referrer"
                onError={() => setEmblemFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-white">
                <Briefcase className="h-6 w-6" />
              </div>
            )}
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">{copy.navAccounts}</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {language === 'gu'
                ? 'બ્રોકર ID/પાસવર્ડ, મોબાઇલ, Gmail, Leverage, દૈનિક & માસિક ટાર્ગેટ રેન્જ અને ઓટો ટ્રેડિંગ દિવસ મેનેજ કરો.'
                : 'Configure broker credentials, leverage, contact info (Mobile & Gmail), Daily/Monthly target ranges, and auto month trading days.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          {copy.addBrokerAccount}
        </button>
      </div>

      {/* Status Notice Banner */}
      {bannerNotice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{bannerNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerNotice('')}
            className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Owner Approval Queue for Gmail-OTP Verified Pending Accounts */}
      {pendingAccounts.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50/70 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    {copy.pendingApprovalQueueTitle}
                  </h3>
                  <span className="rounded bg-amber-200 px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-950">
                    {pendingAccounts.length}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600">
                  {copy.pendingApprovalQueueDesc}
                  {currentUserEmail ? ` (${currentUserEmail})` : ''}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {pendingAccounts.map((acc) => {
              const busy = approvalBusyId === acc.id;
              return (
                <div
                  key={`pending_${acc.id}`}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-white p-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-bold text-slate-900">
                        {acc.accountLabel}
                      </span>
                      <span className="text-xs text-slate-500">
                        {acc.brokerName} · #{acc.accountNumber} · {acc.leverage || '1:500'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                      {acc.gmailId && (
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Mail className="h-3.5 w-3.5 text-indigo-600" />
                          {acc.gmailId}
                        </span>
                      )}
                      {acc.mobileNumber && (
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Phone className="h-3.5 w-3.5 text-sky-600" />
                          {acc.mobileNumber}
                        </span>
                      )}
                      <span className="font-mono font-semibold text-slate-800">
                        {copy.openingBalance}: {formatUsd(acc.openingBalance)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleApproveAccount(acc)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {busy ? '...' : copy.approveActivateBtn}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmAction({ type: 'reject', account: acc })}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {copy.rejectRequestBtn}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Account Cards Grid */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {accounts.map((acc) => {
          const accStatus: BrokerAccountStatus = acc.status || 'active';
          const isActive = acc.id === activeAccountId && accStatus === 'active';
          const accTrades = trades.filter((tr) => tr.accountId === acc.id);
          const accCash = cashTransactions.filter((tx) => tx.accountId === acc.id);
          const currentBal = computeCurrentBalance(acc.openingBalance, accTrades, accCash);
          const netPnl = round2(accTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
          const lotInfo = resolveAllowedLot(currentBal, lotRules, lotStepAmount, lotStepIncrement);
          const dRange = getDailyTargetRange(acc);
          const mRange = getMonthlyTargetRange(acc);
          const effDays = getEffectiveTradingDays(now.getFullYear(), now.getMonth(), acc);
          const showPwd = Boolean(visiblePasswords[acc.id]);

          return (
            <div
              key={acc.id}
              className={`rounded-2xl border bg-white p-6 transition-colors ${
                isActive
                  ? 'border-amber-500 ring-1 ring-amber-400/40'
                  : accStatus === 'pending'
                    ? 'border-amber-300 bg-amber-50/20'
                    : accStatus === 'rejected'
                      ? 'border-rose-200 bg-rose-50/10'
                      : 'border-slate-200'
              }`}
            >
              {/* Top Row */}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-base font-bold text-slate-900">
                      {acc.accountLabel}
                    </h3>
                    {isActive && (
                      <span className="text-xs font-semibold text-amber-700">· Active Desk</span>
                    )}
                    {accStatus === 'pending' && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                        <Clock className="h-3 w-3" />
                        {copy.statusPending}
                      </span>
                    )}
                    {accStatus === 'rejected' && (
                      <span className="inline-flex items-center gap-1 rounded bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                        <XCircle className="h-3 w-3" />
                        {copy.statusRejected}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{acc.brokerName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{acc.accountType}</span>
                    {acc.serverName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{acc.serverName}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-indigo-700">
                      <Gauge className="h-3 w-3" /> {acc.leverage || '1:500'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {accStatus === 'active' && !isActive && (
                    <button
                      type="button"
                      onClick={() => void onSelectAccount(acc.id)}
                      className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
                    >
                      Select
                    </button>
                  )}
                  {accStatus !== 'active' && (
                    <button
                      type="button"
                      disabled={approvalBusyId === acc.id}
                      onClick={() => void handleApproveAccount(acc)}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                    >
                      {approvalBusyId === acc.id ? '...' : copy.approveActivateBtn}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditModal(acc)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    aria-label="Edit account"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  {accounts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ type: 'delete', account: acc })}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label="Delete account"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Balance & Lot Strip */}
              <div className="mt-4 grid grid-cols-3 gap-3 border-y border-slate-100 py-3.5">
                <div>
                  <div className="text-[11px] text-slate-500">{copy.currentBalance}</div>
                  <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-900">
                    {formatUsd(currentBal)}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-500">
                    {formatInr(currentBal, usdToInrRate)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{copy.openingBalance}</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-800">
                    {formatUsd(acc.openingBalance)}
                  </div>
                  <div
                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                      netPnl >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {formatUsd(netPnl, true)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{copy.allowedLot}</div>
                  <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-amber-700">
                    {formatLot(lotInfo.allowedLot)}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-500">
                    {effDays}d/mo {acc.autoTradingDays !== false ? '(Auto)' : ''}
                  </div>
                </div>
              </div>

              {/* Target Ranges & Loss Limits Summary */}
              <div className="mt-3.5 grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/50 px-3 py-2">
                  <div className="text-[11px] font-medium text-emerald-800">
                    {copy.dailyTargetRange}
                  </div>
                  <div className="mt-0.5 font-mono font-bold tabular-nums text-slate-900">
                    {dRange.minPct}% – {dRange.maxPct}%
                  </div>
                </div>
                <div className="rounded-lg border border-sky-200/80 bg-sky-50/50 px-3 py-2">
                  <div className="text-[11px] font-medium text-sky-800">
                    {copy.monthlyTargetRange}
                  </div>
                  <div className="mt-0.5 font-mono font-bold tabular-nums text-slate-900">
                    {mRange.minPct}% – {mRange.maxPct}%
                  </div>
                </div>
                <div className="col-span-2 rounded-lg border border-rose-200/80 bg-rose-50/50 px-3 py-2 sm:col-span-1">
                  <div className="text-[11px] font-medium text-rose-800">
                    Loss Stop (Day / Overall)
                  </div>
                  <div className="mt-0.5 font-mono font-bold tabular-nums text-rose-700">
                    -{getLossLimitSettings(acc).dailyLossPct}% / -{getLossLimitSettings(acc).monthlyLossPct}%
                  </div>
                </div>
              </div>

              {/* Contact & Credentials Reference */}
              <div className="mt-3.5 space-y-2 text-xs">
                {(acc.mobileNumber || acc.gmailId) && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {acc.mobileNumber && (
                      <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                        <span className="inline-flex items-center gap-1.5 text-slate-500">
                          <Phone className="h-3.5 w-3.5 text-sky-600" />
                          <span className="font-mono font-medium text-slate-900">
                            {acc.mobileNumber}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(acc.mobileNumber!, `mob_${acc.id}`)}
                          className="text-slate-400 hover:text-slate-700"
                          aria-label="Copy mobile number"
                        >
                          {copiedKey === `mob_${acc.id}` ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                    {acc.gmailId && (
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                        <span className="inline-flex min-w-0 items-center gap-1.5 text-slate-500">
                          <Mail className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                          <span className="truncate font-mono font-medium text-slate-900">
                            {acc.gmailId}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(acc.gmailId!, `gm_${acc.id}`)}
                          className="shrink-0 text-slate-400 hover:text-slate-700"
                          aria-label="Copy Gmail"
                        >
                          {copiedKey === `gm_${acc.id}` ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <span className="text-slate-500">{copy.accountNumber}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium tabular-nums text-slate-900">
                      {acc.accountNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(acc.accountNumber, `id_${acc.id}`)}
                      className="text-slate-400 hover:text-slate-700"
                      aria-label="Copy account ID"
                    >
                      {copiedKey === `id_${acc.id}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <span className="text-slate-500">{copy.accountPassword}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-900">
                      {acc.accountPassword
                        ? showPwd
                          ? acc.accountPassword
                          : '••••••••'
                        : 'Not saved'}
                    </span>
                    {acc.accountPassword && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setVisiblePasswords((p) => ({ ...p, [acc.id]: !p[acc.id] }))
                          }
                          className="text-slate-400 hover:text-slate-700"
                          aria-label="Toggle password visibility"
                        >
                          {showPwd ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopy(acc.accountPassword, `pw_${acc.id}`)}
                          className="text-slate-400 hover:text-slate-700"
                          aria-label="Copy password"
                        >
                          {copiedKey === `pw_${acc.id}` ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 4-Step Wizard Add / Edit Broker Account Modal */}
      {modalOpen && (
        <ModalPortal
          onClose={() => setModalOpen(false)}
          backdropClassName="animate-backdrop-fade bg-[#0C252E]/55 backdrop-blur-sm"
        >
          <div className="animate-modal-pop my-auto flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] w-full max-w-2xl flex-col overflow-hidden rounded-[22px] sm:rounded-[26px] border border-[#E5DAC6] bg-[#FAF5EB] text-[#123B48] shadow-[0_28px_70px_rgba(10,36,44,0.34)]">
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between bg-[#164452] px-6 py-4 text-[#FAF5EB]">
              <div>
                <h3 className="font-editorial text-lg font-bold tracking-tight">
                  {editingId ? copy.editAccount : copy.addBrokerAccount}
                </h3>
                <p className="text-xs text-[#C7DCE0]">
                  {language === 'gu'
                    ? `પગલું ${wizardStep} / 4 — સરળ સ્ટેપ-બાય-સ્ટેપ એકાઉન્ટ સેટઅપ`
                    : `Step ${wizardStep} of 4 — Guided Account Setup`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-[#FAF5EB] hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 4-Step Progress Bar */}
            <div className="shrink-0 border-b border-[#E5DAC6] bg-[#F4EEE2] px-5 py-3">
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    { step: 1, titleEn: '1. Profile', titleGu: '૧. પ્રોફાઇલ' },
                    { step: 2, titleEn: '2. Contact', titleGu: '૨. સંપર્ક' },
                    { step: 3, titleEn: '3. Login & $', titleGu: '૩. લોગિન' },
                    { step: 4, titleEn: '4. Targets', titleGu: '૪. ટાર્ગેટ' },
                  ] as const
                ).map((item) => {
                  const isActive = wizardStep === item.step;
                  const isDone = wizardStep > item.step;
                  return (
                    <button
                      key={item.step}
                      type="button"
                      onClick={() => {
                        if (item.step < wizardStep || editingId) {
                          setWizardError('');
                          setWizardStep(item.step);
                        } else if (item.step === wizardStep + 1 && validateStep(wizardStep)) {
                          setWizardStep(item.step);
                        }
                      }}
                      className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-[11px] font-bold transition-all whitespace-nowrap ${
                        isActive
                          ? 'bg-[#164452] text-[#FAF5EB] shadow-sm'
                          : isDone
                            ? 'border border-[#B7D5CB] bg-[#EAF4F0] text-[#1E6B7B]'
                            : 'border border-[#DFD4BF] bg-[#FAF5EB] text-[#5A747C]'
                      }`}
                    >
                      {isDone && <Check className="h-3 w-3 shrink-0" />}
                      <span className="truncate">
                        {language === 'gu' ? item.titleGu : item.titleEn}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (wizardStep < 4) handleNextStep();
              }}
              className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6"
            >
              {wizardError && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-800">
                  {wizardError}
                </div>
              )}

              {/* Step 1: Broker Profile & Leverage */}
              {wizardStep === 1 && (
              <div className="space-y-4 rounded-2xl border border-[#DFD4BF] bg-white/85 p-5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#164452]">
                  <Briefcase className="h-4 w-4 text-[#1E6B7B]" />
                  <span>1. Broker Profile &amp; Leverage</span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.accountLabel}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={form.accountLabel}
                      onChange={(e) => setForm({ ...form, accountLabel: e.target.value })}
                      placeholder="e.g. Exness Gold Main"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.brokerName}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={form.brokerName}
                      onChange={(e) => setForm({ ...form, brokerName: e.target.value })}
                      placeholder="Exness / XM / Octa"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {['Exness', 'XM', 'Octa', 'IC Markets', 'Deriv'].map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => setForm({ ...form, brokerName: b })}
                          className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-indigo-400 hover:text-indigo-700"
                        >
                          {b}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.serverName}
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={form.serverName}
                      onChange={(e) => setForm({ ...form, serverName: e.target.value })}
                      placeholder="e.g. Exness-MT5Real8"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.accountType}
                    </label>
                    <select
                      value={form.accountType}
                      onChange={(e) =>
                        setForm({ ...form, accountType: e.target.value as AccountType })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                    >
                      {(['Standard', 'Cent', 'Raw Spread', 'Pro', 'Demo'] as AccountType[]).map(
                        (type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.leverageLabel}
                    </label>
                    <input
                      type="text"
                      maxLength={20}
                      value={form.leverage}
                      onChange={(e) => setForm({ ...form, leverage: e.target.value })}
                      placeholder="1:500"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-slate-500">Presets:</span>
                  {LEVERAGE_PRESETS.map((lev) => (
                    <button
                      key={lev}
                      type="button"
                      onClick={() => setForm({ ...form, leverage: lev })}
                      className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                        form.leverage === lev
                          ? 'border-indigo-600 bg-indigo-50 font-semibold text-indigo-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {lev}
                    </button>
                  ))}
                </div>
              </div>
              )}

              {/* Step 2: Optional Contact Details */}
              {wizardStep === 2 && (
              <div className="space-y-3 rounded-2xl border border-[#DFD4BF] bg-white/85 p-5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#164452]">
                  <Mail className="h-4 w-4 text-[#1E6B7B]" />
                  <span>
                    2.{' '}
                    {language === 'gu'
                      ? 'સંપર્ક માહિતી (વૈકલ્પિક)'
                      : 'Contact Details (Optional)'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.mobileNumber}
                    </label>
                    <input
                      type="tel"
                      maxLength={24}
                      value={form.mobileNumber}
                      onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })}
                      placeholder="+91 98XXXXXXXX"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm focus:border-sky-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.gmailId}
                    </label>
                    <input
                      type="email"
                      maxLength={120}
                      value={form.gmailId}
                      onChange={(e) => setForm({ ...form, gmailId: e.target.value })}
                      placeholder="optional@gmail.com"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
              )}

              {/* Step 3: Credentials & Opening Balance */}
              {wizardStep === 3 && (
              <div className="space-y-3 rounded-2xl border border-[#DFD4BF] bg-white/85 p-5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#164452]">
                  <Shield className="h-4 w-4 text-[#1E6B7B]" />
                  <span>3. Login Credentials &amp; {copy.openingBalance}</span>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.accountNumber}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={64}
                      value={form.accountNumber}
                      onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
                      placeholder="MT4/MT5 Login ID"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.accountPassword}
                    </label>
                    <input
                      type="password"
                      maxLength={128}
                      value={form.accountPassword}
                      onChange={(e) => setForm({ ...form, accountPassword: e.target.value })}
                      placeholder="Reference password"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.openingBalance} ($)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={form.openingBalance}
                      onChange={(e) => setForm({ ...form, openingBalance: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
              )}

              {/* Step 4: Daily & Monthly Target Ranges + Auto Month Days */}
              {wizardStep === 4 && (
              <div className="space-y-4 rounded-2xl border border-[#DFD4BF] bg-white/85 p-5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#164452]">
                  <Target className="h-4 w-4 text-[#2D7A5E]" />
                  <span>4. Target Ranges &amp; Auto Month Schedule</span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {copy.dailyTargetRange} (e.g. 0.50% – 1.50%)
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="mb-0.5 block text-[10px] text-slate-500">
                          {copy.minTarget}
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max="100"
                          required
                          value={form.dailyTargetMinPercent}
                          onChange={(e) =>
                            setForm({ ...form, dailyTargetMinPercent: e.target.value })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <span className="mb-0.5 block text-[10px] text-slate-500">
                          {copy.maxTarget}
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max="100"
                          required
                          value={form.dailyTargetMaxPercent}
                          onChange={(e) =>
                            setForm({ ...form, dailyTargetMaxPercent: e.target.value })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {copy.monthlyTargetRange} (e.g. 10% – 25%)
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="mb-0.5 block text-[10px] text-slate-500">
                          {copy.minTarget}
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max="10000"
                          required
                          value={form.monthlyTargetMinPercent}
                          onChange={(e) =>
                            setForm({ ...form, monthlyTargetMinPercent: e.target.value })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <span className="mb-0.5 block text-[10px] text-slate-500">
                          {copy.maxTarget}
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max="10000"
                          required
                          value={form.monthlyTargetMaxPercent}
                          onChange={(e) =>
                            setForm({ ...form, monthlyTargetMaxPercent: e.target.value })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.dailyMode}
                    </label>
                    <select
                      value={form.dailyInterestMode}
                      onChange={(e) =>
                        setForm({ ...form, dailyInterestMode: e.target.value as InterestMode })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
                    >
                      <option value="compounding">{copy.compounding}</option>
                      <option value="simple">{copy.simpleInterest}</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.monthlyMode}
                    </label>
                    <select
                      value={form.monthlyInterestMode}
                      onChange={(e) =>
                        setForm({ ...form, monthlyInterestMode: e.target.value as InterestMode })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
                    >
                      <option value="compounding">{copy.compounding}</option>
                      <option value="simple">{copy.simpleInterest}</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.tradingDays}
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      disabled={form.autoTradingDays}
                      value={form.monthlyTradingDays}
                      onChange={(e) => setForm({ ...form, monthlyTradingDays: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 border-t border-emerald-200/70 pt-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-rose-800">
                      {copy.dailyLossLimitLabel} (e.g. 2%)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      max="100"
                      required
                      value={form.dailyLossLimitPercent}
                      onChange={(e) =>
                        setForm({ ...form, dailyLossLimitPercent: e.target.value })
                      }
                      className="w-full rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums text-rose-800 focus:border-rose-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-rose-800">
                      {copy.monthlyLossLimitLabel} (e.g. 12%)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.5"
                      max="100"
                      required
                      value={form.monthlyLossLimitPercent}
                      onChange={(e) =>
                        setForm({ ...form, monthlyLossLimitPercent: e.target.value })
                      }
                      className="w-full rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums text-rose-800 focus:border-rose-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-5 pt-1">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-rose-800">
                    <input
                      type="checkbox"
                      checked={form.enforceLossLock}
                      onChange={(e) => setForm({ ...form, enforceLossLock: e.target.checked })}
                      className="h-4 w-4 rounded border-rose-300 text-rose-600"
                    />
                    <span>{copy.enforceLossLockLabel}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={form.autoTradingDays}
                      onChange={(e) => handleToggleAutoDays(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                    />
                    <span>{copy.autoTradingDaysLabel}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={form.includeWeekends}
                      onChange={(e) => handleToggleIncludeWeekends(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-amber-600"
                    />
                    <span>{copy.includeWeekends}</span>
                  </label>
                </div>
              </div>
              )}

              <div className="flex items-center justify-between gap-3 border-t border-[#E5DAC6] pt-4">
                {wizardStep === 1 ? (
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-4 py-2 text-sm font-semibold text-[#123B48] hover:bg-[#EAE0CE]"
                  >
                    {copy.cancel}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handlePrevStep}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFD4BF] bg-[#F4EEE2] px-4 py-2 text-sm font-semibold text-[#123B48] hover:bg-[#EAE0CE]"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    <span>{language === 'gu' ? 'પાછળ' : 'Back'}</span>
                  </button>
                )}

                {wizardStep < 4 ? (
                  <button
                    key="wizard-next-btn"
                    type="button"
                    onClick={handleNextStep}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#164452] px-5 py-2 text-sm font-semibold text-[#FAF5EB] shadow-sm hover:bg-[#113642]"
                  >
                    <span>{language === 'gu' ? 'આગળ (Next)' : 'Next'}</span>
                    <ArrowRight className="h-4 w-4 text-[#F7D9A8]" />
                  </button>
                ) : (
                  <button
                    key="wizard-save-btn"
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#164452] px-5 py-2 text-sm font-semibold text-[#FAF5EB] shadow-sm hover:bg-[#113642] disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4 text-[#F7D9A8]" />
                    <span>{saving ? '...' : copy.saveChanges}</span>
                  </button>
                )}
              </div>
            </form>
          </div>
        </ModalPortal>
      )}

      {/* Explicit Confirmation Dialog for Reject / Delete Actions */}
      {confirmAction && (
        <ModalPortal
          onClose={() => setConfirmAction(null)}
          closeOnBackdrop={!confirmBusy}
          backdropClassName="animate-backdrop-fade bg-slate-950/50 backdrop-blur-[2px]"
        >
          <div className="animate-modal-pop my-auto max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {confirmAction.type === 'reject'
                    ? copy.confirmRejectTitle
                    : copy.confirmDeleteAccountTitle}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  {confirmAction.type === 'reject'
                    ? copy.confirmRejectDesc
                    : copy.confirmDeleteAccountDesc}
                </p>
                <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800">
                  {confirmAction.account.accountLabel} ({confirmAction.account.brokerName} · #
                  {confirmAction.account.accountNumber})
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmAction(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {copy.cancel}
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void handleConfirmRejectOrDelete()}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {confirmBusy
                  ? '...'
                  : confirmAction.type === 'reject'
                    ? copy.rejectRequestBtn
                    : copy.delete}
              </button>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
