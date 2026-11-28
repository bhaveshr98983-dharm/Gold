import 'dotenv/config';
import express, { type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_BOOT_ID = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const app = express();
app.use(express.json({ limit: '20mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const MODEL_CHAIN = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;
const modelCooldownUntil: Record<string, number> = {};

function isRetryableModelError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('"code":429') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('"code":503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('overloaded') ||
    msg.includes('"code":404') ||
    msg.includes('NOT_FOUND')
  );
}

async function generateContentWithFallback(
  params: Omit<Parameters<typeof ai.models.generateContent>[0], 'model'>
) {
  let lastError: unknown;
  const now = Date.now();
  const activeModels = MODEL_CHAIN.filter((m) => (modelCooldownUntil[m] || 0) <= now);
  const candidatesToTry = activeModels.length > 0 ? activeModels : [...MODEL_CHAIN];

  for (const model of candidatesToTry) {
    try {
      return await ai.models.generateContent({
        ...params,
        model,
      });
    } catch (err) {
      lastError = err;
      if (isRetryableModelError(err)) {
        modelCooldownUntil[model] = Date.now() + 5 * 60 * 1000;
        console.warn(`Model ${model} unavailable/rate-limited, cooling down 5m and trying fallback...`);
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

function safeParseJsonObject(rawText: string): Record<string, unknown> {
  let cleaned = String(rawText || '').trim();
  if (!cleaned) return {};
  cleaned = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('AI returned an invalid JSON format.');
  }
}

function extractReadableErrorMessage(error: unknown, lang: 'en' | 'gu', fallbackMsg: string): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error || fallbackMsg);
  const lower = raw.toLowerCase();

  if (lower.includes('resource_exhausted') || lower.includes('"code":429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        lang === 'gu'
          ? 'AI ક્વોટા/રેટ લિમિટ હાલ પૂરી થઈ ગઈ છે. કૃપા કરીને થોડી વાર પછી ફરી પ્રયાસ કરો.'
          : 'AI daily/minute quota is temporarily reached. Please wait a moment and try again.',
    };
  }
  if (lower.includes('api key') || lower.includes('"code":403') || lower.includes('permission_denied')) {
    return {
      status: 403,
      message:
        lang === 'gu'
          ? 'AI API કી પરવાનગી ઉપલબ્ધ નથી. કૃપા કરીને API સેટિંગ્સ તપાસો.'
          : 'Gemini API key permission error. Please check your Gemini API configuration.',
    };
  }
  if (
    lower.includes('"code":400') ||
    lower.includes('invalid_argument') ||
    lower.includes('unable to process input image')
  ) {
    return {
      status: 400,
      message:
        lang === 'gu'
          ? 'સ્ક્રીનશોટ ફોર્મેટ વાંચી શકાયું નહીં. કૃપા કરીને PNG અથવા JPG સ્ક્રીનશોટ અપલોડ કરો.'
          : 'Could not read image format. Please upload a clear PNG or JPG screenshot.',
    };
  }
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; code?: number } };
    if (parsed?.error?.message) {
      return {
        status: Number(parsed.error.code) || 500,
        message: parsed.error.message,
      };
    }
  } catch {
    // plain text error
  }
  return { status: 500, message: raw || fallbackMsg };
}

function parseNumericValue(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  let str = String(value ?? '').trim();
  if (!str) return 0;
  // Handle Unicode minus and accounting parentheses e.g. "(12.50)" -> "-12.50"
  str = str.replace(/[\u2212\u2013\u2014]/g, '-');
  const isParenNegative = /^\(.*\)$/.test(str);
  str = str.replace(/[$,\s()]/g, '');
  const num = Number(str);
  if (!Number.isFinite(num)) return 0;
  return isParenNegative ? -Math.abs(num) : num;
}

function normalizeExtractedDate(raw: unknown, fallbackDate: string): string {
  const s = String(raw || '').trim();
  if (!s) return fallbackDate;
  // Extract YYYY-MM-DD or YYYY.MM.DD or YYYY/MM/DD anywhere in string
  const ymd = s.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (ymd) {
    const y = ymd[1];
    const m = ymd[2].padStart(2, '0');
    const d = ymd[3].padStart(2, '0');
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }
  // Extract DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})/);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    const y = dmy[3];
    // Assume DD/MM/YYYY unless second > 12
    const day = second > 12 ? second : first;
    const month = second > 12 ? first : second;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return fallbackDate;
}

interface AnalyzeAccountBody {
  accountLabel?: string;
  openingBalance?: number;
  currentBalance?: number;
  dailyTargetPercent?: number;
  dailyInterestMode?: string;
  monthlyInterestMode?: string;
  allowedLot?: number;
  matchedRangeLabel?: string;
  totalTrades?: number;
  todayTradesCount?: number;
  todayNetPnl?: number;
  todayTargetUsd?: number;
  riskyCount?: number;
  highRiskCount?: number;
  overtradeCount?: number;
  winRate?: number;
  monthlyNetPnl?: number;
  monthlyTargetUsd?: number;
  language?: 'en' | 'gu';
}

app.post('/api/ai/analyze-account', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
      });
      return;
    }

    const body = (req.body || {}) as AnalyzeAccountBody;
    const lang = body.language === 'gu' ? 'gu' : 'en';
    const languageInstruction =
      lang === 'gu'
        ? 'Write ALL output fields (headline, summary, riskFactors, actionItems) in clear, natural Gujarati script (using standard XAUUSD, Lot, USD terms where natural).'
        : 'Write ALL output fields (headline, summary, riskFactors, actionItems) in clear, concise English.';

    const metricsSummary = {
      accountLabel: String(body.accountLabel || 'XAUUSD Account'),
      openingBalanceUsd: Number(body.openingBalance || 0),
      currentBalanceUsd: Number(body.currentBalance || 0),
      dailyTargetPercent: Number(body.dailyTargetPercent || 0.5),
      dailyInterestMode: String(body.dailyInterestMode || 'compounding'),
      monthlyInterestMode: String(body.monthlyInterestMode || 'compounding'),
      allowedLotSize: Number(body.allowedLot || 0.01),
      lotRuleRange: String(body.matchedRangeLabel || '$1 - $399'),
      totalTradesLogged: Number(body.totalTrades || 0),
      todayTradesCount: Number(body.todayTradesCount || 0),
      todayNetPnlUsd: Number(body.todayNetPnl || 0),
      todayTargetUsd: Number(body.todayTargetUsd || 0),
      riskyTradesCount: Number(body.riskyCount || 0),
      highRiskTradesCount: Number(body.highRiskCount || 0),
      overtradesCount: Number(body.overtradeCount || 0),
      winRatePercent: Number(body.winRate || 0),
      monthToDateNetPnlUsd: Number(body.monthlyNetPnl || 0),
      monthlyTargetUsd: Number(body.monthlyTargetUsd || 0),
    };

    const response = await generateContentWithFallback({
      contents: `Analyze this Forex Gold (XAUUSD) trading account and classify whether the account is SAFE, NEAR_RISKY (borderline / approaching risky territory), or RISKY.\n\nAccount Telemetry:\n${JSON.stringify(metricsSummary, null, 2)}`,
      config: {
        systemInstruction: `You are a senior Forex Gold (XAUUSD) risk management auditor.
Evaluate the account strictly into one of three status values:
- "SAFE": Disciplined lot sizing (zero or minimal rule breaks), no overtrading pattern, healthy capital buffer above drawdown.
- "NEAR_RISKY": Borderline / near risky — e.g. occasional risky lot trade, overtrading after hitting daily target, drawdown between 5%-15% below opening balance, or balance sitting close to dropping below a lot tier.
- "RISKY": High-risk lot usage, repeated overtrading, severe drawdown (>15% below opening balance), or aggressive daily target risk.
Keep summary to 2 concise sentences, 2-3 specific riskFactors, and 2-3 concrete actionItems.
${languageInstruction}`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            status: {
              type: Type.STRING,
              enum: ['SAFE', 'NEAR_RISKY', 'RISKY'],
              description: 'Overall account safety classification.',
            },
            headline: {
              type: Type.STRING,
              description: 'Short 4-8 word verdict headline.',
            },
            summary: {
              type: Type.STRING,
              description: 'Concise 2-sentence explanation of account safety or risk.',
            },
            riskFactors: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Key observed safety or risk factors.',
            },
            actionItems: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Concrete next actions to keep the XAUUSD account safe.',
            },
          },
          required: ['status', 'headline', 'summary', 'riskFactors', 'actionItems'],
        },
      },
    });

    const parsed = safeParseJsonObject(response.text || '{}');
    res.json({ ...parsed, source: 'ai' });
  } catch (error) {
    console.error('AI analysis error:', error);
    const lang = (req.body as AnalyzeAccountBody)?.language === 'gu' ? 'gu' : 'en';
    const clean = extractReadableErrorMessage(error, lang, 'Failed to analyze account.');
    res.status(clean.status).json({ error: clean.message });
  }
});

