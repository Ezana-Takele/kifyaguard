import { describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { buildApp } from '../app.js';
import { InMemoryReferenceLockStore } from '../lib/redis.js';
import type {
  CreateVerificationParams,
  OrderContext,
  VerificationRecord,
  VerificationRepository,
} from '../services/verificationRepository.js';
import type { RetryJobPayload, RetryScheduler } from '../services/verificationService.js';

function createMockRepoAndPrisma() {
  const orders = new Map<string, OrderContext>();
  const locked = new Set<string>();
  let seq = 0;

  const mockRepo: VerificationRepository = {
    async findOrderWithContext(orderId, merchantId) {
      const ord = orders.get(orderId);
      return ord && ord.merchantId === merchantId ? ord : null;
    },
    async findActiveAccounts() {
      return ['1000234567891', '251911223344'];
    },
    async isReferenceLocked(provider, referenceId) {
      return locked.has(`${provider}:${referenceId}`);
    },
    async recordAttempt(params: CreateVerificationParams): Promise<VerificationRecord> {
      return {
        id: `ver_${++seq}`,
        ...params,
        verifiedAt: new Date(),
      };
    },
    async commitVerified(params): Promise<VerificationRecord> {
      locked.add(`${params.provider}:${params.referenceId}`);
      const ord = orders.get(params.orderId);
      if (ord) ord.status = 'VERIFIED';
      return {
        id: `ver_${++seq}`,
        ...params,
        status: 'VERIFIED',
        rejectionReason: null,
        verifiedAt: new Date(),
      };
    },
  };

  const mockPrisma = {
    staffUser: {
      findUnique: async () => ({ id: 'cashier_1' }),
    },
    order: {
      create: async ({ data }: { data: { merchantId: string; branchId: string; cashierId: string; expectedAmount: number; expiresAt: Date } }) => {
        const id = `order_${++seq}`;
        const createdAt = new Date();
        orders.set(id, {
          id,
          merchantId: data.merchantId,
          branchId: data.branchId,
          branchName: 'Bole Branch',
          cashierId: data.cashierId,
          cashierName: 'Selamawit T.',
          expectedAmount: Number(data.expectedAmount),
          status: 'PENDING',
          createdAt,
          expiresAt: data.expiresAt,
        });
        return {
          id,
          merchantId: data.merchantId,
          branchId: data.branchId,
          cashierId: data.cashierId,
          expectedAmount: data.expectedAmount,
          status: 'PENDING',
          createdAt,
          expiresAt: data.expiresAt,
          branch: { name: 'Bole Branch' },
          cashier: { name: 'Selamawit T.' },
        };
      },
    },
  } as unknown as PrismaClient;

  return { mockRepo, mockPrisma };
}

describe('Fastify API Routes & RBAC Integration', () => {
  it('enforces Cashier RBAC (blocks owner routes with 403) and handles order + 202 retry flow', async () => {
    const { mockRepo, mockPrisma } = createMockRepoAndPrisma();
    const queuedJobs: RetryJobPayload[] = [];
    const retryScheduler: RetryScheduler = {
      enqueueRetry: async (payload) => {
        queuedJobs.push(payload);
      },
    };

    const { app, verificationService } = await buildApp({
      config: {
        port: 3001,
        host: '127.0.0.1',
        jwtSecret: 'test-secret-key-at-least-32-characters',
        corsOrigin: '*',
        redisUrl: 'redis://localhost:6379',
        sandboxMode: true,
        adapterTimeoutMs: 4000,
        amountToleranceEtb: 0,
        orderWindowLookbackMinutes: 10,
        orderTtlMinutes: 30,
      },
      prisma: mockPrisma,
      lockStore: new InMemoryReferenceLockStore(),
      retryScheduler,
      verificationRepository: mockRepo,
    });

    const cashierToken = app.jwt.sign({
      userId: 'cashier_1',
      merchantId: 'merchant_1',
      branchId: 'branch_bole',
      branchName: 'Bole Branch',
      role: 'CASHIER',
      name: 'Selamawit T.',
      businessName: 'Tomoca Coffee',
    });

    // Cashier must be denied access to owner endpoints
    const forbiddenRes = await app.inject({
      method: 'GET',
      url: '/api/v1/dashboard/summary',
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    const forbiddenAccounts = await app.inject({
      method: 'GET',
      url: '/api/v1/accounts',
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(forbiddenAccounts.statusCode).toBe(403);

    // Cashier creates an order
    const createOrderRes = await app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      headers: { Authorization: `Bearer ${cashierToken}` },
      payload: { expectedAmount: 350 },
    });
    expect(createOrderRes.statusCode).toBe(201);
    const { order } = createOrderRes.json() as { order: { id: string; expectedAmount: number } };
    expect(order.expectedAmount).toBe(350);

    // Cashier submits a slow/503 bank receipt -> receives 202 Accepted + PENDING_RETRY
    const verifyTimeoutRes = await app.inject({
      method: 'POST',
      url: `/api/v1/orders/${order.id}/verify`,
      headers: { Authorization: `Bearer ${cashierToken}` },
      payload: { rawInput: 'https://mbreciept.cbe.com.et/?id=FT26TIMEOUTAPI1&amt=350' },
    });
    expect(verifyTimeoutRes.statusCode).toBe(202);
    const timeoutBody = verifyTimeoutRes.json() as { verification: { status: string } };
    expect(timeoutBody.verification.status).toBe('PENDING_RETRY');
    expect(queuedJobs).toHaveLength(1);

    // Execute queued BullMQ job -> resolves to VERIFIED
    const resolved = await verificationService.verifyOrder({
      ...queuedJobs[0],
      isRetry: true,
    });
    expect(resolved.status).toBe('VERIFIED');
    expect(resolved.settledAmount).toBe(350);

    await app.close();
  });
});
