import React, { useState } from 'react';
import { ModalPortal } from './ModalPortal';
import {
  Check,
  Copy,
  ExternalLink,
  Link2,
  RefreshCw,
  Share2,
  Sparkles,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  disableLiveSyncLink,
  enableLiveSyncLink,
  forcePushSyncNow,
  getShareableAppUrl,
  SyncStatusState,
} from '../services/localWorkspaceService';
import { Language } from '../types';

interface ShareAppModalProps {
  open: boolean;
  onClose: () => void;
  language: Language;
  syncStatus: SyncStatusState;
}

export const ShareAppModal: React.FC<ShareAppModalProps> = ({
  open,
  onClose,
  language,
  syncStatus,
}) => {
  const [copiedMode, setCopiedMode] = useState<'app' | 'live' | null>(null);
  const [customCode, setCustomCode] = useState(syncStatus.syncId || '');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const isGu = language === 'gu';
  const baseAppUrl = getShareableAppUrl(false);
  const liveSyncUrl = syncStatus.syncId ? getShareableAppUrl(true) : '';

  const copyText = async (url: string, mode: 'app' | 'live') => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedMode(mode);
      setTimeout(() => setCopiedMode(null), 2200);
    } catch {
      // Fallback select
      const input = document.createElement('input');
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopiedMode(mode);
      setTimeout(() => setCopiedMode(null), 2200);
    }
  };

  const handleNativeShare = async (url: string) => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Vaadon Trade AI — XAUUSD Risk & P&L Terminal',
          text: isGu
            ? 'મારી XAUUSD ટ્રેડિંગ અને રિસ્ક મેનેજમેન્ટ એપ લિંક:'
            : 'Open Vaadon Trade AI — XAUUSD Trading & Risk Ledger:',
          url,
        });
        return;
      } catch {
        // user cancelled native share or unsupported; copy fallback
      }
    }
    await copyText(url, syncStatus.syncId ? 'live' : 'app');
  };

  const handleEnableLiveSync = async () => {
    setBusy(true);
    try {
      const id = await enableLiveSyncLink(customCode);
      setCustomCode(id);
    } finally {
      setBusy(false);
    }
  };

  const handleForcePush = async () => {
    setBusy(true);
    try {
      await forcePushSyncNow();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalPortal
      onClose={onClose}
      backdropClassName="animate-backdrop-fade bg-slate-900/50 backdrop-blur-sm"
    >
      <div className="animate-modal-pop my-auto flex max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Sticky Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Share2 className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                {isGu ? 'એપ URL લિંક અને લાઇવ અપડેટ' : 'Share App Link & Live Auto-Sync'}
              </h3>
              <p className="text-[11px] text-slate-500">
                {isGu
                  ? 'એપ અપડેટ કરો એટલે આ લિંક વાપરનાર બધામાં આપમેળે અપડેટ થઈ જશે.'
                  : 'Anyone using this URL automatically receives every app & data update.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          {/* Card 1: Public App URL (Auto-updates whenever app code is updated) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Link2 className="h-4 w-4 text-slate-700" />
                <span className="text-xs font-bold text-slate-900">
                  {isGu ? '૧. પબ્લિક એપ લિંક (Public App URL)' : '1. Public App URL'}
                </span>
              </div>
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                <Sparkles className="h-3 w-3" />
                Auto-Updates
              </span>
            </div>

            <p className="text-[11px] leading-relaxed text-slate-600">
              {isGu
                ? 'તમે જ્યારે પણ એપમાં નવા ફીચર્સ કે ડિઝાઇન અપડેટ કરશો, આ લિંક વાપરતા દરેક યુઝરમાં આપમેળે નવું વર્ઝન અપડેટ થઈ જશે.'
                : 'Share this main URL with anyone. Whenever you update the app, every user on this link automatically gets the latest version.'}
            </p>

            <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900">
              {isGu
                ? 'નોંધ: આ પબ્લિક લિંક (ais-pre) બહારના મોબાઇલમાં ચાલુ કરવા AI Studio ની ઉપર જમણી બાજુએ આવેલ Share / Deploy બટન પર એકવાર ક્લિક કરવું જરૂરી છે.'
                : 'Note: Click the Share / Deploy button in the top-right bar of AI Studio once to activate this public link (ais-pre) for external devices.'}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={baseAppUrl}
                onClick={(e) => (e.target as HTMLInputElement).select()}
                className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-[11px] text-slate-800 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void copyText(baseAppUrl, 'app')}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                {copiedMode === 'app' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    {isGu ? 'કોપી થયું' : 'Copied'}
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    {isGu ? 'કોપી' : 'Copy'}
                  </>
                )}
              </button>
              <a
                href={baseAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white p-2 text-slate-700 hover:bg-slate-100"
                title={isGu ? 'નવી ટેબમાં ખોલો' : 'Open in new tab'}
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          {/* Card 2: Live Data Sync URL (Syncs trades, lot rules, settings in real time) */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {syncStatus.connected ? (
                  <Wifi className="h-4 w-4 text-emerald-600" />
                ) : (
                  <WifiOff className="h-4 w-4 text-indigo-600" />
                )}
                <span className="text-xs font-bold text-slate-900">
                  {isGu
                    ? '૨. લાઇવ ડેટા સિંક લિંક (ટ્રેડ, નિયમો, થીમ સાથે)'
                    : '2. Live Data Sync URL (Trades, Rules & Settings)'}
                </span>
              </div>
              {syncStatus.syncId && (
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                    syncStatus.connected
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {syncStatus.connected ? 'LIVE CONNECTED' : 'RECONNECTING'}
                </span>
              )}
            </div>

            <p className="text-[11px] leading-relaxed text-slate-600">
              {isGu
                ? 'જો તમે ઈચ્છો કે તમે એપમાં જે ટ્રેડ, ફંડ, લોટ નિયમ કે થીમ અપડેટ કરો તે બીજાના ફોન/બ્રાઉઝરમાં પણ તરત દેખાય, તો આ Live Sync URL શેર કરો.'
                : 'Share this Live Sync link so any trades, lot rules, funds, or theme updates you make appear instantly for everyone opening the link.'}
            </p>

            {syncStatus.syncId ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={liveSyncUrl}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    className="min-w-0 flex-1 rounded-lg border border-indigo-200 bg-white px-3 py-2 font-mono text-[11px] text-slate-800 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void copyText(liveSyncUrl, 'live')}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    {copiedMode === 'live' ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        {isGu ? 'કોપી થયું' : 'Copied'}
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        {isGu ? 'કોપી' : 'Copy'}
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleForcePush()}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${syncStatus.syncing ? 'animate-spin' : ''}`} />
                      {isGu ? 'હમણાં સિંક કરો' : 'Sync Now'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleNativeShare(liveSyncUrl)}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 py-1.5 font-semibold text-indigo-700 hover:bg-indigo-50"
                    >
                      <Share2 className="h-3 w-3" />
                      {isGu ? 'શેર કરો' : 'Share'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      disableLiveSyncLink();
                      setCustomCode('');
                    }}
                    className="text-[11px] font-medium text-red-600 hover:underline"
                  >
                    {isGu ? 'લાઇવ સિંક બંધ કરો' : 'Turn Off Sync'}
                  </button>
                </div>

                {syncStatus.lastSyncedAt && (
                  <div className="font-mono text-[10px] text-slate-500">
                    Rev #{syncStatus.revision} · Last synced{' '}
                    {new Date(syncStatus.lastSyncedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value)}
                  placeholder={isGu ? 'કસ્ટમ કોડ (દા.ત. bhavesh-gold)' : 'Optional code (e.g. bhavesh-gold)'}
                  className="min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleEnableLiveSync()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  <Wifi className="h-3.5 w-3.5" />
                  {busy
                    ? '...'
                    : isGu
                    ? 'લાઇવ સિંક લિંક બનાવો'
                    : 'Create Live Sync Link'}
                </button>
              </div>
            )}

            {syncStatus.error && (
              <p className="text-[11px] font-medium text-red-600">{syncStatus.error}</p>
            )}
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
