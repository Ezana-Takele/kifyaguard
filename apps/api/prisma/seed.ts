import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash('Password123!', 10);
  const pin1234Hash = await bcrypt.hash('1234', 10);
  const pin5678Hash = await bcrypt.hash('5678', 10);
  const ownerPinHash = await bcrypt.hash('9999', 10);

  const merchant = await prisma.merchant.upsert({
    where: { ownerEmail: 'owner@tomoca.et' },
    update: {
      businessName: 'Tomoca Coffee & Roastery',
      passwordHash,
    },
    create: {
      id: 'merchant_tomoca',
      businessName: 'Tomoca Coffee & Roastery',
      ownerEmail: 'owner@tomoca.et',
      passwordHash,
    },
  });

  const boleBranch = await prisma.branch.upsert({
    where: { id: 'branch_bole' },
    update: {
      merchantId: merchant.id,
      name: 'Bole Medhanialem Branch',
      location: 'Bole Road, Addis Ababa',
    },
    create: {
      id: 'branch_bole',
      merchantId: merchant.id,
      name: 'Bole Medhanialem Branch',
      location: 'Bole Road, Addis Ababa',
    },
  });

  const piassaBranch = await prisma.branch.upsert({
    where: { id: 'branch_piassa' },
    update: {
      merchantId: merchant.id,
      name: 'Piassa Heritage Branch',
      location: 'Churchill Ave, Addis Ababa',
    },
    create: {
      id: 'branch_piassa',
      merchantId: merchant.id,
      name: 'Piassa Heritage Branch',
      location: 'Churchill Ave, Addis Ababa',
    },
  });

  await prisma.staffUser.upsert({
    where: { id: 'staff_owner' },
    update: {
      merchantId: merchant.id,
      branchId: boleBranch.id,
      name: 'Abebe Bikila (Owner)',
      role: 'OWNER',
      pinHash: ownerPinHash,
      isActive: true,
    },
    create: {
      id: 'staff_owner',
      merchantId: merchant.id,
      branchId: boleBranch.id,
      name: 'Abebe Bikila (Owner)',
      role: 'OWNER',
      pinHash: ownerPinHash,
      isActive: true,
    },
  });

  const cashierBole = await prisma.staffUser.upsert({
    where: { id: 'staff_cashier_bole' },
    update: {
      merchantId: merchant.id,
      branchId: boleBranch.id,
      name: 'Selamawit T.',
      role: 'CASHIER',
      pinHash: pin1234Hash,
      isActive: true,
    },
    create: {
      id: 'staff_cashier_bole',
      merchantId: merchant.id,
      branchId: boleBranch.id,
      name: 'Selamawit T.',
      role: 'CASHIER',
      pinHash: pin1234Hash,
      isActive: true,
    },
  });

  const cashierPiassa = await prisma.staffUser.upsert({
    where: { id: 'staff_cashier_piassa' },
    update: {
      merchantId: merchant.id,
      branchId: piassaBranch.id,
      name: 'Dawit K.',
      role: 'CASHIER',
      pinHash: pin5678Hash,
      isActive: true,
    },
    create: {
      id: 'staff_cashier_piassa',
      merchantId: merchant.id,
      branchId: piassaBranch.id,
      name: 'Dawit K.',
      role: 'CASHIER',
      pinHash: pin5678Hash,
      isActive: true,
    },
  });

  const accounts = [
    {
      provider: 'CBE' as const,
      accountNumber: '1000234567891',
      accountName: 'Tomoca Coffee & Roastery PLC',
    },
    {
      provider: 'TELEBIRR' as const,
      accountNumber: '251911223344',
      accountName: 'Tomoca Merchant Till',
    },
    {
      provider: 'AWASH' as const,
      accountNumber: '0130411223300',
      accountName: 'Tomoca Coffee Awash',
    },
    {
      provider: 'DASHEN' as const,
      accountNumber: '5012345678901',
      accountName: 'Tomoca Coffee Dashen',
    },
    {
      provider: 'BOA' as const,
      accountNumber: '88123456789',
      accountName: 'Tomoca Coffee Abyssinia',
    },
    {
      provider: 'MPESA' as const,
      accountNumber: '0711223344',
      accountName: 'Tomoca Coffee M-Pesa Till',
    },
    {
      provider: 'COOP' as const,
      accountNumber: '1000099887766',
      accountName: 'Tomoca Coffee Coopbank',
    },
  ];

  for (const acc of accounts) {
    await prisma.merchantAccount.upsert({
      where: {
        merchantId_provider_accountNumber: {
          merchantId: merchant.id,
          provider: acc.provider,
          accountNumber: acc.accountNumber,
        },
      },
      update: {
        accountName: acc.accountName,
        isActive: true,
      },
      create: {
        merchantId: merchant.id,
        provider: acc.provider,
        accountNumber: acc.accountNumber,
        accountName: acc.accountName,
        isActive: true,
      },
    });
  }

  // Seed initial sample orders & audit entries if none exist yet
  const existingOrders = await prisma.order.count({
    where: { merchantId: merchant.id },
  });

  if (existingOrders === 0) {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * 60 * 1000);

    const order1 = await prisma.order.create({
      data: {
        id: 'order_seed_1',
        merchantId: merchant.id,
        branchId: boleBranch.id,
        cashierId: cashierBole.id,
        expectedAmount: 480.0,
        status: 'VERIFIED',
        createdAt: new Date(now.getTime() - 25 * 60 * 1000),
        expiresAt,
      },
    });

    await prisma.verification.create({
      data: {
        orderId: order1.id,
        merchantId: merchant.id,
        provider: 'CBE',
        referenceId: 'FT26SEED0001',
        rawQrOrUrl: 'https://mbreciept.cbe.com.et/?id=FT26SEED0001',
        claimedAmount: 480.0,
        settledAmount: 480.0,
        senderName: 'Mekdes Alemu',
        recipientAccount: '1000234567891',
        txTimestamp: new Date(now.getTime() - 24 * 60 * 1000),
        status: 'VERIFIED',
        verifiedAt: new Date(now.getTime() - 24 * 60 * 1000),
      },
    });

    await prisma.lockedReference.create({
      data: {
        merchantId: merchant.id,
        orderId: order1.id,
        provider: 'CBE',
        referenceId: 'FT26SEED0001',
      },
    });

    const order2 = await prisma.order.create({
      data: {
        id: 'order_seed_2',
        merchantId: merchant.id,
        branchId: piassaBranch.id,
        cashierId: cashierPiassa.id,
        expectedAmount: 1250.0,
        status: 'VERIFIED',
        createdAt: new Date(now.getTime() - 12 * 60 * 1000),
        expiresAt,
      },
    });

    await prisma.verification.create({
      data: {
        orderId: order2.id,
        merchantId: merchant.id,
        provider: 'TELEBIRR',
        referenceId: 'TB99SEED0002',
        rawQrOrUrl: 'https://transactioninfo.ethiotelecom.et/receipt/TB99SEED0002',
        claimedAmount: 1250.0,
        settledAmount: 1250.0,
        senderName: 'Yohannes Girma',
        recipientAccount: '251911223344',
        txTimestamp: new Date(now.getTime() - 11 * 60 * 1000),
        status: 'VERIFIED',
        verifiedAt: new Date(now.getTime() - 11 * 60 * 1000),
      },
    });

    await prisma.lockedReference.create({
      data: {
        merchantId: merchant.id,
        orderId: order2.id,
        provider: 'TELEBIRR',
        referenceId: 'TB99SEED0002',
      },
    });

    const order3 = await prisma.order.create({
      data: {
        id: 'order_seed_3',
        merchantId: merchant.id,
        branchId: piassaBranch.id,
        cashierId: cashierPiassa.id,
        expectedAmount: 1250.0,
        status: 'REJECTED',
        createdAt: new Date(now.getTime() - 6 * 60 * 1000),
        expiresAt,
      },
    });

    await prisma.verification.create({
      data: {
        orderId: order3.id,
        merchantId: merchant.id,
        provider: 'TELEBIRR',
        referenceId: 'TB99SEED0002',
        rawQrOrUrl: 'https://transactioninfo.ethiotelecom.et/receipt/TB99SEED0002',
        claimedAmount: 1250.0,
        settledAmount: 1250.0,
        senderName: 'Yohannes Girma',
        recipientAccount: '251911223344',
        txTimestamp: new Date(now.getTime() - 11 * 60 * 1000),
        status: 'REJECTED',
        rejectionReason: 'DUPLICATE_REFERENCE',
        verifiedAt: new Date(now.getTime() - 5 * 60 * 1000),
      },
    });
  }

  console.log('Seeded KifyaGuard demo merchant, branches, cashiers (PINs 1234 & 5678), and bank accounts.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