interface AnalyzeFilteredBody {
  filterSummary?: string;
  timeframeLabel?: string;
  tradeCount?: number;
  netPnlUsd?: number;
  grossProfitUsd?: number;
  grossLossUsd?: number;
  winRate?: number;
  safeCount?: number;
  riskyCount?: number;
  highRiskCount?: number;
  overtradeCount?: number;
  sampleTrades?: {
    date: string;
    direction: string;
    lot: number;
    allowedLot: number;
    pnlUsd: number;
    riskStatus: string;
    isOvertrade: boolean;
  }[];
  language?: 'en' | 'gu';
}

app.post('/api/ai/analyze-filtered', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
      });
      return;
    }

    const body = (req.body || {}) as AnalyzeFilteredBody;
    const lang = body.language === 'gu' ? 'gu' : 'en';
    const languageInstruction =
      lang === 'gu'
        ? 'Write ALL output fields (headline, summary, patternsDetected, recommendations) in clear, natural Gujarati script.'
        : 'Write ALL output fields (headline, summary, patternsDetected, recommendations) in clear, concise English.';

    const response = await generateContentWithFallback({
      contents: `Analyze this filtered slice of XAUUSD Gold trades and give a discipline & profitability audit.\n\nFilter Context: ${String(body.filterSummary || 'All Trades')} (${String(body.timeframeLabel || 'All Days')})\nMetrics:\n${JSON.stringify(
        {
          tradeCount: Number(body.tradeCount || 0),
          netPnlUsd: Number(body.netPnlUsd || 0),
          grossProfitUsd: Number(body.grossProfitUsd || 0),
          grossLossUsd: Number(body.grossLossUsd || 0),
          winRate: Number(body.winRate || 0),
          safeCount: Number(body.safeCount || 0),
          riskyCount: Number(body.riskyCount || 0),
          highRiskCount: Number(body.highRiskCount || 0),
          overtradeCount: Number(body.overtradeCount || 0),
          sampleTrades: (body.sampleTrades || []).slice(0, 20),
        },
        null,
        2
      )}`,
      config: {
        systemInstruction: `You are a senior Forex Gold (XAUUSD) trading coach & risk auditor.
Classify the filtered slice as SAFE, NEAR_RISKY, or RISKY, summarize performance & discipline patterns, and provide 2-3 crisp recommendations.
${languageInstruction}`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            status: {
              type: Type.STRING,
              enum: ['SAFE', 'NEAR_RISKY', 'RISKY'],
            },
            headline: { type: Type.STRING },
            summary: { type: Type.STRING },
            patternsDetected: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            recommendations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['status', 'headline', 'summary', 'patternsDetected', 'recommendations'],
        },
      },
    });

    const parsed = safeParseJsonObject(response.text || '{}');
    res.json({ ...parsed, source: 'ai' });
  } catch (error) {
    console.error('Filtered AI analysis error:', error);
    const lang = (req.body as AnalyzeFilteredBody)?.language === 'gu' ? 'gu' : 'en';
    const clean = extractReadableErrorMessage(error, lang, 'Failed to analyze filtered trades.');
    res.status(clean.status).json({ error: clean.message });
  }
});

interface ParseScreenshotBody {
  imageBase64?: string;
  mimeType?: string;
  defaultDate?: string;
  language?: 'en' | 'gu';
}

