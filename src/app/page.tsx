"use client";

import React, { useState, useEffect } from 'react';
import { MiniKit, Permission } from '@worldcoin/minikit-js';
import { encodeFunctionData } from 'viem';
import { TrendingUp, History, Loader2, Radar, Bell } from 'lucide-react';

const WLD_TOKEN_ADDRESS = "0x2cFc85d8E48F8EAB294be644d9E25C3030863003" as const;
const PERMIT2_ADDRESS = "0x000000000022D473030F116dDEE9F6B43aC78BA3" as const;
const WORLDCHAIN_RPC = "https://worldchain-mainnet.g.alchemy.com/public";
const rawVault = (process.env.NEXT_PUBLIC_VAULT_ADDRESS || "").replace(/['"\s]/g, "");
const VAULT_ADDRESS = (
  rawVault.startsWith("0x") && rawVault.length === 42
    ? rawVault
    : "0x3319e3e0d1be8190E79567048CAb7883E923CFe9"
) as `0x${string}`;

const PERMIT2_APPROVE_ABI = [
  {
    name: "approve",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "spender", type: "address" },
      { name: "amount", type: "uint160" },
      { name: "expiration", type: "uint48" }
    ],
    outputs: []
  }
] as const;

const VAULT_ABI = [
  {
    name: "depositWldPermit2",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [{ name: "amount", type: "uint256" }],
    outputs: []
  },
  {
    name: "withdrawAll",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: []
  }
] as const;

function getConnectedAddress(): string | null {
  const mk = MiniKit as any;
  return (
    mk?.user?.walletAddress ||
    mk?.walletAddress ||
    (typeof window !== "undefined" ? localStorage.getItem("wldguard_address") : null)
  );
}

async function fetchOnChainWldWei(walletAddress: string): Promise<bigint> {
  const cleanAddr = walletAddress.replace(/^0x/i, "").toLowerCase().padStart(64, "0");
  const callData = `0x70a08231${cleanAddr}`;
  const res = await fetch(WORLDCHAIN_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "eth_call",
      params: [{ to: WLD_TOKEN_ADDRESS, data: callData }, "latest"]
    })
  });
  const json = await res.json();
  if (!json?.result || json.result === "0x") return BigInt(0);
  return BigInt(json.result);
}

// Shown on Storefront (Intro / Onboarding)
const AlphaChart = () => {
  const [activePoint, setActivePoint] = useState<number | null>(null);
  const data = [
    { x: 0,   label: 'Jan', passive: 100, alpha: 100 },
    { x: 80,  label: 'Feb', passive: 92,  alpha: 108 },
    { x: 160, label: 'Mar', passive: 85,  alpha: 115 },
    { x: 240, label: 'Apr', passive: 105, alpha: 125 },
    { x: 320, label: 'May', passive: 90,  alpha: 132 },
    { x: 400, label: 'Jun', passive: 88,  alpha: 142.8 },
  ];

  return (
    <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl mb-5 shadow-2xl relative overflow-hidden group w-full">
      <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 rounded-full blur-2xl -mr-10 -mt-10 pointer-events-none"></div>
      
      <div className="flex justify-between items-end mb-8">
        <div>
          <h2 className="text-sm font-semibold text-slate-400 mb-1">Strategy Performance (Backtest)</h2>
          <div className="text-2xl font-bold text-white tracking-tight flex items-center gap-2">
            <span className="text-emerald-400">+42.8%</span> vs Hold
          </div>
        </div>
      </div>

      <div className="relative w-full h-24">
        <svg viewBox="0 0 400 100" className="w-full h-full overflow-visible absolute inset-0">
          <defs>
            <linearGradient id="greenGlow" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
            </linearGradient>
          </defs>
          <path d="M0,25 L400,25 M0,50 L400,50 M0,75 L400,75" stroke="#1e293b" strokeWidth="1" strokeDasharray="4 4" />
          <path d="M0,80 L80,88 L160,95 L240,75 L320,90 L400,92" fill="none" stroke="#475569" strokeWidth="2" strokeDasharray="4 4" />
          <path d="M0,80 L80,72 L160,65 L240,55 L320,48 L400,20 L400,100 L0,100 Z" fill="url(#greenGlow)" />
          <path d="M0,80 L80,72 L160,65 L240,55 L320,48 L400,20" fill="none" stroke="#10b981" strokeWidth="3" />
          <circle cx="400" cy="20" r="4" fill="#34d399" className="animate-pulse" />
          <text x="400" y="100" className="text-[8px] fill-slate-500" textAnchor="end">Passive</text>
          <text x="400" y="12" className="text-[8px] fill-emerald-500 font-bold tracking-wide" textAnchor="end">WLDguard</text>
        </svg>

        <div className="absolute inset-0 flex w-full h-full">
          {data.map((point, index) => (
            <div 
              key={point.label}
              className="flex-1 h-full z-10 cursor-pointer"
              onMouseEnter={() => setActivePoint(index)}
              onMouseLeave={() => setActivePoint(null)}
              onTouchStart={() => setActivePoint(index)}
            />
          ))}
        </div>

        {activePoint !== null && (
          <div 
            className="absolute z-20 bg-slate-800 border border-slate-700 p-2.5 rounded-lg shadow-2xl pointer-events-none transition-all duration-75 min-w-[140px] whitespace-nowrap"
            style={{ 
              left: `${(activePoint / 5) * 100}%`, 
              top: '-10px',
              transform: `translateX(${activePoint > 3 ? '-100%' : '0'})`,
              marginLeft: activePoint > 3 ? '-10px' : '10px'
            }}
          >
            <p className="text-[10px] text-slate-400 font-bold mb-1.5 uppercase tracking-wider border-b border-slate-700 pb-1">{data[activePoint].label} 2026</p>
            <div className="flex justify-between items-center mb-1.5 gap-3">
              <span className="text-[11px] text-emerald-400 font-bold">WLDguard</span>
              <span className="text-[11px] text-emerald-400 font-mono tracking-tight">{data[activePoint].alpha} WLD</span>
            </div>
            <div className="flex justify-between items-center gap-3">
              <span className="text-[10px] text-slate-500">Passive</span>
              <span className="text-[10px] text-slate-500 font-mono tracking-tight">{data[activePoint].passive} WLD</span>
            </div>
          </div>
        )}
      </div>
      <p className="text-[10px] text-slate-500 mt-3 text-center">
        Historical backtest simulation — past results do not guarantee future returns.
      </p>
    </div>
  );
};

