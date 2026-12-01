import { simulateSandboxVerification } from './sandboxSimulator.js';
import {
  AdapterInputError,
  NormalizedReceipt,
  ParsedInput,
  PaymentRailAdapter,
  TransientAdapterError,
  VerifyTransactionOptions,
} from './types.js';

export type PrivateBankProvider = 'AWASH' | 'DASHEN' | 'BOA' | 'MPESA' | 'COOP';

const PREFIX_MAP: Record<PrivateBankProvider, { prefix: string; hostHint: string }> = {
  AWASH: { prefix: 'AW', hostHint: 'awashbank' },
  DASHEN: { prefix: 'DS', hostHint: 'dashenbank' },
  BOA: { prefix: 'BOA', hostHint: 'bankofabyssinia' },
  MPESA: { prefix: 'MP', hostHint: 'mpesa' },
  COOP: { prefix: 'CP', hostHint: 'coopbank' },
};

export class GenericPrivateBankAdapter implements PaymentRailAdapter {
  constructor(
    public readonly provider: PrivateBankProvider,
    private readonly sandboxMode: boolean = process.env.SANDBOX_MODE === 'true'
  ) {}

  parseInput(input: string): ParsedInput | null {
    const trimmed = input.trim();
    if (!trimmed) return null;

    const { prefix, hostHint } = PREFIX_MAP[this.provider];

    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const url = new URL(trimmed);
        if (url.hostname.toLowerCase().includes(hostHint)) {
          const refParam =
            url.searchParams.get('id') ??
            url.searchParams.get('ref') ??
            url.pathname.split('/').filter(Boolean).pop();
          if (refParam && refParam.length >= 6) {
            return {
              referenceId: refParam.toUpperCase(),
              receiptUrl: trimmed,
            };
          }
        }
      } catch {
        return null;
      }
    }

    const regex = new RegExp(`^(${prefix}[A-Z0-9]{6,20})$`, 'i');
    const match = trimmed.match(regex);
    if (match) {
      const ref = match[1].toUpperCase();
      return {
        referenceId: ref,
        receiptUrl: `https://receipt.${hostHint}.com/?id=${encodeURIComponent(ref)}`,
      };
    }

    return null;
  }

  async verifyTransaction(
    input: string,
    options: VerifyTransactionOptions
  ): Promise<NormalizedReceipt> {
    const parsed = this.parseInput(input);
    if (!parsed) {
      throw new AdapterInputError(`Input does not match ${this.provider} receipt format`);
    }

    if (this.sandboxMode) {
      return simulateSandboxVerification(this.provider, input, parsed, options.timeoutMs);
    }

    throw new TransientAdapterError(
      `${this.provider} live bank API integration requires merchant bank credentials`,
      503
    );
  }
}
