import { isValidSolanaAddress } from "./security";
import {
  computeRealizedVolatilityPct,
  fundingRateToAnnualAprPct,
} from "./quant-math";

const SOL_MINT = "So11111111111111111111111111111111111111112";

export interface RwaMarketItem {
  id: string;
  symbol: string;
  name: string;
  assetType: string;
  image: string | null;
  priceUsd: number;
  marketCapUsd: number;
  volume24hUsd: number;
  high24hUsd: number;
  low24hUsd: number;
  priceChange24hPct: number;
  intradayRangePct: number;
  turnoverRatioPct: number;
  matchedPerpFundingAprPct: number | null;
  matchedPerpOpenInterestUsd: number | null;
  carrySignal: "LONG_SPOT_SHORT_PERP" | "SHORT_CARRY_INVERTED" | "SPOT_ONLY";
}

export interface DerivativesUnderlyingItem {
  id: string;
  symbol: string;
  name: string;
  underlyingType: string;
  priceUsd: number;
  priceChange24hPct: number;
  openInterestUsd: number;
  oiChange1hPct: number;
  oiChange24hPct: number;
  fundingRate8hPct: number;
  annualizedFundingAprPct: number;
  volume24hUsd: number;
  oiToVolumeRatio: number;
  carryDirection: "SHORT_PERP_EARNS" | "LONG_PERP_EARNS" | "NEUTRAL";
}

export interface DerivativesTickerItem {
  market: string;
  symbol: string;
  indexId: string;
  coinId: string | null;
  rwaId: string | null;
  priceUsd: number;
  indexUsd: number;
  basisPct: number;
  spreadPct: number;
  fundingRate8hPct: number;
  annualizedFundingAprPct: number;
  openInterestUsd: number;
  volume24hUsd: number;
}

export interface SolanaClmmPoolItem {
  poolAddress: string;
  name: string;
  baseSymbol: string;
  baseMint: string;
  dex: string;
  feeTierPct: number;
  priceUsd: number;
  priceChange24hPct: number;
  volume24hUsd: number;
  liquidityUsd: number;
  fdvUsd: number | null;
  buys24h: number;
  sells24h: number;
  poolAgeHours: number | null;
  estimatedBaseFeeAprPct: number;
  volumeToTvlRatio: number;
  deadPoolRisk: "LOW" | "MODERATE" | "HIGH";
}

export interface PoolOhlcvAnalysis {
  poolAddress: string;
  candles: Array<{
    ts: number;
    label: string;
    close: number;
    high: number;
    low: number;
    volumeUsd: number;
  }>;
  realizedVolAnnualPct: number | null;
  maxDrawdown48hPct: number | null;
  fetchedAt: string;
}

export interface JupiterExecutionQuote {
  inputSol: number;
  outputMint: string;
  outputSymbol: string;
  estimatedOutTokens: string;
  priceImpactPct: number;
  slippageBps: number;
  routeHops: Array<{ label: string; percent: number }>;
  swapUrl: string;
  fetchedAt: string;
}

export interface MarketsOverviewPayload {
  rwas: RwaMarketItem[];
  underlyings: DerivativesUnderlyingItem[];
  perpTickers: DerivativesTickerItem[];
  solanaPools: SolanaClmmPoolItem[];
  summary: {
    totalRwaMarketCapUsd: number;
    totalPerpOpenInterestUsd: number;
    topCarrySymbol: string;
    topCarryAprPct: number;
    rwaPerpPairsMatched: number;
    avgSolanaPoolFeeAprPct: number;
  };
  meta: {
    fetchedAt: string;
    stale: boolean;
    dataTier: "CoinGecko Analyst Pro" | "CoinGecko Demo";
    endpointsUsed: string[];
    attribution: string;
  };
}

// Bounded 200-entry LRU Cache with 5-min MAX_STALE_MS
interface CacheEntry<T> {
  data: T;
  fetchedAtMs: number;
  expiresAtMs: number;
}

const MAX_CACHE = 200;
const MAX_STALE_MS = 5 * 60 * 1000;
const lru = new Map<string, CacheEntry<unknown>>();

