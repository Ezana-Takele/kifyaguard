import { describe, expect, it } from 'vitest';
import { CbeAdapter } from '../adapters/cbeAdapter.js';
import { CircuitBreaker, CircuitBreakerOpenError } from '../adapters/circuitBreaker.js';
import { GenericPrivateBankAdapter } from '../adapters/genericPrivateBankAdapter.js';
import { parseReceiptDate } from '../adapters/liveParser.js';
import { AdapterRegistry } from '../adapters/registry.js';
import { TelebirrAdapter } from '../adapters/telebirrAdapter.js';
import { TransientAdapterError } from '../adapters/types.js';

describe('Payment Rail Adapters & Circuit Breaker', () => {
  it('parses CBE reference IDs and mbreciept.cbe.com.et URLs', () => {
    const cbe = new CbeAdapter(true);
    expect(cbe.parseInput('FT26VALID1001')).toEqual({
      referenceId: 'FT26VALID1001',
      receiptUrl: 'https://apps.cbe.com.et:100/?id=FT26VALID1001',
    });

    expect(cbe.parseInput('https://mbreciept.cbe.com.et/?id=ft26abc999&amt=450')).toEqual({
      referenceId: 'FT26ABC999',
      receiptUrl: 'https://mbreciept.cbe.com.et/?id=ft26abc999&amt=450',
    });
  });

  it('parses Telebirr transaction IDs and receipt URLs', () => {
    const tb = new TelebirrAdapter(true);
    expect(tb.parseInput('TB26VALID8899')).toEqual({
      referenceId: 'TB26VALID8899',
      receiptUrl: 'https://transactioninfo.ethiotelecom.et/receipt/TB26VALID8899',
    });

    expect(tb.parseInput('https://transactioninfo.ethiotelecom.et/receipt/TB99SEED0002')).toEqual({
      referenceId: 'TB99SEED0002',
      receiptUrl: 'https://transactioninfo.ethiotelecom.et/receipt/TB99SEED0002',
    });

    expect(tb.parseInput('BKA7A89XYZ')).toEqual({
      referenceId: 'BKA7A89XYZ',
      receiptUrl: 'https://transactioninfo.ethiotelecom.et/receipt/BKA7A89XYZ',
    });

    expect(tb.parseInput('{"transactionId":"CI12ABC345"}')).toEqual({
      referenceId: 'CI12ABC345',
      receiptUrl: 'https://transactioninfo.ethiotelecom.et/receipt/CI12ABC345',
    });

    // Real Telebirr Base64 EMVCo TLV receipt QR code
    expect(
      tb.parseInput('ODAxODAwMDIwNjAxMDI5MTAyMDEzMTgxMjQwMDBBNDE0MjQzMzE0NDMyNDUzMzQ2MzQ2MzA0RTk2OQ==')
    ).toEqual({
      referenceId: 'ABC1D2E3F4',
      receiptUrl: 'https://transactioninfo.ethiotelecom.et/receipt/ABC1D2E3F4',
    });

    const userStyleB64 = Buffer.from(
      `80180002060102910201338124100A${Buffer.from('DL21234567').toString('hex')}04E969`,
      'latin1'
    ).toString('base64');
    expect(tb.parseInput(userStyleB64)).toEqual({
      referenceId: 'DL21234567',
      receiptUrl: 'https://transactioninfo.ethiotelecom.et/receipt/DL21234567',
    });
  });

  it('auto-detects CBE, Telebirr, and Private Banks in AdapterRegistry', () => {
    const registry = new AdapterRegistry(true);
    expect(registry.detectAdapter('https://mbreciept.cbe.com.et/?id=FT26XYZ123')?.provider).toBe('CBE');
    expect(registry.detectAdapter('https://transactioninfo.ethiotelecom.et/receipt/TB26XYZ123')?.provider).toBe(
      'TELEBIRR'
    );
    expect(registry.detectAdapter('AW26XYZ123')?.provider).toBe('AWASH');
    expect(registry.detectAdapter('DS26XYZ123')?.provider).toBe('DASHEN');
    expect(registry.detectAdapter('BOA26XYZ123')?.provider).toBe('BOA');
    expect(registry.detectAdapter('MP26XYZ123')?.provider).toBe('MPESA');
    expect(registry.detectAdapter('CP26XYZ123')?.provider).toBe('COOP');
    expect(new GenericPrivateBankAdapter('AWASH', true).parseInput('invalid')).toBeNull();
  });

  it('opens circuit breaker after consecutive transient failures', async () => {
    const breaker = new CircuitBreaker('CBE', 2, 10_000);
    const failFn = async () => {
      throw new TransientAdapterError('503', 503);
    };

    await expect(breaker.execute(failFn)).rejects.toThrow(TransientAdapterError);
    await expect(breaker.execute(failFn)).rejects.toThrow(TransientAdapterError);
    expect(breaker.getState()).toBe('OPEN');
    await expect(breaker.execute(async () => 'ok')).rejects.toThrow(CircuitBreakerOpenError);
  });

  it('parses live HTML CBE and Telebirr receipts with masked accounts and DD-MM-YYYY dates', () => {
    const cbeLive = new CbeAdapter(false);
    const cbeHtml = `
      <table>
        <tr><td>Payer</td><td>Abebe Kebede</td></tr>
        <tr><td>Receiver Account</td><td>1****6526</td></tr>
        <tr><td>Transferred Amount</td><td>1,250.50 ETB</td></tr>
        <tr><td>Payment Date</td><td>01-12-2026 19:05:10</td></tr>
      </table>
    `;
    const cbeParsed = cbeLive.extractFromLivePayload(
      { referenceId: 'FT26LIVE1001', receiptUrl: 'https://mbreciept.cbe.com.et/?id=FT26LIVE1001' },
      cbeHtml
    );
    expect(cbeParsed.settledAmount).toBe(1250.5);
    expect(cbeParsed.recipientAccount).toBe('1****6526');
    expect(cbeParsed.senderName).toBe('Abebe Kebede');

    const tbLive = new TelebirrAdapter(false);
    const tbHtml = `
      <table>
        <tr><td>Payer Name</td><td>Selamawit Tesfaye</td></tr>
        <tr><td>Credited Party Account No</td><td>2519****1629</td></tr>
        <tr><td>Settled Amount</td><td>450.00 Birr</td></tr>
        <tr><td>Payment Date</td><td>01-12-2026 19:10:00</td></tr>
      </table>
    `;
    const tbParsed = tbLive.extractFromLivePayload(
      { referenceId: 'BKA7A89XYZ', receiptUrl: 'https://transactioninfo.ethiotelecom.et/receipt/BKA7A89XYZ' },
      tbHtml
    );
    expect(tbParsed.settledAmount).toBe(450);
    expect(tbParsed.recipientAccount).toBe('2519****1629');
    expect(tbParsed.senderName).toBe('Selamawit Tesfaye');
  });

  it('parses real CBE PDF layout, bilingual Telebirr HTML, and EAT (UTC+3) timestamps', () => {
    const cbeLive = new CbeAdapter(false);
    const cbePdfText = `
      Commercial Bank of Ethiopia
      Payment Information
      Payer ABEBE KEBEDE
      Account 1****1111
      Receiver NUHAMIN ALEMAYEHU TEKLE
      Account 1****6526
      Payment Date & Time 12/2/2026, 1:08:00 AM
      Reference No. (VAT Invoice No) FT26ABC12345
      Transferred Amount 100.00 ETB
    `;
    const cbeParsed = cbeLive.extractFromLivePayload(
      { referenceId: 'FT26ABC12345', receiptUrl: 'https://apps.cbe.com.et:100/?id=FT26ABC12345' },
      cbePdfText
    );
    expect(cbeParsed.settledAmount).toBe(100);
    expect(cbeParsed.recipientAccount).toBe('1****6526');
    expect(
      parseReceiptDate('12/2/2026, 1:08:00 AM', Date.parse('2026-12-01T22:15:00Z')).toISOString()
    ).toBe('2026-12-01T22:08:00.000Z');

    const tbLive = new TelebirrAdapter(false);
    const tbBilingualHtml = `
      <table>
        <tr><td>የከፋይ ስም/Payer Name</td><td>Dawit Mekonnen</td></tr>
        <tr><td>የገንዘብ ተቀባይ ቴሌብር ቁ./Credited party account no.</td><td>2519****1629</td></tr>
        <tr><td>የክፍያ ቀን/Payment Date</td><td>02-12-2026 01:08:00</td></tr>
        <tr><td>የተከፈለው መጠን/Settled Amount</td><td>100.00 Birr</td></tr>
      </table>
    `;
    const tbParsed = tbLive.extractFromLivePayload(
      { referenceId: 'BKA7A89XYZ', receiptUrl: 'https://transactioninfo.ethiotelecom.et/receipt/BKA7A89XYZ' },
      tbBilingualHtml
    );
    expect(tbParsed.settledAmount).toBe(100);
    expect(tbParsed.recipientAccount).toBe('2519****1629');
    expect(
      parseReceiptDate('02-12-2026 01:08:00', Date.parse('2026-12-01T22:15:00Z')).toISOString()
    ).toBe('2026-12-01T22:08:00.000Z');
  });

  it('parses Telebirr horizontal invoice table HTML without hitting Invoice No digits or fee-inclusive total', () => {
    const tbLive = new TelebirrAdapter(false);
    const realStyleHtml = `
      <table>
        <tr><td>የከፋይ ስም/Payer Name</td><td>Abebe Bikila</td></tr>
        <tr><td>የገንዘብ ተቀባይ ስም/Credited Party name</td><td>Boutique Owner</td></tr>
        <tr><td>የገንዘብ ተቀባይ ቴሌብር ቁ./Credited party account no</td><td>2519****1629</td></tr>
        <tr><td>የክፍያው ሁኔታ/transaction status</td><td>Completed</td></tr>
      </table>
      <table>
        <tr>
          <td>የክፍያ ቁጥር/Invoice No.</td>
          <td>የክፍያ ቀን/Payment date</td>
          <td>የተከፈለው መጠን/Settled Amount</td>
        </tr>
        <tr>
          <td> DL2106QRH5</td>
          <td> 02-12-2026 01:27:56</td>
          <td> 5 Birr</td>
        </tr>
        <tr><td>የአገልግሎት ክፍያ/Service fee</td><td>0.87 Birr</td></tr>
        <tr><td>ጠቅላላ የተከፈለ/Total Paid Amount</td><td>6 Birr</td></tr>
      </table>
    `;

    const parsed = tbLive.extractFromLivePayload(
      { referenceId: 'DL2106QRH5', receiptUrl: 'https://transactioninfo.ethiotelecom.et/receipt/DL2106QRH5' },
      realStyleHtml
    );

    expect(parsed.settledAmount).toBe(5);
    expect(parsed.recipientAccount).toBe('2519****1629');
    expect(parsed.senderName).toBe('Abebe Bikila');
    expect(parsed.txTimestamp.toISOString()).toBe('2026-12-01T22:27:56.000Z');

    const pendingHtml = realStyleHtml.replace('Completed', 'Pending');
    expect(() =>
      tbLive.extractFromLivePayload(
        { referenceId: 'DL2106QRH5', receiptUrl: 'https://transactioninfo.ethiotelecom.et/receipt/DL2106QRH5' },
        pendingHtml
      )
    ).toThrow(/not Completed/i);
  });
});
