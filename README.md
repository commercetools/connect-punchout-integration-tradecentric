# connect-punchout-integration-tradecentric

A commercetools Connect connector that lets a merchant's B2B site sell through PunchOut, with TradeCentric as the PunchOut gateway between the merchant and its buyers' e-procurement systems (SAP Ariba, Coupa and others).

## Architecture

```mermaid
flowchart LR
    R([Requisitioner])
    EP[E-procurement system<br/>SAP Ariba, Coupa…]
    TC[TradeCentric<br/>PunchOut gateway]
    C[PunchOut connector<br/>commercetools Connect]
    M[Merchant system<br/>B2B site and backend]
    CT[(commercetools)]

    R -- shops --> EP
    EP -- cXML / OCI --> TC
    TC -- setup request, purchase order --> C
    C -- return cart --> TC
    R -- browses in punchout mode --> M
    M -- session, cart transfer --> C
    C -. hooks, optional .-> M
    C -- sessions, customers, carts, products, orders --> CT
    M -- customers, carts --> CT
```

- **Requisitioner.** The buyer's employee who shops. They start in their company's e-procurement system and end up on the merchant site.
- **E-procurement system.** Where the buyer's company approves purchases. It speaks cXML or OCI.
- **TradeCentric.** Translates between the e-procurement systems and the connector, so the merchant integrates once for all of its buyers.
- **Connector.** This repository. It speaks TradeCentric's JSON on one side and offers the merchant a small API on the other, and it does the work in commercetools that every merchant needs.
- **Merchant system.** The merchant's B2B site and backend. It signs the buyer in, shows the site in punchout mode, and can customise the flow through hooks.
- **commercetools.** Where the session, the customer, the cart and the order live.

## Flow

