/**
 * Pure, zero-dependency PDF 1.4 Order Summary Receipt generator for Kora.
 * Produces a clean, universally readable A4 vector PDF receipt containing
 * order metadata, itemized purchases, transparent GST/discount/delivery totals,
 * chronological fulfillment history, and optional delivery rating feedback.
 */

import type { OrderRecord } from '../types/commerce.ts';
import {
  buildOrderJourney,
  getDeliveryRatingLabel,
  getOrderStatusLabel,
} from './orderTimeline.ts';

const PAGE_WIDTH = 595.28; // A4 width in pt
const PAGE_HEIGHT = 841.89; // A4 height in pt
const MARGIN_X = 48;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;

/**
 * Normalizes strings to clean PDF WinAnsi ASCII so standard Type1 Base-14 fonts
 * render crisply with zero garbled glyphs across Chrome, Preview, and Acrobat.
 */
export function sanitizePdfText(input: string): string {
  return input
    .replace(/₹/g, 'INR ')
    .replace(/[—–]/g, '-')
    .replace(/[·•]/g, '|')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfLiteral(text: string): string {
  return sanitizePdfText(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function formatPdfInr(amount: number): string {
  return `INR ${Math.round(amount).toLocaleString('en-IN')}`;
}

function formatPdfDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return sanitizePdfText(iso);
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Word-wraps text cleanly within an estimated character width for Helvetica/Times.
 */
function wrapText(text: string, maxChars: number): string[] {
  const clean = sanitizePdfText(text);
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

type FontKey = 'F1' | 'F2' | 'F3' | 'F4' | 'F5';
// F1: Helvetica, F2: Helvetica-Bold, F3: Times-Bold, F4: Courier, F5: Helvetica-Oblique

const RGB = {
  ivory: '0.980 0.969 0.949',
  forest: '0.122 0.302 0.227',
  saffron: '0.949 0.663 0.231',
  ink: '0.110 0.106 0.094',
  muted: '0.420 0.404 0.373',
  border: '0.882 0.859 0.812',
  white: '1 1 1',
};

/**
 * Generates a complete, valid PDF 1.4 binary Uint8Array for the given order.
 */
export function generateOrderReceiptPdf(order: OrderRecord): Uint8Array {
  const journey = buildOrderJourney(order);
  const ops: string[] = [];

  const drawRect = (x: number, yBottom: number, w: number, h: number, fillRgb: string, strokeRgb?: string) => {
    ops.push('q');
    ops.push(`${fillRgb} rg`);
    if (strokeRgb) {
      ops.push(`${strokeRgb} RG`);
      ops.push('0.75 w');
      ops.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re B`);
    } else {
      ops.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
    }
    ops.push('Q');
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, strokeRgb: string, width = 0.75) => {
    ops.push('q');
    ops.push(`${strokeRgb} RG`);
    ops.push(`${width.toFixed(2)} w`);
    ops.push(`${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
    ops.push('Q');
  };

  const drawText = (
    text: string,
    x: number,
    y: number,
    options: { font?: FontKey; size?: number; color?: string; align?: 'left' | 'right' } = {}
  ) => {
    const font = options.font ?? 'F1';
    const size = options.size ?? 10;
    const color = options.color ?? RGB.ink;
    const escaped = escapePdfLiteral(text);
    let drawX = x;
    if (options.align === 'right') {
      const avgCharWidth = font === 'F4' ? size * 0.6 : font === 'F2' || font === 'F3' ? size * 0.54 : size * 0.50;
      const estimatedWidth = sanitizePdfText(text).length * avgCharWidth;
      drawX = Math.max(MARGIN_X, x - estimatedWidth);
    }
    ops.push('BT');
    ops.push(`${color} rg`);
    ops.push(`/${font} ${size.toFixed(1)} Tf`);
    ops.push(`1 0 0 1 ${drawX.toFixed(2)} ${y.toFixed(2)} Tm`);
    ops.push(`(${escaped}) Tj`);
    ops.push('ET');
  };

  // --- 1. Editorial Brand Header Band ---
  const headerHeight = 96;
  const headerBottom = PAGE_HEIGHT - headerHeight;
  drawRect(0, headerBottom, PAGE_WIDTH, headerHeight, RGB.ivory);
  drawLine(0, headerBottom, PAGE_WIDTH, headerBottom, RGB.saffron, 2);

  drawText('Kora', MARGIN_X, PAGE_HEIGHT - 44, { font: 'F3', size: 26, color: RGB.forest });
  drawText('Trust-First AI Commerce | Official Order Summary & Receipt', MARGIN_X, PAGE_HEIGHT - 64, {
    font: 'F1',
    size: 9.5,
    color: RGB.muted,
  });

  drawText('ORDER SUMMARY RECEIPT', PAGE_WIDTH - MARGIN_X, PAGE_HEIGHT - 36, {
    font: 'F2',
    size: 10,
    color: RGB.forest,
    align: 'right',
  });
  drawText(order.id, PAGE_WIDTH - MARGIN_X, PAGE_HEIGHT - 52, {
    font: 'F4',
    size: 11,
    color: RGB.ink,
    align: 'right',
  });
  drawText(
    `Placed ${formatPdfDate(order.createdAt)} | ${getOrderStatusLabel(order.status)}`,
    PAGE_WIDTH - MARGIN_X,
    PAGE_HEIGHT - 68,
    { font: 'F1', size: 9, color: RGB.muted, align: 'right' }
  );

  let y = headerBottom - 28;

  // --- 2. Customer & Payment Metadata (2-column block) ---
  const colRightX = MARGIN_X + 275;
  drawText('BILLED & SHIPPED TO', MARGIN_X, y, { font: 'F2', size: 8.5, color: RGB.forest });
  drawText('PAYMENT & ORDER DETAILS', colRightX, y, { font: 'F2', size: 8.5, color: RGB.forest });
  y -= 16;

  drawText(order.customerName, MARGIN_X, y, { font: 'F2', size: 11, color: RGB.ink });
  drawText(`Method: ${order.paymentMethod.toUpperCase()}`, colRightX, y, {
    font: 'F1',
    size: 9.5,
    color: RGB.ink,
  });
  y -= 14;

  drawText(order.customerEmail, MARGIN_X, y, { font: 'F1', size: 9.5, color: RGB.muted });
  const paymentLabel =
    order.paymentStatus === 'paid_test'
      ? 'Paid (Verified)'
      : order.paymentStatus === 'cod_pending'
      ? 'Cash on Delivery (Pending)'
      : 'Refunded';
  drawText(`Payment status: ${paymentLabel}`, colRightX, y, {
    font: 'F1',
    size: 9.5,
    color: RGB.muted,
  });
  y -= 14;

  const addrLines = wrapText(order.shippingAddress, 44).slice(0, 2);
  drawText(addrLines[0] ?? '', MARGIN_X, y, { font: 'F1', size: 9.5, color: RGB.muted });
  drawText(
    order.couponCode ? `Coupon applied: ${order.couponCode}` : 'Coupon applied: None',
    colRightX,
    y,
    { font: 'F1', size: 9.5, color: RGB.muted }
  );
  if (addrLines[1]) {
    y -= 13;
    drawText(addrLines[1], MARGIN_X, y, { font: 'F1', size: 9.5, color: RGB.muted });
  }

  y -= 22;
  drawLine(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y, RGB.border, 0.75);
  y -= 22;

  // --- 3. Itemized Purchase Table ---
  drawText('PURCHASED ITEMS', MARGIN_X, y, { font: 'F2', size: 9, color: RGB.forest });
  y -= 12;

  const tableHeaderH = 24;
  drawRect(MARGIN_X, y - tableHeaderH, CONTENT_WIDTH, tableHeaderH, RGB.ivory, RGB.border);
  const headerTextY = y - 15.5;
  drawText('Item & Variant', MARGIN_X + 10, headerTextY, { font: 'F2', size: 9, color: RGB.ink });
  drawText('Qty', MARGIN_X + 320, headerTextY, { font: 'F2', size: 9, color: RGB.ink, align: 'right' });
  drawText('Unit Price', MARGIN_X + 405, headerTextY, { font: 'F2', size: 9, color: RGB.ink, align: 'right' });
  drawText('Line Total', PAGE_WIDTH - MARGIN_X - 10, headerTextY, {
    font: 'F2',
    size: 9,
    color: RGB.ink,
    align: 'right',
  });
  y -= tableHeaderH + 14;

  for (const item of order.items) {
    const titleLines = wrapText(item.productTitle, 44).slice(0, 2);
    const lineTotal = item.unitPrice * item.quantity;
    drawText(titleLines[0] ?? item.productTitle, MARGIN_X + 10, y, {
      font: 'F2',
      size: 9.5,
      color: RGB.ink,
    });
    drawText(String(item.quantity), MARGIN_X + 320, y, {
      font: 'F1',
      size: 9.5,
      color: RGB.ink,
      align: 'right',
    });
    drawText(formatPdfInr(item.unitPrice), MARGIN_X + 405, y, {
      font: 'F1',
      size: 9.5,
      color: RGB.muted,
      align: 'right',
    });
    drawText(formatPdfInr(lineTotal), PAGE_WIDTH - MARGIN_X - 10, y, {
      font: 'F2',
      size: 9.5,
      color: RGB.ink,
      align: 'right',
    });

    if (titleLines[1]) {
      y -= 12;
      drawText(titleLines[1], MARGIN_X + 10, y, { font: 'F2', size: 9.5, color: RGB.ink });
    }
    y -= 13;
    drawText(`Variant: ${item.variantLabel}`, MARGIN_X + 10, y, {
      font: 'F1',
      size: 8.5,
      color: RGB.muted,
    });
    y -= 10;
    drawLine(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y, RGB.border, 0.5);
    y -= 15;
  }

  // --- 4. Transparent Why-This-Price Summary Box ---
  const summaryBoxW = 235;
  const summaryBoxX = PAGE_WIDTH - MARGIN_X - summaryBoxW;
  const summaryRows: Array<{ label: string; value: string; bold?: boolean }> = [
    { label: 'Subtotal (incl. GST)', value: formatPdfInr(order.subtotal) },
    { label: 'GST component included', value: formatPdfInr(order.taxTotal) },
  ];
  if (order.discountTotal > 0) {
    summaryRows.push({
      label: order.couponCode ? `Coupon (${order.couponCode})` : 'Discount',
      value: `- ${formatPdfInr(order.discountTotal)}`,
    });
  }
  summaryRows.push({
    label: 'Delivery',
    value: order.deliveryTotal === 0 ? 'Free' : formatPdfInr(order.deliveryTotal),
  });
  summaryRows.push({ label: 'Grand Total Paid', value: formatPdfInr(order.grandTotal), bold: true });

  const boxH = summaryRows.length * 17 + 16;
  const boxBottom = y - boxH + 6;
  drawRect(summaryBoxX, boxBottom, summaryBoxW, boxH, RGB.ivory, RGB.border);

  let sy = y - 8;
  for (const row of summaryRows) {
    if (row.bold) {
      drawLine(summaryBoxX + 10, sy + 11, summaryBoxX + summaryBoxW - 10, sy + 11, RGB.border, 0.75);
      sy -= 3;
    }
    drawText(row.label, summaryBoxX + 12, sy, {
      font: row.bold ? 'F2' : 'F1',
      size: row.bold ? 10 : 9,
      color: row.bold ? RGB.forest : RGB.muted,
    });
    drawText(row.value, summaryBoxX + summaryBoxW - 12, sy, {
      font: row.bold ? 'F2' : 'F1',
      size: row.bold ? 10.5 : 9,
      color: row.bold ? RGB.forest : RGB.ink,
      align: 'right',
    });
    sy -= 17;
  }

  y = boxBottom - 26;

  // --- 5. Purchase History & Order Status Timeline ---
  drawText(
    `ORDER STATUS & PURCHASE HISTORY (${journey.progressPercent}% COMPLETE)`,
    MARGIN_X,
    y,
    { font: 'F2', size: 9, color: RGB.forest }
  );
  y -= 10;
  drawLine(MARGIN_X, y, PAGE_WIDTH - MARGIN_X, y, RGB.border, 0.75);
  y -= 18;

  for (const step of journey.milestones) {
    if (y < 110) break;
    const tag =
      step.state === 'completed'
        ? '[DONE]'
        : step.state === 'current'
        ? '[ACTIVE]'
        : '[PENDING]';
    const tagColor =
      step.state === 'completed'
        ? RGB.forest
        : step.state === 'current'
        ? RGB.saffron
        : RGB.muted;

    drawText(tag, MARGIN_X, y, { font: 'F4', size: 8.5, color: tagColor });
    drawText(step.title, MARGIN_X + 58, y, { font: 'F2', size: 9.5, color: RGB.ink });
    drawText(step.timestamp, PAGE_WIDTH - MARGIN_X, y, {
      font: 'F1',
      size: 8.5,
      color: RGB.muted,
      align: 'right',
    });
    y -= 13;

    const detailLines = wrapText(step.detail, 76).slice(0, 2);
    for (const dl of detailLines) {
      drawText(dl, MARGIN_X + 58, y, { font: 'F1', size: 8.5, color: RGB.muted });
      y -= 12;
    }
    y -= 5;
  }

  // --- 6. Delivery Rating Summary (when submitted) ---
  if (order.deliveryFeedback && y > 96) {
    y -= 8;
    const fb = order.deliveryFeedback;
    const fbCommentLines = fb.comment ? wrapText(`"${fb.comment}"`, 78).slice(0, 2) : [];
    const fbH = 38 + fbCommentLines.length * 12;
    drawRect(MARGIN_X, y - fbH, CONTENT_WIDTH, fbH, RGB.ivory, RGB.border);
    drawText('DELIVERY EXPERIENCE RATING', MARGIN_X + 12, y - 15, {
      font: 'F2',
      size: 8.5,
      color: RGB.forest,
    });
    drawText(
      `${fb.rating}/5 Stars - ${getDeliveryRatingLabel(fb.rating)} (Submitted ${fb.submittedAt})`,
      MARGIN_X + 12,
      y - 29,
      { font: 'F2', size: 9.5, color: RGB.ink }
    );
    let fy = y - 42;
    for (const line of fbCommentLines) {
      drawText(line, MARGIN_X + 12, fy, { font: 'F5', size: 8.5, color: RGB.muted });
      fy -= 12;
    }
  }

  // --- 7. Quiet Editorial Footer ---
  drawLine(MARGIN_X, 56, PAGE_WIDTH - MARGIN_X, 56, RGB.border, 0.75);
  drawText(
    'Kora Commerce | Honest Pricing & Verified Fulfillment Ledger | Support: care@kora.shop',
    MARGIN_X,
    40,
    { font: 'F1', size: 8, color: RGB.muted }
  );
  drawText(`Receipt ID: ${order.id}`, PAGE_WIDTH - MARGIN_X, 40, {
    font: 'F4',
    size: 8,
    color: RGB.muted,
    align: 'right',
  });

  // --- Assemble Standards-Compliant PDF 1.4 Document ---
  const encoder = new TextEncoder();
  const streamBody = `${ops.join('\n')}\n`;
  const streamByteLength = encoder.encode(streamBody).length;

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R /F4 7 0 R /F5 8 0 R >> >> /Contents 9 0 R >>\nendobj\n`,
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>\nendobj\n',
    '7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
    '8 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique >>\nendobj\n',
    `9 0 obj\n<< /Length ${streamByteLength} >>\nstream\n${streamBody}endstream\nendobj\n`,
  ];

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteOffset = 0;

  const pushChunk = (str: string) => {
    const bytes = encoder.encode(str);
    chunks.push(bytes);
    byteOffset += bytes.length;
  };

  pushChunk('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  for (const obj of objects) {
    offsets.push(byteOffset);
    pushChunk(obj);
  }

  const xrefOffset = byteOffset;
  const xrefLines = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...offsets.slice(1).map((off) => `${String(off).padStart(10, '0')} 00000 n `),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    'startxref',
    String(xrefOffset),
    '%%EOF\n',
  ];
  pushChunk(xrefLines.join('\n'));

  const result = new Uint8Array(byteOffset);
  let cursor = 0;
  for (const chunk of chunks) {
    result.set(chunk, cursor);
    cursor += chunk.length;
  }
  return result;
}

/**
 * Triggers a clean browser file download of the generated PDF receipt.
 */
export function downloadOrderReceiptPdf(order: OrderRecord): string {
  const bytes = generateOrderReceiptPdf(order);
  const safeId = order.id.replace(/[^A-Za-z0-9_-]/g, '');
  const filename = `Kora-Order-Summary-${safeId || 'Receipt'}.pdf`;

  const arrayBuffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(arrayBuffer).set(bytes);
  const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  return filename;
}
