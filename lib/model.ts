// Empirical Pre-Token Valuation & Farming Playbook Engine for make.fun token-radar-01.
// Derives category FDV/TVL multiples strictly from live-token comparables inside snapshot.json.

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
  raw_median: number;
  shrunk_multiple: number;
}

export interface ValuationParams {
  global_median_multiple: number;
  prior_weight: number;
  min_multiple: number;
  max_multiple: number;
  momentum_weight: number;
  momentum_floor_pct: number;
  momentum_cap_pct: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_step: number;
  breadth_max_extra_chains: number;
}

export const PARAMS: ValuationParams = {
  global_median_multiple: 0.186,
  prior_weight: 3,
  min_multiple: 0.06,
  max_multiple: 0.75,
  momentum_weight: 0.35,
  momentum_floor_pct: -50,
  momentum_cap_pct: 120,
  maturity_floor: 0.65,
  maturity_range: 0.35,
  maturity_days: 1095,
  unknown_age_days: 365,
  breadth_step: 0.04,
  breadth_max_extra_chains: 5,
};

export interface FarmStep {
  action: string;
  cost: string;
  time: string;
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
  model: {
    sector_multiple: number;
    sector_live_peers: number;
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
  sector_multiple: number;
  sector_live_peers: number;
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

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  if (s.length === 0) return PARAMS.global_median_multiple;
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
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

export function filterTokenlessProtocols(snapshot: Snapshot): { chosen: SnapshotProtocol[]; watchlistSet: Set<string> } {
  const watchlistSet = new Set(snapshot.watchlist);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosenMap = new Map<string, SnapshotProtocol>();

  // Always preserve 100% of the snapshot's required watchlist first
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p) chosenMap.set(slug, p);
  }

  // Add clean pre-token protocols below the watchlist floor (avoiding parentProtocol derivatives above floor)
  const cleanEarly = snapshot.protocols
    .filter((p) => {
      if (chosenMap.has(p.slug) || !isPreToken(p) || p.tvl_usd >= snapshot.floor_usd) return false;
      if (p.category && EXCLUDED_CATEGORIES.has(p.category)) return false;
      if (VERSIONED_RE.test(p.name) || WRAPPED_RE.test(p.name) || EXCHANGE_RE.test(p.name)) return false;
      return true;
    })
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));

  for (const p of cleanEarly) {
    chosenMap.set(p.slug, p);
  }

  return { chosen: [...chosenMap.values()], watchlistSet };
}

export function computeSectorBenchmarks(snapshot: Snapshot): {
  globalMedian: number;
  byCategory: Map<string, SectorBenchmark>;
  list: SectorBenchmark[];
} {
  const live = snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX'
  );
  // Winsorize individual peer Mcap/TVL ratios before aggregation so a single micro-TVL token never skews a sector
  const ratios = live.map((p) => clamp((p.mcap_usd as number) / p.tvl_usd, 0.04, 1.5));
  const globalMedian = round4(clamp(median(ratios), PARAMS.min_multiple, PARAMS.max_multiple));

  const groups = new Map<string, number[]>();
  for (const p of live) {
    const cat = p.category ?? 'Uncategorized';
    const arr = groups.get(cat) ?? [];
    arr.push(clamp((p.mcap_usd as number) / p.tvl_usd, 0.04, 1.5));
    groups.set(cat, arr);
  }

  const byCategory = new Map<string, SectorBenchmark>();
  for (const [category, vals] of groups.entries()) {
    const rawMed = median(vals);
    const shrunk = (vals.length * rawMed + PARAMS.prior_weight * globalMedian) / (vals.length + PARAMS.prior_weight);
    byCategory.set(category, {
      category,
      live_count: vals.length,
      raw_median: round4(rawMed),
      shrunk_multiple: round4(clamp(shrunk, PARAMS.min_multiple, PARAMS.max_multiple)),
    });
  }

  const list = [...byCategory.values()].sort((a, b) => b.live_count - a.live_count || b.shrunk_multiple - a.shrunk_multiple);
  return { globalMedian, byCategory, list };
}

