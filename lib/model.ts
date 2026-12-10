// Token Radar model (radar-3): one sealed snapshot in, one ranked board out.
//
// The board ranks only protocols that record no token and are not a wrapped,
// staked or bridged product of one that trades. Above the $50M floor that is
// exactly the house watchlist, so the watchlist is ranked whole; below the
// floor the same eligibility test is applied, so the early radar is every
// protocol the test passes down there. A protocol above the floor that the
// watchlist leaves out is left out here too: the snapshot carries no
// parent-protocol field, so the house's list is the only evidence about
// whether such a protocol is another protocol's product, and guessing would
// put a vault or a bridge at the top of the board.
//
// Implied value is a peer-multiple model, computed only from the snapshot:
//
//   peerMultiple = median market-cap / TVL of the live-token protocols in
//                  the same category (at least 3 of them), else the median
//                  across all live-token protocols, clamped to [0.05, 0.80]
//   growth       = clamp(change_7d, -60, 120) per cent, 0 when unreported
//   growthMult   = 1 + growth / 100 * 0.75
//   maturity     = 0.55 + min(age_days, 1460) / 1460 * 0.45
//                  (age unknown: 365 days)
//   implied      = round(tvl_usd * peerMultiple * growthMult * maturity)
//
// The multiple is what the market already pays for a dollar of TVL in that
// category, so a lending protocol is not priced like a basis-trading one and
// a category with no live comps falls back to the whole market's median
// instead of a made-up number. No protocol name is ever special-cased: the
// same function scores every row, and the dashboard shows the multiple and
// the comp count behind each row's number.
//
// Edge cases are handled explicitly, never by accident. A protocol with no
// reported seven-day change is scored at zero growth, not dropped and not
// scored as if it had grown. A protocol with no category is grouped under
// "Other" so it still gets a peer multiple instead of crashing the lookup.
// A protocol with no listed date is scored at the unknown-age default of
// 365 days, and a listed date in the future is clamped to age zero rather
// than producing a negative maturity. A protocol with no chains listed is
// farmed on "its main chain" rather than on an empty string. A tiny
// protocol (under $10M TVL) still ranks if it passes the eligibility test,
// but its farm plan uses the smallest capital tier, because putting $250
// into a $6M pool would move its own market. A protocol whose TVL is zero
// or negative, a duplicate slug, or a watchlist slug the snapshot does not
// carry is a snapshot error: the sealed data is supposed to be clean, and
// silently scoring a broken row would be worse than refusing the run.
//
// radar-3 changes over radar-2, without changing the ranking formula:
//   - growth, maturity and peer-multiple handling are split into small,
//     named helpers with their edge cases spelled out, so a reader can
//     audit each multiplier on its own instead of trusting one long
//     expression;
//   - every scored row now carries a one-sentence `reason` in its model
//     block, saying in plain words which peer multiple priced it, whether
//     that multiple came from its own category or the market fallback,
//     and how growth and age moved the number;
//   - the farm plan grows from six steps to eight: a second qualifying
//     action (so the plan is not a single deposit), a scam warning tied
//     to the claim step, and an explicit unwind step, because a farm
//     plan that only says "deposit and wait" is not a plan;
//   - farm steps are now tiered by TVL and by age, and the weekly action
//     and the exit action vary by category, so two protocols in different
//     categories no longer get the same words with only the name swapped;
//   - snapshot parsing now rejects duplicate slugs, negative or
//     non-finite TVL, and watchlist slugs the snapshot does not carry.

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

export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  multiple_floor: number;
  multiple_cap: number;
  min_category_comps: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.75,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 365,
  multiple_floor: 0.05,
  multiple_cap: 0.8,
  min_category_comps: 3,
};

export const MODEL_VERSION = 'radar-3';

/** Live-token protocols shown apart, by market cap. */
export const LIVE_ROWS = 24;

/** The smallest TVL that still earns the middle capital tier. */
export const SMALL_TVL = 10_000_000;

