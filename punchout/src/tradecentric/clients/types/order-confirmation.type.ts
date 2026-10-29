/**
 * The values TradeCentric accepts as the status of a purchase order acknowledgment and of each of its lines.
 */
export type ConfirmationStatus = 'accept' | 'reject' | 'except' | 'detail' | 'backordered' | 'requestToPay' | 'replace';

/**
 * TradeCentric's purchase order acknowledgment (Purchase Order Acknowledgment: Standard JSON payload), posted to
 * `/gateway/order/confirm`.
 */
export type OrderConfirmationRequest = {
  apikey: string;
  params: {
    order_request_id: number;
    confirmation: {
      header: {
        ext_notice_id: string;
        notice_date: string;
        po_payload_id: string;
        po_order_id: string;
        po_order_date: string;
        confirmation_status: ConfirmationStatus;
      };
      items: Array<{
        _position: number;
        line_number: string;
        quantity: number;
        part_id: string;
        uom: string;
        po_line_number: string;
        unitprice: number;
        confirmation_status: {
          quantity: number;
          type: ConfirmationStatus;
          shipment_date?: string;
          comments?: string;
        };
      }>;
    };
  };
};

/**
 * What TradeCentric answers to an acknowledgment: its id for it, and the errors it found.
 */
export type OrderConfirmationResponse = {
  result: number;
  errors: Record<string, unknown>;
};
