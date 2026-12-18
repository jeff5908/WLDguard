const ETH_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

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
