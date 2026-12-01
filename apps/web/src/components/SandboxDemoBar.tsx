import { useState } from 'react';
import type { PaymentProvider } from '@kifyaguard/shared';
import { ChevronDown, ChevronUp, FlaskConical } from 'lucide-react';
import type { MerchantAccountDto } from '../lib/api';

interface SandboxDemoBarProps {
  expectedAmount: number;
  selectedRail?: PaymentProvider | 'AUTO';
  receivingAccounts?: MerchantAccountDto[];
  onSelectPayload: (payload: string) => void;
}

function makeSuffix(): string {
  return Math.random().toString(36).substring(2, 7).toUpperCase();
}

const RAIL_URL_BUILDERS: Record<PaymentProvider, (ref: string, amt: number, to?: string) => string> = {
  CBE: (ref, amt, to) =>
    `https://mbreciept.cbe.com.et/?id=FT26${ref}&amt=${amt}${to ? `&to=${encodeURIComponent(to)}` : ''}`,
  TELEBIRR: (ref, amt, to) =>
    `https://transactioninfo.ethiotelecom.et/receipt/TB26${ref}?amt=${amt}${to ? `&to=${encodeURIComponent(to)}` : ''}`,
  AWASH: (ref, amt, to) =>
    `https://receipt.awashbank.com/?id=AW26${ref}&amt=${amt}${to ? `&to=${encodeURIComponent(to)}` : ''}`,
  DASHEN: (ref, amt, to) =>
    `https://receipt.dashenbank.com/?id=DS26${ref}&amt=${amt}${to ? `&to=${encodeURIComponent(to)}` : ''}`,
  BOA: (ref, amt, to) =>
    `https://receipt.bankofabyssinia.com/?id=BOA26${ref}&amt=${amt}${to ? `&to=${encodeURIComponent(to)}` : ''}`,
  MPESA: (ref, amt, to) =>
    `https://receipt.mpesa.com/?id=MP26${ref}&amt=${amt}${to ? `&to=${encodeURIComponent(to)}` : ''}`,
  COOP: (ref, amt, to) =>
    `https://receipt.coopbank.com/?id=CP26${ref}&amt=${amt}${to ? `&to=${encodeURIComponent(to)}` : ''}`,
};

export function SandboxDemoBar({
  expectedAmount,
  selectedRail = 'AUTO',
  receivingAccounts = [],
  onSelectPayload,
}: SandboxDemoBarProps) {
  const [open, setOpen] = useState(true);
  const amt = expectedAmount > 0 ? expectedAmount : 480;

  const accountFor = (provider: PaymentProvider): string | undefined =>
    receivingAccounts.find((a) => a.provider === provider && a.isActive)?.accountNumber;

  const activeRail: PaymentProvider = selectedRail === 'AUTO' ? 'CBE' : selectedRail;

  const scenarios = [
    {
      label: selectedRail === 'AUTO' ? 'Valid CBE' : `Valid ${selectedRail}`,
      tone: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20',
      build: () =>
        RAIL_URL_BUILDERS[activeRail](`VALID${makeSuffix()}`, amt, accountFor(activeRail)),
    },
    {
      label: 'Valid Telebirr',
      tone: 'border-sky-500/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20',
      build: () =>
        RAIL_URL_BUILDERS.TELEBIRR(`VALID${makeSuffix()}`, amt, accountFor('TELEBIRR')),
    },
    {
      label: 'Duplicate Ref',
      tone: 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20',
      build: () => `https://mbreciept.cbe.com.et/?id=FT26SEED0001&amt=${amt}`,
    },
    {
      label: 'Edited Amount',
      tone: 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20',
      build: () =>
        RAIL_URL_BUILDERS[activeRail](`EDITED${makeSuffix()}`, amt, accountFor(activeRail)),
    },
    {
      label: 'Wrong Account',
      tone: 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20',
      build: () => RAIL_URL_BUILDERS[activeRail](`WRONGACC${makeSuffix()}`, amt),
    },
    {
      label: 'Expired Receipt',
      tone: 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20',
      build: () =>
        RAIL_URL_BUILDERS[activeRail](`EXPIRED${makeSuffix()}`, amt, accountFor(activeRail)),
    },
    {
      label: 'Slow Bank Timeout',
      tone: 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20',
      build: () =>
        RAIL_URL_BUILDERS[activeRail](`TIMEOUT${makeSuffix()}`, amt, accountFor(activeRail)),
    },
  ];

  return (
    <div className="rounded-xl border border-amber-500/30 bg-amber-950/20">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left"
      >
        <div className="flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-amber-400" />
          <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
            Sandbox Demo Bar (Dev Simulator)
          </span>
        </div>
        {open ? (
          <ChevronUp className="h-4 w-4 text-amber-400" />
        ) : (
          <ChevronDown className="h-4 w-4 text-amber-400" />
        )}
      </button>

      {open && (
        <div className="border-t border-amber-500/20 px-3.5 py-3">
          <p className="mb-2 text-[11px] text-amber-200/70">
            1-click simulated receipt payloads for ETB {amt.toFixed(2)}:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {scenarios.map((sc) => (
              <button
                key={sc.label}
                type="button"
                onClick={() => onSelectPayload(sc.build())}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${sc.tone}`}
              >
                {sc.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
