import {
  AccountType,
  BrokerAccount,
  BrokerAccountStatus,
  CashTransaction,
  CashTxType,
  FontPresetId,
  InterestMode,
  Language,
  LotRuleTier,
  ThemeId,
  TradeDirection,
  TradeEntry,
  UserWorkspace,
} from '../types';
import { DEFAULT_LOT_TIER_SEEDS, round2 } from '../utils/tradingMath';

const STORAGE_KEY = 'vaadon_trade_ai_workspace_v1';
const SYNC_ID_STORAGE_KEY = 'vaadon_active_sync_id_v1';
const SHARED_APP_FALLBACK_URL =
  'https://ais-pre-e4mfduvcsbcm7as57rn4fg-782797800698.asia-southeast1.run.app';
const TAB_CLIENT_ID = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export const LOCAL_TRADER_PROFILE = {
  uid: 'local_trader',
  email: 'bhavesh.r98983@gmail.com',
  displayName: 'Vaadon Trader',
};

export interface SyncStatusState {
  syncId: string | null;
  connected: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  revision: number;
  error: string | null;
}

interface LocalStoreState {
  workspace: UserWorkspace;
  lotRules: LotRuleTier[];
  brokerAccounts: BrokerAccount[];
  trades: TradeEntry[];
  cashTransactions: CashTransaction[];
}

type Listener<T> = (data: T) => void;

const workspaceListeners = new Set<Listener<UserWorkspace | null>>();
const lotRulesListeners = new Set<Listener<LotRuleTier[]>>();
const accountsListeners = new Set<Listener<BrokerAccount[]>>();
const tradesListeners = new Set<Listener<TradeEntry[]>>();
const cashListeners = new Set<Listener<CashTransaction[]>>();
const syncStatusListeners = new Set<Listener<SyncStatusState>>();

let syncStatus: SyncStatusState = {
  syncId: null,
  connected: false,
  syncing: false,
  lastSyncedAt: null,
  revision: 0,
  error: null,
};

let activeEventSource: EventSource | null = null;
let pushTimer: ReturnType<typeof setTimeout> | null = null;

function notifySyncStatus(patch?: Partial<SyncStatusState>) {
  if (patch) {
    syncStatus = { ...syncStatus, ...patch };
  }
  const snapshot = { ...syncStatus };
  syncStatusListeners.forEach((cb) => cb(snapshot));
}

export function isValidSyncIdFormat(id: string): boolean {
  return /^[a-zA-Z0-9_-]{4,48}$/.test((id || '').trim());
}

export function getShareableBaseUrl(): string {
  if (typeof window === 'undefined') return SHARED_APP_FALLBACK_URL;
  const origin = window.location.origin || '';
  if (!origin || origin.includes('localhost') || origin.includes('127.0.0.1')) {
    return SHARED_APP_FALLBACK_URL;
  }
  if (origin.includes('ais-dev-')) {
    return origin.replace('ais-dev-', 'ais-pre-');
  }
  return origin;
}

export function getActiveSyncId(): string | null {
  if (typeof window === 'undefined') return syncStatus.syncId;
  try {
    const params = new URLSearchParams(window.location.search);
    const urlSync = (params.get('sync') || '').trim();
    if (isValidSyncIdFormat(urlSync)) {
      window.localStorage.setItem(SYNC_ID_STORAGE_KEY, urlSync);
      return urlSync;
    }
    const stored = (window.localStorage.getItem(SYNC_ID_STORAGE_KEY) || '').trim();
    return isValidSyncIdFormat(stored) ? stored : null;
  } catch {
    return syncStatus.syncId;
  }
}

export function getShareableAppUrl(includeSync = true): string {
  const base = getShareableBaseUrl().replace(/\/$/, '');
  const sid = includeSync ? getActiveSyncId() : null;
  return sid ? `${base}/?sync=${encodeURIComponent(sid)}` : base;
}

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampStr(val: string, maxLen: number): string {
  return (val || '').trim().slice(0, maxLen);
}

function clampNum(val: number, min: number, max: number): number {
  const n = Number.isFinite(val) ? val : min;
  return Math.min(max, Math.max(min, n));
}

