import type { PaymentProvider } from '@kifyaguard/shared';
import {
  NormalizedReceipt,
  ParsedInput,
  TransientAdapterError,
} from './types.js';

const DEFAULT_MERCHANT_ACCOUNTS: Record<PaymentProvider, string> = {
  CBE: '1000234567891',
  TELEBIRR: '251911223344',
  AWASH: '0130411223300',
  DASHEN: '5012345678901',
  BOA: '88123456789',
  MPESA: '251711223344',
  COOP: '1000099887766',
};

const DEFAULT_WRONG_ACCOUNTS: Record<PaymentProvider, string> = {
  CBE: '1000999888777',
  TELEBIRR: '251900000999',
  AWASH: '0130999999900',
  DASHEN: '5019999999901',
  BOA: '88999999999',
  MPESA: '251700000999',
  COOP: '1000099999999',
};

const SAMPLE_SENDERS = [
  'Biniyam Tesfaye',
  'Tigist Haile',
  'Samuel Bekele',
  'Hanna Kebede',
  'Bereket Tadesse',
];

// Tracks how many attempts a TIMEOUT/SLOW reference has seen so retries resolve cleanly.
const timeoutAttemptTracker = new Map<string, number>();

export function resetSandboxTracker(): void {
  timeoutAttemptTracker.clear();
}

function extractAmountHint(rawInput: string): number | null {
  try {
    if (rawInput.startsWith('http://') || rawInput.startsWith('https://')) {
      const url = new URL(rawInput);
      const amtParam = url.searchParams.get('amt') ?? url.searchParams.get('amount');
      if (amtParam) {
        const parsed = Number(amtParam);
        if (Number.isFinite(parsed) && parsed > 0) {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore malformed URL
  }
  const inlineMatch = rawInput.match(/(?:amt|amount)=([0-9]+(?:\.[0-9]+)?)/i);
  if (inlineMatch) {
    const parsed = Number(inlineMatch[1]);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return null;
}

function extractRecipientHint(rawInput: string): string | null {
  try {
    if (rawInput.startsWith('http://') || rawInput.startsWith('https://')) {
      const url = new URL(rawInput);
      const toParam = url.searchParams.get('to') ?? url.searchParams.get('recipient');
      if (toParam && toParam.trim().length >= 4) {
        return toParam.trim();
      }
    }
  } catch {
    // Ignore malformed URL
  }
  return null;
}

function pickSender(referenceId: string): string {
  let hash = 0;
  for (let i = 0; i < referenceId.length; i += 1) {
    hash = (hash * 31 + referenceId.charCodeAt(i)) >>> 0;
  }
  return SAMPLE_SENDERS[hash % SAMPLE_SENDERS.length];
}

export async function simulateSandboxVerification(
  provider: PaymentProvider,
  rawInput: string,
  parsed: ParsedInput,
  timeoutMs: number
): Promise<NormalizedReceipt> {
  const refUpper = parsed.referenceId.toUpperCase();
  const key = `${provider}:${refUpper}`;

  if (refUpper.includes('PERM503') || refUpper.includes('TIMEOUT_PERM')) {
    throw new TransientAdapterError(`${provider} verification gateway returned 503 Service Unavailable`, 503);
  }

  if (refUpper.includes('TIMEOUT') || refUpper.includes('SLOW') || refUpper.includes('503')) {
    const attempts = (timeoutAttemptTracker.get(key) ?? 0) + 1;
    timeoutAttemptTracker.set(key, attempts);

    if (attempts === 1) {
      // Simulate a bank timeout or 503 on first attempt so caller transitions to PENDING_RETRY
      const simulatedWait = Math.min(timeoutMs + 50, 120);
      await new Promise((resolve) => setTimeout(resolve, simulatedWait));
      throw new TransientAdapterError(
        `${provider} gateway timeout / 503 on initial verification attempt`,
        503
      );
    }
  }

  // Simulate realistic slight network jitter (10-40ms) in sandbox mode
  await new Promise((resolve) => setTimeout(resolve, 15));

  const hintedAmount = extractAmountHint(rawInput);
  const hintedRecipient = extractRecipientHint(rawInput);
  let settledAmount = hintedAmount ?? 500.0;
  let recipientAccount = hintedRecipient ?? DEFAULT_MERCHANT_ACCOUNTS[provider];
  let txTimestamp = new Date();

  if (refUpper.includes('TAMPER') || refUpper.includes('EDITED') || refUpper.includes('LOWAMT')) {
    settledAmount = hintedAmount ? Math.max(1, Number((hintedAmount * 0.1).toFixed(2))) : 15.0;
  }

  if (refUpper.includes('WRONGACC') || refUpper.includes('FAKEACC')) {
    recipientAccount = DEFAULT_WRONG_ACCOUNTS[provider];
  }

  if (refUpper.includes('EXPIRED') || refUpper.includes('OLDTX')) {
    txTimestamp = new Date(Date.now() - 2 * 60 * 60 * 1000); // 2 hours old
  }

  return {
    provider,
    referenceId: refUpper,
    settledAmount,
    senderName: pickSender(refUpper),
    recipientAccount,
    txTimestamp,
    rawReceiptUrl: parsed.receiptUrl,
  };
}
