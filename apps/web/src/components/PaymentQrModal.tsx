import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { PROVIDER_LABELS } from '@kifyaguard/shared';
import { QrCode, X } from 'lucide-react';
import type { MerchantAccountDto } from '../lib/api';
import { formatEtb, PROVIDER_BADGE_CLASSES } from '../lib/format';

interface PaymentQrModalProps {
  account: MerchantAccountDto | null;
  amount?: number;
  businessName?: string;
  onClose: () => void;
}

export function PaymentQrModal({
  account,
  amount,
  businessName,
  onClose,
}: PaymentQrModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    if (!account) return;
    const payload =
      account.provider === 'TELEBIRR'
        ? `telebirr:${account.accountNumber}${amount && amount > 0 ? `?amount=${amount}` : ''}`
        : `${account.provider}:${account.accountNumber}|${account.accountName}${
            amount && amount > 0 ? `|ETB:${amount}` : ''
          }`;

    QRCode.toDataURL(payload, {
      width: 260,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [account, amount]);

  if (!account) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl border border-slate-800 bg-slate-900 p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-emerald-400" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Receiving Payment QR
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 bg-slate-950 p-1.5 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col items-center text-center">
          <span
            className={`rounded-md border px-2.5 py-0.5 text-xs font-bold ${
              PROVIDER_BADGE_CLASSES[account.provider]
            }`}
          >
            {account.provider} — {PROVIDER_LABELS[account.provider]}
          </span>

          {businessName && (
            <p className="mt-2 text-sm font-semibold text-white">{businessName}</p>
          )}

          {amount !== undefined && amount > 0 && (
            <p className="mt-1 font-mono text-xl font-extrabold text-emerald-400">
              {formatEtb(amount)}
            </p>
          )}

          <div className="mt-4 rounded-2xl bg-white p-3 shadow-inner">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`${account.provider} receiving QR`}
                className="h-56 w-56 rounded-lg"
              />
            ) : (
              <div className="flex h-56 w-56 items-center justify-center text-xs text-slate-500">
                Generating QR...
              </div>
            )}
          </div>

          <div className="mt-4 w-full rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs">
            <p className="text-slate-400">Account / Till Number</p>
            <p className="mt-0.5 font-mono text-base font-bold text-white select-all">
              {account.accountNumber}
            </p>
            <p className="mt-1 text-slate-400">{account.accountName}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
