import { ImageResponse } from "next/og";

export const alt = "TailEdge - Institutional Solana desk: RWA x Perp carry & CLMM IL";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "linear-gradient(135deg, #090a0d 0%, #0f172a 100%)",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", color: "#f59e0b", fontSize: 26, fontWeight: 700, letterSpacing: 2 }}>
            LONG TAIL HACKATHON - TRACK 3 - TRADING & FINANCIAL MARKETS
          </div>
          <div style={{ display: "flex", color: "#ffffff", fontSize: 96, fontWeight: 800, marginTop: 18 }}>
            TailEdge
          </div>
          <div style={{ display: "flex", color: "#cbd5e1", fontSize: 40, marginTop: 10, maxWidth: 1000 }}>
            Institutional Solana desk: RWA x Perp carry & CLMM IL
          </div>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", marginTop: 24 }}>
          <div style={{ display: "flex", padding: "12px 22px", borderRadius: 999, border: "2px solid #f59e0b", color: "#e2e8f0", fontSize: 26, marginRight: 14, marginBottom: 14 }}>RWA x Perp Carry Matrix</div>
          <div style={{ display: "flex", padding: "12px 22px", borderRadius: 999, border: "2px solid #f59e0b", color: "#e2e8f0", fontSize: 26, marginRight: 14, marginBottom: 14 }}>Perp Funding Scanner</div>
          <div style={{ display: "flex", padding: "12px 22px", borderRadius: 999, border: "2px solid #f59e0b", color: "#e2e8f0", fontSize: 26, marginRight: 14, marginBottom: 14 }}>CLMM Fee vs IL Backtest</div>
          <div style={{ display: "flex", padding: "12px 22px", borderRadius: 999, border: "2px solid #f59e0b", color: "#e2e8f0", fontSize: 26, marginRight: 14, marginBottom: 14 }}>Live Jupiter Quotes</div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", color: "#94a3b8", fontSize: 26 }}>tailedge.vercel.app</div>
          <div style={{ display: "flex", color: "#8dc63f", fontSize: 28, fontWeight: 700 }}>Powered by CoinGecko API</div>
        </div>
      </div>
    ),
    { ...size }
  );
}
