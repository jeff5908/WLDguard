import { NextResponse } from 'next/server';
import { prisma } from '../../../lib/prisma';

export async function POST(req: Request) {
  try {
    const { walletAddress, intentData, signature, amountWei } = await req.json();

    if (!walletAddress || !intentData || !signature) {
      return NextResponse.json({ error: 'Missing required data' }, { status: 400 });
    }

    const cleanAddress = walletAddress.trim();

    let user = await prisma.user.findFirst({
      where: {
        walletAddress: { equals: cleanAddress, mode: 'insensitive' }
      }
    });

    if (!user) {
      user = await prisma.user.create({
        data: {
          walletAddress: cleanAddress.toLowerCase(),
          termsAccepted: true
        }
      });
    }

    // Mark any older ACTIVE intents as SUPERSEDED before saving the new one
    await prisma.proposal.updateMany({
      where: { userId: user.id, status: 'ACTIVE' },
      data: { status: 'SUPERSEDED' }
    });

    const newProposal = await prisma.proposal.create({
      data: {
        userId: user.id,
        type: intentData.type || 'LIMIT_SELL_60_40',
        targetPrice: intentData.targetPrice,
        description: intentData.description,
        expectedYield: intentData.expectedYield,
        amount: amountWei ? String(amountWei) : undefined,
        signature: signature,
        status: 'ACTIVE'
      }
    });

    return NextResponse.json({ status: 'success', proposal: newProposal });

  } catch (error: any) {
    console.error("Failed to save intent:", error.message);
    return NextResponse.json({ error: 'Database error', detail: error.message }, { status: 500 });
  }
}
