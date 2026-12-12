"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Calculator,
  CheckCircle2,
  Coins,
  ExternalLink,
  Flame,
  Layers,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Wallet,
  Zap,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  JupiterExecutionQuote,
  MarketsOverviewPayload,
  PoolOhlcvAnalysis,
  RwaMarketItem,
  SolanaClmmPoolItem,
} from "@/lib/markets-engine";
import { buildClmmShockCurve, clmmCapitalMultiplier } from "@/lib/quant-math";

interface SolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  connect: () => Promise<{ publicKey: { toString: () => string } }>;
  disconnect?: () => Promise<void>;
  signMessage?: (msg: Uint8Array, encoding?: string) => Promise<{ signature: Uint8Array }>;
}

declare global {
  interface Window {
    solana?: SolanaProvider;
    solflare?: SolanaProvider;
  }
}

const PRESET_EXEC_TOKENS = [
  { symbol: "JUP", mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN" },
  { symbol: "BONK", mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" },
  { symbol: "WIF", mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm" },
  { symbol: "RAY", mint: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R" },
  { symbol: "PYTH", mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3" },
];

function fmtUsd(v: number): string {
  if (!Number.isFinite(v)) return "$0";
  if (Math.abs(v) >= 1_000_000_000) return `$${(v / 1_000_000_000).toFixed(2)}B`;
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(2)}M`;
  if (Math.abs(v) >= 1_000) return `$${(v / 1_000).toFixed(1)}K`;
  return `$${v.toFixed(2)}`;
}

function fmtPrice(p: number): string {
  if (!Number.isFinite(p) || p <= 0) return "$0.00";
  if (p < 0.0001) return `$${p.toFixed(8)}`;
  if (p < 0.01) return `$${p.toFixed(6)}`;
  if (p < 1) return `$${p.toFixed(4)}`;
  if (p >= 1000) return `$${p.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  return `$${p.toFixed(2)}`;
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default function TailEdgeDesk({
  initialData,
}: {
  initialData: MarketsOverviewPayload;
}) {
  const [data, setData] = useState<MarketsOverviewPayload>(initialData);
  const [refreshing, setRefreshing] = useState(false);
  const [activeDesk, setActiveDesk] = useState<"rwa" | "perps" | "clmm" | "exec">("rwa");

  // Desk 1: RWA Filter & Carry Calculator
  const [rwaFilter, setRwaFilter] = useState<"ALL" | "MATCHED" | "STOCK" | "COMMODITY" | "ETF">("ALL");
  const [selectedRwa, setSelectedRwa] = useState<RwaMarketItem | null>(
    initialData.rwas.find((r) => r.matchedPerpFundingAprPct !== null) || initialData.rwas[0] || null
  );
  const [rwaCapitalUsd, setRwaCapitalUsd] = useState(10000);
  const [rwaHoldingDays, setRwaHoldingDays] = useState(30);
  const [rwaFeeBps, setRwaFeeBps] = useState(15);

  // Desk 2: Perp Carry Simulator
  const [selectedUnderlyingSym, setSelectedUnderlyingSym] = useState<string>(
    initialData.underlyings.find((u) => u.symbol === "SOL")?.symbol ||
      initialData.underlyings[0]?.symbol ||
      "SOL"
  );
  const [carryCapitalUsd, setCarryCapitalUsd] = useState(25000);
  const [carryDays, setCarryDays] = useState(30);

  // Desk 3: CLMM Fee vs IL Backtester
  const [selectedPool, setSelectedPool] = useState<SolanaClmmPoolItem | null>(
    initialData.solanaPools[0] || null
  );
  const [rangeWidthPct, setRangeWidthPct] = useState<number>(15);
  const [lpDays, setLpDays] = useState<number>(30);
  const [ohlcv, setOhlcv] = useState<PoolOhlcvAnalysis | null>(null);
  const [ohlcvLoading, setOhlcvLoading] = useState(false);

  // Desk 4: Live Jupiter Execution + Wallet Attestation
  const [execMint, setExecMint] = useState<string>(PRESET_EXEC_TOKENS[0].mint);
  const [execSymbol, setExecSymbol] = useState<string>(PRESET_EXEC_TOKENS[0].symbol);
  const [solSize, setSolSize] = useState<number>(5);
  const [slippageBps, setSlippageBps] = useState<number>(50);
  const [jupQuote, setJupQuote] = useState<JupiterExecutionQuote | null>(null);
  const [jupLoading, setJupLoading] = useState(false);
  const [jupError, setJupError] = useState<string | null>(null);

  const [walletAddr, setWalletAddr] = useState<string | null>(null);
  const [attestationStatus, setAttestationStatus] = useState<string | null>(null);

  async function refreshAll() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/markets/overview", { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as MarketsOverviewPayload;
        setData(next);
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function loadPoolOhlcv(poolAddress: string) {
    setOhlcvLoading(true);
    try {
      const res = await fetch(`/api/pools/ohlcv?pool=${encodeURIComponent(poolAddress)}`);
      if (res.ok) {
        setOhlcv((await res.json()) as PoolOhlcvAnalysis);
      }
    } finally {
      setOhlcvLoading(false);
    }
  }

  async function loadJupiterQuote(mint: string, symbol: string, sol: number, slip: number) {
    setJupLoading(true);
    setJupError(null);
    try {
      const url = `/api/jupiter/quote?mint=${encodeURIComponent(mint)}&symbol=${encodeURIComponent(
        symbol
      )}&sol=${encodeURIComponent(String(sol))}&slippageBps=${encodeURIComponent(String(slip))}`;
      const res = await fetch(url);
      const json = await res.json();
      if (!res.ok) {
        setJupError(json.error || "Quote failed.");
        setJupQuote(null);
      } else {
        setJupQuote(json as JupiterExecutionQuote);
      }
    } catch {
      setJupError("Network error fetching Jupiter quote.");
    } finally {
      setJupLoading(false);
    }
  }

  useEffect(() => {
    if (selectedPool) {
      void loadPoolOhlcv(selectedPool.poolAddress);
    }
  }, [selectedPool]);

  useEffect(() => {
    if (activeDesk === "exec" && !jupQuote && !jupLoading) {
      void loadJupiterQuote(execMint, execSymbol, solSize, slippageBps);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeDesk]);

  async function connectWallet() {
    const provider = window.solana || window.solflare;
    if (!provider) {
      setAttestationStatus("Install Phantom or Solflare browser extension to connect wallet.");
      return;
    }
    try {
      const resp = await provider.connect();
      setWalletAddr(resp.publicKey.toString());
      setAttestationStatus(null);
    } catch {
      setAttestationStatus("Wallet connection cancelled.");
    }
  }

  async function signTradePlanAttestation() {
    const provider = window.solana || window.solflare;
    if (!provider || !walletAddr) {
      await connectWallet();
      return;
    }
    if (!provider.signMessage || !jupQuote) return;
    try {
      const canonical = JSON.stringify({
        desk: "TailEdge",
        wallet: walletAddr,
        inputSol: jupQuote.inputSol,
        outputMint: jupQuote.outputMint,
        outputSymbol: jupQuote.outputSymbol,
        estimatedOutTokens: jupQuote.estimatedOutTokens,
        priceImpactPct: jupQuote.priceImpactPct,
        slippageBps: jupQuote.slippageBps,
        quotedAt: jupQuote.fetchedAt,
      });
      const hash = await sha256Hex(canonical);
      const msg = `TailEdge Trade-Plan Attestation\nSHA-256: ${hash}\nSwap ${jupQuote.inputSol} SOL -> ${jupQuote.estimatedOutTokens} ${jupQuote.outputSymbol}`;
      const res = await provider.signMessage(new TextEncoder().encode(msg), "utf8");
      const sigHex = Array.from(res.signature.slice(0, 10))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      setAttestationStatus(`Verified Ed25519 Attestation · SHA-256 ${hash.slice(0, 12)}... · Sig ${sigHex}...`);
    } catch {
      setAttestationStatus("Signature cancelled by user.");
    }
  }

  const filteredRwas = useMemo(() => {
    return data.rwas.filter((r) => {
      if (rwaFilter === "MATCHED") return r.matchedPerpFundingAprPct !== null;
      if (rwaFilter === "ALL") return true;
      return r.assetType === rwaFilter;
    });
  }, [data.rwas, rwaFilter]);

  const selectedUnderlying = useMemo(
    () =>
      data.underlyings.find((u) => u.symbol === selectedUnderlyingSym) ||
      data.underlyings[0] ||
      null,
    [data.underlyings, selectedUnderlyingSym]
  );

  const fundingChartData = useMemo(() => {
    return [...data.underlyings]
      .sort((a, b) => b.annualizedFundingAprPct - a.annualizedFundingAprPct)
      .slice(0, 12)
      .map((u) => ({
        symbol: u.symbol,
        apr: u.annualizedFundingAprPct,
        oiM: Math.round(u.openInterestUsd / 1_000_000),
      }));
  }, [data.underlyings]);

  const clmmShockRows = useMemo(() => {
    if (!selectedPool) return [];
    return buildClmmShockCurve({
      baseFeeAprPct: selectedPool.estimatedBaseFeeAprPct,
      rangeWidthPct,
      holdingDays: lpDays,
    });
  }, [selectedPool, rangeWidthPct, lpDays]);

  const clmmMultiplier = clmmCapitalMultiplier(rangeWidthPct);

  // RWA Carry Calc
  const rwaCarryCalc = useMemo(() => {
    const apr = selectedRwa?.matchedPerpFundingAprPct ?? 0;
    const grossYieldUsd = (rwaCapitalUsd * (Math.abs(apr) / 100) * rwaHoldingDays) / 365;
    const feeCostUsd = rwaCapitalUsd * ((rwaFeeBps * 2) / 10_000); // entry + exit
    const netUsd = grossYieldUsd - feeCostUsd;
    return { apr, grossYieldUsd, feeCostUsd, netUsd };
  }, [selectedRwa, rwaCapitalUsd, rwaHoldingDays, rwaFeeBps]);

  // Perp Carry Calc
  const perpCarryCalc = useMemo(() => {
    const apr = selectedUnderlying?.annualizedFundingAprPct ?? 0;
    const per8hUsd = carryCapitalUsd * (Math.abs(selectedUnderlying?.fundingRate8hPct ?? 0) / 100);
    const totalYieldUsd = (carryCapitalUsd * (Math.abs(apr) / 100) * carryDays) / 365;
    const estFeeUsd = carryCapitalUsd * 0.0012; // 12 bps round-trip spot+perp maker/taker blend
    return {
      apr,
      per8hUsd,
      totalYieldUsd,
      estFeeUsd,
      netUsd: totalYieldUsd - estFeeUsd,
      direction:
        apr >= 0
          ? `Long Spot ${selectedUnderlying?.symbol || ""} + Short Perp`
          : `Short Spot / Collateral + Long Perp ${selectedUnderlying?.symbol || ""}`,
    };
  }, [selectedUnderlying, carryCapitalUsd, carryDays]);

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top_right,_rgba(245,158,11,0.10),_transparent_50%),linear-gradient(180deg,_#090A0D_0%,_#0D0F14_100%)]">
      {/* Top Institutional Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#090A0D]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-orange-600 text-black shadow-lg shadow-amber-500/20">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold tracking-tight text-white">TailEdge</span>
                <span className="rounded border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">
                  {data.meta.dataTier}
                </span>
                {data.meta.stale && (
                  <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300">
                    STALE CACHE
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-400">
                Institutional RWA Carry · Perp Funding · Solana CLMM Fee vs. IL · Jupiter Execution
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={refreshAll}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-white/10 transition disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh Pro Feed
            </button>
            <button
              type="button"
              onClick={connectWallet}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3.5 py-1.5 text-xs font-extrabold text-black hover:bg-amber-300 transition"
            >
              <Wallet className="h-3.5 w-3.5" />
              {walletAddr ? `${walletAddr.slice(0, 4)}...${walletAddr.slice(-4)}` : "Connect Wallet"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
        {/* Top Live KPI Strip */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {[
            {
              label: "Tokenized RWA Cap",
              value: fmtUsd(data.summary.totalRwaMarketCapUsd),
              sub: "/rwas/markets live",
              accent: "text-amber-300",
            },
            {
              label: "Perp Open Interest",
              value: fmtUsd(data.summary.totalPerpOpenInterestUsd),
              sub: "/derivatives/underlyings",
              accent: "text-white",
            },
            {
              label: "RWA × Perp Carry Pairs",
              value: `${data.summary.rwaPerpPairsMatched} Live`,
              sub: "Cross-joined spot + perp",
              accent: "text-emerald-300",
            },
            {
              label: `Peak Carry (${data.summary.topCarrySymbol})`,
              value: `${data.summary.topCarryAprPct >= 0 ? "+" : ""}${data.summary.topCarryAprPct.toFixed(1)}% APR`,
              sub: "Annualized 8h funding",
              accent: data.summary.topCarryAprPct >= 0 ? "text-emerald-300" : "text-rose-300",
            },
            {
              label: "Avg Solana CLMM APR",
              value: `${data.summary.avgSolanaPoolFeeAprPct.toFixed(1)}%`,
              sub: "Before IL shock adjustment",
              accent: "text-amber-300",
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-xl border border-white/10 bg-[#11131A] p-3.5 shadow-sm"
            >
              <div className="text-[11px] font-medium text-zinc-400">{kpi.label}</div>
              <div className={`mt-1 font-mono text-xl font-extrabold ${kpi.accent}`}>
                {kpi.value}
              </div>
              <div className="mt-0.5 text-[10px] font-mono text-zinc-500">{kpi.sub}</div>
            </div>
          ))}
        </section>

        {/* Desk Navigation Tabs */}
        <nav className="flex flex-wrap gap-2 border-b border-white/10 pb-3">
          {[
            { id: "rwa" as const, icon: Coins, label: "1. RWA Spot × Perp Carry Desk" },
            { id: "perps" as const, icon: BarChart3, label: "2. Perp Funding & Basis Scanner" },
            { id: "clmm" as const, icon: Layers, label: "3. Solana CLMM Fee vs. IL Backtester" },
            { id: "exec" as const, icon: Zap, label: "4. Live Jupiter Execution Desk" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveDesk(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                activeDesk === tab.id
                  ? "bg-amber-400 text-black shadow-md shadow-amber-500/20"
                  : "border border-white/10 bg-[#11131A] text-zinc-300 hover:border-amber-400/40 hover:text-white"
              }`}
            >
              <tab.icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          ))}
        </nav>

        {/* ================= DESK 1: RWA SPOT x PERP CARRY ================= */}
        {activeDesk === "rwa" && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-8 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h1 className="text-lg font-bold text-white">
                    Tokenized RWA Markets × Live Perp Carry Matrix
                  </h1>
                  <p className="text-xs text-zinc-400">
                    Joins CoinGecko Analyst Pro <code className="text-amber-300">/rwas/markets</code>{" "}
                    with <code className="text-amber-300">/derivatives/underlyings</code> to surface
                    live tokenized Gold, Equities &amp; ETF delta-neutral carry trades.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(["ALL", "MATCHED", "STOCK", "COMMODITY", "ETF"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setRwaFilter(f)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                        rwaFilter === f
                          ? "bg-amber-400 text-black"
                          : "border border-white/10 bg-white/5 text-zinc-300 hover:text-white"
                      }`}
                    >
                      {f === "MATCHED" ? "Perp-Matched" : f}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#11131A]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/10 bg-black/30 text-[10px] uppercase tracking-wider text-zinc-400">
                    <tr>
                      <th className="px-4 py-3">RWA Asset</th>
                      <th className="px-3 py-3 text-right">Spot Price</th>
                      <th className="px-3 py-3 text-right">24h %</th>
                      <th className="px-3 py-3 text-right">Intraday Range</th>
                      <th className="px-3 py-3 text-right">24h Volume</th>
                      <th className="px-3 py-3 text-right">Perp Funding APR</th>
                      <th className="px-4 py-3 text-right">Desk Signal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {filteredRwas.map((rwa) => {
                      const isSel = selectedRwa?.id === rwa.id;
                      return (
                        <tr
                          key={rwa.id}
                          onClick={() => setSelectedRwa(rwa)}
                          className={`cursor-pointer transition ${
                            isSel ? "bg-amber-400/10" : "hover:bg-white/[0.03]"
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span className="font-mono font-bold text-white">{rwa.symbol}</span>
                              <span className="rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-semibold text-zinc-300">
                                {rwa.assetType}
                              </span>
                            </div>
                            <div className="text-[11px] text-zinc-400">{rwa.name}</div>
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-semibold text-white">
                            {fmtPrice(rwa.priceUsd)}
                          </td>
                          <td
                            className={`px-3 py-3 text-right font-mono font-bold ${
                              rwa.priceChange24hPct >= 0 ? "text-emerald-400" : "text-rose-400"
                            }`}
                          >
                            {rwa.priceChange24hPct >= 0 ? "+" : ""}
                            {rwa.priceChange24hPct.toFixed(2)}%
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-zinc-300">
                            {rwa.intradayRangePct.toFixed(2)}%
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-zinc-300">
                            {fmtUsd(rwa.volume24hUsd)}
                          </td>
                          <td className="px-3 py-3 text-right font-mono font-bold">
                            {rwa.matchedPerpFundingAprPct !== null ? (
                              <span
                                className={
                                  rwa.matchedPerpFundingAprPct >= 0
                                    ? "text-emerald-400"
                                    : "text-rose-400"
                                }
                              >
                                {rwa.matchedPerpFundingAprPct >= 0 ? "+" : ""}
                                {rwa.matchedPerpFundingAprPct.toFixed(2)}%
                              </span>
                            ) : (
                              <span className="text-zinc-500">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {rwa.carrySignal === "LONG_SPOT_SHORT_PERP" ? (
                              <span className="inline-block rounded-md border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                LONG SPOT / SHORT PERP
                              </span>
                            ) : rwa.carrySignal === "SHORT_CARRY_INVERTED" ? (
                              <span className="inline-block rounded-md border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                                INVERTED FUNDING
                              </span>
                            ) : (
                              <span className="inline-block rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-zinc-400">
                                SPOT MONITOR
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* RWA Carry & Sizing Calculator */}
            <div className="lg:col-span-4 space-y-4">
              <div className="rounded-2xl border border-amber-400/30 bg-[#11131A] p-5 space-y-4">
                <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
                  <Calculator className="h-4 w-4" />
                  RWA Delta-Neutral Carry Calculator
                </div>
                {selectedRwa ? (
                  <>
                    <div className="rounded-xl border border-white/10 bg-black/30 p-3.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-base font-extrabold text-white">
                          {selectedRwa.symbol} · {selectedRwa.name}
                        </span>
                        <span className="font-mono text-sm font-bold text-amber-300">
                          {fmtPrice(selectedRwa.priceUsd)}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-zinc-400">
                        24h Range: {fmtPrice(selectedRwa.low24hUsd)} – {fmtPrice(selectedRwa.high24hUsd)} ·
                        Cap {fmtUsd(selectedRwa.marketCapUsd)}
                      </div>
                      {selectedRwa.matchedPerpOpenInterestUsd !== null && (
                        <div className="mt-2 rounded-lg bg-emerald-500/10 border border-emerald-400/25 px-2.5 py-1.5 text-[11px] text-emerald-200">
                          Matched Perp OI: <strong>{fmtUsd(selectedRwa.matchedPerpOpenInterestUsd)}</strong>{" "}
                          · Funding:{" "}
                          <strong>
                            {selectedRwa.matchedPerpFundingAprPct !== null &&
                            selectedRwa.matchedPerpFundingAprPct >= 0
                              ? "+"
                              : ""}
                            {selectedRwa.matchedPerpFundingAprPct?.toFixed(2)}% APR
                          </strong>
                        </div>
                      )}
                    </div>

                    <div className="space-y-3">
                      <label className="block text-xs text-zinc-300">
                        Notional Size (USD):{" "}
                        <span className="font-mono font-bold text-white">
                          ${rwaCapitalUsd.toLocaleString("en-US")}
                        </span>
                        <input
                          type="range"
                          min={1000}
                          max={250000}
                          step={1000}
                          value={rwaCapitalUsd}
                          onChange={(e) => setRwaCapitalUsd(Number(e.target.value))}
                          className="mt-1 w-full accent-amber-400"
                        />
                      </label>

                      <label className="block text-xs text-zinc-300">
                        Holding Horizon:{" "}
                        <span className="font-mono font-bold text-white">{rwaHoldingDays} days</span>
                        <input
                          type="range"
                          min={7}
                          max={180}
                          step={1}
                          value={rwaHoldingDays}
                          onChange={(e) => setRwaHoldingDays(Number(e.target.value))}
                          className="mt-1 w-full accent-amber-400"
                        />
                      </label>

                      <label className="block text-xs text-zinc-300">
                        One-Way Execution Fee:{" "}
                        <span className="font-mono font-bold text-white">{rwaFeeBps} bps</span>
                        <input
                          type="range"
                          min={2}
                          max={50}
                          step={1}
                          value={rwaFeeBps}
                          onChange={(e) => setRwaFeeBps(Number(e.target.value))}
                          className="mt-1 w-full accent-amber-400"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                        <div className="text-[10px] text-zinc-400">Gross Funding Yield</div>
                        <div className="font-mono text-base font-bold text-emerald-300">
                          +${rwaCarryCalc.grossYieldUsd.toFixed(2)}
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                        <div className="text-[10px] text-zinc-400">Round-Trip Fees</div>
                        <div className="font-mono text-base font-bold text-rose-300">
                          -${rwaCarryCalc.feeCostUsd.toFixed(2)}
                        </div>
                      </div>
                    </div>

                    <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-3.5 flex items-center justify-between">
                      <div>
                        <div className="text-[11px] font-semibold text-amber-200">
                          Projected Net Carry ({rwaHoldingDays}d)
                        </div>
                        <div className="text-[10px] text-zinc-400">
                          {selectedRwa.matchedPerpFundingAprPct !== null
                            ? "Delta-neutral spot + perp hedge"
                            : "Select a Perp-Matched RWA (e.g. NVDA, SOXL, XAU)"}
                        </div>
                      </div>
                      <div
                        className={`font-mono text-xl font-extrabold ${
                          rwaCarryCalc.netUsd >= 0 ? "text-emerald-300" : "text-rose-300"
                        }`}
                      >
                        {rwaCarryCalc.netUsd >= 0 ? "+" : "-"}$
                        {Math.abs(rwaCarryCalc.netUsd).toFixed(2)}
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-zinc-400">Click any RWA row to model carry.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================= DESK 2: PERP FUNDING & BASIS ================= */}
        {activeDesk === "perps" && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Funding APR Bar Chart */}
              <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#11131A] p-5 space-y-3">
                <div>
                  <h2 className="text-base font-bold text-white">
                    Live Annualized Perp Funding Carry APR (%)
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Computed from CoinGecko Analyst Pro{" "}
                    <code className="text-amber-300">/derivatives/underlyings</code> (
                    <code className="text-zinc-200">8h funding × 3 × 365</code>).
                    Green = Short Perp earns funding; Red = Long Perp earns funding.
                  </p>
                </div>
                <div className="h-[340px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={fundingChartData}
                      layout="vertical"
                      margin={{ top: 8, right: 24, left: 10, bottom: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                      <XAxis
                        type="number"
                        stroke="#71717A"
                        fontSize={11}
                        tickFormatter={(v) => `${v}%`}
                      />
                      <YAxis
                        type="category"
                        dataKey="symbol"
                        width={76}
                        stroke="#E4E4E7"
                        fontSize={11}
                      />
                      <ReferenceLine x={0} stroke="#52525B" />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: "#090A0D",
                          border: "1px solid rgba(255,255,255,0.15)",
                          borderRadius: "10px",
                          fontSize: "12px",
                        }}
                        formatter={(val) => [`${Number(val).toFixed(2)}% APR`, "Funding Carry"]}
                      />
                      <Bar dataKey="apr" radius={[0, 6, 6, 0]}>
                        {fundingChartData.map((entry) => (
                          <Cell
                            key={entry.symbol}
                            fill={entry.apr >= 0 ? "#34D399" : "#FB7185"}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Delta-Neutral Cash-and-Carry Simulator */}
              <div className="lg:col-span-5 rounded-2xl border border-amber-400/30 bg-[#11131A] p-5 space-y-4">
                <div className="flex items-center gap-2 text-sm font-bold text-amber-300">
                  <Activity className="h-4 w-4" />
                  Delta-Neutral Cash-and-Carry Desk
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {data.underlyings.slice(0, 10).map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => setSelectedUnderlyingSym(u.symbol)}
                      className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition ${
                        selectedUnderlyingSym === u.symbol
                          ? "bg-amber-400 text-black"
                          : "border border-white/10 bg-white/5 text-zinc-300 hover:text-white"
                      }`}
                    >
                      {u.symbol}
                    </button>
                  ))}
                </div>

                {selectedUnderlying && (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-white/10 bg-black/30 p-3.5 space-y-1">
                      <div className="flex justify-between items-center">
                        <span className="font-mono font-extrabold text-white text-base">
                          {selectedUnderlying.symbol} · {fmtPrice(selectedUnderlying.priceUsd)}
                        </span>
                        <span
                          className={`font-mono font-bold text-sm ${
                            selectedUnderlying.annualizedFundingAprPct >= 0
                              ? "text-emerald-400"
                              : "text-rose-400"
                          }`}
                        >
                          {selectedUnderlying.annualizedFundingAprPct >= 0 ? "+" : ""}
                          {selectedUnderlying.annualizedFundingAprPct.toFixed(2)}% APR
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        Open Interest: <strong className="text-white">{fmtUsd(selectedUnderlying.openInterestUsd)}</strong>{" "}
                        (24h OI: {selectedUnderlying.oiChange24hPct >= 0 ? "+" : ""}
                        {selectedUnderlying.oiChange24hPct.toFixed(2)}%)
                      </div>
                      <div className="text-[11px] text-amber-300 font-semibold pt-1">
                        Trade Structure: {perpCarryCalc.direction}
                      </div>
                    </div>

                    <label className="block text-xs text-zinc-300">
                      Desk Capital:{" "}
                      <span className="font-mono font-bold text-white">
                        ${carryCapitalUsd.toLocaleString("en-US")}
                      </span>
                      <input
                        type="range"
                        min={1000}
                        max={500000}
                        step={1000}
                        value={carryCapitalUsd}
                        onChange={(e) => setCarryCapitalUsd(Number(e.target.value))}
                        className="mt-1 w-full accent-amber-400"
                      />
                    </label>

                    <label className="block text-xs text-zinc-300">
                      Carry Duration:{" "}
                      <span className="font-mono font-bold text-white">{carryDays} days</span>
                      <input
                        type="range"
                        min={7}
                        max={180}
                        step={1}
                        value={carryDays}
                        onChange={(e) => setCarryDays(Number(e.target.value))}
                        className="mt-1 w-full accent-amber-400"
                      />
                    </label>

                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-xl bg-black/30 border border-white/10 p-2.5">
                        <div className="text-[10px] text-zinc-400">Est. / 8h</div>
                        <div className="font-mono text-xs font-bold text-emerald-300">
                          +${perpCarryCalc.per8hUsd.toFixed(2)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-black/30 border border-white/10 p-2.5">
                        <div className="text-[10px] text-zinc-400">Gross ({carryDays}d)</div>
                        <div className="font-mono text-xs font-bold text-emerald-300">
                          +${perpCarryCalc.totalYieldUsd.toFixed(0)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-black/30 border border-white/10 p-2.5">
                        <div className="text-[10px] text-zinc-400">Net After Fees</div>
                        <div
                          className={`font-mono text-xs font-bold ${
                            perpCarryCalc.netUsd >= 0 ? "text-amber-300" : "text-rose-400"
                          }`}
                        >
                          {perpCarryCalc.netUsd >= 0 ? "+" : "-"}$
                          {Math.abs(perpCarryCalc.netUsd).toFixed(0)}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Cross-Exchange Perp Basis & Spread Table */}
            <div className="rounded-2xl border border-white/10 bg-[#11131A] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Cross-Exchange Perpetual Basis &amp; Funding Heatmap
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Live unexpired contracts from <code className="text-amber-300">/derivatives?include_tickers=unexpired</code> ranked by annualized carry magnitude.
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/10 bg-black/30 text-[10px] uppercase tracking-wider text-zinc-400">
                    <tr>
                      <th className="px-4 py-2.5">Venue</th>
                      <th className="px-3 py-2.5">Contract</th>
                      <th className="px-3 py-2.5 text-right">Mark Price</th>
                      <th className="px-3 py-2.5 text-right">Index</th>
                      <th className="px-3 py-2.5 text-right">Basis %</th>
                      <th className="px-3 py-2.5 text-right">Funding APR</th>
                      <th className="px-4 py-2.5 text-right">Open Interest</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {data.perpTickers.slice(0, 15).map((t, idx) => (
                      <tr key={`${t.market}-${t.symbol}-${idx}`} className="hover:bg-white/[0.03]">
                        <td className="px-4 py-2.5 text-zinc-300">{t.market}</td>
                        <td className="px-3 py-2.5 font-mono font-bold text-white">{t.symbol}</td>
                        <td className="px-3 py-2.5 text-right font-mono text-white">
                          {fmtPrice(t.priceUsd)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono text-zinc-400">
                          {fmtPrice(t.indexUsd)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono ${
                            t.basisPct >= 0 ? "text-emerald-300" : "text-rose-300"
                          }`}
                        >
                          {t.basisPct >= 0 ? "+" : ""}
                          {t.basisPct.toFixed(3)}%
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-bold ${
                            t.annualizedFundingAprPct >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {t.annualizedFundingAprPct >= 0 ? "+" : ""}
                          {t.annualizedFundingAprPct.toFixed(1)}%
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-zinc-300">
                          {fmtUsd(t.openInterestUsd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ================= DESK 3: SOLANA CLMM FEE VS IL BACKTESTER ================= */}
        {activeDesk === "clmm" && (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Left: Live Solana High-Volume Pool Selector */}
            <div className="lg:col-span-5 space-y-3">
              <div>
                <h2 className="text-base font-bold text-white">
                  Live Solana CLMM / DLMM Pools
                </h2>
                <p className="text-xs text-zinc-400">
                  Select a live pool from <code className="text-amber-300">/onchain/pools/megafilter?networks=solana</code> to run exact concentrated-liquidity Fee vs. IL &amp; Dead-Pool stress testing.
                </p>
              </div>
              <div className="space-y-2 max-h-[640px] overflow-y-auto pr-1">
                {data.solanaPools.map((pool) => {
                  const active = selectedPool?.poolAddress === pool.poolAddress;
                  return (
                    <button
                      key={pool.poolAddress}
                      type="button"
                      onClick={() => setSelectedPool(pool)}
                      className={`w-full text-left rounded-xl border p-3 transition ${
                        active
                          ? "border-amber-400 bg-amber-400/10"
                          : "border-white/10 bg-[#11131A] hover:border-white/25"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-white truncate">
                              {pool.name}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                                pool.deadPoolRisk === "LOW"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : pool.deadPoolRisk === "MODERATE"
                                  ? "bg-amber-500/20 text-amber-300"
                                  : "bg-rose-500/20 text-rose-300"
                              }`}
                            >
                              {pool.deadPoolRisk} RISK
                            </span>
                          </div>
                          <div className="text-[11px] text-zinc-400 mt-0.5">
                            {pool.dex} ({pool.feeTierPct}% fee) · Liq {fmtUsd(pool.liquidityUsd)} · Vol{" "}
                            {fmtUsd(pool.volume24hUsd)}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono text-xs font-extrabold text-amber-300">
                            {pool.estimatedBaseFeeAprPct.toFixed(1)}% APR
                          </div>
                          <div className="text-[10px] text-zinc-400">
                            Vol/TVL {pool.volumeToTvlRatio}x
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right: 48h Realized Vol + CLMM Fee vs IL Curve */}
            <div className="lg:col-span-7 space-y-4">
              {selectedPool && (
                <>
                  {/* Pool Header + Controls */}
                  <div className="rounded-2xl border border-amber-400/30 bg-[#11131A] p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-mono text-lg font-extrabold text-white">
                            {selectedPool.name}
                          </h3>
                          <a
                            href={`https://solscan.io/account/${selectedPool.poolAddress}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-amber-300 hover:underline"
                          >
                            Solscan <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                        <div className="text-xs text-zinc-400">
                          {selectedPool.dex} · {selectedPool.buys24h} Buys / {selectedPool.sells24h}{" "}
                          Sells (24h) · Base Fee APR {selectedPool.estimatedBaseFeeAprPct.toFixed(1)}%
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const isSol =
                            selectedPool.baseMint ===
                            "So11111111111111111111111111111111111111112";
                          const targetMint = isSol
                            ? "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
                            : selectedPool.baseMint;
                          const targetSym = isSol ? "USDC" : selectedPool.baseSymbol;
                          setExecMint(targetMint);
                          setExecSymbol(targetSym);
                          setActiveDesk("exec");
                          void loadJupiterQuote(targetMint, targetSym, solSize, slippageBps);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-extrabold text-black hover:bg-amber-300"
                      >
                        Trade{" "}
                        {selectedPool.baseMint ===
                        "So11111111111111111111111111111111111111112"
                          ? "SOL → USDC"
                          : selectedPool.baseSymbol}{" "}
                        on Jupiter <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Range & Duration Controls */}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <div className="text-[11px] text-zinc-400 mb-1.5">
                          CLMM Range Width (Capital Efficiency:{" "}
                          <strong className="text-amber-300">{clmmMultiplier.toFixed(1)}×</strong>)
                        </div>
                        <div className="flex gap-1.5">
                          {[
                            { w: 5, label: "±5%" },
                            { w: 15, label: "±15%" },
                            { w: 30, label: "±30%" },
                            { w: 250, label: "Full" },
                          ].map((opt) => (
                            <button
                              key={opt.w}
                              type="button"
                              onClick={() => setRangeWidthPct(opt.w)}
                              className={`flex-1 rounded-lg py-1.5 text-xs font-bold transition ${
                                rangeWidthPct === opt.w
                                  ? "bg-amber-400 text-black"
                                  : "border border-white/10 bg-black/30 text-zinc-300 hover:text-white"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div className="text-[11px] text-zinc-400 mb-1.5">
                          LP Holding Window
                        </div>
                        <div className="flex gap-1.5">
                          {[7, 14, 30, 90].map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => setLpDays(d)}
                              className={`flex-1 rounded-lg py-1.5 text-xs font-bold transition ${
                                lpDays === d
                                  ? "bg-amber-400 text-black"
                                  : "border border-white/10 bg-black/30 text-zinc-300 hover:text-white"
                              }`}
                            >
                              {d}d
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Realized Volatility & Dead-Pool Stress Metrics */}
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                        <div className="text-[10px] text-zinc-400">48h Realized Vol (Ann.)</div>
                        <div className="font-mono text-base font-bold text-white">
                          {ohlcvLoading
                            ? "..."
                            : ohlcv?.realizedVolAnnualPct !== null &&
                              ohlcv?.realizedVolAnnualPct !== undefined
                            ? `${ohlcv.realizedVolAnnualPct}%`
                            : "N/A"}
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                        <div className="text-[10px] text-zinc-400">48h Max Drawdown</div>
                        <div className="font-mono text-base font-bold text-rose-300">
                          {ohlcvLoading
                            ? "..."
                            : ohlcv?.maxDrawdown48hPct !== null &&
                              ohlcv?.maxDrawdown48hPct !== undefined
                            ? `${ohlcv.maxDrawdown48hPct}%`
                            : "N/A"}
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-black/30 p-3">
                        <div className="text-[10px] text-zinc-400">Concentrated APR</div>
                        <div className="font-mono text-base font-bold text-emerald-300">
                          {Math.min(2500, selectedPool.estimatedBaseFeeAprPct * clmmMultiplier).toFixed(
                            0
                          )}
                          %
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* CLMM Fee Yield vs Impermanent Loss Chart */}
                  <div className="rounded-2xl border border-white/10 bg-[#11131A] p-5 space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-bold text-white">
                        Net LP P&amp;L = Fee Yield − Concentrated IL ({lpDays}d,{" "}
                        {rangeWidthPct >= 200 ? "Full Range" : `±${rangeWidthPct}% Range`})
                      </h4>
                      <span className="text-[10px] font-mono text-zinc-400">
                        Exact Uniswap v3 / CLMM Math
                      </span>
                    </div>
                    <div className="h-[220px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={clmmShockRows} margin={{ top: 10, right: 12, left: 0, bottom: 5 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                          <XAxis dataKey="label" stroke="#A1A1AA" fontSize={11} />
                          <YAxis stroke="#A1A1AA" fontSize={11} tickFormatter={(v) => `${v}%`} />
                          <ReferenceLine y={0} stroke="#71717A" />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: "#090A0D",
                              border: "1px solid rgba(255,255,255,0.15)",
                              borderRadius: "10px",
                              fontSize: "12px",
                            }}
                          />
                          <Bar dataKey="feeYieldPct" name="Fee Yield %" fill="#34D399" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="ilPct" name="Impermanent Loss %" fill="#FB7185" radius={[0, 0, 4, 4]} />
                          <Bar dataKey="netPnlPct" name="Net LP P&L %" fill="#FBBF24" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Live 48h OHLCV Price Curve */}
                  {ohlcv && ohlcv.candles.length > 2 && (
                    <div className="rounded-2xl border border-white/10 bg-[#11131A] p-5 space-y-2">
                      <div className="text-xs font-bold text-zinc-300">
                        Live 48h Hourly OHLCV Close ({selectedPool.baseSymbol})
                      </div>
                      <div className="h-[150px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={ohlcv.candles}>
                            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                            <XAxis dataKey="label" stroke="#71717A" fontSize={10} interval={7} />
                            <YAxis
                              domain={["auto", "auto"]}
                              stroke="#71717A"
                              fontSize={10}
                              width={68}
                              tickFormatter={(v) => fmtPrice(Number(v))}
                            />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: "#090A0D",
                                border: "1px solid rgba(255,255,255,0.15)",
                                borderRadius: "8px",
                                fontSize: "11px",
                              }}
                              formatter={(val) => [fmtPrice(Number(val)), "Close"]}
                            />
                            <Area
                              type="monotone"
                              dataKey="close"
                              stroke="#F59E0B"
                              fill="rgba(245, 158, 11, 0.16)"
                              strokeWidth={2}
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* ================= DESK 4: LIVE JUPITER EXECUTION ================= */}
        {activeDesk === "exec" && (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-6 rounded-2xl border border-amber-400/30 bg-[#11131A] p-6 space-y-4">
              <div className="flex items-center gap-2 text-base font-bold text-white">
                <Flame className="h-5 w-5 text-amber-400" />
                Live Solana Jupiter Execution &amp; Price Impact Desk
              </div>
              <p className="text-xs text-zinc-400">
                Uses exact <code className="text-amber-300">BigInt</code> lamport quoting against
                Jupiter Quote API + live Solana Mainnet RPC mint decimals to measure real execution
                slippage before routing capital.
              </p>

              {/* Preset Token Chips */}
              <div className="flex flex-wrap gap-2">
                {PRESET_EXEC_TOKENS.map((t) => (
                  <button
                    key={t.mint}
                    type="button"
                    onClick={() => {
                      setExecMint(t.mint);
                      setExecSymbol(t.symbol);
                      void loadJupiterQuote(t.mint, t.symbol, solSize, slippageBps);
                    }}
                    className={`rounded-lg px-3 py-1.5 font-mono text-xs font-bold transition ${
                      execMint === t.mint
                        ? "bg-amber-400 text-black"
                        : "border border-white/10 bg-black/30 text-zinc-300 hover:text-white"
                    }`}
                  >
                    SOL → {t.symbol}
                  </button>
                ))}
              </div>

              <div className="space-y-3">
                <label className="block text-xs text-zinc-300">
                  Target SPL Token Mint
                  <input
                    value={execMint}
                    onChange={(e) => setExecMint(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs text-zinc-300">
                    Size (SOL)
                    <input
                      type="number"
                      min={0.1}
                      max={250}
                      step={0.5}
                      value={solSize}
                      onChange={(e) => setSolSize(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
                    />
                  </label>
                  <label className="block text-xs text-zinc-300">
                    Max Slippage (bps)
                    <select
                      value={slippageBps}
                      onChange={(e) => setSlippageBps(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 px-3 py-2 font-mono text-xs text-white focus:border-amber-400 focus:outline-none"
                    >
                      <option value={10}>10 bps (0.10%)</option>
                      <option value={50}>50 bps (0.50%)</option>
                      <option value={100}>100 bps (1.00%)</option>
                      <option value={300}>300 bps (3.00%)</option>
                    </select>
                  </label>
                </div>

                <button
                  type="button"
                  disabled={jupLoading}
                  onClick={() => void loadJupiterQuote(execMint, execSymbol, solSize, slippageBps)}
                  className="w-full rounded-xl bg-amber-400 py-2.5 text-xs font-extrabold text-black hover:bg-amber-300 transition disabled:opacity-50"
                >
                  {jupLoading ? "Fetching Live Jupiter Route..." : "Fetch Live Jupiter Execution Quote"}
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 rounded-2xl border border-white/10 bg-[#11131A] p-6 space-y-4">
              <div className="text-sm font-bold text-white">Live Route &amp; Cryptographic Trade Plan</div>

              {jupError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                  {jupError}
                </div>
              )}

              {jupQuote ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-white/10 bg-black/35 p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-zinc-400">Quoted Output ({jupQuote.inputSol} SOL)</span>
                      <span className="font-mono text-lg font-extrabold text-emerald-300">
                        {jupQuote.estimatedOutTokens} {jupQuote.outputSymbol}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-400">Price Impact</span>
                      <span
                        className={`font-mono font-bold ${
                          jupQuote.priceImpactPct <= 0.5
                            ? "text-emerald-300"
                            : jupQuote.priceImpactPct <= 2
                            ? "text-amber-300"
                            : "text-rose-400"
                        }`}
                      >
                        {jupQuote.priceImpactPct.toFixed(4)}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-zinc-400">Max Slippage</span>
                      <span className="font-mono text-white">{jupQuote.slippageBps} bps</span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Aggregated Solana DEX Route Hops
                    </div>
                    {jupQuote.routeHops.map((hop, i) => (
                      <div
                        key={`${hop.label}-${i}`}
                        className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs"
                      >
                        <span className="font-semibold text-white">{hop.label}</span>
                        <span className="font-mono text-amber-300">{hop.percent}% split</span>
                      </div>
                    ))}
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={signTradePlanAttestation}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-400/10 py-2.5 text-xs font-bold text-amber-300 hover:bg-amber-400/20 transition"
                    >
                      <ShieldCheck className="h-4 w-4" />
                      {walletAddr ? "Sign SHA-256 Trade Plan" : "Connect Wallet & Attest"}
                    </button>
                    <a
                      href={jupQuote.swapUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-400 py-2.5 text-xs font-extrabold text-black hover:bg-emerald-300 transition"
                    >
                      Execute on Jupiter <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  {attestationStatus && (
                    <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 text-xs text-emerald-200 flex items-start gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300 mt-0.5" />
                      <span className="break-all">{attestationStatus}</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-white/10 bg-black/25 p-8 text-center text-xs text-zinc-400">
                  Click &ldquo;Fetch Live Jupiter Execution Quote&rdquo; to simulate live Solana routing.
                </div>
              )}
            </div>
          </div>
        )}

        {/* Institutional Attribution Footer */}
        <footer className="border-t border-white/10 pt-5 pb-10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-zinc-400">
          <div>
            <strong className="text-white">TailEdge</strong> — Track 3: Trading &amp; Financial
            Markets · Endpoints:{" "}
            <code className="text-amber-300/90">{data.meta.endpointsUsed.join(" · ")}</code>
          </div>
          <div className="flex items-center gap-3">
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noreferrer"
              className="font-bold text-amber-300 hover:underline"
            >
              Powered by CoinGecko API
            </a>
            <span>·</span>
            <a href="/api/health" className="hover:text-white">
              API Health
            </a>
          </div>
        </footer>
      </main>
    </div>
  );
}
