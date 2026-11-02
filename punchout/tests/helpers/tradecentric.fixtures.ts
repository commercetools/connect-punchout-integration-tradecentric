import type { PurchaseOrderDto } from '@tradecentric/dtos/purchase-order.dto.js';
import type { SetupRequestDto } from '@tradecentric/dtos/setup-request.dto.js';

/**
 * A session request as TradeCentric documents it (PunchOut: Standard JSON payload for session request).
 */
export const aSetupRequest = (): SetupRequestDto => {
  const request = {
    pos: 'ABCD1234efg567',
    operation: 'create' as const,
    return_url: 'https://connect.tradecentric.com/gateway/link/api/id/ABCD1234efg567',
    params: {
      header: {},
      type: 'setuprequest',
      mode: 'production',
      body: {
        data: {},
        contact: { email: 'contact@buyer.com', name: 'Contact Name', unique: 'contact.name' },
        buyercookie: 'SESSION-123456',
        postform: 'https://s1-2.ariba.com/Buyer/punchout',
        shipping: {
          data: {
            address_name: 'Main Office',
            shipping_id: 'Main',
            shipping_business: 'Test Corp.',
            shipping_to: 'Contact Name',
            shipping_street: '3445 Seminole Trail #218',
            shipping_city: 'Charlottesville',
            shipping_state: 'VA',
            shipping_zip: '22911',
            shipping_country: 'United States',
            country_id: 'US',
          },
        },
        items: [],
      },
      custom: { organisation_name: 'Buyer Corp.', organisation_id: '123' },
    },
  };

  return request;
};

/**
 * A session request as TradeCentric's sandbox actually sends it: `pos`, `items` and the custom organisation fields
 * come as `null`, and the session key is only in the return URL.
 */
export const aSandboxSetupRequest = () => ({
  pos: null,
  operation: 'create',
  return_url: 'https://connect.tradecentric.com/gateway/link/api/id/fV6ae1e2e82fa51',
  redirect_url: 'https://connect.tradecentric.com/gateway/link/return/id/fV6ae1e2e82fa51/?redirect=1',
  params: {
    header: {},
    type: 'setuprequest',
    mode: 'production',
    body: {
      data: {},
      contact: { data: [], email: 'contact@buyer.com', name: 'Contact Name', unique: 'contact.name' },
      buyercookie: '',
      shipping: {
        data: {
          address_name: 'Main Office',
          shipping_id: 'Main',
          shipping_business: '',
          shipping_to: 'Contact Name',
          shipping_street: '8401 Mayland Dr #5889',
          shipping_city: 'Richmond',
          shipping_state: 'VA',
          shipping_zip: '23294',
          shipping_country: 'United States',
          country_id: 'US',
        },
      },
      items: null,
    },
    custom: { organisation_name: null, organisation_id: null },
  },
});

/**
 * A session request as the TradeCentric PunchOut2Go test client sends it: PHP serializes the empty `custom` as an array
 * and the empty `data` of the contact as an array too.
 */
export const aPunchOut2GoSetupRequest = () => ({
  pos: 'je6ae8af6217ffc',
  return_url: 'https://connect.tradecentric.com/gateway/link/api/id/je6ae8af6217ffc',
  params: {
    header: {
      to: { data: [], '0': { data: [], value: '2816', domain: 'DUNS' } },
      from: { data: [], '0': { data: [], value: '2816', domain: 'NetworkID' } },
      sender: {
        data: { UserAgent: 'PunchOut2Go Test Client v1' },
        '0': { data: { SharedSecret: 'testing' }, value: 'testing@punchout2go.com', domain: 'Punchout2goClientId' },
      },
    },
    type: 'setuprequest',
    operation: 'create',
    mode: 'test',
    body: {
      data: {
        User: 'david.sanchez',
        UserEmail: 'david.sanchez@commercetools.com',
        UserPrintableName: 'David Sanchez',
        UserFirstName: '',
        UserLastName: '',
      },
      contact: {
        data: [],
        email: 'david.sanchez@commercetools.com',
        name: 'David Sanchez',
        unique: 'david.sanchez',
      },
      buyercookie: 'Zc6ae8af61d5eae',
      postform:
        'https://portal.tradecentric.com/commercetools_poc/console/tools/punchout/session/1936166/act/order?buyercookie=Zc6ae8af61d5eae&i=e51e9ee139fd86de82381a82a9d73317',
      shipping: {
        data: {
          address_name: 'Main Office',
          shipping_id: 'Main',
          shipping_business: '',
          shipping_to: 'David Sanchez',
          shipping_street: '8401 Mayland Dr #5889',
          shipping_city: 'Richmond',
          shipping_state: 'VA',
          shipping_zip: '23294',
          shipping_country: 'United States',
          country_id: 'US',
        },
      },
      items: [{ primaryId: 'AAA', secondaryId: '', type: 'in' }],
    },
    custom: [],
  },
});

/**
 * A purchase order as TradeCentric documents it (Purchase Order: Standard JSON payload).
 */
export const aPurchaseOrder = (): PurchaseOrderDto => {
  const order = {
    mode: 'production',
    shared_secret: 'abracadabra',
    header: {
      from_domain: 'NetworkID',
      from_identity: 'TEST_CORP',
      to_domain: 'NetworkID',
      to_identity: 'SUPPLIER_INC',
      shared_secret: 'password',
      po_payload_id: '93369535150910.10.57.136',
      po_order_id: 'PO-123',
      po_order_date: '2022-11-18',
      po_order_type: 'new' as const,
      order_request_id: 12345678,
    },
    details: {
      total: 142.09,
      currency: 'USD',
      shipping: 10.09,
      shipping_description: 'FedEx 2Day',
      tax: 8.64,
      tax_description: 'Sales tax - 7% Tennessee',
      ship_to: {
        address_id: 'TN.04',
        address_name: 'Test Corp. - Nashville Branch',
        deliver_to: 'Contact Name',
        streets: '123 Test St.; Suite A',
        city: 'Nashville',
        state: 'TN',
        postalcode: '37011',
        country: 'United States',
        country_code: 'US',
        email: 'contact@buyer.com',
        phone: '888-555-9876',
      },
      bill_to: {
        address_id: 'TN.04',
        address_name: 'Test Corp. - Nashville Branch',
        streets: '123 Test St.; Suite A',
        city: 'Nashville',
        state: 'TN',
        postalcode: '37011',
        country: 'United States',
        country_code: 'US',
      },
      contact: { deliver_to: 'Contact Name', email: 'contact@buyer.com', phone: '888-555-1234' },
    },
    items: [
      {
        line_number: '101',
        quantity: 3,
        supplier_id: '45L017',
        supplier_aux_id: 'CART12-ITEM123',
        unitprice: 41.15,
        currency: 'USD',
        description: 'Low Arc Kitchen Faucet',
        uom: 'EA',
        comments: 'Please ship complete',
        session_key: 'abcde12345fghij',
        cart_position: 0,
        extra_data: { requested_delivery_date: '2022-12-25' },
      },
    ],
  };

  return order;
};