app.post('/api/ai/parse-trade-screenshot', async (req, res) => {
  const body = (req.body || {}) as ParseScreenshotBody;
  const lang = body.language === 'gu' ? 'gu' : 'en';
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
      });
      return;
    }

    const rawImage = String(body.imageBase64 || '').trim();
    if (!rawImage) {
      res.status(400).json({ error: 'Screenshot image data is required.' });
      return;
    }

    const commaIndex = rawImage.indexOf(',');
    const headerMime =
      commaIndex > 0 ? rawImage.slice(0, commaIndex).match(/data:(image\/[^;]+);/i)?.[1] : undefined;
    const base64Data = (commaIndex >= 0 ? rawImage.slice(commaIndex + 1) : rawImage).replace(/\s+/g, '');
    if (!base64Data) {
      res.status(400).json({ error: 'Screenshot image payload is empty.' });
      return;
    }

    const requestedMime = String(body.mimeType || headerMime || 'image/jpeg').trim();
    const mimeType = requestedMime.startsWith('image/') ? requestedMime : 'image/jpeg';
    const fallbackDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(body.defaultDate || ''))
      ? String(body.defaultDate)
      : new Date().toISOString().slice(0, 10);

    const imagePart = {
      inlineData: {
        mimeType,
        data: base64Data,
      },
    };

    const textPart = {
      text: `Extract every visible closed or active trade entry from this trading screenshot (MT4, MT5 light/dark mode, Exness, XM, OctaFX, cTrader, TradingView, Binance, or broker history).
Fallback date if the screenshot omits the date/year: ${fallbackDate}.
Language for detectedSummary: ${lang === 'gu' ? 'Gujarati' : 'English'}.
Rules:
1. Extract EVERY individual trade row shown (if 1 trade is visible, return 1 item; if multiple rows are visible, return all rows in visual order). Do NOT include summary totals like "Profit:" / "Deposit:" / "Withdrawal:" / "Balance:" footer rows as trades.
2. For each trade extract:
   - tradeDate: "YYYY-MM-DD" (use ${fallbackDate} if year/date not shown, or parse e.g. 2026.11.16 -> 2026-11-16 or 16/11/2026 -> 2026-11-16).
   - tradeTime: Time or Open->Close time window string (e.g. "09:15 -> 09:42" or "14:32:10"), empty string "" if absent.
   - pair: Symbol normalized cleanly (e.g. "XAUUSD", "GOLD" -> "XAUUSD", "XAUUSDm" -> "XAUUSD", max 20 chars).
   - direction: strictly "BUY" or "SELL" (treat "buy limit"/"long" as "BUY", "sell limit"/"short" as "SELL").
   - lotSize: numeric lot/volume size (e.g. 0.01, 0.05; in MT4/MT5 often shown after buy/sell like "buy 0.02").
   - openPrice: numeric entry/open price (e.g. 2645.50), 0 if absent.
   - closePrice: numeric exit/close price (e.g. 2652.10), 0 if absent.
   - pnlUsd: signed profit/loss in USD (negative number for losses/red/minus sign, positive for profits/blue/green).
   - notes: short context like SL/TP or order type if visible (max 120 chars).`,
    };

    const response = await generateContentWithFallback({
      contents: { parts: [imagePart, textPart] },
      config: {
        systemInstruction:
          'You are an accurate OCR and financial trade parser for MT4/MT5/broker screenshots (light or dark UI). Extract exact numbers, dates, times, open/close prices, lot sizes, and signed USD P&L without hallucinating non-existent rows. If an image shows no trades at all, return trades: [].',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedSummary: {
              type: Type.STRING,
              description: 'Brief 1-sentence summary of what trades were extracted from the screenshot.',
            },
            trades: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  tradeDate: { type: Type.STRING },
                  tradeTime: { type: Type.STRING },
                  pair: { type: Type.STRING },
                  direction: { type: Type.STRING, enum: ['BUY', 'SELL'] },
                  lotSize: { type: Type.NUMBER },
                  openPrice: { type: Type.NUMBER },
                  closePrice: { type: Type.NUMBER },
                  pnlUsd: { type: Type.NUMBER },
                  notes: { type: Type.STRING },
                },
                required: ['pair', 'direction', 'lotSize', 'pnlUsd'],
              },
            },
          },
          required: ['detectedSummary', 'trades'],
        },
      },
    });

    const parsed = safeParseJsonObject(response.text || '{}') as {
      detectedSummary?: string;
      trades?: Array<Record<string, unknown>>;
    };

    const round2Local = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    const roundPriceLocal = (n: number) => Math.round((n + Number.EPSILON) * 100000) / 100000;

    const cleanTrades = (Array.isArray(parsed.trades) ? parsed.trades : [])
      .slice(0, 50)
      .map((item) => {
        const tradeDate = normalizeExtractedDate(item.tradeDate, fallbackDate);
        const tradeTime = String(item.tradeTime || '').trim().slice(0, 40);
        const rawPair = String(item.pair || 'XAUUSD')
          .toUpperCase()
          .replace(/[^A-Z0-9._-]/g, '')
          .slice(0, 20);
        const pair =
          rawPair === 'GOLD' || rawPair === 'GOLDUSD'
            ? 'XAUUSD'
            : rawPair === 'SILVER'
              ? 'XAGUSD'
              : rawPair === 'BITCOIN'
                ? 'BTCUSD'
                : rawPair || 'XAUUSD';
        const dirRaw = String(item.direction || 'BUY').toUpperCase();
        const direction = dirRaw.includes('SELL') || dirRaw.includes('SHORT') ? 'SELL' : 'BUY';
        const lotRaw = parseNumericValue(item.lotSize);
        const lotSize = lotRaw > 0 ? Math.min(1000, round2Local(lotRaw)) : 0.01;
        const openRaw = parseNumericValue(item.openPrice);
        const closeRaw = parseNumericValue(item.closePrice);
        const openPrice = openRaw > 0 ? Math.min(10000000, roundPriceLocal(openRaw)) : 0;
        const closePrice = closeRaw > 0 ? Math.min(10000000, roundPriceLocal(closeRaw)) : 0;
        const pnlRaw = parseNumericValue(item.pnlUsd);
        const pnlUsd = Math.max(-100000000, Math.min(100000000, round2Local(pnlRaw)));
        const notes = String(item.notes || '').trim().slice(0, 300);

        return {
          tradeDate,
          tradeTime,
          pair,
          direction,
          lotSize,
          openPrice,
          closePrice,
          pnlUsd,
          notes,
        };
      });

    res.json({
      detectedSummary: String(parsed.detectedSummary || `Extracted ${cleanTrades.length} trade(s).`),
      trades: cleanTrades,
    });
  } catch (error) {
    console.error('Screenshot trade parse error:', error);
    const clean = extractReadableErrorMessage(error, lang, 'Failed to parse trade screenshot.');
    res.status(clean.status).json({ error: clean.message });
  }
});

