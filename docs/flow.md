# The PunchOut flow, step by step

This page details the four steps the connector takes part in, who calls whom and what each call carries. The README gives the overview; the RFC "[B2B] Support PunchOut through connectors" explains why the work is split this way.

Throughout, the **merchant system** means the merchant's B2B site and backend together, since every merchant splits that work in its own way. Every call from the merchant system to the connector carries `x-api-key: <MERCHANT_INBOUND_API_KEY>`, every call from TradeCentric carries `x-api-key: <TRADECENTRIC_INBOUND_API_KEY>`, and every call from the connector to the merchant system is signed with `MERCHANT_OUTBOUND_HMAC_KEY` (see [Security](#security)).

## Step 1: create the punchout session

The goal is to sign the requisitioner into the merchant site in punchout mode, as a known buyer of their company. TradeCentric only sends what the buyer's e-procurement system chose to send, which is sometimes not even an email, so the connector can ask the merchant system who the buyer is before answering. That is the only moment a buyer can be refused cleanly, because TradeCentric can still show the error inside the e-procurement system instead of sending the requisitioner to the site.

```mermaid
sequenceDiagram
    autonumber
    actor R as Requisitioner
    participant EP as E-procurement system
    participant TC as TradeCentric
    participant C as Connector
    participant CT as commercetools
    participant M as Merchant system

    R->>EP: Open the supplier's catalog
    EP->>TC: Setup request (cXML / OCI)
    TC->>C: POST /tradecentric/punchout-sessions
    opt MERCHANT_BUYER_URL is configured
        C->>M: POST buyer (signed)
        M-->>C: buyer resolved, or refused
    end
    C->>CT: Find the customer with the buyer's email
    CT-->>C: customer id, or none
    C->>CT: Create session in the Session API (customer, buyer, return URL, TradeCentric session key)
    CT-->>C: session id (valid for one hour)
    C-->>TC: 200 { start_url: MERCHANT_START_URL?session=<id> }
    TC-->>EP: Start URL
    EP->>M: Browser opens the start URL
    M->>C: GET /punchout-sessions/{id}
    C-->>M: customer id, buyer, ship-to, expiry
    M-->>R: Signed in, site in punchout mode
```

The buyer is the commercetools customer with the email TradeCentric sends. A buyer without an email, or whose email no customer has, is refused as TradeCentric expects, with `400 { "start_url": "<MERCHANT_ERROR_URL>?error=unknown_buyer", "message": "…" }`, and no session is created: TradeCentric sends the buyer to the merchant's error page (`error=missing_buyer_email` when no email came).

## Step 2: transfer the cart

The goal is to hand the cart back to the e-procurement system, where it becomes a requisition the buyer's company approves. Instead of checking out, the requisitioner presses *Transfer cart*. Every line carries the merchant's `lineId`, which comes back on the purchase order line, so the order can be matched to the cart later.

```mermaid
sequenceDiagram
    autonumber
    actor R as Requisitioner
    participant M as Merchant system
    participant C as Connector
    participant TC as TradeCentric
    participant EP as E-procurement system

    R->>M: Transfer cart
    M->>C: POST /punchout-sessions/{id}/cart-transfers (lines, currency)
    C->>TC: POST return URL (TradeCentric return cart)
    TC-->>C: 200 { redirect_url }
    C-->>M: { redirectUrl }
    M-->>R: Redirect the browser to redirectUrl
    R->>EP: Back in the e-procurement system, cart as a requisition
```

## Step 3: purchase order

The goal is to turn the approved purchase order into an order. It arrives hours or days later, server to server, with no buyer on the site, and it does not always match the transferred cart: the buyer's company can change quantities, remove lines or merge carts before approving. Validating it and creating the order is the merchant system's job, because only the merchant knows its prices, stock and rules.

```mermaid
sequenceDiagram
    autonumber
    participant EP as E-procurement system
    participant TC as TradeCentric
    participant C as Connector
    participant M as Merchant system
    participant CT as commercetools

    EP->>TC: Approved purchase order
    TC->>C: POST /tradecentric/purchase-orders
    C->>M: POST MERCHANT_ORDER_URL (signed purchase order)
    M->>CT: Validate and create the order
    M-->>C: { orderId }, or 4xx { message }
    C-->>TC: 200 { order_id }, or 4xx { error }
```

TradeCentric retries a purchase order with the same `order_request_id`, which reaches the merchant system as `externalId`, so the merchant can recognise a retry.

## Step 4: purchase order acknowledgment

The goal is for the merchant to confirm the purchase order line by line, and to report any change before it ships: a line out of stock, delayed or that it cannot supply. The step starts on the merchant's side, whenever its systems know the answer.

```mermaid
sequenceDiagram
    autonumber
    participant M as Merchant system
    participant C as Connector
    participant TC as TradeCentric
    participant EP as E-procurement system

    M->>C: POST /purchase-orders/{id}/acks (status per line)
    C->>TC: POST /gateway/order/confirm (apikey in the body)
    TC-->>C: { result, errors }
    C-->>M: 202 Accepted
    TC->>EP: Order confirmation
```

## Security

| Connection | Credential |
|---|---|
| TradeCentric to connector | `x-api-key: <TRADECENTRIC_INBOUND_API_KEY>`, the header configured on the TradeCentric connection |
| Merchant system to connector | `x-api-key: <MERCHANT_INBOUND_API_KEY>` |
| Connector to merchant system | `x-punchout-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">` with `MERCHANT_OUTBOUND_HMAC_KEY` |
| Connector to TradeCentric | the `apikey` TradeCentric issued (`TRADECENTRIC_OUTBOUND_API_KEY`), in the body |

The merchant system checks the signature over the exact bytes it received and refuses a timestamp older than a few minutes. `verifySignature` in `punchout/src/core/libs/security/authentication/hmac.ts` is the reference implementation.
