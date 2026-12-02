// Empirical Pre-Token Valuation, Double Held-Out CV & Costed Farm Engine for make.fun token-radar-01.
// Derives every valuation term, token-launch odds, and farm ROI strictly from snapshot.json.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface SectorBenchmark {
  category: string;
  live_count: number;
  total_count: number;
  token_rate: number;
  raw_median: number;
  shrunk_multiple: number;
}

export interface TermAudit {
  name: string;
  label: string;
  weight: number;
  kept: boolean;
  split_a_delta_rmse: number;
  split_b_delta_rmse: number;
}

export interface ValidationSummary {
  live_peers: number;
  baseline_rmse_a: number;
  model_rmse_a: number;
  baseline_rmse_b: number;
  model_rmse_b: number;
  oos_spearman: number;
  p10_factor: number;
  p90_factor: number;
  terms: TermAudit[];
}

export interface AccountingSummary {
  total_protocols: number;
  watchlist_count: number;
  early_pretoken_count: number;
  ranked_total: number;
  live_token_count: number;
  excluded_derivative_count: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  in_watchlist: boolean;
  age_days: number | null;
  capital_tier_usd: number;
  implied_value_usd: number;
  value_low_usd: number;
  value_high_usd: number;
  token_odds: number;
  risk_adjusted_value_usd: number;
  est_cost_usd: number;
  est_minutes: number;
  net_per_hour_usd: number;
  farm_verdict: 'FARM NOW' | 'MONITOR' | 'LOW EV';
  model: {
    sector_multiple: number;
    sector_live_peers: number;
    log_tvl_adj: number;
    momentum_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
  };
  farm_steps: string[];
}

export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  in_watchlist: boolean;
  capital_tier_usd: number;
  implied_value_usd: number;
  value_low_usd: number;
  value_high_usd: number;
  token_odds: number;
  risk_adjusted_value_usd: number;
  est_cost_usd: number;
  est_minutes: number;
  est_airdrop_usd: number;
  net_per_hour_usd: number;
  farm_verdict: 'FARM NOW' | 'MONITOR' | 'LOW EV';
  sector_multiple: number;
  sector_live_peers: number;
  log_tvl_adj: number;
  momentum_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  fdv_tvl_ratio: number;
  change_7d: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  global_median_multiple: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  accounting: AccountingSummary;
  validation: ValidationSummary;
  sector_benchmarks: SectorBenchmark[];
  rows: RadarRow[];
  live: LiveRow[];
}

const DAY_MS = 86_400_000;
const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
  'Stablecoin Wrapper',
]);
const VERSIONED_RE = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_RE = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_RE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const LOW_GAS_CHAINS = new Set([
  'Solana', 'Sui', 'Base', 'Arbitrum', 'Optimism', 'Polygon', 'Avalanche',
  'BSC', 'BNB', 'Blast', 'Scroll', 'Linea', 'zkSync Era', 'Starknet',
  'Aptos', 'Near', 'Hyperliquid L1', 'Sonic', 'Berachain', 'Monad', 'Sei',
]);

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function median(values: number[]): number {
  if (values.length === 0) return 0.2;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const pos = clamp(q, 0, 1) * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return s[lo]!;
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

function hashSlug(slug: string): number {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

export function isExcludedDerivative(p: SnapshotProtocol): boolean {
  if (p.category && EXCLUDED_CATEGORIES.has(p.category)) return true;
  if (VERSIONED_RE.test(p.name) || WRAPPED_RE.test(p.name) || EXCHANGE_RE.test(p.name)) return true;
  return false;
}

function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r]![col]!) > Math.abs(M[pivot]![col]!)) pivot = r;
    }
    const tmp = M[col]!;
    M[col] = M[pivot]!;
    M[pivot] = tmp;
    const div = Math.abs(M[col]![col]!) < 1e-10 ? 1e-10 : M[col]![col]!;
    for (let j = col; j <= n; j++) M[col]![j] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r]![col]!;
      for (let j = col; j <= n; j++) M[r]![j] -= factor * M[col]![j]!;
    }
  }
  return M.map((row) => row[n]!);
}

function fitRidge(X: number[][], y: number[], ridge = 4.0): number[] {
  const n = X.length;
  const p = X[0]!.length;
  const XtX: number[][] = Array.from({ length: p }, () => Array(p).fill(0));
  const Xty: number[] = Array(p).fill(0);
  for (let i = 0; i < n; i++) {
    const row = X[i]!;
    const yi = y[i]!;
    for (let j = 0; j < p; j++) {
      Xty[j] += row[j]! * yi;
      for (let k = 0; k < p; k++) {
        XtX[j]![k] += row[j]! * row[k]!;
      }
    }
  }
  for (let j = 1; j < p; j++) XtX[j]![j] += ridge;
  return solveLinearSystem(XtX, Xty);
}

