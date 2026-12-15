import { NextResponse } from "next/server";
import {
  createPublicClient,
  http,
  formatUnits,
  parseAbi,
  fallback
} from "viem";
import { worldchain } from "viem/chains";

export const dynamic = "force-dynamic";

const WLD_ADDRESS = "0x2cFc85d8E48F8EAB294be644d9E25C3030863003" as const;
const USDC_ADDRESS = "0x79A02482A880bCE3F13e09Da970dC34db4CD24d1" as const;

const rawVault = (
  process.env.VAULT_ADDRESS ||
  process.env.NEXT_PUBLIC_VAULT_ADDRESS ||
  ""
).replace(/['"\s]/g, "");

const WLDGUARD_VAULT = (
  rawVault.startsWith("0x") && rawVault.length === 42
    ? rawVault
    : "0x3319e3e0d1be8190E79567048CAb7883E923CFe9"
) as `0x${string}`;

const ERC20_ABI = parseAbi([
  "function balanceOf(address account) external view returns (uint256)"
]);

const WLD_GETTER_CANDIDATES = [
  parseAbi(["function wldBalances(address user) external view returns (uint256)"]),
  parseAbi(["function balances(address user) external view returns (uint256)"]),
  parseAbi(["function userWldBalance(address user) external view returns (uint256)"])
] as const;

const USDC_GETTER_CANDIDATES = [
  parseAbi(["function usdcBalances(address user) external view returns (uint256)"]),
  parseAbi(["function userUsdcBalance(address user) external view returns (uint256)"])
] as const;

const publicClient = createPublicClient({
  chain: worldchain,
  transport: fallback([
    http("https://worldchain-mainnet.g.alchemy.com/public"),
    http("https://worldchain.drpc.org"),
    http("https://480.rpc.thirdweb.com"),
    http("https://rpc.worldchain.network")
  ])
});

async function fetchLiveWldPriceUsd(): Promise<number> {
  // 1. Contract-indexed spot price via GeckoTerminal (World Chain)
  try {
    const res = await fetch(
      `https://api.geckoterminal.com/api/v2/simple/networks/world-chain/token_price/${WLD_ADDRESS.toLowerCase()}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      const data = await res.json();
      const price = Number(
        data?.data?.attributes?.token_prices?.[WLD_ADDRESS.toLowerCase()] || 0
      );
      if (price > 0) return price;
    }
  } catch {
    // Fall through to DexScreener
  }

  // 2. DexScreener fallback: strictly require WLD as baseToken (never quoteToken)
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/tokens/${WLD_ADDRESS}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      const data = await res.json();
      const pairs = Array.isArray(data?.pairs) ? data.pairs : [];
      const wldBasePairs = pairs.filter(
        (p: any) =>
          p.chainId === "worldchain" &&
          p?.baseToken?.address?.toLowerCase() === WLD_ADDRESS.toLowerCase() &&
          ["USDC", "USDC.e", "USDT", "WETH"].includes(p?.quoteToken?.symbol)
      );
      const best = wldBasePairs.sort(
        (a: any, b: any) => (b?.liquidity?.usd || 0) - (a?.liquidity?.usd || 0)
      )[0];
      const price = Number(best?.priceUsd || 0);
      if (price > 0) return price;
    }
  } catch {
    // Return 0 if both feeds are temporarily unreachable
  }

  return 0;
}

async function readVaultTokenWei(
  userAddress: `0x${string}`,
  tokenAddress: `0x${string}`,
  candidates: readonly any[]
): Promise<bigint> {
  for (const abi of candidates) {
    try {
      const fnName = abi[0].name;
      const result = await publicClient.readContract({
        address: WLDGUARD_VAULT,
        abi,
        functionName: fnName,
        args: [userAddress]
      });
      if (typeof result === "bigint" && result > BigInt(0)) {
        return result;
      }
    } catch {
      // Getter not present on contract; check next candidate
    }
  }

  return await publicClient.readContract({
    address: tokenAddress,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [WLDGUARD_VAULT]
  });
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const address = (searchParams.get("address") || "").trim();

  if (!address.startsWith("0x") || address.length !== 42) {
    return NextResponse.json({ error: "Valid address required" }, { status: 400 });
  }

  const userAddress = address as `0x${string}`;

  try {
    const [liquidWei, vaultWldWei, vaultUsdcWei, wldPriceUsd] = await Promise.all([
      publicClient
        .readContract({
          address: WLD_ADDRESS,
          abi: ERC20_ABI,
          functionName: "balanceOf",
          args: [userAddress]
        })
        .catch((err) => {
          console.error("Liquid WLD Error:", err.message);
          return BigInt(0);
        }),
      readVaultTokenWei(userAddress, WLD_ADDRESS, WLD_GETTER_CANDIDATES).catch(
        (err) => {
          console.error("Vault WLD Error:", err.message);
          return BigInt(0);
        }
      ),
      readVaultTokenWei(userAddress, USDC_ADDRESS, USDC_GETTER_CANDIDATES).catch(
        (err) => {
          console.error("Vault USDC Error:", err.message);
          return BigInt(0);
        }
      ),
      fetchLiveWldPriceUsd()
    ]);

    const liquid = Number(formatUnits(liquidWei, 18));
    const vault = Number(formatUnits(vaultWldWei, 18));
    const vaultUsdc = Number(formatUnits(vaultUsdcWei, 6));

    const totalUsd =
      wldPriceUsd > 0
        ? (liquid + vault) * wldPriceUsd + vaultUsdc
        : vaultUsdc;

    const totalWldEq =
      wldPriceUsd > 0 ? liquid + vault + vaultUsdc / wldPriceUsd : liquid + vault;

    return NextResponse.json({
      liquid,
      vault,
      vaultUsdc,
      wldPriceUsd,
      total: liquid + vault,
      totalUsd,
      totalWldEq
    });
  } catch (error: any) {
    console.error("Server Balance Fetch Error:", error.message);
    return NextResponse.json(
      {
        liquid: 0,
        vault: 0,
        vaultUsdc: 0,
        wldPriceUsd: 0,
        total: 0,
        totalUsd: 0,
        totalWldEq: 0
      },
      { status: 500 }
    );
  }
}