interface LotRulesAdvisorBody {
  capitalUsd?: number;
  usdToInrRate?: number;
  pair?: string;
  currentRules?: { minBalance: number; maxBalance: number; lotSize: number }[];
  dailyTargetPercent?: number;
  monthlyTargetPercent?: number;
  riskPercent?: number;
  stopLossUsd?: number;
  calculatedLot?: number;
  interestMode?: string;
  language?: 'en' | 'gu';
}

app.post('/api/ai/lot-rules-advisor', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
      });
      return;
    }

    const body = (req.body || {}) as LotRulesAdvisorBody;
    const capitalUsd = Math.max(1, Number(body.capitalUsd || 100));
    const usdToInrRate = Math.max(1, Number(body.usdToInrRate || 84.5));
    const pair = String(body.pair || 'XAUUSD').toUpperCase().slice(0, 20);
    const lang = body.language === 'gu' ? 'gu' : 'en';
    const capitalInr = Math.round(capitalUsd * usdToInrRate);
    const riskPercent = Math.min(50, Math.max(0.1, Number(body.riskPercent || 2)));
    const riskAmountUsd = Math.round(capitalUsd * (riskPercent / 100) * 100) / 100;
    const stopLossUsd = Math.max(0.5, Number(body.stopLossUsd || 5));
    const calculatedLot = Math.max(0.01, Number(body.calculatedLot || 0.01));

    const languageInstruction =
      lang === 'gu'
        ? 'Write ALL text explanations (recommendedLotSummary, minimumXauusdStart, howToTrade, dailyMonthlyGoalPlan, precautions, withdrawalTiming) in clear, practical Gujarati script (using standard terms like XAUUSD, Lot, Stop-Loss, USD, ₹).'
        : 'Write ALL text explanations in clear, concise English.';

    const response = await generateContentWithFallback({
      contents: `Build a complete capital-based lot size & trading discipline plan for a trader.
Trader Capital: $${capitalUsd} USD (approx ₹${capitalInr} INR at ₹${usdToInrRate}/$)
Primary Pair: ${pair}
Per-Trade Risk Budget: ${riskPercent}% ($${riskAmountUsd} max loss per trade) with ~$${stopLossUsd} stop-loss move -> Math-Recommended Lot Size: ${calculatedLot} Lot.
Current Settings: Daily Target ${body.dailyTargetPercent ?? 0.5}%, Monthly Target ${body.monthlyTargetPercent ?? 10}%, Mode: ${body.interestMode || 'compounding'}
Existing Lot Tiers: ${JSON.stringify((body.currentRules || []).slice(0, 10))}

Specifically answer all of these clearly:
1. Recommended Lot Size for $${capitalUsd} at ${riskPercent}% risk ($${riskAmountUsd} max SL): confirm exact safe lot size (${calculatedLot} Lot vs rule cap), explain how lot scales UP as balance grows and scales DOWN if balance drops.
2. Minimum USD capital required to start trading XAUUSD Gold safely (comparing Standard account micro lot 0.01 vs Cent account).
3. How to trade with $${capitalUsd} (position sizing, max concurrent orders, SL discipline, avoiding high-spread/news spikes).
4. How to set realistic Daily & Monthly Goals (show exact daily $ / ₹ and monthly $ / ₹ realistic targets for $${capitalUsd}).
5. Key precautions to keep in mind (strict ${riskPercent}% per-trade stop, 5% daily drawdown stop, no revenge trading, no overtrading once daily goal is met).
6. When and how much profit to withdraw (profit withdrawal schedule vs growing to next lot tier).
7. Suggest 5 clean incremental lot-rule tiers starting around or covering $${capitalUsd} up to scaling levels.`,
      config: {
        systemInstruction: `You are a conservative, practical Forex Gold (XAUUSD), Metals, Currencies & Crypto risk-management mentor.
Never promise guaranteed returns; give realistic capital preservation rules, clear numbers in USD and INR, and actionable guidance.
${languageInstruction}`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommendedLotSummary: { type: Type.STRING },
            minimumXauusdStart: { type: Type.STRING },
            howToTrade: { type: Type.ARRAY, items: { type: Type.STRING } },
            dailyMonthlyGoalPlan: { type: Type.ARRAY, items: { type: Type.STRING } },
            precautions: { type: Type.ARRAY, items: { type: Type.STRING } },
            withdrawalTiming: { type: Type.ARRAY, items: { type: Type.STRING } },
            suggestedTiers: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  minBalance: { type: Type.NUMBER },
                  maxBalance: { type: Type.NUMBER },
                  lotSize: { type: Type.NUMBER },
                },
                required: ['minBalance', 'maxBalance', 'lotSize'],
              },
            },
          },
          required: [
            'recommendedLotSummary',
            'minimumXauusdStart',
            'howToTrade',
            'dailyMonthlyGoalPlan',
            'precautions',
            'withdrawalTiming',
            'suggestedTiers',
          ],
        },
      },
    });

    const parsed = safeParseJsonObject(response.text || '{}');
    res.json({ ...parsed, source: 'ai' });
  } catch (error) {
    console.error('AI Lot Rules advisor error:', error);
    const clean = extractReadableErrorMessage(error, (req.body as LotRulesAdvisorBody)?.language === 'gu' ? 'gu' : 'en', 'Failed to generate AI lot rules plan.');
    res.status(clean.status).json({ error: clean.message });
  }
});

interface AutoScalingRuleBody {
  accountType?: string;
  openingBalance?: number;
  currentBalance?: number;
  targetScalingBalance?: number;
  leverage?: string;
  dailyTargetPercent?: number;
  monthlyTargetPercent?: number;
  dailyLossLimitPercent?: number;
  monthlyLossLimitPercent?: number;
  pair?: string;
  topTier?: { minBalance: number; maxBalance: number; lotSize: number };
  allTiers?: { minBalance: number; maxBalance: number; lotSize: number }[];
  riskMode?: 'conservative' | 'balanced' | 'growth';
  refreshNonce?: number;
  language?: 'en' | 'gu';
}

