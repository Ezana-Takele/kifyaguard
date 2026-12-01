import type { FastifyInstance } from 'fastify';
import { DashboardFilterSchema, PAYMENT_PROVIDERS } from '@kifyaguard/shared';
import type { Prisma, PrismaClient } from '@prisma/client';
import { requireOwner } from '../plugins/auth.js';

function escapeCsv(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function registerDashboardRoutes(app: FastifyInstance, prisma: PrismaClient): void {
  app.get('/api/v1/dashboard/summary', { preHandler: [requireOwner] }, async (request, reply) => {
    const merchantId = request.user.merchantId;
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const [todayVerifications, pendingRetriesCount, branches] = await Promise.all([
      prisma.verification.findMany({
        where: {
          merchantId,
          verifiedAt: { gte: startOfDay },
        },
        select: {
          provider: true,
          status: true,
          claimedAmount: true,
          settledAmount: true,
        },
      }),
      prisma.verification.count({
        where: {
          merchantId,
          status: 'PENDING_RETRY',
          order: { status: 'PENDING' },
        },
      }),
      prisma.branch.findMany({
        where: { merchantId },
        select: { id: true, name: true, location: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    let verifiedEtbToday = 0;
    let verifiedCountToday = 0;
    let blockedFraudCountToday = 0;
    let fraudSavedEtbToday = 0;

    const railBreakdown: Record<string, { verifiedEtb: number; verifiedCount: number; rejectedCount: number }> = {};
    for (const p of PAYMENT_PROVIDERS) {
      railBreakdown[p] = { verifiedEtb: 0, verifiedCount: 0, rejectedCount: 0 };
    }

    for (const row of todayVerifications) {
      const claimed = Number(row.claimedAmount);
      const settled = row.settledAmount !== null ? Number(row.settledAmount) : 0;

      if (row.status === 'VERIFIED') {
        verifiedEtbToday += settled;
        verifiedCountToday += 1;
        railBreakdown[row.provider].verifiedEtb += settled;
        railBreakdown[row.provider].verifiedCount += 1;
      } else if (row.status === 'REJECTED') {
        blockedFraudCountToday += 1;
        fraudSavedEtbToday += claimed;
        railBreakdown[row.provider].rejectedCount += 1;
      }
    }

    return reply.send({
      summary: {
        verifiedEtbToday: Number(verifiedEtbToday.toFixed(2)),
        verifiedCountToday,
        blockedFraudCountToday,
        fraudSavedEtbToday: Number(fraudSavedEtbToday.toFixed(2)),
        pendingRetriesCount,
        railBreakdown,
      },
      branches,
    });
  });

  app.get('/api/v1/dashboard/verifications', { preHandler: [requireOwner] }, async (request, reply) => {
    const queryObj = request.query as Record<string, string | undefined>;
    const format = queryObj.format;
    const parsed = DashboardFilterSchema.safeParse(queryObj);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid filter parameters', issues: parsed.error.issues });
    }

    const { dateFrom, dateTo, branchId, provider, status, limit } = parsed.data;

    const where: Prisma.VerificationWhereInput = {
      merchantId: request.user.merchantId,
    };

    if (provider) where.provider = provider;
    if (status) where.status = status;
    if (branchId) {
      where.order = { branchId };
    }

    if (dateFrom || dateTo) {
      where.verifiedAt = {};
      if (dateFrom) {
        where.verifiedAt.gte = new Date(dateFrom);
      }
      if (dateTo) {
        const end = new Date(dateTo);
        end.setHours(23, 59, 59, 999);
        where.verifiedAt.lte = end;
      }
    }

    const rows = await prisma.verification.findMany({
      where,
      include: {
        order: {
          select: {
            id: true,
            branchId: true,
            cashierId: true,
            expectedAmount: true,
            branch: { select: { name: true } },
            cashier: { select: { name: true } },
          },
        },
      },
      orderBy: { verifiedAt: 'desc' },
      take: format === 'csv' ? 2000 : limit,
    });

    const mapped = rows.map((r) => ({
      id: r.id,
      orderId: r.orderId,
      branchId: r.order.branchId,
      branchName: r.order.branch.name,
      cashierId: r.order.cashierId,
      cashierName: r.order.cashier.name,
      provider: r.provider,
      referenceId: r.referenceId,
      rawQrOrUrl: r.rawQrOrUrl,
      claimedAmount: Number(r.claimedAmount),
      settledAmount: r.settledAmount !== null ? Number(r.settledAmount) : null,
      senderName: r.senderName,
      recipientAccount: r.recipientAccount,
      status: r.status,
      rejectionReason: r.rejectionReason,
      txTimestamp: r.txTimestamp ? r.txTimestamp.toISOString() : null,
      verifiedAt: r.verifiedAt.toISOString(),
    }));

    if (format === 'csv') {
      const headers = [
        'Verification ID',
        'Verified At',
        'Branch',
        'Cashier',
        'Provider',
        'Reference ID',
        'Status',
        'Rejection Reason',
        'Claimed ETB',
        'Settled ETB',
        'Sender Name',
        'Recipient Account',
        'Tx Timestamp',
      ];
      const csvLines = [
        headers.join(','),
        ...mapped.map((item) =>
          [
            item.id,
            item.verifiedAt,
            item.branchName,
            item.cashierName,
            item.provider,
            item.referenceId,
            item.status,
            item.rejectionReason ?? '',
            item.claimedAmount.toFixed(2),
            item.settledAmount !== null ? item.settledAmount.toFixed(2) : '',
            item.senderName ?? '',
            item.recipientAccount ?? '',
            item.txTimestamp ?? '',
          ]
            .map(escapeCsv)
            .join(',')
        ),
      ];

      reply.header('Content-Type', 'text/csv; charset=utf-8');
      reply.header(
        'Content-Disposition',
        `attachment; filename="kifyaguard-z-report-${new Date().toISOString().slice(0, 10)}.csv"`
      );
      return reply.send(csvLines.join('\n'));
    }

    return reply.send({ verifications: mapped });
  });
}
