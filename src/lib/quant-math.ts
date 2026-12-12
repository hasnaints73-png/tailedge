/**
 * Institutional DeFi & Derivatives Quantitative Math Helpers
 * - Exact Concentrated Liquidity (CLMM / Whirlpool / DLMM) Impermanent Loss
 * - Annualized Realized Volatility from 48h OHLCV log returns
 * - Perpetual 8h Funding Rate -> Annualized Carry APR
 */

export interface ClmmShockRow {
  priceMovePct: number; // e.g. -50, -25, 0, +25, +50, +100
  label: string;
  ilPct: number; // negative percentage (e.g., -5.72)
  feeYieldPct: number; // projected fee yield over holding period
  netPnlPct: number; // feeYieldPct + ilPct
  inRange: boolean;
}

/**
 * Computes exact Uniswap v3 / Solana CLMM concentrated liquidity capital efficiency
 * multiplier relative to full-range (x*y=k) AMM.
 */
export function clmmCapitalMultiplier(rangeWidthPct: number): number {
  if (rangeWidthPct >= 200) return 1.0; // Full range
  const pLow = Math.max(0.05, 1 - rangeWidthPct / 100);
  const pHigh = 1 + rangeWidthPct / 100;
  const denom = 1 - Math.sqrt(pLow / pHigh);
  if (denom <= 0.01) return 12.0;
  return Math.min(12.0, Math.max(1.0, 1 / denom));
}

/**
 * Exact concentrated liquidity IL% for a given price ratio r = P1 / P0
 * on symmetric range [P_a, P_b] = [1 - w, 1 + w].
 * Standard x*y=k IL(r) = 2*sqrt(r)/(1+r) - 1; concentrated amplifies IL
 * while in range and caps/converts fully to the weaker asset outside range.
 */
export function computeConcentratedILPct(priceRatio: number, rangeWidthPct: number): number {
  if (priceRatio <= 0) return -100;
  // Standard full-range IL
  const fullRangeIl = (2 * Math.sqrt(priceRatio)) / (1 + priceRatio) - 1;
  if (rangeWidthPct >= 200) {
    return Number((fullRangeIl * 100).toFixed(2));
  }

  const pa = Math.max(0.05, 1 - rangeWidthPct / 100);
  const pb = 1 + rangeWidthPct / 100;
  const sqrtPa = Math.sqrt(pa);
  const sqrtPb = Math.sqrt(pb);

  // Initial position value at P0 = 1 with unit liquidity L = 1:
  // x0 = 1/sqrt(1) - 1/sqrt(pb), y0 = sqrt(1) - sqrt(pa)
  const x0 = 1 - 1 / sqrtPb;
  const y0 = 1 - sqrtPa;
  const vHold = x0 * priceRatio + y0;
  if (vHold <= 0) return 0;

  // Position value in CLMM at priceRatio:
  let vPool: number;
  if (priceRatio <= pa) {
    // 100% token X
    const xOut = 1 / sqrtPa - 1 / sqrtPb;
    vPool = xOut * priceRatio;
  } else if (priceRatio >= pb) {
    // 100% token Y
    vPool = sqrtPb - sqrtPa;
  } else {
    const sqrtP = Math.sqrt(priceRatio);
    const xIn = 1 / sqrtP - 1 / sqrtPb;
    const yIn = sqrtP - sqrtPa;
    vPool = xIn * priceRatio + yIn;
  }

  const il = vPool / vHold - 1;
  return Number((Math.min(0, il) * 100).toFixed(2));
}

/**
 * Generates shock table for LP Fee APR vs. Impermanent Loss across price shocks.
 */
export function buildClmmShockCurve(params: {
  baseFeeAprPct: number;
  rangeWidthPct: number;
  holdingDays: number;
}): ClmmShockRow[] {
  const { baseFeeAprPct, rangeWidthPct, holdingDays } = params;
  const multiplier = clmmCapitalMultiplier(rangeWidthPct);
  const effectiveApr = Math.min(2500, baseFeeAprPct * multiplier);
  const fullPeriodFeePct = (effectiveApr * holdingDays) / 365;

  const shocks = [-50, -30, -15, 0, 15, 30, 50, 100];
  return shocks.map((move) => {
    const ratio = 1 + move / 100;
    const inRange = rangeWidthPct >= 200 || (move >= -rangeWidthPct && move <= rangeWidthPct);
    const ilPct = computeConcentratedILPct(ratio, rangeWidthPct);
    // Out-of-range positions stop earning fees for part of the window (conservative 45% uptime factor)
    const activeFeePct = inRange ? fullPeriodFeePct : fullPeriodFeePct * 0.45;
    const netPnlPct = Number((activeFeePct + ilPct).toFixed(2));
    return {
      priceMovePct: move,
      label: move === 0 ? "0%" : move > 0 ? `+${move}%` : `${move}%`,
      ilPct,
      feeYieldPct: Number(activeFeePct.toFixed(2)),
      netPnlPct,
      inRange,
    };
  });
}

/**
 * Computes annualized realized volatility (%) from chronological hourly close prices.
 */
export function computeRealizedVolatilityPct(closes: number[]): number | null {
  if (closes.length < 4) return null;
  const logReturns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    if (closes[i - 1] > 0 && closes[i] > 0) {
      logReturns.push(Math.log(closes[i] / closes[i - 1]));
    }
  }
  if (logReturns.length < 3) return null;
  const mean = logReturns.reduce((a, b) => a + b, 0) / logReturns.length;
  const variance =
    logReturns.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (logReturns.length - 1);
  const hourlyStd = Math.sqrt(variance);
  const annualizedPct = hourlyStd * Math.sqrt(24 * 365) * 100;
  return Number(Math.min(999, annualizedPct).toFixed(1));
}

/**
 * Converts CoinGecko's 8-hour funding rate percentage (e.g. 0.01 = 0.01% per 8h)
 * into annualized funding carry APR (%).
 */
export function fundingRateToAnnualAprPct(fundingRate8hPct: number): number {
  return Number((fundingRate8hPct * 3 * 365).toFixed(2));
}