app.post('/api/ai/auto-scaling-rule', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
      });
      return;
    }

    const body = (req.body || {}) as AutoScalingRuleBody;
    const accountType = String(body.accountType || 'Standard');
    const openingBalance = Math.max(10, Number(body.openingBalance || 300));
    const currentBalance = Math.max(10, Number(body.currentBalance || openingBalance));
    const rawTargetScaling = Number(body.targetScalingBalance);
    const targetScalingBalance =
      Number.isFinite(rawTargetScaling) && rawTargetScaling > 0
        ? Math.round(rawTargetScaling * 100) / 100
        : undefined;
    const leverage = String(body.leverage || '1:200');
    const dailyTargetPercent = Math.max(0.1, Number(body.dailyTargetPercent || 1));
    const monthlyTargetPercent = Math.max(1, Number(body.monthlyTargetPercent || 15));
    const dailyLossLimitPercent = Math.max(0.5, Number(body.dailyLossLimitPercent || 2));
    const monthlyLossLimitPercent = Math.max(2, Number(body.monthlyLossLimitPercent || 12));
    const pair = String(body.pair || 'XAUUSD').toUpperCase().slice(0, 20);
    const riskMode =
      body.riskMode === 'conservative' || body.riskMode === 'growth'
        ? body.riskMode
        : 'balanced';
    const lang = body.language === 'gu' ? 'gu' : 'en';
    const topTier = body.topTier || { minBalance: 1000, maxBalance: 1299, lotSize: 0.04 };
    const allTiers = Array.isArray(body.allTiers) ? body.allTiers.slice(0, 12) : [topTier];
    const refreshNonce = Number(body.refreshNonce || 0);

    const languageInstruction =
      lang === 'gu'
        ? 'Write "rationale" and "safetyMarginNote" in clear, practical Gujarati script (using terms like XAUUSD, Lot, Step, Drawdown, USD).'
        : 'Write "rationale" and "safetyMarginNote" in clear, concise English.';

    const riskInstruction =
      riskMode === 'conservative'
        ? 'Prioritize maximum capital protection: choose a wider balance step (e.g., $300-$500 per +0.01 lot on Standard XAUUSD, proportional for larger accounts) so margin stays ultra-safe.'
        : riskMode === 'growth'
        ? 'Prioritize steady compounding momentum within the trader daily/overall loss limits: choose a tighter but disciplined balance step (e.g., $200-$300 per +0.01 or +0.02 lot) without over-leveraging.'
        : 'Choose an optimal balanced institutional-grade progression matching the existing bracket spacing and account risk guardrails.';

    const targetInstruction = targetScalingBalance
      ? `\n- Requested Target / Added Capital Balance to Size For: $${targetScalingBalance}`
      : '';

    const response = await generateContentWithFallback({
      contents: `Determine the exact "Incremental Auto-Scaling Beyond Top Tier" parameters (stepAmount in USD and stepIncrement in Lots) for this trading account.

Account Profile:
- Account Type: ${accountType}
- Primary Instrument: ${pair}
- Opening Balance: $${openingBalance} | Current Balance: $${currentBalance}${targetInstruction}
- Leverage: ${leverage}
- Daily Target: ${dailyTargetPercent}% | Monthly Target: ${monthlyTargetPercent}%
- Daily Loss Stop Guard: -${dailyLossLimitPercent}% | Overall Drawdown Guard: -${monthlyLossLimitPercent}%
- Calibration Style Requested: ${riskMode.toUpperCase()} (refresh cycle #${refreshNonce})

Existing Configured Brackets:
${JSON.stringify(allTiers)}

Highest Defined Tier:
$${topTier.minBalance} – $${topTier.maxBalance} => ${topTier.lotSize} Lot

Rules to follow strictly:
1. ${riskInstruction}
2. stepAmount MUST be a clean round USD integer (for example 150, 200, 250, 300, 350, 400, 500, or 1000 depending on account balance/tier scale; never tiny unrealistic numbers like 3 or 5 on Standard accounts).
3. stepIncrement MUST be a realistic broker lot step rounded to 2 decimals (e.g., 0.01, 0.02, 0.03, 0.05, 0.10; never excessive spikes like +0.50 lot per $3).
4. Ensure the resulting continuation above $${topTier.maxBalance} (${topTier.lotSize} Lot) keeps a normal 150-300 pip XAUUSD stop-loss well inside the ${dailyLossLimitPercent}% daily loss limit.
5. Also output suggestedLotForTarget: the exact safe recommended lot size (rounded to 2 decimals, >= 0.01) specifically for $${targetScalingBalance ?? currentBalance} consistent with the scaling rule and top tier. Mention this target balance & lot size in rationale when relevant.
6. ${languageInstruction}`,
      config: {
        systemInstruction:
          'You are a quantitative Forex & Gold (XAUUSD) risk-management engineer. Output precise, realistic lot-scaling parameters in strict JSON.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            stepAmount: {
              type: Type.NUMBER,
              description: 'Clean USD balance step above the top tier (e.g., 250, 300, 400, 500).',
            },
            stepIncrement: {
              type: Type.NUMBER,
              description: 'Incremental lot size added per balance step (e.g., 0.01, 0.02, 0.05).',
            },
            suggestedLotForTarget: {
              type: Type.NUMBER,
              description: 'Safe recommended lot size specifically for the requested target/scaled balance.',
            },
            riskProfile: {
              type: Type.STRING,
              enum: ['Conservative', 'Balanced', 'Growth'],
            },
            rationale: {
              type: Type.STRING,
              description: 'Concise 1-2 sentence explanation of how these values protect the account while scaling.',
            },
            safetyMarginNote: {
              type: Type.STRING,
              description: 'Concise 1-line drawdown and margin check note for each continuation step.',
            },
          },
          required: [
            'stepAmount',
            'stepIncrement',
            'suggestedLotForTarget',
            'riskProfile',
            'rationale',
            'safetyMarginNote',
          ],
        },
      },
    });

    const parsed = safeParseJsonObject(response.text || '{}') as {
      stepAmount?: number;
      stepIncrement?: number;
      suggestedLotForTarget?: number;
      riskProfile?: 'Conservative' | 'Balanced' | 'Growth';
      rationale?: string;
      safetyMarginNote?: string;
    };

    const rawStepAmount = Number(parsed.stepAmount);
    const rawStepInc = Number(parsed.stepIncrement);
    const rawTargetLot = Number(parsed.suggestedLotForTarget);
    const cleanStepAmount = Math.max(
      10,
      Math.min(100000, Math.round(Number.isFinite(rawStepAmount) ? rawStepAmount : 300))
    );
    const cleanStepInc = Math.max(
      0.01,
      Math.min(10, Math.round((Number.isFinite(rawStepInc) ? rawStepInc : 0.01) * 100) / 100)
    );
    const cleanTargetLot =
      Number.isFinite(rawTargetLot) && rawTargetLot > 0
        ? Math.max(0.01, Math.min(100, Math.round(rawTargetLot * 100) / 100))
        : undefined;

    res.json({
      stepAmount: cleanStepAmount,
      stepIncrement: cleanStepInc,
      targetBalanceUsd: targetScalingBalance ?? currentBalance,
      suggestedLotForTarget: cleanTargetLot,
      riskProfile:
        parsed.riskProfile === 'Conservative' || parsed.riskProfile === 'Growth'
          ? parsed.riskProfile
          : 'Balanced',
      rationale: String(parsed.rationale || '').trim(),
      safetyMarginNote: String(parsed.safetyMarginNote || '').trim(),
      generatedAt: new Date().toISOString(),
      source: 'ai',
    });
  } catch (error) {
    console.error('AI auto-scaling rule error:', error);
    const clean = extractReadableErrorMessage(
      error,
      (req.body as AutoScalingRuleBody)?.language === 'gu' ? 'gu' : 'en',
      'Failed to calculate AI auto-scaling rule.'
    );
    res.status(clean.status).json({ error: clean.message });
  }
});