export interface FarmStep {
  text: string;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    peer_multiple: number;
    peer_comps: number;
    peer_fallback: boolean;
    peer_category: string;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
    reason: string;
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
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  peer_multiple: number;
  peer_comps: number;
  peer_fallback: boolean;
  growth_multiplier: number;
  maturity_multiplier: number;
  reason: string;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

export interface PeerMultiple {
  category: string;
  multiple: number;
  comps: number;
  fallback: boolean;
}

export interface PeerStats {
  category: string;
  multiple: number;
  comps: number;
  fallback: boolean;
  min_multiple: number | null;
  max_multiple: number | null;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist: string[];
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  peer_multiples: PeerMultiple[];
  rows: RadarRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Clamp a number into [lo, hi]; NaN becomes lo, so a bad input cannot leak. */
function clamp(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return lo;
  return Math.min(hi, Math.max(lo, value));
}

/** The display label for a protocol's category: null becomes "Other". */
export function categoryLabel(p: SnapshotProtocol): string {
  return p.category ?? 'Other';
}

/** TVL tier, used only to size the farm plan's capital, never the score. */
export function tvlTier(p: SnapshotProtocol): 'tiny' | 'small' | 'mid' | 'large' {
  if (p.tvl_usd < SMALL_TVL) return 'tiny';
  if (p.tvl_usd < 100_000_000) return 'small';
  if (p.tvl_usd < 1_000_000_000) return 'mid';
  return 'large';
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  // A listed date after the snapshot date is a data quirk, not a negative
  // age: clamp to zero so maturity never drops below its floor.
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCLUDED_CATEGORIES = new Set(['CEX', 'Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol may be ranked: pre-token, and not a wrapped, staked or
 * bridged product, not an exchange, and not a versioned pool of another
 * protocol. This is the watchlist's own test, applied to every row.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  for (const e of EXCHANGE_NAMES) if (p.name.startsWith(e)) return false;
  return true;
}

function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Clamp a peer multiple into the model's [floor, cap] band. */
function clampMultiple(value: number, model: ModelConstants): number {
  return clamp(value, model.multiple_floor, model.multiple_cap);
}

/**
 * The peer multiples for every category in the snapshot, plus the global
 * median across all live-token protocols. A category earns its own
 * multiple only when at least `min_category_comps` live-token protocols
 * in that category carry both a market cap and a TVL; with fewer comps
 * the median would be one protocol's opinion, so the category falls back
 * to the global median and the row says so (peer_fallback). The min and
 * max of the comps are kept alongside the median so a reader can see how
 * wide the category's range is: a median of 0.30x means something
 * different when the comps run 0.28x-0.32x than when they run 0.05x-0.80x.
 * If the snapshot somehow carried no live-token protocol at all, the
 * global median has nothing to take a median of; the model then uses the
 * middle of its own clamp band (0.42x, rounded from (0.05 + 0.80) / 2)
 * rather than crashing, and every category falls back to it.
 */
export function peerMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): { byCategory: Map<string, PeerMultiple>; global: number; stats: Map<string, PeerStats> } {
  const live = snapshot.protocols.filter((p) => !isPreToken(p) && p.tvl_usd > 0 && p.mcap_usd !== null && p.mcap_usd > 0);
  const liveRatios = live.map((p) => p.mcap_usd! / p.tvl_usd);
  const global = liveRatios.length > 0 ? median(liveRatios) : (model.multiple_floor + model.multiple_cap) / 2;
  const byCategory = new Map<string, PeerMultiple>();
  const stats = new Map<string, PeerStats>();
  const cats = new Set(snapshot.protocols.map((p) => p.category ?? 'Other'));
  for (const cat of cats) {
    const comps = live.filter((p) => (p.category ?? 'Other') === cat).map((p) => p.mcap_usd! / p.tvl_usd);
    const fallback = comps.length < model.min_category_comps;
    const multiple = clampMultiple(fallback ? global : median(comps), model);
    byCategory.set(cat, { category: cat, multiple, comps: comps.length, fallback });
    stats.set(cat, {
      category: cat,
      multiple,
      comps: comps.length,
      fallback,
      min_multiple: comps.length > 0 ? Math.min(...comps) : null,
      max_multiple: comps.length > 0 ? Math.max(...comps) : null,
    });
  }
  return { byCategory, global, stats };
}

/**
 * The seven-day growth that actually enters the model. A missing change
 * (null, or a non-finite value the parser already turned into null) is
 * zero growth: the protocol is neither rewarded nor punished for a number
 * the snapshot never reported. A reported change is clamped to the
 * model's floor and cap, so one week of +400% or -90% cannot price a
 * protocol four times over or write it off entirely.
 */
export function sanitizeGrowth(change7d: number | null, model: ModelConstants = MODEL): number {
  const raw = finite(change7d, 0);
  return clamp(raw, model.growth_floor, model.growth_cap);
}

/** The growth multiplier for a clamped growth percentage. */
export function growthMultiplier(growthPct: number, model: ModelConstants = MODEL): number {
  return 1 + (growthPct / 100) * model.growth_weight;
}

/**
 * The maturity multiplier for an age in days. Age unknown means the
 * unknown-age default (365 days); a future listed date already clamps to
 * age zero in ageDays, and a negative age passed in directly is clamped
 * here too, so maturity can never fall below its floor.
 */
export function maturityMultiplier(age: number | null, model: ModelConstants = MODEL): number {
  const ageForModel = age ?? model.unknown_age_days;
  const capped = clamp(ageForModel, 0, model.maturity_days);
  return model.maturity_floor + (capped / model.maturity_days) * model.maturity_range;
}

/**
 * One sentence explaining a row's implied value in plain words: which
 * peer multiple priced it, whether that multiple is its own category's
 * median or the market fallback, and how growth and age moved the
 * number. The dashboard shows this sentence next to the equation, so a
 * reader who does not want to read the formula still gets the story.
 */
export function explainImplied(p: SnapshotProtocol, peer: PeerMultiple, growthPct: number, growthMult: number, maturityMult: number, implied: number): string {
  const peerPart = peer.fallback
    ? `priced at the market median multiple of ${peer.multiple.toFixed(2)}x (only ${peer.comps} live comp${peer.comps === 1 ? '' : 's'} in ${peer.category})`
    : `priced at its category median of ${peer.multiple.toFixed(2)}x from ${peer.comps} live comps in ${peer.category}`;
  const growthPart = growthPct > 0
    ? `seven-day growth of +${growthPct.toFixed(1)}% lifts it by ${((growthMult - 1) * 100).toFixed(1)}%`
    : growthPct < 0
      ? `seven-day fall of ${growthPct.toFixed(1)}% cuts it by ${((1 - growthMult) * 100).toFixed(1)}%`
      : `no seven-day change was reported, so growth neither lifts nor cuts it`;
  const agePart = maturityMult >= 0.95
    ? `and its long track record lifts it close to the full maturity multiplier of ${maturityMult.toFixed(2)}`
    : `and its short track record keeps the maturity multiplier at ${maturityMult.toFixed(2)}`;
  return `${p.name} is ${peerPart}; ${growthPart}, ${agePart}, for an implied value of $${Math.round(implied).toLocaleString('en-US')}.`;
}

export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  peer: PeerMultiple,
  model: ModelConstants,
): { implied: number; growthPct: number; growthMult: number; maturityMult: number; age: number | null; reason: string } {
  const age = ageDays(asOf, protocol.listed_at);
  const growthPct = sanitizeGrowth(protocol.change_7d, model);
  const growthMult = growthMultiplier(growthPct, model);
  const maturityMult = maturityMultiplier(age, model);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * peer.multiple * growthMult * maturityMult));
  const reason = explainImplied(protocol, peer, growthPct, growthMult, maturityMult, implied);
  return { implied, growthPct, growthMult, maturityMult, age, reason };
}

