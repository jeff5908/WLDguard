import { PrismaClient } from '@prisma/client';
import { createWalletClient, createPublicClient, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { worldchain, worldchainSepolia } from 'viem/chains';

const prisma = new PrismaClient();

// Relayer & Vault Configuration
const RELAYER_PRIVATE_KEY = process.env.RELAYER_PRIVATE_KEY;
const VAULT_ADDRESS = process.env.VAULT_ADDRESS;

const TREASURY_WALLET =
    process.env.TREASURY_ADDRESS ||
    process.env.TREASURY_WALLET_ADDRESS ||
    "0x0000000000000000000000000000000000000000";

const ZEROX_API_KEY = process.env.ZEROX_API_KEY;

// World App Push Notification Configuration
const WORLD_API_KEY = process.env.WORLD_API_KEY;
const WORLD_APP_IDS = (
    process.env.WORLD_APP_ID ||
    "app_0881c30fd5dafbf26e91146ceed8b5d4"
).split(',').map(id => id.trim()).filter(Boolean);

// Network & Chain Routing Configuration
const CHAIN_ID = process.env.CHAIN_ID || "480";
const IS_MAINNET = CHAIN_ID === "480";
const targetChain = IS_MAINNET ? worldchain : worldchainSepolia;
const RPC_URL = process.env.RPC_URL || (IS_MAINNET ? "https://worldchain-mainnet.g.alchemy.com/public" : undefined);

// Official Token Contracts on World Chain Mainnet
const WLD_TOKEN = process.env.WLD_TOKEN_ADDRESS || "0x2cFc85d8E48F8EAB294be644d9E25C3030863003";
const USDC_TOKEN = process.env.USDC_TOKEN_ADDRESS || "0x79A02482A880bCE3F13e09Da970dC34db4CD24d1";

const VAULT_ABI = [
    {
        inputs: [{ name: "user", type: "address" }],
        name: "wldBalance",
        outputs: [{ name: "", type: "uint256" }],
        stateMutability: "view",
        type: "function"
    },
    {
        inputs: [{ name: "user", type: "address" }],
        name: "usdcBalance",
        outputs: [{ name: "", type: "uint256" }],
        stateMutability: "view",
        type: "function"
    },
    {
        inputs: [
            { name: "user", type: "address" },
            { name: "isSellWld", type: "bool" },
            { name: "sellAmount", type: "uint256" },
            { name: "minBuyAmount", type: "uint256" },
            { name: "zeroXCallData", type: "bytes" }
        ],
        name: "executeWave",
        outputs: [],
        stateMutability: "nonpayable",
        type: "function"
    }
];

if (!RELAYER_PRIVATE_KEY || !RELAYER_PRIVATE_KEY.startsWith('0x')) {
    console.error("🚨 CRITICAL ERROR: RELAYER_PRIVATE_KEY is missing or formatted incorrectly in Render!");
    process.exit(1);
}

if (!VAULT_ADDRESS || !VAULT_ADDRESS.startsWith('0x')) {
    console.error("🚨 CRITICAL ERROR: VAULT_ADDRESS is missing in Render environment variables!");
    process.exit(1);
}

const account = privateKeyToAccount(RELAYER_PRIVATE_KEY);

const publicClient = createPublicClient({
    chain: targetChain,
    transport: RPC_URL ? http(RPC_URL) : http()
});

const walletClient = createWalletClient({
    account,
    chain: targetChain,
    transport: RPC_URL ? http(RPC_URL) : http()
});

// --- Performance Snapshot Helper (True On-Chain TWR, non-blocking) ---
let lastSnapshotAt = 0;
const SNAPSHOT_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

async function recordProtocolAndUserSnapshots(livePrice, force = false) {
    const now = Date.now();
    if (!force && now - lastSnapshotAt < SNAPSHOT_INTERVAL_MS) return;

    try {
        // 1. Read actual on-chain balances for all active enrolled wallets first
        const activeIntents = await prisma.proposal.findMany({
            where: { status: 'ACTIVE' },
            include: { user: true },
            orderBy: { createdAt: 'desc' }
        });

        const seenWallets = new Set();
        const userSnapshotsToCreate = [];

        let twrStartUsd = 0;      // Sum of prior-period USD for wallets bridging this interval
        let twrEndUsd = 0;        // Sum of current USD for those exact same wallets
        let totalVaultUsd = 0;    // Total live USD across all active vaults
        let totalVaultUsdc = 0;   // Total live USDC across all active vaults

        for (const intent of activeIntents) {
            const rawWallet = intent.user?.walletAddress;
            if (!rawWallet) continue;
            const key = rawWallet.trim().toLowerCase();
            if (seenWallets.has(key)) continue;
            seenWallets.add(key);

            try {
                const [wldRaw, usdcRaw] = await Promise.all([
                    publicClient.readContract({
                        address: VAULT_ADDRESS,
                        abi: VAULT_ABI,
                        functionName: 'wldBalance',
                        args: [rawWallet.trim()]
                    }),
                    publicClient.readContract({
                        address: VAULT_ADDRESS,
                        abi: VAULT_ABI,
                        functionName: 'usdcBalance',
                        args: [rawWallet.trim()]
                    })
                ]);

                const vaultWld = Number(wldRaw || 0n) / 1e18;
                const vaultUsdc = Number(usdcRaw || 0n) / 1e6;
                const currentUsd = vaultWld * livePrice + vaultUsdc;
                if (currentUsd <= 0.01) continue;

                totalVaultUsd += currentUsd;
                totalVaultUsdc += vaultUsdc;

                const [firstUserSnap, prevUserSnap] = await Promise.all([
                    prisma.portfolioSnapshot.findFirst({
                        where: { scope: key },
                        orderBy: { createdAt: 'asc' }
                    }),
                    prisma.portfolioSnapshot.findFirst({
                        where: { scope: key },
                        orderBy: { createdAt: 'desc' }
                    })
                ]);

                // Include only wallets with a prior snapshot in this interval's TWR factor
                // so brand-new deposits do not distort protocol-wide % ROI.
                if (prevUserSnap && prevUserSnap.wldguardValue > 0.01) {
                    twrStartUsd += prevUserSnap.wldguardValue;
                    twrEndUsd += currentUsd;
                }

                const passiveUserUsd = firstUserSnap
                    ? (firstUserSnap.wldguardValue / firstUserSnap.wldPrice) * livePrice
                    : currentUsd;

                userSnapshotsToCreate.push({
                    scope: key,
                    wldPrice: livePrice,
                    wldguardValue: Number(currentUsd.toFixed(4)),
                    passiveValue: Number(passiveUserUsd.toFixed(4)),
                    usdcReserve: Number(vaultUsdc.toFixed(4))
                });
            } catch (userErr) {
                console.warn(`⚠️ User snapshot skipped (${key}): ${userErr.message}`);
            }
        }

        // 2. Compute and record PROTOCOL_INDEX using True On-Chain Time-Weighted Return (TWR)
        const [firstIdx, lastIdx] = await Promise.all([
            prisma.portfolioSnapshot.findFirst({
                where: { scope: 'PROTOCOL_INDEX' },
                orderBy: { createdAt: 'asc' }
            }),
            prisma.portfolioSnapshot.findFirst({
                where: { scope: 'PROTOCOL_INDEX' },
                orderBy: { createdAt: 'desc' }
            })
        ]);

        const passiveIdxValue = firstIdx
            ? (1000 / firstIdx.wldPrice) * livePrice
            : 1000;

        const actualUsdcShare = totalVaultUsd > 0
            ? Math.min(Math.max(totalVaultUsdc / totalVaultUsd, 0), 1)
            : 0;

        let wldguardIdxValue = passiveIdxValue;
        let usdcReserveIdx = 0;

        if (lastIdx && lastIdx.wldguardValue > 0) {
            if (twrStartUsd > 0 && twrEndUsd > 0) {
                // True capital-weighted period return across active on-chain vaults
                const twrFactor = twrEndUsd / twrStartUsd;
                wldguardIdxValue = lastIdx.wldguardValue * twrFactor;
                usdcReserveIdx = wldguardIdxValue * actualUsdcShare;
            } else {
                // Fallback when no wallets bridge this interval (e.g., 0 active wallets or all brand-new deposits)
                const prevPrice = lastIdx.wldPrice || livePrice;
                const prevUsdcShare = Math.min(Math.max(lastIdx.usdcReserve / lastIdx.wldguardValue, 0), 1);
                const prevWldPart = lastIdx.wldguardValue * (1 - prevUsdcShare);
                const prevUsdcPart = lastIdx.wldguardValue * prevUsdcShare;
                wldguardIdxValue = prevWldPart * (livePrice / prevPrice) + prevUsdcPart;
                usdcReserveIdx = prevUsdcPart;
            }
        } else {
            // Very first PROTOCOL_INDEX baseline row
            wldguardIdxValue = 1000;
            usdcReserveIdx = 1000 * actualUsdcShare;
        }

        await prisma.portfolioSnapshot.create({
            data: {
                scope: 'PROTOCOL_INDEX',
                wldPrice: livePrice,
                wldguardValue: Number(wldguardIdxValue.toFixed(4)),
                passiveValue: Number(passiveIdxValue.toFixed(4)),
                usdcReserve: Number(usdcReserveIdx.toFixed(4))
            }
        });

        // 3. Persist per-user snapshots
        if (userSnapshotsToCreate.length > 0) {
            await prisma.portfolioSnapshot.createMany({
                data: userSnapshotsToCreate
            });
        }

        lastSnapshotAt = now;
        const periodTwrPct = twrStartUsd > 0
            ? `${(((twrEndUsd / twrStartUsd) - 1) * 100).toFixed(2)}%`
            : 'n/a';
        console.log(
            `📸 TWR snapshots recorded (${userSnapshotsToCreate.length} active wallets | Period TWR: ${periodTwrPct} | USDC share: ${(actualUsdcShare * 100).toFixed(1)}%).`
        );
    } catch (err) {
        console.warn(`⚠️ Performance snapshot error (non-fatal): ${err.message}`);
    }
}

// --- World App Push Notification Helper ---
async function sendExecutionNotification(userWallet, isSellWld, livePrice) {
    if (!WORLD_API_KEY) {
        console.log("ℹ️ WORLD_API_KEY not set; skipping lock-screen push notification.");
        return;
    }

    const title = isSellWld
        ? "WLDguard: Protected in USDC"
        : "WLDguard: Bought Back WLD";

    const message = isSellWld
        ? `Volatility ceiling hit at $${livePrice.toFixed(3)}. Your 60% active tranche rotated into USDC while 40% stays in WLD.`
        : `Volatility floor hit at $${livePrice.toFixed(3)}. Your 60% active tranche rotated back into WLD.`;

    for (const appId of WORLD_APP_IDS) {
        try {
            const res = await fetch("https://developer.worldcoin.org/api/v2/minikit/send-notification", {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${WORLD_API_KEY}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    app_id: appId,
                    wallet_addresses: [userWallet],
                    localisations: [
                        {
                            language: "en",
                            title,
                            message
                        }
                    ],
                    mini_app_path: `worldapp://mini-app?app_id=${appId}`
                })
            });

            const bodyText = await res.text();
            if (!res.ok) {
                console.warn(`⚠️ Push notification attempt (${appId}) returned ${res.status}: ${bodyText}`);
                continue;
            }

            let parsed = null;
            try {
                parsed = JSON.parse(bodyText);
            } catch {
                // Keep raw text logged below if non-JSON
            }

            const delivery = Array.isArray(parsed?.result) ? parsed.result[0] : null;
            if (delivery?.sent === true) {
                console.log(`📲 Push notification delivered to ${userWallet} (${appId})`);
                return;
            }

            console.warn(`⚠️ Push notification (${appId}) returned HTTP 200 but not delivered: ${bodyText}`);
        } catch (err) {
            console.warn(`⚠️ Push notification network error (${appId}): ${err.message}`);
        }
    }
}

