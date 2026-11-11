/**
 * TradeCentric's return cart (PunchOut: Standard JSON payload for return cart), posted to the session's return URL.
 */
export type ReturnCartRequest = {
  body: {
    /**
     * The gross total of the cart: the items plus shipping and tax.
     */
    total: number;
    currency: string;
    data: {
      /**
       * Whether the buyer may come back to edit the cart: 0 for no, 1 for yes.
       */
      edit_mode: 0 | 1;
      shipping?: number;
      shipping_description?: string;
      tax?: number;
      tax_description?: string;
    };
    items: ReturnCartItem[];
  };
};

/**
 * One line of the return cart. `supplierauxid` carries the cart id and the id of the line, which come back on the
 * purchase order. TradeCentric expects `classification` and `classdomain` on every line, null when there is no value.
 */
export type ReturnCartItem = {
  quantity: number;
  supplierid: string;
  supplierauxid: string;
  description: string;
  unitprice: number;
  currency: string;
  uom: string;
  classification: string | null;
  classdomain: string | null;
  language?: string;
  data?: {
    manufacturer?: string;
    manufacturer_id?: string;
    lead_time?: number;
    image_url?: string;
  };
};

/**
 * What TradeCentric answers to a return cart: where to send the browser.
 */
export type ReturnCartResponse = {
  redirect_url: string;
};
