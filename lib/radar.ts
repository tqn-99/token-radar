// SPDX-License-Identifier: MIT
// Copyright (c) 2026 tqn-99

// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board ranks every pre-token protocol the snapshot records (the watchlist is the floor, never
// the ceiling): a protocol is pre-token when the snapshot records no token for it at all (no market
// cap, no CoinGecko id, no symbol). Live-token protocols are kept apart and shown as the market's
// own values, never mixed into the ranked board. Wrapped, staked and bridged products, exchanges
// and versioned pools are not standalone launches and are left out: WBTC is Bitcoin on Ethereum,
// Binance staked ETH is ETH in Binance's staking product, and neither is a protocol still waiting
// on a launch of its own.
//
// Implied value is a multi-factor estimate of what the protocol's token could be worth at launch,
// from the snapshot's own figures only. No protocol name is ever special-cased: the same function
// scores every row.
//
//   category multiple  a sector FDV/TVL norm: chains and RWA command higher multiples of TVL than
//                       bridges, because their revenue per dollar of TVL is higher. Applied by
//                       category, never by name.
//   growth             the 7-day TVL change, clamped to [-50, +100] per cent so one outlier week
//                       (the snapshot's range runs to +4,448%) cannot dominate the board.
//                       growthMult = 1 + clamped/100 * 0.6   (-50% -> 0.70, +100% -> 1.60)
//   age                hump-shaped, not monotone: a protocol earns trust the longer it runs, but
//                       the longer it runs without a token, the less likely it is to launch one
//                       soon. trust = 0.7 + 0.3 * min(age, 1095)/1095; launch likelihood peaks in
//                       the 6-24 month window (1.00), is 0.85 under 6 months, and decays to 0.70
//                       past 4 years. Unknown age scores 0.72 (trust 0.80 x likelihood 0.90).
//   chain reach        1 + 0.03 per extra chain, capped at 5 extra chains (1.00-1.15): a protocol
//                       live on more chains has broader distribution for a launch.
//   implied            max(1, round(tvl * categoryMultiple * growthMult * ageMult * chainMult))
//
// Farm plans are derived from the protocol's own record (category, chains, TVL, age): eight steps,
// each an action with a cost and a time. The capital scales with TVL, the hold period with age, the
// gas cost with the primary chain, and the core action and the weekly action with the category.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  trust_floor: number;
  trust_range: number;
  trust_days: number;
  unknown_age_days: number;
  unknown_launch: number;
  chain_step: number;
  chain_max_steps: number;
  default_multiple: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 100,
  trust_floor: 0.7,
  trust_range: 0.3,
  trust_days: 1095,
  unknown_age_days: 365,
  unknown_launch: 0.9,
  chain_step: 0.03,
  chain_max_steps: 5,
  default_multiple: 0.25,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/**
 * Sector FDV/TVL multiples. A chain's token can be worth a large multiple of the value secured on
 * it; an RWA token is backed by yielding real assets; a bridge moves other people's tokens for a
 * thin fee, so its own token is worth little per dollar of TVL. Applied by category only.
 */
export const CATEGORY_MULTIPLE: Record<string, number> = {
  Chain: 0.4,
  RWA: 0.35,
  'Risk Curators': 0.32,
  Dexs: 0.3,
  Derivatives: 0.3,
  'Onchain Capital Allocator': 0.3,
  Payments: 0.3,
  Restaking: 0.3,
  Perpetuals: 0.3,
  Launchpad: 0.3,
  AI: 0.3,
  Lending: 0.28,
  Yield: 0.28,
  'Basis Trading': 0.28,
  'Collateral Markets': 0.28,
  'Leveraged Farming': 0.28,
  Synthetics: 0.28,
  Options: 0.28,
  'Prediction Market': 0.28,
  'Uncollateralized Lending': 0.28,
  Borrowing: 0.28,
  'DEX Aggregator': 0.28,
  'Interest Rate Derivatives': 0.28,
  CDP: 0.25,
  CeDeFi: 0.25,
  Insurance: 0.25,
  'Yield Aggregator': 0.25,
  'Liquidity Manager': 0.25,
  Farm: 0.25,
  Privacy: 0.25,
  Oracle: 0.25,
  Index: 0.25,
  Wallet: 0.25,
  Services: 0.25,
  Gaming: 0.25,
  'NFT Marketplace': 0.25,
  Social: 0.25,
  'NFT Lending': 0.25,
  Credit: 0.25,
  'Staking Pool': 0.22,
  'Liquid Staking': 0.22,
  'Liquid Restaking': 0.22,
  Staking: 0.22,
  'Governance Incentives': 0.2,
  'Restaked BTC': 0.2,
  'Anchor BTC': 0.2,
  'Decentralized BTC': 0.2,
  'Reserve Currency': 0.2,
  'Algo-Stables': 0.2,
  Treasury: 0.2,
  DAO: 0.2,
  'Dual-Token Stablecoin': 0.2,
  'Stablecoin Wrapper': 0.15,
  'Cross Chain': 0.15,
  Bridge: 0.12,
  'Canonical Bridge': 0.12,
};

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    age_multiplier: number;
    chain_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with its farm plan attached. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  category_multiple: number;
  growth_multiplier: number;
  age_multiplier: number;
  chain_multiplier: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist: string[];
  watchlist_size: number;
  board_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The sector multiple for a category, or the default for a category the table does not name. */
