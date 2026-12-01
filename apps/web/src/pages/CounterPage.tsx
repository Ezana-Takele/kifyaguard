import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  PAYMENT_PROVIDERS,
  REJECTION_LABELS,
  type AuthSessionUser,
  type PaymentProvider,
  type VerificationEventPayload,
} from '@kifyaguard/shared';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Delete,
  KeyRound,
  Landmark,
  LogOut,
  Plus,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Store,
  XCircle,
} from 'lucide-react';
import { PaymentQrModal } from '../components/PaymentQrModal';
import { QrScanner } from '../components/QrScanner';
import { SandboxDemoBar } from '../components/SandboxDemoBar';
import {
  api,
  type MerchantAccountDto,
  type OrderDto,
  type VerificationDto,
} from '../lib/api';
import { playPendingTone, playRejectedAlert, playVerifiedChime } from '../lib/audio';
import { formatEtb, formatTime, PROVIDER_BADGE_CLASSES } from '../lib/format';

const TOKEN_KEY = 'kg_cashier_token';
const USER_KEY = 'kg_cashier_user';
const OWNER_TOKEN_KEY = 'kg_owner_token';
const OWNER_USER_KEY = 'kg_owner_user';
const SANDBOX_ENABLED = (import.meta.env.VITE_SANDBOX_MODE ?? 'false') === 'true';

type Step = 'AMOUNT' | 'VERIFY' | 'RESULT';

