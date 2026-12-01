import type {
  PaymentProvider,
  RejectionReason,
  VerificationEventPayload,
} from '@kifyaguard/shared';
import { AdapterRegistry } from '../adapters/registry.js';
import { AdapterInputError, TransientAdapterError } from '../adapters/types.js';
import type { ReferenceLockStore } from '../lib/redis.js';
import type { SseHub } from './sseHub.js';
import {
  DuplicateReferenceConstraintError,
  type OrderContext,
  type VerificationRecord,
  type VerificationRepository,
} from './verificationRepository.js';

export interface RetryJobPayload {
  orderId: string;
  merchantId: string;
  rawInput: string;
  provider?: PaymentProvider;
}

export interface RetryScheduler {
  enqueueRetry(payload: RetryJobPayload, delayMs?: number): Promise<void>;
}

export interface VerifyOrderRequest {
  orderId: string;
  merchantId: string;
  rawInput: string;
  provider?: PaymentProvider;
  isRetry?: boolean;
}

export interface VerificationServiceOptions {
  adapterTimeoutMs: number;
  amountToleranceEtb: number;
  orderWindowLookbackMinutes: number;
}

export class OrderNotFoundError extends Error {
  constructor(orderId: string) {
    super(`Order ${orderId} not found`);
    this.name = 'OrderNotFoundError';
  }
}

export function normalizeAccountNumber(provider: PaymentProvider, account: string): string {
  const cleaned = account.replace(/[\s\-()]/g, '').trim();
  if (provider === 'TELEBIRR' || provider === 'MPESA') {
    if (cleaned.startsWith('+251')) return cleaned.slice(1);
    if (cleaned.startsWith('09') && cleaned.length >= 10) return `251${cleaned.slice(1)}`;
    if (cleaned.startsWith('07') && cleaned.length >= 10) return `251${cleaned.slice(1)}`;
    if (cleaned.startsWith('9') && cleaned.length === 9) return `251${cleaned}`;
    if (cleaned.startsWith('7') && cleaned.length === 9) return `251${cleaned}`;
  }
  return cleaned.toUpperCase();
}

/**
 * Matches a merchant's registered account against a receipt's recipient account.
 * Supports masked digits returned by real Ethiopian bank/Telebirr portals (e.g. "2519****1629" or "1****6526")
 * while requiring exact matching when unmasked.
 */
