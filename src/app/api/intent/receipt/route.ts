import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const ETH_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;
const RECEIPT_WINDOW_HOURS = 72; // Change to 24 or 48 if preferred

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawAddress = searchParams.get('address');

  if (!rawAddress) {
    return NextResponse.json({ error: 'Address required' }, { status: 400 });
  }

  const cleanAddress = rawAddress.trim().toLowerCase();
  if (!ETH_ADDRESS_REGEX.test(cleanAddress)) {
    return NextResponse.json({ error: 'Invalid wallet address' }, { status: 400 });
  }

  const cutoff = new Date(Date.now() - RECEIPT_WINDOW_HOURS * 60 * 60 * 1000);

  try {
    const user = await prisma.user.findFirst({
      where: {
        walletAddress: { equals: cleanAddress, mode: 'insensitive' },
      },
    });

    if (!user) {
      return NextResponse.json({ receipt: null });
    }

    const executedIntent = await prisma.proposal.findFirst({
      where: {
        userId: user.id,
        status: 'EXECUTED_ON_CHAIN',
        createdAt: { gte: cutoff },
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({ receipt: executedIntent });
  } catch (error: any) {
    console.error('Receipt Fetch Error:', error?.message || error);
    return NextResponse.json({ error: 'Database error', receipt: null }, { status: 500 });
  }
}