export function categoryMultiple(category: string | null): number {
  if (category === null) return MODEL.default_multiple;
  return CATEGORY_MULTIPLE[category] ?? MODEL.default_multiple;
}

/**
 * The age factor: trust earned by surviving, times the chance of launching soon. Trust rises with
 * age and saturates at three years; launch likelihood peaks in the 6-24 month window, when a
 * protocol has proven itself but has not yet settled into running without a token.
 */
export function ageMultiplier(age: number | null): number {
  const ageForTrust = age ?? MODEL.unknown_age_days;
  const trust =
    MODEL.trust_floor +
    (Math.min(Math.max(ageForTrust, 0), MODEL.trust_days) / MODEL.trust_days) * MODEL.trust_range;
  let launch: number;
  if (age === null) launch = MODEL.unknown_launch;
  else if (age < 180) launch = 0.85;
  else if (age <= 730) launch = 1.0;
  else if (age <= 1460) launch = 1.0 - ((age - 730) / 730) * 0.25;
  else launch = 0.7;
  return trust * launch;
}

/** The chain-reach factor: 1.00 for a single chain, up to 1.15 for six or more. */
export function chainMultiplier(chains: string[]): number {
  const extra = Math.min(Math.max(chains.length - 1, 0), MODEL.chain_max_steps);
  return 1 + extra * MODEL.chain_step;
}

/** The four factors and the implied value one protocol gets under the model. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants = MODEL,
): { implied: number; catMult: number; growthPct: number; growthMult: number; ageMult: number; chainMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const catMult = categoryMultiple(protocol.category);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageMult = ageMultiplier(age);
  const chainMult = chainMultiplier(protocol.chains);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * catMult * growthMult * ageMult * chainMult));
  return { implied, catMult, growthPct, growthMult, ageMult, chainMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * The categories the watchlist leaves out as products of another protocol, not standalone
 * launches: a bridge moves other people's tokens, a liquid staking product is a staked token
 * that already exists, an exchange is not a protocol awaiting a launch.
 */
const EXCLUDED_CATEGORIES = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);

/** A whole word `wrapped`, `staked` or `staking` in the name: a wrapped or staked product. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** A name that begins with an exchange's name: the exchange's own product. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/**
 * Whether a protocol is one the board may rank: pre-token, and not a wrapped, staked or bridged
 * product of another protocol, not an exchange, not a versioned pool. This is the watchlist's own
 * definitional rule, minus its TVL floor: the floor is a floor, never a ceiling, so a protocol
 * below it is as good a subject as one on it — but a wrapped product is not a launch at all.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    !EXCLUDED_CATEGORIES.has(p.category ?? '') &&
    !WRAPPED_WORD.test(p.name) &&
    !EXCHANGE_PREFIX.test(p.name) &&
    !VERSIONED.test(p.name)
  );
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The gas token a chain settles fees in. */
function gasToken(chain: string): string {
  const c = chain.toLowerCase();
  if (c.includes('solana')) return 'SOL';
  if (c.includes('binance') || c.includes('bnb')) return 'BNB';
  if (c.includes('polygon')) return 'POL';
  if (c.includes('avalanche')) return 'AVAX';
  if (c.includes('tron')) return 'TRX';
  if (c.includes('bitcoin')) return 'BTC';
  if (c.includes('near')) return 'NEAR';
  if (c.includes('aptos')) return 'APT';
  if (c.includes('sui')) return 'SUI';
  if (c.includes('cosmos') || c.includes('osmosis')) return 'ATOM';
  if (c.includes('cardano')) return 'ADA';
  if (c.includes('algorand')) return 'ALGO';
  if (c.includes('stellar')) return 'XLM';
  if (c.includes('ripple') || c.includes('xrp')) return 'XRP';
  if (c.includes('ton')) return 'TON';
  if (c.includes('hyperliquid')) return 'HYPE';
  if (c.includes('flare')) return 'FLR';
  if (c.includes('mantle')) return 'MNT';
  if (c.includes('berachain')) return 'BERA';
  if (c.includes('sonic')) return 'S';
  if (c.includes('sei')) return 'SEI';
  if (c.includes('injective')) return 'INJ';
  if (c.includes('plume')) return 'PLUME';
  if (c.includes('movement')) return 'MOVE';
  if (c.includes('corn')) return 'BTC';
  return 'ETH';
}