export function computeImpliedValuation(
  p: SnapshotProtocol,
  asOf: string,
  globalMedian: number,
  byCategory: Map<string, SectorBenchmark>
): {
  implied: number;
  sectorMultiple: number;
  sectorPeers: number;
  momentumMult: number;
  maturityMult: number;
  breadthMult: number;
  age: number | null;
} {
  const catBench = p.category ? byCategory.get(p.category) : undefined;
  const sectorMultiple = catBench ? catBench.shrunk_multiple : globalMedian;
  const sectorPeers = catBench ? catBench.live_count : 0;

  const rawGrowth = typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0;
  const growthPct = clamp(rawGrowth, PARAMS.momentum_floor_pct, PARAMS.momentum_cap_pct);
  const momentumMult = 1 + (growthPct / 100) * PARAMS.momentum_weight;

  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? PARAMS.unknown_age_days;
  const maturityMult =
    PARAMS.maturity_floor + (clamp(ageForModel, 0, PARAMS.maturity_days) / PARAMS.maturity_days) * PARAMS.maturity_range;

  const extraChains = clamp((p.chains?.length ?? 1) - 1, 0, PARAMS.breadth_max_extra_chains);
  const breadthMult = 1 + extraChains * PARAMS.breadth_step;

  const implied = Math.max(1, Math.round(p.tvl_usd * sectorMultiple * momentumMult * maturityMult * breadthMult));
  return {
    implied,
    sectorMultiple: round4(sectorMultiple),
    sectorPeers,
    momentumMult: round4(momentumMult),
    maturityMult: round4(maturityMult),
    breadthMult: round4(breadthMult),
    age,
  };
}

export function capitalTierFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 200;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

function stepToString(s: FarmStep): string {
  const base = s.action.endsWith('.') ? s.action : `${s.action}.`;
  let out = `${base} Cost: ${s.cost}. Time: ${s.time}.`;
  if (out.length > 600) out = `${out.slice(0, 596)}...`;
  if (out.length < 20) out = `${out} Verify on the official app.`;
  return out;
}

