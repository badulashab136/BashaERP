/**
 * zatcaQr.ts — the ZATCA (KSA e-invoicing) Phase-1 QR code shown on every Tax
 * Invoice and Credit Note print view. ZATCA Phase 1 only requires the QR to
 * carry a TLV (tag-length-value) structure, base64-encoded, with 5 fields:
 * seller name, VAT number, timestamp, invoice total (incl. VAT), VAT total.
 * This is informational/display-only — it doesn't call ZATCA's API or do
 * real-time clearance (that's Phase 2, tracked separately).
 *
 * Renders with the `qrcode` npm package (already a project dependency) for a
 * standards-correct QR matrix, as a data URL ready for an <img> tag.
 */
import QRCode from 'qrcode';

export interface ZatcaQrInput {
  sellerName: string;
  vatNumber: string;
  /** ISO 8601 timestamp, e.g. '2026-12-05T16:37:00+03:00' */
  timestamp: string;
  /** Invoice/credit-note total including VAT, as a plain number string, e.g. '15274.30' */
  totalWithVat: string;
  /** VAT total, as a plain number string, e.g. '1992.30' */
  vatTotal: string;
}

function tlvField(tag: number, value: string): Uint8Array {
  const bytes = new TextEncoder().encode(value);
  const len = Math.min(255, bytes.length);
  const buf = new Uint8Array(2 + len);
  buf[0] = tag;
  buf[1] = len;
  buf.set(bytes.subarray(0, len), 2);
  return buf;
}

export function buildZatcaTlvBase64(input: ZatcaQrInput): string {
  const fields = [
    tlvField(1, input.sellerName || ''),
    tlvField(2, input.vatNumber || ''),
    tlvField(3, input.timestamp || ''),
    tlvField(4, input.totalWithVat || '0.00'),
    tlvField(5, input.vatTotal || '0.00'),
  ];
  const totalLen = fields.reduce((sum, f) => sum + f.length, 0);
  const merged = new Uint8Array(totalLen);
  let offset = 0;
  for (const f of fields) {
    merged.set(f, offset);
    offset += f.length;
  }
  let binary = '';
  for (let i = 0; i < merged.length; i++) binary += String.fromCharCode(merged[i]);
  return btoa(binary);
}

/** Returns a PNG data URL of the QR code, ready for <img src={...}>. */
export async function buildZatcaQrDataUrl(input: ZatcaQrInput): Promise<string> {
  const payload = buildZatcaTlvBase64(input);
  return QRCode.toDataURL(payload, { margin: 1, width: 220, errorCorrectionLevel: 'M' });
}
