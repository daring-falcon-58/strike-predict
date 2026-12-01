"use client";

import dynamic from "next/dynamic";

const TradeApp = dynamic(() => import("../components/TradeApp"), {
  ssr: false,
  loading: () => (
    <main className="wrap">
      <p className="muted">Loading Strike…</p>
    </main>
  ),
});

export default function Page() {
  return <TradeApp />;
}
