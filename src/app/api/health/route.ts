import { NextResponse } from "next/server";

export async function GET() {
  const hasKey = Boolean(process.env.COINGECKO_API_KEY?.trim());
  const tier = (process.env.COINGECKO_API_TIER || "pro").toLowerCase();
  return NextResponse.json({
    status: "ok",
    service: "TailEdge Institutional Trading & Financial Markets Desk",
    coingeckoConfigured: hasKey,
    dataTier: hasKey && tier === "pro" ? "CoinGecko Analyst Pro" : "CoinGecko Demo",
    timestamp: new Date().toISOString(),
  });
}
