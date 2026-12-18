import { NextResponse } from 'next/server';
import { prisma } from '../../../lib/prisma';

const ETH_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

export async function POST(req: Request) {
  try {
    const { walletAddress, intentData, signature } = await req.json();

    if (
      typeof walletAddress !== 'string' ||
      typeof signature !== 'string' ||
      !signature.trim() ||
      !intentData ||
      typeof intentData !== 'object'
    ) {
      return NextResponse.json({ error: 'Missing required data' }, { status: 400 });
    }

    const cleanAddress = walletAddress.trim().toLowerCase();
    if (!ETH_ADDRESS_REGEX.test(cleanAddress)) {
      return NextResponse.json({ error: 'Invalid wallet address' }, { status: 400 });
    }

    if (!intentData.targetPrice) {
      return NextResponse.json({ error: 'Missing target price' }, { status: 400 });
    }

    const user = await prisma.user.upsert({
      where: { walletAddress: cleanAddress },
      update: {},
      create: {
        walletAddress: cleanAddress,
        termsAccepted: true,
      },
    });

    const newProposal = await prisma.$transaction(async (tx) => {
      await tx.proposal.updateMany({
        where: { userId: user.id, status: 'ACTIVE' },
        data: { status: 'SUPERSEDED' },
      });

      return tx.proposal.create({
        data: {
          userId: user.id,
          type: intentData.type || 'LIMIT_SELL_60_40',
          targetPrice: String(intentData.targetPrice),
          description: intentData.description ? String(intentData.description) : '',
          expectedYield: intentData.expectedYield ? String(intentData.expectedYield) : '',
          signature: signature.trim(),
          status: 'ACTIVE',
        },
      });
    });

    return NextResponse.json({ status: 'success', proposal: newProposal });
  } catch (error: any) {
    console.error('Failed to save intent:', error?.message || error);
    return NextResponse.json({ error: 'Database error' }, { status: 500 });
  }
}
