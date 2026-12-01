import { describe, expect, it } from 'vitest';
import {
  CashierLoginSchema,
  CreateOrderSchema,
  OwnerRegisterSchema,
  UpdateMerchantProfileSchema,
  VerifyOrderSchema,
} from './schemas.js';

describe('Shared Zod Schemas', () => {
  it('validates 4-6 digit cashier PINs (with or without branchId) and rejects invalid PINs', () => {
    expect(CashierLoginSchema.safeParse({ pin: '1234' }).success).toBe(true);
    expect(CashierLoginSchema.safeParse({ branchId: 'branch_bole', pin: '1234' }).success).toBe(true);
    expect(CashierLoginSchema.safeParse({ branchId: 'branch_bole', pin: '123456' }).success).toBe(true);
    expect(CashierLoginSchema.safeParse({ branchId: 'branch_bole', pin: '123' }).success).toBe(false);
    expect(CashierLoginSchema.safeParse({ branchId: 'branch_bole', pin: 'abcd' }).success).toBe(false);
  });

  it('validates positive order amounts', () => {
    expect(CreateOrderSchema.safeParse({ expectedAmount: 480 }).success).toBe(true);
    expect(CreateOrderSchema.safeParse({ expectedAmount: 0 }).success).toBe(false);
    expect(CreateOrderSchema.safeParse({ expectedAmount: -50 }).success).toBe(false);
  });

  it('validates verify order payload', () => {
    expect(VerifyOrderSchema.safeParse({ rawInput: 'FT26VALID1001' }).success).toBe(true);
    expect(VerifyOrderSchema.safeParse({ rawInput: '  ' }).success).toBe(false);
  });

  it('validates self-service owner registration and merchant profile updates', () => {
    expect(
      OwnerRegisterSchema.safeParse({
        businessName: 'Nuhamin Boutique',
        businessType: 'BOUTIQUE_FASHION',
        ownerEmail: 'founder@nuhamin.et',
        ownerPhone: '0901091629',
        city: 'Addis Ababa',
        password: 'Secret123!',
        cashierPin: '4321',
        accounts: [
          {
            provider: 'CBE',
            accountNumber: '1000555666777',
            accountName: 'Nuhamin Boutique',
          },
          {
            provider: 'TELEBIRR',
            accountNumber: '0901091629',
            accountName: 'Nuhamin Boutique',
          },
        ],
      }).success
    ).toBe(true);

    expect(
      UpdateMerchantProfileSchema.safeParse({
        businessName: 'My Custom Business',
        ownerEmail: 'me@business.et',
      }).success
    ).toBe(true);
  });
});
