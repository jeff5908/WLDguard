import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
};

const ETH_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

function computeBands(closes: number[]) {
  if (closes.length < 20 || closes.some((v) => !Number.isFinite(v) || v <= 0)) {
    return null;
  }

  const slice = closes.slice(-20);
  const period = 20;
  const sma = slice.reduce((acc, v) => acc + v, 0) / period;
  const variance =
    slice.reduce((acc, v) => acc + Math.pow(v - sma, 2), 0) / period;
  const stdDev = Math.sqrt(variance);

  return {
    livePrice: slice[slice.length - 1],
    sma,
    upperBand: sma + stdDev * 2.0,
    lowerBand: sma - stdDev * 2.0,
  };
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4500) {
  const res = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return res.json();
}

async function fetchLiveBollingerBands() {
  // 1. Primary: MEXC (matches daemon/bot.js)
  try {
    const data = await fetchJsonWithTimeout(
      'https://api.mexc.com/api/v3/klines?symbol=WLDUSDT&interval=60m&limit=20'
    );
    if (Array.isArray(data) && data.length >= 20) {
      const closes = data.map((candle: any) => parseFloat(candle[4]));
      const bands = computeBands(closes);
      if (bands) return { ...bands, source: 'mexc' };
    }
  } catch (err: any) {
    console.error('[liveBand] MEXC failed:', err?.message || err);
  }

  // 2. Fallback: OKX (returns newest first, so reverse to chronological)
  try {
    const json = await fetchJsonWithTimeout(
      'https://www.okx.com/api/v5/market/candles?instId=WLD-USDT&bar=1H&limit=20'
    );
    if (Array.isArray(json?.data) && json.data.length >= 20) {
      const closes = [...json.data]
        .reverse()
        .map((candle: any) => parseFloat(candle[4]));
      const bands = computeBands(closes);
      if (bands) return { ...bands, source: 'okx' };
    }
  } catch (err: any) {
    console.error('[liveBand] OKX failed:', err?.message || err);
  }

  // 3. Fallback: KuCoin (returns newest first; index 2 is close price)
  try {
    const json = await fetchJsonWithTimeout(
      'https://api.kucoin.com/api/v1/market/candles?type=1hour&symbol=WLD-USDT'
    );
    if (Array.isArray(json?.data) && json.data.length >= 20) {
      const closes = [...json.data]
        .slice(0, 20)
        .reverse()
        .map((candle: any) => parseFloat(candle[2]));
      const bands = computeBands(closes);
      if (bands) return { ...bands, source: 'kucoin' };
    }
  } catch (err: any) {
    console.error('[liveBand] KuCoin failed:', err?.message || err);
  }

  return null;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const address = (searchParams.get('address') || '').trim().toLowerCase();

  if (!address) {
    return NextResponse.json(
      { error: 'Address required' },
      { status: 400, headers: NO_CACHE_HEADERS }
    );
  }

  if (!ETH_ADDRESS_REGEX.test(address)) {
    return NextResponse.json(
      { error: 'Invalid wallet address' },
      { status: 400, headers: NO_CACHE_HEADERS }
    );
  }

  const [liveBand, dbResult] = await Promise.all([
    fetchLiveBollingerBands(),
    (async () => {
      try {
        const user = await prisma.user.findFirst({
          where: {
            walletAddress: { equals: address, mode: 'insensitive' },
          },
        });

        if (!user) return { ok: true as const, proposal: null };

        const activeIntent = await prisma.proposal.findFirst({
          where: { userId: user.id, status: 'ACTIVE' },
          orderBy: { createdAt: 'desc' },
        });

        return { ok: true as const, proposal: activeIntent };
      } catch (error: any) {
        console.error('Active Intent Fetch Error:', error?.message || error);
        return { ok: false as const, proposal: null };
      }
    })(),
  ]);

  if (!dbResult.ok) {
    return NextResponse.json(
      { error: 'Database error', proposal: null, liveBand },
      { status: 500, headers: NO_CACHE_HEADERS }
    );
  }

  return NextResponse.json(
    { proposal: dbResult.proposal, liveBand },
    { headers: NO_CACHE_HEADERS }
  );
}
