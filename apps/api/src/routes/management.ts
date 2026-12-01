import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import {
  CreateBranchSchema,
  CreateMerchantAccountSchema,
  CreateStaffSchema,
  UpdateMerchantAccountSchema,
  UpdateMerchantProfileSchema,
  type AuthSessionUser,
} from '@kifyaguard/shared';
import { Prisma, type PrismaClient } from '@prisma/client';
import { requireAuth, requireOwner } from '../plugins/auth.js';

export function registerManagementRoutes(app: FastifyInstance, prisma: PrismaClient): void {
  // Merchant Company Profile (Owner read/update)
  app.get('/api/v1/merchant', { preHandler: [requireOwner] }, async (request, reply) => {
    const merchant = await prisma.merchant.findUnique({
      where: { id: request.user.merchantId },
      select: {
        id: true,
        businessName: true,
        businessType: true,
        ownerEmail: true,
        ownerPhone: true,
        city: true,
        createdAt: true,
      },
    });
    if (!merchant) {
      return reply.code(404).send({ error: 'Merchant not found' });
    }
    return reply.send({ merchant });
  });

  app.patch('/api/v1/merchant', { preHandler: [requireOwner] }, async (request, reply) => {
    const parsed = UpdateMerchantProfileSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid company profile payload', issues: parsed.error.issues });
    }

    try {
      const updated = await prisma.merchant.update({
        where: { id: request.user.merchantId },
        data: {
          businessName: parsed.data.businessName.trim(),
          ...(parsed.data.businessType ? { businessType: parsed.data.businessType } : {}),
          ...(parsed.data.ownerEmail
            ? { ownerEmail: parsed.data.ownerEmail.toLowerCase().trim() }
            : {}),
          ...(parsed.data.ownerPhone !== undefined
            ? { ownerPhone: parsed.data.ownerPhone.trim() || null }
            : {}),
          ...(parsed.data.city ? { city: parsed.data.city.trim() } : {}),
        },
        select: {
          id: true,
          businessName: true,
          businessType: true,
          ownerEmail: true,
          ownerPhone: true,
          city: true,
          createdAt: true,
        },
      });

      const updatedUser: AuthSessionUser = {
        ...request.user,
        businessName: updated.businessName,
      };
      const token = app.jwt.sign(updatedUser);

      return reply.send({ merchant: updated, token, user: updatedUser });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return reply.code(409).send({ error: 'Owner email is already in use by another company' });
      }
      throw err;
    }
  });

  // Read-only active receiving addresses for Cashier Counter & Owner views
  app.get('/api/v1/receiving-accounts', { preHandler: [requireAuth] }, async (request, reply) => {
    const accounts = await prisma.merchantAccount.findMany({
      where: {
        merchantId: request.user.merchantId,
        isActive: true,
      },
      select: {
        id: true,
        provider: true,
        accountNumber: true,
        accountName: true,
        isActive: true,
      },
      orderBy: [{ provider: 'asc' }, { accountNumber: 'asc' }],
    });
    return reply.send({ accounts });
  });

  // Merchant Bank & Mobile Money Accounts (Owner CRUD)
  app.get('/api/v1/accounts', { preHandler: [requireOwner] }, async (request, reply) => {
    const accounts = await prisma.merchantAccount.findMany({
      where: { merchantId: request.user.merchantId },
      orderBy: [{ provider: 'asc' }, { accountNumber: 'asc' }],
    });
    return reply.send({ accounts });
  });

  app.post('/api/v1/accounts', { preHandler: [requireOwner] }, async (request, reply) => {
    const parsed = CreateMerchantAccountSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid account payload', issues: parsed.error.issues });
    }

    try {
      const account = await prisma.merchantAccount.create({
        data: {
          merchantId: request.user.merchantId,
          provider: parsed.data.provider,
          accountNumber: parsed.data.accountNumber.trim(),
          accountName: parsed.data.accountName.trim(),
          isActive: true,
        },
      });
      return reply.code(201).send({ account });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return reply.code(409).send({ error: 'Account already registered for this provider' });
      }
      throw err;
    }
  });

  app.patch('/api/v1/accounts/:id', { preHandler: [requireOwner] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = UpdateMerchantAccountSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid account update payload', issues: parsed.error.issues });
    }

    const existing = await prisma.merchantAccount.findFirst({
      where: { id, merchantId: request.user.merchantId },
    });
    if (!existing) {
      return reply.code(404).send({ error: 'Account not found' });
    }

    try {
      const account = await prisma.merchantAccount.update({
        where: { id },
        data: {
          isActive: parsed.data.isActive ?? existing.isActive,
          accountNumber: parsed.data.accountNumber?.trim() ?? existing.accountNumber,
          accountName: parsed.data.accountName?.trim() ?? existing.accountName,
        },
      });
      return reply.send({ account });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return reply.code(409).send({ error: 'Account number already exists for this provider' });
      }
      throw err;
    }
  });

  app.delete('/api/v1/accounts/:id', { preHandler: [requireOwner] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const existing = await prisma.merchantAccount.findFirst({
      where: { id, merchantId: request.user.merchantId },
    });
    if (!existing) {
      return reply.code(404).send({ error: 'Account not found' });
    }

    await prisma.merchantAccount.delete({ where: { id } });
    return reply.send({ deleted: true, id });
  });

  // Staff / Cashier Management
  app.get('/api/v1/staff', { preHandler: [requireOwner] }, async (request, reply) => {
    const staff = await prisma.staffUser.findMany({
      where: { merchantId: request.user.merchantId },
      select: {
        id: true,
        branchId: true,
        name: true,
        role: true,
        isActive: true,
        branch: { select: { name: true } },
      },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    });
    return reply.send({
      staff: staff.map((s) => ({
        id: s.id,
        branchId: s.branchId,
        branchName: s.branch.name,
        name: s.name,
        role: s.role,
        isActive: s.isActive,
      })),
    });
  });

  app.post('/api/v1/staff', { preHandler: [requireOwner] }, async (request, reply) => {
    const parsed = CreateStaffSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid staff payload', issues: parsed.error.issues });
    }

    const branch = await prisma.branch.findFirst({
      where: { id: parsed.data.branchId, merchantId: request.user.merchantId },
    });
    if (!branch) {
      return reply.code(404).send({ error: 'Branch not found for merchant' });
    }

    const activeStaff = await prisma.staffUser.findMany({
      where: { isActive: true },
      select: { pinHash: true },
    });
    for (const s of activeStaff) {
      if (await bcrypt.compare(parsed.data.pin, s.pinHash)) {
        return reply.code(409).send({
          error: 'This PIN is already in use. Please choose a unique 4-6 digit PIN.',
        });
      }
    }

    const pinHash = await bcrypt.hash(parsed.data.pin, 10);
    const created = await prisma.staffUser.create({
      data: {
        merchantId: request.user.merchantId,
        branchId: branch.id,
        name: parsed.data.name,
        role: parsed.data.role,
        pinHash,
        isActive: true,
      },
      select: {
        id: true,
        branchId: true,
        name: true,
        role: true,
        isActive: true,
      },
    });

    return reply.code(201).send({
      staff: {
        ...created,
        branchName: branch.name,
      },
    });
  });

  app.patch('/api/v1/staff/:id', { preHandler: [requireOwner] }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as { isActive?: boolean; pin?: string };

    const existing = await prisma.staffUser.findFirst({
      where: { id, merchantId: request.user.merchantId },
    });
    if (!existing) {
      return reply.code(404).send({ error: 'Staff user not found' });
    }

    const data: { isActive?: boolean; pinHash?: string } = {};
    if (typeof body.isActive === 'boolean') data.isActive = body.isActive;
    if (typeof body.pin === 'string' && /^\d{4,6}$/.test(body.pin)) {
      data.pinHash = await bcrypt.hash(body.pin, 10);
    }

    const updated = await prisma.staffUser.update({
      where: { id },
      data,
      select: {
        id: true,
        branchId: true,
        name: true,
        role: true,
        isActive: true,
      },
    });

    return reply.send({ staff: updated });
  });

  // Branches Management
  app.get('/api/v1/branches', { preHandler: [requireOwner] }, async (request, reply) => {
    const branches = await prisma.branch.findMany({
      where: { merchantId: request.user.merchantId },
      orderBy: { name: 'asc' },
    });
    return reply.send({ branches });
  });

  app.post('/api/v1/branches', { preHandler: [requireOwner] }, async (request, reply) => {
    const parsed = CreateBranchSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid branch payload', issues: parsed.error.issues });
    }

    const branch = await prisma.branch.create({
      data: {
        merchantId: request.user.merchantId,
        name: parsed.data.name,
        location: parsed.data.location,
      },
    });

    return reply.code(201).send({ branch });
  });
}
