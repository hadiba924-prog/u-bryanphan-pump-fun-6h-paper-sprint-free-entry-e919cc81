// Entry point for the Pump.fun 6h Paper Sprint bot.
//
// The grader runs `node /bot/main.ts` with Node 22.18+ type stripping, so this file is
// plain TypeScript with erasable types only (no enums, no parameter properties).
// Everything the bot needs is in this repo: strategy.ts (the strategy) and
// vendor/makefun-bot.ts (the kit's zero-dependency protocol shim, copied byte-identical
// from the kit's sdk/ts/makefun-bot.ts; vendor files are excluded from authorship counts).
import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy } from './strategy.ts';

await runBot(createStrategy());