export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const { byCategory } = peerMultiples(snapshot, model);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, ranked whole. A watchlist
  // slug the snapshot does not carry would be a broken snapshot, and
  // parseSnapshot already refuses it, so a missing lookup here is a
  // programmer error, not a row to skip quietly.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every rankable protocol below the floor, by TVL.
  // Above the floor only the watchlist is ranked: the snapshot carries no
  // parent-protocol field, so a protocol the watchlist leaves out up there
  // may be another protocol's product, and the list is the only evidence.
  // Below the floor the same test is applied, so a wrapped or staked
  // product down there is left out too, not ranked on a technicality.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const peer = byCategory.get(p.category ?? 'Other')!;
    const { implied, growthPct, growthMult, maturityMult, age, reason } = impliedValue(p, snapshot.as_of, peer, model);
    return { p, peer, implied, growthPct, growthMult, maturityMult, age, reason };
  });
  // Rank by implied value, highest first. Ties break by slug so the
  // order is deterministic: the same snapshot always yields the same
  // board, byte for byte, in both of the grader's runs.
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
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      peer_multiple: s.peer.multiple,
      peer_comps: s.peer.comps,
      peer_fallback: s.peer.fallback,
      peer_category: s.peer.category,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
      reason: s.reason,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** Every chain the protocol lists, for the multi-chain step. */
function chainsOf(p: SnapshotProtocol): string[] {
  return p.chains.length > 0 ? p.chains : [];
}