interface SuggestPairsBody {
  query?: string;
  category?: string;
  language?: 'en' | 'gu';
}

app.post('/api/ai/suggest-pairs', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
      });
      return;
    }

    const body = (req.body || {}) as SuggestPairsBody;
    const query = String(body.query || 'popular forex, metals and crypto pairs').trim().slice(0, 120);
    const category = String(body.category || 'all').trim();
    const lang = body.language === 'gu' ? 'gu' : 'en';

    const response = await generateContentWithFallback({
      contents: `Return up to 12 real broker trading symbols (MT4/MT5/Crypto format, uppercase, max 16 chars) matching request: "${query}" (category filter: ${category}).
Include Metals (like XAUUSD, XAGUSD, XPTUSD, XPDUSD), Forex Currencies (majors/crosses/exotics like EURUSD, GBPJPY, USDINR), or Crypto (like BTCUSD, ETHUSD, SOLUSD, XRPUSD, BTCUSDT).
Provide lotTip in ${lang === 'gu' ? 'Gujarati' : 'English'} briefly explaining lot sizing / volatility note for each symbol.`,
      config: {
        systemInstruction:
          'You are a multi-asset broker symbol directory assistant for Forex Currencies, Precious Metals, and Cryptocurrencies. Output only real standardized MT5/broker tickers.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            pairs: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  symbol: { type: Type.STRING },
                  name: { type: Type.STRING },
                  category: { type: Type.STRING, enum: ['metals', 'forex', 'crypto'] },
                  lotTip: { type: Type.STRING },
                },
                required: ['symbol', 'name', 'category', 'lotTip'],
              },
            },
          },
          required: ['summary', 'pairs'],
        },
      },
    });

    const parsed = safeParseJsonObject(response.text || '{}') as {
      summary?: string;
      pairs?: Array<{ symbol?: string; name?: string; category?: string; lotTip?: string }>;
    };

    const cleanPairs = (Array.isArray(parsed.pairs) ? parsed.pairs : [])
      .slice(0, 16)
      .map((p) => ({
        symbol: String(p.symbol || '').toUpperCase().replace(/[^A-Z0-9._-]/g, '').slice(0, 20),
        name: String(p.name || p.symbol || '').trim().slice(0, 60),
        category:
          p.category === 'metals' || p.category === 'crypto' ? p.category : ('forex' as const),
        lotTip: String(p.lotTip || '').trim().slice(0, 140),
      }))
      .filter((p) => p.symbol.length >= 3);

    res.json({
      summary: String(parsed.summary || ''),
      pairs: cleanPairs,
    });
  } catch (error) {
    console.error('AI suggest pairs error:', error);
    const clean = extractReadableErrorMessage(error, (req.body as SuggestPairsBody)?.language === 'gu' ? 'gu' : 'en', 'Failed to suggest trading pairs.');
    res.status(clean.status).json({ error: clean.message });
  }
});

interface TradeJourneyBody {
  accountLabel?: string;
  brokerName?: string;
  leverage?: string;
  openingBalance?: number;
  currentBalance?: number;
  totalDeposits?: number;
  totalWithdrawals?: number;
  totalTrades?: number;
  winRate?: number;
  profitFactor?: number;
  disciplineScore?: number;
  riskyCount?: number;
  highRiskCount?: number;
  overtradeCount?: number;
  overtradeDaysCount?: number;
  bestDayPnl?: number;
  worstDayPnl?: number;
  maxWinStreak?: number;
  maxLossStreak?: number;
  dailyRange?: string;
  monthlyRange?: string;
  pairBreakdown?: { pair: string; trades: number; pnlUsd: number; winRate: number }[];
  recentTradesSample?: {
    date: string;
    pair: string;
    direction: string;
    lot: number;
    pnlUsd: number;
    riskStatus: string;
    isOvertrade: boolean;
  }[];
  language?: 'en' | 'gu';
}

