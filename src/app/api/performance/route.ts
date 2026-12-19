import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
const prisma = globalForPrisma.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

function getRangeStart(range: string): Date | null {
  const now = Date.now();
  switch (range) {
    case '24h':
      return new Date(now - 24 * 60 * 60 * 1000);
    case '7d':
      return new Date(now - 7 * 24 * 60 * 60 * 1000);
    case '30d':
      return new Date(now - 30 * 24 * 60 * 60 * 1000);
    case 'all':
    default:
      return null;
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const scopeParam = (searchParams.get('scope') || 'protocol').toLowerCase();
    const rangeParam = (searchParams.get('range') || '7d').toLowerCase();
    const walletParam = (searchParams.get('wallet') || '').trim().toLowerCase();

    if (scopeParam === 'user' && !walletParam) {
      return NextResponse.json(
        { error: 'Wallet address required for user scope' },
        { status: 400 }
      );
    }

    const dbScope = scopeParam === 'user' ? walletParam : 'PROTOCOL_INDEX';
    const since = getRangeStart(rangeParam);

    const whereClause: any = { scope: dbScope };
    if (since) whereClause.createdAt = { gte: since };

    const [snapshots, waves] = await Promise.all([
      prisma.portfolioSnapshot.findMany({
        where: whereClause,
        orderBy: { createdAt: 'asc' },
        take: 200,
      }),
      prisma.waveEvent.findMany({
        where: since ? { createdAt: { gte: since } } : undefined,
        orderBy: { createdAt: 'asc' },
        take: 200,
      }),
    ]);

    if (snapshots.length === 0) {
      return NextResponse.json(
        {
          scope: scopeParam,
          range: rangeParam,
          series: [],
          wavesCount: waves.length,
          summary: {
            wldguardPct: 0,
            passivePct: 0,
            spreadPct: 0,
            latestUsd: 0,
            latestUsdcReserve: 0,
            latestPrice: 0,
          },
        },
        {
          headers:
            scopeParam === 'protocol'
              ? { 'Cache-Control': 's-maxage=60, stale-while-revalidate=300' }
              : { 'Cache-Control': 'no-store' },
        }
      );
    }

    const startWg = snapshots[0].wldguardValue || 1;
    const startPassive = snapshots[0].passiveValue || 1;

    const series = snapshots.map((s) => ({
      timestamp: s.createdAt.toISOString(),
      wldguardPct: Number((((s.wldguardValue - startWg) / startWg) * 100).toFixed(2)),
      passivePct: Number((((s.passiveValue - startPassive) / startPassive) * 100).toFixed(2)),
      wldguardUsd: Number(s.wldguardValue.toFixed(2)),
      passiveUsd: Number(s.passiveValue.toFixed(2)),
      usdcReserve: Number(s.usdcReserve.toFixed(2)),
      wldPrice: Number(s.wldPrice.toFixed(4)),
    }));

    const latest = series[series.length - 1];

    return NextResponse.json(
      {
        scope: scopeParam,
        range: rangeParam,
        series,
        wavesCount: waves.length,
        summary: {
          wldguardPct: latest.wldguardPct,
          passivePct: latest.passivePct,
          spreadPct: Number((latest.wldguardPct - latest.passivePct).toFixed(2)),
          latestUsd: latest.wldguardUsd,
          latestUsdcReserve: latest.usdcReserve,
          latestPrice: latest.wldPrice,
        },
      },
      {
        headers:
          scopeParam === 'protocol'
            ? { 'Cache-Control': 's-maxage=60, stale-while-revalidate=300' }
            : { 'Cache-Control': 'no-store' },
      }
    );
  } catch (err: any) {
    console.error('/api/performance error:', err);
    return NextResponse.json(
      { error: 'Failed to load performance data' },
      { status: 500 }
    );
  }
}