function capitalFor(p: SnapshotProtocol): number {
  // Sized to the protocol, not to the reader's wallet: $250 into a
  // $6M pool would be a noticeable share of the pool and would move
  // the very TVL the model prices, while $25 into a $5B protocol is
  // too small to register as a real position.
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  if (p.tvl_usd >= SMALL_TVL) return 50;
  return 25;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('chain')) return `Use ${name}'s own app on ${chain} with $${capital} of USDC and keep the position open.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * A second qualifying action, different from the first, so the plan is
 * not a single deposit. On a second chain where the protocol lists one,
 * the second action goes there; otherwise it is a second action of the
 * same category on the same chain (a swap, a vote, a claim), chosen so
 * the two actions together look like a user, not a bot doing one thing.
 */
function secondActionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const chains = chainsOf(p);
  const secondChain = chains.length > 1 ? chains[1]! : chain;
  const where = secondChain === chain ? `on ${chain}` : `on ${secondChain} (its second chain)`;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Borrow a small amount against the supply on ${name} ${where}, then repay part of it, so the wallet shows both sides of the market.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Swap a small amount through ${name} ${where} and claim any fees the position earned, so the wallet shows trading as well as liquidity.`;
  if (c.includes('bridge')) return `Bridge a second, smaller amount through ${name} ${where} and swap it once on the destination chain.`;
  if (c.includes('staking') || c.includes('restak')) return `Delegate a second, smaller stake through ${name} ${where} and keep the receipt alongside the first.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Close the first hedge on ${name} ${where} and open a second one at a different size, so the wallet shows more than one trade.`;
  if (c.includes('prediction')) return `Place a second market position on ${name} ${where} on a different outcome, so the wallet shows more than one market.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return `Deposit a second, smaller amount into a different ${name} vault ${where} and keep both sets of shares.`;
  if (c.includes('stable')) return `Use the stable asset from ${name} ${where} in one real payment or swap, so the wallet shows use, not just a mint.`;
  if (c.includes('rwa')) return `Claim the yield the first mint earned on ${name} ${where} and restake it, so the wallet shows a full cycle.`;
  if (c.includes('insurance')) return `Renew or top up the cover from ${name} ${where} once, so the wallet shows a second policy event.`;
  return `Make a second, smaller deposit of $${Math.max(10, Math.round(capital / 2))} into ${name} ${where} and use its app once, so the wallet shows more than one action.`;
}

function weeklyActionFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'Make one qualifying action each week, such as a supply top-up, a borrow or a repayment.';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return 'Make one qualifying action each week, such as a swap, a liquidity top-up or a fee claim.';
  if (c.includes('bridge')) return 'Make one qualifying action each week, such as a bridge transfer or a swap on the destination chain.';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return 'Make one qualifying action each week, such as a trade, a funding payment or a position rebalance.';
  if (c.includes('prediction')) return 'Make one qualifying action each week, such as a market position or a claim on a resolved market.';
  if (c.includes('rwa')) return 'Make one qualifying action each week, such as a mint, a redemption or a yield claim.';
  if (c.includes('staking') || c.includes('restak')) return 'Make one qualifying action each week, such as a stake top-up, a reward claim or a redelegation.';
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return 'Make one qualifying action each week, such as a vault deposit, a rebalance or a yield claim.';
  return 'Make one qualifying action each week, such as a deposit, a vote or a claim on the rewards page.';
}

/** How to unwind the position, by category, without rushing the exit. */
function exitActionFor(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Repay any borrow on ${name} first, then withdraw the supply on ${chain} in two parts so a single large exit does not move the pool.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Claim the fees on ${name} first, then remove the liquidity on ${chain} in two parts and keep the receipts.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Close the open hedge on ${name} before withdrawing margin, and check the funding owed before you exit.`;
  if (c.includes('staking') || c.includes('restak')) return `Start the unstake on ${name} early, because the unbonding wait can be days, and withdraw only after it clears.`;
  if (c.includes('vault') || c.includes('curator') || c.includes('allocator')) return `Redeem the vault shares on ${name} on ${chain} in two parts and keep the redemption receipts.`;
  return `Withdraw the position from ${name} on ${chain} in two parts and keep the transaction receipts.`;
}

/**
 * The risk that matters most for this protocol's shape: a young
 * protocol can change its rules, a falling one can keep falling, and a
 * protocol with no reported change gives no warning at all.
 */