// --- Quant Math Functions ---
function computeBands(closes, period = 20, multiplier = 2.0) {
    if (!Array.isArray(closes) || closes.length < period || closes.some(v => !Number.isFinite(v) || v <= 0)) {
        return null;
    }

    const slice = closes.slice(-period);
    const sma = slice.reduce((acc, val) => acc + val, 0) / period;
    const variance = slice.reduce((acc, val) => acc + Math.pow(val - sma, 2), 0) / period;
    const stdDev = Math.sqrt(variance);

    if (!Number.isFinite(sma) || !Number.isFinite(stdDev)) return null;

    return {
        livePrice: slice[slice.length - 1],
        sma,
        upperBand: sma + (stdDev * multiplier),
        lowerBand: sma - (stdDev * multiplier)
    };
}

async function fetchJsonWithTimeout(url, timeoutMs = 4500) {
    const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'application/json' }
    });
    if (!res.ok) {
        throw new Error(`HTTP ${res.status} from ${url}`);
    }
    return res.json();
}

// --- Market Data Fetcher (MEXC -> OKX -> KuCoin Fallback Chain) ---
async function fetchLiveMarketData() {
    // 1. Primary: MEXC
    try {
        const data = await fetchJsonWithTimeout(
            'https://api.mexc.com/api/v3/klines?symbol=WLDUSDT&interval=60m&limit=20'
        );
        if (Array.isArray(data) && data.length >= 20) {
            const closes = data.map(candle => parseFloat(candle[4]));
            const bands = computeBands(closes);
            if (bands) return { ...bands, source: 'mexc' };
        }
    } catch (err) {
        console.warn(`⚠️ MEXC fetch failed: ${err.message}`);
    }

    // 2. Fallback: OKX (newest first -> reverse to chronological)
    try {
        const json = await fetchJsonWithTimeout(
            'https://www.okx.com/api/v5/market/candles?instId=WLD-USDT&bar=1H&limit=20'
        );
        if (Array.isArray(json?.data) && json.data.length >= 20) {
            const closes = [...json.data].reverse().map(candle => parseFloat(candle[4]));
            const bands = computeBands(closes);
            if (bands) return { ...bands, source: 'okx' };
        }
    } catch (err) {
        console.warn(`⚠️ OKX fetch failed: ${err.message}`);
    }

    // 3. Fallback: KuCoin (newest first; index 2 is close price)
    try {
        const json = await fetchJsonWithTimeout(
            'https://api.kucoin.com/api/v1/market/candles?type=1hour&symbol=WLD-USDT'
        );
        if (Array.isArray(json?.data) && json.data.length >= 20) {
            const closes = [...json.data].slice(0, 20).reverse().map(candle => parseFloat(candle[2]));
            const bands = computeBands(closes);
            if (bands) return { ...bands, source: 'kucoin' };
        }
    } catch (err) {
        console.warn(`⚠️ KuCoin fetch failed: ${err.message}`);
    }

    console.error("❌ All exchange market data feeds failed (MEXC, OKX, KuCoin).");
    return null;
}

