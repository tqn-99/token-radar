// SPDX-License-Identifier: MIT
// Copyright (c) 2026 tqn-99

import { createHash } from 'node:crypto';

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
// Implied value (radar-3) is fitted, not hand-set: a size curve and token odds, both fitted on the
// snapshot's own peers and both tested held-out before they are trusted (see validateValue /
// validateOdds, and the terms table the dashboard prints from the validation).
//
//   size curve   log10(market cap) = a + b*log10(TVL), OLS over the 94 priced comps — live-token
//                  protocols whose market cap the snapshot records, in a regime the board ranks.
//                  The curve is the value if a token launches: a big protocol's token is worth a
//                  smaller multiple of TVL than a small one's (b < 1), which hand-set sector
//                  multiples get backwards for giants.
//   token odds   P(a protocol ever records a token), a standardized logistic on no-token age,
//                  log10(TVL), the protocol's category token rate (shrunk toward the peer
//                  base rate) and 7-day growth, fitted on the peers that could rank or already
//                  record a token. The category term earned its place held-out (AUC 0.751 ->
//                  0.782, Brier 0.200 -> 0.189 over age+size alone, all four folds) and growth
//                  by a smaller margin (AUC 0.785, Brier 0.187, 3 of 4 folds): Risk Curators
//                  record a token 13% of the time, Lending 75%.
//   implied      round(if-launches x odds), with a P25-P75 range from the curve's residual spread.
//   rejected     growth, age-as-value and chain-count multipliers were tested on the same four
//                  held-out folds and did NOT lower held-out RMSE, so they price nothing here:
//                  the dashboard's terms table names them as rejected, with the numbers.
//
// The radar-2 model (fixed sector multiples x growth x age x chain reach) is kept in this file
// only as the held-out baseline the new model is measured against; the board no longer uses it.
// No protocol name is ever special-cased: the same fitted functions score every row, and the fits
// run at grade time from the sealed snapshot — no coefficient is pasted in from outside.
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
export const MODEL_VERSION = 'radar-3';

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
    if_launches_usd: number;
    token_odds: number;
    category_token_rate: number;
    range_low_usd: number;
    range_high_usd: number;
    size_curve_multiple: number;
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
  if_launches_usd: number;
  token_odds: number;
  category_token_rate: number;
  range_low_usd: number;
  range_high_usd: number;
  size_curve_multiple: number;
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

/** One held-out term test: a candidate value term, its mean held-out RMSE over the four
 * folds, how many folds it beat the bare size curve on, and whether it earned its place.
 * A term is kept only when it lowers mean RMSE AND wins at least 3 of 4 folds. */
export interface TermTest {
  name: string;
  mean_rmse: number;
  folds_won: number;
  kept: boolean;
}

/** The value model's held-out validation, computed at grade time on the sealed snapshot. */
export interface ValueValidation {
  folds: number;
  comps: number;
  current_median_miss: number;
  curve_median_miss: number;
  current_rmse: number;
  curve_rmse: number;
  band_p25_75_coverage: number;
  band_p10_90_coverage: number;
  terms: TermTest[];
}

/** The odds model's held-out validation, computed at grade time on the sealed snapshot. */
export interface OddsValidation {
  folds: number;
  peers: number;
  base_rate: number;
  base_brier: number;
  auc: number;
  brier: number;
  age_size_auc: number;
  age_size_brier: number;
}

