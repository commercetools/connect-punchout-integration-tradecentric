import type { PurchaseOrder, PurchaseOrderLine } from '@core/services/types/punchout.type.js';
import { usd } from '@tests/helpers/cart.fixtures.js';

/**
 * The id of the cart the fixtures transfer, `aCart`'s.
 */
export const ORIGINAL_CART_ID = 'a1b2c3d4-e5f6-4711-8899-aabbccddeeff';

/**
 * A purchase order line for the first line of the transferred cart.
 */
export const aPurchaseOrderLine = ({ product, ...overrides }: Partial<PurchaseOrderLine> = {}): PurchaseOrderLine => ({
  externalLineNumber: '1',
  quantity: 1,
  lineItemId: 'li-1',
  unitPrice: usd(10000),
  product: { sku: 'SKU-1', description: 'Crane hook', unitOfMeasure: 'EA', ...product },
  ...overrides,
});

/**
 * An approved purchase order in core's vocabulary, as a gateway hands it over.
 */
export const aCorePurchaseOrder = (overrides: Partial<PurchaseOrder> = {}): PurchaseOrder => ({
  externalId: '1001',
  poNumber: 'PO-123',
  type: 'new',
  cartId: ORIGINAL_CART_ID,
  amount: usd(10000),
  shippingAddress: {
    id: 'Main',
    name: 'Main Office',
    streets: '8401 Mayland Dr #5889',
    city: 'Richmond',
    state: 'VA',
    postalCode: '23294',
    country: 'United States',
    countryCode: 'US',
  },
  lineItems: [aPurchaseOrderLine()],
  ...overrides,
});
