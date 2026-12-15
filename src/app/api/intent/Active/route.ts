import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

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
      sma,
      upperBand: sma + stdDev * 2.0,
      lowerBand: sma - stdDev * 2.0
    };
  } catch {
    return null;
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const address = (searchParams.get('address') || '').trim();

  if (!address) {
    return NextResponse.json({ error: 'Address required' }, { status: 400 });
  }

  try {
    const [user, liveBand] = await Promise.all([
      prisma.user.findFirst({
        where: {
          walletAddress: { equals: address, mode: 'insensitive' }
        }
      }),
      fetchLiveBollingerBands()
    ]);

    if (!user) {
      return NextResponse.json({ proposal: null, liveBand });
    }

    const activeIntent = await prisma.proposal.findFirst({
      where: {
        userId: user.id,
        status: 'ACTIVE'
      },
      orderBy: { createdAt: 'desc' }
    });

    return NextResponse.json({ proposal: activeIntent, liveBand });
  } catch (error: any) {
    console.error('Active Intent Fetch Error:', error.message);
    return NextResponse.json({ proposal: null, liveBand: null });
  }
}
