import zlib from 'node:zlib';

/**
 * Strips HTML tags and normalizes whitespace for reliable regex extraction from bank HTML receipts.
 */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts readable ASCII text from uncompressed or FlateDecode-compressed PDF streams
 * (used when CBE returns application/pdf receipts).
 */
export function extractTextFromPdfBuffer(buf: Buffer): string {
  const rawLatin = buf.toString('latin1');
  const chunks: string[] = [rawLatin];

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(rawLatin)) !== null) {
    const streamBytes = Buffer.from(match[1], 'latin1');
    try {
      const inflated = zlib.inflateSync(streamBytes).toString('latin1');
      chunks.push(inflated);
    } catch {
      // Not FlateDecode or partial stream; ignore
    }
  }

  const combined = chunks.join('\n');
  const textOperators: string[] = [];
  const parenRegex = /\(([^()\\]{1,200}(?:\\.[^()\\]{0,200})*)\)/g;
  let opMatch: RegExpExecArray | null;
  while ((opMatch = parenRegex.exec(combined)) !== null) {
    textOperators.push(opMatch[1].replace(/\\([()\\])/g, '$1'));
  }

  if (textOperators.length > 0) {
    return textOperators.join(' ').replace(/\s+/g, ' ').trim();
  }
  return rawLatin.replace(/[^\x20-\x7E]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Parses Ethiopian / bank receipt date strings in East Africa Time (EAT, UTC+3).
 * Handles DD-MM-YYYY HH:mm:ss (Telebirr), M/D/YYYY, h:mm:ss AM/PM (CBE), and ISO timestamps.
 */
export function parseReceiptDate(raw: string | null | undefined, nowMs = Date.now()): Date {
  if (!raw) return new Date(nowMs);
  const trimmed = raw.trim();

  // If explicit ISO timezone is already present, let Date parse it directly
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    const iso = new Date(trimmed);
    if (!Number.isNaN(iso.getTime())) return iso;
  }

  const dmyMatch = trimmed.match(
    /^(\d{1,2})([\-/])(\d{1,2})[\-/](\d{4})(?:[\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?$/i
  );
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const sep = dmyMatch[2];
    const second = Number(dmyMatch[3]);
    const year = Number(dmyMatch[4]);
    let hour = Number(dmyMatch[5] ?? 0);
    const minute = Number(dmyMatch[6] ?? 0);
    const secondNum = Number(dmyMatch[7] ?? 0);
    const ampm = dmyMatch[8]?.toUpperCase();

    if (ampm === 'PM' && hour < 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;

    // Build UTC timestamp assuming EAT (UTC+3)
    const buildEatDate = (m: number, d: number) =>
      new Date(Date.UTC(year, m - 1, d, hour - 3, minute, secondNum));

    if (first > 12) {
      return buildEatDate(second, first); // DD-MM-YYYY
    }
    if (second > 12) {
      return buildEatDate(first, second); // MM/DD/YYYY
    }

    // Both <= 12 (e.g. 02/12/2026 vs 12/02/2026): pick interpretation closest to current time
    // Prefer DD-MM for '-' (Telebirr) and MM/DD for '/' with AM/PM (CBE) as tie-breaker
    const dmy = buildEatDate(second, first);
    const mdy = buildEatDate(first, second);
    const dmyDiff = Math.abs(nowMs - dmy.getTime());
    const mdyDiff = Math.abs(nowMs - mdy.getTime());

    if (Math.abs(dmyDiff - mdyDiff) > 60 * 60 * 1000) {
      return dmyDiff < mdyDiff ? dmy : mdy;
    }
    return sep === '/' && ampm ? mdy : dmy;
  }

  // Match YYYY-MM-DD HH:mm:ss (naive EAT)
  const ymdMatch = trimmed.match(
    /^(\d{4})[\-/](\d{1,2})[\-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/
  );
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    const hour = Number(ymdMatch[4] ?? 0);
    const minute = Number(ymdMatch[5] ?? 0);
    const secondNum = Number(ymdMatch[6] ?? 0);
    return new Date(Date.UTC(year, month - 1, day, hour - 3, minute, secondNum));
  }

  const fallback = new Date(trimmed);
  return Number.isNaN(fallback.getTime()) ? new Date(nowMs) : fallback;
}

/**
 * Optionally routes bank/Telebirr receipt fetches through an Ethiopian-region HTTP relay
 * when RECEIPT_PROXY_URL is configured (useful if cloud hosts are throttled/geoblocked).
 */
export function buildReceiptFetchOptions(
  targetUrl: string,
  acceptHeader: string,
  signal: AbortSignal
): { url: string; init: RequestInit } {
  const proxyBase = process.env.RECEIPT_PROXY_URL?.trim();
  const proxySecret = process.env.RECEIPT_PROXY_SECRET?.trim();

  let finalUrl = targetUrl;
  if (proxyBase) {
    if (proxyBase.includes('{url}')) {
      finalUrl = proxyBase.replace('{url}', encodeURIComponent(targetUrl));
    } else {
      const sep = proxyBase.includes('?')
        ? proxyBase.endsWith('=') || proxyBase.endsWith('&')
          ? ''
          : '&'
        : '?';
      finalUrl = `${proxyBase}${sep}url=${encodeURIComponent(targetUrl)}`;
    }
  }

  const headers: Record<string, string> = {
    Accept: acceptHeader,
    'Accept-Language': 'en-US,en;q=0.9',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
  };
  if (proxyBase && proxySecret) {
    headers['x-proxy-secret'] = proxySecret;
  }

  return {
    url: finalUrl,
    init: {
      method: 'GET',
      cache: 'no-store',
      signal,
      headers,
    },
  };
}

/**
 * Extracts inner Node/undici cause codes (e.g. ETIMEDOUT, ECONNRESET) from fetch TypeErrors.
 */
export function formatFetchError(err: unknown): string {
  if (!(err instanceof Error)) return 'Unknown error';
  const cause = (err as Error & { cause?: { code?: string; message?: string } }).cause;
  const detail = cause?.code ?? cause?.message;
  return detail ? `${err.message} (${detail})` : err.message;
}
