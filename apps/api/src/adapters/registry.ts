import type { PaymentProvider } from '@kifyaguard/shared';
import { CbeAdapter } from './cbeAdapter.js';
import { CircuitBreaker } from './circuitBreaker.js';
import { GenericPrivateBankAdapter } from './genericPrivateBankAdapter.js';
import { TelebirrAdapter } from './telebirrAdapter.js';
import type { PaymentRailAdapter } from './types.js';

export class AdapterRegistry {
  private readonly adapters: Record<PaymentProvider, PaymentRailAdapter>;
  private readonly breakers: Record<PaymentProvider, CircuitBreaker>;

  constructor(sandboxMode: boolean = process.env.SANDBOX_MODE === 'true') {
    this.adapters = {
      CBE: new CbeAdapter(sandboxMode),
      TELEBIRR: new TelebirrAdapter(sandboxMode),
      AWASH: new GenericPrivateBankAdapter('AWASH', sandboxMode),
      DASHEN: new GenericPrivateBankAdapter('DASHEN', sandboxMode),
      BOA: new GenericPrivateBankAdapter('BOA', sandboxMode),
      MPESA: new GenericPrivateBankAdapter('MPESA', sandboxMode),
      COOP: new GenericPrivateBankAdapter('COOP', sandboxMode),
    };

    this.breakers = {
      CBE: new CircuitBreaker('CBE'),
      TELEBIRR: new CircuitBreaker('TELEBIRR'),
      AWASH: new CircuitBreaker('AWASH'),
      DASHEN: new CircuitBreaker('DASHEN'),
      BOA: new CircuitBreaker('BOA'),
      MPESA: new CircuitBreaker('MPESA'),
      COOP: new CircuitBreaker('COOP'),
    };
  }

  getAdapter(provider: PaymentProvider): PaymentRailAdapter {
    return this.adapters[provider];
  }

  getCircuitBreaker(provider: PaymentProvider): CircuitBreaker {
    return this.breakers[provider];
  }

  detectAdapter(rawInput: string, preferredProvider?: PaymentProvider): PaymentRailAdapter | null {
    if (preferredProvider) {
      const preferred = this.adapters[preferredProvider];
      if (preferred.parseInput(rawInput)) {
        return preferred;
      }
    }

    const order: PaymentProvider[] = ['CBE', 'TELEBIRR', 'AWASH', 'DASHEN', 'BOA', 'MPESA', 'COOP'];
    for (const provider of order) {
      const adapter = this.adapters[provider];
      if (adapter.parseInput(rawInput)) {
        return adapter;
      }
    }

    return null;
  }
}
