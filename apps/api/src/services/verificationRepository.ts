import { Prisma, PrismaClient } from '@prisma/client';
import type { PaymentProvider, RejectionReason, VerificationStatus } from '@kifyaguard/shared';

export interface OrderContext {
  id: string;
  merchantId: string;
  branchId: string;
  branchName: string;
  cashierId: string;
  cashierName: string;
  expectedAmount: number;
  status: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED';
  createdAt: Date;
  expiresAt: Date;
}

export interface VerificationRecord {
  id: string;
  orderId: string;
  merchantId: string;
  provider: PaymentProvider;
  referenceId: string;
  rawQrOrUrl: string;
  claimedAmount: number;
  settledAmount: number | null;
  senderName: string | null;
  recipientAccount: string | null;
  txTimestamp: Date | null;
  status: VerificationStatus;
  rejectionReason: RejectionReason | null;
  verifiedAt: Date;
  diagnosticNote?: string;
}

export interface CreateVerificationParams {
  orderId: string;
  merchantId: string;
  provider: PaymentProvider;
  referenceId: string;
  rawQrOrUrl: string;
  claimedAmount: number;
  settledAmount: number | null;
  senderName: string | null;
  recipientAccount: string | null;
  txTimestamp: Date | null;
  status: VerificationStatus;
  rejectionReason: RejectionReason | null;
  nextOrderStatus?: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED';
}

export class DuplicateReferenceConstraintError extends Error {
  constructor(provider: string, referenceId: string) {
    super(`Reference ${provider}:${referenceId} is already locked`);
    this.name = 'DuplicateReferenceConstraintError';
  }
}

export interface VerificationRepository {
  findOrderWithContext(orderId: string, merchantId: string): Promise<OrderContext | null>;
  findActiveAccounts(merchantId: string, provider: PaymentProvider): Promise<string[]>;
  isReferenceLocked(provider: PaymentProvider, referenceId: string): Promise<boolean>;
  recordAttempt(params: CreateVerificationParams): Promise<VerificationRecord>;
  commitVerified(params: Omit<CreateVerificationParams, 'status' | 'rejectionReason'>): Promise<VerificationRecord>;
}

function mapVerificationRow(row: {
  id: string;
  orderId: string;
  merchantId: string;
  provider: PaymentProvider;
  referenceId: string;
  rawQrOrUrl: string;
  claimedAmount: Prisma.Decimal;
  settledAmount: Prisma.Decimal | null;
  senderName: string | null;
  recipientAccount: string | null;
  txTimestamp: Date | null;
  status: VerificationStatus;
  rejectionReason: string | null;
  verifiedAt: Date;
}): VerificationRecord {
  return {
    id: row.id,
    orderId: row.orderId,
    merchantId: row.merchantId,
    provider: row.provider,
    referenceId: row.referenceId,
    rawQrOrUrl: row.rawQrOrUrl,
    claimedAmount: Number(row.claimedAmount),
    settledAmount: row.settledAmount !== null ? Number(row.settledAmount) : null,
    senderName: row.senderName,
    recipientAccount: row.recipientAccount,
    txTimestamp: row.txTimestamp,
    status: row.status,
    rejectionReason: (row.rejectionReason as RejectionReason | null) ?? null,
    verifiedAt: row.verifiedAt,
  };
}

export class PrismaVerificationRepository implements VerificationRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findOrderWithContext(orderId: string, merchantId: string): Promise<OrderContext | null> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, merchantId },
      include: {
        branch: { select: { name: true } },
        cashier: { select: { name: true } },
      },
    });
    if (!order) return null;

    return {
      id: order.id,
      merchantId: order.merchantId,
      branchId: order.branchId,
      branchName: order.branch.name,
      cashierId: order.cashierId,
      cashierName: order.cashier.name,
      expectedAmount: Number(order.expectedAmount),
      status: order.status,
      createdAt: order.createdAt,
      expiresAt: order.expiresAt,
    };
  }

  async findActiveAccounts(merchantId: string, provider: PaymentProvider): Promise<string[]> {
    const accounts = await this.prisma.merchantAccount.findMany({
      where: { merchantId, provider, isActive: true },
      select: { accountNumber: true },
    });
    return accounts.map((a) => a.accountNumber);
  }

  async isReferenceLocked(provider: PaymentProvider, referenceId: string): Promise<boolean> {
    const existing = await this.prisma.lockedReference.findUnique({
      where: {
        provider_referenceId: {
          provider,
          referenceId,
        },
      },
      select: { id: true },
    });
    return existing !== null;
  }

  async recordAttempt(params: CreateVerificationParams): Promise<VerificationRecord> {
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.verification.create({
        data: {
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
        },
      });

      if (params.nextOrderStatus) {
        await tx.order.updateMany({
          where: {
            id: params.orderId,
            status: { not: 'VERIFIED' },
          },
          data: { status: params.nextOrderStatus },
        });
      }

      return row;
    });

    return mapVerificationRow(created);
  }

  async commitVerified(
    params: Omit<CreateVerificationParams, 'status' | 'rejectionReason'>
  ): Promise<VerificationRecord> {
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        await tx.lockedReference.create({
          data: {
            merchantId: params.merchantId,
            orderId: params.orderId,
            provider: params.provider,
            referenceId: params.referenceId,
          },
        });

        const row = await tx.verification.create({
          data: {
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
          },
        });

        await tx.order.update({
          where: { id: params.orderId },
          data: { status: 'VERIFIED' },
        });

        return row;
      });

      return mapVerificationRow(created);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new DuplicateReferenceConstraintError(params.provider, params.referenceId);
      }
      throw err;
    }
  }
}