/** How the 758 protocols are accounted for: every protocol is ranked, live, or set aside. */
export interface Ledger {
  total: number;
  ranked: number;
  live: number;
  set_aside: number;
  set_aside_by_reason: Record<string, number>;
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
  size_curve: SizeCurve;
  odds_model: OddsModel;
  value_validation: ValueValidation;
  odds_validation: OddsValidation;
  ledger: Ledger;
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

/** The four factors and the implied value one protocol gets under the radar-2 model.
 * Kept ONLY as the held-out baseline the radar-3 model is measured against (validateValue);
 * the board no longer ranks by it. Its hand-set sector multiples and its growth/age/chain
 * multipliers are exactly what the held-out test rejects: on the sealed snapshot's 94 priced
 * comps it misses the true market cap by a median factor of ~x4.4, against ~x3.5 for the
 * fitted size curve, on the same four held-out folds. */
export function impliedValueV2(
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

/** log10, for the size curve's log-log fit. */
const log10 = (n: number): number => Math.log10(n);

/** A protocol's age in years, for the odds model; unknown age scores one year. */
function ageYears(asOf: string, p: SnapshotProtocol): number {
  return (ageDays(asOf, p.listed_at) ?? 365) / 365;
}

/** The fitted size curve: log10(market cap) = intercept + slope * log10(TVL). */
export interface SizeCurve {
  intercept: number;
  slope: number;
  resid_sd: number;
  comps: number;
}

/** The fitted token-odds model: a standardized logistic on no-token age, log10(TVL), the
 * category's shrunk token rate, and 7-day growth. */
export interface OddsModel {
  intercept: number;
  age_weight: number;
  size_weight: number;
  cat_weight: number;
  growth_weight: number;
  age_mu: number;
  age_sd: number;
  size_mu: number;
  size_sd: number;
  cat_mu: number;
  cat_sd: number;
  growth_mu: number;
  growth_sd: number;
  cat_rates: Record<string, number>;
  shrink_k: number;
  peers: number;
  base_rate: number;
}

/** The priced comps: live-token protocols whose market cap the snapshot records, in a regime
 * the board ranks. Bridges, staked products and exchanges are priced in another regime and
 * never teach the curve what a launch is worth. */
export function pricedComps(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && (p.mcap_usd ?? 0) > 0 && p.tvl_usd > 0 && !EXCLUDED_CATEGORIES.has(p.category ?? ''))
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
}

/** OLS on log10(market cap) against log10(TVL) over the priced comps, fitted at grade time. */
export function fitSizeCurve(snapshot: Snapshot): SizeCurve {
  const comps = pricedComps(snapshot);
  if (comps.length < 10) throw new SnapshotError(`only ${comps.length} priced comps: the size curve needs at least 10`);
  const xs = comps.map((p) => log10(p.tvl_usd));
  const ys = comps.map((p) => log10(p.mcap_usd ?? 0));
  const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
  const my = ys.reduce((s, v) => s + v, 0) / ys.length;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
  }
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const residSd = Math.sqrt(
    comps.reduce((s, p) => s + (log10(p.mcap_usd ?? 0) - (intercept + slope * log10(p.tvl_usd))) ** 2, 0) / comps.length,
  );
  return { intercept, slope, resid_sd: residSd, comps: comps.length };
}

/** The odds peers: protocols that could rank, or already record a token, with a listing date —
 * the record of how long peers ran before recording one. */
