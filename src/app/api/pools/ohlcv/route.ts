import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, isValidSolanaAddress, sanitizePublicError } from "@/lib/security";
import { fetchPoolOhlcvAnalysis } from "@/lib/markets-engine";

export async function GET(req: NextRequest) {
  const rate = checkRateLimit(req, 60, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  const pool = req.nextUrl.searchParams.get("pool")?.trim() || "";
  if (!isValidSolanaAddress(pool)) {
    return NextResponse.json({ error: "Provide a valid Solana pool address in ?pool=" }, { status: 400 });
  }

  try {
    const analysis = await fetchPoolOhlcvAnalysis(pool);
    return NextResponse.json(analysis, { status: 200 });
  } catch (err) {
    return NextResponse.json({ error: sanitizePublicError(err) }, { status: 502 });
  }
}