app.post('/api/ai/trade-journey', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
      });
      return;
    }

    const body = (req.body || {}) as TradeJourneyBody;
    const lang = body.language === 'gu' ? 'gu' : 'en';
    const languageInstruction =
      lang === 'gu'
        ? 'Write ALL text fields in clear, encouraging, practical Gujarati script (using standard terms like XAUUSD, Lot, USD, Win Rate, Stop-Loss where helpful).'
        : 'Write ALL text fields in clear, crisp, institutional-grade English.';

    const journeySnapshot = {
      accountLabel: String(body.accountLabel || 'Gold Desk'),
      brokerName: String(body.brokerName || 'Broker'),
      leverage: String(body.leverage || '1:500'),
      openingBalanceUsd: Number(body.openingBalance || 0),
      currentBalanceUsd: Number(body.currentBalance || 0),
      totalDepositsUsd: Number(body.totalDeposits || 0),
      totalWithdrawalsUsd: Number(body.totalWithdrawals || 0),
      dailyTargetRange: String(body.dailyRange || '0.5% - 1.5%'),
      monthlyTargetRange: String(body.monthlyRange || '10% - 25%'),
      totalTrades: Number(body.totalTrades || 0),
      winRatePercent: Number(body.winRate || 0),
      profitFactor: Number(body.profitFactor || 0),
      disciplineScorePercent: Number(body.disciplineScore || 100),
      riskyTradesCount: Number(body.riskyCount || 0),
      highRiskTradesCount: Number(body.highRiskCount || 0),
      overtradeTradesCount: Number(body.overtradeCount || 0),
      overtradeDaysCount: Number(body.overtradeDaysCount || 0),
      bestDayPnlUsd: Number(body.bestDayPnl || 0),
      worstDayPnlUsd: Number(body.worstDayPnl || 0),
      maxWinStreak: Number(body.maxWinStreak || 0),
      maxLossStreak: Number(body.maxLossStreak || 0),
      pairBreakdown: (body.pairBreakdown || []).slice(0, 10),
      recentTradesSample: (body.recentTradesSample || []).slice(0, 25),
    };

    const response = await generateContentWithFallback({
      contents: `Analyze this trader's complete multi-asset Forex / Gold (XAUUSD) / Crypto Trade Journey and generate a comprehensive mentorship report.\n\nJourney Telemetry:\n${JSON.stringify(journeySnapshot, null, 2)}`,
      config: {
        systemInstruction: `You are an elite quantitative Forex Gold (XAUUSD) & multi-asset trading performance mentor.
Provide a deeply insightful, constructive Trade Journey report covering:
- overallStage: e.g. "Foundation Stage", "Building Momentum", "Consistent Scaling", "Recovery & Reset", or "Institutional Discipline" (in chosen language).
- headline: crisp 5-9 word title capturing their journey.
- executiveSummary: 2-3 clear sentences on growth trajectory, capital protection, and edge.
- journeyMilestones: 3 bullet points highlighting concrete milestones or progress checkpoints.
- strengths: 2-3 bullet points on what the trader is doing well.
- blindSpots: 2-3 bullet points pinpointing lot violations, overtrading leakages, or drawdown triggers.
- psychologyInsights: 2-3 behavioral insights (streaks, revenge/overtrade impulses, target discipline).
- sevenDayActionPlan: 3 concrete, measurable rules for the next 7 trading days.
- bestPairInsight: 1 concise sentence analyzing their best/worst symbol performance.
${languageInstruction}`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallStage: { type: Type.STRING },
            headline: { type: Type.STRING },
            executiveSummary: { type: Type.STRING },
            journeyMilestones: { type: Type.ARRAY, items: { type: Type.STRING } },
            strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
            blindSpots: { type: Type.ARRAY, items: { type: Type.STRING } },
            psychologyInsights: { type: Type.ARRAY, items: { type: Type.STRING } },
            sevenDayActionPlan: { type: Type.ARRAY, items: { type: Type.STRING } },
            bestPairInsight: { type: Type.STRING },
          },
          required: [
            'overallStage',
            'headline',
            'executiveSummary',
            'journeyMilestones',
            'strengths',
            'blindSpots',
            'psychologyInsights',
            'sevenDayActionPlan',
            'bestPairInsight',
          ],
        },
      },
    });

    const parsed = safeParseJsonObject(response.text || '{}');
    res.json({ ...parsed, source: 'ai' });
  } catch (error) {
    console.error('AI trade journey error:', error);
    const clean = extractReadableErrorMessage(error, (req.body as TradeJourneyBody)?.language === 'gu' ? 'gu' : 'en', 'Failed to analyze trade journey.');
    res.status(clean.status).json({ error: clean.message });
  }
});

// ==========================================
// Live USD -> INR Exchange Rate Endpoint
// ==========================================

let cachedFxRate: { rate: number; source: string; updatedAt: string; fetchedAtMs: number } | null =
  null;

async function fetchLiveUsdInrFromProviders(): Promise<{
  rate: number;
  source: string;
  updatedAt: string;
}> {
  const providers: Array<{
    name: string;
    url: string;
    headers?: Record<string, string>;
    extract: (data: unknown) => number | undefined;
  }> = [
    {
      name: 'yahoo-finance-inrx',
      url: 'https://query1.finance.yahoo.com/v8/finance/chart/INR=X?interval=1m&range=1d',
      headers: { 'User-Agent': 'Mozilla/5.0' },
      extract: (d) =>
        (d as { chart?: { result?: { meta?: { regularMarketPrice?: number } }[] } })?.chart
          ?.result?.[0]?.meta?.regularMarketPrice,
    },
    {
      name: 'yahoo-finance-usdinr',
      url: 'https://query2.finance.yahoo.com/v8/finance/chart/USDINR=X?interval=1m&range=1d',
      headers: { 'User-Agent': 'Mozilla/5.0' },
      extract: (d) =>
        (d as { chart?: { result?: { meta?: { regularMarketPrice?: number } }[] } })?.chart
          ?.result?.[0]?.meta?.regularMarketPrice,
    },
    {
      name: 'fxratesapi.com',
      url: 'https://api.fxratesapi.com/latest?base=USD&currencies=INR',
      extract: (d) => (d as { rates?: { INR?: number } })?.rates?.INR,
    },
    {
      name: 'fawazahmed0-currency-api',
      url: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
      extract: (d) => (d as { usd?: { inr?: number } })?.usd?.inr,
    },
    {
      name: 'frankfurter.app',
      url: 'https://api.frankfurter.app/latest?from=USD&to=INR',
      extract: (d) => (d as { rates?: { INR?: number } })?.rates?.INR,
    },
    {
      name: 'open.er-api.com',
      url: 'https://open.er-api.com/v6/latest/USD',
      extract: (d) => (d as { rates?: { INR?: number } })?.rates?.INR,
    },
  ];

  for (const provider of providers) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const resp = await fetch(provider.url, {
        signal: controller.signal,
        headers: provider.headers,
        cache: 'no-store',
      });
      clearTimeout(timer);
      if (!resp.ok) continue;
      const json = (await resp.json()) as unknown;
      const rawRate = provider.extract(json);
      if (typeof rawRate === 'number' && Number.isFinite(rawRate) && rawRate > 10 && rawRate < 500) {
        const rounded = Math.round((rawRate + Number.EPSILON) * 100) / 100;
        return {
          rate: rounded,
          source: provider.name,
          updatedAt: new Date().toISOString(),
        };
      }
    } catch {
      // Try next provider
    }
  }
  throw new Error('All live FX providers are currently unreachable.');
}