// Shown inside Private Dashboard after sign-up
type PerfPoint = {
  timestamp: string;
  wldguardPct: number;
  passivePct: number;
  wldguardUsd: number;
  passiveUsd: number;
  usdcReserve: number;
  wldPrice: number;
};

type PerfSummary = {
  wldguardPct: number;
  passivePct: number;
  spreadPct: number;
  latestUsd: number;
  latestUsdcReserve: number;
  latestPrice: number;
};

const LivePerformanceChart = ({
  walletAddress,
  hasActiveVault,
}: {
  walletAddress: string | null;
  hasActiveVault: boolean;
}) => {
  const [scope, setScope] = useState<'protocol' | 'user'>(hasActiveVault ? 'user' : 'protocol');
  const [range, setRange] = useState<'24h' | '7d' | '30d' | 'all'>('7d');
  const [series, setSeries] = useState<PerfPoint[]>([]);
  const [wavesCount, setWavesCount] = useState<number>(0);
  const [summary, setSummary] = useState<PerfSummary>({
    wldguardPct: 0,
    passivePct: 0,
    spreadPct: 0,
    latestUsd: 0,
    latestUsdcReserve: 0,
    latestPrice: 0,
  });
  const [loading, setLoading] = useState(true);
  const [activePoint, setActivePoint] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setActivePoint(null);
      try {
        const qs =
          scope === 'user' && walletAddress
            ? `scope=user&wallet=${encodeURIComponent(walletAddress)}&range=${range}`
            : `scope=protocol&range=${range}`;
        const res = await fetch(`/api/performance?${qs}`, { cache: 'no-store' });
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled) {
          setSeries(Array.isArray(json.series) ? json.series : []);
          setWavesCount(json.wavesCount || 0);
          if (json.summary) setSummary(json.summary);
        }
      } catch (err) {
        console.error('Failed to load live performance:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [scope, range, walletAddress]);

  const width = 400;
  const height = 100;
  const padY = 12;

  const allPcts = series.flatMap((p) => [p.wldguardPct, p.passivePct]);
  const minPct = allPcts.length ? Math.min(...allPcts, 0) : -5;
  const maxPct = allPcts.length ? Math.max(...allPcts, 0) : 5;
  const span = Math.max(maxPct - minPct, 0.5);

  const toX = (i: number) =>
    series.length <= 1 ? width : (i / (series.length - 1)) * width;
  const toY = (pct: number) =>
    height - padY - ((pct - minPct) / span) * (height - padY * 2);

  const wgPath = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(p.wldguardPct).toFixed(1)}`)
    .join(' ');
  const passivePath = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(p.passivePct).toFixed(1)}`)
    .join(' ');
  const areaPath =
    series.length > 1
      ? `${wgPath} L${width},${height} L0,${height} Z`
      : '';

  const formatPct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
  const spreadPositive = summary.spreadPct >= 0;

  return (
    <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl shadow-2xl relative overflow-hidden w-full">
      <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/5 rounded-full blur-2xl -mr-10 -mt-10 pointer-events-none"></div>

      {/* Scope Toggle */}
      <div className="flex items-center justify-between gap-2 mb-4">
        <div className="inline-flex bg-slate-950 border border-slate-800 p-1 rounded-full">
          <button
            onClick={() => setScope('protocol')}
            className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all ${
              scope === 'protocol'
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            All WLDguard
          </button>
          <button
            onClick={() => setScope('user')}
            className={`px-3 py-1 rounded-full text-[11px] font-bold transition-all ${
              scope === 'user'
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            My Vault
          </button>
        </div>

        {/* Range Selector */}
        <div className="inline-flex items-center gap-1">
          {(['24h', '7d', '30d', 'all'] as const).map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold uppercase transition-all ${
                range === r
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Headline KPI */}
      <div className="mb-6">
        <h2 className="text-xs font-semibold text-slate-400 mb-1">
          {scope === 'protocol' ? 'Live Protocol Index (% ROI)' : 'My Vault Performance (% ROI)'}
        </h2>
        <div className="text-2xl font-bold text-white tracking-tight flex items-center gap-2">
          <span className={summary.wldguardPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
            {formatPct(summary.wldguardPct)}
          </span>
          <span className="text-xs font-mono font-semibold text-slate-400">
            (<span className={spreadPositive ? 'text-emerald-400' : 'text-amber-400'}>
              {formatPct(summary.spreadPct)}
            </span> vs Hold)
          </span>
        </div>
        <p className="text-[11px] font-mono text-slate-400 mt-1">
          {scope === 'protocol'
            ? `${wavesCount} on-chain wave${wavesCount === 1 ? '' : 's'} settled`
            : summary.latestUsd > 0
            ? `$${summary.latestUsd.toFixed(2)} USD • $${summary.latestUsdcReserve.toFixed(2)} USDC protected`
            : 'No snapshots recorded yet'}
        </p>
      </div>

      {/* Chart Area */}
      <div className="relative w-full h-24">
        {loading ? (
          <div className="w-full h-full bg-slate-800/40 rounded-xl animate-pulse" />
        ) : series.length < 2 ? (
          <div className="w-full h-full flex items-center justify-center rounded-xl border border-dashed border-slate-800 text-center px-4">
            <p className="text-xs text-slate-400">
              {scope === 'user' && !hasActiveVault
                ? 'Activate your 60/40 vault below to start tracking your live % ROI curve.'
                : 'Live tracking is accumulating hourly snapshots. Check back shortly.'}
            </p>
          </div>
        ) : (
          <>
            <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full overflow-visible absolute inset-0">
              <defs>
                <linearGradient id="liveGreenGlow" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.0" />
                </linearGradient>
              </defs>
              <path d="M0,25 L400,25 M0,50 L400,50 M0,75 L400,75" stroke="#1e293b" strokeWidth="1" strokeDasharray="4 4" />
              <path d={passivePath} fill="none" stroke="#475569" strokeWidth="2" strokeDasharray="4 4" />
              <path d={areaPath} fill="url(#liveGreenGlow)" />
              <path d={wgPath} fill="none" stroke="#10b981" strokeWidth="3" />
              <circle
                cx={toX(series.length - 1)}
                cy={toY(series[series.length - 1].wldguardPct)}
                r="4"
                fill="#34d399"
                className="animate-pulse"
              />
              <text x="400" y={height - 2} className="text-[8px] fill-slate-500" textAnchor="end">Passive</text>
              <text x="400" y="10" className="text-[8px] fill-emerald-500 font-bold tracking-wide" textAnchor="end">WLDguard</text>
            </svg>

            <div className="absolute inset-0 flex w-full h-full">
              {series.map((point, index) => (
                <div
                  key={`${point.timestamp}-${index}`}
                  className="flex-1 h-full z-10 cursor-pointer"
                  onMouseEnter={() => setActivePoint(index)}
                  onMouseLeave={() => setActivePoint(null)}
                  onTouchStart={() => setActivePoint(index)}
                />
              ))}
            </div>

            {activePoint !== null && series[activePoint] && (
              <div
                className="absolute z-20 bg-slate-800 border border-slate-700 p-2.5 rounded-lg shadow-2xl pointer-events-none transition-all duration-75 min-w-[155px] whitespace-nowrap"
                style={{
                  left: `${(activePoint / Math.max(series.length - 1, 1)) * 100}%`,
                  top: '-10px',
                  transform: `translateX(${activePoint > series.length * 0.6 ? '-100%' : '0'})`,
                  marginLeft: activePoint > series.length * 0.6 ? '-10px' : '10px',
                }}
              >
                <p className="text-[10px] text-slate-400 font-bold mb-1.5 uppercase tracking-wider border-b border-slate-700 pb-1">
                  {new Date(series[activePoint].timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} • ${series[activePoint].wldPrice.toFixed(3)}
                </p>
                <div className="flex justify-between items-center mb-1 gap-3">
                  <span className="text-[11px] text-emerald-400 font-bold">WLDguard</span>
                  <span className="text-[11px] text-emerald-400 font-mono">{formatPct(series[activePoint].wldguardPct)}</span>
                </div>
                <div className="flex justify-between items-center gap-3">
                  <span className="text-[10px] text-slate-400">Passive</span>
                  <span className="text-[10px] text-slate-400 font-mono">{formatPct(series[activePoint].passivePct)}</span>
                </div>
                {scope === 'user' && (
                  <div className="flex justify-between items-center gap-3 mt-1 pt-1 border-t border-slate-700/70">
                    <span className="text-[10px] text-slate-400">Value</span>
                    <span className="text-[10px] text-white font-mono">${series[activePoint].wldguardUsd.toFixed(2)}</span>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default function Home() {
  const [isMounted, setIsMounted] = useState(false);
  const [isVerified, setIsVerified] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [hasScrolledTerms, setHasScrolledTerms] = useState(false);
  
  const [isLoading, setIsLoading] = useState(false);
  const [isFetchingBalances, setIsFetchingBalances] = useState(true);
  const [authError, setAuthError] = useState("");
  const [txError, setTxError] = useState("");
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [notifStatus, setNotifStatus] = useState("");
  
  const [intentProposal, setIntentProposal] = useState<any>(null);
  const [activeIntent, setActiveIntent] = useState<any>(null);
  const [liveBand, setLiveBand] = useState<any>(null);
  const [recentReceipt, setRecentReceipt] = useState<any>(null);
  const [successMsg, setSuccessMsg] = useState("");
  const [balances, setBalances] = useState({
    liquid: 0,
    vault: 0,
    vaultUsdc: 0,
    wldPriceUsd: 0,
    total: 0,
    totalUsd: 0,
    totalWldEq: 0
  });
  const [globalStats, setGlobalStats] = useState({ users: 0, wld: 0 });
  const [walletAddress, setWalletAddress] = useState<string | null>(null);

  const syncNotificationState = async () => {
    try {
      if (!MiniKit.isInstalled()) return;
      const mk = MiniKit as any;
      const res = mk?.getPermissions
        ? await mk.getPermissions()
        : await mk?.commandsAsync?.getPermissions?.();
      const data = res?.data || res?.finalPayload;
      if (data?.permissions?.notifications === true) {
        setNotificationsEnabled(true);
        setNotifStatus("");
        if (typeof window !== "undefined") {
          localStorage.setItem("wldguard_notifications", "granted");
        }
      }
    } catch {
      // Ignore if getPermissions is unsupported in older client builds
    }
  };

  const requestNotificationPermission = async (interactive = false): Promise<boolean> => {
    try {
      if (!MiniKit.isInstalled()) {
        if (interactive) setNotifStatus("Open WLDguard inside World App on your phone to enable alerts.");
        return false;
      }
      const mk = MiniKit as any;
      const payload = { permission: Permission.Notifications };
      const permRes = mk?.requestPermission
        ? await mk.requestPermission(payload)
        : await mk?.commandsAsync?.requestPermission?.(payload);

      const permData = permRes?.data || permRes?.finalPayload;
      if (
        permData?.status === "success" ||
        permData?.error_code === "already_granted"
      ) {
        setNotificationsEnabled(true);
        setNotifStatus("");
        if (typeof window !== "undefined") {
          localStorage.setItem("wldguard_notifications", "granted");
        }
        return true;
      }

      if (interactive) {
        const code = permData?.error_code || permData?.status || "unavailable";
        if (code === "already_requested") {
          setNotifStatus("Prompt previously dismissed — tap '•••' in the top-right corner of World App and toggle Notifications ON.");
        } else if (code === "permission_disabled") {
          setNotifStatus("Notifications disabled — enable Notifications in the World Developer Portal & World App '•••' menu.");
        } else {
          setNotifStatus(`World App returned: ${code}. You can toggle Notifications ON in the top-right '•••' menu.`);
        }
      }
    } catch (err: any) {
      if (interactive) {
        setNotifStatus(`Could not open prompt (${err?.message || "unknown"}). Toggle Notifications ON in the top-right '•••' menu.`);
      }
    }
    return false;
  };

  useEffect(() => {
    setIsMounted(true);
    fetch('/api/stats')
      .then(res => res.json())
      .then(data => setGlobalStats({ users: data.totalUsers || 1, wld: data.totalWld || 0 }))
      .catch(console.error);

    if (localStorage.getItem('wldguard_notifications') === 'granted') {
      setNotificationsEnabled(true);
    } else {
      syncNotificationState();
    }

    if (localStorage.getItem('wldguard_session') === 'active') {
      setIsVerified(true);
      const savedAddress = getConnectedAddress();
      if (savedAddress) setWalletAddress(savedAddress);
    }
  }, []);

  useEffect(() => {
    if (isVerified) {
      const loadDashboardData = async () => {
        setIsFetchingBalances(true);
        try {
          await syncNotificationState();
          const address = getConnectedAddress();
          if (address) {
            setWalletAddress(address);
            
            const onChainWei = await fetchOnChainWldWei(address);
            const onChainLiquid = Number(onChainWei) / 1e18;

            let vaultVal = 0;
            let vaultUsdcVal = 0;
            let wldPrice = 0;
            const balanceRes = await fetch(`/api/balances?address=${address}`, { cache: 'no-store' });
            if (balanceRes.ok) {
              const data = await balanceRes.json();
              vaultVal = data.vault || 0;
              vaultUsdcVal = data.vaultUsdc || 0;
              wldPrice = data.wldPriceUsd || 0;
            }

            const totalWld = onChainLiquid + vaultVal;
            const totalUsd =
              wldPrice > 0
                ? totalWld * wldPrice + vaultUsdcVal
                : vaultUsdcVal;
            const totalWldEq =
              wldPrice > 0 ? totalWld + vaultUsdcVal / wldPrice : totalWld;

            setBalances({
              liquid: onChainLiquid,
              vault: vaultVal,
              vaultUsdc: vaultUsdcVal,
              wldPriceUsd: wldPrice,
              total: totalWld,
              totalUsd,
              totalWldEq
            });

            const intentRes = await fetch(`/api/intent/active?address=${address}&timestamp=${Date.now()}`, {
              cache: 'no-store'
            });
            if (intentRes.ok) {
              const intentData = await intentRes.json();
              setActiveIntent(intentData.proposal || null);
              setLiveBand(intentData.liveBand || null);
            }

            const receiptRes = await fetch(`/api/intent/receipt?address=${address}`, { cache: 'no-store' });
            if (receiptRes.ok) {
              const receiptData = await receiptRes.json();
              const receipt = receiptData.receipt || null;
              if (receipt) {
                const receiptKey = receipt.id || receipt.signature || `${receipt.targetPrice}-${receipt.description}`;
                const dismissedKey = localStorage.getItem('wldguard_dismissed_receipt');
                setRecentReceipt(dismissedKey === receiptKey ? null : receipt);
              } else {
                setRecentReceipt(null);
              }
            }
          }
        } catch (error) {
          console.error("Failed to load dashboard data:", error);
        } finally {
          setIsFetchingBalances(false);
        }
      };
      
      loadDashboardData();
    }
  }, [isVerified]);

  const handleVerify = async () => {
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(50);
    setIsLoading(true);
    setAuthError("");
    try {
      if (MiniKit.isInstalled()) {
         const nonce = crypto?.randomUUID?.()?.replace(/-/g, "") || "1234567890abcdef";
         const reqId = crypto?.randomUUID?.() || Date.now().toString(); 
         
         const res: any = await MiniKit.walletAuth({
            nonce: nonce,
            requestId: reqId,
            expirationTime: new Date(new Date().getTime() + 7 * 24 * 60 * 60 * 1000),
            notBefore: new Date(new Date().getTime() - 24 * 60 * 60 * 1000),
            statement: 'Sign in to WLDguard to authorize Intents.'
         });

         const authData = res?.data || res?.finalPayload;
         const address = getConnectedAddress() || authData?.address;
         if ((res?.executedWith === "minikit" || authData?.status === "success") && address) {
            localStorage.setItem('wldguard_address', address);
            setWalletAddress(address);

            await requestNotificationPermission(false);
            
            const dbRes = await fetch('/api/user', {
               method: 'POST',
               headers: { 'Content-Type': 'application/json' },
               body: JSON.stringify({ walletAddress: address, termsAccepted: false })
            });
            const userData = await dbRes.json();
            
            if (userData.user && userData.user.termsAccepted) {
                localStorage.setItem('wldguard_session', 'active');
                setIsVerified(true);
            } else {
                setShowTerms(true);
            }
         } else {
            setAuthError(`Wallet rejected auth (${authData?.error_code || authData?.status || 'cancelled'}).`);
         }
      } else {
         setTimeout(() => { setShowTerms(true); }, 1000);
      }
    } catch (error: any) {
       console.error("Auth error:", error);
       setAuthError(`System Error: ${error.message}`);
    } finally {
       setIsLoading(false);
    }
  };

  const handleAcceptTerms = async () => {
      if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(50);
      setIsLoading(true);
      try {
          const address = getConnectedAddress() || "0xBrowserTestAddress";
          await fetch('/api/user', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ walletAddress: address, termsAccepted: true })
          });
          
          localStorage.setItem('wldguard_session', 'active');
          setShowTerms(false);
          setIsVerified(true);
      } catch (error) {
          console.error("Failed to save terms:", error);
      } finally {
          setIsLoading(false);
      }
  };

  const handleDisconnect = () => {
    localStorage.removeItem('wldguard_session');
    localStorage.removeItem('wldguard_address');
    setIsVerified(false);
    setIntentProposal(null);
    setActiveIntent(null);
    setLiveBand(null);
    setRecentReceipt(null);
    setWalletAddress(null);
  };

  const handleFetchIntent = async () => {
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(50);
    setIsLoading(true);
    setIntentProposal(null);
    setTxError("");

    try {
      const address = getConnectedAddress();
      const res = await fetch(`/api/agent?timestamp=${Date.now()}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          walletAddress: address,
          balances: balances 
        })
      });
      
      const data = await res.json();
      if (res.ok && data.proposal) {
        setIntentProposal(data.proposal);
      }
    } catch (error) {
      console.error("Failed to fetch intent:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignIntent = async () => {
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(50);
    setIsLoading(true);
    setTxError("");
    try {
      if (!MiniKit.isInstalled()) {
        alert("Hardware bridge missing in web simulator. Please use physical phone.");
        setIsLoading(false);
        return;
      }

      const activeAddress = getConnectedAddress();
      if (!activeAddress) {
        setTxError("Wallet address not found. Tap Disconnect and verify again.");
        setIsLoading(false);
        return;
      }

      const onChainWei = await fetchOnChainWldWei(activeAddress);
      const activeWei = (onChainWei * BigInt(60)) / BigInt(100);

      if (activeWei <= BigInt(0)) {
        setTxError(`Insufficient on-chain WLD (${Number(onChainWei) / 1e18} WLD) in ${activeAddress.slice(0, 6)}...${activeAddress.slice(-4)}.`);
        setIsLoading(false);
        return;
      }

      const amountWei = activeWei.toString();

      const approveData = encodeFunctionData({
        abi: PERMIT2_APPROVE_ABI,
        functionName: "approve",
        args: [WLD_TOKEN_ADDRESS, VAULT_ADDRESS, activeWei, 0]
      });

      const depositData = encodeFunctionData({
        abi: VAULT_ABI,
        functionName: "depositWldPermit2",
        args: [activeWei]
      });

      const result: any = await MiniKit.sendTransaction({
        chainId: 480,
        transactions: [
          {
            to: PERMIT2_ADDRESS,
            data: approveData
          },
          {
            to: VAULT_ADDRESS,
            data: depositData
          }
        ]
      });

      const txData = result?.finalPayload || result?.data;
      if (txData?.status === "success") {
        const txProof = txData.transaction_id || txData.userOpHash || "onchain_vault_deposit";
        
        const intentSaveRes = await fetch('/api/intent', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                walletAddress: activeAddress,
                intentData: intentProposal,
                signature: txProof,
                amountWei: amountWei
            })
        });

        if (!intentSaveRes.ok) {
          const errDetail = await intentSaveRes.text();
          console.error("Failed to persist active intent in DB:", errDetail);
          setTxError("Deposit succeeded on-chain, but vault sync failed. Refresh the app to sync.");
        }

        await requestNotificationPermission(false);

        const depositedWld = Number(activeWei) / 1e18;
        const retainedWld = Number(onChainWei - activeWei) / 1e18;
        setActiveIntent(intentProposal);
        setBalances(prev => ({
          ...prev,
          liquid: retainedWld,
          vault: prev.vault + depositedWld,
          total: retainedWld + prev.vault + depositedWld
        }));
        setSuccessMsg(`Success! ${depositedWld.toFixed(4)} WLD (60%) deposited into your non-custodial vault while ${retainedWld.toFixed(4)} WLD (40%) stays in your wallet.`);
        setIntentProposal(null);
      } else {
        setTxError(`Rejected (${txData?.error_code || txData?.status || result?.executedWith || 'unknown'}) | Vault: ${VAULT_ADDRESS.slice(0, 6)}...${VAULT_ADDRESS.slice(-4)} | Amt: ${(Number(activeWei) / 1e18).toFixed(4)} WLD`);
      }
    } catch (error: any) {
      console.error("Vault deposit error:", error);
      setTxError(`Transaction error: ${error.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handleWithdrawVault = async () => {
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(50);
    setIsLoading(true);
    setTxError("");
    try {
      if (!MiniKit.isInstalled() || !VAULT_ADDRESS) return;

      const withdrawData = encodeFunctionData({
        abi: VAULT_ABI,
        functionName: "withdrawAll",
        args: []
      });

      const result: any = await MiniKit.sendTransaction({
        chainId: 480,
        transactions: [
          {
            to: VAULT_ADDRESS,
            data: withdrawData
          }
        ]
      });

      const txData = result?.finalPayload || result?.data;
      if (txData?.status === "success") {
        const activeAddress = getConnectedAddress();
        const txProof = txData.transaction_id || txData.userOpHash || "";

        if (activeAddress) {
          const dbRes = await fetch('/api/intent/withdraw', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              walletAddress: activeAddress,
              txHash: txProof
            })
          });

          if (!dbRes.ok) {
            console.error("Failed to mark intent WITHDRAWN in DB:", await dbRes.text());
          }
        }

        setActiveIntent(null);
        setBalances(prev => {
          const newLiquid = prev.liquid + prev.vault;
          const newTotal = newLiquid;
          const newTotalUsd = prev.wldPriceUsd > 0 ? newTotal * prev.wldPriceUsd : 0;
          return {
            ...prev,
            liquid: newLiquid,
            vault: 0,
            vaultUsdc: 0,
            total: newTotal,
            totalUsd: newTotalUsd,
            totalWldEq: newTotal
          };
        });
        setSuccessMsg("Withdrawn! 100% of your active vault WLD and USDC has been returned to your World App wallet.");
      } else {
        setTxError(`Withdrawal not completed (${txData?.error_code || txData?.status || 'rejected'}).`);
      }
    } catch (error: any) {
      setTxError(`Withdrawal error: ${error.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const isVaultInUsdc = balances.vaultUsdc > 0.01 && balances.vault < 0.0001;
  const hasActiveVault = Boolean(activeIntent) || balances.vault > 0.0001 || isVaultInUsdc;

  const formatTargetFallback = (target?: string) => {
    if (!target) return 'Syncing...';
    return target.startsWith('~') ? target : `~${target}`;
  };

  const formattedUpperBand = liveBand?.upperBand != null
    ? `~$${Number(liveBand.upperBand).toFixed(3)}`
    : formatTargetFallback(activeIntent?.targetPrice);

  const formattedLowerBand = liveBand?.lowerBand != null
    ? `~$${Number(liveBand.lowerBand).toFixed(3)}`
    : formatTargetFallback(activeIntent?.targetPrice);

  if (!isMounted) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-slate-950">
        <div style={{ width: '32px', height: '32px', border: '4px solid #3b82f6', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
      </div>
    );
  }

  return (
    <main className="flex min-h-screen flex-col items-center bg-slate-950 text-white font-sans p-4">
      
      {/* Global Header */}
      <div className="w-full max-w-md mx-auto pt-2 pb-4 flex justify-between items-center">
        <div className="flex flex-col">
          <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <TrendingUp size={22} className="text-emerald-400" />
            WLDguard
          </h1>
          <span className="text-[9px] text-slate-400 font-bold tracking-widest uppercase mt-1">Protect. Earn. Compound.</span>
        </div>
        {isVerified && (
          <div className="flex flex-col items-end">
            <span className="text-[10px] text-slate-500 font-mono mb-2">
              {walletAddress ? `${walletAddress.slice(0,6)}...${walletAddress.slice(-4)}` : 'Connected'}
            </span>
            <button 
              onClick={handleDisconnect}
              className="text-xs text-slate-500 hover:text-white transition-colors border border-slate-800 px-3 py-1 rounded-full"
            >
              Disconnect
            </button>
          </div>
        )}
      </div>

      <div className="w-full max-w-md">
        
        {/* STATE 1: THE STOREFRONT */}
        {!showTerms && !isVerified && (
          <div className="animate-in fade-in duration-500 flex flex-col items-center">
            <div className="w-full">
              <AlphaChart />
            </div>
            
            <div className="text-center mb-6 mt-4">
              <h1 className="text-4xl md:text-5xl font-extrabold mb-3 leading-tight tracking-tighter text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-cyan-400">
                Protect. Earn.<br/>Compound WLD.
              </h1>
              <p className="text-slate-400 leading-snug text-sm max-w-[320px] mx-auto">
                Your intelligent assistant dedicated to compounding Worldcoin. Real-time, non-custodial WLD signals powered by quant math.
              </p>
            </div>

            <div className="w-full bg-slate-900 border border-slate-800 p-4 rounded-3xl mb-5 shadow-xl">
              <h3 className="text-[10px] text-slate-500 font-bold tracking-widest uppercase mb-3 text-center">Global Network Analytics</h3>
              <div className="flex justify-between items-center px-1">
                <div className="flex-1 text-center">
                  <p className="text-[10px] text-slate-400 mb-1 font-medium">Total Protected</p>
                  <p className="text-white font-mono font-bold text-sm">{globalStats.wld.toLocaleString()} WLD</p>
                </div>
                <div className="w-px h-6 bg-slate-800"></div>
                <div className="flex-1 text-center">
                  <p className="text-[10px] text-slate-400 mb-1 font-medium">Active Humans</p>
                  <p className="text-white font-mono font-bold text-sm">{globalStats.users.toLocaleString()}</p>
                </div>
                <div className="w-px h-6 bg-slate-800"></div>
                <div className="flex-1 text-center">
                  <p className="text-[10px] text-slate-400 mb-1 font-medium">Target Yield</p>
                  <p className="text-emerald-400 font-mono font-bold text-sm">12.88% APY</p>
                </div>
              </div>
            </div>

            <button 
              onClick={handleVerify}
              disabled={isLoading}
              className="w-full bg-white hover:bg-gray-200 text-black font-extrabold py-3.5 rounded-2xl transition-all shadow-lg active:scale-95 text-lg tracking-tight"
            >
              {isLoading ? 'Verifying...' : 'Verify with World ID'}
            </button>
            {authError && (
              <p className="text-center text-xs text-red-400 mt-3 bg-red-950/50 p-2 rounded-lg border border-red-900/50">
                {authError}
              </p>
            )}
            <p className="text-center text-[11px] text-slate-500 mt-3 font-medium tracking-wide">
              Zero Gas Fees. 100% Non-Custodial.
            </p>
          </div>
        )}

        {/* STATE 2: TERMS OF SERVICE */}
        {showTerms && !isVerified && (
           <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="bg-slate-900 border border-slate-700 w-full max-w-md rounded-3xl p-6 shadow-2xl animate-in zoom-in-95 duration-300">
                 <h2 className="text-xl font-bold text-white mb-2">Terms of Service</h2>
                 <p className="text-sm text-slate-400 mb-4">Please review before continuing.</p>
                 
                 <div 
                    className="bg-black/50 border border-slate-800 rounded-xl p-4 h-64 overflow-y-auto mb-6 text-sm text-slate-300 space-y-4"
                    onScroll={(e) => {
                       const target = e.target as HTMLElement;
                       if (target.scrollHeight - target.scrollTop <= target.clientHeight + 20) {
                          setHasScrolledTerms(true);
                       }
                    }}
                 >
                    <p className="font-bold text-white">1. Nature of the Software</p>
                    <p>WLDguard Software LLC provides a non-custodial software interface and automated relayer tool for World Chain. WLDguard Software LLC does not take custody of your funds, act as a broker, dealer, or fiduciary, or exercise discretionary control over your assets. You retain sole ownership and the right to withdraw tokens allocated to your WLDguard Software LLC Vault position at any time.</p>
                    
                    <p className="font-bold text-white mt-4">2. Non-Discretionary Automated Cycle (Standing Instruction)</p>
                    <p>When you activate the 60/40 Vault, you submit a single, user-initiated standing instruction authorizing WLDguard Software LLC’s automated relayer software to execute a continuous, two-way swap cycle on your active 60% tranche—rotating WLD to USDC when the live price exceeds the upper volatility band and rotating USDC back to WLD when it drops below the lower volatility band. Execution is governed strictly by impersonal, mathematically derived quantitative signals based on rolling market volatility and subject to an on-chain slippage cap. This cycle repeats automatically until you withdraw. Neither WLDguard Software LLC nor any individual uses discretion to choose trade timing, prices, or assets.</p>

                    <p className="font-bold text-white mt-4">3. No Financial Advice &amp; Fees</p>
                    <p>WLDguard Software LLC provides impersonal, mathematically derived quantitative signals based on rolling market volatility and software automation. WLDguard Software LLC does not provide financial, investment, legal, or tax advice. Each automated swap executed through the vault routes a 0.10% (10 bps) software fee to the WLDguard Software LLC treasury address.</p>
                    
                    <p className="font-bold text-white mt-4">4. Assumption of Risk &amp; Limitation of Liability</p>
                    <p>Digital assets are highly volatile, and automated swaps may result in unfavorable execution prices, slippage, missed volatility bands, or financial loss compared to holding WLD passively. By interacting with the smart contract and routing swaps through decentralized exchanges (DEXs) and third-party liquidity aggregators, you acknowledge smart contract, oracle, network, and liquidity risks. To the fullest extent permitted by law, WLDguard Software LLC is not liable for any financial losses or missed executions.</p>
                    
                    <p className="text-xs text-slate-500 italic mt-6">*Scroll to the bottom to accept.</p>
                 </div>
             
                 <button 
                   onClick={handleAcceptTerms}
                   disabled={isLoading || !hasScrolledTerms}
                   className={`w-full font-extrabold py-3.5 rounded-2xl transition-all shadow-lg text-lg tracking-tight ${
                     hasScrolledTerms 
                       ? 'bg-emerald-500 hover:bg-emerald-400 text-white active:scale-95' 
                       : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                   }`}
                 >
                   {isLoading ? 'Accepting...' : 'I Accept'}
                 </button>
              </div>
           </div>
        )}

        {/* STATE 3: THE PRIVATE DASHBOARD */}
        {isVerified && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-5">
            
            <LivePerformanceChart
              walletAddress={walletAddress}
              hasActiveVault={hasActiveVault}
            />

            <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl shadow-2xl">
              <div className="flex justify-between items-center mb-2">
                <h2 className="text-sm font-semibold text-slate-400">Total Net Worth</h2>
                {isVaultInUsdc && (
                  <span className="text-[10px] font-mono bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                    40/60 USDC Protected
                  </span>
                )}
              </div>
              
              {isFetchingBalances ? (
                <div className="h-10 w-48 bg-slate-800 rounded animate-pulse mb-6"></div>
              ) : isVaultInUsdc ? (
                <div className="mb-6">
                  <div className="text-4xl font-mono font-bold text-white tracking-tight">
                    ${balances.totalUsd.toFixed(2)} USD
                  </div>
                  {balances.wldPriceUsd > 0 && (
                    <div className="text-xs font-mono text-slate-400 mt-1">
                      {balances.totalWldEq.toFixed(4)} WLD purchasing power @ ${balances.wldPriceUsd.toFixed(3)}
                    </div>
                  )}
                </div>
              ) : (
                <div className="mb-6">
                  <div className="text-4xl font-mono font-bold text-white tracking-tight">
                    {balances.total.toFixed(6)} WLD
                  </div>
                  {balances.totalUsd > 0 && (
                    <div className="text-xs font-mono text-slate-400 mt-1">
                      ~${balances.totalUsd.toFixed(2)} USD
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-3 pt-4 border-t border-slate-800">
                <div className="flex justify-between items-center text-sm">
                  <span className="flex items-center gap-2 text-slate-300">
                    <span className="w-2 h-2 rounded-full bg-blue-500"></span> World Wallet (40%)
                  </span>
                  <span className="font-mono text-slate-200">
                    {isFetchingBalances ? '...' : `${balances.liquid.toFixed(6)} WLD`}
                  </span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="flex items-center gap-2 text-emerald-400 font-medium">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span> Active Vault (60%)
                  </span>
                  <span className="font-mono text-emerald-400">
                    {isFetchingBalances
                      ? '...'
                      : isVaultInUsdc
                      ? `${balances.vaultUsdc.toFixed(4)} USDC`
                      : `${balances.vault.toFixed(6)} WLD`}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl shadow-2xl relative overflow-hidden">
              {txError && (
                <p className="text-center text-xs text-red-400 mb-4 bg-red-950/50 p-2.5 rounded-xl border border-red-900/50">
                  {txError}
                </p>
              )}

              {successMsg ? (
                <div className="text-center py-6 animate-in zoom-in duration-300">
                  <div className="w-16 h-16 bg-emerald-500/20 text-emerald-400 rounded-full flex items-center justify-center mx-auto mb-4 text-3xl border border-emerald-500/30">✓</div>
                  <h3 className="text-lg font-bold text-emerald-400 mb-2">Vault Active</h3>
                  <p className="text-sm text-slate-300 mb-6">{successMsg}</p>
                  <button 
                    onClick={() => setSuccessMsg("")}
                    className="w-full bg-slate-800 hover:bg-slate-700 text-white font-bold py-3 rounded-xl transition-all"
                  >
                    Done
                  </button>
                </div>
              ) : recentReceipt ? (
                <div className="relative z-10 animate-in slide-in-from-bottom-4 text-center py-2">
                  <div className="w-16 h-16 bg-blue-500/20 text-blue-400 rounded-full flex items-center justify-center mx-auto mb-4 border border-blue-500/30 shadow-[0_0_15px_rgba(59,130,246,0.5)]">
                    <History size={32} />
                  </div>
                  <h3 className="text-xl font-bold text-white mb-2">Trade Executed!</h3>
                  <p className="text-sm text-slate-300 mb-6 font-medium">
                    While you were away, WLDguard successfully caught a volatility spike and executed your intent.
                  </p>
                  
                  <div className="bg-black/50 border border-slate-700 p-4 rounded-2xl mb-6 text-left shadow-inner">
                    <div className="flex justify-between items-center mb-2">
                       <span className="text-[10px] text-slate-500 uppercase tracking-wider">Execution Price</span>
                       <span className="text-xs bg-emerald-500/20 text-emerald-400 px-2 py-1 rounded font-mono border border-emerald-500/20">Success</span>
                    </div>
                    <span className="text-3xl font-mono font-bold text-emerald-400 block mb-3">{recentReceipt.targetPrice}</span>
                    <p className="text-xs text-slate-400 leading-relaxed font-mono">
                      {recentReceipt.description}
                    </p>
                  </div>

                  <button 
                    onClick={() => {
                      if (recentReceipt) {
                        const receiptKey =
                          recentReceipt.id ||
                          recentReceipt.signature ||
                          `${recentReceipt.targetPrice}-${recentReceipt.description}`;
                        localStorage.setItem('wldguard_dismissed_receipt', receiptKey);
                      }
                      setRecentReceipt(null);
                    }}
                    className="w-full bg-slate-800 hover:bg-slate-700 text-white font-bold py-3 rounded-xl transition-all shadow-lg active:scale-95"
                  >
                    Awesome!
                  </button>
                </div>
              ) : hasActiveVault ? (
                <div className="relative z-10 animate-in slide-in-from-bottom-4">
                  <div className="bg-emerald-950/20 border border-emerald-500/30 p-5 rounded-2xl mb-4 shadow-inner">
                    <div className="flex justify-between items-center mb-4 border-b border-emerald-900/50 pb-3">
                      <span className="text-xs font-bold text-emerald-400 uppercase tracking-widest flex items-center gap-2">
                        <Radar size={16} className="animate-pulse" />
                        Active Monitoring
                      </span>
                      <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-1 rounded font-mono">
                        60/40 Live
                      </span>
                    </div>
                    
                    <div className="mb-4">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold">
                          Adaptive Volatility Band
                        </span>
                        <span className="text-[10px] font-mono bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                          Live Band
                        </span>
                      </div>
                      <span className="text-3xl font-mono font-bold text-white block">
                        {isVaultInUsdc ? formattedLowerBand : formattedUpperBand}
                      </span>
                      <span className="text-[11px] text-slate-400 block mt-1">
                        {isVaultInUsdc
                          ? '20-hr lower buyback floor • Auto-adjusts with market swings'
                          : '20-hr upper volatility ceiling • Auto-adjusts with market swings'}
                      </span>
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed font-medium">
                      {isVaultInUsdc
                        ? 'Your 60% active tranche is protected in USDC while your 40% core spot stays in World Wallet. Sit tight—WLDguard is monitoring for the next re-entry signal.'
                        : 'Sit tight—WLDguard is actively scanning World Chain 24/7. Your 60% active tranche will automatically swap to USDC when WLD breaks above the live band, while 40% stays in World Wallet.'}
                    </p>
                  </div>

                  {!notificationsEnabled && (
                    <div className="mb-2.5">
                      <button
                        onClick={() => requestNotificationPermission(true)}
                        className="w-full bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-xs font-semibold py-2.5 rounded-xl transition-all border border-emerald-500/30 flex items-center justify-center gap-2"
                      >
                        <Bell size={14} />
                        Enable Lock-Screen Trade Alerts
                      </button>
                      {notifStatus && (
                        <p className="text-[11px] text-amber-300/90 mt-1.5 px-1 leading-snug">
                          {notifStatus}
                        </p>
                      )}
                    </div>
                  )}

                  <button 
                    onClick={handleWithdrawVault}
                    disabled={isLoading}
                    className="w-full bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold py-2.5 rounded-xl transition-all border border-slate-700"
                  >
                    {isLoading ? 'Withdrawing...' : 'Withdraw Active Vault Funds to Wallet'}
                  </button>
                </div>
              ) : !intentProposal ? (
                <div className="relative z-10">
                  <h2 className="text-xl font-semibold mb-4 text-slate-100">Set Next Target</h2>
                  <p className="text-sm text-slate-400 mb-5">Allocate 60% of your WLD to automated volatility execution while keeping 40% in spot WLD.</p>
                  <button 
                    onClick={handleFetchIntent}
                    disabled={isLoading || isFetchingBalances}
                    className="w-full bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 py-4 rounded-xl font-bold transition-all shadow-lg shadow-blue-600/20 active:scale-95 flex items-center justify-center gap-2"
                  >
                    {isLoading && <Loader2 size={18} className="animate-spin" />}
                    {isLoading ? 'Forecasting Market Bounds...' : 'Generate New Intent Target'}
                  </button>
                </div>
              ) : (
                <div className="relative z-10 animate-in slide-in-from-bottom-4">
                  <div className="bg-black/40 p-5 rounded-2xl border border-blue-500/30 mb-6">
                    <div className="flex justify-between items-center mb-4 border-b border-slate-800 pb-3">
                      <span className="text-xs font-bold text-blue-400 uppercase tracking-widest">Proposed 60/40 Intent</span>
                      <span className="text-xs bg-slate-800 text-slate-300 px-2 py-1 rounded font-mono">
                        Non-Custodial
                      </span>
                    </div>
                    
                    <div className="mb-4">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold">
                          Adaptive Volatility Band
                        </span>
                        <span className="text-[10px] font-mono bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                          Live Band
                        </span>
                      </div>
                      <span className="text-2xl font-mono font-bold text-emerald-400 block">
                        {intentProposal.targetPrice}
                      </span>
                      <span className="text-[11px] text-slate-400 block mt-1">
                        20-hr upper volatility ceiling • Auto-adjusts with market swings
                      </span>
                    </div>

                    <p className="text-sm text-slate-300 leading-relaxed font-medium mb-4">
                      {intentProposal.description}
                    </p>
                    
                    <div className="bg-slate-800/50 p-3 rounded-xl">
                       <span className="text-[10px] text-slate-400 uppercase tracking-wider block mb-1">Allocation Split</span>
                       <span className="text-xs font-mono text-emerald-400">
                         Active Vault: {(balances.liquid * 0.60).toFixed(4)} WLD (60%) • World Wallet: {(balances.liquid * 0.40).toFixed(4)} WLD (40%)
                       </span>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400 leading-snug mb-3 px-1">
                    By activating, you authorize a <strong className="text-slate-200">continuous, automated two-way cycle</strong> (sell WLD to USDC above the upper volatility band; re-buy WLD below the lower band) on your 60% vault tranche using impersonal, mathematically derived signals until you withdraw. Not financial advice • Non-custodial • 0.10% swap fee.
                  </p>
                  
                  <button 
                    onClick={handleSignIntent}
                    disabled={isLoading}
                    className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-800 py-4 rounded-xl font-bold transition-all shadow-lg active:scale-95 text-lg flex items-center justify-center gap-2"
                  >
                     {isLoading && <Loader2 size={18} className="animate-spin" />}
                     {isLoading ? 'Confirming in World App...' : 'Activate 60/40 Vault'}
                  </button>
                  <button 
                    onClick={() => setIntentProposal(null)}
                    disabled={isLoading}
                    className="w-full mt-3 text-slate-400 text-sm font-semibold py-2"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
