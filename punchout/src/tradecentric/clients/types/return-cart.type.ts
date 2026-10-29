/**
 * TradeCentric's return cart (PunchOut: Standard JSON payload for return cart), posted to the session's return URL.
 */
export type ReturnCartRequest = {
  body: {
    total: number;
    currency: string;
    data?: {
      shipping?: number;
      tax?: number;
    };
    items: ReturnCartItem[];
  };
};

/**
 * One line of the return cart. `supplierauxid` carries the merchant's line id, which comes back on the purchase order.
 */
export type ReturnCartItem = {
  quantity: number;
  supplierid: string;
  supplierauxid: string;
  description: string;
  unitprice: number;
  currency: string;
  uom?: string;
  classification?: string;
  data?: {
    image_url?: string;
  };
};

/**
 * What TradeCentric answers to a return cart: where to send the browser.
 */
export type ReturnCartResponse = {
  redirect_url: string;
};