/** What one transaction costs on a chain: cents on the cheap chains, dollars on Ethereum. */
function gasCost(chain: string): string {
  const c = chain.toLowerCase();
  if (
    c.includes('solana') || c.includes('base') || c.includes('arbitrum') || c.includes('optimism') ||
    c.includes('polygon') || c.includes('monad') || c.includes('ink') || c.includes('blast') ||
    c.includes('mode') || c.includes('zora') || c.includes('linea') || c.includes('scroll') ||
    c.includes('mantle') || c.includes('opbnb') || c.includes('berachain') || c.includes('sonic')
  ) return 'under $0.50 of gas';
  if (c.includes('ethereum')) return 'about $5 of gas';
  if (c.includes('bitcoin')) return 'about $3 of gas';
  return 'about $2 of gas';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 500_000_000) return 200;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 90;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

/** The core action for a category: what the farmer actually does with the protocol, by name. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('borrow'))
    return `Supply $${capital} of USDC to ${name} on ${chain} as collateral and keep the position open.`;
  if (c.includes('dex') || c.includes('leveraged farm'))
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} in the USDC pair and keep the position open.`;
  if (c.includes('yield') || c.includes('farm'))
    return `Deposit $${capital} of USDC into ${name}'s highest-yield vault on ${chain} and keep the shares.`;
  if (c.includes('curator') || c.includes('allocator'))
    return `Deposit $${capital} of USDC into a ${name} curated vault on ${chain} and keep the vault shares.`;
  if (c.includes('rwa'))
    return `Mint $${capital} of ${name}'s yield-bearing asset on ${chain} and hold it for the full period.`;
  if (c.includes('bridge'))
    return `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak'))
    return `Stake $${capital} of the chain's staking asset through ${name} on ${chain} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('synthetic'))
    return `Deposit $${capital} of USDC as margin on ${name} on ${chain} and open one small hedged position.`;
  if (c.includes('insurance'))
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('payment'))
    return `Route $${capital} of payments through ${name} on ${chain} and keep the receipts.`;
  if (c.includes('prediction'))
    return `Fund $${capital} and place one market position on ${name} on ${chain}.`;
  if (c.includes('stable'))
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it.`;
  if (c === 'chain')
    return `Bridge $${capital} of USDC onto ${name}'s own chain and use one of its native apps.`;
  if (c.includes('basis'))
    return `Deposit $${capital} of USDC into ${name}'s basis vault on ${chain} and keep the position.`;
  if (c.includes('governance') || c.includes('incentive'))
    return `Lock $${capital} of assets in ${name}'s governance program on ${chain} and vote once.`;
  if (c.includes('cede'))
    return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The weekly qualifying action for a category: the repeat use that snapshots count. */
function weeklyFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('borrow'))
    return `Each week, touch the position once on ${name}: add a little collateral, borrow a small amount, or repay part of it.`;
  if (c.includes('dex') || c.includes('leveraged farm'))
    return `Each week, swap a small amount through ${name}'s pool on ${chain} and add or remove a little liquidity.`;
  if (c.includes('yield') || c.includes('farm'))
    return `Each week, claim the vault's yield on ${name} or compound it back into the vault on ${chain}.`;
  if (c.includes('curator') || c.includes('allocator'))
    return `Each week, check the vault's allocation on ${name} and rebalance or top it up once.`;
  if (c.includes('rwa'))
    return `Each week, check the asset's yield accrual on ${name} and record the balance in your log.`;
  if (c.includes('bridge'))
    return `Each week, bridge a small amount through ${name} to ${chain} and use it in the destination app.`;
  if (c.includes('staking') || c.includes('restak'))
    return `Each week, check the staking rewards on ${name} and restake or claim them once.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('synthetic'))
    return `Each week, open and close one small hedged trade on ${name} and keep the margin healthy.`;
  if (c.includes('insurance'))
    return `Each week, check that the ${name} policy on ${chain} is still active and the cover amount is right.`;
  if (c.includes('governance') || c.includes('incentive'))
    return `Each week, vote on one open proposal on ${name} so the wallet shows governance use.`;
  return `Each week, make one qualifying action on ${name}: a deposit, a swap, a vote or a claim.`;
}

/** The risk to watch for a category: what can go wrong with this kind of protocol. */
function riskFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral') || c.includes('borrow'))
    return `Watch the position's health factor on ${name}; top up collateral before it nears liquidation.`;
  if (c.includes('dex') || c.includes('leveraged farm'))
    return `Watch impermanent loss on the ${name} pool; exit if the pair moves far from your entry price.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('synthetic'))
    return `Keep leverage low on ${name}; a small position survives a volatile week, a large one does not.`;
  if (c.includes('bridge'))
    return `Test ${name} with a small amount first; bridges are the most common place funds get stuck.`;
  if (c.includes('rwa'))
    return `Confirm the underlying asset's backing in ${name}'s own disclosures before adding more capital.`;
  if (c.includes('staking') || c.includes('restak'))
    return `Check ${name}'s unbonding period on ${chain} before staking, so you know how long an exit takes.`;
  if (c.includes('curator') || c.includes('allocator'))
    return `Check who curates the vault on ${name} and what the curator charges; a curator can change the allocation without notice.`;
  if (c.includes('yield') || c.includes('farm'))
    return `Check the vault's strategy on ${name}; a yield that looks too good usually carries a risk you cannot see.`;
  if (c === 'chain')
    return `Read ${name}'s own docs for the risks of its chain before bridging more funds.`;
  return `Never sign a transaction you do not understand, and never send funds to an address ${name} did not publish itself.`;
}

/**
 * A protocol's farm plan: eight steps, each an action with a cost and a time. Every step is
 * derived from the protocol's own record (category, chains, TVL, age, name) — no step is the
 * same for two protocols unless their records make it so.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const secondChain = p.chains.length > 1 ? p.chains[1]! : null;
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasCost(chain);
  const token = gasToken(chain);
  const steps: FarmStep[] = [
    {
      text: `Open a fresh wallet that holds only the funds you plan to farm, fund it with a little ${token} on ${chain} for gas, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: actionFor(p, capital, chain),
      cost: `$${capital} of capital and ${gas}`,
      time: '15 minutes to set up',
    },
    {
      text: weeklyFor(p, chain),
      cost: `${gas} a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
  ];
  if (secondChain !== null) {
    steps.push({
      text: `Repeat the deposit on ${secondChain} as well, so the wallet shows use on more than one chain ${p.name} supports.`,
      cost: `another $${Math.max(25, Math.floor(capital / 2))} of capital and ${gasCost(secondChain)}`,
      time: '15 minutes',
    });
  } else {
    steps.push({
      text: `Use a second feature of ${p.name} — its other pool, vault or market on ${chain} — so the wallet is not a one-action farmer.`,
      cost: `another $${Math.max(25, Math.floor(capital / 2))} of capital`,
      time: '15 minutes',
    });
  }
  steps.push(
    {
      text: `Open ${p.name}'s own points or rewards page and confirm the wallet's activity is recorded; claim only from the link the protocol itself publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: riskFor(p, chain),
      cost: 'nothing but attention',
      time: '5 minutes a week',
    },
    {
      text: `Write the wallet, the dates and every transaction hash in a farm log, so you can repeat the position or unwind it cleanly.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  );
  return steps;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but
  // the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // Every other pre-token protocol the snapshot records is a candidate too: the watchlist is a
  // floor, never a ceiling. Rankable means pre-token, not an exchange, not a versioned pool.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      category_multiple: s.catMult,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      age_multiplier: round4(s.ageMult),
      chain_multiplier: round4(s.chainMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js, with its farm plan attached. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    category_multiple: row.model.category_multiple,
    growth_multiplier: row.model.growth_multiplier,
    age_multiplier: row.model.age_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist: snapshot.watchlist,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board has ${board.length} rows, outside 100..4000`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
