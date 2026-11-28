import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { TradeEntry } from '../types';
import { formatInr, formatLot, formatUsd, round2 } from '../utils/tradingMath';

interface OverviewAnalyticsChartsProps {
  trades: TradeEntry[];
  usdToInrRate: number;
}

export function parseTradeDurationSeconds(tradeTime?: string): number | null {
  const raw = String(tradeTime || '').trim();
  if (!raw) return null;

  // Match explicit duration like "22m 9s", "1h 15m", "45s", "30m"
  const explicitDur = raw.match(
    /^(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)?$/i
  );
  if (explicitDur && (explicitDur[1] || explicitDur[2] || explicitDur[3])) {
    const h = parseInt(explicitDur[1] || '0', 10);
    const m = parseInt(explicitDur[2] || '0', 10);
    const s = parseInt(explicitDur[3] || '0', 10);
    const total = h * 3600 + m * 60 + s;
    if (total > 0) return total;
  }

  // Match range like "09:15 -> 09:42", "09:15:10 - 09:37:19", "14:00 to 14:25"
  const rangeMatch = raw.match(
    /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(?:->|→|–|—|-|to)\s*(\d{1,2}):(\d{2})(?::(\d{2}))?/i
  );
  if (rangeMatch) {
    const h1 = parseInt(rangeMatch[1], 10);
    const m1 = parseInt(rangeMatch[2], 10);
    const s1 = parseInt(rangeMatch[3] || '0', 10);
    const h2 = parseInt(rangeMatch[4], 10);
    const m2 = parseInt(rangeMatch[5], 10);
    const s2 = parseInt(rangeMatch[6] || '0', 10);
    if (
      h1 <= 23 &&
      m1 <= 59 &&
      s1 <= 59 &&
      h2 <= 23 &&
      m2 <= 59 &&
      s2 <= 59
    ) {
      let startSec = h1 * 3600 + m1 * 60 + s1;
      let endSec = h2 * 3600 + m2 * 60 + s2;
      if (endSec < startSec) endSec += 86400; // overnight rollover
      const diff = endSec - startSec;
      return Math.max(1, diff);
    }
  }

  return null;
}

export function formatDurationShort(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds));
  if (sec < 60) return `${sec}s`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