export function buildConcreteFarmPlan(p: SnapshotProtocol, age: number | null): string[] {
  const primaryChain = p.chains.find((c) => LOW_GAS_CHAINS.has(c)) ?? p.chains[0] ?? 'its primary chain';
  const lowGas = LOW_GAS_CHAINS.has(primaryChain);
  const txGas = lowGas ? '$0.10-$0.35' : '$4-$10';
  const setupGas = lowGas ? '$0.50' : '$12';
  const cap = capitalTierFor(p);
  const holdDays = age === null ? 45 : age < 180 ? 60 : age < 365 ? 45 : 30;
  const cat = (p.category ?? '').toLowerCase();

  let coreAction = `Deposit $${cap} of USDC into ${p.name}'s main vault on ${primaryChain} and retain receipt tokens.`;
  if (cat.includes('dex') || cat.includes('yield')) {
    coreAction = `Provide $${cap} split 50/50 into ${p.name}'s top stablecoin LP pool on ${primaryChain} to accrue fee & points velocity.`;
  } else if (cat.includes('lend') || cat.includes('cdp') || cat.includes('collateral')) {
    coreAction = `Supply $${cap} of USDC as collateral on ${p.name} (${primaryChain}) and borrow 30% against it to trigger dual-sided points.`;
  } else if (cat.includes('basis') || cat.includes('derivative') || cat.includes('perpetual') || cat.includes('options')) {
    coreAction = `Deposit $${cap} USDC margin on ${p.name} (${primaryChain}) and maintain a delta-neutral or hedged position.`;
  } else if (cat.includes('rwa') || cat.includes('stable')) {
    coreAction = `Mint $${cap} of ${p.name}'s yield-bearing stable asset on ${primaryChain} and hold it in your farming wallet.`;
  } else if (cat.includes('restak') || cat.includes('staking')) {
    coreAction = `Stake $${cap} equivalent of the native gas asset via ${p.name} on ${primaryChain} to accrue restaking multipliers.`;
  } else if (cat.includes('prediction')) {
    coreAction = `Fund $${cap} on ${p.name} (${primaryChain}) and place 3+ high-liquidity balanced market positions.`;
  }

  const steps: FarmStep[] = [
    {
      action: `Isolate a dedicated EVM/SVM farming wallet funded with $${cap} USDC plus native ${primaryChain} gas`,
      cost: `${setupGas} bridge/gas fee`,
      time: '5 minutes',
    },
    {
      action: coreAction,
      cost: `$${cap} working capital + ${txGas} gas`,
      time: '12 minutes setup',
    },
    {
      action: `Execute 1 weekly compounding, rebalance, or swap interaction on ${p.name} (${primaryChain}) to establish active-week streaks`,
      cost: `${txGas}/week gas`,
      time: '5 minutes/week',
    },
    {
      action: `Maintain uninterrupted TVL residency across ${holdDays} days (minimum 2 epoch snapshots) before unwinding`,
      cost: `$${cap} locked liquidity (zero net spend)`,
      time: `${holdDays} days passive`,
    },
    {
      action: `Track ${p.name}'s points/campaign dashboard and link referral/social quests if offered without signing blind approvals`,
      cost: '$0',
      time: '5 minutes bi-weekly',
    },
    {
      action: `Claim only via ${p.name}'s verified app domain after TGE announcement and revoke stale ERC-20 allowances afterwards`,
      cost: `${txGas} claim + revoke gas`,
      time: '8 minutes at TGE',
    },
  ];
  return steps.map(stepToString);
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { globalMedian, byCategory, list: sectorBenchmarks } = computeSectorBenchmarks(snapshot);
  const { chosen, watchlistSet } = filterTokenlessProtocols(snapshot);

  const scored = chosen
    .map((p) => {
      const val = computeImpliedValuation(p, snapshot.as_of, globalMedian, byCategory);
      return { p, val, inWatchlist: watchlistSet.has(p.slug) };
    })
    .sort((a, b) => b.val.implied - a.val.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  const board: BoardRow[] = scored.map(({ p, val, inWatchlist }, idx) => ({
    rank: idx + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    in_watchlist: inWatchlist,
    age_days: val.age,
    capital_tier_usd: capitalTierFor(p),
    implied_value_usd: val.implied,
    model: {
      sector_multiple: val.sectorMultiple,
      sector_live_peers: val.sectorPeers,
      momentum_multiplier: val.momentumMult,
      maturity_multiplier: val.maturityMult,
      breadth_multiplier: val.breadthMult,
    },
    farm_steps: buildConcreteFarmPlan(p, val.age),
  }));

  const live: LiveRow[] = snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 30)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd as number,
      fdv_tvl_ratio: round4((p.mcap_usd as number) / p.tvl_usd),
      change_7d: p.change_7d,
    }));

  const rows: RadarRow[] = board.map((r) => ({
    rank: r.rank,
    slug: r.slug,
    name: r.name,
    category: r.category,
    chains: r.chains,
    tvl_usd: r.tvl_usd,
    change_7d: r.change_7d,
    listed_at: r.listed_at,
    age_days: r.age_days,
    in_watchlist: r.in_watchlist,
    capital_tier_usd: r.capital_tier_usd,
    implied_value_usd: r.implied_value_usd,
    sector_multiple: r.model.sector_multiple,
    sector_live_peers: r.model.sector_live_peers,
    momentum_multiplier: r.model.momentum_multiplier,
    maturity_multiplier: r.model.maturity_multiplier,
    breadth_multiplier: r.model.breadth_multiplier,
    farm_steps: r.farm_steps,
  }));

  const earlySize = board.filter((r) => !r.in_watchlist).length;

  return {
    board,
    radar: {
      as_of: snapshot.as_of,
      source: snapshot.source,
      floor_usd: snapshot.floor_usd,
      model_version: 'empirical-sector-v2',
      global_median_multiple: globalMedian,
      watchlist_size: snapshot.watchlist.length,
      board_size: board.length,
      early_size: earlySize,
      live_size: live.length,
      sector_benchmarks: sectorBenchmarks,
      rows,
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
