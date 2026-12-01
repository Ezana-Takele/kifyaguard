import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BUSINESS_TYPES,
  BUSINESS_TYPE_LABELS,
  PAYMENT_PROVIDERS,
  PROVIDER_LABELS,
  type AuthSessionUser,
  type BusinessType,
  type PaymentProvider,
  type VerificationEventPayload,
} from '@kifyaguard/shared';
import {
  AlertOctagon,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  Landmark,
  LogOut,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { PaymentQrModal } from '../components/PaymentQrModal';
import {
  api,
  type BranchOption,
  type DashboardSummary,
  type MerchantAccountDto,
  type StaffDto,
  type VerificationDto,
} from '../lib/api';
import { formatEtb, formatTime, PROVIDER_BADGE_CLASSES } from '../lib/format';

const OWNER_TOKEN_KEY = 'kg_owner_token';
const OWNER_USER_KEY = 'kg_owner_user';

type Tab = 'FEED' | 'FRAUD' | 'ACCOUNTS' | 'STAFF';

export function OwnerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = (() => {
    const t = searchParams.get('tab')?.toUpperCase();
    if (t === 'ACCOUNTS' || t === 'FRAUD' || t === 'STAFF' || t === 'FEED') return t;
    return 'FEED';
  })();

  const [token, setToken] = useState<string | null>(() => localStorage.getItem(OWNER_TOKEN_KEY));
  const [user, setUser] = useState<AuthSessionUser | null>(() => {
    const raw = localStorage.getItem(OWNER_USER_KEY);
    return raw ? (JSON.parse(raw) as AuthSessionUser) : null;
  });

  // Login / Register state
  const [authMode, setAuthMode] = useState<'LOGIN' | 'REGISTER'>('REGISTER');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [regBusinessName, setRegBusinessName] = useState('');
  const [regBusinessType, setRegBusinessType] = useState<BusinessType>('BOUTIQUE_FASHION');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regCity, setRegCity] = useState('Addis Ababa');
  const [regPassword, setRegPassword] = useState('');
  const [regBranchName, setRegBranchName] = useState('Main Branch');
  const [regBranchLocation, setRegBranchLocation] = useState('Addis Ababa');
  const [regCashierName, setRegCashierName] = useState('Counter Cashier');
  const [regCashierPin, setRegCashierPin] = useState('');
  const [regProvider, setRegProvider] = useState<PaymentProvider>('TELEBIRR');
  const [regAccNumber, setRegAccNumber] = useState('');
  const [regAccName, setRegAccName] = useState('');
  const [regAccounts, setRegAccounts] = useState<
    Array<{ provider: PaymentProvider; accountNumber: string; accountName: string }>
  >([]);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  // Company profile editing state
  const [companyNameInput, setCompanyNameInput] = useState(user?.businessName ?? '');
  const [companyTypeInput, setCompanyTypeInput] = useState<BusinessType>('RETAIL_SHOP');
  const [companyEmailInput, setCompanyEmailInput] = useState('');
  const [companyPhoneInput, setCompanyPhoneInput] = useState('');
  const [companyCityInput, setCompanyCityInput] = useState('Addis Ababa');
  const [companySavedMsg, setCompanySavedMsg] = useState<string | null>(null);
  const [qrPreviewAccount, setQrPreviewAccount] = useState<MerchantAccountDto | null>(null);

  // Dashboard state
  const [tab, setTab] = useState<Tab>(initialTab);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [verifications, setVerifications] = useState<VerificationDto[]>([]);
  const [accounts, setAccounts] = useState<MerchantAccountDto[]>([]);
  const [staff, setStaff] = useState<StaffDto[]>([]);
  const [sseConnected, setSseConnected] = useState(false);
  const [loadingData, setLoadingData] = useState(false);

  // Filters
  const [filterBranch, setFilterBranch] = useState('');
  const [filterProvider, setFilterProvider] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');

  // Forms for Accounts, Staff, Branches
  const [newAccProvider, setNewAccProvider] = useState<PaymentProvider>('CBE');
  const [newAccNumber, setNewAccNumber] = useState('');
  const [newAccName, setNewAccName] = useState('');
  const [editingAccId, setEditingAccId] = useState<string | null>(null);
  const [editAccNumber, setEditAccNumber] = useState('');
  const [editAccName, setEditAccName] = useState('');

  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffBranchId, setNewStaffBranchId] = useState('');
  const [newStaffPin, setNewStaffPin] = useState('');

  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchLocation, setNewBranchLocation] = useState('');
  const [mgmtError, setMgmtError] = useState<string | null>(null);

  const selectTab = (next: Tab) => {
    setTab(next);
    setSearchParams(next === 'FEED' ? {} : { tab: next.toLowerCase() });
  };

  const loadDashboardData = useCallback(async () => {
    if (!token) return;
    setLoadingData(true);
    try {
      const [summaryRes, verifRes, accRes, staffRes, merchantRes] = await Promise.all([
        api.getDashboardSummary(token),
        api.getVerifications(token, {
          branchId: filterBranch || undefined,
          provider: filterProvider || undefined,
          status: tab === 'FRAUD' ? 'REJECTED' : filterStatus || undefined,
          dateFrom: filterDateFrom || undefined,
          dateTo: filterDateTo || undefined,
          limit: 100,
        }),
        api.getAccounts(token),
        api.getStaff(token),
        api.getMerchantProfile(token),
      ]);

      setSummary(summaryRes.summary);
      setBranches(summaryRes.branches);
      if (summaryRes.branches.length > 0 && !newStaffBranchId) {
        setNewStaffBranchId(summaryRes.branches[0].id);
      }
      setVerifications(verifRes.verifications);
      setAccounts(accRes.accounts);
      setStaff(staffRes.staff);
      setCompanyNameInput(merchantRes.merchant.businessName);
      setCompanyTypeInput(merchantRes.merchant.businessType);
      setCompanyEmailInput(merchantRes.merchant.ownerEmail);
      setCompanyPhoneInput(merchantRes.merchant.ownerPhone ?? '');
      setCompanyCityInput(merchantRes.merchant.city);
    } catch (err) {
      if (err instanceof Error && err.message.includes('Unauthorized')) {
        localStorage.removeItem(OWNER_TOKEN_KEY);
        localStorage.removeItem(OWNER_USER_KEY);
        setToken(null);
        setUser(null);
      }
    } finally {
      setLoadingData(false);
    }
  }, [token, filterBranch, filterProvider, filterStatus, filterDateFrom, filterDateTo, tab, newStaffBranchId]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  // Live SSE updates across all branches
  useEffect(() => {
    if (!token) {
      setSseConnected(false);
      return;
    }

    const es = new EventSource(api.createEventStreamUrl(token));
    es.addEventListener('connected', () => setSseConnected(true));
    es.addEventListener('verification', (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as VerificationEventPayload;
        const incoming: VerificationDto = {
          id: payload.verificationId,
          orderId: payload.orderId,
          branchId: payload.branchId,
          branchName: payload.branchName,
          cashierId: payload.cashierId,
          cashierName: payload.cashierName,
          provider: payload.provider,
          referenceId: payload.referenceId,
          claimedAmount: payload.claimedAmount,
          settledAmount: payload.settledAmount,
          senderName: payload.senderName,
          recipientAccount: payload.recipientAccount,
          status: payload.status,
          rejectionReason: payload.rejectionReason,
          txTimestamp: payload.txTimestamp,
          verifiedAt: payload.verifiedAt,
        };

        setVerifications((prev) => {
          const withoutDup = prev.filter((item) => item.id !== incoming.id);
          return [incoming, ...withoutDup].slice(0, 100);
        });

        api.getDashboardSummary(token).then((res) => setSummary(res.summary)).catch(() => {});
      } catch {
        // ignore parse errors
      }
    });
    es.onerror = () => setSseConnected(false);

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [token]);

  const handleOwnerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError(null);
    try {
      const res = await api.ownerLogin(email, password);
      localStorage.setItem(OWNER_TOKEN_KEY, res.token);
      localStorage.setItem(OWNER_USER_KEY, JSON.stringify(res.user));
      setToken(res.token);
      setUser(res.user);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleAddRegAccountRow = () => {
    const trimmedNum = regAccNumber.trim();
    if (trimmedNum.length < 4) return;
    setRegAccounts((prev) => [
      ...prev,
      {
        provider: regProvider,
        accountNumber: trimmedNum,
        accountName: regAccName.trim() || regBusinessName.trim() || 'Merchant Account',
      },
    ]);
    setRegAccNumber('');
    setRegAccName('');
  };

  const handleOwnerRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError(null);
    try {
      const pendingInline =
        regAccNumber.trim().length >= 4
          ? [
              {
                provider: regProvider,
                accountNumber: regAccNumber.trim(),
                accountName: regAccName.trim() || regBusinessName.trim(),
              },
            ]
          : [];
      const accountsToCreate = [...regAccounts, ...pendingInline];

      const res = await api.ownerRegister({
        businessName: regBusinessName,
        businessType: regBusinessType,
        ownerEmail: regEmail,
        ownerPhone: regPhone.trim() || undefined,
        city: regCity.trim() || 'Addis Ababa',
        password: regPassword,
        branchName: regBranchName,
        branchLocation: regBranchLocation,
        cashierName: regCashierName,
        cashierPin: regCashierPin,
        accounts: accountsToCreate.length > 0 ? accountsToCreate : undefined,
      });

      localStorage.setItem(OWNER_TOKEN_KEY, res.token);
      localStorage.setItem(OWNER_USER_KEY, JSON.stringify(res.user));
      setToken(res.token);
      setUser(res.user);
      selectTab('ACCOUNTS');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleUpdateCompanyProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setMgmtError(null);
    setCompanySavedMsg(null);
    try {
      const res = await api.updateMerchantProfile(token, {
        businessName: companyNameInput,
        businessType: companyTypeInput,
        ownerEmail: companyEmailInput || undefined,
        ownerPhone: companyPhoneInput.trim() || undefined,
        city: companyCityInput.trim() || undefined,
      });
      localStorage.setItem(OWNER_TOKEN_KEY, res.token);
      localStorage.setItem(OWNER_USER_KEY, JSON.stringify(res.user));
      setToken(res.token);
      setUser(res.user);
      setCompanySavedMsg('Company details updated!');
      setTimeout(() => setCompanySavedMsg(null), 3000);
    } catch (err) {
      setMgmtError(err instanceof Error ? err.message : 'Failed to update company profile');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(OWNER_TOKEN_KEY);
    localStorage.removeItem(OWNER_USER_KEY);
    setToken(null);
    setUser(null);
  };

  const handleExportCsv = async () => {
    if (!token) return;
    const csv = await api.downloadCsvExport(token, {
      branchId: filterBranch || undefined,
      provider: filterProvider || undefined,
      status: filterStatus || undefined,
      dateFrom: filterDateFrom || undefined,
      dateTo: filterDateTo || undefined,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kifyaguard-z-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setMgmtError(null);
    try {
      await api.createAccount(token, {
        provider: newAccProvider,
        accountNumber: newAccNumber,
        accountName: newAccName,
      });
      setNewAccNumber('');
      setNewAccName('');
      await loadDashboardData();
    } catch (err) {
      setMgmtError(err instanceof Error ? err.message : 'Failed to add payment method');
    }
  };

  const handleSaveEditAccount = async (id: string) => {
    if (!token) return;
    setMgmtError(null);
    try {
      await api.updateAccount(token, id, {
        accountNumber: editAccNumber,
        accountName: editAccName,
      });
      setEditingAccId(null);
      await loadDashboardData();
    } catch (err) {
      setMgmtError(err instanceof Error ? err.message : 'Failed to update account');
    }
  };

  const handleDeleteAccount = async (id: string) => {
    if (!token) return;
    setMgmtError(null);
    try {
      await api.deleteAccount(token, id);
      await loadDashboardData();
    } catch (err) {
      setMgmtError(err instanceof Error ? err.message : 'Failed to remove account');
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setMgmtError(null);
    try {
      await api.createStaff(token, {
        branchId: newStaffBranchId,
        name: newStaffName,
        role: 'CASHIER',
        pin: newStaffPin,
      });
      setNewStaffName('');
      setNewStaffPin('');
      await loadDashboardData();
    } catch (err) {
      setMgmtError(err instanceof Error ? err.message : 'Failed to create cashier');
    }
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setMgmtError(null);
    try {
      await api.createBranch(token, { name: newBranchName, location: newBranchLocation });
      setNewBranchName('');
      setNewBranchLocation('');
      await loadDashboardData();
    } catch (err) {
      setMgmtError(err instanceof Error ? err.message : 'Failed to add branch');
    }
  };

  if (!token || !user) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between p-4 sm:p-6">
        <header className="mx-auto flex w-full max-w-md items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-base font-bold">KifyaGuard</h1>
              <p className="text-[11px] text-slate-400">Owner Anti-Collusion Portal</p>
            </div>
          </div>
          <Link
            to="/counter"
            className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            Cashier Terminal
          </Link>
        </header>

        <main className="mx-auto my-8 w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900/80 p-6 shadow-2xl">
          <div className="mb-5 grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-950 p-1">
            <button
              type="button"
              onClick={() => {
                setAuthMode('LOGIN');
                setLoginError(null);
              }}
              className={`rounded-lg py-2 text-xs font-bold transition ${
                authMode === 'LOGIN' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMode('REGISTER');
                setLoginError(null);
              }}
              className={`rounded-lg py-2 text-xs font-bold transition ${
                authMode === 'REGISTER' ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
              }`}
            >
              Register My Company
            </button>
          </div>

          {authMode === 'LOGIN' ? (
            <>
              <h2 className="text-lg font-bold text-white">Owner Dashboard Sign-In</h2>
              <p className="mt-1 text-xs text-slate-400">
                Configure your company name, receiving addresses for all payment methods, and monitor live branch reconciliations.
              </p>

              <form onSubmit={handleOwnerLogin} className="mt-5 space-y-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">Owner Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">Password</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                {loginError && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                    {loginError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loginLoading}
                  className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 transition"
                >
                  {loginLoading ? 'Signing In...' : 'Access Owner Dashboard'}
                </button>
              </form>
            </>
          ) : (
            <>
              <h2 className="text-lg font-bold text-white">Register Your Company</h2>
              <p className="mt-1 text-xs text-slate-400">
                Set your own company name, cashier PIN, and initial receiving payment address.
              </p>

              <form onSubmit={handleOwnerRegister} className="mt-4 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-400">Company / Business Name</label>
                    <input
                      type="text"
                      required
                      value={regBusinessName}
                      onChange={(e) => setRegBusinessName(e.target.value)}
                      placeholder="e.g. Nuhamin Boutique"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-400">Business Type</label>
                    <select
                      value={regBusinessType}
                      onChange={(e) => setRegBusinessType(e.target.value as BusinessType)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                    >
                      {BUSINESS_TYPES.map((bt) => (
                        <option key={bt} value={bt}>
                          {BUSINESS_TYPE_LABELS[bt]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-400">Owner Email</label>
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="you@business.et"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-400">Phone Number</label>
                    <input
                      type="tel"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="0911223344"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-400">City</label>
                    <input
                      type="text"
                      required
                      value={regCity}
                      onChange={(e) => setRegCity(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-400">Password (6+ chars)</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-400">Branch Name</label>
                    <input
                      type="text"
                      required
                      value={regBranchName}
                      onChange={(e) => setRegBranchName(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-400">Branch Location</label>
                    <input
                      type="text"
                      required
                      value={regBranchLocation}
                      onChange={(e) => setRegBranchLocation(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-400">Cashier Name</label>
                    <input
                      type="text"
                      required
                      value={regCashierName}
                      onChange={(e) => setRegCashierName(e.target.value)}
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-400">Cashier Terminal PIN (4–6 digits)</label>
                    <input
                      type="text"
                      required
                      pattern="\d{4,6}"
                      value={regCashierPin}
                      onChange={(e) => setRegCashierPin(e.target.value)}
                      placeholder="e.g. 4321"
                      className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                      Receiving Payment Methods (Telebirr, CBE, etc.)
                    </p>
                    <button
                      type="button"
                      onClick={handleAddRegAccountRow}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                    >
                      <Plus className="h-3 w-3" />
                      Add to List
                    </button>
                  </div>

                  {regAccounts.length > 0 && (
                    <div className="space-y-1">
                      {regAccounts.map((acc, idx) => (
                        <div
                          key={`${acc.provider}-${acc.accountNumber}-${idx}`}
                          className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-emerald-400">{acc.provider}</span>
                            <span className="font-mono text-white">{acc.accountNumber}</span>
                            <span className="text-slate-400">({acc.accountName})</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setRegAccounts((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-rose-400 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <select
                      value={regProvider}
                      onChange={(e) => setRegProvider(e.target.value as PaymentProvider)}
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white"
                    >
                      {PAYMENT_PROVIDERS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={regAccNumber}
                      onChange={(e) => setRegAccNumber(e.target.value)}
                      placeholder="Account / Phone No."
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 font-mono text-xs text-white"
                    />
                    <input
                      type="text"
                      value={regAccName}
                      onChange={(e) => setRegAccName(e.target.value)}
                      placeholder="Account Holder Name"
                      className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white"
                    />
                  </div>
                </div>

                {loginError && (
                  <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                    {loginError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loginLoading}
                  className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 transition"
                >
                  {loginLoading ? 'Creating Company...' : 'Create Company & Continue'}
                </button>
              </form>
            </>
          )}
        </main>

        <footer className="text-center text-[11px] text-slate-600">
          KifyaGuard · Non-custodial real-time payment verification
        </footer>
      </div>
    );
  }

  const privateBanksEtb = summary
    ? (summary.railBreakdown.AWASH?.verifiedEtb ?? 0) +
      (summary.railBreakdown.DASHEN?.verifiedEtb ?? 0) +
      (summary.railBreakdown.BOA?.verifiedEtb ?? 0) +
      (summary.railBreakdown.MPESA?.verifiedEtb ?? 0) +
      (summary.railBreakdown.COOP?.verifiedEtb ?? 0)
    : 0;

  const displayedVerifications =
    tab === 'FRAUD' ? verifications.filter((v) => v.status === 'REJECTED') : verifications;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70 px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold">{user.businessName}</h1>
                <button
                  type="button"
                  onClick={() => selectTab('ACCOUNTS')}
                  className="rounded border border-slate-700 bg-slate-800/80 p-1 text-slate-300 hover:text-white"
                  title="Edit Company Name & Payment Info"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    sseConnected
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${sseConnected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                  {sseConnected ? 'LIVE SSE' : 'CONNECTING'}
                </span>
              </div>
              <p className="text-xs text-slate-400">Owner Ledger · {user.name}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => selectTab('ACCOUNTS')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
            >
              <Plus className="h-3.5 w-3.5" />
              Insert Payment Method
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5 text-emerald-400" />
              Daily Z-Report CSV
            </button>
            <button
              type="button"
              onClick={loadDashboardData}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              title="Refresh"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            </button>
            <Link
              to="/counter?from=owner"
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 transition"
            >
              <Send className="h-3.5 w-3.5" />
              Initiate Transaction
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-4 sm:p-6 space-y-6">
        {/* KPI Row */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Today&apos;s Verified ETB</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-300">
              {formatEtb(summary?.verifiedEtbToday ?? 0)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {summary?.verifiedCountToday ?? 0} settled orders today
            </p>
          </div>

          <div className="rounded-2xl border border-rose-500/30 bg-rose-950/20 p-4">
            <div className="flex items-center justify-between text-xs text-rose-300">
              <span>Blocked Fraud Attempts</span>
              <ShieldAlert className="h-4 w-4 text-rose-400" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-rose-300">
              {summary?.blockedFraudCountToday ?? 0} Blocked
            </p>
            <p className="mt-1 text-xs text-rose-200/70 font-mono">
              {formatEtb(summary?.fraudSavedEtbToday ?? 0)} protected today
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Pending Bank Retries</span>
              <Clock className="h-4 w-4 text-amber-400" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-300">
              {summary?.pendingRetriesCount ?? 0}
            </p>
            <p className="mt-1 text-xs text-slate-500">BullMQ automatic recovery queue</p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <span className="text-xs text-slate-400">Breakdown by Rail (Today)</span>
            <div className="mt-2 space-y-1 text-xs font-mono">
              <div className="flex justify-between">
                <span className="text-purple-300">CBE</span>
                <span>{formatEtb(summary?.railBreakdown.CBE?.verifiedEtb ?? 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-sky-300">Telebirr</span>
                <span>{formatEtb(summary?.railBreakdown.TELEBIRR?.verifiedEtb ?? 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-amber-300">Other Rails</span>
                <span>{formatEtb(privateBanksEtb)}</span>
              </div>
            </div>
          </div>
        </section>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          {[
            { id: 'FEED' as const, label: 'Live Verification Ledger', icon: ShieldCheck },
            { id: 'FRAUD' as const, label: 'Flagged & Collusion Alerts', icon: AlertOctagon },
            { id: 'ACCOUNTS' as const, label: 'Payment Methods & Receiving Addresses', icon: Landmark },
            { id: 'STAFF' as const, label: 'Branches & Cashier PINs', icon: Users },
          ].map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => selectTab(id)}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                tab === id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          ))}
        </div>

        {/* FEED / FRAUD TABLE */}
        {(tab === 'FEED' || tab === 'FRAUD') && (
          <section className="space-y-4">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-5 rounded-2xl border border-slate-800 bg-slate-900/50 p-3">
              <select
                value={filterBranch}
                onChange={(e) => setFilterBranch(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
              >
                <option value="">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>

              <select
                value={filterProvider}
                onChange={(e) => setFilterProvider(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
              >
                <option value="">All Rails</option>
                {PAYMENT_PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>

              {tab === 'FEED' ? (
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
                >
                  <option value="">All Statuses</option>
                  <option value="VERIFIED">VERIFIED</option>
                  <option value="REJECTED">REJECTED</option>
                  <option value="PENDING_RETRY">PENDING_RETRY</option>
                </select>
              ) : (
                <div className="flex items-center px-3 text-xs font-semibold text-rose-300">
                  Showing Fraud / Collusion Blocks
                </div>
              )}

              <input
                type="date"
                value={filterDateFrom}
                onChange={(e) => setFilterDateFrom(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
              />
              <input
                type="date"
                value={filterDateTo}
                onChange={(e) => setFilterDateTo(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200"
              />
            </div>

            <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/60">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 bg-slate-900 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Time</th>
                    <th className="px-4 py-3">Branch / Cashier</th>
                    <th className="px-4 py-3">Rail</th>
                    <th className="px-4 py-3">Reference</th>
                    <th className="px-4 py-3 text-right">Expected</th>
                    <th className="px-4 py-3 text-right">Settled</th>
                    <th className="px-4 py-3">Status / Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {displayedVerifications.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                        <p className="mb-3">No transactions recorded yet for {user.businessName}.</p>
                        <Link
                          to="/counter?from=owner"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Initiate First Transaction
                        </Link>
                      </td>
                    </tr>
                  )}
                  {displayedVerifications.map((v) => {
                    const isDuplicate = v.rejectionReason === 'DUPLICATE_REFERENCE';
                    return (
                      <tr
                        key={v.id}
                        className={
                          isDuplicate
                            ? 'bg-rose-950/35 hover:bg-rose-950/50'
                            : 'hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-4 py-3 font-mono text-slate-300 whitespace-nowrap">
                          {formatTime(v.verifiedAt)}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-200">{v.branchName ?? '—'}</div>
                          <div className="text-[11px] text-slate-400">{v.cashierName ?? '—'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                              PROVIDER_BADGE_CLASSES[v.provider]
                            }`}
                          >
                            {v.provider}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-200">
                          <div>{v.referenceId}</div>
                          {v.senderName && (
                            <div className="text-[11px] font-sans text-slate-400">{v.senderName}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-300">
                          {formatEtb(v.claimedAmount)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-white">
                          {v.settledAmount !== null ? formatEtb(v.settledAmount) : '—'}
                        </td>
                        <td className="px-4 py-3">
                          {v.status === 'VERIFIED' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                              VERIFIED
                            </span>
                          )}
                          {v.status === 'PENDING_RETRY' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                              PENDING RETRY
                            </span>
                          )}
                          {v.status === 'REJECTED' && (
                            <div>
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2.5 py-0.5 text-[11px] font-bold text-rose-300">
                                {v.rejectionReason ?? 'REJECTED'}
                              </span>
                              {isDuplicate && (
                                <p className="mt-0.5 text-[10px] font-semibold text-rose-400">
                                  Possible Cashier Collusion / Replay
                                </p>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* ACCOUNTS & PAYMENT METHODS MANAGEMENT */}
        {tab === 'ACCOUNTS' && (
          <section className="space-y-6">
            {/* Company Name & Business Profile Editor */}
            <form
              onSubmit={handleUpdateCompanyProfile}
              className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-emerald-400" />
                    Company Name &amp; Business Profile
                  </h3>
                  <p className="text-xs text-slate-400">
                    Update your business name and owner email shown on the Counter Terminal and Owner Ledger.
                  </p>
                </div>
                {companySavedMsg && (
                  <span className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
                    {companySavedMsg}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Company / Business Name</label>
                  <input
                    type="text"
                    required
                    value={companyNameInput}
                    onChange={(e) => setCompanyNameInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Business Type</label>
                  <select
                    value={companyTypeInput}
                    onChange={(e) => setCompanyTypeInput(e.target.value as BusinessType)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                  >
                    {BUSINESS_TYPES.map((bt) => (
                      <option key={bt} value={bt}>
                        {BUSINESS_TYPE_LABELS[bt]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Owner Email</label>
                  <input
                    type="email"
                    required
                    value={companyEmailInput}
                    onChange={(e) => setCompanyEmailInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Phone / City</label>
                  <div className="flex gap-1.5">
                    <input
                      type="tel"
                      value={companyPhoneInput}
                      onChange={(e) => setCompanyPhoneInput(e.target.value)}
                      placeholder="Phone"
                      className="w-1/2 rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 font-mono text-xs text-white focus:border-emerald-500 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={companyCityInput}
                      onChange={(e) => setCompanyCityInput(e.target.value)}
                      placeholder="City"
                      className="w-1/2 rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-emerald-500 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
                  >
                    Save Company Info
                  </button>
                </div>
              </div>
            </form>

            {/* All-Rails Receiving Address Coverage Grid */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-4">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    All Payment Methods — Strict Recipient Enforcement
                  </h3>
                  <p className="text-xs text-slate-400">
                    Every incoming payment is verified against the active receiving address below. Any payment sent elsewhere is blocked as WRONG RECIPIENT.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {PAYMENT_PROVIDERS.map((provider) => {
                  const activeForProvider = accounts.filter(
                    (a) => a.provider === provider && a.isActive
                  );
                  return (
                    <button
                      key={provider}
                      type="button"
                      onClick={() => setNewAccProvider(provider)}
                      className={`text-left rounded-xl border p-3 transition ${
                        newAccProvider === provider
                          ? 'border-emerald-500/60 bg-emerald-500/10'
                          : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] font-bold ${PROVIDER_BADGE_CLASSES[provider]}`}
                        >
                          {provider}
                        </span>
                        <span
                          className={`text-[10px] font-semibold ${
                            activeForProvider.length > 0 ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {activeForProvider.length > 0 ? `${activeForProvider.length} Active` : 'Not Set'}
                        </span>
                      </div>
                      <p className="mt-1.5 text-[11px] text-slate-400 truncate">
                        {PROVIDER_LABELS[provider]}
                      </p>
                      <p className="mt-1 font-mono text-xs font-semibold text-white truncate">
                        {activeForProvider[0]?.accountNumber ?? 'Click to insert address'}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <form
                onSubmit={handleAddAccount}
                className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-4 h-fit"
              >
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Plus className="h-4 w-4 text-emerald-400" />
                  Insert Payment Method / Address
                </h3>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Payment Method</label>
                  <select
                    value={newAccProvider}
                    onChange={(e) => setNewAccProvider(e.target.value as PaymentProvider)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  >
                    {PAYMENT_PROVIDERS.map((p) => (
                      <option key={p} value={p}>
                        {p} — {PROVIDER_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">
                    Receiving Account / Till / Phone Number
                  </label>
                  <input
                    type="text"
                    required
                    value={newAccNumber}
                    onChange={(e) => setNewAccNumber(e.target.value)}
                    placeholder="e.g. 1000234567891 or 0911223344"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-400">Account Holder Name</label>
                  <input
                    type="text"
                    required
                    value={newAccName}
                    onChange={(e) => setNewAccName(e.target.value)}
                    placeholder="e.g. Tomoca Coffee PLC"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </div>
                {mgmtError && <p className="text-xs text-rose-400">{mgmtError}</p>}
                <button
                  type="submit"
                  className="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Insert Receiving Account
                </button>
              </form>

              <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
                <h3 className="mb-4 text-sm font-bold text-white">
                  Registered Receiving Accounts ({accounts.length})
                </h3>
                <div className="space-y-2.5">
                  {accounts.map((acc) => {
                    const isEditing = editingAccId === acc.id;
                    return (
                      <div
                        key={acc.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 px-4 py-3"
                      >
                        {isEditing ? (
                          <div className="flex flex-1 flex-wrap items-center gap-2">
                            <span
                              className={`rounded border px-2 py-0.5 text-[10px] font-bold ${
                                PROVIDER_BADGE_CLASSES[acc.provider]
                              }`}
                            >
                              {acc.provider}
                            </span>
                            <input
                              type="text"
                              value={editAccNumber}
                              onChange={(e) => setEditAccNumber(e.target.value)}
                              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-xs text-white"
                            />
                            <input
                              type="text"
                              value={editAccName}
                              onChange={(e) => setEditAccName(e.target.value)}
                              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-white"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveEditAccount(acc.id)}
                              className="rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-bold text-slate-950"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingAccId(null)}
                              className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <>
                            <div>
                              <div className="flex items-center gap-2">
                                <span
                                  className={`rounded border px-2 py-0.5 text-[10px] font-bold ${
                                    PROVIDER_BADGE_CLASSES[acc.provider]
                                  }`}
                                >
                                  {acc.provider}
                                </span>
                                <span className="font-mono text-sm font-semibold text-white">
                                  {acc.accountNumber}
                                </span>
                              </div>
                              <p className="mt-0.5 text-xs text-slate-400">{acc.accountName}</p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setQrPreviewAccount(acc)}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                                title="Show Receiving QR Code"
                              >
                                <QrCode className="h-3.5 w-3.5" />
                                QR
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingAccId(acc.id);
                                  setEditAccNumber(acc.accountNumber);
                                  setEditAccName(acc.accountName);
                                }}
                                className="rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-300 hover:bg-slate-800"
                                title="Edit account"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  token && api.toggleAccount(token, acc.id, !acc.isActive).then(loadDashboardData)
                                }
                                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                                  acc.isActive
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                    : 'bg-slate-800 text-slate-400'
                                }`}
                              >
                                {acc.isActive ? 'Active' : 'Disabled'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteAccount(acc.id)}
                                className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20"
                                title="Delete account"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* STAFF & BRANCHES MANAGEMENT */}
        {tab === 'STAFF' && (
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="space-y-6">
              <form
                onSubmit={handleAddStaff}
                className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3"
              >
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Plus className="h-4 w-4 text-emerald-400" />
                  Create Cashier PIN
                </h3>
                <select
                  value={newStaffBranchId}
                  onChange={(e) => setNewStaffBranchId(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                  placeholder="Cashier full name"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
                <input
                  type="text"
                  required
                  pattern="\d{4,6}"
                  value={newStaffPin}
                  onChange={(e) => setNewStaffPin(e.target.value)}
                  placeholder="4-6 digit PIN (e.g. 2468)"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
                />
                {mgmtError && <p className="text-xs text-rose-400">{mgmtError}</p>}
                <button
                  type="submit"
                  className="w-full rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Add Cashier
                </button>
              </form>

              <form
                onSubmit={handleAddBranch}
                className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-3"
              >
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-emerald-400" />
                  Add Store Branch
                </h3>
                <input
                  type="text"
                  required
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  placeholder="Branch name (e.g. Kazanchis)"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
                <input
                  type="text"
                  required
                  value={newBranchLocation}
                  onChange={(e) => setNewBranchLocation(e.target.value)}
                  placeholder="Location"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl border border-slate-700 bg-slate-800 py-2.5 text-xs font-bold text-white hover:bg-slate-700"
                >
                  Create Branch
                </button>
              </form>
            </div>

            <div className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
              <h3 className="mb-4 text-sm font-bold text-white">Staff Directory</h3>
              <div className="space-y-2.5">
                {staff.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-4 py-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-white">{member.name}</span>
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-slate-300">
                          {member.role}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">{member.branchName}</p>
                    </div>
                    {member.role === 'CASHIER' && (
                      <button
                        type="button"
                        onClick={() =>
                          token && api.toggleStaff(token, member.id, !member.isActive).then(loadDashboardData)
                        }
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                          member.isActive
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {member.isActive ? 'Active' : 'Suspended'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
      </main>

      <PaymentQrModal
        account={qrPreviewAccount}
        businessName={user.businessName}
        onClose={() => setQrPreviewAccount(null)}
      />
    </div>
  );
}
