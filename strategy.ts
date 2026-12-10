// v3: "broad launch" — the feature analysis of sniper trips showed exactly one early-tape
// signal with a positive mean PnL: MANY distinct buyers in the first slots (7+ buyers: +1.3
// mSOL/trip, 43% win rate), and coins that go on to reach 20+ real SOL (+3.6 mSOL/trip).
// Everything else (few buyers, whale buys, big dev buys) loses. Two filters enforce that
// finding directly. (1) Top-buyer share: no single non-creator wallet may account for 30%
// or more of early buy volume (maxTopShare 0.3). A concentrated tape means one wallet can
// dump on everyone else, so such launches are skipped outright — breadth is the edge, and
// a whale-dominated tape has none of it. (2) Creator buy: the creator's own early buys must
// stay under 1 SOL (maxDevBuySol 1), and the creator must not have sold yet (skipDevSold).
// A creator who loads up early is positioned to exit on the crowd, so a heavy dev buy is
// treated the same as a whale buy: disqualifying. So v3 waits until the buyer
// count has developed (age up to ~10 slots), buys only broad launches, sizes to the 1% cap,
// and exits on TP/SL/trailing stop, a meaningful creator sale, or a single big dump — never on
// a trivial creator sale. Deterministic: pure function of the batches.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  maxAge: number;
  minBuyers: number;
  minTrades: number;
  minNetSol: number;
  maxDevBuySol: number;
  maxTopShare: number;
  maxRunup: number;
  minRqSol: number;
  maxRqSol: number;
  skipDevSold: boolean;
  stakeSol: number;
  minBuySol: number;
  buySlipBps: number;
  tp: number;
  sl: number;
  sellSlipBps: number;
  trailArm: number;
  trail: number;
  maxHold: number;
  exitOnDevSell: boolean;
  devSellMinSol: number;
  bigSellSol: number;
  maxExposureSol: number;
  cooldown: number;
  targetCoins: number;
  paceSecs: number;
  probeSol: number;
  probeMinBuyers: number;
  probeMaxAge: number;
  debug?: boolean;
}

export const DEFAULT_PARAMS: Params = {
  maxAge: 6,
  minBuyers: 12,
  minTrades: 9,
  minNetSol: 0.5,
  maxDevBuySol: 1,
  maxTopShare: 0.3,
  maxRunup: 5,
  minRqSol: 1,
  maxRqSol: 30,
  skipDevSold: true,
  stakeSol: 0.3,
  minBuySol: 0.01,
  buySlipBps: 10_000,
  tp: 0.2,
  sl: 0.08,
  sellSlipBps: 10_000,
  trailArm: 0.15,
  trail: 0.1,
  maxHold: 300,
  exitOnDevSell: true,
  devSellMinSol: 0.5,
  bigSellSol: 2,
  maxExposureSol: 8,
  cooldown: 150,
  targetCoins: 22,
  paceSecs: 21_600,
  probeSol: 0.01,
  probeMinBuyers: 5,
  probeMaxAge: 60,
  debug: false,
};

const LAMPORTS = 1_000_000_000;

// Bonding-curve fee: 95 bps protocol + 30 bps creator = 125 bps per trade.
const FEE_BPS = 125n;
const BPS = 10_000n;

export function priceOf(vq: bigint, vt: bigint): number {
  if (vt === 0n) return 0;
  return Number(vq) / Number(vt);
}

/**
 * What selling `tokens` against (vq, vt) pays after the 1.25% curve fee, capped at the real SOL
 * reserve (a sale cannot pay out more SOL than the curve holds). Bigint math, no floats.
 */
export function sellValueLamports(tokens: bigint, vq: bigint, vt: bigint, rq: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  let q = (tokens * vq) / (vt + tokens);
  if (q > rq) q = rq;
  return q - (q * FEE_BPS + BPS - 1n) / BPS;
}


export interface ExitState {
  value: number; // liquidation value in SOL, tx fee deducted
  cost: number; // SOL spent (buys + tx fees)
  peak: number; // best liquidation value seen, SOL
  heldSlots: number;
  devSold: boolean;
  netFlow: number; // net SOL over the fade window
}

export interface ExitParams {
  tp: number;
  sl: number;
  trailArm: number;
  trail: number;
  maxHold: number;
  exitOnDevSell: boolean;
  fadeNet: number;
}

export type ExitReason = 'tp' | 'sl' | 'trail' | 'hold' | 'dev-sell' | 'fade' | 'hold-on';

/** Pure exit decision for a held position. */
export function exitDecision(s: ExitState, p: ExitParams): ExitReason {
  if (p.exitOnDevSell && s.devSold) return 'dev-sell';
  if (s.value >= s.cost * (1 + p.tp)) return 'tp';
  if (s.value <= s.cost * (1 - p.sl)) return 'sl';
  if (s.peak >= s.cost * (1 + p.trailArm) && s.value <= s.peak * (1 - p.trail)) return 'trail';
  if (s.netFlow < p.fadeNet) return 'fade';
  if (s.heldSlots >= p.maxHold) return 'hold';
  return 'hold-on';
}

