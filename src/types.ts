export type Language = 'en' | 'gu';

export type InterestMode = 'compounding' | 'simple';

export type AccountType = 'Standard' | 'Cent' | 'Raw Spread' | 'Pro' | 'Demo';

export type TradeDirection = 'BUY' | 'SELL';

export type RiskStatus = 'safe' | 'risky' | 'high_risk';

export type NavTab =
  | 'overview'
  | 'calendar'
  | 'lab'
  | 'journal'
  | 'journey'
  | 'ai'
  | 'funds'
  | 'rules'
  | 'accounts'
  | 'settings';

export type ThemeId =
  | 'alpine-serenity'
  | 'apple-android-hybrid'
  | 'apple-ios'
  | 'apple-ios-dark'
  | 'android-material'
  | 'aurum-light'
  | 'obsidian-gold'
  | 'emerald-mint'
  | 'midnight-cobalt'
  | 'crimson-carbon'
  | 'nordic-frost'
  | 'royal-plum'
  | 'cyber-emerald'
  | 'sandstone-bronze'
  | 'monochrome-ink'
  | 'glass-aurora';

export type FontPresetId =
  | 'jakarta'
  | 'inter'
  | 'poppins'
  | 'outfit'
  | 'dm-sans'
  | 'space-grotesk'
  | 'manrope'
  | 'playfair'
  | 'jetbrains-mono'
  | 'system-apple';

export interface UserWorkspace {
  uid: string;
  email: string;
  displayName: string;
  language: Language;
  usdToInrRate: number;
  activeAccountId: string;
  lotStepAmount: number;
  lotStepIncrement: number;
  themeId?: ThemeId;
  customCanvasBg?: string;
  customSurfaceBg?: string;
  customTextColor?: string;
  customAccentColor?: string;
  glassBlur?: number;
  glassOpacity?: number;
  cardRadiusPx?: number;
  fontFamily?: FontPresetId;
  fontScale?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LotRuleTier {
  id: string;
  userId: string;
  minBalance: number;
  maxBalance: number;
  lotSize: number;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type BrokerAccountStatus = 'pending' | 'active' | 'rejected';

export interface BrokerAccount {
  id: string;
  userId: string;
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
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AiAccountRiskLevel = 'SAFE' | 'NEAR_RISKY' | 'RISKY';

export interface AiAccountAnalysis {
  status: AiAccountRiskLevel;
  headline: string;
  summary: string;
  riskFactors: string[];
  actionItems: string[];
  source: 'ai' | 'local';
}

export interface AiTradeJourneyReport {
  overallStage: string;
  headline: string;
  executiveSummary: string;
  journeyMilestones: string[];
  strengths: string[];
  blindSpots: string[];
  psychologyInsights: string[];
  sevenDayActionPlan: string[];
  bestPairInsight: string;
  source: 'ai' | 'local';
}

export interface TradeEntry {
  id: string;
  userId: string;
  accountId: string;
  tradeDate: string; // YYYY-MM-DD
  tradeTime?: string; // HH:MM or Open -> Close window
  pair: string;
  direction: TradeDirection;
  lotSize: number;
  openPrice?: number;
  closePrice?: number;
  allowedLotAtTrade: number;
  balanceBeforeTrade: number;
  pnlUsd: number;
  riskStatus: RiskStatus;
  isOvertrade: boolean;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExtractedScreenshotTrade {
  tradeDate: string;
  tradeTime: string;
  pair: string;
  direction: TradeDirection;
  lotSize: number;
  openPrice: number;
  closePrice: number;
  pnlUsd: number;
  notes: string;
}

export type CashTxType = 'deposit' | 'withdrawal';

export interface CashTransaction {
  id: string;
  userId: string;
  accountId: string;
  type: CashTxType;
  amountUsd: number;
  amountInr?: number;
  effectiveRate?: number;
  txDate: string; // YYYY-MM-DD
  method: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AiLotRulesAdvice {
  recommendedLotSummary: string;
  minimumXauusdStart: string;
  howToTrade: string[];
  dailyMonthlyGoalPlan: string[];
  precautions: string[];
  withdrawalTiming: string[];
  suggestedTiers: { minBalance: number; maxBalance: number; lotSize: number }[];
  source: 'ai' | 'local';
}

export type AutoScalingRiskMode = 'conservative' | 'balanced' | 'growth';

export interface AiAutoScalingResult {
  stepAmount: number;
  stepIncrement: number;
  riskProfile: 'Conservative' | 'Balanced' | 'Growth';
  rationale: string;
  safetyMarginNote: string;
  targetBalanceUsd?: number;
  suggestedLotForTarget?: number;
  generatedAt: string;
  source: 'ai';
}

export interface AiSuggestedPair {
  symbol: string;
  name: string;
  category: 'metals' | 'forex' | 'crypto';
  lotTip: string;
}

export interface LotResolution {
  allowedLot: number;
  matchedRangeLabel: string;
  isAutoScaled: boolean;
  nextTierMinBalance: number;
  nextTierLot: number;
}

export interface MonthlyDayRow {
  dayIndex: number;
  dateStr: string;
  dayOfMonth: number;
  weekdayLabel: string;
  isTradingDay: boolean;
  startBalance: number;
  targetProfit: number;
  endBalance: number;
  allowedLot: number;
  actualPnl: number;
  actualTradeCount: number;
  depositUsd?: number;
  withdrawalUsd?: number;
  cashTxCount?: number;
  hasRiskyTrade: boolean;
  hasHighRiskTrade: boolean;
  hasOvertrade: boolean;
}
