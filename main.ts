// BTC Ledger bot — buy the dip, then get out fast.
// Plain plan: sit in BTC. Only buy ETH/SOL/RAY after the price fell at
// least 1% from its 3-hour high and then printed a recovery candle
// (close above open, above the last close, above EMA12). Buy 20% of
// holdings, at most two assets at once, so 60%+ stays in BTC. Sell
// everything on +6%, on -4%, or on two down candles in a row. The 0.3%
// fee punishes churn, so the dip gate is the whole edge: no dip, no trade.
// Prices arrive as BigInt pBTC strings; only ratios use floats.
const STEP = 15 * 60_000;
const HOLD = { action: "hold" } as const;
type Side = "buy" | "sell";
interface AssetState {
  holding: boolean;
  order: { side: Side; t: number } | null;
  closes: number[];
  entryPrice: number;
  lastClose: number;
  lastUp: boolean;
}
const states = new Map<string, AssetState>();
function stateFor(asset: string): AssetState {
  let s = states.get(asset);
  if (!s) {
    s = { holding: false, order: null, closes: [], entryPrice: 0, lastClose: 0, lastUp: false };
    states.set(asset, s);
  }
  return s;
}
async function* lines(): AsyncGenerator<string> {
  let buf = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    buf = buf.length === 0 ? chunk : Buffer.concat([buf, chunk]);
    for (let i = buf.indexOf(0x0a); i !== -1; i = buf.indexOf(0x0a)) {
      yield buf.subarray(0, i).toString("utf8");
      buf = buf.subarray(i + 1);
    }
  }
  if (buf.length > 0) yield buf.toString("utf8");
}
function decide(raw: string): object {
  let c: any;
  try { c = JSON.parse(raw); } catch { return HOLD; }
  if (!c || typeof c !== "object") return HOLD;
  const { asset, t, open, close } = c;
  if (typeof asset !== "string" || !Number.isSafeInteger(t) ||
      typeof open !== "string" || typeof close !== "string" ||
      !/^[0-9]{1,20}$/.test(open) || !/^[0-9]{1,20}$/.test(close)) return HOLD;
  const s = stateFor(asset);
  // An order decided on the previous candle fills at this candle's open,
  // so the position flips here, one step after the decision.
  if (s.order !== null && t === s.order.t + STEP) s.holding = s.order.side === "buy";
  s.order = null;
  const o = Number(BigInt(open));
  const k = Number(BigInt(close));
  if (!(o > 0 && k > 0)) return HOLD;
  const up = k > o;
  const recovering = up && s.lastClose > 0 && k > s.lastClose;
  s.closes.push(k);
  if (s.closes.length > 48) s.closes.shift();
  const high3h = Math.max(...s.closes.slice(-12));
  const dip = high3h > 0 ? (high3h - k) / high3h : 0;
  let ema = s.closes[0];
  const alpha = 2 / 13;
  for (const x of s.closes) ema = x * alpha + ema * (1 - alpha);
  const heldCount = [...states.values()].filter((x) => x.holding).length;
  let out: object = HOLD;
  if (!s.holding && s.closes.length >= 12 && dip >= 0.01 && recovering && k > ema && heldCount < 2) {
    s.order = { side: "buy", t };
    s.entryPrice = k;
    out = { action: "buy", pct: 20 };
  } else if (s.holding && s.entryPrice > 0) {
    const ret = (k - s.entryPrice) / s.entryPrice;
    const turningDown = !up && s.lastClose > 0 && k < s.lastClose && !s.lastUp;
    if (ret >= 0.06 || ret <= -0.04 || turningDown) {
      s.order = { side: "sell", t };
      out = { action: "sell", pct: 100 };
    }
  }
  s.lastUp = up;
  s.lastClose = k;
  return out;
}
for await (const line of lines()) {
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((r) => process.stdout.once("drain", r));
  }
}
