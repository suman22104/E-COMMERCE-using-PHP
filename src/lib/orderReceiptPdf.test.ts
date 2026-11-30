import test from 'node:test';
import assert from 'node:assert/strict';
import { generateOrderReceiptPdf, sanitizePdfText } from './orderReceiptPdf';
import type { OrderRecord } from '../types/commerce';

const sampleOrder: OrderRecord = {
  id: 'KRA-2026-7935',
  idempotencyKey: 'idem-7935',
  createdAt: '2026-11-10T11:20:00.000Z',
  customerEmail: 'customer@kora.shop',
  customerName: 'Aarav Sharma',
  shippingAddress: '42 Indiranagar 100ft Road, Bengaluru 560038',
  paymentMethod: 'card',
  paymentStatus: 'paid_test',
  couponCode: 'TRUST10',
  subtotal: 2980,
  taxTotal: 320,
  deliveryTotal: 0,
  discountTotal: 298,
  grandTotal: 2682,
  status: 'delivered',
  timeline: [
    { status: 'confirmed', label: 'Order placed & card payment verified', timestamp: '10 Nov, 4:50 PM', completed: true },
    { status: 'packed', label: 'Processed & packed in recycled gift kraft box', timestamp: '11 Nov, 11:05 AM', completed: true },
    { status: 'shipped', label: 'Shipped via Delhivery Air', timestamp: '12 Nov, 3:18 PM', completed: true },
    { status: 'delivered', label: 'Delivered & signed with OTP verification', timestamp: '14 Nov, 1:42 PM', completed: true },
  ],
  items: [
    {
      productId: 'prod-cricket-ball-stand',
      productTitle: 'Heritage Match Cricket Ball & Teak Stand',
      variantLabel: 'Burma Teak',
      quantity: 1,
      unitPrice: 1290,
      image: '/src/assets/images/cricket_ball_stand_1795752479802.jpg',
    },
  ],
  deliveryFeedback: {
    rating: 5,
    comment: 'Spotless plastic-free parcel!',
    submittedAt: '14 Nov, 2:10 PM',
  },
};

test('sanitizePdfText normalizes currency symbols and punctuation to WinAnsi ASCII', () => {
  assert.equal(sanitizePdfText('₹2,682 — Trust · “Clean”'), 'INR 2,682 - Trust | "Clean"');
});

test('generateOrderReceiptPdf emits a valid PDF 1.4 document with order details, totals, and timeline', () => {
  const bytes = generateOrderReceiptPdf(sampleOrder);
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.byteLength > 1500);

  const text = new TextDecoder('latin1').decode(bytes);
  assert.ok(text.startsWith('%PDF-1.4\n'), 'Must start with PDF 1.4 header');
  assert.ok(text.trimEnd().endsWith('%%EOF'), 'Must end with %%EOF marker');
  assert.ok(text.includes('xref\n0 10\n'), 'Must contain complete 10-entry xref table');
  assert.ok(text.includes('KRA-2026-7935'));
  assert.ok(text.includes('Aarav Sharma'));
  assert.ok(text.includes('Heritage Match Cricket Ball & Teak Stand'));
  assert.ok(text.includes('INR 2,682'));
  assert.ok(text.includes('Order Placed'));
  assert.ok(text.includes('Delivered'));
  assert.ok(text.includes('5/5 Stars'));
});
