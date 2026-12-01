import type { PaymentProvider } from '@kifyaguard/shared';

export interface ParsedInput {
  referenceId: string;
  receiptUrl?: string;
}

export interface NormalizedReceipt {
  provider: PaymentProvider;
  referenceId: string;
  settledAmount: number;
  senderName: string;
  recipientAccount: string;
  txTimestamp: Date;
  rawReceiptUrl?: string;
}

export interface VerifyTransactionOptions {
  timeoutMs: number;
}

export interface PaymentRailAdapter {
  readonly provider: PaymentProvider;
  parseInput(input: string): ParsedInput | null;
  verifyTransaction(input: string, options: VerifyTransactionOptions): Promise<NormalizedReceipt>;
}

export class AdapterInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdapterInputError';
  }
}

export class TransientAdapterError extends Error {
  public readonly statusCode?: number;

  constructor(message: string, statusCode?: number) {
    super(message);
    this.name = 'TransientAdapterError';
    this.statusCode = statusCode;
  }
}
