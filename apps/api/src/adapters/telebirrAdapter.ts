import { simulateSandboxVerification } from './sandboxSimulator.js';
import {
  AdapterInputError,
  NormalizedReceipt,
  ParsedInput,
  PaymentRailAdapter,
  TransientAdapterError,
  VerifyTransactionOptions,
} from './types.js';

const TELEBIRR_REF_REGEX = /\b(TB[A-Z0-9]{6,24}|[A-Z0-9]{8,20})\b/i;

export class TelebirrAdapter implements PaymentRailAdapter {
  public readonly provider = 'TELEBIRR' as const;

  constructor(private readonly sandboxMode: boolean = process.env.SANDBOX_MODE === 'true') {}

  parseInput(input: string): ParsedInput | null {
    const trimmed = input.trim();
    if (!trimmed) return null;

    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const url = new URL(trimmed);
        const host = url.hostname.toLowerCase();
        if (host.includes('ethiotelecom.et') || host.includes('telebirr')) {
          const idParam =
            url.searchParams.get('id') ??
            url.searchParams.get('receiptNo') ??
            url.searchParams.get('trxId') ??
            url.searchParams.get('txId');
          if (idParam) {
            return {
              referenceId: idParam.toUpperCase(),
              receiptUrl: trimmed,
            };
          }
          const segments = url.pathname.split('/').filter(Boolean);
          const lastSegment = segments[segments.length - 1];
          if (lastSegment && lastSegment.length >= 6) {
            return {
              referenceId: lastSegment.toUpperCase(),
              receiptUrl: trimmed,
            };
          }
        }
      } catch {
        return null;
      }
    }

    // Handle JSON payloads sometimes embedded in Telebirr receipt QRs
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsedJson = JSON.parse(trimmed) as Record<string, unknown>;
        const txRef =
          parsedJson.transactionId ??
          parsedJson.trxId ??
          parsedJson.receiptNo ??
          parsedJson.referenceId ??
          parsedJson.id;
        if (typeof txRef === 'string' && txRef.trim().length >= 6) {
          const ref = txRef.trim().toUpperCase();
          return {
            referenceId: ref,
            receiptUrl: `https://transactioninfo.ethiotelecom.et/receipt/${encodeURIComponent(ref)}`,
          };
        }
      } catch {
        // ignore invalid JSON
      }
    }

    // Standard TB... refs or real Telebirr alphanumeric transaction IDs (e.g. BKA7A89XYZ)
    // Skip prefixes belonging to other banks (FT, AW, DS, BOA, MP, CP)
    if (
      (/^TB[A-Z0-9]{6,24}$/i.test(trimmed) ||
        /^telebirr:/i.test(trimmed) ||
        (/^[A-Z0-9]{8,20}$/i.test(trimmed) && !/^(FT|AW|DS|BOA|MP|CP)/i.test(trimmed)))
    ) {
      const cleaned = trimmed.replace(/^telebirr:/i, '').trim();
      const match = cleaned.match(TELEBIRR_REF_REGEX);
      if (match) {
        const ref = match[1].toUpperCase();
        return {
          referenceId: ref,
          receiptUrl: `https://transactioninfo.ethiotelecom.et/receipt/${encodeURIComponent(ref)}`,
        };
      }
    }

    return null;
  }

  async verifyTransaction(
    input: string,
    options: VerifyTransactionOptions
  ): Promise<NormalizedReceipt> {
    const parsed = this.parseInput(input);
    if (!parsed) {
      throw new AdapterInputError('Input is not a valid Telebirr transaction ID or receipt URL');
    }

    if (this.sandboxMode) {
      return simulateSandboxVerification(this.provider, input, parsed, options.timeoutMs);
    }

    const targetUrl =
      parsed.receiptUrl ??
      `https://transactioninfo.ethiotelecom.et/receipt/${encodeURIComponent(parsed.referenceId)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);

    try {
      const response = await fetch(targetUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json, text/html' },
      });

      if (response.status >= 500) {
        throw new TransientAdapterError(`Telebirr endpoint returned HTTP ${response.status}`, response.status);
      }
      if (!response.ok) {
        throw new AdapterInputError(`Telebirr receipt not found (HTTP ${response.status})`);
      }

      const text = await response.text();
      const amountMatch = text.match(/Settled Amount\s*[:\-]?\s*([0-9,]+(?:\.[0-9]+)?)\s*Birr/i);
      const receiverMatch = text.match(/Credited Party Account No\s*[:\-]?\s*([0-9*]+)/i);
      const payerMatch = text.match(/Payer Name\s*[:\-]?\s*([A-Za-z\s]+)/i);

      if (!amountMatch || !receiverMatch) {
        throw new AdapterInputError('Unable to parse live Telebirr receipt');
      }

      return {
        provider: this.provider,
        referenceId: parsed.referenceId,
        settledAmount: Number(amountMatch[1].replace(/,/g, '')),
        senderName: payerMatch ? payerMatch[1].trim() : 'Telebirr User',
        recipientAccount: receiverMatch[1].trim(),
        txTimestamp: new Date(),
        rawReceiptUrl: parsed.receiptUrl,
      };
    } catch (err) {
      if (err instanceof AdapterInputError || err instanceof TransientAdapterError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new TransientAdapterError(`Telebirr request timed out after ${options.timeoutMs}ms`, 504);
      }
      throw new TransientAdapterError(
        `Telebirr network error: ${err instanceof Error ? err.message : 'Unknown error'}`,
        503
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
