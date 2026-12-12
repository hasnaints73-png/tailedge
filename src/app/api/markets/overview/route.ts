import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, sanitizePublicError } from "@/lib/security";
import { fetchMarketsOverview } from "@/lib/markets-engine";

export async function GET(req: NextRequest) {
  const rate = checkRateLimit(req, 45, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSec) } }
    );
  }

  try {
    const payload = await fetchMarketsOverview();
    return NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json({ error: sanitizePublicError(err) }, { status: 502 });
  }
}
