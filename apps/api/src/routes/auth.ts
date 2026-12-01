import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import {
  CashierLoginSchema,
  OwnerLoginSchema,
  OwnerRegisterSchema,
  type AuthSessionUser,
} from '@kifyaguard/shared';
import type { PrismaClient } from '@prisma/client';
import { requireAuth } from '../plugins/auth.js';

async function isPinInUse(prisma: PrismaClient, pin: string): Promise<boolean> {
  const activeStaff = await prisma.staffUser.findMany({
    where: { isActive: true },
    select: { pinHash: true },
  });
  for (const s of activeStaff) {
    if (await bcrypt.compare(pin, s.pinHash)) return true;
  }
  return false;
}

export function registerAuthRoutes(app: FastifyInstance, prisma: PrismaClient): void {
  app.get('/api/v1/auth/branches', async (_request, reply) => {
    const branches = await prisma.branch.findMany({
      select: {
        id: true,
        name: true,
        location: true,
        merchant: {
          select: { businessName: true },
        },
      },
      orderBy: { name: 'asc' },
    });

    return reply.send({
      branches: branches.map((b) => ({
        id: b.id,
        name: b.name,
        location: b.location,
        businessName: b.merchant.businessName,
      })),
    });
  });

  app.post('/api/v1/auth/owner/login', async (request, reply) => {
    const parsed = OwnerLoginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid email or password format', issues: parsed.error.issues });
    }

    const { email, password } = parsed.data;
    const merchant = await prisma.merchant.findUnique({
      where: { ownerEmail: email.toLowerCase().trim() },
      include: {
        staffUsers: {
          where: { role: 'OWNER', isActive: true },
          take: 1,
        },
      },
    });

    if (!merchant) {
      return reply.code(401).send({ error: 'Invalid credentials' });
    }

    const passwordValid = await bcrypt.compare(password, merchant.passwordHash);
    if (!passwordValid) {
      return reply.code(401).send({ error: 'Invalid credentials' });
    }

    const ownerStaff = merchant.staffUsers[0];
    const userPayload: AuthSessionUser = {
      userId: ownerStaff?.id ?? merchant.id,
      merchantId: merchant.id,
      branchId: null,
      branchName: null,
      role: 'OWNER',
      name: ownerStaff?.name ?? 'Merchant Owner',
      businessName: merchant.businessName,
    };

    const token = app.jwt.sign(userPayload);
    return reply.send({ token, user: userPayload });
  });

  app.post('/api/v1/auth/owner/register', async (request, reply) => {
    const parsed = OwnerRegisterSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid registration details', issues: parsed.error.issues });
    }

    const data = parsed.data;
    const normalizedEmail = data.ownerEmail.toLowerCase().trim();

    const existingMerchant = await prisma.merchant.findUnique({
      where: { ownerEmail: normalizedEmail },
      select: { id: true },
    });
    if (existingMerchant) {
      return reply.code(409).send({ error: 'An account with this email already exists' });
    }

    if (await isPinInUse(prisma, data.cashierPin)) {
      return reply.code(409).send({
        error: 'This cashier PIN is already assigned to a terminal. Please pick a different 4-6 digit PIN.',
      });
    }

    const passwordHash = await bcrypt.hash(data.password, 10);
    const cashierPinHash = await bcrypt.hash(data.cashierPin, 10);
    const ownerPinHash = await bcrypt.hash('999999', 10);

    const created = await prisma.$transaction(async (tx) => {
      const merchant = await tx.merchant.create({
        data: {
          businessName: data.businessName,
          businessType: data.businessType,
          ownerEmail: normalizedEmail,
          ownerPhone: data.ownerPhone?.trim() || null,
          city: data.city,
          passwordHash,
        },
      });

      const branch = await tx.branch.create({
        data: {
          merchantId: merchant.id,
          name: data.branchName,
          location: data.branchLocation,
        },
      });

      const ownerStaff = await tx.staffUser.create({
        data: {
          merchantId: merchant.id,
          branchId: branch.id,
          name: `${data.businessName} Owner`,
          role: 'OWNER',
          pinHash: ownerPinHash,
          isActive: true,
        },
      });

      await tx.staffUser.create({
        data: {
          merchantId: merchant.id,
          branchId: branch.id,
          name: data.cashierName,
          role: 'CASHIER',
          pinHash: cashierPinHash,
          isActive: true,
        },
      });

      if (data.accounts && data.accounts.length > 0) {
        for (const acc of data.accounts) {
          await tx.merchantAccount.create({
            data: {
              merchantId: merchant.id,
              provider: acc.provider,
              accountNumber: acc.accountNumber.trim(),
              accountName: acc.accountName.trim(),
              isActive: true,
            },
          });
        }
      }

      return { merchant, ownerStaff };
    });

    const userPayload: AuthSessionUser = {
      userId: created.ownerStaff.id,
      merchantId: created.merchant.id,
      branchId: null,
      branchName: null,
      role: 'OWNER',
      name: created.ownerStaff.name,
      businessName: created.merchant.businessName,
    };

    const token = app.jwt.sign(userPayload);
    return reply.code(201).send({ token, user: userPayload });
  });

  app.post('/api/v1/auth/cashier/login', async (request, reply) => {
    const parsed = CashierLoginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid PIN format', issues: parsed.error.issues });
    }

    const { branchId, pin } = parsed.data;

    const candidates = await prisma.staffUser.findMany({
      where: {
        ...(branchId ? { branchId } : {}),
        isActive: true,
      },
      include: {
        branch: { select: { id: true, name: true } },
        merchant: { select: { id: true, businessName: true } },
      },
    });

    let matchedStaff = null;
    for (const staff of candidates) {
      if (await bcrypt.compare(pin, staff.pinHash)) {
        matchedStaff = staff;
        break;
      }
    }

    if (!matchedStaff) {
      return reply.code(401).send({ error: 'Invalid PIN' });
    }

    const userPayload: AuthSessionUser = {
      userId: matchedStaff.id,
      merchantId: matchedStaff.merchantId,
      branchId: matchedStaff.branch.id,
      branchName: matchedStaff.branch.name,
      role: 'CASHIER', // Scoped strictly to CASHIER even if an owner enters a PIN on terminal
      name: matchedStaff.name,
      businessName: matchedStaff.merchant.businessName,
    };

    const token = app.jwt.sign(userPayload);
    return reply.send({ token, user: userPayload });
  });

  app.get('/api/v1/auth/me', { preHandler: [requireAuth] }, async (request, reply) => {
    return reply.send({ user: request.user });
  });
}
