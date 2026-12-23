/**
 * Display and request helpers shared by the fee screens.
 * The backend owns every authoritative balance; nothing here recalculates a ledger.
 */

export interface PaymentAllocationInput {
  student_fee_id?: number;
  amount: string | number;
  concession_amount?: string | number;
}

export function toNumericOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : null;
}

/** Rupee amount in the Indian grouping used across the fee screens (₹1,20,000). */
export function formatCurrencyINR(value: number | string | null | undefined, unavailableLabel = '—'): string {
  const num = toNumericOrNull(value);
  if (num === null) return unavailableLabel;
  return `₹${num.toLocaleString('en-IN')}`;
}

function parseExactDecimal(val: unknown): { sign: 1 | -1; digits: string; scale: number } {
  if (val === null || val === undefined || val === '') {
    return { sign: 1, digits: '0', scale: 0 };
  }
  const raw = typeof val === 'number' ? (Number.isFinite(val) ? String(val) : '') : String(val).trim();
  const m = raw.match(/^([+-])?(\d+)(?:\.(\d+))?$/);
  if (!m) {
    throw new Error(`Invalid decimal value: ${String(val)}`);
  }
  const sign: 1 | -1 = m[1] === '-' ? -1 : 1;
  return { sign, digits: `${m[2] || '0'}${m[3] || ''}`, scale: (m[3] || '').length };
}

function sumAndRoundHalfUpTo2(values: unknown[]): string {
  const parsed = values.map(parseExactDecimal);
  const maxScale = parsed.reduce((mx, p) => Math.max(mx, p.scale), 2);
  let total = 0n;
  for (const p of parsed) {
    const scaled = BigInt(p.digits) * 10n ** BigInt(maxScale - p.scale);
    total += p.sign === -1 ? -scaled : scaled;
  }
  const neg = total < 0n;
  const absTotal = neg ? -total : total;
  const factor = 10n ** BigInt(maxScale - 2);
  const q = absTotal / factor;
  const rem = absTotal % factor;
  const roundedCents = 2n * rem >= factor ? q + 1n : q;
  const intPart = roundedCents / 100n;
  const fracPart = (roundedCents % 100n).toString().padStart(2, '0');
  return `${neg && roundedCents > 0n ? '-' : ''}${intPart.toString()}.${fracPart}`;
}

/**
 * Shape `fee_allocations` the way the fee transaction service hashes them: one line per
 * student_fee_id, ascending, amounts as 2-decimal strings (ROUND_HALF_UP).
 */
export function normalizePaymentAllocations(
  allocations: PaymentAllocationInput[]
): { student_fee_id: number; amount: string; concession_amount: string }[] {
  const byId = new Map<number, { amounts: unknown[]; concessions: unknown[] }>();

  for (const a of allocations) {
    const id = Number(a.student_fee_id);
    if (!Number.isFinite(id) || id <= 0) continue;
    const prev = byId.get(id) || { amounts: [], concessions: [] };
    prev.amounts.push(a.amount);
    prev.concessions.push(a.concession_amount);
    byId.set(id, prev);
  }

  return Array.from(byId.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([student_fee_id, sums]) => ({
      student_fee_id,
      amount: sumAndRoundHalfUpTo2(sums.amounts),
      concession_amount: sumAndRoundHalfUpTo2(sums.concessions),
    }));
}

/** One key per payment attempt; the service replays the stored receipt when it sees the key again. */
export function generateIdempotencyKey(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const rnd = () => Math.floor((1 + Math.random()) * 0x10000).toString(16).substring(1);
  return `${rnd()}${rnd()}-${rnd()}-4${rnd().slice(1)}-${rnd()}-${rnd()}${rnd()}${rnd()}`;
}

/** Message from the fee service's `{ error, error_code }` body, with the older `message` key as fallback. */
export function getApiErrorMessage(error: any, fallback: string): string {
  const data = error?.response?.data;
  if (data && typeof data === 'object') {
    const msg = data.error || data.message;
    if (typeof msg === 'string' && msg.trim()) return msg;
  }
  return fallback;
}

export function getApiErrorCode(error: any): string {
  const code = error?.response?.data?.error_code;
  return typeof code === 'string' ? code : '';
}
