import { simulateSandboxVerification } from './sandboxSimulator.js';
import {
  AdapterInputError,
  NormalizedReceipt,
  ParsedInput,
  PaymentRailAdapter,
  TransientAdapterError,
  VerifyTransactionOptions,
} from './types.js';

const CBE_REF_REGEX = /\b(FT[A-Z0-9]{6,32})\b/i;

export class CbeAdapter implements PaymentRailAdapter {
  public readonly provider = 'CBE' as const;

  constructor(private readonly sandboxMode: boolean = process.env.SANDBOX_MODE === 'true') {}

  parseInput(input: string): ParsedInput | null {
    const trimmed = input.trim();
    if (!trimmed) return null;

    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const url = new URL(trimmed);
        const host = url.hostname.toLowerCase();
        if (
          host.includes('cbe.com.et') ||
          host.includes('mbreciept.cbe') ||
          host.includes('mbreceipt.cbe')
        ) {
          const idParam =
            url.searchParams.get('id') ??
            url.searchParams.get('ref') ??
            url.searchParams.get('transactionId');
          if (idParam && CBE_REF_REGEX.test(idParam)) {
            return {
              referenceId: idParam.match(CBE_REF_REGEX)![1].toUpperCase(),
              receiptUrl: trimmed,
            };
          }
          const pathMatch = url.pathname.match(CBE_REF_REGEX);
          if (pathMatch) {
            return {
              referenceId: pathMatch[1].toUpperCase(),
              receiptUrl: trimmed,
            };
          }
        }
      } catch {
        return null;
      }
    }

    const match = trimmed.match(CBE_REF_REGEX);
    if (match) {
      const ref = match[1].toUpperCase();
      return {
        referenceId: ref,
        receiptUrl: `https://mbreciept.cbe.com.et/?id=${encodeURIComponent(ref)}`,
      };
    }

    return null;
  }

  async verifyTransaction(
    input: string,
    options: VerifyTransactionOptions
  ): Promise<NormalizedReceipt> {
    const parsed = this.parseInput(input);
    if (!parsed) {
      throw new AdapterInputError('Input is not a valid CBE reference ID or mbreciept.cbe.com.et URL');
    }

    if (this.sandboxMode) {
      return simulateSandboxVerification(this.provider, input, parsed, options.timeoutMs);
    }

    const targetUrl =
      parsed.receiptUrl ?? `https://mbreciept.cbe.com.et/?id=${encodeURIComponent(parsed.referenceId)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);

    try {
      const response = await fetch(targetUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json, text/html' },
      });

      if (response.status >= 500) {
        throw new TransientAdapterError(`CBE endpoint returned HTTP ${response.status}`, response.status);
      }
      if (!response.ok) {
        throw new AdapterInputError(`CBE receipt not found (HTTP ${response.status})`);
      }

      const text = await response.text();
      return this.extractFromLivePayload(parsed, text);
    } catch (err) {
      if (err instanceof AdapterInputError || err instanceof TransientAdapterError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new TransientAdapterError(`CBE request timed out after ${options.timeoutMs}ms`, 504);
      }
      throw new TransientAdapterError(
        `CBE network error: ${err instanceof Error ? err.message : 'Unknown error'}`,
        503
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private extractFromLivePayload(parsed: ParsedInput, payloadText: string): NormalizedReceipt {
    // Attempt JSON first if CBE portal returns JSON API response, otherwise parse HTML text
    try {
      const json = JSON.parse(payloadText) as Record<string, unknown>;
      const settledAmount = Number(json.amount ?? json.settledAmount ?? 0);
      const recipientAccount = String(json.receiverAccount ?? json.recipientAccount ?? '');
      const senderName = String(json.payerName ?? json.senderName ?? 'CBE Customer');
      const txTimestamp = json.paymentDate ? new Date(String(json.paymentDate)) : new Date();
      if (!Number.isFinite(settledAmount) || settledAmount <= 0 || !recipientAccount) {
        throw new AdapterInputError('Incomplete CBE JSON receipt data');
      }
      return {
        provider: this.provider,
        referenceId: parsed.referenceId,
        settledAmount,
        senderName,
        recipientAccount,
        txTimestamp,
        rawReceiptUrl: parsed.receiptUrl,
      };
    } catch (err) {
      if (err instanceof AdapterInputError) throw err;
    }

    const amountMatch = payloadText.match(/Transferred Amount\s*[:\-]?\s*([0-9,]+(?:\.[0-9]+)?)\s*ETB/i);
    const receiverMatch = payloadText.match(/Receiver(?:'s)? Account\s*[:\-]?\s*([0-9*]+)/i);
    const payerMatch = payloadText.match(/Payer\s*[:\-]?\s*([A-Za-z\s]+)/i);
    const dateMatch = payloadText.match(/Payment Date\s*[:\-]?\s*([0-9/\-:\sAMP]+)/i);

    if (!amountMatch || !receiverMatch) {
      throw new AdapterInputError('Unable to parse live CBE receipt HTML');
    }

    const settledAmount = Number(amountMatch[1].replace(/,/g, ''));
    const parsedDate = dateMatch ? new Date(dateMatch[1].trim()) : new Date();

    return {
      provider: this.provider,
      referenceId: parsed.referenceId,
      settledAmount,
      senderName: payerMatch ? payerMatch[1].trim() : 'CBE Customer',
      recipientAccount: receiverMatch[1].trim(),
      txTimestamp: Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate,
      rawReceiptUrl: parsed.receiptUrl,
    };
  }
}
