import { beforeEach, describe, expect, it } from 'vitest';
import type { PaymentProvider, VerificationEventPayload } from '@kifyaguard/shared';
import { AdapterRegistry } from '../adapters/registry.js';
import { resetSandboxTracker } from '../adapters/sandboxSimulator.js';
import { InMemoryReferenceLockStore } from '../lib/redis.js';
import { SseHub } from '../services/sseHub.js';
import {
  DuplicateReferenceConstraintError,
  type CreateVerificationParams,
  type OrderContext,
  type VerificationRecord,
  type VerificationRepository,
} from '../services/verificationRepository.js';
import {
  VerificationService,
  accountMatches,
  type RetryJobPayload,
  type RetryScheduler,
} from '../services/verificationService.js';

class InMemoryVerificationRepo implements VerificationRepository {
  public orders = new Map<string, OrderContext>();
  public accounts = new Map<string, string[]>();
  public lockedRefs = new Set<string>();
  public verifications: VerificationRecord[] = [];
  private seq = 0;

  seedOrder(order: OrderContext) {
    this.orders.set(order.id, order);
  }

  seedAccount(merchantId: string, provider: PaymentProvider, accountNumber: string) {
    const key = `${merchantId}:${provider}`;
    const existing = this.accounts.get(key) ?? [];
    existing.push(accountNumber);
    this.accounts.set(key, existing);
  }

  async findOrderWithContext(orderId: string, merchantId: string): Promise<OrderContext | null> {
    const order = this.orders.get(orderId);
    if (!order || order.merchantId !== merchantId) return null;
    return { ...order };
  }

  async findActiveAccounts(merchantId: string, provider: PaymentProvider): Promise<string[]> {
    return this.accounts.get(`${merchantId}:${provider}`) ?? [];
  }

  async isReferenceLocked(provider: PaymentProvider, referenceId: string): Promise<boolean> {
    return this.lockedRefs.has(`${provider}:${referenceId}`);
  }

  async recordAttempt(params: CreateVerificationParams): Promise<VerificationRecord> {
    const record: VerificationRecord = {
      id: `ver_${++this.seq}`,
      orderId: params.orderId,
      merchantId: params.merchantId,
      provider: params.provider,
      referenceId: params.referenceId,
      rawQrOrUrl: params.rawQrOrUrl,
      claimedAmount: params.claimedAmount,
      settledAmount: params.settledAmount,
      senderName: params.senderName,
      recipientAccount: params.recipientAccount,
      txTimestamp: params.txTimestamp,
      status: params.status,
      rejectionReason: params.rejectionReason,
      verifiedAt: new Date(),
    };
    this.verifications.push(record);
    if (params.nextOrderStatus) {
      const ord = this.orders.get(params.orderId);
      if (ord && ord.status !== 'VERIFIED') {
        ord.status = params.nextOrderStatus;
      }
    }
    return record;
  }

  async commitVerified(
    params: Omit<CreateVerificationParams, 'status' | 'rejectionReason'>
  ): Promise<VerificationRecord> {
    const lockKey = `${params.provider}:${params.referenceId}`;
    if (this.lockedRefs.has(lockKey)) {
      throw new DuplicateReferenceConstraintError(params.provider, params.referenceId);
    }
    this.lockedRefs.add(lockKey);

    const record: VerificationRecord = {
      id: `ver_${++this.seq}`,
      orderId: params.orderId,
      merchantId: params.merchantId,
      provider: params.provider,
      referenceId: params.referenceId,
      rawQrOrUrl: params.rawQrOrUrl,
      claimedAmount: params.claimedAmount,
      settledAmount: params.settledAmount,
      senderName: params.senderName,
      recipientAccount: params.recipientAccount,
      txTimestamp: params.txTimestamp,
      status: 'VERIFIED',
      rejectionReason: null,
      verifiedAt: new Date(),
    };
    this.verifications.push(record);

    const ord = this.orders.get(params.orderId);
    if (ord) {
      ord.status = 'VERIFIED';
    }
    return record;
  }
}

class CapturingSseHub extends SseHub {
  public events: VerificationEventPayload[] = [];

  override broadcast(payload: VerificationEventPayload): void {
    this.events.push(payload);
    super.broadcast(payload);
  }
}

class InMemoryRetryScheduler implements RetryScheduler {
  public queued: RetryJobPayload[] = [];

  async enqueueRetry(payload: RetryJobPayload): Promise<void> {
    this.queued.push(payload);
  }
}

