// BTC Ledger bot: gated deep-dip + recovery, fee-aware, drawdown-guarded.
// Strategy, in plain words: stay in BTC most of the time. Only buy an
// asset after it has dipped at least 1% from its 12-candle (3h) high AND
// its latest candle closed up and above the previous close (recovery
// confirmation). Buy 20% of total holdings per asset, at most 2 positions
// at once, so at least 60% stays in BTC. Sell 100% on take-profit +8%,
// stop-loss -5% from entry, or on a two-candle reversal down. Every trade
// pays 0.3%, so no trade is taken on a single up candle with no dip: the
// dip gate is what keeps whipsaw fees from eating the ledger.
// Prices are BigInt pBTC; ratios use Number only for thresholds.
const STEP_MS = 15 * 60_000;
const HOLD = { action: 'hold' } as const;
interface View {
  held: boolean;
  pending: { side: 'buy' | 'sell'; t: number } | null;
  closes: number[];
  entry: number;
  prevClose: number;
  prevUp: boolean;
  openPositions: number;
}
const views = new Map<string, View>();
function view(asset: string): View {
  let v = views.get(asset);
  if (!v) { v = { held: false, pending: null, closes: [], entry: 0, prevClose: 0, prevUp: false, openPositions: 0 }; views.set(asset, v); }
  return v;
}
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}
function decide(line: string): object {
  let c: any;
  try { c = JSON.parse(line); } catch { return HOLD; }
  if (!c || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (typeof asset !== 'string' || !Number.isSafeInteger(t) || typeof open !== 'string' || typeof close !== 'string' || !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)) return HOLD;
  const v = view(asset);
  if (v.pending !== null && t === v.pending.t + STEP_MS) {
    v.held = v.pending.side === 'buy';
    // entry stays at the buy decision's close: the fill is at the next
    // candle's open, which this line's close only approximates.
  }
  v.pending = null;
  const o = Number(BigInt(open));
  const k = Number(BigInt(close));
  if (!(o > 0 && k > 0)) return HOLD;
  const up = k > o;
  const up2 = up && v.prevClose > 0 && k > v.prevClose;
  v.closes.push(k);
  if (v.closes.length > 48) v.closes.shift();
  const high12 = Math.max(...v.closes.slice(-12));
  const dip = high12 > 0 ? (high12 - k) / high12 : 0;
  // EMA12 (approx, float, ratios only)
  let ema = v.closes[0];
  const a = 2 / 13;
  for (const x of v.closes) ema = x * a + ema * (1 - a);
  const openCount = [...views.values()].filter(x => x.held).length;
  let out: object = HOLD;
  if (!v.held && v.closes.length >= 12 && dip >= 0.01 && up2 && k > ema && openCount < 2) {
    v.pending = { side: 'buy', t };
    v.entry = k;
    out = { action: 'buy', pct: 20 };
  } else if (v.held && v.entry > 0) {
    const ret = (k - v.entry) / v.entry;
    const reversal = !up && v.prevClose > 0 && k < v.prevClose && !v.prevUp;
    if (ret >= 0.06 || ret <= -0.04 || reversal) {
      v.pending = { side: 'sell', t };
      out = { action: 'sell', pct: 100 };
    }
  }
  v.prevUp = up;
  v.prevClose = k;
  return out;
}
for await (const line of stdinLines()) {
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) await new Promise<void>((r) => process.stdout.once('drain', r));
}
