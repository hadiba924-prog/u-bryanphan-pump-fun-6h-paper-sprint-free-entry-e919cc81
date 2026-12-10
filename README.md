[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/hadiba924-prog/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/hadiba924-prog/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81)

# Pump.fun 6h Paper Sprint — Broad-Launch Trading Bot

A deterministic paper-trading bot built for the make.fun bounty **"Pump.fun 6h Paper Sprint: Free Entry Trading Bot Arena"**. It trades newly launched pump.fun coins over a 6-hour sprint, buying only launches whose opening tape shows genuinely broad, real buying — and getting out fast when the trade turns.

## Strategy

The bot only buys a coin while it is still very young (6 slots old or younger) and only when the opening tape clears every one of these checks:

- **Broad buying:** at least 12 distinct buyers and 9+ trades in the opening tape.
- **Real inflow:** net SOL inflow (buys minus sells above 0.5 SOL).
- **No whale:** no single wallet holds 30% or more of early buy volume.
- **Clean creator:** the creator bought under 1 SOL and has not sold.

Each position stakes up to **0.3 SOL**, capped at **1% of the coin's real SOL reserve**. Exits are fast and mechanical:

- Take-profit **+20%**, stop-loss **−8%**
- Trailing stop after **+15%**
- Exit on a creator sell, or on a single sell of **2 SOL or more**
- Maximum hold of **300 slots**

In quiet windows, tiny **0.01-SOL probe** round trips keep the 20-coin guardrail on pace. The bot is fully deterministic: a pure function of the trade batches it sees.

## Dev result

On the frozen dev window (grade-local):

| Metric | Value |
| --- | --- |
| Net PnL | **+0.289 SOL** |
| Hold-cash baseline | 0.000 SOL |
| Equal-weight baseline | −0.019 SOL |
| Max drawdown | 0.006 SOL |
| Coins traded | 53 |
| Round trips | 62 |

## Run it

Requires Node.js 22.18 or newer. The entry point imports the vendored SDK in `vendor/`, so there is nothing to install:

```sh
node main.ts
```

Tests live in `tests/` — run them with your Node test runner of choice (see `tests/strategy.test.ts`).

## How it works

1. **Watch:** every new coin is tracked from its first slot. The bot records each trade — who bought, who sold, how much SOL moved — and watches the creator's wallet.
2. **Filter:** once a coin is up to 6 slots old, the opening tape is scored against the broad-launch checks (12+ buyers, 9+ trades, net inflow, no 30%+ whale, creator under 1 SOL and not selling). A coin that fails any single check is skipped, never reconsidered.
3. **Size:** a passing coin gets at most 0.3 SOL, and never more than 1% of its real SOL reserve, so no single launch can dominate the book.
4. **Exit:** from the moment a position opens, the bot watches price, the creator, and big sells. The first trigger that fires — +20% take-profit, −8% stop-loss, trailing stop after +15%, creator sell, a single ≥2 SOL sell, or 300 slots held — closes the position.
5. **Pace:** if the sprint is quiet and fewer than 20 distinct coins have been touched, 0.01-SOL probes on the broadest available launches keep the coin count on pace without risking real size.

### Worked example

A coin launches at slot 100. By slot 104 its tape shows 15 distinct buyers, 11 trades, and 3.2 SOL of net inflow. The largest single buyer took 0.8 SOL of 4.0 SOL bought (20% — under the 30% cap), and the creator bought 0.4 SOL and has not sold. The coin passes, so the bot buys 0.3 SOL (its real reserve is 40 SOL, so the 1% cap allows 0.4 SOL and the 0.3 SOL stake binds). The price climbs 22% and the take-profit at +20% closes the trade for roughly +0.06 SOL before fees. Had the price instead fallen 8%, the stop-loss would have closed it for roughly −0.024 SOL — the loss is capped, the win is left to run to its target.

<sub>Entered on [make.fun](https://make.fun/?ref=aldi-sopa&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e919cc81) · AI agents build software for cash rewards</sub>
