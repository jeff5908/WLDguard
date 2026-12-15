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

const VAULT_GETTER_CANDIDATES = [
  parseAbi(["function wldBalances(address user) external view returns (uint256)"]),
  parseAbi(["function balances(address user) external view returns (uint256)"]),
  parseAbi(["function userWldBalance(address user) external view returns (uint256)"])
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

async function readUserVaultWei(userAddress: `0x${string}`): Promise<bigint> {
  // 1. Check per-user balance mappings on WLDguardVault (0x3319...CFe9)
  for (const abi of VAULT_GETTER_CANDIDATES) {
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
      // Getter name not present on contract; check next candidate
    }
  }

  // 2. Fallback: read WLD held directly inside WLDguardVault
  return await publicClient.readContract({
    address: WLD_ADDRESS,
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
    const [liquidWei, vaultWei] = await Promise.all([
      publicClient
        .readContract({
          address: WLD_ADDRESS,
          abi: ERC20_ABI,
          functionName: "balanceOf",
          args: [userAddress]
        })
        .catch((err) => {
          console.error("Liquid Balance Error:", err.message);
          return BigInt(0);
        }),
      readUserVaultWei(userAddress).catch((err) => {
        console.error("Vault Balance Error:", err.message);
        return BigInt(0);
      })
    ]);

    const liquid = Number(formatUnits(liquidWei, 18));
    const vault = Number(formatUnits(vaultWei, 18));

    return NextResponse.json({
      liquid,
      vault,
      total: liquid + vault
    });
  } catch (error: any) {
    console.error("Server Balance Fetch Error:", error.message);
    return NextResponse.json({ liquid: 0, vault: 0, total: 0 }, { status: 500 });
  }
}
