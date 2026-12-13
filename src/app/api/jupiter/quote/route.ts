import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, isValidSolanaAddress, sanitizePublicError } from "@/lib/security";
import { fetchJupiterExecutionQuote } from "@/lib/markets-engine";

export async function GET(req: NextRequest) {
  const rate = checkRateLimit(req, 60, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  const mint = req.nextUrl.searchParams.get("mint")?.trim() || "";
  const symbol = (req.nextUrl.searchParams.get("symbol")?.trim() || "TOKEN").slice(0, 20);
  const solRaw = Number(req.nextUrl.searchParams.get("sol") || "1");
  const slipRaw = Number(req.nextUrl.searchParams.get("slippageBps") || "50");

  if (!isValidSolanaAddress(mint)) {
    return NextResponse.json({ error: "Invalid Solana token mint." }, { status: 400 });
  }
  if (!Number.isFinite(solRaw) || solRaw < 0.01 || solRaw > 250) {
    return NextResponse.json({ error: "SOL trade size must be between 0.01 and 250 SOL." }, { status: 400 });
  }

  try {
    const quote = await fetchJupiterExecutionQuote({
      outputMint: mint,
      outputSymbol: symbol,
      solAmount: solRaw,
      slippageBps: Number.isFinite(slipRaw) ? slipRaw : 50,
    });
    return NextResponse.json(quote, { status: 200 });
  } catch (err) {
    return NextResponse.json({ error: sanitizePublicError(err) }, { status: 502 });
  }
}
