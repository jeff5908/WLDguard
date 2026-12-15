import { NextResponse } from 'next/server';
import { prisma } from '../../../../lib/prisma';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const address = (searchParams.get('address') || '').trim();

  if (!address) {
    return NextResponse.json({ error: 'Address required' }, { status: 400 });
  }

  try {
    const user = await prisma.user.findFirst({
      where: {
        walletAddress: { equals: address, mode: 'insensitive' }
      }
    });

    if (!user) {
      return NextResponse.json({ proposal: null });
    }

    const activeIntent = await prisma.proposal.findFirst({
      where: {
        userId: user.id,
        status: 'ACTIVE'
      },
      orderBy: { createdAt: 'desc' }
    });

    return NextResponse.json({ proposal: activeIntent });

  } catch (error: any) {
    console.error("Active Intent Fetch Error:", error.message);
    return NextResponse.json({ proposal: null });
  }
}