function cacheGet<T>(key: string): { data: T; stale: boolean } | null {
  const e = lru.get(key) as CacheEntry<T> | undefined;
  if (!e) return null;
  const now = Date.now();
  if (now - e.fetchedAtMs > MAX_STALE_MS) {
    lru.delete(key);
    return null;
  }
  lru.delete(key);
  lru.set(key, e);
  return { data: e.data, stale: now > e.expiresAtMs };
}

function cacheSet<T>(key: string, data: T, ttlMs: number): void {
  if (lru.size >= MAX_CACHE) {
    const oldest = lru.keys().next().value;
    if (oldest) lru.delete(oldest);
  }
  const now = Date.now();
  lru.set(key, { data, fetchedAtMs: now, expiresAtMs: now + ttlMs });
}

function getCgConfig() {
  const apiKey = process.env.COINGECKO_API_KEY?.trim() || "";
  const tier = (process.env.COINGECKO_API_TIER || "pro").toLowerCase();
  const isPro = tier === "pro" && apiKey.length > 0;
  return {
    apiKey,
    isPro,
    baseUrl: isPro ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3",
    headerName: isPro ? "x-cg-pro-api-key" : "x-cg-demo-api-key",
    dataTier: (isPro ? "CoinGecko Analyst Pro" : "CoinGecko Demo") as
      | "CoinGecko Analyst Pro"
      | "CoinGecko Demo",
  };
}

