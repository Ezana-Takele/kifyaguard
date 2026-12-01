import type {
  AuthSessionUser,
  BusinessType,
  PaymentProvider,
  RejectionReason,
  VerificationStatus,
} from '@kifyaguard/shared';

const rawApiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const isLocalhostEnv = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawApiUrl);
const isBrowserRemote =
  typeof window !== 'undefined' &&
  window.location.hostname !== 'localhost' &&
  window.location.hostname !== '127.0.0.1';

const API_BASE = isLocalhostEnv && isBrowserRemote ? '' : rawApiUrl;

export interface BranchOption {
  id: string;
  name: string;
  location: string;
  businessName?: string;
}

export interface OrderDto {
  id: string;
  merchantId: string;
  branchId: string;
  branchName: string;
  cashierId: string;
  cashierName: string;
  expectedAmount: number;
  status: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED';
  createdAt: string;
  expiresAt: string;
}

export interface VerificationDto {
  id: string;
  orderId: string;
  provider: PaymentProvider;
  referenceId: string;
  claimedAmount: number;
  settledAmount: number | null;
  senderName: string | null;
  recipientAccount: string | null;
  status: VerificationStatus;
  rejectionReason: RejectionReason | null;
  txTimestamp: string | null;
  verifiedAt: string;
  diagnosticNote?: string;
  branchId?: string;
  branchName?: string;
  cashierId?: string;
  cashierName?: string;
  rawQrOrUrl?: string;
}

export interface DashboardSummary {
  verifiedEtbToday: number;
  verifiedCountToday: number;
  blockedFraudCountToday: number;
  fraudSavedEtbToday: number;
  pendingRetriesCount: number;
  railBreakdown: Record<
    PaymentProvider,
    { verifiedEtb: number; verifiedCount: number; rejectedCount: number }
  >;
}

export interface MerchantAccountDto {
  id: string;
  provider: PaymentProvider;
  accountNumber: string;
  accountName: string;
  isActive: boolean;
}

export interface StaffDto {
  id: string;
  branchId: string;
  branchName: string;
  name: string;
  role: 'OWNER' | 'CASHIER';
  isActive: boolean;
}