The flow has three steps. Calls in an `opt` box happen only when the merchant configures that [hook](#hooks).

```mermaid
sequenceDiagram
    autonumber
    actor R as Requisitioner
    participant EP as E-procurement system
    participant TC as TradeCentric
    participant C as Connector
    participant M as Merchant system
    participant CT as commercetools

    Note over R,CT: 1. Create the punchout session
    R->>EP: Open the supplier's catalog
    EP->>TC: Setup request
    TC->>C: POST /tradecentric/punchout-sessions
    C->>CT: Find the customer by the buyer's email
    opt MERCHANT_BUYER_URL
        C->>M: Buyer hook
        M-->>C: Customer to use, or a refusal
    end
    C->>CT: Create the session
    C-->>TC: start_url on the merchant site
    R->>M: Browser opens the start URL
    M->>C: GET /punchout-sessions/{id}
    C->>CT: Get the session
    C-->>M: Session with the customer id
    M->>CT: Get the customer and sign the buyer in
    Note over R,CT: 2. Transfer the cart
    R->>M: Shop and transfer the cart
    M->>C: POST /punchout-sessions/{id}/cart-transfers with the cart id
    C->>CT: Get the cart
    C->>TC: Return cart
    C->>CT: Keep the cart and the transfer on the session
    C-->>M: redirectUrl
    M-->>R: Back to the e-procurement system
    Note over R,CT: 3. Purchase order
    EP->>TC: Approved purchase order
    TC->>C: POST /tradecentric/purchase-orders
    C->>CT: Find an order with the same purchase order number
    C->>CT: Get the transferred cart and check its age
    C->>CT: Check the SKUs and create a new cart from the purchase order
    C->>CT: Set the purchase order prices that differ
    opt MERCHANT_ORDER_URL
        C->>M: Order hook
        M->>CT: Adjust the cart if needed
        M-->>C: Order number, or a refusal
    end
    C->>CT: Get the cart again and create the order from it
    C-->>TC: Order number, or the refusal
```

### 1. Create the punchout session

The goal is to sign the requisitioner into the merchant site in punchout mode, as a known buyer of their company. TradeCentric sends only what the buyer's e-procurement system chose to send, which is sometimes not even an email.

The connector looks for the commercetools customer with the buyer's email. If no customer is found and no hook decides otherwise, the connector refuses the buyer the way TradeCentric expects, with `400 { "start_url": "<MERCHANT_ERROR_URL>?error=unknown_buyer", "message": "…" }`. TradeCentric then sends the requisitioner to the merchant's error page. When no email came at all, the error is `missing_buyer_email`. This is the only moment to refuse a buyer cleanly, because afterwards the requisitioner is already on the site.

The session lives in the commercetools Session API for one hour. The start URL carries its id as `?session=<id>`, and the merchant site reads it with `GET /punchout-sessions/{id}` to sign the customer in.

### 2. Transfer the cart

The goal is to hand the cart back to the e-procurement system, where it becomes a requisition that the buyer's company approves. Instead of checking out, the requisitioner presses *Transfer cart*. The merchant system sends the connector the cart id, and the connector reads the cart from commercetools, builds the return cart from it, sends it to TradeCentric and answers with the URL to redirect the browser to. [Cart transfer](#cart-transfer) describes the request in full.

Every line carries an external line id built from the cart id and the line's number. It comes back on the purchase order line, so the purchase order can be traced back to the transferred cart.

### 3. Purchase order

The goal is to turn the approved purchase order into an order. It arrives hours or days later, server to server, with nobody on the site. It does not always match the transferred cart either, because the buyer's company can change quantities, remove lines or merge carts before approving.

TradeCentric can deliver the same purchase order again when it retries, so the connector first looks for an order whose `purchaseOrderNumber` is TradeCentric's `po_order_id`. If it finds one, it answers with that order, by its order number or else its id, and does nothing else.

Otherwise the connector finds the cart the purchase order comes from. Every line of a transferred cart carried an external line id made of the cart id and the line's number, and the e-procurement system sends it back as `supplier_aux_id`. The connector reads the cart id from those ids and gets the cart from commercetools. It refuses the purchase order when no line carries such an id, when the lines point to different carts, or when the cart no longer exists. Lines without the id are fine as long as another line carries one, because the buyer's company may add lines of its own.

A cart that is old, and whose prices changed, is also refused. The connector compares each line with the line of the transferred cart that its id points to, and counts the unit price of the product as changed when its price before tax and discounts is not the one the cart had, or is in another currency. Discounts and taxes are left out on purpose, so a promotion that ends or a different tax rate does not refuse a purchase order, but a new list price does. A cart is old when it was created more than 60 days ago, or more than the days of its custom field `purchaseOrderMaxAgeDays`, a whole number of at least 1 that a merchant can set on a cart when it creates it. A purchase order from an old cart whose prices have not changed is accepted, and so is any purchase order from a cart that is not old. The refusal names the SKUs whose price changed, and the connector deletes the cart it built. A merchant that needs a different rule can apply it in the [order hook](#order-hook), which receives the cart id and the lines.

The original cart only proves that the purchase order comes from a punchout and gives the customer context. What the buyer's company approved is the purchase order, so its content wins. The connector checks that every line names the SKU of a published product, and creates a new cart in the purchase order's currency, with the customer, business unit, store, country and locale of the original cart. The cart ships to and bills the purchase order's addresses, or the original cart's when the purchase order has none, and keeps the original cart's shipping method if it had one. Its line items are the purchase order lines, by SKU and quantity, and its `purchaseOrderNumber` is the `po_order_id`. Wherever commercetools prices a line differently from the purchase order, the connector sets the purchase order's unit price on it as an external price, comparing net unit prices in the currency's smallest unit.

The connector then calls the [order hook](#order-hook), if it is configured, reads the cart again with any change the merchant made, and creates the order from it, with the merchant's order number when the hook gave one. It answers TradeCentric with `{ "order_id": "…" }`, the order number or else the order id. If anything fails after the new cart exists and before the order does, the connector deletes the new cart, so a retry starts clean.

A refusal reaches TradeCentric as `400 { "error": "…" }` with the reason, such as the SKUs that are not products, a failure of the merchant system as `502 { "error": "…" }`, and a commercetools error with commercetools' own status and message.

## Hooks

A hook is a call from the connector to the merchant system at a point where a merchant may want its own logic. Every hook is optional: it is enabled by setting its URL, and without it the connector goes on with its own result.

All hooks follow the same contract:

- The request carries what the connector has already resolved.
- A `200` answer carries the value to use. It can be the connector's own value or a different one.
- A `4xx` answer with `{ "message": "…" }` refuses the operation.

When a merchant needs to change something in commercetools, such as the cart, it does so with its own API client before answering. The hook only returns the decision, never whole objects.

### Buyer hook

Called in step 1, after the connector has looked for the customer, at `MERCHANT_BUYER_URL`. Use it to accept buyers without a matching customer, for example by assigning a generic customer of their company, or to refuse buyers on your own rules.

```jsonc
// Request
{
  "buyer": { "email": "jane@buyer.example", "firstName": "Jane", "lastName": "Doe", "organisationId": "…" },
  "customerId": "6370…"   // null when no customer has that email
}

// Answer
{ "customerId": "6370…" }
```

### Order hook

Called in step 3 at `MERCHANT_ORDER_URL`, after the connector has built the new cart and set the purchase order's prices on it, and before it creates the order. Use it to check prices, stock and your own rules, to adjust the cart, and to give the order your own number.

```jsonc
// Request
{
  "cartId": "…",            // the new cart, with purchaseOrderNumber set
  "purchaseOrder": {
    "externalId": "12345678",   // TradeCentric's order_request_id
    "poNumber": "PO-123",       // TradeCentric's po_order_id
    "orderDate": "2026-10-30",
    "type": "new",
    "currency": "USD",
    "total": 142.09,
    "shipTo": { "name": "Main Office", "streets": "…", "city": "…", "postalCode": "…", "country": "United States", "countryCode": "US" },
    "lines": [
      { "lineNumber": "1", "quantity": 3, "sku": "45L017", "lineId": "a1b2c3d4e5f647118899aabbccddeeff-1", "unitPrice": 41.15, "unitOfMeasure": "EA" }
    ],
    "extras": { … }
  }
}

// Answer: orderNumber is optional
{ "orderNumber": "SO-2026-004512" }
```

A `4xx` answer with `{ "message": "…" }` refuses the purchase order, and the connector answers TradeCentric `400` with that message. A timeout or a `5xx` answer is answered `502`. In both cases the connector deletes the new cart.

After a `200` answer, the connector reads the cart again, with any change the merchant made, and creates the order with that `orderNumber`. It answers TradeCentric with the order number, or with the commercetools order id when the merchant gave none.

## Endpoints

| Called by | Endpoint | Purpose |
|---|---|---|
| TradeCentric | `POST /tradecentric/punchout-sessions` | Opens a session and answers `{ start_url }` |
| TradeCentric | `POST /tradecentric/purchase-orders` | Delivers a purchase order and answers `{ order_id }`, or `{ error }` with a `400` or `502` |
| Merchant system | `GET /punchout-sessions/{id}` | Reads the session at the start URL |
| Merchant system | `POST /punchout-sessions/{id}/cart-transfers` | Sends the buyer's cart back by its id and answers `{ redirectUrl }` |
| Anyone | `GET /health` | Liveness |

TradeCentric's routes answer in TradeCentric's own formats. The merchant API answers errors in the commercetools error format.

## Cart transfer

The merchant sends the id of the buyer's cart, and the connector reads the cart from commercetools and builds the return cart from it. Every amount comes from the cart and none from the merchant, so what reaches the e-procurement system is what commercetools priced. The merchant can still describe the cart in its own words, and anything it sends replaces what the connector would read from the cart:

```json
{
  "cartId": "a1b2c3d4-e5f6-4711-8899-aabbccddeeff",
  "shippingDescription": "Shipping estimate, FedEx 2Day",
  "taxDescription": "Sales tax estimate",
  "lineItems": [
    {
      "id": "<line item id>",
      "description": "Low Arc Kitchen Faucet, chrome finish",
      "unitOfMeasure": "EA",
      "classification": "56101720",
      "classificationScheme": "UNSPSC",
      "manufacturerName": "Kissler & Co. Inc.",
      "manufacturerPartNumber": "77-1206",
      "leadTimeDays": 3
    }
  ],
  "customLineItems": [{ "id": "<custom line item id>", "classification": "80141600" }]
}
```

Only `cartId` is required, and each line names a line item or custom line item of the cart by its `id`. The cart must belong to the session's customer and still be active.

The connector sends the line items first and the custom line items after them, numbered from 1. Unit prices are net and after every discount. The connector takes the cart's net total, subtracts net shipping and spreads the rest over the lines by their totals, so the lines, shipping and tax add up to the cart's gross total whether the prices include tax or a discount applies to the whole cart. Each line is described in one locale, chosen without any extra call to commercetools: the cart's locale when the line's name has a value in it, otherwise the first English locale of the name (`en` or any `en-*`) that has a value, otherwise the first locale of the name that has one. That locale is the line's language and the name in it is its description.

| TradeCentric field | Read from the cart | Overridden by |
|---|---|---|
| `total` | `taxedPrice.totalGross`, else `totalPrice` | |
| `currency` | `totalPrice.currencyCode` | |
| `data.edit_mode` | Always `0`, as a transferred cart cannot be edited | |
| `data.shipping` | Net shipping: `shippingInfo.taxedPrice.totalNet`, else the price after any shipping discount, added up over every shipping address of a cart with several | |
| `data.shipping_description` | The shipping method names | `shippingDescription` |
| `data.tax` | `taxedPrice.totalTax`, left out when the cart has no tax yet | |
| `data.tax_description` | The tax portions' names and rates, such as `NY 8.875%` | `taxDescription` |
| `items[].supplierid` | The variant's SKU, or the slug of a custom line item | |
| `items[].supplierauxid` | The cart id without dashes and the line's number, such as `a1b2c3d4e5f647118899aabbccddeeff-1`. It comes back on the purchase order line | |
| `items[].quantity` | The line's quantity | |
| `items[].unitprice` | The net unit price after every discount | |
| `items[].description` | The line's name in the line's locale | `description` |
| `items[].language` | The line's locale: the cart's locale when the name has a value in it, else the name's first English locale with a value, else its first locale with a value | |
| `items[].uom` | The `unitOfMeasure` [descriptive field](#descriptive-fields) | `unitOfMeasure` |
| `items[].classification` | The `classification` [descriptive field](#descriptive-fields) | `classification` |
| `items[].classdomain` | The `classificationScheme` [descriptive field](#descriptive-fields) | `classificationScheme` |
| `items[].data.manufacturer` | The `manufacturerName` [descriptive field](#descriptive-fields) | `manufacturerName` |
| `items[].data.manufacturer_id` | The `manufacturerPartNumber` [descriptive field](#descriptive-fields) | `manufacturerPartNumber` |
| `items[].data.lead_time` | The `leadTimeDays` [descriptive field](#descriptive-fields) | `leadTimeDays` |
| `items[].data.image_url` | The variant's first image | |

A session transfers one cart. Once TradeCentric accepts it, the connector keeps the cart as the session's cart and records the transfer in the session's metadata. Sending the same cart again answers the same `redirectUrl` without sending it twice, so a merchant can safely retry a request that timed out.

The merchant API answers these errors:

| Code | Status | When |
|---|---|---|
| `InvalidInput` | 400 | The body is not valid, or a line id is not a line of the cart |
| `InvalidOperation` | 400 | The session already transferred another cart, the cart is no longer active, or a line has no classification. The message names those lines |
| `ResourceNotFound` | 404 | The session does not exist or has expired, or the cart does not exist or is not the session customer's. The two cases look the same, so a cart id reveals nothing |

### Descriptive fields

The connector reads the descriptive fields of each line from fixed places in the cart, and there is nothing to configure. A merchant that keeps them somewhere else sends them in the cart transfer request, which always wins over what the cart holds. When neither has a value, the field is left out, except for the unit of measure, which defaults to `EA`, and the classification scheme, which defaults to `UNSPSC` when the line has a classification.

Every place is named like the field itself, in camelCase. A line item has them in the attributes of its variant, and the lead time in a custom field of the line:

| Field | Read from a line item | Read from a custom line item | Request override |
|---|---|---|---|
| `unitOfMeasure` | Variant attribute `unitOfMeasure` | Custom field `unitOfMeasure` | `unitOfMeasure` |
| `classification` | Variant attribute `classification` | Custom field `classification` | `classification` |
| `classificationScheme` | Variant attribute `classificationScheme` | Custom field `classificationScheme` | `classificationScheme` |
| `manufacturerName` | Variant attribute `manufacturerName` | Custom field `manufacturerName` | `manufacturerName` |
| `manufacturerPartNumber` | Variant attribute `manufacturerPartNumber` | Custom field `manufacturerPartNumber` | `manufacturerPartNumber` |
| `leadTimeDays` | Custom field `leadTimeDays` of the line | Custom field `leadTimeDays` | `leadTimeDays` |

A custom line item has no variant, so all of its fields are custom fields of the line, named like the fields themselves. A merchant that wants them needs a custom type for custom line items with those fields. The lead time is a field of the line rather than of the product because it depends on the address and the stock. The connector reads nothing else: the custom fields of a line item are not read apart from its lead time, and the attributes of a custom line item do not exist.

Whatever the cart holds is turned into a plain value. An enum gives its key, a localized text gives its value in the line's locale, a number or a boolean becomes text, a list gives its first usable element and empty text counts as nothing. The lead time must be a number of days that is not negative, and anything else counts as nothing. TradeCentric requires a classification on every line, so the transfer fails with `InvalidOperation` and names the lines that have none.

## Security

| Connection | Credential |
|---|---|
| TradeCentric to connector | `x-api-key: <TRADECENTRIC_INBOUND_API_KEY>`, the header configured on the TradeCentric connection |
| Merchant system to connector | `x-api-key: <MERCHANT_INBOUND_API_KEY>` |
| Connector to merchant system | `x-punchout-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">` with `MERCHANT_OUTBOUND_HMAC_KEY` |

The merchant system checks the signature over the exact bytes it received, and refuses a timestamp older than a few minutes. `verifySignature` in `punchout/src/core/libs/security/authentication/hmac.ts` is the reference implementation.

## Configuration

Connect provides the commercetools API client (`CTP_PROJECT_KEY`, `CTP_CLIENT_ID`, `CTP_CLIENT_SECRET`, `CTP_SCOPE`, `CTP_AUTH_URL`, `CTP_API_URL`) through `inheritAs` in `connect.yaml`. The rest is set on the deployment:

| Variable | Secured | Description |
|---|---|---|
| `CTP_SESSION_URL` | | Session API URL of the project's region |
| `MERCHANT_START_URL` | | Merchant page that signs the buyer in. The connector appends `?session=<id>` |
| `MERCHANT_ERROR_URL` | | Merchant page that explains why a punchout session could not open. The connector appends `?error=<type>` (`unknown_buyer`, `missing_buyer_email`) |
| `MERCHANT_BUYER_URL` | | Optional. The [buyer hook](#buyer-hook) |
| `MERCHANT_ORDER_URL` | | Optional. The [order hook](#order-hook) |
| `PURCHASE_ORDER_MAX_CART_AGE_DAYS` | | Optional. How many days after its creation a transferred cart can still become an order through a purchase order without its prices being compared again, 60 by default. A cart's custom field `purchaseOrderMaxAgeDays` replaces it for that cart. An older cart's purchase order is refused only when the price of a product has changed |
| `TRADECENTRIC_API_URL` | | TradeCentric's API, `https://connect.tradecentric.com` by default, or `https://stage-connect.tradecentric.com` for the sandbox. The return cart goes here too, and the connector takes only the path of the session's return URL |
| `MERCHANT_INBOUND_API_KEY` | yes | Key the merchant system sends to the connector in the `x-api-key` header |
| `MERCHANT_OUTBOUND_HMAC_KEY` | yes | Key the connector signs its calls to the merchant system with |
| `TRADECENTRIC_INBOUND_API_KEY` | yes | Key TradeCentric sends to the connector in the `x-api-key` header |

Every URL must be HTTPS, except `http://localhost` for local development, the keys the connector generates must be at least 32 base64url characters, and `PURCHASE_ORDER_MAX_CART_AGE_DAYS` must be a whole number of at least 1. The connector refuses to start otherwise and names the variables at fault, never their values.

## Running locally

Requires Node 24.

```sh
cd punchout
npm install
cp .env.template .env           # fill CTP_* with an API client that has the scopes in connect.yaml
npm run --prefix ../tools generate-secrets   # writes the three keys to .env and prints them once
npm run dev                     # http://localhost:8080/health
```

`npm test`, `npm run typecheck` and `npm run lint` cover both the service and the tools.

## Deployment

The deployment commands live in `tools/` and run with `npm run <command>` from that folder. They have no dependencies of their own.

They read their settings from `tools/.env`. Copy it from `tools/.env.template`, which documents every variable. The API client you put there needs the scopes `manage_connectors`, `manage_connectors_deployments` and `manage_api_clients`.

### First time only: create the connector

Skip this section if the connector already exists in Connect.

1. Give the GitHub user `connect-mu` read access to the repository. Connect clones it through its SSH URL.
2. Create the staged connector at a tag and wait until Connect has built it:

   ```sh
   npm run create-connector -- --tag v0.1.0
   ```

   The command waits up to 600 seconds. Use `--timeout <seconds>` to change that. If the connector already exists, the command points it at the new tag instead.

### Deploy

Install the connector in the project with the configuration in `punchout/.env`:

```sh
npm run deploy-connector
```

To use another file, pass `--env-file <path>`. The command waits up to 900 seconds for the deployment, and `--timeout <seconds>` changes that.

Run the same command again to redeploy. It updates the existing installation to the connector's current tag and the current configuration values.

### Check or remove the deployment

```sh
npm run connector-status     # connector tag and build state, deployment status and URL
npm run undeploy-connector   # uninstall the deployment
```

### GitHub Actions

Once the connector exists, these workflows keep it up to date:

- `ci.yml` checks every push.
- `latest.yml` moves the `latest` tag on every push to `main`.
- `previewable.yml` points the connector at each `latest` or `vX.Y.Z` tag and makes it previewable.
- `bump.yml` opens a pull request that bumps the version. Run it by hand from the Actions tab and pick patch, minor or major.

`latest.yml` and `previewable.yml` need the repository secrets `CONNECT_CLIENT_ID`, `CONNECT_CLIENT_SECRET` and `CONNECTOR_KEY`. The variable `CONNECT_REGION` is optional.

To release a version, run `bump.yml`, merge its pull request, and tag the merge commit `vX.Y.Z`. `previewable.yml` then makes that version previewable.

## Extending and upgrading

### Upgrading the core

`src/core` comes from the PunchOut connector template, and every upgrade replaces it whole:

1. Delete `src/core` and copy the new one from the template.
2. Align the dependencies with the template's `package.json`.
3. Run the tests. The compiler points out anything that a changed interface breaks in `src/tradecentric`.

If core needs a change, make it in the template, not as a patch to `core` here.

### Adding your own code

Your own code goes outside `core`:

- `src/app.ts` creates the instances.
- `src/server.ts` registers extra routes.
- `src/connectors/post-deploy.ts` holds any setup in the project.

### Adding another PunchOut gateway

A new gateway is a new folder next to `src/tradecentric`. It contains:

- A service that implements `PunchoutGatewayService` (`core/gateway/gateway.service.type.ts`) and converts to and from the gateway's format.
- A client that calls the gateway's API.
- Routes that call `PunchoutService`.

Create the instances in `src/app.ts` and mount the routes in `src/server.ts` under `/<name>`.
