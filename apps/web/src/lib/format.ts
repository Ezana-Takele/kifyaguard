import type { PaymentProvider } from '@kifyaguard/shared';

export function formatEtb(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return 'ETB 0.00';
  }
  return `ETB ${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatTime(isoString: string | null | undefined): string {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const PROVIDER_BADGE_CLASSES: Record<PaymentProvider, string> = {
  CBE: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  TELEBIRR: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  AWASH: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
  DASHEN: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  BOA: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  MPESA: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  COOP: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
};