async function request<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const { token, headers, ...rest } = options;
  const res = await fetch(`${API_BASE}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(headers ?? {}),
    },
  });

  if (!res.ok) {
    let message =
      res.status >= 500
        ? 'API server error (500) — check that Docker (Postgres/Redis), db:migrate, and the API server (port 3001) are running.'
        : `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody.error) message = errBody.error;
    } catch {
      // ignore non-json error body (e.g. Vite proxy ECONNREFUSED 500)
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export const api = {
  getAuthBranches: () => request<{ branches: BranchOption[] }>('/api/v1/auth/branches'),

  ownerLogin: (email: string, password: string) =>
    request<{ token: string; user: AuthSessionUser }>('/api/v1/auth/owner/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  ownerRegister: (payload: {
    businessName: string;
    businessType: BusinessType;
    ownerEmail: string;
    ownerPhone?: string;
    city: string;
    password: string;
    branchName: string;
    branchLocation: string;
    cashierName: string;
    cashierPin: string;
    accounts?: Array<{
      provider: PaymentProvider;
      accountNumber: string;
      accountName: string;
    }>;
  }) =>
    request<{ token: string; user: AuthSessionUser }>('/api/v1/auth/owner/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMerchantProfile: (token: string) =>
    request<{
      merchant: {
        id: string;
        businessName: string;
        businessType: BusinessType;
        ownerEmail: string;
        ownerPhone: string | null;
        city: string;
        createdAt: string;
      };
    }>('/api/v1/merchant', { token }),

  updateMerchantProfile: (
    token: string,
    payload: {
      businessName: string;
      businessType?: BusinessType;
      ownerEmail?: string;
      ownerPhone?: string;
      city?: string;
    }
  ) =>
    request<{
      merchant: {
        id: string;
        businessName: string;
        businessType: BusinessType;
        ownerEmail: string;
        ownerPhone: string | null;
        city: string;
        createdAt: string;
      };
      token: string;
      user: AuthSessionUser;
    }>('/api/v1/merchant', {
      method: 'PATCH',
      token,
      body: JSON.stringify(payload),
    }),

  cashierLogin: (pin: string, branchId?: string) =>
    request<{ token: string; user: AuthSessionUser }>('/api/v1/auth/cashier/login', {
      method: 'POST',
      body: JSON.stringify(branchId ? { branchId, pin } : { pin }),
    }),

  createOrder: (token: string, expectedAmount: number, providerHint?: PaymentProvider) =>
    request<{ order: OrderDto }>('/api/v1/orders', {
      method: 'POST',
      token,
      body: JSON.stringify({ expectedAmount, providerHint }),
    }),

  verifyOrder: (token: string, orderId: string, rawInput: string, provider?: PaymentProvider) =>
    request<{ verification: VerificationDto }>(`/api/v1/orders/${encodeURIComponent(orderId)}/verify`, {
      method: 'POST',
      token,
      body: JSON.stringify({ rawInput, provider }),
    }),

  getOrder: (token: string, orderId: string) =>
    request<{ order: OrderDto & { verifications: VerificationDto[] } }>(
      `/api/v1/orders/${encodeURIComponent(orderId)}`,
      { token }
    ),

  getDashboardSummary: (token: string) =>
    request<{ summary: DashboardSummary; branches: BranchOption[] }>('/api/v1/dashboard/summary', {
      token,
    }),

  getVerifications: (
    token: string,
    filters: {
      branchId?: string;
      provider?: string;
      status?: string;
      dateFrom?: string;
      dateTo?: string;
      limit?: number;
    } = {}
  ) => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v !== undefined && v !== '') params.set(k, String(v));
    });
    const qs = params.toString();
    return request<{ verifications: VerificationDto[] }>(
      `/api/v1/dashboard/verifications${qs ? `?${qs}` : ''}`,
      { token }
    );
  },

  downloadCsvExport: async (
    token: string,
    filters: { branchId?: string; provider?: string; status?: string; dateFrom?: string; dateTo?: string } = {}
  ) => {
    const params = new URLSearchParams({ format: 'csv' });
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });
    const res = await fetch(`${API_BASE}/api/v1/dashboard/verifications?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error('Failed to export Z-Report CSV');
    return res.text();
  },

  getReceivingAccounts: (token: string) =>
    request<{ accounts: MerchantAccountDto[] }>('/api/v1/receiving-accounts', { token }),

  getAccounts: (token: string) =>
    request<{ accounts: MerchantAccountDto[] }>('/api/v1/accounts', { token }),

  createAccount: (
    token: string,
    payload: { provider: PaymentProvider; accountNumber: string; accountName: string }
  ) =>
    request<{ account: MerchantAccountDto }>('/api/v1/accounts', {
      method: 'POST',
      token,
      body: JSON.stringify(payload),
    }),

  updateAccount: (
    token: string,
    id: string,
    payload: { isActive?: boolean; accountNumber?: string; accountName?: string }
  ) =>
    request<{ account: MerchantAccountDto }>(`/api/v1/accounts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      token,
      body: JSON.stringify(payload),
    }),

  toggleAccount: (token: string, id: string, isActive: boolean) =>
    request<{ account: MerchantAccountDto }>(`/api/v1/accounts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      token,
      body: JSON.stringify({ isActive }),
    }),

  deleteAccount: (token: string, id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/v1/accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      token,
    }),

  getStaff: (token: string) => request<{ staff: StaffDto[] }>('/api/v1/staff', { token }),

  createStaff: (
    token: string,
    payload: { branchId: string; name: string; role: 'CASHIER' | 'OWNER'; pin: string }
  ) =>
    request<{ staff: StaffDto }>('/api/v1/staff', {
      method: 'POST',
      token,
      body: JSON.stringify(payload),
    }),

  toggleStaff: (token: string, id: string, isActive: boolean) =>
    request<{ staff: StaffDto }>(`/api/v1/staff/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      token,
      body: JSON.stringify({ isActive }),
    }),

  createBranch: (token: string, payload: { name: string; location: string }) =>
    request<{ branch: BranchOption }>('/api/v1/branches', {
      method: 'POST',
      token,
      body: JSON.stringify(payload),
    }),

  createEventStreamUrl: (token: string) =>
    `${API_BASE}/api/v1/events/stream?token=${encodeURIComponent(token)}`,
};