export function accountMatches(
  provider: PaymentProvider,
  registeredAccount: string,
  receiptAccount: string
): boolean {
  const normRegistered = normalizeAccountNumber(provider, registeredAccount);
  const normReceipt = normalizeAccountNumber(provider, receiptAccount);

  if (!normReceipt.includes('*')) {
    return normRegistered === normReceipt;
  }

  // Require at least 4 visible (non-wildcard) characters to prevent overly broad masks
  const visibleChars = normReceipt.replace(/\*/g, '');
  if (visibleChars.length < 4) {
    return false;
  }

  const escapedParts = normReceipt.split(/\*+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const wildcardRegex = new RegExp(`^${escapedParts.join('.*')}$`, 'i');
  return wildcardRegex.test(normRegistered);
}

export class VerificationService {
  constructor(
    private readonly repo: VerificationRepository,
    private readonly lockStore: ReferenceLockStore,
    private readonly adapters: AdapterRegistry,
    private readonly sseHub: SseHub,
    private readonly retryScheduler: RetryScheduler | null,
    private readonly options: VerificationServiceOptions
  ) {}

  async verifyOrder(req: VerifyOrderRequest): Promise<VerificationRecord> {
    const order = await this.repo.findOrderWithContext(req.orderId, req.merchantId);
    if (!order) {
      throw new OrderNotFoundError(req.orderId);
    }

    const adapter = this.adapters.detectAdapter(req.rawInput, req.provider);
    if (!adapter) {
      const fallbackProvider = req.provider ?? 'CBE';
      const fallbackRef = this.extractFallbackRef(req.rawInput);
      return this.rejectAndBroadcast(order, {
        provider: fallbackProvider,
        referenceId: fallbackRef,
        rawQrOrUrl: req.rawInput,
        settledAmount: null,
        senderName: null,
        recipientAccount: null,
        txTimestamp: null,
        rejectionReason: 'INVALID_RECEIPT',
      });
    }

    const parsed = adapter.parseInput(req.rawInput);
    if (!parsed) {
      return this.rejectAndBroadcast(order, {
        provider: adapter.provider,
        referenceId: this.extractFallbackRef(req.rawInput),
        rawQrOrUrl: req.rawInput,
        settledAmount: null,
        senderName: null,
        recipientAccount: null,
        txTimestamp: null,
        rejectionReason: 'INVALID_RECEIPT',
      });
    }

    const provider = adapter.provider;
    const referenceId = parsed.referenceId.toUpperCase();

    if (order.status === 'VERIFIED') {
      return this.rejectAndBroadcast(order, {
        provider,
        referenceId,
        rawQrOrUrl: req.rawInput,
        settledAmount: null,
        senderName: null,
        recipientAccount: null,
        txTimestamp: null,
        rejectionReason: 'ORDER_ALREADY_SETTLED',
      });
    }

    const now = new Date();
    if (order.status === 'EXPIRED' || order.expiresAt.getTime() < now.getTime()) {
      return this.rejectAndBroadcast(
        order,
        {
          provider,
          referenceId,
          rawQrOrUrl: req.rawInput,
          settledAmount: null,
          senderName: null,
          recipientAccount: null,
          txTimestamp: null,
          rejectionReason: 'ORDER_EXPIRED',
        },
        'EXPIRED'
      );
    }

    // Check 4 (Part A): Acquire atomic Redis lock before adapter/DB work to block concurrent collusion races
    const lockAcquired = await this.lockStore.acquireLock(provider, referenceId, 86400);
    if (!lockAcquired) {
      return this.rejectAndBroadcast(order, {
        provider,
        referenceId,
        rawQrOrUrl: req.rawInput,
        settledAmount: null,
        senderName: null,
        recipientAccount: null,
        txTimestamp: null,
        rejectionReason: 'DUPLICATE_REFERENCE',
      });
    }

    // Check 4 (Part B): Fast DB check in case lock expired (>24h) while reference was already permanently redeemed
    const alreadyRedeemed = await this.repo.isReferenceLocked(provider, referenceId);
    if (alreadyRedeemed) {
      return this.rejectAndBroadcast(order, {
        provider,
        referenceId,
        rawQrOrUrl: req.rawInput,
        settledAmount: null,
        senderName: null,
        recipientAccount: null,
        txTimestamp: null,
        rejectionReason: 'DUPLICATE_REFERENCE',
      });
    }

    let receipt;
    try {
      const breaker = this.adapters.getCircuitBreaker(provider);
      const executeAttempt = () =>
        breaker.execute(() =>
          adapter.verifyTransaction(req.rawInput, {
            timeoutMs: this.options.adapterTimeoutMs,
          })
        );

      try {
        receipt = await executeAttempt();
      } catch (firstErr) {
        if (
          !req.isRetry &&
          this.retryScheduler === null &&
          firstErr instanceof TransientAdapterError &&
          firstErr.statusCode !== 504
        ) {
          await new Promise((resolve) => setTimeout(resolve, 250));
          receipt = await executeAttempt();
        } else {
          throw firstErr;
        }
      }
    } catch (err) {
      // Release lock so retry or subsequent valid check can proceed
      await this.lockStore.releaseLock(provider, referenceId);

      if (err instanceof TransientAdapterError) {
        const pendingRecord = await this.repo.recordAttempt({
          orderId: order.id,
          merchantId: order.merchantId,
          provider,
          referenceId,
          rawQrOrUrl: req.rawInput,
          claimedAmount: order.expectedAmount,
          settledAmount: null,
          senderName: null,
          recipientAccount: null,
          txTimestamp: null,
          status: 'PENDING_RETRY',
          rejectionReason: null,
          nextOrderStatus: 'PENDING',
        });

        this.emitSse(order, pendingRecord);

        if (!req.isRetry && this.retryScheduler) {
          await this.retryScheduler.enqueueRetry({
            orderId: order.id,
            merchantId: order.merchantId,
            rawInput: req.rawInput,
            provider,
          });
        }

        return {
          ...pendingRecord,
          diagnosticNote: err.message,
        };
      }

      if (err instanceof AdapterInputError) {
        return this.rejectAndBroadcast(order, {
          provider,
          referenceId,
          rawQrOrUrl: req.rawInput,
          settledAmount: null,
          senderName: null,
          recipientAccount: null,
          txTimestamp: null,
          rejectionReason: 'INVALID_RECEIPT',
          diagnosticNote: err.message,
        });
      }

      throw err;
    }

    // Check 1: Recipient Match against active merchant accounts for this provider
    const activeAccounts = await this.repo.findActiveAccounts(order.merchantId, provider);
    const recipientMatches = activeAccounts.some((acc) =>
      accountMatches(provider, acc, receipt.recipientAccount)
    );

    if (!recipientMatches) {
      await this.lockStore.releaseLock(provider, referenceId);
      return this.rejectAndBroadcast(order, {
        provider,
        referenceId,
        rawQrOrUrl: req.rawInput,
        settledAmount: receipt.settledAmount,
        senderName: receipt.senderName,
        recipientAccount: receipt.recipientAccount,
        txTimestamp: receipt.txTimestamp,
        rejectionReason: 'WRONG_RECIPIENT',
      });
    }

    // Check 2: Amount Match (settledAmount + tolerance >= expectedAmount)
    if (receipt.settledAmount + this.options.amountToleranceEtb < order.expectedAmount) {
      await this.lockStore.releaseLock(provider, referenceId);
      return this.rejectAndBroadcast(order, {
        provider,
        referenceId,
        rawQrOrUrl: req.rawInput,
        settledAmount: receipt.settledAmount,
        senderName: receipt.senderName,
        recipientAccount: receipt.recipientAccount,
        txTimestamp: receipt.txTimestamp,
        rejectionReason: 'AMOUNT_TOO_LOW',
      });
    }

    // Check 3: Timestamp Window (not older than order.createdAt - lookbackMinutes)
    const lookbackMs = this.options.orderWindowLookbackMinutes * 60 * 1000;
    const earliestAllowed = order.createdAt.getTime() - lookbackMs;
    const latestAllowed = order.expiresAt.getTime() + 5 * 60 * 1000;
    const txTime = receipt.txTimestamp.getTime();

    if (txTime < earliestAllowed || txTime > latestAllowed) {
      await this.lockStore.releaseLock(provider, referenceId);
      return this.rejectAndBroadcast(order, {
        provider,
        referenceId,
        rawQrOrUrl: req.rawInput,
        settledAmount: receipt.settledAmount,
        senderName: receipt.senderName,
        recipientAccount: receipt.recipientAccount,
        txTimestamp: receipt.txTimestamp,
        rejectionReason: 'EXPIRED_RECEIPT',
      });
    }

    // Check 4 (Part C): Atomic PostgreSQL commit with UNIQUE(provider, reference_id) constraint
    try {
      const verifiedRecord = await this.repo.commitVerified({
        orderId: order.id,
        merchantId: order.merchantId,
        provider,
        referenceId,
        rawQrOrUrl: req.rawInput,
        claimedAmount: order.expectedAmount,
        settledAmount: receipt.settledAmount,
        senderName: receipt.senderName,
        recipientAccount: receipt.recipientAccount,
        txTimestamp: receipt.txTimestamp,
      });

      this.emitSse(order, verifiedRecord);
      return verifiedRecord;
    } catch (err) {
      if (err instanceof DuplicateReferenceConstraintError) {
        return this.rejectAndBroadcast(order, {
          provider,
          referenceId,
          rawQrOrUrl: req.rawInput,
          settledAmount: receipt.settledAmount,
          senderName: receipt.senderName,
          recipientAccount: receipt.recipientAccount,
          txTimestamp: receipt.txTimestamp,
          rejectionReason: 'DUPLICATE_REFERENCE',
        });
      }
      await this.lockStore.releaseLock(provider, referenceId);
      throw err;
    }
  }

  private async rejectAndBroadcast(
    order: OrderContext,
    details: {
      provider: PaymentProvider;
      referenceId: string;
      rawQrOrUrl: string;
      settledAmount: number | null;
      senderName: string | null;
      recipientAccount: string | null;
      txTimestamp: Date | null;
      rejectionReason: RejectionReason;
      diagnosticNote?: string;
    },
    nextOrderStatus: 'REJECTED' | 'EXPIRED' = 'REJECTED'
  ): Promise<VerificationRecord> {
    const record = await this.repo.recordAttempt({
      orderId: order.id,
      merchantId: order.merchantId,
      provider: details.provider,
      referenceId: details.referenceId,
      rawQrOrUrl: details.rawQrOrUrl,
      claimedAmount: order.expectedAmount,
      settledAmount: details.settledAmount,
      senderName: details.senderName,
      recipientAccount: details.recipientAccount,
      txTimestamp: details.txTimestamp,
      status: 'REJECTED',
      rejectionReason: details.rejectionReason,
      nextOrderStatus,
    });

    this.emitSse(order, record);
    return details.diagnosticNote ? { ...record, diagnosticNote: details.diagnosticNote } : record;
  }

  private emitSse(order: OrderContext, record: VerificationRecord): void {
    const event: VerificationEventPayload = {
      type: 'VERIFICATION_UPDATE',
      verificationId: record.id,
      orderId: record.orderId,
      merchantId: record.merchantId,
      branchId: order.branchId,
      branchName: order.branchName,
      cashierId: order.cashierId,
      cashierName: order.cashierName,
      provider: record.provider,
      referenceId: record.referenceId,
      claimedAmount: record.claimedAmount,
      settledAmount: record.settledAmount,
      senderName: record.senderName,
      recipientAccount: record.recipientAccount,
      status: record.status,
      rejectionReason: record.rejectionReason,
      txTimestamp: record.txTimestamp ? record.txTimestamp.toISOString() : null,
      verifiedAt: record.verifiedAt.toISOString(),
    };
    this.sseHub.broadcast(event);
  }

  private extractFallbackRef(rawInput: string): string {
    const cleaned = rawInput.trim().replace(/\s+/g, '');
    if (cleaned.length === 0) return 'UNKNOWN';
    return cleaned.slice(0, 48).toUpperCase();
  }
}
