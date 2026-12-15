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

// --- World App Push Notification Helper ---
async function sendExecutionNotification(userWallet, isSellWld, livePrice) {
    if (!WORLD_API_KEY) {
        console.log("ℹ️ WORLD_API_KEY not set; skipping lock-screen push notification.");
        return;
    }

    const title = isSellWld
        ? "WLDguard: 60% Protected in USDC"
        : "WLDguard: Re-Entered WLD";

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

            if (res.ok) {
                console.log(`📲 Push notification sent to ${userWallet} (${appId})`);
                return;
            } else {
                const errText = await res.text();
                console.warn(`⚠️ Push notification attempt (${appId}) returned ${res.status}: ${errText}`);
            }
        } catch (err) {
            console.warn(`⚠️ Push notification network error (${appId}): ${err.message}`);
        }
    }
}

// --- Quant Math Functions ---
function calculateSMA(prices, period) {
    if (prices.length < period) return null;
    const slice = prices.slice(-period);
    return slice.reduce((acc, val) => acc + val, 0) / period;
}

function calculateStandardDeviation(prices, period, sma) {
    if (prices.length < period) return null;
    const slice = prices.slice(-period);
    const variance = slice.reduce((acc, val) => acc + Math.pow(val - sma, 2), 0) / period;
    return Math.sqrt(variance);
}

function calculateBollingerBands(prices, period = 20, multiplier = 2.0) {
    const sma = calculateSMA(prices, period);
    if (!sma) return null;
    const stdDev = calculateStandardDeviation(prices, period, sma);
    if (!stdDev) return null;
    return {
        sma,
        upperBand: sma + (stdDev * multiplier),
        lowerBand: sma - (stdDev * multiplier)
    };
}

let historicalPrices = [];

async function fetchLiveMarketData() {
    try {
        const response = await fetch('https://api.mexc.com/api/v3/klines?symbol=WLDUSDT&interval=60m&limit=20');
        if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
        const data = await response.json();
        historicalPrices = data.map(candle => parseFloat(candle[4]));
        return historicalPrices[historicalPrices.length - 1];
    } catch (error) {
        console.error("⚠️ Error fetching live WLD price:", error.message);
        return null;
    }
}

// --- The Core Bot Loop (Live Fire Vault Relayer) ---
async function runMarketAnalysis() {
    console.log(`\n[${new Date().toLocaleTimeString()}] 🤖 WLDguard Relayer Waking Up...`);
    
    const livePrice = await fetchLiveMarketData();

    if (!livePrice || historicalPrices.length < 20) {
        console.log("⏳ Waiting for sufficient market data...");
        return;
    }
    
    console.log(`📊 Live WLD Price: $${livePrice.toFixed(3)}`);

    const bands = calculateBollingerBands(historicalPrices, 20, 2.0);
    if (!bands) return;

    console.log(`📈 Upper Target: $${bands.upperBand.toFixed(3)} | 📉 Lower Target: $${bands.lowerBand.toFixed(3)}`);

    let triggerHit = false;
    let isSellWld = false;

    if (livePrice > bands.upperBand) {
        triggerHit = true;
        isSellWld = true;
        console.log(`⚡ [RELAYER ACTION] WLD Price exceeded Upper Band ($${bands.upperBand.toFixed(3)}). Checking vault WLD balances to sell...`);
    } else if (livePrice < bands.lowerBand) {
        triggerHit = true;
        isSellWld = false;
        console.log(`⚡ [RELAYER ACTION] WLD Price dropped below Lower Band ($${bands.lowerBand.toFixed(3)}). Checking vault USDC balances to buy WLD...`);
    } else {
        console.log(`🛡️ Market Stable. Scanning for expired user intents and logging passive yield. Returning to sleep.`);
    }

    if (!triggerHit) return;

    let retries = 3;
    while (retries > 0) {
        try {
            const activeIntents = await prisma.proposal.findMany({
                where: { status: 'ACTIVE' },
                include: { user: true }
            });

            if (activeIntents.length === 0) {
                console.log(`📡 No active vault intents found. Waiting for next cycle.`);
                return;
            }

            // Deduplicate by user wallet address so each enrolled user executes once per wave
            const uniqueUsers = new Map();
            for (const intent of activeIntents) {
                if (intent.user?.walletAddress && !uniqueUsers.has(intent.user.walletAddress)) {
                    uniqueUsers.set(intent.user.walletAddress, intent);
                }
            }

            for (const [userWallet, intent] of uniqueUsers.entries()) {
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

                    console.log(`✅ Vault Wave Executed On-Chain! TX Hash: ${txHash}`);

                    await prisma.proposal.update({
                        where: { id: intent.id },
                        data: {
                            description: `Last wave executed on-chain at $${livePrice.toFixed(3)}. TX: ${txHash}`,
                            targetPrice: `$${(isSellWld ? bands.lowerBand : bands.upperBand).toFixed(3)}`
                        }
                    });

                    await sendExecutionNotification(userWallet, isSellWld, livePrice);

                } catch (err) {
                    console.error(`❌ Vault Execution Error for ${userWallet}: ${err.message}`);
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
