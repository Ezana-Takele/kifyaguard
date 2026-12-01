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
 * Parses Ethiopian / bank receipt date strings including DD-MM-YYYY HH:mm:ss and MM/DD/YYYY.
 */
export function parseReceiptDate(raw: string | null | undefined): Date {
  if (!raw) return new Date();
  const trimmed = raw.trim();

  // Match DD-MM-YYYY HH:mm:ss or DD/MM/YYYY HH:mm:ss
  const dmyMatch = trimmed.match(
    /^(\d{1,2})[\-/](\d{1,2})[\-/](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?$/i
  );
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    let hour = Number(dmyMatch[4] ?? 0);
    const minute = Number(dmyMatch[5] ?? 0);
    const secondNum = Number(dmyMatch[6] ?? 0);
    const ampm = dmyMatch[7]?.toUpperCase();

    if (ampm === 'PM' && hour < 12) hour += 12;
    if (ampm === 'AM' && hour === 12) hour = 0;

    // If first <= 12 and second > 12, it is MM/DD/YYYY; otherwise treat as DD-MM-YYYY
    const isMdy = first <= 12 && second > 12;
    const day = isMdy ? second : first;
    const month = (isMdy ? first : second) - 1;

    const candidate = new Date(year, month, day, hour, minute, secondNum);
    if (!Number.isNaN(candidate.getTime())) {
      return candidate;
    }
  }

  const fallback = new Date(trimmed);
  return Number.isNaN(fallback.getTime()) ? new Date() : fallback;
}