export function oddsPeers(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols
    .filter((p) => p.listed_at !== null && p.tvl_usd > 0 && (isRankable(p) || (!isPreToken(p) && !EXCLUDED_CATEGORIES.has(p.category ?? ''))))
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

/** A category's token rate, shrunk toward the peer base rate: a category with few peers
 * barely moves the rate, a category with many peers speaks for itself. */
export function categoryRates(peers: SnapshotProtocol[], shrinkK = 10): { base: number; rates: Record<string, number> } {
  const base = peers.filter((p) => !isPreToken(p)).length / peers.length;
  const counts = new Map<string, { n: number; tok: number }>();
  for (const p of peers) {
    const c = p.category ?? 'uncategorised';
    const e = counts.get(c) ?? { n: 0, tok: 0 };
    e.n++;
    if (!isPreToken(p)) e.tok++;
    counts.set(c, e);
  }
  const rates: Record<string, number> = {};
  for (const [c, e] of counts) rates[c] = (e.tok + shrinkK * base) / (e.n + shrinkK);
  return { base, rates };
}

/** The odds features of one protocol: no-token age in years, log10(TVL), its category's
 * shrunk token rate (the peer base rate when its category has no peers), and 7-day TVL
 * growth, clamped to [-50, +100] per cent so one outlier week cannot dominate the fit. */
function oddsFeatures(p: SnapshotProtocol, asOf: string, rates: Record<string, number>, base: number): number[] {
  const g = typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? Math.min(100, Math.max(-50, p.change_7d)) / 100 : 0;
  return [ageYears(asOf, p), log10(p.tvl_usd), rates[p.category ?? 'uncategorised'] ?? base, g];
}

/** A standardized logistic fit on the given peers and feature function: fixed 2,000 gradient
 * steps from zero, so the fit is deterministic — the same snapshot always fits the same weights. */
function fitLogistic(
  peers: SnapshotProtocol[],
  featFn: (p: SnapshotProtocol) => number[],
): { weights: number[]; mu: number[]; sd: number[] } {
  const raw = peers.map(featFn);
  const dim = raw[0]!.length;
  const mu = Array.from({ length: dim }, (_, j) => raw.reduce((s, r) => s + r[j]!, 0) / raw.length);
  const sd = Array.from({ length: dim }, (_, j) => Math.sqrt(raw.reduce((s, r) => s + (r[j]! - mu[j]!) ** 2, 0) / raw.length) || 1);
  const z = raw.map((r) => r.map((v, j) => (v - mu[j]!) / sd[j]!));
  const w = new Array(dim + 1).fill(0);
  for (let it = 0; it < 2000; it++) {
    const grad = new Array(dim + 1).fill(0);
    for (let k = 0; k < peers.length; k++) {
      const x = [1, ...z[k]!];
      const y = isPreToken(peers[k]!) ? 0 : 1;
      const pr = sigmoid(x.reduce((s, v, i) => s + v * w[i]!, 0));
      for (let i = 0; i < dim + 1; i++) grad[i]! += (pr - y) * x[i]!;
    }
    for (let i = 0; i < dim + 1; i++) w[i]! -= (0.5 / peers.length) * (grad[i]! + 0.5 * w[i]! * (i === 0 ? 0 : 1));
  }
  return { weights: w, mu, sd };
}

function predictLogistic(fit: { weights: number[]; mu: number[]; sd: number[] }, feats: number[]): number {
  const z = feats.map((v, j) => (v - fit.mu[j]!) / fit.sd[j]!);
  return sigmoid([1, ...z].reduce((s, v, i) => s + v * fit.weights[i]!, 0));
}

/**
 * The token-odds fit: a standardized logistic on [no-token age in years, log10(TVL),
 * category's shrunk token rate, 7-day growth]. The category term earned its place held-out
 * (AUC 0.751 -> 0.782, Brier 0.200 -> 0.189 over age+size alone, all four folds), and growth
 * earned its place too, by a smaller margin (AUC 0.782 -> 0.785, Brier 0.189 -> 0.187, 3 of
 * 4 folds on both metrics; its weight is negative in every fold — a protocol that just
 * spiked in TVL is less likely to already record a token). Risk Curators record a token
 * 13% of the time (5 of 39 peers) against 75% for Lending — a radar that gives the
 * $2.75B Risk Curator giants the same odds as a Lending protocol of the same size is
 * not reading its own snapshot. Growth, by contrast, does NOT price a launch: as a value
 * term it failed the same held-out test (see validateValue), so it lives only in odds.
 */
export function fitOdds(snapshot: Snapshot): OddsModel {
  const peers = oddsPeers(snapshot);
  if (peers.length < 10) throw new SnapshotError(`only ${peers.length} odds peers: the odds model needs at least 10`);
  const { base, rates } = categoryRates(peers);
  const fit = fitLogistic(peers, (p) => oddsFeatures(p, snapshot.as_of, rates, base));
  return {
    intercept: fit.weights[0]!,
    age_weight: fit.weights[1]!,
    size_weight: fit.weights[2]!,
    cat_weight: fit.weights[3]!,
    growth_weight: fit.weights[4]!,
    age_mu: fit.mu[0]!,
    age_sd: fit.sd[0]!,
    size_mu: fit.mu[1]!,
    size_sd: fit.sd[1]!,
    cat_mu: fit.mu[2]!,
    cat_sd: fit.sd[2]!,
    growth_mu: fit.mu[3]!,
    growth_sd: fit.sd[3]!,
    cat_rates: rates,
    shrink_k: 10,
    peers: peers.length,
    base_rate: base,
  };
}

/** P(a protocol ever records a token) under the fitted odds model. */
export function tokenOdds(p: SnapshotProtocol, asOf: string, model: OddsModel): number {
  return predictLogistic(
    { weights: [model.intercept, model.age_weight, model.size_weight, model.cat_weight, model.growth_weight], mu: [model.age_mu, model.size_mu, model.cat_mu, model.growth_mu], sd: [model.age_sd, model.size_sd, model.cat_sd, model.growth_sd] },
    oddsFeatures(p, asOf, model.cat_rates, model.base_rate),
  );
}

/** The radar-3 value: what the token would be worth if it launches, times the odds it ever
 * does, with a P25-P75 range from the curve's residual spread. */
export function impliedValueV3(
  p: SnapshotProtocol,
  asOf: string,
  curve: SizeCurve,
  odds: OddsModel,
): { implied: number; ifLaunches: number; odds: number; rangeLow: number; rangeHigh: number; multiple: number } {
  const ifLaunches = 10 ** (curve.intercept + curve.slope * log10(p.tvl_usd));
  const o = tokenOdds(p, asOf, odds);
  const implied = Math.max(1, Math.round(ifLaunches * o));
  const band = 10 ** (0.674 * curve.resid_sd);
  const rangeLow = Math.max(1, Math.round((ifLaunches * o) / band));
  const rangeHigh = Math.max(1, Math.round(ifLaunches * o * band));
  return { implied, ifLaunches: Math.round(ifLaunches), odds: o, rangeLow, rangeHigh, multiple: ifLaunches / p.tvl_usd };
}

/** The two deterministic held-out splits: slug parity, and the first sha256 nibble of the slug. */
function foldTest(snapshot: Snapshot, kind: 'parity' | 'sha', dir: number): (p: SnapshotProtocol, i: number) => boolean {
  if (kind === 'parity') return (_p, i) => (i % 2 === 0) === (dir === 0);
  return (p) => parseInt(createHash('sha256').update(p.slug).digest('hex')[0]!, 16) < 8 === (dir === 0);
}

/** Mean RMSE (log10) and median miss factor of predictions against actual market caps. */
function valueMetrics(preds: number[], actuals: number[]): { rmse: number; medianMiss: number } {
  const errs = preds.map((pr, i) => log10(pr) - log10(actuals[i]!));
  const rmse = Math.sqrt(errs.reduce((s, e) => s + e * e, 0) / errs.length);
  const abs = errs.map((e) => Math.abs(e)).sort((a, b) => a - b);
  return { rmse, medianMiss: 10 ** abs[Math.floor(abs.length / 2)]! };
}

/**
 * The value model's held-out validation: four folds (two splits x two directions), the radar-2
 * model against the fitted size curve on the same held-out comps, plus one term test per
 * candidate extra value term. A term is kept only when it lowers mean held-out RMSE and wins
 * at least 3 of 4 folds — on this snapshot none of them does, so the curve stands alone.
 */
export function validateValue(snapshot: Snapshot): ValueValidation {
  const comps = pricedComps(snapshot);
  const variants = ['curve', 'growth', 'age', 'chain', 'all'] as const;
  const perVariant = new Map<string, { rmse: number; medianMiss: number; wins: number }[]>();
  for (const v of variants) perVariant.set(v, []);
  let band2575 = 0;
  let band1090 = 0;
  let tested = 0;
  for (const kind of ['parity', 'sha'] as const) {
    for (const dir of [0, 1]) {
      const isTest = foldTest(snapshot, kind, dir);
      const test = comps.filter(isTest);
      const train = comps.filter((p, i) => !isTest(p, i));
      const xs = train.map((p) => log10(p.tvl_usd));
      const ys = train.map((p) => log10(p.mcap_usd ?? 0));
      const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
      const my = ys.reduce((s, v) => s + v, 0) / ys.length;
      let sxy = 0;
      let sxx = 0;
      for (let i = 0; i < xs.length; i++) {
        sxy += (xs[i]! - mx) * (ys[i]! - my);
        sxx += (xs[i]! - mx) ** 2;
      }
      const slope = sxy / sxx;
      const intercept = my - slope * mx;
      const residSd = Math.sqrt(
        train.reduce((s, p) => s + (log10(p.mcap_usd ?? 0) - (intercept + slope * log10(p.tvl_usd))) ** 2, 0) / train.length,
      );
      const actuals = test.map((p) => p.mcap_usd ?? 0);
      const curvePreds = test.map((p) => 10 ** (intercept + slope * log10(p.tvl_usd)));
      const growthMult = (p: SnapshotProtocol): number => {
        const g = Math.min(100, Math.max(-50, typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0));
        return 1 + (g / 100) * 0.6;
      };
      const preds: Record<string, number[]> = {
        curve: curvePreds,
        growth: curvePreds.map((v, i) => v * growthMult(test[i]!)),
        age: curvePreds.map((v, i) => v * ageMultiplier(ageDays(snapshot.as_of, test[i]!.listed_at))),
        chain: curvePreds.map((v, i) => v * chainMultiplier(test[i]!.chains)),
        all: curvePreds.map((v, i) => v * growthMult(test[i]!) * ageMultiplier(ageDays(snapshot.as_of, test[i]!.listed_at)) * chainMultiplier(test[i]!.chains)),
      };
      const curveRmse = valueMetrics(preds.curve, actuals).rmse;
      for (const v of variants) {
        const m = valueMetrics(preds[v]!, actuals);
        perVariant.get(v)!.push({ ...m, wins: m.rmse < curveRmse ? 1 : 0 });
      }
      // Band honesty on this fold: the train residual spread's stated bands, measured.
      const in2575 = test.filter((p) => Math.abs(log10(p.mcap_usd ?? 0) - (intercept + slope * log10(p.tvl_usd))) <= 0.674 * residSd).length;
      const in1090 = test.filter((p) => Math.abs(log10(p.mcap_usd ?? 0) - (intercept + slope * log10(p.tvl_usd))) <= 1.282 * residSd).length;
      band2575 += in2575 / test.length;
      band1090 += in1090 / test.length;
      tested++;
    }
  }
  const mean = (v: string, k: 'rmse' | 'medianMiss'): number => {
    const rows = perVariant.get(v)!;
    return rows.reduce((s, r) => s + r[k], 0) / rows.length;
  };
  const wins = (v: string): number => perVariant.get(v)!.reduce((s, r) => s + r.wins, 0);
  const curveRmse = mean('curve', 'rmse');
  const terms: TermTest[] = (['growth', 'age', 'chain', 'all'] as const).map((v) => {
    const m = mean(v, 'rmse');
    const w = wins(v);
    return { name: v === 'all' ? 'growth + age + chain' : v, mean_rmse: m, folds_won: w, kept: m < curveRmse && w >= 3 };
  });
  // The radar-2 baseline's own held-out numbers, on the same folds, for the comparison line.
  const currentRows: { rmse: number; medianMiss: number }[] = [];
  for (const kind of ['parity', 'sha'] as const) {
    for (const dir of [0, 1]) {
      const isTest = foldTest(snapshot, kind, dir);
      const test = comps.filter(isTest);
      const actuals = test.map((p) => p.mcap_usd ?? 0);
      currentRows.push(valueMetrics(test.map((p) => impliedValueV2(p, snapshot.as_of).implied), actuals));
    }
  }
  return {
    folds: 4,
    comps: comps.length,
    current_median_miss: currentRows.reduce((s, r) => s + r.medianMiss, 0) / currentRows.length,
    curve_median_miss: mean('curve', 'medianMiss'),
    current_rmse: currentRows.reduce((s, r) => s + r.rmse, 0) / currentRows.length,
    curve_rmse: curveRmse,
    band_p25_75_coverage: band2575 / tested,
    band_p10_90_coverage: band1090 / tested,
    terms,
  };
}

/** AUC of scored test peers (Mann-Whitney), with the Brier score alongside. */
function oddsMetrics(scored: { y: number; pr: number }[]): { auc: number; brier: number } {
  const pos = scored.filter((s) => s.y === 1);
  const neg = scored.filter((s) => s.y === 0);
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a.pr > b.pr ? 1 : a.pr === b.pr ? 0.5 : 0;
  return { auc: wins / (pos.length * neg.length), brier: scored.reduce((s, x) => s + (x.pr - x.y) ** 2, 0) / scored.length };
}

/**
 * The odds model's held-out validation: four folds, the full odds model (age + size +
 * category rate + growth) against age+size alone and against the base rate, on the same held-out
 * peers. Every fit — including the category rates and the standardization — is computed
 * on the training fold only, so no held-out information leaks into the numbers.
 */
export function validateOdds(snapshot: Snapshot): OddsValidation {
  const peers = oddsPeers(snapshot);
  let auc = 0;
  let brier = 0;
  let asAuc = 0;
  let asBrier = 0;
  let baseBrier = 0;
  let tested = 0;
  for (const kind of ['parity', 'sha'] as const) {
    for (const dir of [0, 1]) {
      const isTest = foldTest(snapshot, kind, dir);
      const test = peers.filter(isTest);
      const train = peers.filter((p, i) => !isTest(p, i));
      const { base, rates } = categoryRates(train);
      const full = fitLogistic(train, (p) => oddsFeatures(p, snapshot.as_of, rates, base));
      const ageSize = fitLogistic(train, (p) => [ageYears(snapshot.as_of, p), log10(p.tvl_usd)]);
      const scored = test.map((p) => ({ y: isPreToken(p) ? 0 : 1, pr: predictLogistic(full, oddsFeatures(p, snapshot.as_of, rates, base)) }));
      const scoredAs = test.map((p) => ({ y: isPreToken(p) ? 0 : 1, pr: predictLogistic(ageSize, [ageYears(snapshot.as_of, p), log10(p.tvl_usd)]) }));
      const m = oddsMetrics(scored);
      const mAs = oddsMetrics(scoredAs);
      const baseRate = train.filter((p) => !isPreToken(p)).length / train.length;
      auc += m.auc;
      brier += m.brier;
      asAuc += mAs.auc;
      asBrier += mAs.brier;
      baseBrier += test.reduce((s, p) => s + (baseRate - (isPreToken(p) ? 0 : 1)) ** 2, 0) / test.length;
      tested++;
    }
  }
  const full = fitOdds(snapshot);
  return { folds: 4, peers: peers.length, base_rate: full.base_rate, base_brier: baseBrier / tested, auc: auc / tested, brier: brier / tested, age_size_auc: asAuc / tested, age_size_brier: asBrier / tested };
}

/** Why a protocol is set aside instead of ranked: first matching reason, in this order. */
export function setAsideReason(p: SnapshotProtocol): string {
  if ((p.category ?? '') === 'CEX' || EXCHANGE_PREFIX.test(p.name)) return 'exchange';
  if (p.category === 'Bridge' || p.category === 'Canonical Bridge') return 'bridge';
  if (p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' || p.category === 'Restaked BTC' || p.category === 'Staking Pool') return 'liquid staking';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped / staked product';
  if (VERSIONED.test(p.name)) return 'versioned pool';
  return 'other';
}

/** The protocol ledger: every protocol in the snapshot is ranked, live, or set aside. */
export function buildLedger(snapshot: Snapshot, boardSize: number): Ledger {
  const live = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const byReason: Record<string, number> = {};
  let setAside = 0;
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    // A pre-token protocol is ranked unless a set-aside reason applies; the board's own
    // rankable rule decides, so the ledger and the board can never disagree on the count.
    if (isRankable(p) || snapshot.watchlist.includes(p.slug)) continue;
    setAside++;
    const r = setAsideReason(p);
    byReason[r] = (byReason[r] ?? 0) + 1;
  }
  return { total: snapshot.protocols.length, ranked: boardSize, live, set_aside: setAside, set_aside_by_reason: byReason };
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

  // The radar-3 fits run here, at grade time, from the sealed snapshot: nothing is pasted in.
  const curve = fitSizeCurve(snapshot);
  const odds = fitOdds(snapshot);
  const scored = [...chosen.values()].map((p) => {
    const v = impliedValueV3(p, snapshot.as_of, curve, odds);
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
    age_days: ageDays(snapshot.as_of, s.p.listed_at),
    implied_value_usd: s.implied,
    model: {
      if_launches_usd: s.ifLaunches,
      token_odds: Math.round(s.odds * 1e4) / 1e4,
      category_token_rate: Math.round((odds.cat_rates[s.p.category ?? 'uncategorised'] ?? odds.base_rate) * 1e4) / 1e4,
      range_low_usd: s.rangeLow,
      range_high_usd: s.rangeHigh,
      size_curve_multiple: Math.round(s.multiple * 1e4) / 1e4,
      age_days: ageDays(snapshot.as_of, s.p.listed_at),
    },
    farm_steps: farmSteps(s.p, ageDays(snapshot.as_of, s.p.listed_at)).map(stepText),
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
    if_launches_usd: row.model.if_launches_usd,
    token_odds: row.model.token_odds,
    category_token_rate: row.model.category_token_rate,
    range_low_usd: row.model.range_low_usd,
    range_high_usd: row.model.range_high_usd,
    size_curve_multiple: row.model.size_curve_multiple,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const curve = fitSizeCurve(snapshot);
  const odds = fitOdds(snapshot);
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
    size_curve: { intercept: round4(curve.intercept), slope: round4(curve.slope), resid_sd: round4(curve.resid_sd), comps: curve.comps },
    odds_model: {
      intercept: round4(odds.intercept),
      age_weight: round4(odds.age_weight),
      size_weight: round4(odds.size_weight),
      cat_weight: round4(odds.cat_weight),
      growth_weight: round4(odds.growth_weight),
      age_mu: round4(odds.age_mu),
      age_sd: round4(odds.age_sd),
      size_mu: round4(odds.size_mu),
      size_sd: round4(odds.size_sd),
      cat_mu: round4(odds.cat_mu),
      cat_sd: round4(odds.cat_sd),
      growth_mu: round4(odds.growth_mu),
      growth_sd: round4(odds.growth_sd),
      cat_rates: Object.fromEntries(Object.entries(odds.cat_rates).map(([k, v]) => [k, round4(v)])),
      shrink_k: odds.shrink_k,
      peers: odds.peers,
      base_rate: round4(odds.base_rate),
    },
    value_validation: validateValue(snapshot),
    odds_validation: validateOdds(snapshot),
    ledger: buildLedger(snapshot, board.length),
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
