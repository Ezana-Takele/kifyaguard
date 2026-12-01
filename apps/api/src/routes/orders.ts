import type { FastifyInstance } from 'fastify';
import { CreateOrderSchema, VerifyOrderSchema } from '@kifyaguard/shared';
import type { PrismaClient } from '@prisma/client';
import { requireAuth } from '../plugins/auth.js';
import { OrderNotFoundError, VerificationService } from '../services/verificationService.js';

export function registerOrderRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
  verificationService: VerificationService,
  orderTtlMinutes: number
): void {
  app.post('/api/v1/orders', { preHandler: [requireAuth] }, async (request, reply) => {
    const parsed = CreateOrderSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid order payload', issues: parsed.error.issues });
    }

    let branchId = request.user.branchId;
    if (!branchId) {
      const firstBranch = await prisma.branch.findFirst({
        where: { merchantId: request.user.merchantId },
        select: { id: true },
      });
      if (!firstBranch) {
        return reply.code(400).send({ error: 'Merchant has no active branch configured' });
      }
      branchId = firstBranch.id;
    }

    // Resolve valid staff user id for owner-created test orders if needed
    let cashierId = request.user.userId;
    const staffExists = await prisma.staffUser.findUnique({
      where: { id: cashierId },
      select: { id: true },
    });
    if (!staffExists) {
      const fallbackStaff = await prisma.staffUser.findFirst({
        where: { merchantId: request.user.merchantId, isActive: true },
        select: { id: true },
      });
      if (!fallbackStaff) {
        return reply.code(400).send({ error: 'No active staff user found' });
      }
      cashierId = fallbackStaff.id;
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + orderTtlMinutes * 60 * 1000);

    const order = await prisma.order.create({
      data: {
        merchantId: request.user.merchantId,
        branchId,
        cashierId,
        expectedAmount: parsed.data.expectedAmount,
        status: 'PENDING',
        expiresAt,
      },
      include: {
        branch: { select: { name: true } },
        cashier: { select: { name: true } },
      },
    });

    return reply.code(201).send({
      order: {
        id: order.id,
        merchantId: order.merchantId,
        branchId: order.branchId,
        branchName: order.branch.name,
        cashierId: order.cashierId,
        cashierName: order.cashier.name,
        expectedAmount: Number(order.expectedAmount),
        status: order.status,
        createdAt: order.createdAt.toISOString(),
        expiresAt: order.expiresAt.toISOString(),
      },
    });
  });

  app.get('/api/v1/orders/:id', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const order = await prisma.order.findFirst({
      where: {
        id,
        merchantId: request.user.merchantId,
      },
      include: {
        branch: { select: { name: true } },
        cashier: { select: { name: true } },
        verifications: {
          orderBy: { verifiedAt: 'desc' },
          take: 5,
        },
      },
    });

    if (!order) {
      return reply.code(404).send({ error: 'Order not found' });
    }

    return reply.send({
      order: {
        id: order.id,
        merchantId: order.merchantId,
        branchId: order.branchId,
        branchName: order.branch.name,
        cashierId: order.cashierId,
        cashierName: order.cashier.name,
        expectedAmount: Number(order.expectedAmount),
        status: order.status,
        createdAt: order.createdAt.toISOString(),
        expiresAt: order.expiresAt.toISOString(),
        verifications: order.verifications.map((v) => ({
          id: v.id,
          provider: v.provider,
          referenceId: v.referenceId,
          claimedAmount: Number(v.claimedAmount),
          settledAmount: v.settledAmount !== null ? Number(v.settledAmount) : null,
          senderName: v.senderName,
          recipientAccount: v.recipientAccount,
          status: v.status,
          rejectionReason: v.rejectionReason,
          txTimestamp: v.txTimestamp ? v.txTimestamp.toISOString() : null,
          verifiedAt: v.verifiedAt.toISOString(),
        })),
      },
    });
  });

  app.post('/api/v1/orders/:id/verify', { preHandler: [requireAuth] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = VerifyOrderSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid verification payload', issues: parsed.error.issues });
    }

    try {
      const record = await verificationService.verifyOrder({
        orderId: id,
        merchantId: request.user.merchantId,
        rawInput: parsed.data.rawInput,
        provider: parsed.data.provider,
      });

      const statusCode = record.status === 'PENDING_RETRY' ? 202 : 200;
      return reply.code(statusCode).send({
        verification: {
          ...record,
          txTimestamp: record.txTimestamp ? record.txTimestamp.toISOString() : null,
          verifiedAt: record.verifiedAt.toISOString(),
        },
      });
    } catch (err) {
      if (err instanceof OrderNotFoundError) {
        return reply.code(404).send({ error: err.message });
      }
      throw err;
    }
  });
}