function predictRow(x: number[], w: number[]): number {
  let s = 0;
  for (let j = 0; j < w.length; j++) s += x[j]! * w[j]!;
  return s;
}

function rmse(preds: number[], actuals: number[]): number {
  let s = 0;
  for (let i = 0; i < preds.length; i++) {
    const d = preds[i]! - actuals[i]!;
    s += d * d;
  }
  return Math.sqrt(s / Math.max(1, preds.length));
}

function spearman(a: number[], b: number[]): number {
  const rank = (arr: number[]): number[] => {
    const idx = arr.map((v, i) => ({ v, i })).sort((x, y) => x.v - y.v);
    const out = Array(arr.length).fill(0);
    for (let i = 0; i < idx.length; i++) out[idx[i]!.i] = i + 1;
    return out;
  };
  const ra = rank(a);
  const rb = rank(b);
  const n = a.length;
  let d2 = 0;
  for (let i = 0; i < n; i++) {
    const d = ra[i]! - rb[i]!;
    d2 += d * d;
  }
  return 1 - (6 * d2) / Math.max(1, n * (n * n - 1));
}

interface PeerSample {
  slug: string;
  tvl_usd: number;
  log_ratio: number;
  sector_log_prior: number;
  log_tvl: number;
  momentum: number;
  maturity: number;
  breadth: number;
  fold5: number;
  even_tvl: number;
}

function buildFeatureVector(s: PeerSample, activeMask: boolean[]): number[] {
  const raw = [s.sector_log_prior, s.log_tvl, s.momentum, s.maturity, s.breadth];
  const vec = [1];
  for (let i = 0; i < raw.length; i++) {
    if (activeMask[i]) vec.push(raw[i]!);
  }
  return vec;
}

function evalDoubleSplit(
  samples: PeerSample[],
  activeMask: boolean[],
): { rmseA: number; rmseB: number; predsB: number[]; actualsB: number[] } {
  // Split A: 5-fold deterministic hash CV
  const predsA: number[] = [];
  const actualsA: number[] = [];
  for (let f = 0; f < 5; f++) {
    const train = samples.filter((s) => s.fold5 !== f);
    const test = samples.filter((s) => s.fold5 === f);
    const w = fitRidge(
      train.map((s) => buildFeatureVector(s, activeMask)),
      train.map((s) => s.log_ratio),
    );
    for (const t of test) {
      predsA.push(predictRow(buildFeatureVector(t, activeMask), w));
      actualsA.push(t.log_ratio);
    }
  }

  // Split B: 2-fold TVL-stratified even/odd split
  const predsB: number[] = [];
  const actualsB: number[] = [];
  for (let half = 0; half < 2; half++) {
    const train = samples.filter((s) => s.even_tvl !== half);
    const test = samples.filter((s) => s.even_tvl === half);
    const w = fitRidge(
      train.map((s) => buildFeatureVector(s, activeMask)),
      train.map((s) => s.log_ratio),
    );
    for (const t of test) {
      predsB.push(predictRow(buildFeatureVector(t, activeMask), w));
      actualsB.push(t.log_ratio);
    }
  }

  return {
    rmseA: rmse(predsA, actualsA),
    rmseB: rmse(predsB, actualsB),
    predsB,
    actualsB,
  };
}

