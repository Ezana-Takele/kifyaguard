export const PAYMENT_PROVIDERS = [
  'CBE',
  'TELEBIRR',
  'AWASH',
  'DASHEN',
  'BOA',
  'MPESA',
  'COOP',
] as const;

export type PaymentProvider = (typeof PAYMENT_PROVIDERS)[number];

export const STAFF_ROLES = ['OWNER', 'CASHIER'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ORDER_STATUSES = [
  'PENDING',
  'VERIFIED',
  'REJECTED',
  'EXPIRED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const VERIFICATION_STATUSES = [
  'VERIFIED',
  'REJECTED',
  'PENDING_RETRY',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const REJECTION_REASONS = [
  'DUPLICATE_REFERENCE',
  'WRONG_RECIPIENT',
  'AMOUNT_TOO_LOW',
  'EXPIRED_RECEIPT',
  'INVALID_RECEIPT',
  'ORDER_ALREADY_SETTLED',
  'ORDER_EXPIRED',
  'BANK_UNAVAILABLE',
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

export const PROVIDER_LABELS: Record<PaymentProvider, string> = {
  CBE: 'Commercial Bank of Ethiopia',
  TELEBIRR: 'Telebirr',
  AWASH: 'Awash Bank',
  DASHEN: 'Dashen Bank',
  BOA: 'Bank of Abyssinia',
  MPESA: 'M-Pesa Ethiopia',
  COOP: 'Cooperative Bank of Oromia',
};

export const REJECTION_LABELS: Record<RejectionReason, string> = {
  DUPLICATE_REFERENCE: 'DUPLICATE REFERENCE — Receipt already redeemed',
  WRONG_RECIPIENT: 'WRONG RECIPIENT — Funds sent to an unauthorized account',
  AMOUNT_TOO_LOW: 'AMOUNT TOO LOW — Settled amount is less than expected',
  EXPIRED_RECEIPT: 'EXPIRED RECEIPT — Transaction occurred outside order window',
  INVALID_RECEIPT: 'INVALID RECEIPT — Could not parse or verify transaction',
  ORDER_ALREADY_SETTLED: 'ORDER ALREADY SETTLED — Order is already verified',
  ORDER_EXPIRED: 'ORDER EXPIRED — Payment window closed',
  BANK_UNAVAILABLE: 'BANK UNAVAILABLE — Retry exhausted',
};
