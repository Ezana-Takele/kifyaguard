import { z } from 'zod';
import {
  BUSINESS_TYPES,
  ORDER_STATUSES,
  PAYMENT_PROVIDERS,
  REJECTION_REASONS,
  STAFF_ROLES,
  VERIFICATION_STATUSES,
} from './enums.js';

export const BusinessTypeSchema = z.enum(BUSINESS_TYPES);
export const PaymentProviderSchema = z.enum(PAYMENT_PROVIDERS);
export const StaffRoleSchema = z.enum(STAFF_ROLES);
export const OrderStatusSchema = z.enum(ORDER_STATUSES);
export const VerificationStatusSchema = z.enum(VERIFICATION_STATUSES);
export const RejectionReasonSchema = z.enum(REJECTION_REASONS);

export const OwnerLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});
export type OwnerLoginInput = z.infer<typeof OwnerLoginSchema>;

export const OwnerRegisterSchema = z.object({
  businessName: z.string().trim().min(2).max(120),
  businessType: BusinessTypeSchema.default('RETAIL_SHOP'),
  ownerEmail: z.string().email(),
  ownerPhone: z.string().trim().min(9).max(20).optional(),
  city: z.string().trim().min(2).max(80).default('Addis Ababa'),
  password: z.string().min(6),
  branchName: z.string().trim().min(2).max(100).default('Main Branch'),
  branchLocation: z.string().trim().min(2).max(150).default('Addis Ababa'),
  cashierName: z.string().trim().min(2).max(100).default('Counter Cashier'),
  cashierPin: z.string().regex(/^\d{4,6}$/, 'PIN must be 4 to 6 digits'),
  accounts: z
    .array(
      z.object({
        provider: PaymentProviderSchema,
        accountNumber: z.string().trim().min(4).max(40),
        accountName: z.string().trim().min(2).max(120),
      })
    )
    .optional(),
});
export type OwnerRegisterInput = z.infer<typeof OwnerRegisterSchema>;

export const UpdateMerchantProfileSchema = z.object({
  businessName: z.string().trim().min(2).max(120),
  businessType: BusinessTypeSchema.optional(),
  ownerEmail: z.string().email().optional(),
  ownerPhone: z.string().trim().min(9).max(20).optional(),
  city: z.string().trim().min(2).max(80).optional(),
});
export type UpdateMerchantProfileInput = z.infer<typeof UpdateMerchantProfileSchema>;

export const CashierLoginSchema = z.object({
  branchId: z.string().min(1).optional(),
  pin: z.string().regex(/^\d{4,6}$/, 'PIN must be 4 to 6 digits'),
});
export type CashierLoginInput = z.infer<typeof CashierLoginSchema>;

export const CreateOrderSchema = z.object({
  expectedAmount: z.number().positive().max(10_000_000),
  providerHint: PaymentProviderSchema.optional(),
});
export type CreateOrderInput = z.infer<typeof CreateOrderSchema>;

export const VerifyOrderSchema = z.object({
  rawInput: z.string().trim().min(3, 'QR data, receipt URL, or reference ID is required'),
  provider: PaymentProviderSchema.optional(),
});
export type VerifyOrderInput = z.infer<typeof VerifyOrderSchema>;

export const CreateMerchantAccountSchema = z.object({
  provider: PaymentProviderSchema,
  accountNumber: z.string().trim().min(4).max(40),
  accountName: z.string().trim().min(2).max(120),
});
export type CreateMerchantAccountInput = z.infer<typeof CreateMerchantAccountSchema>;

export const UpdateMerchantAccountSchema = z.object({
  isActive: z.boolean().optional(),
  accountNumber: z.string().trim().min(4).max(40).optional(),
  accountName: z.string().trim().min(2).max(120).optional(),
});
export type UpdateMerchantAccountInput = z.infer<typeof UpdateMerchantAccountSchema>;

export const CreateStaffSchema = z.object({
  branchId: z.string().min(1),
  name: z.string().trim().min(2).max(100),
  role: z.enum(['CASHIER', 'OWNER']).default('CASHIER'),
  pin: z.string().regex(/^\d{4,6}$/, 'PIN must be 4 to 6 digits'),
});
export type CreateStaffInput = z.infer<typeof CreateStaffSchema>;

export const CreateBranchSchema = z.object({
  name: z.string().trim().min(2).max(100),
  location: z.string().trim().min(2).max(150),
});
export type CreateBranchInput = z.infer<typeof CreateBranchSchema>;

export const DashboardFilterSchema = z.object({
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  branchId: z.string().optional(),
  provider: PaymentProviderSchema.optional(),
  status: VerificationStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type DashboardFilterInput = z.infer<typeof DashboardFilterSchema>;

export interface AuthSessionUser {
  userId: string;
  merchantId: string;
  branchId?: string | null;
  branchName?: string | null;
  role: (typeof STAFF_ROLES)[number];
  name: string;
  businessName: string;
}

export interface VerificationEventPayload {
  type: 'VERIFICATION_UPDATE';
  verificationId: string;
  orderId: string;
  merchantId: string;
  branchId: string;
  branchName: string;
  cashierId: string;
  cashierName: string;
  provider: (typeof PAYMENT_PROVIDERS)[number];
  referenceId: string;
  claimedAmount: number;
  settledAmount: number | null;
  senderName: string | null;
  recipientAccount: string | null;
  status: (typeof VERIFICATION_STATUSES)[number];
  rejectionReason: (typeof REJECTION_REASONS)[number] | null;
  txTimestamp: string | null;
  verifiedAt: string;
}
