import {
  extractTextFromPdfBuffer,
  htmlToPlainText,
  parseReceiptDate,
} from './liveParser.js';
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
        headers: {
          Accept: 'application/json, text/html, application/pdf, */*',
          'User-Agent': 'KifyaGuard/1.0',
        },
      });

      if (response.status >= 500) {
        throw new TransientAdapterError(`CBE endpoint returned HTTP ${response.status}`, response.status);
      }
      if (!response.ok) {
        throw new AdapterInputError(`CBE receipt not found (HTTP ${response.status})`);
      }

      const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
      if (contentType.includes('application/pdf')) {
        const buffer = Buffer.from(await response.arrayBuffer());
        const pdfText = extractTextFromPdfBuffer(buffer);
        return this.extractFromLiveText(parsed, pdfText);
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

  extractFromLivePayload(parsed: ParsedInput, payloadText: string): NormalizedReceipt {
    // Attempt JSON first if CBE portal returns JSON API response
    const trimmed = payloadText.trim();
    if (trimmed.startsWith('{')) {
      try {
        const json = JSON.parse(trimmed) as Record<string, unknown>;
        const settledAmount = Number(json.amount ?? json.settledAmount ?? 0);
        const recipientAccount = String(json.receiverAccount ?? json.recipientAccount ?? '');
        const senderName = String(json.payerName ?? json.senderName ?? 'CBE Customer');
        const txTimestamp = json.paymentDate ? parseReceiptDate(String(json.paymentDate)) : new Date();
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
    }

    const plainText = htmlToPlainText(payloadText);
    return this.extractFromLiveText(parsed, plainText);
  }

  private extractFromLiveText(parsed: ParsedInput, plainText: string): NormalizedReceipt {
    const amountMatch = plainText.match(
      /(?:Transferred Amount|Amount)\s*[:\-]?\s*([0-9,]+(?:\.[0-9]+)?)\s*(?:ETB|Birr)/i
    );
    const receiverMatch = plainText.match(
      /(?:Receiver(?:'s)? Account|Receiver Account|Credited Account)\s*[:\-]?\s*([0-9*]{4,24})/i
    );
    const payerMatch = plainText.match(
      /Payer\s*[:\-]?\s*([A-Za-z][A-Za-z\s.]{1,60}?)(?=\s+(?:Account|Payment|Reference|Transferred|Receiver|$))/i
    );
    const dateMatch = plainText.match(
      /(?:Payment Date|Date)\s*(?:& Time)?\s*[:\-]?\s*([0-9]{1,4}[\-/][0-9]{1,2}[\-/][0-9]{2,4}(?:\s+[0-9]{1,2}:[0-9]{2}(?::[0-9]{2})?(?:\s*[AP]M)?)?)/i
    );

    if (!amountMatch || !receiverMatch) {
      throw new AdapterInputError('Unable to parse live CBE receipt details');
    }

    const settledAmount = Number(amountMatch[1].replace(/,/g, ''));
    if (!Number.isFinite(settledAmount) || settledAmount <= 0) {
      throw new AdapterInputError('Invalid amount in live CBE receipt');
    }

    return {
      provider: this.provider,
      referenceId: parsed.referenceId,
      settledAmount,
      senderName: payerMatch ? payerMatch[1].trim() : 'CBE Customer',
      recipientAccount: receiverMatch[1].trim(),
      txTimestamp: parseReceiptDate(dateMatch?.[1]),
      rawReceiptUrl: parsed.receiptUrl,
    };
  }
}