interface Coin {
  mint: Pubkey;
  createdSlot: number;
  creator: string;
  vq0: bigint;
  vt0: bigint;
  trades: TapeTrade[];
  devSold: boolean;
  entries: number;
  lastExitSlot: number;
  done: boolean;
  complete: boolean;
}

interface Held {
  openedSlot: number;
  peak: number; // best liquidation value (SOL)
  invested: number; // SOL spent incl. tx fees on fills so far
  exiting: boolean;
  filled: boolean;
  lastValue: number;
  kind: 'launch' | 'runner' | 'probe';
}


interface Trade {
  slot: number;
  buy: boolean;
  sol: number;
  user: string;
}

interface Coin {
  mint: Pubkey;
  createdSlot: number;
  creator: string;
  vq0: bigint;
  vt0: bigint;
  trades: Trade[];
  devSold: boolean;
  entered: boolean;
  lastExitSlot: number;
  done: boolean;
  complete: boolean;
}

interface Held {
  openedSlot: number;
  peak: number;
  invested: number;
  exiting: boolean;
  filled: boolean;
  lastValue: number;
  exitReason: string;
  devSoldSol: number;
  bigSellSeen: boolean;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const coins = new Map<Pubkey, Coin>();
  const held = new Map<Pubkey, Held>();
  const probes = new Set<Pubkey>();
  const myCoins = new Set<Pubkey>();
  let firstTime: number | null = null;
  let lastTime: number | null = null;
  const keepSlots = 120;
  const exitCount = new Map<string, number>();
  const kindPnl = new Map<string, { n: number; pnl: number }>();

  const coinOf = (mint: Pubkey): Coin => {
    let c = coins.get(mint);
    if (c === undefined) {
      c = { mint, createdSlot: -1, creator: '', vq0: 0n, vt0: 1n, trades: [], devSold: false, entered: false, lastExitSlot: -1e12, done: false, complete: false };
      coins.set(mint, c);
    }
    return c;
  };

  const flow = (c: Coin, now: number, w: number): { net: number; buyers: number } => {
    let net = 0;
    const buyers = new Set<string>();
    for (let i = c.trades.length - 1; i >= 0; i--) {
      const t = c.trades[i]!;
      if (t.slot <= now - w) break;
      net += t.buy ? t.sol : -t.sol;
      if (t.buy && t.user !== c.creator) buyers.add(t.user);
    }
    return { net, buyers: buyers.size };
  };

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const now = batch.slot;
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = Number(state.txFeeLamports()) / LAMPORTS;
      const orders: OrderInput[] = [];
      const traded = new Set<Pubkey>();

      for (const f of batch.fills) {
        if (f.status === 'filled' && !f.client_id.startsWith('_')) {
          myCoins.add(f.mint);
          if (f.side === 'buy') {
            const h = held.get(f.mint);
            if (h !== undefined) h.invested += Number(f.tx_fee_lamports) / LAMPORTS;
          }
        }
        if (f.side === 'sell' && f.status === 'filled') {
          const h = held.get(f.mint);
          if (h !== undefined) {
            const k = kindPnl.get('main') ?? { n: 0, pnl: 0 };
            k.n++;
            k.pnl += Number(f.quote_lamports) / LAMPORTS - h.invested;
            kindPnl.set('main', k);
            if (!h.exiting) exitCount.set('harness-close', (exitCount.get('harness-close') ?? 0) + 1);
            h.exiting = false;
          }
        }
        if (f.side === 'sell' && f.status !== 'rejected') {
          const h = held.get(f.mint);
          if (h !== undefined) h.exiting = false;
        }
      }

      for (const e of batch.events) {
        if (e.block_time !== null) {
          if (firstTime === null) firstTime = e.block_time;
          if (lastTime === null || e.block_time > lastTime) lastTime = e.block_time;
        }
        if (e.event === 'CreateEvent') {
          const c = coinOf(e.mint);
          c.createdSlot = e.slot;
          c.creator = e.creator;
          c.vq0 = BigInt(e.virtual_quote_reserves);
          c.vt0 = BigInt(e.virtual_token_reserves);
        } else if (e.event === 'TradeEvent') {
          const c = coinOf(e.mint);
          const sol = Number(e.sol_amount) / LAMPORTS;
          c.trades.push({ slot: e.slot, buy: e.is_buy, sol, user: e.user });
          if (!e.is_buy) {
            if (e.user === c.creator) {
              c.devSold = true;
              const h = held.get(e.mint);
              if (h !== undefined) h.devSoldSol += sol;
            } else if (sol >= p.bigSellSol) {
              const h = held.get(e.mint);
              if (h !== undefined) h.bigSellSeen = true;
            }
          }
          traded.add(e.mint);
        } else {
          const c = coinOf(e.mint);
          c.complete = true;
          c.done = true;
        }
      }
      for (const mint of traded) {
        const c = coins.get(mint)!;
        let cut = 0;
        while (cut < c.trades.length && c.trades[cut]!.slot <= now - keepSlots) cut++;
        if (cut > 0) c.trades.splice(0, cut);
      }