describe('4-Point Fraud & Anti-Collusion VerificationService', () => {
  let repo: InMemoryVerificationRepo;
  let lockStore: InMemoryReferenceLockStore;
  let sseHub: CapturingSseHub;
  let retryScheduler: InMemoryRetryScheduler;
  let service: VerificationService;

  const createOrder = (id: string, expectedAmount = 480): OrderContext => {
    const now = new Date();
    return {
      id,
      merchantId: 'merchant_1',
      branchId: 'branch_bole',
      branchName: 'Bole Branch',
      cashierId: 'cashier_1',
      cashierName: 'Selamawit T.',
      expectedAmount,
      status: 'PENDING',
      createdAt: now,
      expiresAt: new Date(now.getTime() + 30 * 60 * 1000),
    };
  };

  beforeEach(() => {
    resetSandboxTracker();
    repo = new InMemoryVerificationRepo();
    lockStore = new InMemoryReferenceLockStore();
    sseHub = new CapturingSseHub();
    retryScheduler = new InMemoryRetryScheduler();
    service = new VerificationService(
      repo,
      lockStore,
      new AdapterRegistry(true),
      sseHub,
      retryScheduler,
      {
        adapterTimeoutMs: 4000,
        amountToleranceEtb: 0,
        orderWindowLookbackMinutes: 10,
      }
    );

    repo.seedAccount('merchant_1', 'CBE', '1000234567891');
    repo.seedAccount('merchant_1', 'TELEBIRR', '251911223344');
  });

  it('verifies a valid CBE QR payment and emits SSE VERIFIED event', async () => {
    repo.seedOrder(createOrder('order_cbe_1', 480));

    const res = await service.verifyOrder({
      orderId: 'order_cbe_1',
      merchantId: 'merchant_1',
      rawInput: 'https://mbreciept.cbe.com.et/?id=FT26VALID1001&amt=480',
    });

    expect(res.status).toBe('VERIFIED');
    expect(res.provider).toBe('CBE');
    expect(res.referenceId).toBe('FT26VALID1001');
    expect(res.settledAmount).toBe(480);
    expect(repo.orders.get('order_cbe_1')?.status).toBe('VERIFIED');
    expect(sseHub.events).toHaveLength(1);
    expect(sseHub.events[0].status).toBe('VERIFIED');
  });

  it('verifies a valid Telebirr payment', async () => {
    repo.seedOrder(createOrder('order_tb_1', 1250));

    const res = await service.verifyOrder({
      orderId: 'order_tb_1',
      merchantId: 'merchant_1',
      rawInput: 'https://transactioninfo.ethiotelecom.et/receipt/TB26VALID8899?amt=1250',
    });

    expect(res.status).toBe('VERIFIED');
    expect(res.provider).toBe('TELEBIRR');
    expect(res.referenceId).toBe('TB26VALID8899');
    expect(res.settledAmount).toBe(1250);
  });

  it('enforces atomic duplicate-reference lock under concurrent race condition (1 success, 1 DUPLICATE_REFERENCE)', async () => {
    repo.seedOrder(createOrder('order_race_1', 500));
    repo.seedOrder(createOrder('order_race_2', 500));

    const sharedPayload = 'https://mbreciept.cbe.com.et/?id=FT26VALIDRACE1&amt=500';

    const [resultA, resultB] = await Promise.all([
      service.verifyOrder({
        orderId: 'order_race_1',
        merchantId: 'merchant_1',
        rawInput: sharedPayload,
      }),
      service.verifyOrder({
        orderId: 'order_race_2',
        merchantId: 'merchant_1',
        rawInput: sharedPayload,
      }),
    ]);

    const statuses = [resultA.status, resultB.status].sort();
    expect(statuses).toEqual(['REJECTED', 'VERIFIED']);

    const rejected = resultA.status === 'REJECTED' ? resultA : resultB;
    expect(rejected.rejectionReason).toBe('DUPLICATE_REFERENCE');
    expect(repo.lockedRefs.size).toBe(1);
  });

  it('rejects tampered/lower settled amount with AMOUNT_TOO_LOW', async () => {
    repo.seedOrder(createOrder('order_amt_1', 1000));

    const res = await service.verifyOrder({
      orderId: 'order_amt_1',
      merchantId: 'merchant_1',
      rawInput: 'https://mbreciept.cbe.com.et/?id=FT26EDITED991&amt=1000',
    });

    expect(res.status).toBe('REJECTED');
    expect(res.rejectionReason).toBe('AMOUNT_TOO_LOW');
    expect(res.settledAmount).toBeLessThan(1000);
  });

  it('rejects transfer to unauthorized account with WRONG_RECIPIENT', async () => {
    repo.seedOrder(createOrder('order_rec_1', 450));

    const res = await service.verifyOrder({
      orderId: 'order_rec_1',
      merchantId: 'merchant_1',
      rawInput: 'https://mbreciept.cbe.com.et/?id=FT26WRONGACC12&amt=450',
    });

    expect(res.status).toBe('REJECTED');
    expect(res.rejectionReason).toBe('WRONG_RECIPIENT');
  });

  it('rejects old receipt outside order timestamp window with EXPIRED_RECEIPT', async () => {
    repo.seedOrder(createOrder('order_exp_1', 300));

    const res = await service.verifyOrder({
      orderId: 'order_exp_1',
      merchantId: 'merchant_1',
      rawInput: 'https://mbreciept.cbe.com.et/?id=FT26EXPIRED55&amt=300',
    });

    expect(res.status).toBe('REJECTED');
    expect(res.rejectionReason).toBe('EXPIRED_RECEIPT');
  });

  it('returns PENDING_RETRY on bank timeout/503, enqueues BullMQ retry, and resolves to VERIFIED on retry', async () => {
    repo.seedOrder(createOrder('order_retry_1', 620));
    const payload = 'https://mbreciept.cbe.com.et/?id=FT26TIMEOUT777&amt=620';

    // Attempt 1: simulated bank 503/timeout -> PENDING_RETRY + enqueue
    const initial = await service.verifyOrder({
      orderId: 'order_retry_1',
      merchantId: 'merchant_1',
      rawInput: payload,
    });

    expect(initial.status).toBe('PENDING_RETRY');
    expect(retryScheduler.queued).toHaveLength(1);
    expect(retryScheduler.queued[0].orderId).toBe('order_retry_1');
    expect(sseHub.events[0].status).toBe('PENDING_RETRY');

    // Attempt 2: simulated BullMQ worker runs queued retry job
    const job = retryScheduler.queued[0];
    const retried = await service.verifyOrder({
      ...job,
      isRetry: true,
    });

    expect(retried.status).toBe('VERIFIED');
    expect(retried.settledAmount).toBe(620);
    expect(repo.orders.get('order_retry_1')?.status).toBe('VERIFIED');
    expect(sseHub.events[1].status).toBe('VERIFIED');
  });

  it('verifies against custom inserted receiving account and rejects payment sent to any other account', async () => {
    repo.seedAccount('merchant_1', 'MPESA', '0799887766');
    repo.seedOrder(createOrder('order_custom_ok', 200));
    repo.seedOrder(createOrder('order_custom_bad', 200));

    // Matches newly inserted 0799887766 (normalized to 251799887766)
    const ok = await service.verifyOrder({
      orderId: 'order_custom_ok',
      merchantId: 'merchant_1',
      rawInput: 'https://receipt.mpesa.com/?id=MP26VALID101&amt=200&to=251799887766',
    });
    expect(ok.status).toBe('VERIFIED');
    expect(ok.provider).toBe('MPESA');

    // Paid to a different M-Pesa number -> blocked with WRONG_RECIPIENT
    const bad = await service.verifyOrder({
      orderId: 'order_custom_bad',
      merchantId: 'merchant_1',
      rawInput: 'https://receipt.mpesa.com/?id=MP26VALID102&amt=200&to=251700112233',
    });
    expect(bad.status).toBe('REJECTED');
    expect(bad.rejectionReason).toBe('WRONG_RECIPIENT');
  });

  it('enforces DB unique constraint fallback even if Redis lock store is empty', async () => {
    repo.seedOrder(createOrder('order_db_1', 400));
    repo.seedOrder(createOrder('order_db_2', 400));

    const payload = 'https://mbreciept.cbe.com.et/?id=FT26VALIDDB99&amt=400';
    const first = await service.verifyOrder({
      orderId: 'order_db_1',
      merchantId: 'merchant_1',
      rawInput: payload,
    });
    expect(first.status).toBe('VERIFIED');

    // Simulate Redis lock TTL expiry (>24h) while DB locked_references persists
    lockStore.clear();

    const second = await service.verifyOrder({
      orderId: 'order_db_2',
      merchantId: 'merchant_1',
      rawInput: payload,
    });
    expect(second.status).toBe('REJECTED');
    expect(second.rejectionReason).toBe('DUPLICATE_REFERENCE');
  });

  it('matches masked bank/Telebirr accounts safely and rejects mismatched masks', () => {
    expect(accountMatches('TELEBIRR', '0901091629', '2519****1629')).toBe(true);
    expect(accountMatches('TELEBIRR', '0901091629', '2519****9999')).toBe(false);
    expect(accountMatches('CBE', '1000287786526', '1****6526')).toBe(true);
    expect(accountMatches('CBE', '1000287786526', '1****0000')).toBe(false);
    expect(accountMatches('CBE', '1000287786526', '***')).toBe(false);
  });
});