export function CounterPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const ownerToken = localStorage.getItem(OWNER_TOKEN_KEY);
  const ownerUserRaw = localStorage.getItem(OWNER_USER_KEY);
  const ownerUser = ownerUserRaw ? (JSON.parse(ownerUserRaw) as AuthSessionUser) : null;

  const [token, setToken] = useState<string | null>(() => {
    if (searchParams.get('from') === 'owner' && ownerToken) {
      localStorage.setItem(TOKEN_KEY, ownerToken);
      return ownerToken;
    }
    return localStorage.getItem(TOKEN_KEY);
  });
  const [user, setUser] = useState<AuthSessionUser | null>(() => {
    if (searchParams.get('from') === 'owner' && ownerUser) {
      const handoffUser: AuthSessionUser = {
        ...ownerUser,
        branchName: ownerUser.branchName ?? 'Owner Terminal',
      };
      localStorage.setItem(USER_KEY, JSON.stringify(handoffUser));
      return handoffUser;
    }
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthSessionUser) : null;
  });

  useEffect(() => {
    if (searchParams.get('from') === 'owner') {
      const currentOwnerToken = localStorage.getItem(OWNER_TOKEN_KEY);
      const currentOwnerRaw = localStorage.getItem(OWNER_USER_KEY);
      if (currentOwnerToken && currentOwnerRaw) {
        const parsedOwner = JSON.parse(currentOwnerRaw) as AuthSessionUser;
        const handoffUser: AuthSessionUser = {
          ...parsedOwner,
          branchName: parsedOwner.branchName ?? 'Owner Terminal',
        };
        localStorage.setItem(TOKEN_KEY, currentOwnerToken);
        localStorage.setItem(USER_KEY, JSON.stringify(handoffUser));
        setToken(currentOwnerToken);
        setUser(handoffUser);
      }
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Login state
  const [pin, setPin] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  // Counter terminal state
  const [step, setStep] = useState<Step>('AMOUNT');
  const [amountInput, setAmountInput] = useState('480');
  const [selectedRail, setSelectedRail] = useState<PaymentProvider | 'AUTO'>('AUTO');
  const [receivingAccounts, setReceivingAccounts] = useState<MerchantAccountDto[]>([]);
  const [qrPreviewAccount, setQrPreviewAccount] = useState<MerchantAccountDto | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeOrder, setActiveOrder] = useState<OrderDto | null>(null);
  const [rawReceiptInput, setRawReceiptInput] = useState('');
  const [lastAttempt, setLastAttempt] = useState<{ rawInput: string; provider?: PaymentProvider } | null>(null);
  const [verification, setVerification] = useState<VerificationDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [terminalError, setTerminalError] = useState<string | null>(null);
  const [sseConnected, setSseConnected] = useState(false);

  const activeOrderIdRef = useRef<string | null>(null);
  activeOrderIdRef.current = activeOrder?.id ?? null;

  const loadReceivingAccounts = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.getReceivingAccounts(token);
      setReceivingAccounts(res.accounts);
    } catch {
      // ignore background fetch errors
    }
  }, [token]);

  useEffect(() => {
    loadReceivingAccounts();
  }, [loadReceivingAccounts]);

  // Connect live SSE stream when cashier is logged in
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
        if (activeOrderIdRef.current && payload.orderId === activeOrderIdRef.current) {
          setVerification({
            id: payload.verificationId,
            orderId: payload.orderId,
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
          });
          setStep('RESULT');
          if (payload.status === 'VERIFIED') playVerifiedChime();
          else if (payload.status === 'REJECTED') playRejectedAlert();
        }
      } catch {
        // ignore parse errors
      }
    });
    es.onerror = () => {
      setSseConnected(false);
    };

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [token]);

  // Fallback polling while PENDING_RETRY (supports serverless environments without persistent SSE)
  useEffect(() => {
    if (!token || !activeOrder || verification?.status !== 'PENDING_RETRY') return;
    const timer = setInterval(async () => {
      try {
        const res = await api.getOrder(token, activeOrder.id);
        const latest = res.order.verifications[0];
        if (latest && latest.status !== 'PENDING_RETRY') {
          setVerification(latest);
          if (latest.status === 'VERIFIED') playVerifiedChime();
          else if (latest.status === 'REJECTED') playRejectedAlert();
        }
      } catch {
        // ignore transient poll errors
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [token, activeOrder, verification?.status]);

  const numericAmount = useMemo(() => {
    const val = Number(amountInput);
    return Number.isFinite(val) ? val : 0;
  }, [amountInput]);

  const visibleReceivingAccounts = useMemo(() => {
    if (selectedRail === 'AUTO') return receivingAccounts;
    return receivingAccounts.filter((a) => a.provider === selectedRail);
  }, [receivingAccounts, selectedRail]);

  const handleCopyAccount = (id: string, accountNumber: string) => {
    navigator.clipboard?.writeText(accountNumber).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1500);
  };

  const handlePinKey = (digit: string) => {
    if (pin.length >= 6) return;
    setPin((p) => p + digit);
    setLoginError(null);
  };

  const handleCashierLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (pin.length < 4) {
      setLoginError('Enter your 4-6 digit PIN.');
      return;
    }

    setLoginLoading(true);
    setLoginError(null);
    try {
      const res = await api.cashierLogin(pin);
      localStorage.setItem(TOKEN_KEY, res.token);
      localStorage.setItem(USER_KEY, JSON.stringify(res.user));
      setToken(res.token);
      setUser(res.user);
      setPin('');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'PIN login failed');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setToken(null);
    setUser(null);
    setActiveOrder(null);
    setVerification(null);
    setReceivingAccounts([]);
    setStep('AMOUNT');
  };

  const handleAmountKey = (key: string) => {
    setTerminalError(null);
    if (key === 'CLEAR') {
      setAmountInput('0');
      return;
    }
    if (key === 'BACK') {
      setAmountInput((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)));
      return;
    }
    if (key === '.') {
      setAmountInput((prev) => (prev.includes('.') ? prev : `${prev}.`));
      return;
    }
    setAmountInput((prev) => {
      if (prev === '0') return key;
      if (prev.includes('.') && prev.split('.')[1].length >= 2) return prev;
      if (prev.length >= 9) return prev;
      return prev + key;
    });
  };

  const handleCreateOrder = async () => {
    if (!token || numericAmount <= 0) {
      setTerminalError('Enter a valid order amount in ETB.');
      return;
    }
    setBusy(true);
    setTerminalError(null);
    try {
      const providerHint = selectedRail === 'AUTO' ? undefined : selectedRail;
      const res = await api.createOrder(token, numericAmount, providerHint);
      setActiveOrder(res.order);
      setRawReceiptInput('');
      setVerification(null);
      setStep('VERIFY');
    } catch (err) {
      setTerminalError(err instanceof Error ? err.message : 'Failed to create order');
    } finally {
      setBusy(false);
    }
  };

  const submitVerification = async (
    payloadToVerify: string,
    providerOverride?: PaymentProvider
  ) => {
    if (!token || !activeOrder) return;
    const trimmed = payloadToVerify.trim();
    if (trimmed.length < 3) {
      setTerminalError('Scan a QR code or paste a CBE / Telebirr reference.');
      return;
    }

    setBusy(true);
    setTerminalError(null);
    const provider = providerOverride ?? (selectedRail === 'AUTO' ? undefined : selectedRail);
    setLastAttempt({ rawInput: trimmed, provider });
    try {
      const res = await api.verifyOrder(token, activeOrder.id, trimmed, provider);
      setVerification(res.verification);
      setStep('RESULT');
      if (res.verification.status === 'VERIFIED') playVerifiedChime();
      else if (res.verification.status === 'REJECTED') playRejectedAlert();
      else playPendingTone();
    } catch (err) {
      setTerminalError(err instanceof Error ? err.message : 'Verification request failed');
    } finally {
      setBusy(false);
    }
  };

  const resetForNextOrder = () => {
    setActiveOrder(null);
    setVerification(null);
    setRawReceiptInput('');
    setLastAttempt(null);
    setTerminalError(null);
    setAmountInput('0');
    setStep('AMOUNT');
    loadReceivingAccounts();
  };

  // --- LOGIN VIEW ---
  if (!token || !user) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between p-4 sm:p-6">
        <header className="mx-auto flex w-full max-w-md items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight">KifyaGuard</h1>
              <p className="text-[11px] text-slate-400">Cashier Terminal</p>
            </div>
          </div>
          <Link
            to="/owner"
            className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 transition"
          >
            Owner Portal
          </Link>
        </header>

        <main className="mx-auto my-6 w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/80 p-5 shadow-2xl">
          <div className="mb-5 flex items-center gap-2 text-slate-300">
            <KeyRound className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold uppercase tracking-wider">Cashier PIN Sign-In</h2>
          </div>

          <form onSubmit={handleCashierLogin} className="space-y-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-400">Staff PIN (4–6 digits)</span>
              </div>
              <div className="flex h-12 items-center justify-center rounded-xl border border-slate-700 bg-slate-950 px-4 font-mono text-2xl tracking-[0.5em] text-emerald-400">
                {pin ? '•'.repeat(pin.length) : <span className="text-sm tracking-normal text-slate-600">Enter PIN</span>}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => handlePinKey(digit)}
                  className="h-12 rounded-xl border border-slate-800 bg-slate-950 text-lg font-semibold text-slate-100 hover:bg-slate-800 active:scale-95 transition"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPin('')}
                className="h-12 rounded-xl border border-slate-800 bg-slate-950 text-xs font-semibold text-slate-400 hover:bg-slate-800"
              >
                CLEAR
              </button>
              <button
                type="button"
                onClick={() => handlePinKey('0')}
                className="h-12 rounded-xl border border-slate-800 bg-slate-950 text-lg font-semibold text-slate-100 hover:bg-slate-800 active:scale-95 transition"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => setPin((p) => p.slice(0, -1))}
                className="flex h-12 items-center justify-center rounded-xl border border-slate-800 bg-slate-950 text-slate-300 hover:bg-slate-800"
              >
                <Delete className="h-5 w-5" />
              </button>
            </div>

            {loginError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {loginError}
              </div>
            )}

            <button
              type="submit"
              disabled={loginLoading || pin.length < 4}
              className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 transition"
            >
              {loginLoading ? 'Unlocking Terminal...' : 'Unlock Counter Terminal'}
            </button>

            {ownerToken && ownerUser && (
              <button
                type="button"
                onClick={() => {
                  const handoffUser: AuthSessionUser = {
                    ...ownerUser,
                    branchName: ownerUser.branchName ?? 'Owner Terminal',
                  };
                  localStorage.setItem(TOKEN_KEY, ownerToken);
                  localStorage.setItem(USER_KEY, JSON.stringify(handoffUser));
                  setToken(ownerToken);
                  setUser(handoffUser);
                }}
                className="w-full rounded-xl border border-sky-500/40 bg-sky-500/10 py-2.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 transition"
              >
                Continue as {ownerUser.businessName} (Owner Session)
              </button>
            )}
          </form>
        </main>

        <footer className="mx-auto text-center text-[11px] text-slate-600">
          Non-custodial read-only verification · Zero bank credentials stored
        </footer>
      </div>
    );
  }

  // --- RESULT FULL-SCREEN FEEDBACK ---
  if (step === 'RESULT' && verification) {
    const isVerified = verification.status === 'VERIFIED';
    const isPending = verification.status === 'PENDING_RETRY';
    const expectedAccs = receivingAccounts
      .filter((a) => a.provider === verification.provider)
      .map((a) => a.accountNumber);

    const bgClass = isVerified
      ? 'bg-emerald-950 border-emerald-500/40'
      : isPending
      ? 'bg-amber-950 border-amber-500/40'
      : 'bg-rose-950 border-rose-500/40';

    const accentText = isVerified
      ? 'text-emerald-300'
      : isPending
      ? 'text-amber-300'
      : 'text-rose-300';

    return (
      <div className={`min-h-screen p-4 sm:p-6 flex flex-col justify-between ${isVerified ? 'bg-emerald-950/90' : isPending ? 'bg-amber-950/90' : 'bg-rose-950/90'}`}>
        <header className="mx-auto flex w-full max-w-lg items-center justify-between text-xs text-slate-300">
          <span>{user.businessName} · {user.branchName}</span>
          <span className="font-mono">{user.name}</span>
        </header>

        <main className={`mx-auto my-6 w-full max-w-lg rounded-3xl border p-6 sm:p-8 shadow-2xl ${bgClass}`}>
          <div className="flex flex-col items-center text-center">
            {isVerified ? (
              <CheckCircle2 className="h-20 w-20 text-emerald-400 mb-4" />
            ) : isPending ? (
              <Clock className="h-20 w-20 text-amber-400 mb-4 animate-pulse" />
            ) : (
              <XCircle className="h-20 w-20 text-rose-400 mb-4" />
            )}

            <span className={`text-xs font-bold uppercase tracking-[0.2em] ${accentText}`}>
              {isVerified
                ? 'PAYMENT VERIFIED'
                : isPending
                ? 'PENDING BANK RETRY'
                : 'PAYMENT REJECTED'}
            </span>

            <h2 className="mt-2 font-mono text-4xl font-extrabold tabular-nums text-white">
              {formatEtb(verification.settledAmount ?? verification.claimedAmount)}
            </h2>

            {isVerified && verification.recipientAccount && (
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-900/50 px-3 py-1 text-[11px] font-semibold text-emerald-200">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Confirmed Received by Your Account: <span className="font-mono">{verification.recipientAccount}</span>
              </div>
            )}

            {!isVerified && !isPending && verification.rejectionReason && (
              <div className="mt-4 w-full rounded-xl border border-rose-400/40 bg-rose-900/50 px-4 py-3 text-sm font-bold text-rose-100">
                <div className="flex items-center justify-center gap-2">
                  <ShieldAlert className="h-5 w-5 text-rose-300 shrink-0" />
                  <span>{REJECTION_LABELS[verification.rejectionReason] ?? verification.rejectionReason}</span>
                </div>
                {verification.rejectionReason === 'WRONG_RECIPIENT' && expectedAccs.length > 0 && (
                  <p className="mt-1.5 text-xs font-normal text-rose-200 font-mono">
                    Received by {verification.recipientAccount ?? 'Unknown'} · Expected {expectedAccs.join(' or ')}
                  </p>
                )}
                {verification.rejectionReason === 'INVALID_RECEIPT' && (
                  <p className="mt-1.5 text-xs font-normal text-rose-200 break-all">
                    {verification.diagnosticNote ? (
                      <span>{verification.diagnosticNote} · </span>
                    ) : null}
                    Scanned data (<span className="font-mono">{verification.referenceId}</span>). Make sure you scan the completed transaction receipt QR or paste the receipt URL/ID.
                  </p>
                )}
                {verification.rejectionReason === 'EXPIRED_RECEIPT' && verification.txTimestamp && (
                  <p className="mt-1.5 text-xs font-normal text-rose-200 font-mono">
                    Receipt time: {new Date(verification.txTimestamp).toLocaleString()}
                  </p>
                )}
              </div>
            )}

            {isPending && (
              <div className="mt-4 w-full rounded-xl border border-amber-400/30 bg-amber-900/40 px-4 py-3 text-sm text-amber-100">
                <p>
                  Bank verification server did not respond in time.
                  {verification.diagnosticNote ? ` (${verification.diagnosticNote})` : ''}
                </p>
                <p className="mt-1.5 text-xs text-amber-200/80">
                  Tip: Ethio Telecom / CBE portals can rate-limit or time out from overseas cloud servers. You can retry now or check from your configured relay.
                </p>
              </div>
            )}
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-3 rounded-2xl bg-slate-950/60 p-4 text-xs">
            <div>
              <dt className="text-slate-400">Provider</dt>
              <dd className="mt-0.5 font-semibold text-white">{verification.provider}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Reference ID</dt>
              <dd className="mt-0.5 font-mono font-semibold text-white break-all">{verification.referenceId}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Expected Order</dt>
              <dd className="mt-0.5 font-mono text-white">{formatEtb(verification.claimedAmount)}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Sender</dt>
              <dd className="mt-0.5 text-white">{verification.senderName ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Recipient Account</dt>
              <dd className="mt-0.5 font-mono text-white">{verification.recipientAccount ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-slate-400">Checked At</dt>
              <dd className="mt-0.5 font-mono text-white">{formatTime(verification.verifiedAt)}</dd>
            </div>
          </dl>

          {terminalError && (
            <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
              {terminalError}
            </div>
          )}

          <div className="mt-6 flex flex-col gap-2.5">
            {isPending && activeOrder && lastAttempt && (
              <button
                type="button"
                disabled={busy}
                onClick={() => submitVerification(lastAttempt.rawInput, lastAttempt.provider)}
                className="w-full rounded-xl bg-amber-400 py-3.5 text-sm font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50 transition"
              >
                {busy ? 'Retrying Bank Verification...' : 'Retry Bank Verification Now'}
              </button>
            )}
            <button
              type="button"
              onClick={resetForNextOrder}
              className="w-full rounded-xl bg-white py-3.5 text-sm font-bold text-slate-950 hover:bg-slate-200 transition"
            >
              Ready for Next Order
            </button>
            {!isVerified && !isPending && activeOrder && (
              <button
                type="button"
                onClick={() => {
                  setVerification(null);
                  setRawReceiptInput('');
                  setStep('VERIFY');
                }}
                className="w-full rounded-xl border border-white/20 py-3 text-xs font-semibold text-white hover:bg-white/10 transition"
              >
                Try Different Receipt for Same Amount
              </button>
            )}
          </div>
        </main>

        <div className="text-center text-[11px] text-white/50">
          SSE Live Feed: {sseConnected ? 'Connected' : 'Reconnecting...'}
        </div>
      </div>
    );
  }

  // --- STEP 1 & STEP 2 TERMINAL ---
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800 bg-slate-900/70 px-4 py-3">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 border border-emerald-500/30">
              <Store className="h-4 w-4 text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold">{user.businessName}</span>
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    sseConnected ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                  title={sseConnected ? 'Live SSE Connected' : 'SSE Connecting'}
                />
              </div>
              <p className="text-[11px] text-slate-400">
                {user.branchName} · Cashier: {user.name}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/owner?tab=accounts"
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
            >
              <Plus className="h-3.5 w-3.5" />
              Payment Methods
            </Link>
            <Link
              to="/owner"
              className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              Owner
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" />
              Lock
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl flex-1 p-4 space-y-4">
        {step === 'AMOUNT' && (
          <>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
              <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                <span className="font-semibold uppercase tracking-wider">Step 1 · Expected Order Amount</span>
                <span className="font-mono text-emerald-400">ETB</span>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-right font-mono text-4xl font-bold tabular-nums text-white">
                {amountInput}
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {[100, 250, 480, 1250].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmountInput(String(preset))}
                    className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs font-mono text-slate-300 hover:border-emerald-500/40 hover:text-emerald-300"
                  >
                    ETB {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Payment Rail
                </span>
                <Link
                  to="/owner?tab=accounts"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-400 hover:text-emerald-300"
                >
                  <Plus className="h-3 w-3" />
                  Insert / Manage Methods
                </Link>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {(['AUTO', ...PAYMENT_PROVIDERS] as const).map((rail) => (
                  <button
                    key={rail}
                    type="button"
                    onClick={() => setSelectedRail(rail)}
                    className={`rounded-lg border py-2 text-xs font-semibold transition ${
                      selectedRail === rail
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {rail}
                  </button>
                ))}
              </div>

              {/* Authorized Receiving Addresses for Customer */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
                <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
                  <span className="flex items-center gap-1.5 font-semibold uppercase tracking-wider">
                    <Landmark className="h-3.5 w-3.5 text-emerald-400" />
                    Authorized Receiving Addresses
                  </span>
                  <span>Verified on Check 1</span>
                </div>

                {visibleReceivingAccounts.length === 0 ? (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                    No active receiving address configured for {selectedRail}.{' '}
                    <Link to="/owner?tab=accounts" className="underline font-semibold">
                      Insert one in Owner Settings
                    </Link>
                    .
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                    {visibleReceivingAccounts.map((acc) => (
                      <div
                        key={acc.id}
                        className="flex items-center justify-between rounded-lg border border-slate-800/80 bg-slate-900/70 px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                              PROVIDER_BADGE_CLASSES[acc.provider]
                            }`}
                          >
                            {acc.provider}
                          </span>
                          <span className="font-mono font-semibold text-white truncate">
                            {acc.accountNumber}
                          </span>
                          <span className="hidden sm:inline text-[11px] text-slate-400 truncate">
                            · {acc.accountName}
                          </span>
                        </div>
                        <div className="ml-2 flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setQrPreviewAccount(acc)}
                            className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-500/20"
                          >
                            <QrCode className="h-3 w-3" />
                            QR
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyAccount(acc.id, acc.accountNumber)}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
                          >
                            {copiedId === acc.id ? (
                              <>
                                <Check className="h-3 w-3 text-emerald-400" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'BACK'].map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => handleAmountKey(k)}
                  className="h-14 rounded-xl border border-slate-800 bg-slate-900 text-xl font-bold font-mono text-slate-100 hover:bg-slate-800 active:scale-95 transition flex items-center justify-center"
                >
                  {k === 'BACK' ? <Delete className="h-5 w-5" /> : k}
                </button>
              ))}
            </div>

            {terminalError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {terminalError}
              </div>
            )}

            <button
              type="button"
              disabled={busy || numericAmount <= 0}
              onClick={handleCreateOrder}
              className="w-full rounded-xl bg-emerald-500 py-4 text-base font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 transition"
            >
              {busy ? 'Creating Order...' : `Charge ${formatEtb(numericAmount)} & Scan Receipt`}
            </button>
          </>
        )}

        {step === 'VERIFY' && activeOrder && (
          <>
            <div className="flex items-center justify-between rounded-2xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold">
                  Active Order · {selectedRail}
                </p>
                <p className="font-mono text-2xl font-bold text-white tabular-nums">
                  {formatEtb(activeOrder.expectedAmount)}
                </p>
              </div>
              <button
                type="button"
                onClick={resetForNextOrder}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Cancel
              </button>
            </div>

            {visibleReceivingAccounts.length > 0 && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5 text-xs">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Must Be Received By:
                </span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {visibleReceivingAccounts.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => setQrPreviewAccount(acc)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-200 hover:border-emerald-500/50 transition"
                      title="Show Receiving Payment QR"
                    >
                      <QrCode className="h-3 w-3 text-emerald-400" />
                      <span className="text-emerald-400 font-bold">{acc.provider}:</span>
                      {acc.accountNumber}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <QrScanner
              disabled={busy}
              onScan={(decoded) => {
                setRawReceiptInput(decoded);
                submitVerification(decoded);
              }}
            />

            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Or Paste Reference ID / Receipt URL
              </label>
              <input
                type="text"
                value={rawReceiptInput}
                onChange={(e) => setRawReceiptInput(e.target.value)}
                placeholder="e.g. FT26VALID1001 or https://mbreciept.cbe.com.et/?id=..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
              />

              {terminalError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                  {terminalError}
                </div>
              )}

              <button
                type="button"
                disabled={busy || rawReceiptInput.trim().length < 3}
                onClick={() => submitVerification(rawReceiptInput)}
                className="w-full rounded-xl bg-emerald-500 py-3.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-40 transition"
              >
                {busy ? 'Verifying with Bank Rail...' : 'Verify Payment Now'}
              </button>
            </div>

            {SANDBOX_ENABLED && (
              <SandboxDemoBar
                expectedAmount={activeOrder.expectedAmount}
                selectedRail={selectedRail}
                receivingAccounts={receivingAccounts}
                onSelectPayload={(payload) => {
                  setRawReceiptInput(payload);
                }}
              />
            )}
          </>
        )}
      </main>

      <PaymentQrModal
        account={qrPreviewAccount}
        amount={activeOrder?.expectedAmount ?? numericAmount}
        businessName={user.businessName}
        onClose={() => setQrPreviewAccount(null)}
      />
    </div>
  );
}
