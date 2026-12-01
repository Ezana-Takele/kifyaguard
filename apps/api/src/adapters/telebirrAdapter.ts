import { htmlToPlainText, parseReceiptDate } from './liveParser.js';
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
    if (
      /^TB[A-Z0-9]{6,24}$/i.test(trimmed) ||
      /^telebirr:/i.test(trimmed) ||
      (/^[A-Z0-9]{8,20}$/i.test(trimmed) && !/^(FT|AW|DS|BOA|MP|CP)/i.test(trimmed))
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
        headers: {
          Accept: 'application/json, text/html, */*',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
      });

      if (response.status >= 500) {
        throw new TransientAdapterError(`Telebirr endpoint returned HTTP ${response.status}`, response.status);
      }
      if (!response.ok) {
        throw new AdapterInputError(`Telebirr receipt not found (HTTP ${response.status})`);
      }

      const text = await response.text();
      return this.extractFromLivePayload(parsed, text);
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

  extractFromLivePayload(parsed: ParsedInput, payloadText: string): NormalizedReceipt {
    const plainText = htmlToPlainText(payloadText);

    if (/this request is not correct/i.test(plainText)) {
      throw new AdapterInputError('Telebirr receipt reference was not found on Ethio Telecom');
    }

    // Handle bilingual Amharic + English labels (e.g. "Settled Amount / የተከፈለው መጠን 100.00 Birr")
    const amountMatch =
      plainText.match(/Settled\s*Amount[^0-9]{0,80}?([0-9,]+(?:\.[0-9]+)?)\s*(?:Birr|ETB)/i) ??
      plainText.match(/Total\s*(?:Paid\s*)?Amount[^0-9]{0,80}?([0-9,]+(?:\.[0-9]+)?)\s*(?:Birr|ETB)/i) ??
      plainText.match(/([0-9,]+(?:\.[0-9]+)?)\s*(?:Birr|ETB)/i);

    const receiverMatch =
      plainText.match(/Credited\s*party\s*account\s*no\.?[^0-9+*]{0,80}?([0-9+*]{4,24})/i) ??
      plainText.match(/(?:Credited\s*Account|Receiver\s*Account|To\s*Account)[^0-9+*]{0,80}?([0-9+*]{4,24})/i);

    const payerMatch = plainText.match(
      /(?:Payer\s*Name|Debited\s*Party\s*Name|Customer\s*Name)[^A-Za-z]{0,40}?([A-Za-z][A-Za-z\s.]{1,60}?)(?=\s+(?:Payer|Credited|Transaction|Payment|Settled|Receipt|የ|$))/i
    );

    const dateMatch = plainText.match(
      /(?:Payment\s*Date|Transaction\s*(?:Date|Time)|Date)[^0-9]{0,80}?([0-9]{1,4}[\-/][0-9]{1,2}[\-/][0-9]{2,4}(?:[\s,]+[0-9]{1,2}:[0-9]{2}(?::[0-9]{2})?(?:\s*[AP]M)?)?)/i
    );

    if (!amountMatch || !receiverMatch) {
      throw new AdapterInputError('Unable to parse live Telebirr receipt details');
    }

    const settledAmount = Number(amountMatch[1].replace(/,/g, ''));
    if (!Number.isFinite(settledAmount) || settledAmount <= 0) {
      throw new AdapterInputError('Invalid amount in live Telebirr receipt');
    }

    return {
      provider: this.provider,
      referenceId: parsed.referenceId,
      settledAmount,
      senderName: payerMatch ? payerMatch[1].trim() : 'Telebirr User',
      recipientAccount: receiverMatch[1].trim(),
      txTimestamp: parseReceiptDate(dateMatch?.[1]),
      rawReceiptUrl: parsed.receiptUrl,
    };
  }
}