function quantile(sortedVals: number[], q: number): number {
  if (sortedVals.length === 0) return 0;
  if (sortedVals.length === 1) return sortedVals[0];
  const pos = (sortedVals.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sortedVals[base + 1] !== undefined ? sortedVals[base + 1] : sortedVals[base];
  return round2(sortedVals[base] + rest * (next - sortedVals[base]));
}

export const OverviewAnalyticsCharts: React.FC<OverviewAnalyticsChartsProps> = ({
  trades,
  usdToInrRate,
}) => {
  const [hoveredVolPair, setHoveredVolPair] = useState<string | null>(null);
  const [hoveredProfitPair, setHoveredProfitPair] = useState<string | null>(null);
  const [hoveredBoxIdx, setHoveredBoxIdx] = useState<number | null>(null);
  const [hoveredScatterId, setHoveredScatterId] = useState<string | null>(null);

  // 1 & 2. Instrument Volume & Instrument Profit Analysis
  const instrumentStats = useMemo(() => {
    const byPair = new Map<
      string,
      { pair: string; totalLots: number; netPnlUsd: number; tradeCount: number; wins: number }
    >();
    for (const tr of trades) {
      const sym = (tr.pair || 'XAUUSD').toUpperCase();
      const cur = byPair.get(sym) || {
        pair: sym,
        totalLots: 0,
        netPnlUsd: 0,
        tradeCount: 0,
        wins: 0,
      };
      cur.totalLots = round2(cur.totalLots + (tr.lotSize || 0));
      cur.netPnlUsd = round2(cur.netPnlUsd + tr.pnlUsd);
      cur.tradeCount += 1;
      if (tr.pnlUsd > 0) cur.wins += 1;
      byPair.set(sym, cur);
    }
    return Array.from(byPair.values()).sort((a, b) => b.totalLots - a.totalLots);
  }, [trades]);

  // 3. PnL Distribution by Duration (Box-and-Whisker)
  const durationBoxes = useMemo(() => {
    if (trades.length === 0) return [];

    const withDur = trades.map((tr) => ({
      tr,
      sec: parseTradeDurationSeconds(tr.tradeTime),
    }));

    const hasAnyParsedDuration = withDur.some((x) => x.sec !== null);
    const buckets = new Map<string, { label: string; sortKey: number; pnls: number[] }>();

    if (!hasAnyParsedDuration) {
      buckets.set('session', {
        label: 'Session',
        sortKey: 0,
        pnls: withDur.map((x) => x.tr.pnlUsd),
      });
    } else {
      for (const item of withDur) {
        if (item.sec === null) {
          const cur = buckets.get('unrecorded') || {
            label: 'No Time',
            sortKey: 999999,
            pnls: [],
          };
          cur.pnls.push(item.tr.pnlUsd);
          buckets.set('unrecorded', cur);
          continue;
        }
        const sec = item.sec;
        let key = '';
        let label = '';
        let sortKey = 0;
        if (sec < 300) {
          key = '<5m';
          label = '< 5m';
          sortKey = 1;
        } else if (sec < 900) {
          key = '5-15m';
          label = '5m–15m';
          sortKey = 2;
        } else if (sec < 1800) {
          key = '15-30m';
          label = '15m–30m';
          sortKey = 3;
        } else if (sec < 3600) {
          key = '30-60m';
          label = '30m–1h';
          sortKey = 4;
        } else {
          key = '1h+';
          label = '1h+';
          sortKey = 5;
        }
        const cur = buckets.get(key) || { label, sortKey, pnls: [] };
        cur.pnls.push(item.tr.pnlUsd);
        buckets.set(key, cur);
      }
    }

    return Array.from(buckets.values())
      .sort((a, b) => a.sortKey - b.sortKey)
      .map((b) => {
        const sorted = [...b.pnls].sort((x, y) => x - y);
        const min = sorted[0];
        const max = sorted[sorted.length - 1];
        const q1 = quantile(sorted, 0.25);
        const median = quantile(sorted, 0.5);
        const q3 = quantile(sorted, 0.75);
        return {
          label: b.label,
          count: sorted.length,
          min,
          q1,
          median,
          q3,
          max,
        };
      });
  }, [trades]);

  // 4. PnL by Trade Duration (Scatter Points)
  const scatterData = useMemo(() => {
    const parsedPoints = trades.map((tr, idx) => {
      const parsedSec = parseTradeDurationSeconds(tr.tradeTime);
      return {
        id: tr.id,
        pair: tr.pair || 'XAUUSD',
        tradeDate: tr.tradeDate,
        lotSize: tr.lotSize,
        pnlUsd: tr.pnlUsd,
        sec: parsedSec,
        hasExactDuration: parsedSec !== null,
        fallbackOrder: idx,
      };
    });

    const validDurations = parsedPoints.filter((p) => p.sec !== null);
    const hasExactDurations = validDurations.length > 0;
    const points = parsedPoints.map((p, idx) => ({
      ...p,
      plotSec: p.sec !== null ? p.sec : hasExactDurations ? 0 : (idx + 1) * 300,
    }));

    const maxSec = Math.max(
      60,
      ...points.map((p) => p.plotSec)
    );
    const pnls = points.map((p) => p.pnlUsd);
    const minPnl = Math.min(0, ...pnls);
    const maxPnl = Math.max(10, ...pnls);

    return {
      points,
      hasExactDurations,
      maxSec,
      minPnl,
      maxPnl,
    };
  }, [trades]);

  // Chart Dimensions
  const W = 520;
  const H = 220;
  const padL = 56;
  const padR = 20;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  // Instrument Volume Layout
  const maxLot = Math.max(0.05, ...instrumentStats.map((s) => s.totalLots));
  const volTicks = [maxLot, round2(maxLot * 0.66), round2(maxLot * 0.33), 0];
  const volToY = (v: number) => padT + ((maxLot - v) / (maxLot || 0.1)) * plotH;

  // Instrument Profit Layout
  const instPnls = instrumentStats.map((s) => s.netPnlUsd);
  const instMinPnl = Math.min(0, ...instPnls);
  const instMaxPnl = Math.max(10, ...instPnls);
  const instSpan = instMaxPnl - instMinPnl || 10;
  const instToY = (v: number) => padT + ((instMaxPnl - v) / instSpan) * plotH;
  const instZeroY = instToY(0);
  const instTicks = [
    instMaxPnl,
    round2(instMinPnl + instSpan * 0.66),
    round2(instMinPnl + instSpan * 0.33),
    instMinPnl,
  ];

  // Box Plot Layout
  const boxAllVals = durationBoxes.flatMap((b) => [b.min, b.max, 0]);
  const boxMinRaw = boxAllVals.length > 0 ? Math.min(...boxAllVals) : -5;
  const boxMaxRaw = boxAllVals.length > 0 ? Math.max(...boxAllVals, 10) : 30;
  const boxPad = Math.max(2, (boxMaxRaw - boxMinRaw) * 0.12);
  const boxMin = round2(boxMinRaw - boxPad);
  const boxMax = round2(boxMaxRaw + boxPad);
  const boxSpan = boxMax - boxMin || 10;
  const boxToY = (v: number) => padT + ((boxMax - v) / boxSpan) * plotH;
  const boxZeroY = boxToY(0);
  const boxTicks = [
    boxMax,
    round2(boxMin + boxSpan * 0.66),
    round2(boxMin + boxSpan * 0.33),
    0,
    boxMin,
  ];

  // Scatter Plot Layout
  const scPad = Math.max(2, (scatterData.maxPnl - scatterData.minPnl) * 0.14);
  const scMinY = round2(Math.min(0, scatterData.minPnl - (scatterData.minPnl < 0 ? scPad : 0)));
  const scMaxY = round2(scatterData.maxPnl + scPad);
  const scSpanY = scMaxY - scMinY || 10;
  const scToY = (v: number) => padT + ((scMaxY - v) / scSpanY) * plotH;
  const scToX = (sec: number) => padL + (sec / (scatterData.maxSec || 60)) * plotW;
  const scZeroY = scToY(0);
  const scXTicks = [
    0,
    Math.round(scatterData.maxSec * 0.33),
    Math.round(scatterData.maxSec * 0.66),
    scatterData.maxSec,
  ];
  const scYTicks = [
    scMaxY,
    round2(scMinY + scSpanY * 0.66),
    round2(scMinY + scSpanY * 0.33),
    0,
  ];

  const hoveredVolItem = hoveredVolPair
    ? instrumentStats.find((i) => i.pair === hoveredVolPair) || null
    : null;
  const hoveredProfitItem = hoveredProfitPair
    ? instrumentStats.find((i) => i.pair === hoveredProfitPair) || null
    : null;
  const hoveredBoxItem = hoveredBoxIdx !== null ? durationBoxes[hoveredBoxIdx] || null : null;
  const hoveredScatterItem = hoveredScatterId
    ? scatterData.points.find((p) => p.id === hoveredScatterId) || null
    : null;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* 1. Instrument Volume Analysis */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-slate-900">
            Instrument Volume Analysis
          </h3>
          <span className="font-mono text-xs text-slate-500">
            {instrumentStats.length} {instrumentStats.length === 1 ? 'pair' : 'pairs'}
          </span>
        </div>

        <div className="relative mt-4">
          {instrumentStats.length === 0 ? (
            <div className="flex h-52 items-center justify-center text-xs text-slate-400">
              No instrument volume data yet
            </div>
          ) : (
            <svg viewBox={`0 0 ${W} ${H}`} className="h-52 w-full overflow-visible select-none">
              {volTicks.map((tick, idx) => {
                const y = volToY(tick);
                return (
                  <g key={`vt-${idx}`}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={W - padR}
                      y2={y}
                      stroke={tick === 0 ? '#475569' : '#cbd5e1'}
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padL - 8}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-500 font-mono text-[10px]"
                    >
                      {tick === 0 ? '0' : tick.toFixed(2)}
                    </text>
                  </g>
                );
              })}

              {instrumentStats.slice(0, 8).map((item, idx, arr) => {
                const slotW = plotW / Math.max(1, arr.length);
                const barW = Math.min(44, Math.max(18, slotW * 0.42));
                const cx = padL + idx * slotW + slotW / 2;
                const y = volToY(item.totalLots);
                const zeroY = volToY(0);
                const barH = Math.max(4, zeroY - y);

                return (
                  <g
                    key={item.pair}
                    onMouseEnter={() => setHoveredVolPair(item.pair)}
                    onMouseLeave={() => setHoveredVolPair(null)}
                    onClick={() =>
                      setHoveredVolPair((prev) => (prev === item.pair ? null : item.pair))
                    }
                    className="cursor-pointer"
                  >
                    <rect
                      x={cx - barW / 2}
                      y={y}
                      width={barW}
                      height={barH}
                      rx="5"
                      fill="#067638"
                      opacity={hoveredVolPair === item.pair ? 1 : 0.92}
                    />
                    <circle cx={cx} cy={y} r="3.5" fill="#475569" />
                    <text
                      x={cx}
                      y={H - 8}
                      textAnchor="middle"
                      className="fill-slate-600 font-mono text-[11px] font-medium"
                    >
                      {item.pair}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}

          {hoveredVolItem && (
            <div className="absolute right-2 top-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 font-mono text-[11px] tabular-nums shadow-md">
              <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
                <span>{hoveredVolItem.pair}</span>
                <button
                  type="button"
                  onClick={() => setHoveredVolPair(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <div className="text-emerald-700">Lots: {formatLot(hoveredVolItem.totalLots)}</div>
              <div className="text-slate-500">{hoveredVolItem.tradeCount} trades</div>
            </div>
          )}
        </div>
      </div>

      {/* 2. Instrument Profit Analysis */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-slate-900">
            Instrument Profit Analysis
          </h3>
          <span className="font-mono text-xs text-slate-500">USD &amp; INR</span>
        </div>

        <div className="relative mt-4">
          {instrumentStats.length === 0 ? (
            <div className="flex h-52 items-center justify-center text-xs text-slate-400">
              No instrument profit data yet
            </div>
          ) : (
            <svg viewBox={`0 0 ${W} ${H}`} className="h-52 w-full overflow-visible select-none">
              {instTicks.map((tick, idx) => {
                const y = instToY(tick);
                return (
                  <g key={`pt-${idx}`}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={W - padR}
                      y2={y}
                      stroke="#cbd5e1"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padL - 8}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-500 font-mono text-[10px]"
                    >
                      {formatUsd(tick)}
                    </text>
                  </g>
                );
              })}

              <line
                x1={padL}
                y1={instZeroY}
                x2={W - padR}
                y2={instZeroY}
                stroke="#475569"
                strokeDasharray="3 3"
              />

              {instrumentStats.slice(0, 8).map((item, idx, arr) => {
                const slotW = plotW / Math.max(1, arr.length);
                const barW = Math.min(44, Math.max(18, slotW * 0.42));
                const cx = padL + idx * slotW + slotW / 2;
                const valY = instToY(item.netPnlUsd);
                const y = item.netPnlUsd >= 0 ? valY : instZeroY;
                const barH = Math.max(4, Math.abs(valY - instZeroY));

                return (
                  <g
                    key={item.pair}
                    onMouseEnter={() => setHoveredProfitPair(item.pair)}
                    onMouseLeave={() => setHoveredProfitPair(null)}
                    onClick={() =>
                      setHoveredProfitPair((prev) => (prev === item.pair ? null : item.pair))
                    }
                    className="cursor-pointer"
                  >
                    <rect
                      x={cx - barW / 2}
                      y={y}
                      width={barW}
                      height={barH}
                      rx="5"
                      fill={item.netPnlUsd >= 0 ? '#067638' : '#dc2626'}
                      opacity={hoveredProfitPair === item.pair ? 1 : 0.92}
                    />
                    <circle cx={cx} cy={valY} r="3.5" fill="#475569" />
                    <text
                      x={cx}
                      y={H - 8}
                      textAnchor="middle"
                      className="fill-slate-600 font-mono text-[11px] font-medium"
                    >
                      {item.pair}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}

          {hoveredProfitItem && (
            <div className="absolute right-2 top-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 font-mono text-[11px] tabular-nums shadow-md">
              <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
                <span>{hoveredProfitItem.pair}</span>
                <button
                  type="button"
                  onClick={() => setHoveredProfitPair(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <div
                className={
                  hoveredProfitItem.netPnlUsd >= 0 ? 'text-emerald-700' : 'text-rose-600'
                }
              >
                {formatUsd(hoveredProfitItem.netPnlUsd, true)}
              </div>
              <div className="text-slate-500">
                {formatInr(hoveredProfitItem.netPnlUsd, usdToInrRate, true)}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 3. PnL Distribution by Duration (Box-and-Whisker) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-slate-900">
            PnL Distribution by Duration
          </h3>
          <span className="font-mono text-xs text-slate-500">Box Plot</span>
        </div>

        <div className="relative mt-4">
          {durationBoxes.length === 0 ? (
            <div className="flex h-52 items-center justify-center text-xs text-slate-400">
              Log trades to view duration PnL distribution
            </div>
          ) : (
            <svg viewBox={`0 0 ${W} ${H}`} className="h-52 w-full overflow-visible select-none">
              {boxTicks.map((tick, idx) => {
                const y = boxToY(tick);
                return (
                  <g key={`bt-${idx}`}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={W - padR}
                      y2={y}
                      stroke={tick === 0 ? '#475569' : '#cbd5e1'}
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padL - 8}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-500 font-mono text-[10px]"
                    >
                      {formatUsd(tick)}
                    </text>
                  </g>
                );
              })}

              <line
                x1={padL}
                y1={boxZeroY}
                x2={W - padR}
                y2={boxZeroY}
                stroke="#475569"
                strokeDasharray="3 3"
              />

              {durationBoxes.map((box, idx) => {
                const slotW = plotW / Math.max(1, durationBoxes.length);
                const boxW = Math.min(48, Math.max(24, slotW * 0.4));
                const cx = padL + idx * slotW + slotW / 2;
                const yMax = boxToY(box.max);
                const yMin = boxToY(box.min);
                const yQ3 = boxToY(box.q3);
                const yQ1 = boxToY(box.q1);
                const yMed = boxToY(box.median);
                const rectH = Math.max(3, Math.abs(yQ1 - yQ3));
                const boxColor = box.median >= 0 ? '#067638' : '#dc2626';

                return (
                  <g
                    key={box.label}
                    onMouseEnter={() => setHoveredBoxIdx(idx)}
                    onMouseLeave={() => setHoveredBoxIdx(null)}
                    onClick={() => setHoveredBoxIdx((prev) => (prev === idx ? null : idx))}
                    className="cursor-pointer"
                  >
                    {/* Vertical Whisker Line */}
                    <line
                      x1={cx}
                      y1={yMax}
                      x2={cx}
                      y2={yMin}
                      stroke="#475569"
                      strokeWidth="2"
                    />
                    {/* Top & Bottom Whisker Caps */}
                    <line
                      x1={cx - 8}
                      y1={yMax}
                      x2={cx + 8}
                      y2={yMax}
                      stroke="#475569"
                      strokeWidth="2"
                    />
                    <line
                      x1={cx - 8}
                      y1={yMin}
                      x2={cx + 8}
                      y2={yMin}
                      stroke="#475569"
                      strokeWidth="2"
                    />

                    {/* Q1-Q3 Box */}
                    <rect
                      x={cx - boxW / 2}
                      y={Math.min(yQ3, yQ1)}
                      width={boxW}
                      height={rectH}
                      rx="3"
                      fill={boxColor}
                    />
                    {/* Median Line */}
                    <line
                      x1={cx - boxW / 2}
                      y1={yMed}
                      x2={cx + boxW / 2}
                      y2={yMed}
                      stroke="#334155"
                      strokeWidth="2"
                    />

                    <text
                      x={cx}
                      y={H - 8}
                      textAnchor="middle"
                      className="fill-slate-600 font-mono text-[11px]"
                    >
                      {box.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}

          {hoveredBoxItem && (
            <div className="absolute right-2 top-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 font-mono text-[11px] tabular-nums shadow-md">
              <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
                <span>
                  {hoveredBoxItem.label} ({hoveredBoxItem.count}x)
                </span>
                <button
                  type="button"
                  onClick={() => setHoveredBoxIdx(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <div className="text-emerald-700">Max: {formatUsd(hoveredBoxItem.max, true)}</div>
              <div className="text-slate-700">Median: {formatUsd(hoveredBoxItem.median, true)}</div>
              <div className="text-slate-500">Min: {formatUsd(hoveredBoxItem.min, true)}</div>
            </div>
          )}
        </div>
      </div>

      {/* 4. PnL by Trade Duration (Scatter Plot) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-slate-900">
            PnL by Trade Duration
          </h3>
          <span className="font-mono text-xs text-slate-500">
            {scatterData.hasExactDurations ? 'Hold Time vs PnL' : 'Sequence vs PnL'}
          </span>
        </div>

        <div className="relative mt-4">
          {scatterData.points.length === 0 ? (
            <div className="flex h-52 items-center justify-center text-xs text-slate-400">
              Log trades to view trade duration scatter plot
            </div>
          ) : (
            <svg viewBox={`0 0 ${W} ${H}`} className="h-52 w-full overflow-visible select-none">
              {scYTicks.map((tick, idx) => {
                const y = scToY(tick);
                return (
                  <g key={`sy-${idx}`}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={W - padR}
                      y2={y}
                      stroke={tick === 0 ? '#475569' : '#cbd5e1'}
                      strokeDasharray="3 3"
                    />
                    <text
                      x={padL - 8}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-500 font-mono text-[10px]"
                    >
                      {formatUsd(tick)}
                    </text>
                  </g>
                );
              })}

              {scXTicks.map((secTick, idx) => {
                const x = scToX(secTick);
                return (
                  <g key={`sx-${idx}`}>
                    <line
                      x1={x}
                      y1={padT}
                      x2={x}
                      y2={H - padB}
                      stroke="#e2e8f0"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={x}
                      y={H - 8}
                      textAnchor="middle"
                      className="fill-slate-500 font-mono text-[10px]"
                    >
                      {formatDurationShort(secTick)}
                    </text>
                  </g>
                );
              })}

              <line
                x1={padL}
                y1={scZeroY}
                x2={W - padR}
                y2={scZeroY}
                stroke="#475569"
                strokeDasharray="3 3"
              />

              {scatterData.points.map((pt) => {
                const cx = scToX(pt.plotSec);
                const cy = scToY(pt.pnlUsd);
                const isHovered = hoveredScatterId === pt.id;
                return (
                  <circle
                    key={pt.id}
                    cx={cx}
                    cy={cy}
                    r={isHovered ? '7' : '5'}
                    fill={pt.pnlUsd >= 0 ? '#067638' : '#dc2626'}
                    stroke="#ffffff"
                    strokeWidth="1.5"
                    onMouseEnter={() => setHoveredScatterId(pt.id)}
                    onMouseLeave={() => setHoveredScatterId(null)}
                    onClick={() =>
                      setHoveredScatterId((prev) => (prev === pt.id ? null : pt.id))
                    }
                    className="cursor-pointer"
                  />
                );
              })}
            </svg>
          )}

          {hoveredScatterItem && (
            <div className="absolute right-2 top-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 font-mono text-[11px] tabular-nums shadow-md">
              <div className="flex items-center justify-between gap-2 font-bold text-slate-900">
                <span>
                  {hoveredScatterItem.pair} · {hoveredScatterItem.tradeDate}
                </span>
                <button
                  type="button"
                  onClick={() => setHoveredScatterId(null)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
              <div
                className={
                  hoveredScatterItem.pnlUsd >= 0 ? 'text-emerald-700' : 'text-rose-600'
                }
              >
                {formatUsd(hoveredScatterItem.pnlUsd, true)} ({formatLot(hoveredScatterItem.lotSize)}L)
              </div>
              <div className="text-slate-500">
                Duration:{' '}
                {hoveredScatterItem.hasExactDuration && hoveredScatterItem.sec !== null
                  ? formatDurationShort(hoveredScatterItem.sec)
                  : 'Open→Close time not set'}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
