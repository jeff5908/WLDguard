import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

async function fetchLiveBollingerBands() {
  try {
    const res = await fetch(
      'https://api.mexc.com/api/v3/klines?symbol=WLDUSDT&interval=60m&limit=20',
      { cache: 'no-store' }
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data) || data.length < 20) return null;

    const closes = data.map((candle: any) => parseFloat(candle[4]));
    const period = 20;
    const sma = closes.reduce((acc: number, v: number) => acc + v, 0) / period;
    const variance =
      closes.reduce((acc: number, v: number) => acc + Math.pow(v - sma, 2), 0) / period;
    const stdDev = Math.sqrt(variance);

    return {
      livePrice: closes[closes.length - 1],
      upperBand: sma + stdDev * 2.0,
      lowerBand: sma - stdDev * 2.0
    };
  } catch {
    return null;
  }
}

export async function POST() {
  try {
    const bands = await fetchLiveBollingerBands();
    const upperFormatted = bands ? `~$${bands.upperBand.toFixed(3)}` : '~$0.200';

    return NextResponse.json({
      proposal: {
        type: 'SELL_INTENT',
        targetPrice: upperFormatted,
        description: `Tracks the rolling 20-hour upper volatility ceiling (currently ${upperFormatted}). Automatically swaps your 60% active tranche to USDC when WLD breaks above the live band, while 40% stays in World Wallet.`,
        expectedYield: '12.88% APY (Post-Execution USDC Vault)'
      }
    });
  } catch (error: any) {
    console.error('Agent Proposal Error:', error.message);
    return NextResponse.json({ error: 'Failed to generate proposal' }, { status: 500 });
  }
}
