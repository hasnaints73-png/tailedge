# TailEdge — Institutional Solana Trading, RWA Arb, Perp Funding & CLMM IL Terminal

**Track 3: Trading & Financial Markets with CoinGecko Data** (*Long Tail: a CoinGecko API Hackathon on Solana*)

- **Live Institutional Terminal:** https://tailedge.vercel.app/
- **Health Check:** https://tailedge.vercel.app/api/health
- **Data Attribution:** Powered by [CoinGecko API](https://www.coingecko.com/en/api) (CoinGecko Analyst Pro `/rwas/markets`, `/derivatives/underlyings`, `/derivatives`, `/onchain/pools/megafilter`, `/ohlcv/hour`) + Live Jupiter Quote API + Solana Mainnet RPC
- **Security:** Zero client-side keys, Cloudflare `security-audit` hardened (exact `BigInt` atomic math across arbitrary SPL decimals, bounded LRU caching, timeout-protected RPC lookups)

TailEdge is a quant-grade institutional trading & financial markets desk built for Solana traders, delta-neutral carry desks, and concentrated liquidity providers (Raydium CLMM, Orca Whirlpools, Meteora DLMM).

---

## 4 Quant Trading Desks Powered by CoinGecko Analyst Pro

1. **Tokenized RWA Spread & Arbitrage Desk (`/rwas/markets`)**
   - Streams live tokenized commodities (`Gold / XAU`), tokenized equities (`NVDA`, `TSLA`, `AAPL`, `SPY`, etc.), and sovereign yield assets from CoinGecko Analyst Pro's `/rwas/markets` endpoint.
   - Surfaces 24h intraday range volatility (`high_24h` vs `low_24h`), turnover velocity (`volume / market_cap`), and a real-time **RWA Spread & Sizing Calculator** (gross spread USD, estimated DEX fee, net edge in bps).
2. **Perp Funding Rate & Basis Carry Scanner (`/derivatives/underlyings` + `/derivatives?include_tickers=unexpired`)**
   - Ranks live perpetual underlyings and cross-exchange perp tickers by **Annualized Funding Carry APR (`funding_rate * 3 * 365`)**, **Spot-vs-Perp Basis**, **Open Interest USD**, and **1h/24h OI Momentum**.
   - Includes a live **Delta-Neutral Cash-and-Carry Simulator** computing projected carry yield, basis capture, and break-even execution cost.
3. **Solana CLMM Fee APR vs. Impermanent Loss (IL) & Dead-Pool Backtester (`/onchain/pools/megafilter` + 48h OHLCV)**
   - Pulls live high-volume Solana DEX pools (Raydium CLMM, Orca Whirlpool, Meteora DLMM, PumpSwap) + live 48h hourly OHLCV candles.
   - Computes exact **Concentrated Liquidity Range Multiplier**, **Uniswap v3 / CLMM Impermanent Loss (`IL%`)** across price shocks (`-50%` to `+100%`), **Annualized Realized Volatility**, **Net LP P&L (Fee Yield − IL)**, and a **Dead-Pool Survival Risk Score**.
4. **Live Jupiter Execution Desk + Cryptographic Trade-Plan Attestation**
   - Fetches real-time multi-hop **Jupiter Quote API** (`lite-api.jup.ag/swap/v1/quote`) quotes using exact `BigInt` lamport math for custom SOL trade sizes (`0.1` to `100 SOL`).
   - Supports direct **Phantom / Solflare** wallet connection and SHA-256 canonical **Trade-Plan Attestation** (`signMessage`) before 1-click execution on Jupiter.

---

## Security & Engineering Standards

- **Zero API keys in client bundle**: All CoinGecko Analyst Pro calls execute server-side in Next.js Route Handlers.
- **Bounded LRU Cache (200 entries, 5-min max stale cap)** + truthful `fetchedAt` & `stale` metadata.
- **Per-IP rate limiting**, strict Solana Base58 validation, sanitized error responses, and hardened HTTP security headers (`HSTS`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`).

---

## Local Development

```bash
cp .env.example .env.local   # Add your COINGECKO_API_KEY
npm install
npm run dev
```

---

## Attribution

All RWA markets, perpetual underlyings, cross-exchange derivatives tickers, Solana DEX pool reserves, and 48h hourly OHLCV series are **Powered by CoinGecko API** (`https://www.coingecko.com/en/api`).