// --- Overlap Guard ---
let isRunning = false;

// --- The Core Bot Loop (Live Fire Vault Relayer) ---
async function runMarketAnalysis() {
    if (isRunning) {
        console.log("⏳ Previous relayer cycle is still running. Skipping overlapping tick.");
        return;
    }

    isRunning = true;

    try {
        console.log(`\n[${new Date().toLocaleTimeString()}] 🤖 WLDguard Relayer Waking Up...`);

        const market = await fetchLiveMarketData();

        if (!market) {
            console.log("⏳ Waiting for sufficient market data...");
            return;
        }

        const { livePrice, upperBand, lowerBand, source } = market;
        console.log(`📊 Live WLD Price: $${livePrice.toFixed(3)} (Source: ${source})`);
        console.log(`📈 Upper Target: $${upperBand.toFixed(3)} | 📉 Lower Target: $${lowerBand.toFixed(3)}`);

        // Record hourly performance snapshots silently (non-blocking)
        await recordProtocolAndUserSnapshots(livePrice, false);

        let triggerHit = false;
        let isSellWld = false;

        if (livePrice > upperBand) {
            triggerHit = true;
            isSellWld = true;
            console.log(`⚡ [RELAYER ACTION] WLD Price exceeded Upper Band ($${upperBand.toFixed(3)}). Checking vault WLD balances to sell...`);
        } else if (livePrice < lowerBand) {
            triggerHit = true;
            isSellWld = false;
            console.log(`⚡ [RELAYER ACTION] WLD Price dropped below Lower Band ($${lowerBand.toFixed(3)}). Checking vault USDC balances to buy WLD...`);
        } else {
            console.log(`🛡️ Market Stable. Scanning for expired user intents and logging passive yield. Returning to sleep.`);
        }

        if (!triggerHit) return;

        let retries = 3;
        while (retries > 0) {
            try {
                const activeIntents = await prisma.proposal.findMany({
                    where: { status: 'ACTIVE' },
                    include: { user: true },
                    orderBy: { createdAt: 'desc' }
                });

                if (activeIntents.length === 0) {
                    console.log(`📡 No active vault intents found. Waiting for next cycle.`);
                    return;
                }

                // Case-insensitive deduplication so each enrolled user executes once per wave
                const uniqueUsers = new Map();
                for (const intent of activeIntents) {
                    const rawWallet = intent.user?.walletAddress;
                    if (!rawWallet) continue;
                    const key = rawWallet.trim().toLowerCase();
                    if (!uniqueUsers.has(key)) {
                        uniqueUsers.set(key, { wallet: rawWallet.trim(), intent });
                    }
                }

                let waveUserCount = 0;
                let waveTotalUsd = 0;
                let lastWaveTxHash = null;

                for (const { wallet: userWallet, intent } of uniqueUsers.values()) {
                    try {
                        const onChainBal = await publicClient.readContract({
                            address: VAULT_ADDRESS,
                            abi: VAULT_ABI,
                            functionName: isSellWld ? 'wldBalance' : 'usdcBalance',
                            args: [userWallet]
                        });

                        if (!onChainBal || onChainBal === 0n) {
                            console.log(`⏭️ Skipping ${userWallet}: 0 ${isSellWld ? 'WLD' : 'USDC'} in vault for this leg.`);
                            continue;
                        }

                        const sellTokenAddress = isSellWld ? WLD_TOKEN : USDC_TOKEN;
                        const buyTokenAddress = isSellWld ? USDC_TOKEN : WLD_TOKEN;

                        console.log(`⚡ Executing ${isSellWld ? 'SELL WLD -> USDC' : 'BUY WLD <- USDC'} for ${userWallet} (Amount: ${onChainBal.toString()})`);

                        const params = new URLSearchParams({
                            chainId: parseInt(CHAIN_ID),
                            sellToken: sellTokenAddress,
                            buyToken: buyTokenAddress,
                            sellAmount: onChainBal.toString(),
                            taker: VAULT_ADDRESS,
                            swapFeeRecipient: TREASURY_WALLET,
                            swapFeeBps: "10",
                            swapFeeToken: sellTokenAddress,
                        });

                        const response = await fetch(`https://api.0x.org/swap/allowance-holder/quote?${params}`, {
                            headers: {
                                "0x-api-key": ZEROX_API_KEY || "",
                                "0x-chain-id": CHAIN_ID,
                                "0x-version": "v2"
                            }
                        });

                        if (!response.ok) {
                            const errorText = await response.text();
                            console.error(`❌ 0x API Rejected Request (Status ${response.status}): ${errorText}`);
                            continue;
                        }

                        const swapQuote = await response.json();

                        if (!swapQuote.transaction || !swapQuote.buyAmount) {
                            console.error(`❌ 0x API Missing Transaction Data:`, swapQuote);
                            continue;
                        }

                        // 2% max slippage protection on-chain
                        const minBuyAmount = (BigInt(swapQuote.buyAmount) * 98n) / 100n;

                        const txHash = await walletClient.writeContract({
                            address: VAULT_ADDRESS,
                            abi: VAULT_ABI,
                            functionName: 'executeWave',
                            args: [
                                userWallet,
                                isSellWld,
                                onChainBal,
                                minBuyAmount,
                                swapQuote.transaction.data
                            ]
                        });

                        console.log(`⏳ Wave broadcast (${txHash}). Waiting for on-chain confirmation...`);
                        const txReceipt = await publicClient.waitForTransactionReceipt({ hash: txHash });

                        if (txReceipt.status !== 'success') {
                            console.error(`❌ Vault Wave REVERTED on-chain! TX Hash: ${txHash}`);
                            continue;
                        }

                        console.log(`✅ Vault Wave Confirmed On-Chain! TX Hash: ${txHash}`);

                        const approxUsd = isSellWld
                            ? (Number(onChainBal) / 1e18) * livePrice
                            : Number(onChainBal) / 1e6;
                        waveUserCount += 1;
                        waveTotalUsd += approxUsd;
                        lastWaveTxHash = txHash;

                        await prisma.$transaction([
                            prisma.proposal.update({
                                where: { id: intent.id },
                                data: {
                                    description: `Last wave executed on-chain at $${livePrice.toFixed(3)}. TX: ${txHash}`,
                                    targetPrice: `$${(isSellWld ? lowerBand : upperBand).toFixed(3)}`
                                }
                            }),
                            prisma.proposal.create({
                                data: {
                                    userId: intent.userId,
                                    type: isSellWld ? 'SELL_INTENT' : 'BUY_INTENT',
                                    description: `Executed on-chain at $${livePrice.toFixed(3)}. TX: ${txHash}`,
                                    targetPrice: `$${livePrice.toFixed(3)}`,
                                    expectedYield: intent.expectedYield || '',
                                    signature: txHash,
                                    status: 'EXECUTED_ON_CHAIN'
                                }
                            })
                        ]);

                        await sendExecutionNotification(userWallet, isSellWld, livePrice);

                    } catch (err) {
                        console.error(`❌ Vault Execution Error for ${userWallet}: ${err.message}`);
                    }
                }

                // Persist consolidated WaveEvent + immediate post-wave snapshot if at least 1 wallet executed
                if (waveUserCount > 0) {
                    try {
                        await prisma.waveEvent.create({
                            data: {
                                waveAction: isSellWld ? 'SELL' : 'BUY',
                                triggerPrice: livePrice,
                                execPrice: livePrice,
                                userCount: waveUserCount,
                                totalVolume: Number(waveTotalUsd.toFixed(2)),
                                txHash: lastWaveTxHash
                            }
                        });
                        await recordProtocolAndUserSnapshots(livePrice, true);
                    } catch (logErr) {
                        console.warn(`⚠️ WaveEvent logging skipped (non-fatal): ${logErr.message}`);
                    }
                }

                console.log(`🎉 Relayer Wave Cycle Complete.`);
                break;

            } catch (error) {
                retries -= 1;
                console.log(`❌ Relayer cycle failed:`, error.message);
                if (retries === 0) {
                    console.log(`⚠️ Max retries reached. Will attempt again next cycle.`);
                } else {
                    await new Promise(res => setTimeout(res, 3000));
                }
            }
        }
    } finally {
        isRunning = false;
    }
}

console.log("=============================================");
console.log(`🚀 Starting WLDguard Vault Relayer (Chain ID: ${CHAIN_ID})...`);
console.log(`🔑 Relayer Address: ${account.address}`);
console.log(`🏦 Vault Contract: ${VAULT_ADDRESS}`);
console.log(`🏛️ Active Treasury Target: ${TREASURY_WALLET}`);
console.log(`📲 Push Notifications: ${WORLD_API_KEY ? `Enabled (${WORLD_APP_IDS.join(', ')})` : 'Disabled (Missing WORLD_API_KEY)'}`);
console.log("=============================================");

runMarketAnalysis();
setInterval(runMarketAnalysis, 300000);
