import { NextRequest, NextResponse } from 'next/server';
import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
const prisma = globalForPrisma.prisma ?? new PrismaClient();
if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { walletAddress, txHash } = body || {};

    if (!walletAddress || typeof walletAddress !== 'string') {
      return NextResponse.json(
        { error: 'Missing or invalid walletAddress' },
        { status: 400 }
      );
    }

    const user = await prisma.user.findFirst({
      where: {
        walletAddress: {
          equals: walletAddress,
          mode: 'insensitive',
        },
      },
    });

    if (!user) {
      return NextResponse.json({ updatedCount: 0, message: 'User not found' });
    }

    const result = await prisma.proposal.updateMany({
      where: {
        userId: user.id,
        status: 'ACTIVE',
      },
      data: {
        status: 'WITHDRAWN',
        ...(txHash
          ? { description: `Withdrawn to wallet. TX: ${txHash}` }
          : {}),
      },
    });

    return NextResponse.json({
      success: true,
      updatedCount: result.count,
    });
  } catch (error: any) {
    console.error('Error marking proposal WITHDRAWN:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to update withdrawal status' },
      { status: 500 }
    );
  }
}