app.get('/api/fx/usd-inr', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');

  try {
    const force = req.query.force === '1' || req.query.force === 'true';
    const nowMs = Date.now();
    if (!force && cachedFxRate && nowMs - cachedFxRate.fetchedAtMs < 30_000) {
      res.json({
        rate: cachedFxRate.rate,
        source: cachedFxRate.source,
        updatedAt: cachedFxRate.updatedAt,
        cached: true,
      });
      return;
    }

    const fresh = await fetchLiveUsdInrFromProviders();
    cachedFxRate = { ...fresh, fetchedAtMs: nowMs };
    res.json({ ...fresh, cached: false });
  } catch (error) {
    if (cachedFxRate) {
      res.json({
        rate: cachedFxRate.rate,
        source: cachedFxRate.source,
        updatedAt: cachedFxRate.updatedAt,
        cached: true,
        stale: true,
      });
      return;
    }
    res.status(502).json({
      error: error instanceof Error ? error.message : 'Unable to fetch live USD/INR rate.',
    });
  }
});

// App build/boot version metadata for automatic live-update checks on shared URLs
app.get('/api/app-meta', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({
    bootId: APP_BOOT_ID,
    serverTime: new Date().toISOString(),
  });
});

// Real-time Live Workspace Sync Store (JSON-persisted + SSE broadcast)
interface SyncedWorkspaceRecord {
  syncId: string;
  revision: number;
  updatedAt: string;
  originClientId?: string;
  state: Record<string, unknown>;
}

const SYNC_DATA_DIR = path.resolve(__dirname, '.data');
const SYNC_DATA_FILE = path.join(SYNC_DATA_DIR, 'sync-workspaces.json');
const syncStore = new Map<string, SyncedWorkspaceRecord>();
const syncSseClients = new Map<string, Set<Response>>();

function loadSyncStoreFromDisk() {
  try {
    if (fs.existsSync(SYNC_DATA_FILE)) {
      const raw = fs.readFileSync(SYNC_DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, SyncedWorkspaceRecord>;
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([k, v]) => {
          if (v && typeof v === 'object' && v.state) {
            syncStore.set(k, v);
          }
        });
      }
    }
  } catch (err) {
    console.warn('Unable to load sync store from disk:', err);
  }
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;
function schedulePersistSyncStore() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try {
      fs.mkdirSync(SYNC_DATA_DIR, { recursive: true });
      const obj: Record<string, SyncedWorkspaceRecord> = {};
      syncStore.forEach((v, k) => {
        obj[k] = v;
      });
      fs.writeFileSync(SYNC_DATA_FILE, JSON.stringify(obj), 'utf8');
    } catch (err) {
      console.warn('Unable to persist sync store:', err);
    }
  }, 250);
}

loadSyncStoreFromDisk();

function isValidSyncId(syncId: string): boolean {
  return /^[a-zA-Z0-9_-]{4,48}$/.test(syncId);
}

app.get('/api/workspace-sync/:syncId', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const syncId = String(req.params.syncId || '').trim();
  if (!isValidSyncId(syncId)) {
    res.status(400).json({ error: 'Invalid sync link ID.' });
    return;
  }
  const existing = syncStore.get(syncId);
  if (!existing) {
    res.json({ exists: false, syncId, revision: 0 });
    return;
  }
  res.json({
    exists: true,
    syncId: existing.syncId,
    revision: existing.revision,
    updatedAt: existing.updatedAt,
    originClientId: existing.originClientId,
    state: existing.state,
  });
});

app.put('/api/workspace-sync/:syncId', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const syncId = String(req.params.syncId || '').trim();
  if (!isValidSyncId(syncId)) {
    res.status(400).json({ error: 'Invalid sync link ID.' });
    return;
  }

  const body = (req.body || {}) as {
    state?: Record<string, unknown>;
    originClientId?: string;
  };
  if (!body.state || typeof body.state !== 'object') {
    res.status(400).json({ error: 'Missing workspace state payload.' });
    return;
  }

  const prev = syncStore.get(syncId);
  const nextRecord: SyncedWorkspaceRecord = {
    syncId,
    revision: (prev?.revision || 0) + 1,
    updatedAt: new Date().toISOString(),
    originClientId: typeof body.originClientId === 'string' ? body.originClientId : undefined,
    state: body.state,
  };
  syncStore.set(syncId, nextRecord);
  schedulePersistSyncStore();

  const clients = syncSseClients.get(syncId);
  if (clients && clients.size > 0) {
    const payload = `event: sync\ndata: ${JSON.stringify(nextRecord)}\n\n`;
    clients.forEach((clientRes) => {
      try {
        clientRes.write(payload);
      } catch {
        clients.delete(clientRes);
      }
    });
  }

  res.json({
    ok: true,
    syncId: nextRecord.syncId,
    revision: nextRecord.revision,
    updatedAt: nextRecord.updatedAt,
  });
});

app.get('/api/workspace-sync/:syncId/stream', (req, res) => {
  const syncId = String(req.params.syncId || '').trim();
  if (!isValidSyncId(syncId)) {
    res.status(400).json({ error: 'Invalid sync link ID.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let set = syncSseClients.get(syncId);
  if (!set) {
    set = new Set<Response>();
    syncSseClients.set(syncId, set);
  }
  set.add(res);

  const current = syncStore.get(syncId);
  if (current) {
    res.write(`event: sync\ndata: ${JSON.stringify(current)}\n\n`);
  } else {
    res.write(`event: ready\ndata: ${JSON.stringify({ syncId, revision: 0 })}\n\n`);
  }

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
    }
  }, 25_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    set?.delete(res);
  });
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

void startServer();