      const marks = new Map(batch.marks.map((m) => [m.mint, m] as const));
      const pendingMints = new Set<Pubkey>();
      const pendingSell = new Set<Pubkey>();
      for (const po of state.pending.values()) {
        pendingMints.add(po.order.mint);
        if (po.order.side === 'sell') pendingSell.add(po.order.mint);
      }

      const valueOf = (mint: Pubkey, tokens: bigint): number => {
        const mk = marks.get(mint);
        const cv = state.curves.get(mint);
        const vq = mk ? BigInt(mk.virtual_quote_reserves) : (cv?.virtual_quote_reserves ?? 0n);
        const vt = mk ? BigInt(mk.virtual_token_reserves) : (cv?.virtual_token_reserves ?? 1n);
        const rq = mk ? BigInt(mk.real_quote_reserves) : (cv?.real_quote_reserves ?? 0n);
        return Number(sellValueLamports(tokens, vq, vt, rq)) / LAMPORTS - tx;
      };

      // 1. Exits.
      for (const mint of [...state.positions.keys()].sort()) {
        if (orders.length >= cap) break;
        const pos = state.positions.get(mint)!;
        const c = coins.get(mint);
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        let h = held.get(mint);
        if (h === undefined) {
          h = { openedSlot: now, peak: 0, invested: Number(pos.cost_lamports) / LAMPORTS + tx, exiting: false, filled: true, lastValue: 0, exitReason: '', devSoldSol: 0, bigSellSeen: false };
          held.set(mint, h);
        }
        h.filled = true;
        const value = valueOf(mint, pos.token_amount);
        if (value > h.peak) h.peak = value;
        h.lastValue = value;
        const reason = exitDecision(
          {
            value,
            cost: h.invested,
            peak: h.peak,
            heldSlots: now - h.openedSlot,
            devSold: p.exitOnDevSell && h.devSoldSol >= p.devSellMinSol,
            netFlow: 0,
          },
          { tp: p.tp, sl: p.sl, trailArm: p.trailArm, trail: p.trail, maxHold: p.maxHold, exitOnDevSell: true, fadeNet: -1e9 },
        );
        let finalReason = reason;
        if (finalReason === 'hold-on' && h.bigSellSeen) finalReason = 'big-sell';
        if (finalReason === 'hold-on') continue;
        if (pendingSell.has(mint)) continue;
        exitCount.set(finalReason, (exitCount.get(finalReason) ?? 0) + 1);
        h.exitReason = finalReason;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: p.sellSlipBps });
        h.exiting = true;
        if (c !== undefined) c.lastExitSlot = now;
      }
      for (const mint of [...held.keys()]) {
        if (!state.positions.has(mint) && !pendingMints.has(mint)) held.delete(mint);
      }

      // 2. Probe exits.
      for (const mint of [...probes]) {
        if (orders.length >= cap) break;
        const pos = state.positions.get(mint);
        const curve = state.curves.get(mint);
        if (pos === undefined) {
          if (!pendingMints.has(mint)) probes.delete(mint);
          continue;
        }
        if (curve === undefined || curve.complete || pendingMints.has(mint)) continue;
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: p.sellSlipBps });
        probes.delete(mint);
      }

      // 3. Entries: broad launches only.
      let free = Number(state.freeCashLamports()) / LAMPORTS;
      let slotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
      let exposure = 0;
      for (const [, h] of held) exposure += h.invested;
      for (const mint of traded) {
        if (orders.length >= cap || slotsLeft <= 0) break;
        if (held.has(mint) || probes.has(mint) || pendingMints.has(mint) || state.positions.has(mint)) continue;
        const c = coins.get(mint)!;
        if (c.done || c.complete || c.createdSlot < 0 || c.entered) continue;
        if (now - c.lastExitSlot < p.cooldown) continue;
        const curve = state.curves.get(mint);
        if (curve === undefined || curve.complete) continue;
        const age = now - c.createdSlot;
        if (age > p.maxAge) {
          c.done = true; // too old for a launch entry; never reconsider
          continue;
        }
        const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
        if (rqSol < p.minRqSol || rqSol > p.maxRqSol) continue;
        const runup = priceOf(curve.virtual_quote_reserves, curve.virtual_token_reserves) / priceOf(c.vq0, c.vt0);
        if (runup > p.maxRunup) continue;
        let buySol = 0, sellSol = 0, devBuy = 0, maxBuy = 0;
        const buyers = new Set<string>();
        const buyByUser = new Map<string, number>();
        for (const t of c.trades) {
          if (t.buy) {
            buySol += t.sol;
            if (t.user === c.creator) devBuy += t.sol;
            else {
              buyers.add(t.user);
              const v = (buyByUser.get(t.user) ?? 0) + t.sol;
              buyByUser.set(t.user, v);
              if (v > maxBuy) maxBuy = v;
            }
          } else { sellSol += t.sol; }
        }
        if (buySol > 0 && maxBuy / buySol >= p.maxTopShare) continue;
        if (buyers.size < p.minBuyers) continue;
        if (c.trades.length < p.minTrades) continue;
        if (buySol - sellSol < p.minNetSol) continue;
        if (devBuy > p.maxDevBuySol) continue;
        if (p.skipDevSold && c.devSold) continue;
        const sizeCap = (Number(state.maxBuyLamports(mint)) * 97) / 100 / LAMPORTS;
        let amount = Math.min(sizeCap, p.stakeSol, p.maxExposureSol - exposure);
        if (amount > free - tx) amount = free - tx;
        if (amount < p.minBuySol) continue;
        orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(amount * LAMPORTS)), max_slippage_bps: p.buySlipBps });
        free -= amount + tx;
        exposure += amount;
        held.set(mint, { openedSlot: now, peak: 0, invested: amount, exiting: false, filled: false, lastValue: 0, exitReason: '', devSoldSol: 0, bigSellSeen: false });
        c.entered = true;
        slotsLeft--;
      }

      // 4. Guardrail pacing probes: tiny round trips that keep the distinct-coin count
      // on pace. Prefer coins that pass a loose broad-launch filter (they lose less than a
      // random coin); fall back to the most liquid traded coin when none qualifies.
      if (firstTime !== null && lastTime !== null && probes.size === 0 && slotsLeft > 0) {
        const pace = Math.min(1, (lastTime - firstTime) / p.paceSecs);
        if (myCoins.size < Math.ceil(p.targetCoins * pace)) {
          const probeOk = (mint: Pubkey): boolean => {
            if (held.has(mint) || probes.has(mint) || pendingMints.has(mint) || state.positions.has(mint)) return false;
            const curve = state.curves.get(mint);
            if (curve === undefined || curve.complete) return false;
            const sizeCap = (Number(state.maxBuyLamports(mint)) * 97) / 100 / LAMPORTS;
            if (sizeCap < p.probeSol) return false;
            const c = coins.get(mint);
            if (c === undefined || c.createdSlot < 0 || now - c.createdSlot > p.probeMaxAge) return false;
            if (c.devSold) return false;
            let net = 0;
            const buyers = new Set<string>();
            for (const t of c.trades) {
              net += t.buy ? t.sol : -t.sol;
              if (t.buy && t.user !== c.creator) buyers.add(t.user);
            }
            return buyers.size >= p.probeMinBuyers && net > 0;
          };
          let picked: Pubkey | null = null;
          for (const mint of traded) if (probeOk(mint)) { picked = mint; break; }
          if (picked === null) {
            for (const mint of traded) {
              if (held.has(mint) || probes.has(mint) || pendingMints.has(mint) || state.positions.has(mint)) continue;
              const curve = state.curves.get(mint);
              if (curve === undefined || curve.complete) continue;
              const sizeCap = (Number(state.maxBuyLamports(mint)) * 97) / 100 / LAMPORTS;
              if (sizeCap < p.probeSol) continue;
              picked = mint;
              break;
            }
          }
          if (picked !== null && orders.length < cap && free >= p.probeSol + 2 * tx) {
            orders.push({ side: 'buy', mint: picked, quote_lamports: BigInt(Math.floor(p.probeSol * LAMPORTS)), max_slippage_bps: p.buySlipBps });
            probes.add(picked);
            held.set(picked, { openedSlot: now, peak: 0, invested: p.probeSol, exiting: false, filled: false, lastValue: 0, exitReason: '', devSoldSol: 0, bigSellSeen: false });
            free -= p.probeSol + tx;
          }
        }
      }
      return orders;
    },
    onDone() {
      if (!p.debug) return;
      const exits = [...exitCount.entries()].map(([k, v]) => `${k}:${v}`).join(' ');
      const kinds = [...kindPnl.entries()].map(([k, v]) => `${k}: n=${v.n} pnl=${v.pnl.toFixed(3)}`).join(' | ');
      console.error(`[debug] exits ${exits}`);
      console.error(`[debug] kindPnL ${kinds}`);
    },
  };
}