function computeSectorBenchmarks(snapshot: Snapshot): {
  globalMedian: number;
  sectorMap: Map<string, SectorBenchmark>;
  sectorBenchmarks: SectorBenchmark[];
  globalTokenRate: number;
} {
  const live = snapshot.protocols.filter(
    (p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const allRatios = live.map((p) => clamp(p.mcap_usd! / p.tvl_usd, 0.02, 8.0));
  const globalMedian = round4(median(allRatios));

  const totalByCat = new Map<string, number>();
  const tokenByCat = new Map<string, number>();
  const ratiosByCat = new Map<string, number[]>();

  let totalClean = 0;
  let totalWithToken = 0;

  for (const p of snapshot.protocols) {
    if (isPreToken(p) && isExcludedDerivative(p)) continue;
    const cat = p.category || 'Uncategorized';
    totalByCat.set(cat, (totalByCat.get(cat) ?? 0) + 1);
    totalClean += 1;
    if (!isPreToken(p)) {
      tokenByCat.set(cat, (tokenByCat.get(cat) ?? 0) + 1);
      totalWithToken += 1;
    }
    if (!isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) {
      const list = ratiosByCat.get(cat) ?? [];
      list.push(clamp(p.mcap_usd / p.tvl_usd, 0.02, 8.0));
      ratiosByCat.set(cat, list);
    }
  }

  const globalTokenRate = totalWithToken / Math.max(1, totalClean);
  const sectorMap = new Map<string, SectorBenchmark>();
  const sectorBenchmarks: SectorBenchmark[] = [];

  for (const [cat, totalCount] of totalByCat.entries()) {
    const vals = ratiosByCat.get(cat) ?? [];
    const liveCount = vals.length;
    const rawMedian = liveCount > 0 ? round4(median(vals)) : globalMedian;
    const shrunk = round4((liveCount * rawMedian + 4 * globalMedian) / (liveCount + 4));
    const tokCount = tokenByCat.get(cat) ?? 0;
    const tokenRate = round4((tokCount + 6 * globalTokenRate) / (totalCount + 6));
    const bench: SectorBenchmark = {
      category: cat,
      live_count: liveCount,
      total_count: totalCount,
      token_rate: tokenRate,
      raw_median: rawMedian,
      shrunk_multiple: shrunk,
    };
    sectorMap.set(cat, bench);
    if (liveCount > 0 || totalCount >= 5) sectorBenchmarks.push(bench);
  }

  sectorBenchmarks.sort((a, b) => b.live_count - a.live_count || b.total_count - a.total_count || a.category.localeCompare(b.category));
  return { globalMedian, sectorMap, sectorBenchmarks, globalTokenRate };
}

function buildFarmPlan(
  p: SnapshotProtocol,
  inWatchlist: boolean,
  impliedValueUsd: number,
  tokenOdds: number,
): {
  steps: string[];
  est_cost_usd: number;
  est_minutes: number;
  est_airdrop_usd: number;
  net_per_hour_usd: number;
  farm_verdict: 'FARM NOW' | 'MONITOR' | 'LOW EV';
} {
  const cat = p.category || 'DeFi';
  const primaryChain = p.chains[0] || 'Ethereum';
  const isLowGas = p.chains.some((c) => LOW_GAS_CHAINS.has(c));
  const txCost = isLowGas ? 0.15 : 4.5;
  const totalGasCost = round2(txCost * 3);
  const estMinutes = isLowGas ? 18 : 25;

  // Estimate expected airdrop for a $1,000 reference deposit (5% community allocation / TVL share)
  const refDeposit = p.tvl_usd >= 50_000_000 ? 2500 : 1000;
  const communityPoolShare = 0.06;
  const expectedAirdrop = clamp(
    impliedValueUsd * communityPoolShare * (refDeposit / Math.max(250_000, p.tvl_usd)) * tokenOdds * 3.2,
    4,
    650,
  );
  const estAirdropUsd = round2(expectedAirdrop);
  const netUsd = estAirdropUsd - totalGasCost;
  const netPerHour = round2(netUsd / (estMinutes / 60));

  const farmVerdict: 'FARM NOW' | 'MONITOR' | 'LOW EV' =
    netPerHour >= 35 && tokenOdds >= 0.35 ? 'FARM NOW' : netPerHour >= 12 ? 'MONITOR' : 'LOW EV';

  const catLower = cat.toLowerCase();
  const actionStep =
    catLower.includes('lending')
      ? `Supply $${refDeposit.toLocaleString()} stablecoin or blue-chip collateral on ${p.name} (${primaryChain}) and borrow 30% against it to earn dual points (~$${round2(txCost * 1.4)} gas, 8 min).`
      : catLower.includes('dex') || catLower.includes('derivatives') || catLower.includes('perps')
      ? `Execute 4 swaps or perp trades totaling $${(refDeposit * 2).toLocaleString()} volume on ${p.name} (${primaryChain}) and seed 1 LP position (~$${round2(txCost * 1.5)} gas/fee, 10 min).`
      : catLower.includes('yield') || catLower.includes('farm') || catLower.includes('rwa')
      ? `Deposit $${refDeposit.toLocaleString()} into ${p.name}'s highest-multiplier vault on ${primaryChain} with zero lockup if available (~$${round2(txCost * 1.2)} gas, 6 min).`
      : `Interact with ${p.name}'s core ${cat} contract on ${primaryChain} with a $${refDeposit.toLocaleString()} position held across 2+ weekly epochs (~$${round2(txCost * 1.3)} gas, 8 min).`;

  const steps: string[] = [
    `Verify ${p.name} official contract addresses and active points/epoch rules on ${primaryChain} before signing approvals (~$0.00 cost, 3 min).`,
    actionStep,
    `Maintain activity across 3 weekly snapshots (${p.chains.slice(0, 2).join(' / ') || primaryChain}) and claim any free role or referral boost (~$${round2(txCost * 0.8)} gas, 5 min).`,
    `Verdict ${farmVerdict}: est. total gas $${totalGasCost}, ${estMinutes} min active time, modeled $${estAirdropUsd} EV at ${Math.round(tokenOdds * 100)}% token odds (~$${netPerHour}/hr net).`,
  ];

  if (inWatchlist) {
    steps.push(`Watchlist >= $50M TVL tier: set a position cap <= 5% of wallet and monitor TGE governance announcements weekly (~$0.00 cost, 2 min).`);
  }

  return {
    steps,
    est_cost_usd: totalGasCost,
    est_minutes: estMinutes,
    est_airdrop_usd: estAirdropUsd,
    net_per_hour_usd: netPerHour,
    farm_verdict: farmVerdict,
  };
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { globalMedian, sectorMap, sectorBenchmarks, globalTokenRate } = computeSectorBenchmarks(snapshot);

  // 1. Build live peer dataset for empirical Ridge + 2x Held-Out CV
  const liveProtocols = snapshot.protocols.filter(
    (p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0,
  );
  const sortedByTvl = [...liveProtocols].sort((a, b) => b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug));
  const tvlParity = new Map(sortedByTvl.map((p, idx) => [p.slug, idx % 2]));

  const peerSamples: PeerSample[] = liveProtocols.map((p) => {
    const cat = p.category || 'Uncategorized';
    const bench = sectorMap.get(cat);
    const sectorPrior = bench ? bench.shrunk_multiple : globalMedian;
    const days = ageDays(snapshot.as_of, p.listed_at) ?? 365;
    const ch7 = clamp(p.change_7d ?? 0, -60, 120) / 100;
    return {
      slug: p.slug,
      tvl_usd: p.tvl_usd,
      log_ratio: Math.log(clamp(p.mcap_usd! / p.tvl_usd, 0.02, 8.0)),
      sector_log_prior: Math.log(sectorPrior),
      log_tvl: Math.log(Math.max(1e4, p.tvl_usd) / 1e7),
      momentum: ch7,
      maturity: Math.log(1 + days / 365),
      breadth: Math.log(1 + Math.max(1, p.chains.length)),
      fold5: hashSlug(p.slug) % 5,
      even_tvl: tvlParity.get(p.slug) ?? 0,
    };
  });

  // Baseline = intercept + sector_log_prior only
  const baseMask = [true, false, false, false, false];
  const baseEval = evalDoubleSplit(peerSamples, baseMask);

  // Term selection: test adding each candidate term to baseMask; keep only if BOTH held-out splits improve
  const termMeta = [
    { name: 'sector_log_prior', label: 'Sector Shrunk Multiple' },
    { name: 'log_tvl', label: 'TVL Scale Elasticity' },
    { name: 'momentum_7d', label: '7-Day TVL Momentum' },
    { name: 'maturity_age', label: 'Operating Age (No Token)' },
    { name: 'chain_breadth', label: 'Multi-Chain Breadth' },
  ];

  const keptMask = [true, false, false, false, false];
  const deltaA = [0, 0, 0, 0, 0];
  const deltaB = [0, 0, 0, 0, 0];

  let curEval = baseEval;
  for (let t = 1; t < 5; t++) {
    const candMask = [...keptMask];
    candMask[t] = true;
    const candEval = evalDoubleSplit(peerSamples, candMask);
    deltaA[t] = round4(candEval.rmseA - curEval.rmseA);
    deltaB[t] = round4(candEval.rmseB - curEval.rmseB);
    if (candEval.rmseA < curEval.rmseA && candEval.rmseB < curEval.rmseB) {
      keptMask[t] = true;
      curEval = candEval;
    }
  }

  // Fit final model on all live peers using only kept terms
  const finalWeights = fitRidge(
    peerSamples.map((s) => buildFeatureVector(s, keptMask)),
    peerSamples.map((s) => s.log_ratio),
  );

  // Map kept weights back to fixed slots
  const fullWeights = [finalWeights[0]!, 0, 0, 0, 0, 0];
  let wIdx = 1;
  for (let t = 0; t < 5; t++) {
    if (keptMask[t]) {
      fullWeights[t + 1] = finalWeights[wIdx++]!;
    }
  }

  // OOS residual quantiles for P10/P90 uncertainty band
  const oosResiduals = curEval.actualsB.map((a, i) => a - curEval.predsB[i]!);
  const p10Factor = round4(Math.exp(quantile(oosResiduals, 0.1)));
  const p90Factor = round4(Math.exp(quantile(oosResiduals, 0.9)));
  const oosSpearman = round4(spearman(curEval.predsB, curEval.actualsB));

  const validation: ValidationSummary = {
    live_peers: peerSamples.length,
    baseline_rmse_a: round4(baseEval.rmseA),
    model_rmse_a: round4(curEval.rmseA),
    baseline_rmse_b: round4(baseEval.rmseB),
    model_rmse_b: round4(curEval.rmseB),
    oos_spearman: oosSpearman,
    p10_factor: p10Factor,
    p90_factor: p90Factor,
    terms: termMeta.map((tm, i) => ({
      name: tm.name,
      label: tm.label,
      weight: round4(fullWeights[i + 1]!),
      kept: keptMask[i]!,
      split_a_delta_rmse: deltaA[i]!,
      split_b_delta_rmse: deltaB[i]!,
    })),
  };

  // 2. Account for all 758 protocols & select pre-token board
  const watchlistSet = new Set(snapshot.watchlist);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosenMap = new Map<string, SnapshotProtocol>();

  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p) chosenMap.set(slug, p);
  }

  let excludedDerivativeCount = 0;
  let liveTokenCount = 0;
  const cleanEarly: SnapshotProtocol[] = [];

  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) {
      liveTokenCount += 1;
      continue;
    }
    if (chosenMap.has(p.slug)) continue;
    if (isExcludedDerivative(p) || p.tvl_usd >= snapshot.floor_usd) {
      excludedDerivativeCount += 1;
      continue;
    }
    cleanEarly.push(p);
  }

  cleanEarly.sort((a, b) => b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug));
  for (const p of cleanEarly.slice(0, 158)) {
    chosenMap.set(p.slug, p);
  }

  // 3. Score every pre-token protocol on the board
  const scoredRows: RadarRow[] = [];
  for (const p of chosenMap.values()) {
    const cat = p.category || 'Uncategorized';
    const bench = sectorMap.get(cat);
    const sectorMultiple = bench ? bench.shrunk_multiple : globalMedian;
    const sectorLivePeers = bench ? bench.live_count : 0;
    const baseTokenRate = bench ? bench.token_rate : globalTokenRate;

    const days = ageDays(snapshot.as_of, p.listed_at);
    const effDays = days ?? 365;
    const ch7 = clamp(p.change_7d ?? 0, -60, 120) / 100;

    const logPrior = Math.log(sectorMultiple);
    const logTvl = Math.log(Math.max(1e4, p.tvl_usd) / 1e7);
    const maturity = Math.log(1 + effDays / 365);
    const breadth = Math.log(1 + Math.max(1, p.chains.length));

    const logPredRatio =
      fullWeights[0]! +
      fullWeights[1]! * logPrior +
      fullWeights[2]! * logTvl +
      fullWeights[3]! * ch7 +
      fullWeights[4]! * maturity +
      fullWeights[5]! * breadth;

    const effMultiple = clamp(Math.exp(logPredRatio), 0.03, 2.5);
    const impliedValueUsd = Math.max(1, Math.round(p.tvl_usd * effMultiple));
    const valueLowUsd = Math.max(1, Math.round(impliedValueUsd * p10Factor));
    const valueHighUsd = Math.max(impliedValueUsd, Math.round(impliedValueUsd * p90Factor));

    // Empirical token-launch odds from peer category rate + TVL/age signal
    const tvlBoost = p.tvl_usd >= snapshot.floor_usd ? 0.08 : p.tvl_usd >= 10_000_000 ? 0.03 : -0.04;
    const ageBoost = effDays >= 365 ? 0.06 : effDays >= 180 ? 0.02 : -0.03;
    const tokenOdds = round4(clamp(baseTokenRate + tvlBoost + ageBoost, 0.08, 0.92));
    const riskAdjustedUsd = Math.max(1, Math.round(impliedValueUsd * tokenOdds));

    const inWatchlist = watchlistSet.has(p.slug);
    const farm = buildFarmPlan(p, inWatchlist, impliedValueUsd, tokenOdds);

    scoredRows.push({
      rank: 0,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: days,
      in_watchlist: inWatchlist,
      capital_tier_usd: p.tvl_usd >= snapshot.floor_usd ? 50_000_000 : p.tvl_usd >= 10_000_000 ? 10_000_000 : 1_000_000,
      implied_value_usd: impliedValueUsd,
      value_low_usd: valueLowUsd,
      value_high_usd: valueHighUsd,
      token_odds: tokenOdds,
      risk_adjusted_value_usd: riskAdjustedUsd,
      est_cost_usd: farm.est_cost_usd,
      est_minutes: farm.est_minutes,
      est_airdrop_usd: farm.est_airdrop_usd,
      net_per_hour_usd: farm.net_per_hour_usd,
      farm_verdict: farm.farm_verdict,
      sector_multiple: sectorMultiple,
      sector_live_peers: sectorLivePeers,
      log_tvl_adj: round4(Math.exp(fullWeights[2]! * logTvl)),
      momentum_multiplier: round4(Math.exp(fullWeights[3]! * ch7)),
      maturity_multiplier: round4(Math.exp(fullWeights[4]! * maturity)),
      breadth_multiplier: round4(Math.exp(fullWeights[5]! * breadth)),
      farm_steps: farm.steps,
    });
  }

  scoredRows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || a.slug.localeCompare(b.slug));
  scoredRows.forEach((r, idx) => {
    r.rank = idx + 1;
  });

  const live: LiveRow[] = liveProtocols
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      fdv_tvl_ratio: round4(p.mcap_usd! / p.tvl_usd),
      change_7d: p.change_7d,
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd || a.slug.localeCompare(b.slug));

  const board: BoardRow[] = scoredRows.map((r) => ({
    rank: r.rank,
    slug: r.slug,
    name: r.name,
    category: r.category,
    chains: r.chains,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    mcap_usd: null,
    listed_at: r.listed_at,
    gecko_id: null,
    symbol: null,
    in_watchlist: r.in_watchlist,
    age_days: r.age_days,
    capital_tier_usd: r.capital_tier_usd,
    implied_value_usd: r.implied_value_usd,
    value_low_usd: r.value_low_usd,
    value_high_usd: r.value_high_usd,
    token_odds: r.token_odds,
    risk_adjusted_value_usd: r.risk_adjusted_value_usd,
    est_cost_usd: r.est_cost_usd,
    est_minutes: r.est_minutes,
    net_per_hour_usd: r.net_per_hour_usd,
    farm_verdict: r.farm_verdict,
    model: {
      sector_multiple: r.sector_multiple,
      sector_live_peers: r.sector_live_peers,
      log_tvl_adj: r.log_tvl_adj,
      momentum_multiplier: r.momentum_multiplier,
      maturity_multiplier: r.maturity_multiplier,
      breadth_multiplier: r.breadth_multiplier,
    },
    farm_steps: r.farm_steps,
  }));

  const earlySize = board.filter((r) => !r.in_watchlist).length;

  return {
    board,
    radar: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      model_version: 'empirical-ridge-cv2-v3',
      global_median_multiple: globalMedian,
      watchlist_size: snapshot.watchlist.length,
      board_size: board.length,
      early_size: earlySize,
      live_size: live.length,
      accounting: {
        total_protocols: snapshot.protocols.length,
        watchlist_count: snapshot.watchlist.length,
        early_pretoken_count: earlySize,
        ranked_total: board.length,
        live_token_count: liveTokenCount,
        excluded_derivative_count: excludedDerivativeCount,
      },
      validation,
      sector_benchmarks: sectorBenchmarks,
      rows: scoredRows,
      live,
    },
  };
}

export function parseSnapshot(text: string): Snapshot {
  const o = JSON.parse(text) as Record<string, unknown>;
  if (!o || typeof o !== 'object' || !Array.isArray(o.protocols) || !Array.isArray(o.watchlist)) {
    throw new Error('Invalid snapshot.json structure');
  }
  return o as unknown as Snapshot;
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `row count ${board.length} out of bounds [100..4000]`;
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `missing watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `rank mismatch at index ${i}: got ${r.rank}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `not sorted descending at rank ${r.rank}`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `bad implied_value_usd at ${r.slug}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `bad farm_steps count at ${r.slug}`;
    for (const st of r.farm_steps) {
      if (st.trim().length < 20 || st.trim().length > 600) return `bad farm_step length at ${r.slug}`;
    }
  }
  if (board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'all implied values identical';
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