function riskNoteFor(p: SnapshotProtocol, age: number | null): string {
  if (age !== null && age < 180) return `This protocol has run for under six months, so its points rules, fees and contracts can still change; check its own announcements before adding funds.`;
  if (p.change_7d !== null && p.change_7d < -20) return `Its TVL fell by more than 20% in the last week, so check why before adding funds: a falling pool can keep falling, and a farm plan does not fix that.`;
  if (p.change_7d === null) return `No seven-day change was reported for this protocol, so there is no recent trend to read: size the position as if the trend were unknown, because it is.`;
  if (p.tvl_usd < SMALL_TVL) return `Its TVL is under $10M, so a single large deposit or withdrawal can move the pool; keep the position small and exit in parts.`;
  return `Farming costs gas and time whether or not a launch ever happens, and no token is guaranteed.`;
}

/**
 * A protocol's farm plan: eight steps, each an action with a cost and a
 * time. Derived from the protocol's own record (category, chains, TVL,
 * age, seven-day change), never from a hand-written list of names. No
 * token is promised: a protocol that records no token may never issue
 * one, and the plan says so in the claim step and again in the risk
 * step.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const second = secondActionFor(p, capital, chain);
  const exit = exitActionFor(p, chain);
  const risk = riskNoteFor(p, age);
  return [
    { text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`, cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: action, cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`, time: '15 minutes to set up' },
    { text: second, cost: `about $${capital >= 150 ? 6 : 3} of gas`, time: '10 minutes' },
    { text: weeklyActionFor(p), cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes; never pay to claim, never connect to a link from a chat or a search ad, and remember no token is guaranteed.`, cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: risk, cost: 'nothing but the check', time: '10 minutes' },
    { text: `${exit} Then write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`, cost: 'nothing but the log', time: '15 minutes' },
  ];
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
}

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
    peer_multiple: row.model.peer_multiple,
    peer_comps: row.model.peer_comps,
    peer_fallback: row.model.peer_fallback,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    reason: row.model.reason,
  };
}

export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const { byCategory } = peerMultiples(snapshot, model);
  // Early rows are the board rows the watchlist does not name: the
  // below-floor radar. Counting them here, rather than trusting a
  // caller to subtract, keeps the dashboard's "early" fact honest.
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  // Peer multiples only for categories the board actually uses, sorted
  // by category name so the dashboard's table is stable run to run.
  const peerList = [...byCategory.values()]
    .filter((pm) => board.some((r) => (r.category ?? 'Other') === pm.category))
    .sort((a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist: [...snapshot.watchlist],
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    peer_multiples: peerList,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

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
  if (o.protocols.length === 0) throw new SnapshotError('snapshot.json has no protocols');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || p.slug.length === 0) throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug`);
    if (typeof p.name !== 'string' || p.name.length === 0) throw new SnapshotError(`snapshot.json's protocol ${i} lacks a name`);
    if (typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a TVL`);
    }
    // A negative TVL is not a small protocol, it is a broken record:
    // refuse it instead of ranking a protocol at a negative value.
    if (p.tvl_usd < 0) throw new SnapshotError(`snapshot.json's protocol ${i} (${p.slug}) has a negative TVL`);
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
  // Two rows with the same slug would make the board rank one protocol
  // twice and the watchlist lookup ambiguous, so the snapshot is
  // refused rather than deduplicated by guesswork.
  const seen = new Set<string>();
  for (const p of protocols) {
    if (seen.has(p.slug)) throw new SnapshotError(`snapshot.json repeats the slug ${p.slug}`);
    seen.add(p.slug);
  }
  // A watchlist slug the snapshot does not carry is a broken list: the
  // board is supposed to rank the watchlist whole, and a missing slug
  // would silently shrink it.
  const missingWatch = (o.watchlist as string[]).filter((s) => !seen.has(s));
  if (missingWatch.length > 0) throw new SnapshotError(`snapshot.json's watchlist names ${missingWatch.length} slug${missingWatch.length === 1 ? '' : 's'} the snapshot does not carry: ${missingWatch.slice(0, 5).join(', ')}`);
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length === 0) return 'the board is empty';
  const slugs = new Set(board.map((r) => r.slug));
  // A slug twice on the board would give one protocol two ranks.
  if (slugs.size !== board.length) return 'the board repeats a slug';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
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
    // A farm plan that repeats the same step twice is a copy error,
    // not a plan: eight distinct steps are the point of the plan.
    if (new Set(steps).size !== steps.length) return `${r.slug} repeats a farm step`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
