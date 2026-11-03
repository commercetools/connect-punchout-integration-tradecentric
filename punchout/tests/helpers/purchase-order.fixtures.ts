import type { PurchaseOrder, PurchaseOrderLine } from '@core/services/types/punchout.type.js';

/**
 * The id of the cart the fixtures transfer, `aCart`'s, and the external line id its first line got.
 */
export const ORIGINAL_CART_ID = 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff';
export const ORIGINAL_LINE_ID = 'a1b2c3d4e5f647118899aabbccddeeff-1';

/**
 * A line of a purchase order: one unit of `SKU-1` at 100.00, from the first line of the transferred cart.
 */
export const aPurchaseOrderLine = (overrides: Partial<PurchaseOrderLine> = {}): PurchaseOrderLine => ({
  lineNumber: '1',
  quantity: 1,
  sku: 'SKU-1',
  lineId: ORIGINAL_LINE_ID,
  unitPrice: 100,
  description: 'Crane hook',
  unitOfMeasure: 'EA',
  ...overrides,
});

/**
 * An approved purchase order in core's vocabulary, as a gateway hands it over, with one line.
 */
export const aCorePurchaseOrder = (overrides: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  externalId: '1001',
  poNumber: 'PO-123',
  orderDate: '2026-10-30T09:00:00Z',
  type: 'new',
  currency: 'USD',
  total: 100,
  shipTo: {
    id: 'Main',
    name: 'Main Office',
    streets: '8401 Mayland Dr #5889',
    city: 'Richmond',
    state: 'VA',
    postalCode: '23294',
    country: 'United States',
    countryCode: 'US',
  },
  lines: [aPurchaseOrderLine()],
  extras: {},
  ...overrides,
});