function createInitialState(): LocalStoreState {
  const nowIso = new Date().toISOString();
  const now = new Date();
  const autoMonthDays = Array.from(
    { length: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() },
    (_, i) => new Date(now.getFullYear(), now.getMonth(), i + 1).getDay()
  ).filter((d) => d !== 0 && d !== 6).length;

  const defaultAccountId = 'acc_primary_xauusd';

  return {
    workspace: {
      uid: LOCAL_TRADER_PROFILE.uid,
      email: LOCAL_TRADER_PROFILE.email,
      displayName: LOCAL_TRADER_PROFILE.displayName,
      language: 'en',
      usdToInrRate: 92.98,
      activeAccountId: defaultAccountId,
      lotStepAmount: 300,
      lotStepIncrement: 0.01,
      themeId: 'alpine-serenity' as ThemeId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    lotRules: DEFAULT_LOT_TIER_SEEDS.map((seed) => ({
      id: seed.id,
      userId: LOCAL_TRADER_PROFILE.uid,
      minBalance: seed.minBalance,
      maxBalance: seed.maxBalance,
      lotSize: seed.lotSize,
      sortOrder: seed.sortOrder,
      createdAt: nowIso,
      updatedAt: nowIso,
    })),
    brokerAccounts: [
      {
        id: defaultAccountId,
        userId: LOCAL_TRADER_PROFILE.uid,
        accountLabel: 'Primary Gold Account',
        brokerName: 'Exness',
        serverName: 'Exness-MT5Real',
        accountNumber: '10042891',
        accountPassword: '',
        accountType: 'Standard',
        openingBalance: 100,
        dailyTargetPercent: 0.5,
        dailyTargetMinPercent: 0.5,
        dailyTargetMaxPercent: 1.5,
        monthlyTargetPercent: 10,
        monthlyTargetMinPercent: 10,
        monthlyTargetMaxPercent: 25,
        dailyLossLimitPercent: 2,
        monthlyLossLimitPercent: 12,
        enforceLossLock: true,
        dailyInterestMode: 'compounding',
        monthlyInterestMode: 'compounding',
        monthlyTradingDays: autoMonthDays,
        autoTradingDays: true,
        includeWeekends: false,
        mobileNumber: '',
        gmailId: LOCAL_TRADER_PROFILE.email,
        leverage: '1:500',
        status: 'active',
        gmailVerified: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    trades: [],
    cashTransactions: [],
  };
}

let memoryState: LocalStoreState | null = null;

function sanitizeLoadedState(parsed: Partial<LocalStoreState>): LocalStoreState {
  const seed = createInitialState();
  const mergedWorkspace: UserWorkspace = { ...seed.workspace, ...(parsed.workspace || {}) };
  try {
    if (
      typeof window !== 'undefined' &&
      !window.localStorage.getItem('vaadon_scenic_design_v1')
    ) {
      if (!parsed.workspace?.themeId || parsed.workspace.themeId === 'aurum-light') {
        mergedWorkspace.themeId = 'alpine-serenity';
      }
      window.localStorage.setItem('vaadon_scenic_design_v1', '1');
    }
  } catch {
    // ignore storage errors
  }

  return {
    workspace: mergedWorkspace,
    lotRules:
      Array.isArray(parsed.lotRules) && parsed.lotRules.length > 0
        ? parsed.lotRules
        : seed.lotRules,
    brokerAccounts:
      Array.isArray(parsed.brokerAccounts) && parsed.brokerAccounts.length > 0
        ? parsed.brokerAccounts
        : seed.brokerAccounts,
    trades: Array.isArray(parsed.trades) ? parsed.trades : [],
    cashTransactions: Array.isArray(parsed.cashTransactions) ? parsed.cashTransactions : [],
  };
}

function readStore(): LocalStoreState {
  if (memoryState) return memoryState;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalStoreState>;
      if (parsed && parsed.workspace && Array.isArray(parsed.brokerAccounts)) {
        memoryState = sanitizeLoadedState(parsed);
        return memoryState;
      }
    }
  } catch {
    // Fallback to fresh state if localStorage unavailable or corrupted
  }
  memoryState = createInitialState();
  writeStore(memoryState, true);
  return memoryState;
}

async function pushStateToServer(syncId: string, state: LocalStoreState): Promise<void> {
  notifySyncStatus({ syncing: true, error: null });
  try {
    const res = await fetch(`/api/workspace-sync/${encodeURIComponent(syncId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        state,
        originClientId: TAB_CLIENT_ID,
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      revision?: number;
      updatedAt?: string;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(json.error || 'Sync upload failed.');
    }
    notifySyncStatus({
      syncId,
      connected: true,
      syncing: false,
      revision: json.revision || syncStatus.revision,
      lastSyncedAt: json.updatedAt || new Date().toISOString(),
      error: null,
    });
  } catch (err) {
    notifySyncStatus({
      syncing: false,
      error: err instanceof Error ? err.message : 'Unable to sync changes.',
    });
  }
}

function scheduleRemoteSync(state: LocalStoreState) {
  const sid = getActiveSyncId();
  if (!sid) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    void pushStateToServer(sid, state);
  }, 150);
}

function writeStore(next: LocalStoreState, skipRemotePush = false): void {
  memoryState = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues gracefully
  }
  notifyAll(next);
  if (!skipRemotePush) {
    scheduleRemoteSync(next);
  }
}

function applyRemoteState(remote: Partial<LocalStoreState>, revision?: number, updatedAt?: string) {
  if (!remote || !remote.workspace) return;
  const sanitized = sanitizeLoadedState(remote);
  writeStore(sanitized, true);
  notifySyncStatus({
    connected: true,
    syncing: false,
    revision: revision ?? syncStatus.revision,
    lastSyncedAt: updatedAt || new Date().toISOString(),
    error: null,
  });
}

function connectSyncStream(syncId: string) {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
  if (activeEventSource) {
    activeEventSource.close();
    activeEventSource = null;
  }

  const es = new EventSource(`/api/workspace-sync/${encodeURIComponent(syncId)}/stream`);
  activeEventSource = es;

  es.addEventListener('ready', () => {
    notifySyncStatus({ syncId, connected: true, error: null });
  });

  es.addEventListener('sync', (evt) => {
    try {
      const payload = JSON.parse((evt as MessageEvent).data || '{}') as {
        revision?: number;
        updatedAt?: string;
        originClientId?: string;
        state?: Partial<LocalStoreState>;
      };
      if (payload.originClientId === TAB_CLIENT_ID) {
        notifySyncStatus({
          syncId,
          connected: true,
          revision: payload.revision ?? syncStatus.revision,
          lastSyncedAt: payload.updatedAt || syncStatus.lastSyncedAt,
        });
        return;
      }
      if (payload.state) {
        applyRemoteState(payload.state, payload.revision, payload.updatedAt);
      }
    } catch {
      // Ignore malformed SSE chunk
    }
  });

  es.onerror = () => {
    notifySyncStatus({ connected: false });
  };
}

async function initSyncConnection(syncId: string, pushIfMissing: boolean): Promise<void> {
  notifySyncStatus({ syncId, syncing: true, error: null });
  try {
    const res = await fetch(`/api/workspace-sync/${encodeURIComponent(syncId)}`, {
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as {
      exists?: boolean;
      revision?: number;
      updatedAt?: string;
      state?: Partial<LocalStoreState>;
    };
    if (res.ok && data.exists && data.state) {
      applyRemoteState(data.state, data.revision, data.updatedAt);
    } else if (pushIfMissing) {
      await pushStateToServer(syncId, readStore());
    } else {
      notifySyncStatus({ syncId, connected: true, syncing: false });
    }
  } catch (err) {
    notifySyncStatus({
      syncId,
      syncing: false,
      error: err instanceof Error ? err.message : 'Live sync connection error.',
    });
  }
  connectSyncStream(syncId);
}

export function subscribeSyncStatus(onData: (status: SyncStatusState) => void): () => void {
  syncStatusListeners.add(onData);
  onData({ ...syncStatus });
  return () => {
    syncStatusListeners.delete(onData);
  };
}

export async function enableLiveSyncLink(customCode?: string): Promise<string> {
  const cleanedCustom = (customCode || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const syncId = isValidSyncIdFormat(cleanedCustom)
    ? cleanedCustom
    : getActiveSyncId() || `gold-${Math.random().toString(36).slice(2, 8)}`;

  if (typeof window !== 'undefined') {
    window.localStorage.setItem(SYNC_ID_STORAGE_KEY, syncId);
    const url = new URL(window.location.href);
    url.searchParams.set('sync', syncId);
    window.history.replaceState({}, '', url.toString());
  }

  await pushStateToServer(syncId, readStore());
  connectSyncStream(syncId);
  return syncId;
}

export function disableLiveSyncLink(): void {
  if (activeEventSource) {
    activeEventSource.close();
    activeEventSource = null;
  }
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = null;
  }
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(SYNC_ID_STORAGE_KEY);
    const url = new URL(window.location.href);
    url.searchParams.delete('sync');
    window.history.replaceState({}, '', url.toString());
  }
  notifySyncStatus({
    syncId: null,
    connected: false,
    syncing: false,
    revision: 0,
    lastSyncedAt: null,
    error: null,
  });
}

export async function forcePushSyncNow(): Promise<void> {
  const sid = getActiveSyncId();
  if (!sid) {
    await enableLiveSyncLink();
    return;
  }
  await pushStateToServer(sid, readStore());
}

function sortedLotRules(list: LotRuleTier[]): LotRuleTier[] {
  return [...list].sort((a, b) => a.minBalance - b.minBalance || a.sortOrder - b.sortOrder);
}

function sortedTrades(list: TradeEntry[]): TradeEntry[] {
  return [...list].sort(
    (a, b) =>
      b.tradeDate.localeCompare(a.tradeDate) ||
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
}

function sortedCash(list: CashTransaction[]): CashTransaction[] {
  return [...list].sort(
    (a, b) =>
      b.txDate.localeCompare(a.txDate) ||
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
}

function notifyAll(state: LocalStoreState) {
  workspaceListeners.forEach((cb) => cb({ ...state.workspace }));
  lotRulesListeners.forEach((cb) => cb(sortedLotRules(state.lotRules)));
  accountsListeners.forEach((cb) => cb([...state.brokerAccounts]));
  tradesListeners.forEach((cb) => cb(sortedTrades(state.trades)));
  cashListeners.forEach((cb) => cb(sortedCash(state.cashTransactions)));
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) {
      memoryState = null;
      notifyAll(readStore());
    }
  });
}

export async function ensureLocalWorkspaceSeeded(): Promise<void> {
  readStore();
  const sid = getActiveSyncId();
  if (sid) {
    const cameFromUrl =
      typeof window !== 'undefined' &&
      Boolean(new URLSearchParams(window.location.search).get('sync'));
    await initSyncConnection(sid, !cameFromUrl);
  }
}

export function subscribeWorkspace(
  _uid: string,
  onData: (ws: UserWorkspace | null) => void,
  _onError: (err: Error) => void
): () => void {
  workspaceListeners.add(onData);
  onData({ ...readStore().workspace });
  return () => {
    workspaceListeners.delete(onData);
  };
}

export function subscribeLotRules(
  _uid: string,
  onData: (rules: LotRuleTier[]) => void,
  _onError: (err: Error) => void
): () => void {
  lotRulesListeners.add(onData);
  onData(sortedLotRules(readStore().lotRules));
  return () => {
    lotRulesListeners.delete(onData);
  };
}

export function subscribeBrokerAccounts(
  _uid: string,
  onData: (accounts: BrokerAccount[]) => void,
  _onError: (err: Error) => void
): () => void {
  accountsListeners.add(onData);
  onData([...readStore().brokerAccounts]);
  return () => {
    accountsListeners.delete(onData);
  };
}

export function subscribeTrades(
  _uid: string,
  onData: (trades: TradeEntry[]) => void,
  _onError: (err: Error) => void
): () => void {
  tradesListeners.add(onData);
  onData(sortedTrades(readStore().trades));
  return () => {
    tradesListeners.delete(onData);
  };
}

export function subscribeCashTransactions(
  _uid: string,
  onData: (txs: CashTransaction[]) => void,
  _onError: (err: Error) => void
): () => void {
  cashListeners.add(onData);
  onData(sortedCash(readStore().cashTransactions));
  return () => {
    cashListeners.delete(onData);
  };
}

export async function updateWorkspace(
  _uid: string,
  patch: Partial<
    Pick<
      UserWorkspace,
      | 'displayName'
      | 'language'
      | 'usdToInrRate'
      | 'activeAccountId'
      | 'lotStepAmount'
      | 'lotStepIncrement'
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
): Promise<void> {
  const store = readStore();
  const nextWs: UserWorkspace = {
    ...store.workspace,
    ...(patch.displayName !== undefined ? { displayName: clampStr(patch.displayName, 120) } : {}),
    ...(patch.language !== undefined
      ? { language: (patch.language === 'gu' ? 'gu' : 'en') as Language }
      : {}),
    ...(patch.usdToInrRate !== undefined
      ? { usdToInrRate: clampNum(round2(patch.usdToInrRate), 1, 1000) }
      : {}),
    ...(patch.activeAccountId !== undefined
      ? { activeAccountId: clampStr(patch.activeAccountId, 128) }
      : {}),
    ...(patch.lotStepAmount !== undefined
      ? { lotStepAmount: clampNum(round2(patch.lotStepAmount), 1, 1000000) }
      : {}),
    ...(patch.lotStepIncrement !== undefined
      ? { lotStepIncrement: clampNum(round2(patch.lotStepIncrement), 0.01, 100) }
      : {}),
    ...(patch.themeId !== undefined ? { themeId: clampStr(patch.themeId, 40) as ThemeId } : {}),
    ...(patch.customCanvasBg !== undefined
      ? { customCanvasBg: clampStr(patch.customCanvasBg, 20) }
      : {}),
    ...(patch.customSurfaceBg !== undefined
      ? { customSurfaceBg: clampStr(patch.customSurfaceBg, 20) }
      : {}),
    ...(patch.customTextColor !== undefined
      ? { customTextColor: clampStr(patch.customTextColor, 20) }
      : {}),
    ...(patch.customAccentColor !== undefined
      ? { customAccentColor: clampStr(patch.customAccentColor, 20) }
      : {}),
    ...(patch.glassBlur !== undefined
      ? { glassBlur: Math.round(clampNum(patch.glassBlur, 0, 40)) }
      : {}),
    ...(patch.glassOpacity !== undefined
      ? { glassOpacity: Math.round(clampNum(patch.glassOpacity, 10, 100)) }
      : {}),
    ...(patch.cardRadiusPx !== undefined
      ? {
          cardRadiusPx:
            typeof patch.cardRadiusPx === 'number'
              ? Math.round(clampNum(patch.cardRadiusPx, 6, 32))
              : undefined,
        }
      : {}),
    ...(patch.fontFamily !== undefined
      ? { fontFamily: clampStr(patch.fontFamily, 40) as FontPresetId }
      : {}),
    ...(patch.fontScale !== undefined
      ? { fontScale: Math.round(clampNum(patch.fontScale, 85, 125)) }
      : {}),
    updatedAt: new Date().toISOString(),
  };

  writeStore({ ...store, workspace: nextWs });
}

export async function createBrokerAccount(
  uid: string,
  input: {
    accountLabel: string;
    brokerName: string;
    serverName: string;
    accountNumber: string;
    accountPassword: string;
    accountType: AccountType;
    openingBalance: number;
    dailyTargetPercent: number;
    dailyTargetMinPercent?: number;
    dailyTargetMaxPercent?: number;
    monthlyTargetPercent?: number;
    monthlyTargetMinPercent?: number;
    monthlyTargetMaxPercent?: number;
    dailyLossLimitPercent?: number;
    monthlyLossLimitPercent?: number;
    enforceLossLock?: boolean;
    dailyInterestMode: InterestMode;
    monthlyInterestMode: InterestMode;
    monthlyTradingDays: number;
    autoTradingDays?: boolean;
    includeWeekends?: boolean;
    mobileNumber?: string;
    gmailId?: string;
    leverage?: string;
    status?: BrokerAccountStatus;
    gmailVerified?: boolean;
    otpVerifiedAt?: string;
    approvedAt?: string;
  }
): Promise<string> {
  const store = readStore();
  const accountId = makeSafeId('acc');
  const nowIso = new Date().toISOString();

  const dMin = clampNum(round2(input.dailyTargetMinPercent ?? input.dailyTargetPercent), 0.01, 100);
  const dMax = clampNum(round2(Math.max(dMin, input.dailyTargetMaxPercent ?? dMin)), 0.01, 100);
  const mMin = clampNum(
    round2(input.monthlyTargetMinPercent ?? input.monthlyTargetPercent ?? 10),
    0.01,
    10000
  );
  const mMax = clampNum(round2(Math.max(mMin, input.monthlyTargetMaxPercent ?? mMin)), 0.01, 10000);
  const dLoss = clampNum(round2(input.dailyLossLimitPercent ?? 2), 0.1, 100);
  const mLoss = clampNum(round2(input.monthlyLossLimitPercent ?? 12), 0.5, 100);

  const acc: BrokerAccount = {
    id: accountId,
    userId: uid,
    accountLabel: clampStr(input.accountLabel, 80) || 'Gold Account',
    brokerName: clampStr(input.brokerName, 80) || 'Broker',
    serverName: clampStr(input.serverName, 80),
    accountNumber: clampStr(input.accountNumber, 64) || '0000',
    accountPassword: clampStr(input.accountPassword, 128),
    accountType: input.accountType,
    openingBalance: clampNum(round2(input.openingBalance), 0, 100000000),
    dailyTargetPercent: dMin,
    dailyTargetMinPercent: dMin,
    dailyTargetMaxPercent: dMax,
    monthlyTargetPercent: mMin,
    monthlyTargetMinPercent: mMin,
    monthlyTargetMaxPercent: mMax,
    dailyLossLimitPercent: dLoss,
    monthlyLossLimitPercent: mLoss,
    enforceLossLock: input.enforceLossLock !== false,
    dailyInterestMode: input.dailyInterestMode,
    monthlyInterestMode: input.monthlyInterestMode,
    monthlyTradingDays: Math.round(clampNum(input.monthlyTradingDays, 1, 31)),
    autoTradingDays: input.autoTradingDays !== false,
    includeWeekends: Boolean(input.includeWeekends),
    mobileNumber: clampStr(input.mobileNumber || '', 24),
    gmailId: clampStr(input.gmailId || '', 120),
    leverage: clampStr(input.leverage || '1:500', 20) || '1:500',
    status: input.status || 'active',
    gmailVerified: Boolean(input.gmailVerified),
    ...(input.otpVerifiedAt ? { otpVerifiedAt: clampStr(input.otpVerifiedAt, 40) } : {}),
    ...(input.approvedAt ? { approvedAt: clampStr(input.approvedAt, 40) } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  writeStore({
    ...store,
    brokerAccounts: [...store.brokerAccounts, acc],
  });
  return accountId;
}

export async function updateBrokerAccount(
  _uid: string,
  accountId: string,
  patch: Partial<{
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
    dailyLossLimitPercent: number;
    monthlyLossLimitPercent: number;
    enforceLossLock: boolean;
    dailyInterestMode: InterestMode;
    monthlyInterestMode: InterestMode;
    monthlyTradingDays: number;
    autoTradingDays: boolean;
    includeWeekends: boolean;
    mobileNumber: string;
    gmailId: string;
    leverage: string;
    status: BrokerAccountStatus;
    gmailVerified: boolean;
    otpVerifiedAt: string;
    approvedAt: string;
  }>
): Promise<void> {
  const store = readStore();
  const nextAccounts = store.brokerAccounts.map((acc) => {
    if (acc.id !== accountId) return acc;
    const updated: BrokerAccount = { ...acc, updatedAt: new Date().toISOString() };
    if (patch.accountLabel !== undefined) {
      updated.accountLabel = clampStr(patch.accountLabel, 80) || 'Gold Account';
    }
    if (patch.brokerName !== undefined) {
      updated.brokerName = clampStr(patch.brokerName, 80) || 'Broker';
    }
    if (patch.serverName !== undefined) updated.serverName = clampStr(patch.serverName, 80);
    if (patch.accountNumber !== undefined) {
      updated.accountNumber = clampStr(patch.accountNumber, 64) || '0000';
    }
    if (patch.accountPassword !== undefined) {
      updated.accountPassword = clampStr(patch.accountPassword, 128);
    }
    if (patch.accountType !== undefined) updated.accountType = patch.accountType;
    if (patch.openingBalance !== undefined) {
      updated.openingBalance = clampNum(round2(patch.openingBalance), 0, 100000000);
    }
    if (patch.dailyTargetPercent !== undefined && Number.isFinite(patch.dailyTargetPercent)) {
      updated.dailyTargetPercent = clampNum(round2(patch.dailyTargetPercent), 0.01, 100);
    }
    if (patch.dailyTargetMinPercent !== undefined && Number.isFinite(patch.dailyTargetMinPercent)) {
      const clampedMin = clampNum(round2(patch.dailyTargetMinPercent), 0.01, 100);
      updated.dailyTargetMinPercent = clampedMin;
      if (patch.dailyTargetPercent === undefined) {
        updated.dailyTargetPercent = clampedMin;
      }
    }
    if (patch.dailyTargetMaxPercent !== undefined && Number.isFinite(patch.dailyTargetMaxPercent)) {
      const minRef = updated.dailyTargetMinPercent ?? 0.01;
      updated.dailyTargetMaxPercent = clampNum(
        round2(Math.max(minRef, patch.dailyTargetMaxPercent)),
        0.01,
        100
      );
    }
    if (patch.monthlyTargetPercent !== undefined && Number.isFinite(patch.monthlyTargetPercent)) {
      updated.monthlyTargetPercent = clampNum(round2(patch.monthlyTargetPercent), 0.01, 10000);
    }
    if (
      patch.monthlyTargetMinPercent !== undefined &&
      Number.isFinite(patch.monthlyTargetMinPercent)
    ) {
      const clampedMMin = clampNum(round2(patch.monthlyTargetMinPercent), 0.01, 10000);
      updated.monthlyTargetMinPercent = clampedMMin;
      if (patch.monthlyTargetPercent === undefined) {
        updated.monthlyTargetPercent = clampedMMin;
      }
    }
    if (
      patch.monthlyTargetMaxPercent !== undefined &&
      Number.isFinite(patch.monthlyTargetMaxPercent)
    ) {
      const mMinRef = updated.monthlyTargetMinPercent ?? 0.01;
      updated.monthlyTargetMaxPercent = clampNum(
        round2(Math.max(mMinRef, patch.monthlyTargetMaxPercent)),
        0.01,
        10000
      );
    }
    if (patch.dailyInterestMode !== undefined) updated.dailyInterestMode = patch.dailyInterestMode;
    if (patch.dailyLossLimitPercent !== undefined && Number.isFinite(patch.dailyLossLimitPercent)) {
      updated.dailyLossLimitPercent = clampNum(round2(patch.dailyLossLimitPercent), 0.1, 100);
    }
    if (
      patch.monthlyLossLimitPercent !== undefined &&
      Number.isFinite(patch.monthlyLossLimitPercent)
    ) {
      updated.monthlyLossLimitPercent = clampNum(round2(patch.monthlyLossLimitPercent), 0.5, 100);
    }
    if (patch.enforceLossLock !== undefined) {
      updated.enforceLossLock = Boolean(patch.enforceLossLock);
    }
    if (patch.monthlyInterestMode !== undefined) {
      updated.monthlyInterestMode = patch.monthlyInterestMode;
    }
    if (patch.monthlyTradingDays !== undefined) {
      updated.monthlyTradingDays = Math.round(clampNum(patch.monthlyTradingDays, 1, 31));
    }
    if (patch.autoTradingDays !== undefined) updated.autoTradingDays = Boolean(patch.autoTradingDays);
    if (patch.includeWeekends !== undefined) updated.includeWeekends = Boolean(patch.includeWeekends);
    if (patch.mobileNumber !== undefined) updated.mobileNumber = clampStr(patch.mobileNumber, 24);
    if (patch.gmailId !== undefined) updated.gmailId = clampStr(patch.gmailId, 120);
    if (patch.leverage !== undefined) updated.leverage = clampStr(patch.leverage, 20);
    if (patch.status !== undefined) {
      updated.status =
        patch.status === 'pending' || patch.status === 'rejected' ? patch.status : 'active';
    }
    if (patch.gmailVerified !== undefined) updated.gmailVerified = Boolean(patch.gmailVerified);
    if (patch.otpVerifiedAt !== undefined) updated.otpVerifiedAt = clampStr(patch.otpVerifiedAt, 40);
    if (patch.approvedAt !== undefined) updated.approvedAt = clampStr(patch.approvedAt, 40);
    return updated;
  });

  writeStore({ ...store, brokerAccounts: nextAccounts });
}

export async function deleteBrokerAccount(_uid: string, accountId: string): Promise<void> {
  const store = readStore();
  writeStore({
    ...store,
    brokerAccounts: store.brokerAccounts.filter((a) => a.id !== accountId),
    trades: store.trades.filter((t) => t.accountId !== accountId),
    cashTransactions: store.cashTransactions.filter((c) => c.accountId !== accountId),
  });
}

export async function createTradeEntry(
  uid: string,
  input: {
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
): Promise<string> {
  const store = readStore();
  const tradeId = makeSafeId('trd');
  const nowIso = new Date().toISOString();

  const entry: TradeEntry = {
    id: tradeId,
    userId: uid,
    accountId: clampStr(input.accountId, 128),
    tradeDate: input.tradeDate,
    ...(input.tradeTime ? { tradeTime: clampStr(input.tradeTime, 40) } : {}),
    pair: clampStr(input.pair, 20) || 'XAUUSD',
    direction: input.direction,
    lotSize: clampNum(round2(input.lotSize), 0.01, 1000),
    ...(typeof input.openPrice === 'number' && Number.isFinite(input.openPrice) && input.openPrice > 0
      ? { openPrice: clampNum(round2(input.openPrice), 0, 10000000) }
      : {}),
    ...(typeof input.closePrice === 'number' &&
    Number.isFinite(input.closePrice) &&
    input.closePrice > 0
      ? { closePrice: clampNum(round2(input.closePrice), 0, 10000000) }
      : {}),
    allowedLotAtTrade: clampNum(round2(input.allowedLotAtTrade), 0, 1000),
    balanceBeforeTrade: clampNum(round2(input.balanceBeforeTrade), 0, 100000000),
    pnlUsd: clampNum(round2(input.pnlUsd), -100000000, 100000000),
    riskStatus: input.riskStatus,
    isOvertrade: Boolean(input.isOvertrade),
    notes: clampStr(input.notes, 300),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  writeStore({ ...store, trades: [entry, ...store.trades] });
  return tradeId;
}

export async function updateTradeEntry(
  _uid: string,
  tradeId: string,
  patch: Partial<{
    tradeDate: string;
    tradeTime: string;
    pair: string;
    direction: TradeDirection;
    lotSize: number;
    openPrice: number;
    closePrice: number;
    allowedLotAtTrade: number;
    balanceBeforeTrade: number;
    pnlUsd: number;
    riskStatus: 'safe' | 'risky' | 'high_risk';
    isOvertrade: boolean;
    notes: string;
  }>
): Promise<void> {
  const store = readStore();
  const nextTrades = store.trades.map((tr) => {
    if (tr.id !== tradeId) return tr;
    const updated: TradeEntry = { ...tr, updatedAt: new Date().toISOString() };
    if (patch.tradeDate !== undefined) updated.tradeDate = patch.tradeDate;
    if (patch.tradeTime !== undefined) updated.tradeTime = clampStr(patch.tradeTime, 40);
    if (patch.pair !== undefined) updated.pair = clampStr(patch.pair, 20) || 'XAUUSD';
    if (patch.direction !== undefined) updated.direction = patch.direction;
    if (patch.lotSize !== undefined) updated.lotSize = clampNum(round2(patch.lotSize), 0.01, 1000);
    if (patch.openPrice !== undefined && Number.isFinite(patch.openPrice)) {
      updated.openPrice = clampNum(round2(patch.openPrice), 0, 10000000);
    }
    if (patch.closePrice !== undefined && Number.isFinite(patch.closePrice)) {
      updated.closePrice = clampNum(round2(patch.closePrice), 0, 10000000);
    }
    if (patch.allowedLotAtTrade !== undefined) {
      updated.allowedLotAtTrade = clampNum(round2(patch.allowedLotAtTrade), 0, 1000);
    }
    if (patch.balanceBeforeTrade !== undefined) {
      updated.balanceBeforeTrade = clampNum(round2(patch.balanceBeforeTrade), 0, 100000000);
    }
    if (patch.pnlUsd !== undefined) {
      updated.pnlUsd = clampNum(round2(patch.pnlUsd), -100000000, 100000000);
    }
    if (patch.riskStatus !== undefined) updated.riskStatus = patch.riskStatus;
    if (patch.isOvertrade !== undefined) updated.isOvertrade = Boolean(patch.isOvertrade);
    if (patch.notes !== undefined) updated.notes = clampStr(patch.notes, 300);
    return updated;
  });

  writeStore({ ...store, trades: nextTrades });
}

export async function deleteTradeEntry(_uid: string, tradeId: string): Promise<void> {
  const store = readStore();
  writeStore({
    ...store,
    trades: store.trades.filter((t) => t.id !== tradeId),
  });
}

export async function createCashTransaction(
  uid: string,
  input: {
    accountId: string;
    type: CashTxType;
    amountUsd: number;
    amountInr?: number;
    effectiveRate?: number;
    txDate: string;
    method: string;
    notes: string;
  }
): Promise<string> {
  const store = readStore();
  const txId = makeSafeId('cash');
  const nowIso = new Date().toISOString();

  const amountUsd = clampNum(round2(input.amountUsd), 0.01, 100000000);
  const amountInr =
    typeof input.amountInr === 'number' && Number.isFinite(input.amountInr) && input.amountInr > 0
      ? clampNum(round2(input.amountInr), 0.01, 10000000000)
      : undefined;
  const effectiveRate =
    typeof input.effectiveRate === 'number' &&
    Number.isFinite(input.effectiveRate) &&
    input.effectiveRate > 0
      ? clampNum(round2(input.effectiveRate), 0.01, 100000)
      : amountInr
        ? clampNum(round2(amountInr / amountUsd), 0.01, 100000)
        : undefined;

  const tx: CashTransaction = {
    id: txId,
    userId: uid,
    accountId: clampStr(input.accountId, 128),
    type: input.type === 'withdrawal' ? 'withdrawal' : 'deposit',
    amountUsd,
    ...(amountInr !== undefined ? { amountInr } : {}),
    ...(effectiveRate !== undefined ? { effectiveRate } : {}),
    txDate: input.txDate,
    method: clampStr(input.method, 60) || 'Bank / UPI',
    notes: clampStr(input.notes, 300),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  writeStore({
    ...store,
    cashTransactions: [tx, ...store.cashTransactions],
  });
  return txId;
}

export async function deleteCashTransaction(_uid: string, txId: string): Promise<void> {
  const store = readStore();
  writeStore({
    ...store,
    cashTransactions: store.cashTransactions.filter((c) => c.id !== txId),
  });
}

export async function createLotRule(
  uid: string,
  input: { minBalance: number; maxBalance: number; lotSize: number; sortOrder: number }
): Promise<string> {
  const store = readStore();
  const ruleId = makeSafeId('tier');
  const nowIso = new Date().toISOString();
  const minBal = clampNum(round2(input.minBalance), 0, 100000000);
  const maxBal = clampNum(round2(Math.max(minBal, input.maxBalance)), minBal, 100000000);

  const rule: LotRuleTier = {
    id: ruleId,
    userId: uid,
    minBalance: minBal,
    maxBalance: maxBal,
    lotSize: clampNum(round2(input.lotSize), 0.01, 1000),
    sortOrder: Math.round(clampNum(input.sortOrder, 0, 1000)),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  writeStore({ ...store, lotRules: [...store.lotRules, rule] });
  return ruleId;
}

export async function updateLotRule(
  _uid: string,
  ruleId: string,
  patch: Partial<{ minBalance: number; maxBalance: number; lotSize: number; sortOrder: number }>
): Promise<void> {
  const store = readStore();
  const nextRules = store.lotRules.map((r) => {
    if (r.id !== ruleId) return r;
    const minBalance =
      patch.minBalance !== undefined ? clampNum(round2(patch.minBalance), 0, 100000000) : r.minBalance;
    const maxBalance =
      patch.maxBalance !== undefined
        ? clampNum(round2(Math.max(minBalance, patch.maxBalance)), minBalance, 100000000)
        : Math.max(minBalance, r.maxBalance);
    return {
      ...r,
      minBalance,
      maxBalance,
      lotSize:
        patch.lotSize !== undefined ? clampNum(round2(patch.lotSize), 0.01, 1000) : r.lotSize,
      sortOrder:
        patch.sortOrder !== undefined ? Math.round(clampNum(patch.sortOrder, 0, 1000)) : r.sortOrder,
      updatedAt: new Date().toISOString(),
    };
  });
  writeStore({ ...store, lotRules: nextRules });
}

export async function deleteLotRule(_uid: string, ruleId: string): Promise<void> {
  const store = readStore();
  writeStore({
    ...store,
    lotRules: store.lotRules.filter((r) => r.id !== ruleId),
  });
}

export async function resetDefaultLotRules(uid: string, _existingRules: LotRuleTier[]): Promise<void> {
  const store = readStore();
  const nowIso = new Date().toISOString();
  writeStore({
    ...store,
    lotRules: DEFAULT_LOT_TIER_SEEDS.map((seed) => ({
      id: seed.id,
      userId: uid,
      minBalance: seed.minBalance,
      maxBalance: seed.maxBalance,
      lotSize: seed.lotSize,
      sortOrder: seed.sortOrder,
      createdAt: nowIso,
      updatedAt: nowIso,
    })),
  });
}

export interface WorkspaceBackupFile {
  app: string;
  version: number;
  exportedAt: string;
  data: LocalStoreState;
}

export function exportWorkspaceBackup(): WorkspaceBackupFile {
  const current = readStore();
  return {
    app: 'VaadonTradeAI',
    version: 1,
    exportedAt: new Date().toISOString(),
    data: {
      workspace: { ...current.workspace },
      lotRules: [...current.lotRules],
      brokerAccounts: [...current.brokerAccounts],
      trades: [...current.trades],
      cashTransactions: [...current.cashTransactions],
    },
  };
}

export function parseBackupPayload(rawInput: unknown): Partial<LocalStoreState> {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new Error('Invalid backup format: expected a JSON object.');
  }
  const obj = rawInput as Record<string, unknown>;
  const candidate =
    obj.data && typeof obj.data === 'object' ? (obj.data as Partial<LocalStoreState>) : (obj as Partial<LocalStoreState>);

  if (
    !candidate.workspace &&
    !Array.isArray(candidate.brokerAccounts) &&
    !Array.isArray(candidate.trades) &&
    !Array.isArray(candidate.cashTransactions) &&
    !Array.isArray(candidate.lotRules)
  ) {
    throw new Error('No valid workspace, accounts, trades, or rules found in backup.');
  }
  return candidate;
}

export async function importWorkspaceBackup(
  rawInput: unknown,
  mode: 'merge' | 'replace'
): Promise<{
  accountsAdded: number;
  tradesAdded: number;
  cashAdded: number;
  rulesAdded: number;
}> {
  const incoming = parseBackupPayload(rawInput);
  const current = readStore();
  const nowIso = new Date().toISOString();

  if (mode === 'replace') {
    const nextState = sanitizeLoadedState(incoming);
    nextState.workspace.updatedAt = nowIso;
    writeStore(nextState);
    return {
      accountsAdded: nextState.brokerAccounts.length,
      tradesAdded: nextState.trades.length,
      cashAdded: nextState.cashTransactions.length,
      rulesAdded: nextState.lotRules.length,
    };
  }

  // Merge / Add Data mode: append new items without overwriting existing entries
  const mergeById = <T extends { id: string }>(existing: T[], added: T[]): { merged: T[]; count: number } => {
    const seen = new Set(existing.map((x) => x.id));
    let count = 0;
    const out = [...existing];
    for (const item of added) {
      if (!item || typeof item !== 'object') continue;
      const itemId = item.id || makeSafeId('imp');
      if (!seen.has(itemId)) {
        seen.add(itemId);
        out.push({ ...item, id: itemId });
        count += 1;
      }
    }
    return { merged: out, count };
  };

  const accRes = mergeById(
    current.brokerAccounts,
    Array.isArray(incoming.brokerAccounts) ? incoming.brokerAccounts : []
  );
  const tradeRes = mergeById(
    current.trades,
    Array.isArray(incoming.trades) ? incoming.trades : []
  );
  const cashRes = mergeById(
    current.cashTransactions,
    Array.isArray(incoming.cashTransactions) ? incoming.cashTransactions : []
  );
  const ruleRes = mergeById(
    current.lotRules,
    Array.isArray(incoming.lotRules) ? incoming.lotRules : []
  );

  const nextState: LocalStoreState = {
    workspace: {
      ...current.workspace,
      updatedAt: nowIso,
    },
    brokerAccounts: accRes.merged,
    trades: tradeRes.merged,
    cashTransactions: cashRes.merged,
    lotRules: ruleRes.merged,
  };
  writeStore(nextState);

  return {
    accountsAdded: accRes.count,
    tradesAdded: tradeRes.count,
    cashAdded: cashRes.count,
    rulesAdded: ruleRes.count,
  };
}