async function fetchCg<T>(path: string, timeoutMs = 9000): Promise<T> {
  const cfg = getCgConfig();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (cfg.apiKey) headers[cfg.headerName] = cfg.apiKey;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.baseUrl}${path}`, {
      headers,
      signal: ctrl.signal,
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status} on ${path.split("?")[0]}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function num(v: unknown, fallback = 0): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const p = Number.parseFloat(v);
    if (Number.isFinite(p)) return p;
  }
  return fallback;
}

function inferDexFeeTierPct(dexId: string): number {
  const d = dexId.toLowerCase();
  if (d.includes("orca") || d.includes("whirlpool")) return 0.3;
  if (d.includes("raydium-clmm")) return 0.25;
  if (d.includes("meteora")) return 0.2;
  if (d.includes("pump")) return 0.3;
  return 0.25;
}

interface RawRwa {
  id?: string;
  symbol?: string;
  name?: string;
  asset_type?: string;
  image?: string | null;
  tokenized_market_data?: {
    current_price?: number;
    market_cap?: number;
    total_volume?: number;
    high_24h?: number;
    low_24h?: number;
    price_change_percentage_24h?: number;
  };
}

interface RawUnderlying {
  id?: string;
  symbol?: string;
  name?: string;
  underlying_type?: string;
  current_price?: number;
  price_change_percentage_24h?: number;
  open_interest?: number;
  open_interest_change_percentage_1h?: number;
  open_interest_change_percentage_24h?: number;
  funding_rate?: number;
  total_volume?: number;
}

interface RawDerivTicker {
  market?: string;
  symbol?: string;
  index_id?: string;
  coin_id?: string | null;
  rwa_id?: string | null;
  price?: string | number;
  index?: number;
  basis?: number;
  spread?: number;
  funding_rate?: number;
  open_interest?: number;
  volume_24h?: number;
  contract_type?: string;
}

interface RawPool {
  id: string;
  attributes?: {
    name?: string;
    address?: string;
    base_token_price_usd?: string;
    fdv_usd?: string | null;
    reserve_in_usd?: string;
    pool_created_at?: string | null;
    price_change_percentage?: { h24?: string };
    volume_usd?: { h24?: string };
    transactions?: { h24?: { buys?: number; sells?: number } };
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

export async function fetchMarketsOverview(): Promise<MarketsOverviewPayload> {
  const key = "tailedge:overview:v1";
  const hit = cacheGet<MarketsOverviewPayload>(key);
  if (hit && !hit.stale) return hit.data;

  const cfg = getCgConfig();
  try {
    const [rawRwas, rawUnderlyings, rawTickers, rawPoolsResp, rawTrendingResp] = await Promise.all([
      fetchCg<RawRwa[]>("/rwas/markets?per_page=25&page=1").catch(() => []),
      fetchCg<RawUnderlying[]>("/derivatives/underlyings?per_page=30&page=1").catch(() => []),
      fetchCg<RawDerivTicker[]>("/derivatives?include_tickers=unexpired").catch(() => []),
      fetchCg<{ data?: RawPool[] }>(
        "/onchain/pools/megafilter?networks=solana&sort=h24_volume_usd_desc&page=1"
      ).catch(() => ({ data: [] })),
      fetchCg<{ data?: RawPool[] }>(
        "/onchain/networks/solana/trending_pools?page=1"
      ).catch(() => ({ data: [] })),
    ]);

    // 1. Parse Derivatives Underlyings first so we can cross-join RWA Spot x RWA Perps!
    const underlyings: DerivativesUnderlyingItem[] = (Array.isArray(rawUnderlyings) ? rawUnderlyings : [])
      .map((u) => {
        const fr = num(u.funding_rate);
        const apr = fundingRateToAnnualAprPct(fr);
        const oi = num(u.open_interest);
        const vol = num(u.total_volume);
        return {
          id: u.id || u.symbol || "unknown",
          symbol: (u.symbol || "?").toUpperCase(),
          name: u.name || u.symbol || "Unknown",
          underlyingType: u.underlying_type || "coin",
          priceUsd: num(u.current_price),
          priceChange24hPct: num(u.price_change_percentage_24h),
          openInterestUsd: oi,
          oiChange1hPct: num(u.open_interest_change_percentage_1h),
          oiChange24hPct: num(u.open_interest_change_percentage_24h),
          fundingRate8hPct: Number(fr.toFixed(5)),
          annualizedFundingAprPct: apr,
          volume24hUsd: vol,
          oiToVolumeRatio: vol > 0 ? Number((oi / vol).toFixed(2)) : 0,
          carryDirection:
            apr > 1.0
              ? ("SHORT_PERP_EARNS" as const)
              : apr < -1.0
              ? ("LONG_PERP_EARNS" as const)
              : ("NEUTRAL" as const),
        };
      })
      .filter((u) => u.openInterestUsd > 0)
      .slice(0, 24);

    const underlyingBySym = new Map<string, DerivativesUnderlyingItem>();
    for (const u of underlyings) {
      underlyingBySym.set(u.symbol, u);
    }

    // 2. Parse Tokenized RWAs + Join with matching Perp Underlyings (e.g., XAU, NVDA, GOOGL, SOXL, SPCX!)
    const rwas: RwaMarketItem[] = (Array.isArray(rawRwas) ? rawRwas : [])
      .map((r) => {
        const md = r.tokenized_market_data || {};
        const price = num(md.current_price);
        const mcap = num(md.market_cap);
        const vol = num(md.total_volume);
        const high = num(md.high_24h, price);
        const low = num(md.low_24h, price);
        const sym = (r.symbol || "?").toUpperCase();
        const perp = underlyingBySym.get(sym);
        const intradayRangePct = low > 0 ? Number((((high - low) / low) * 100).toFixed(2)) : 0;
        const turnoverRatioPct = mcap > 0 ? Number(((vol / mcap) * 100).toFixed(2)) : 0;

        let carrySignal: RwaMarketItem["carrySignal"] = "SPOT_ONLY";
        if (perp) {
          carrySignal =
            perp.annualizedFundingAprPct >= 0.5
              ? "LONG_SPOT_SHORT_PERP"
              : "SHORT_CARRY_INVERTED";
        }

        return {
          id: r.id || sym,
          symbol: sym,
          name: r.name || sym,
          assetType: (r.asset_type || "rwa").toUpperCase(),
          image: r.image || null,
          priceUsd: price,
          marketCapUsd: mcap,
          volume24hUsd: vol,
          high24hUsd: high,
          low24hUsd: low,
          priceChange24hPct: Number(num(md.price_change_percentage_24h).toFixed(2)),
          intradayRangePct,
          turnoverRatioPct,
          matchedPerpFundingAprPct: perp ? perp.annualizedFundingAprPct : null,
          matchedPerpOpenInterestUsd: perp ? perp.openInterestUsd : null,
          carrySignal,
        };
      })
      .filter((r) => r.priceUsd > 0)
      .slice(0, 20);

    // 3. Parse Cross-Exchange Perp Tickers (basis & spread arb)
    const perpTickers: DerivativesTickerItem[] = (Array.isArray(rawTickers) ? rawTickers : [])
      .filter((t) => (t.contract_type || "perpetual") === "perpetual" && num(t.open_interest) > 1_000_000)
      .map((t) => {
        const fr = num(t.funding_rate);
        return {
          market: t.market || "Exchange",
          symbol: t.symbol || "PERP",
          indexId: (t.index_id || "").toUpperCase(),
          coinId: t.coin_id || null,
          rwaId: t.rwa_id || null,
          priceUsd: num(t.price),
          indexUsd: num(t.index),
          basisPct: Number(num(t.basis).toFixed(4)),
          spreadPct: Number(num(t.spread).toFixed(4)),
          fundingRate8hPct: Number(fr.toFixed(5)),
          annualizedFundingAprPct: fundingRateToAnnualAprPct(fr),
          openInterestUsd: num(t.open_interest),
          volume24hUsd: num(t.volume_24h),
        };
      })
      .sort((a, b) => Math.abs(b.annualizedFundingAprPct) - Math.abs(a.annualizedFundingAprPct))
      .slice(0, 25);

    // 4. Parse Solana CLMM/DLMM Pools from /onchain/pools/megafilter + /trending_pools (deduplicated)
    const seenPools = new Set<string>();
    const combinedRawPools = [...(rawPoolsResp?.data || []), ...(rawTrendingResp?.data || [])];
    const solanaPools: SolanaClmmPoolItem[] = combinedRawPools
      .map((p) => {
        const attrs = p.attributes || {};
        const rawDex = p.relationships?.dex?.data?.id || "solana-dex";
        const baseRel = p.relationships?.base_token?.data?.id || "";
        const baseMint = baseRel.startsWith("solana_") ? baseRel.slice(7) : baseRel;
        const name = attrs.name || "SOL Pool";
        const baseSymbol = name.split("/")[0]?.trim() || "TOKEN";
        const vol = num(attrs.volume_usd?.h24);
        const liq = num(attrs.reserve_in_usd);
        const feeTierPct = inferDexFeeTierPct(rawDex);
        const feeApr = liq > 1000 ? Math.min(500, ((vol * (feeTierPct / 100)) / liq) * 365 * 100) : 0;
        const volTvl = liq > 0 ? vol / liq : 0;
        const buys = attrs.transactions?.h24?.buys ?? 0;
        const sells = attrs.transactions?.h24?.sells ?? 0;
        const createdAt = attrs.pool_created_at || null;
        let ageHours: number | null = null;
        if (createdAt) {
          const ms = Date.parse(createdAt);
          if (Number.isFinite(ms)) ageHours = Math.max(0, (Date.now() - ms) / 3_600_000);
        }

        let deadPoolRisk: SolanaClmmPoolItem["deadPoolRisk"] = "LOW";
        if (liq < 75_000 || (ageHours !== null && ageHours < 24) || sells < 15) {
          deadPoolRisk = "HIGH";
        } else if (liq < 350_000 || (ageHours !== null && ageHours < 168)) {
          deadPoolRisk = "MODERATE";
        }

        return {
          poolAddress: attrs.address || p.id.replace(/^solana_/, ""),
          name,
          baseSymbol,
          baseMint,
          dex: rawDex.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
          feeTierPct,
          priceUsd: num(attrs.base_token_price_usd),
          priceChange24hPct: Number(num(attrs.price_change_percentage?.h24).toFixed(2)),
          volume24hUsd: vol,
          liquidityUsd: liq,
          fdvUsd: attrs.fdv_usd ? num(attrs.fdv_usd) : null,
          buys24h: buys,
          sells24h: sells,
          poolAgeHours: ageHours !== null ? Number(ageHours.toFixed(1)) : null,
          estimatedBaseFeeAprPct: Number(feeApr.toFixed(1)),
          volumeToTvlRatio: Number(volTvl.toFixed(2)),
          deadPoolRisk,
        };
      })
      .filter((p) => {
        if (p.liquidityUsd < 15_000 || p.volume24hUsd <= 0) return false;
        if (seenPools.has(p.poolAddress)) return false;
        seenPools.add(p.poolAddress);
        return true;
      })
      .slice(0, 18);

    const topCarry = [...underlyings].sort(
      (a, b) => Math.abs(b.annualizedFundingAprPct) - Math.abs(a.annualizedFundingAprPct)
    )[0];

    const avgFeeApr =
      solanaPools.length > 0
        ? solanaPools.reduce((acc, p) => acc + p.estimatedBaseFeeAprPct, 0) / solanaPools.length
        : 0;

    const payload: MarketsOverviewPayload = {
      rwas,
      underlyings,
      perpTickers,
      solanaPools,
      summary: {
        totalRwaMarketCapUsd: rwas.reduce((acc, r) => acc + r.marketCapUsd, 0),
        totalPerpOpenInterestUsd: underlyings.reduce((acc, u) => acc + u.openInterestUsd, 0),
        topCarrySymbol: topCarry?.symbol || "SOL",
        topCarryAprPct: topCarry?.annualizedFundingAprPct ?? 0,
        rwaPerpPairsMatched: rwas.filter((r) => r.matchedPerpFundingAprPct !== null).length,
        avgSolanaPoolFeeAprPct: Number(avgFeeApr.toFixed(1)),
      },
      meta: {
        fetchedAt: new Date().toISOString(),
        stale: false,
        dataTier: cfg.dataTier,
        endpointsUsed: [
          "/rwas/markets",
          "/derivatives/underlyings",
          "/derivatives?include_tickers=unexpired",
          "/onchain/pools/megafilter?networks=solana",
        ],
        attribution: "Powered by CoinGecko API",
      },
    };

    cacheSet(key, payload, 45_000);
    return payload;
  } catch (err) {
    if (hit) {
      return {
        ...hit.data,
        meta: { ...hit.data.meta, stale: true },
      };
    }
    throw err;
  }
}

export async function fetchPoolOhlcvAnalysis(poolAddress: string): Promise<PoolOhlcvAnalysis> {
  if (!isValidSolanaAddress(poolAddress)) {
    throw new Error("Invalid Solana pool address.");
  }

  const key = `tailedge:ohlcv:${poolAddress}`;
  const hit = cacheGet<PoolOhlcvAnalysis>(key);
  if (hit && !hit.stale) return hit.data;

  try {
    const resp = await fetchCg<{
      data?: { attributes?: { ohlcv_list?: number[][] } };
    }>(`/onchain/networks/solana/pools/${poolAddress}/ohlcv/hour?aggregate=1&limit=48&currency=usd`);

    const rows = (resp.data?.attributes?.ohlcv_list || []).slice(0, 48).reverse();
    const candles = rows.map((r) => {
      const ts = num(r[0]);
      const dt = new Date(ts * 1000);
      const label = `${String(dt.getUTCHours()).padStart(2, "0")}:00`;
      return {
        ts,
        label,
        high: num(r[2]),
        low: num(r[3]),
        close: num(r[4]),
        volumeUsd: num(r[5]),
      };
    });

    const closes = candles.map((c) => c.close).filter((c) => c > 0);
    const realizedVolAnnualPct = computeRealizedVolatilityPct(closes);

    let maxDrawdown48hPct: number | null = null;
    if (closes.length >= 2) {
      let peak = closes[0];
      let worst = 0;
      for (const c of closes) {
        if (c > peak) peak = c;
        const dd = ((c - peak) / peak) * 100;
        if (dd < worst) worst = dd;
      }
      maxDrawdown48hPct = Number(worst.toFixed(2));
    }

    const result: PoolOhlcvAnalysis = {
      poolAddress,
      candles,
      realizedVolAnnualPct,
      maxDrawdown48hPct,
      fetchedAt: new Date().toISOString(),
    };
    cacheSet(key, result, 60_000);
    return result;
  } catch (err) {
    if (hit) return hit.data;
    throw err;
  }
}

export async function fetchJupiterExecutionQuote(params: {
  outputMint: string;
  outputSymbol: string;
  solAmount: number;
  decimals?: number;
  slippageBps?: number;
}): Promise<JupiterExecutionQuote> {
  const { outputMint, outputSymbol, solAmount } = params;
  if (!isValidSolanaAddress(outputMint) || outputMint === SOL_MINT) {
    throw new Error("Select a valid non-SOL SPL token mint for Jupiter quoting.");
  }

  const clampedSol = Math.max(0.01, Math.min(250, solAmount));
  const slippageBps = Math.max(10, Math.min(500, Math.round(params.slippageBps ?? 50)));
  // Exact BigInt lamport conversion avoiding float precision loss
  const lamports = BigInt(Math.round(clampedSol * 1_000_000_000));

  const urls = [
    `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${outputMint}&amount=${lamports.toString()}&slippageBps=${slippageBps}`,
    `https://api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${outputMint}&amount=${lamports.toString()}&slippageBps=${slippageBps}`,
  ];

  // Fetch actual mint decimals from Solana RPC with timeout + LRU cache
  let decimals = params.decimals ?? 6;
  const decCacheKey = `mint-dec:${outputMint}`;
  const cachedDec = cacheGet<number>(decCacheKey);
  if (cachedDec && !cachedDec.stale) {
    decimals = cachedDec.data;
  } else {
    try {
      const rpcUrl = process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
      const rpcRes = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getAccountInfo",
          params: [outputMint, { encoding: "jsonParsed" }],
        }),
        signal: AbortSignal.timeout(4500),
        cache: "no-store",
      });
      if (rpcRes.ok) {
        const rpcJson = (await rpcRes.json()) as {
          result?: { value?: { data?: { parsed?: { info?: { decimals?: number } } } } };
        };
        const d = rpcJson.result?.value?.data?.parsed?.info?.decimals;
        if (typeof d === "number" && Number.isInteger(d) && d >= 0 && d <= 30) {
          decimals = d;
          cacheSet(decCacheKey, d, 300_000);
        }
      }
    } catch {
      // keep fallback 6
    }
  }

  for (const url of urls) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: ctrl.signal,
        cache: "no-store",
      });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        outAmount?: string;
        priceImpactPct?: string | number;
        routePlan?: Array<{ swapInfo?: { label?: string }; percent?: number }>;
      };
      if (!data.outAmount) continue;

      const raw = BigInt(data.outAmount);
      const safeDec = Math.max(0, Math.min(30, Math.trunc(decimals)));
      const div = BigInt(10) ** BigInt(safeDec);
      const whole = raw / div;
      const frac = raw % div;
      let formatted: string;
      if (safeDec === 0 || whole >= BigInt(1000)) {
        formatted = whole.toLocaleString("en-US");
      } else {
        const fullFrac = frac.toString().padStart(safeDec, "0");
        const keepDigits = whole === BigInt(0) ? Math.min(safeDec, 8) : Math.min(safeDec, 4);
        const trimmedFrac = fullFrac.slice(0, keepDigits).replace(/0+$/, "");
        formatted = trimmedFrac ? `${whole.toString()}.${trimmedFrac}` : whole.toString();
      }

      const impactPct = Number((Math.abs(num(data.priceImpactPct)) * 100).toFixed(4));
      const routeHops = (data.routePlan || []).slice(0, 5).map((r) => ({
        label: r.swapInfo?.label || "Solana AMM",
        percent: r.percent ?? 100,
      }));

      return {
        inputSol: clampedSol,
        outputMint,
        outputSymbol,
        estimatedOutTokens: formatted,
        priceImpactPct: impactPct,
        slippageBps,
        routeHops,
        swapUrl: `https://jup.ag/swap/SOL-${outputMint}`,
        fetchedAt: new Date().toISOString(),
      };
    } catch {
      continue;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error("Jupiter Quote API could not find an active route for this size/mint.");
}
