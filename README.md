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
- **Merchant system.** The merchant's B2B site and backend. It signs the buyer in, shows the site in punchout mode, and can customise the flow through [hooks](docs/openapi.yaml).
- **commercetools.** Where the session, the customer, the cart and the order live.

## Flow

The flow has three steps. Each hook is optional, and when the merchant configures it, the merchant system takes over the decision that the connector would otherwise make.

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
    C->>CT: Find the customer by its external id or email
    opt No customer matches and MERCHANT_CUSTOMER_HOOK_URL is set
        C->>M: Customer hook
        M-->>C: Customer to sign in, or a refusal
    end
    C->>CT: Create the session
    C-->>TC: start_url on the merchant site
    R->>M: Browser opens the start URL
    M->>C: GET /punchout-sessions/{id}
    C-->>M: Session with the customer id
    M->>CT: Get the customer and sign the buyer in
    Note over R,CT: 2. Transfer the cart
    R->>M: Shop and transfer the cart
    M->>C: POST /punchout-sessions/{id}/carts with the cart id
    C->>CT: Get the cart
    C->>TC: Return cart
    C->>CT: Keep the cart and the transfer on the session
    C-->>M: redirectUrl
    M-->>R: Back to the e-procurement system
    Note over R,CT: 3. Purchase order
    EP->>TC: Approved purchase order
    TC->>C: POST /tradecentric/purchase-orders
    C->>CT: Validate the purchase order and build a cart from it
    alt MERCHANT_ORDER_HOOK_URL is set
        C->>M: Order hook
        M->>CT: Adjust the cart if needed and create the order
        M-->>C: The order, or a refusal
    else no order hook
        C->>CT: Create the order from the cart
    end
    C-->>TC: Order number, or the refusal
```

### 1. Create the punchout session

The goal is to sign the requisitioner into the merchant site in punchout mode, as a known buyer of their company. TradeCentric sends only what the buyer's e-procurement system chose to send, which is sometimes not even an email.

The connector looks for the commercetools customer whose id or key is the buyer's id, else the one with the buyer's email. When none matches, it asks the [customer hook](docs/openapi.yaml), if there is one, which picks or creates the customer or refuses the buyer. A buyer that cannot be signed in is refused the way TradeCentric expects, with the merchant's error page as `start_url`. Otherwise the connector keeps the session in the commercetools Session API for six hours and answers the start URL with the session id as `?session=<id>`. The merchant site reads the session from it to sign the customer in.

### 2. Transfer the cart

The goal is to hand the cart back to the e-procurement system, where it becomes a requisition that the buyer's company approves. Instead of checking out, the requisitioner presses *Transfer cart*. The merchant system sends the connector the cart id, and the connector reads the cart, builds the return cart from it, sends it to TradeCentric and answers the URL to redirect the browser to.

The connector reads what it needs to describe each line from the cart, and the merchant only sends the cart id. Product data that commercetools does not hold by default lives in variant attributes, so the merchant adds them to the product type and fills them in on the products it sells through PunchOut. A line without a unit of measure is sent with `EA`. A line without a classification or a scheme still carries both fields, with `null` as their value, and the other values a line does not have are left out. A missing attribute never makes the transfer fail.

| Sent to TradeCentric | Read from the cart | Default | Merchant can override |
|---|---|---|---|
| `items[].description` | The line's `name`, in the line's locale | The SKU, when the name has no value in any locale | `product.description` |
| `items[].uom` | Variant attribute `unitOfMeasure` | `EA` | `product.unitOfMeasure` |
| `items[].classification` | Variant attribute `classification` | Sent as `null` | `product.classification` |
| `items[].classdomain` | Variant attribute `classificationScheme` | Sent as `null` | `product.classificationScheme` |
| `items[].data.manufacturer` | Variant attribute `manufacturerName` | Left out | `product.manufacturerName` |
| `items[].data.manufacturer_id` | Variant attribute `manufacturerPartNumber` | Left out | `product.manufacturerPartNumber` |
| `items[].data.lead_time` | Custom field `leadTimeDays` of the line item | Left out | `leadTimeDays` |

The attributes are read from the variant of each line item, so they must exist in the product type of the product and
carry a value on the variant. The connector turns text, numbers, enum keys and localized text into plain text, and
ignores empty values. A custom line item has no variant, so it reads the same names from the custom fields of the line
itself, which needs a custom type for custom line items. `leadTimeDays` is a custom field of the line item rather than a
product attribute, because it depends on the address and the stock. It must be a number of days that is not negative.

The merchant can still send the cart id with overrides per line, for the values it does not keep on the product. What it sends wins over the table. The [API reference](docs/openapi.yaml) lists every field.

Every line carries a supplier auxiliary id built from the cart id and the id of the line, `<cart id>.<cart line id>`. It comes back on the purchase order line, so the purchase order can be traced back to the transferred cart.

### 3. Purchase order

The goal is to turn the approved purchase order into an order. It arrives hours or days after the cart was transferred, with nobody on the site, and it does not always match that cart, because the buyer's company can change it before approving. What the buyer's company approved wins over the original cart.

When a purchase order arrives, the connector:

- Answers the order it already created for this purchase order, if there is one, and does nothing else. TradeCentric can send the same purchase order more than once.
- Finds the cart the purchase order comes from. Without it, the purchase order is refused.
- Builds a new cart with the lines of the purchase order.
- Compares the purchase order with the original cart and lists the differences it finds, called issues.
- Creates the order, or lets the merchant create it with the [order hook](docs/openapi.yaml).
- Deletes the new cart if anything fails, so the purchase order can be sent again.

The custom fields of the order:

- TradeCentric's `order_request_id`, which the connector calls `externalId`, identifies the purchase order, and TradeCentric requires it in every invoice, advance shipment notice and acknowledgment of that purchase order.
- `ORDER_CUSTOM_FIELDS` says which attributes of the purchase order the connector copies to custom fields of the new cart, and commercetools copies them to the order. By default, the `order_request_id` goes to the field `tradeCentricOrderId` and the session id, the `externalSessionId` of the punchout session, goes to `tradeCentricSessionId`.
- With an order hook, the merchant reads the fields from the new cart, which the hook receives by id, and creates the order from that cart so the fields reach the order.
- The post-deploy script creates the custom type `ORDER_CUSTOM_TYPE_KEY` names, for orders and carts, with a String field for each name. When the type exists, it adds the missing fields to it, so you can use your own order type. The type must include `order` in its resource type ids, and a field that already exists must be a String.
- The API client needs the `manage_types` scope for this.

The issues the connector looks for:

- `lineItemPriceMismatch`: the buyer's company changed the price of a line.
- `lineItemQuantityMismatch`: the buyer's company changed the quantity of a line.
- `lineItemRemoved`: the buyer's company removed a line of the cart.
- `lineItemAdded`: the buyer's company added a line that was not in the cart. The order prices it with the catalog price of its SKU, not with the price in the purchase order.
- `missingShippingAddress`: neither the purchase order nor the original cart has a shipping address. Without it, commercetools cannot calculate the taxes.
- `missingShippingMethod`: the original cart has no shipping method. The order can still be created.

With an order hook:

- The connector sends every purchase order to the hook, together with the list of issues, even when the list is empty.
- The connector refuses nothing because of an issue. The merchant decides: it can create the order, change the cart first, or refuse the purchase order with a message.

Without an order hook, the connector decides with `PURCHASE_ORDER_ACCEPTED_ISSUES`:

- An issue in the list is accepted, and the order is created anyway.
- An issue not in the list refuses the purchase order.
- By default it accepts a changed price, a changed quantity, a removed line and a missing shipping method. It refuses an added line and a missing shipping address.
- The list replaces the default. To also accept added lines, write the default issues too, plus `lineItemAdded`.

Old offers:

- A changed price is accepted only while the cart is recent: 60 days by default (`PURCHASE_ORDER_MAX_CART_AGE_DAYS`), or the days in the cart's custom field `purchaseOrderMaxAgeDays`.
- If the cart is older and a price changed, the purchase order is refused, with or without a hook.
- If the prices are the same, an old cart is accepted.

When the order is not created, TradeCentric receives:

- A `400` with the reason, when the purchase order is refused.
- A `502`, when the merchant's hook fails, takes too long or cannot be reached. TradeCentric can send the purchase order again.
- A `500` with "The order could not be created", when the hook answers something that is not an order. The order may exist, so TradeCentric can send the purchase order again, and the connector answers the order if it was created.

## API reference

The full contract is [`docs/openapi.yaml`](docs/openapi.yaml), an OpenAPI 3.1 description of every endpoint the connector exposes and of the two hooks it calls. It lists every attribute with its type, and for each optional attribute it says where the connector reads the value when it is not provided. The hooks are described as webhooks, with what the merchant implements, the signature it verifies and what each answer means.

`.github/workflows/docs.yml` publishes it as a page on GitHub Pages on every push to `main` that changes `docs/`.

To read it locally as a page, run `npx @redocly/cli preview-docs docs/openapi.yaml`, or `npx @redocly/cli build-docs docs/openapi.yaml` to write a static `redoc-static.html`. `npx @redocly/cli lint docs/openapi.yaml` validates it.

| Called by | Endpoint | Purpose |
|---|---|---|
| TradeCentric | `POST /tradecentric/punchout-sessions` | Opens a session and answers `{ start_url }` |
| TradeCentric | `POST /tradecentric/purchase-orders` | Delivers a purchase order and answers `{ order_id }`, or `{ error }` with a `400` or `502` |
| Merchant system | `GET /punchout-sessions/{id}` | Reads the session at the start URL |
| Merchant system | `POST /punchout-sessions/{id}/carts` | Sends the buyer's cart back by its id and answers `{ redirectUrl }` |
| Connector, to the merchant | Customer hook (`MERCHANT_CUSTOMER_HOOK_URL`) | Picks or refuses the customer when the connector finds none |
| Connector, to the merchant | Order hook (`MERCHANT_ORDER_HOOK_URL`) | Validates, adjusts and creates the order |

TradeCentric's routes answer in TradeCentric's own formats. The merchant API answers errors in the commercetools error format.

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
| `MERCHANT_ERROR_URL` | | Merchant page that explains why a punchout session could not open. The connector appends `?error=<type>` (`unknown_buyer`, `missing_buyer_identity`, `buyer_refused`, `unknown_error`) |
| `MERCHANT_CUSTOMER_HOOK_URL` | | Optional. The [customer hook](docs/openapi.yaml) |
| `MERCHANT_ORDER_HOOK_URL` | | Optional. The [order hook](docs/openapi.yaml) |
| `ORDER_CUSTOM_TYPE_KEY` | | Optional, `punchout-tradecentric-order-details` by default. The key of the custom type for orders that has the fields `ORDER_CUSTOM_FIELDS` names, and that types the cart a purchase order becomes. The post-deploy script creates it, or adds the missing fields when it exists, so you can use your own order type. See [Purchase order](#3-purchase-order) |
| `ORDER_CUSTOM_FIELDS` | | Optional, `externalId:tradeCentricOrderId,externalSessionId:tradeCentricSessionId` by default. The purchase order attributes to copy to a String custom field of the cart and the order, as `attribute:field` pairs separated by commas. The attributes are `externalId`, TradeCentric's order request id, and `externalSessionId`, TradeCentric's session id. The list replaces the default |
| `PURCHASE_ORDER_MAX_CART_AGE_DAYS` | | Optional. How many days after its creation a transferred cart still accepts a changed price in its purchase order, 60 by default. A cart's custom field `purchaseOrderMaxAgeDays` replaces it for that cart. See [Purchase order](#3-purchase-order) |
| `PURCHASE_ORDER_ACCEPTED_ISSUES` | | Optional. The issues of a purchase order the connector accepts when there is no order hook, separated by commas. `lineItemPriceMismatch,lineItemQuantityMismatch,lineItemRemoved,missingShippingMethod` by default. The list replaces the default, and the hook decides when there is one. See [Purchase order](#3-purchase-order) for the issues |
| `TRADECENTRIC_API_URL` | | TradeCentric's API, `https://connect.tradecentric.com` by default, or `https://stage-connect.tradecentric.com` for the sandbox. The return cart goes here too, and the connector takes only the path of the session's return URL |
| `MERCHANT_INBOUND_API_KEY` | yes | Key the merchant system sends to the connector in the `x-api-key` header |
| `MERCHANT_OUTBOUND_HMAC_KEY` | yes | Key the connector signs its calls to the merchant system with |
| `TRADECENTRIC_INBOUND_API_KEY` | yes | Key TradeCentric sends to the connector in the `x-api-key` header |

Every URL must be HTTPS, except `http://localhost` for local development, the keys the connector generates must be at least 32 base64url characters, `PURCHASE_ORDER_MAX_CART_AGE_DAYS` must be a whole number of at least 1, and `PURCHASE_ORDER_ACCEPTED_ISSUES` can only list the six issues above. The connector refuses to start otherwise and names the variables at fault, never their values.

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
- `src/connectors/post-deploy.ts` holds any setup in the project. It creates the custom type for the order fields, or adds the missing fields to it.

### Adding another PunchOut gateway

A new gateway is a new folder next to `src/tradecentric`. It contains:

- A service that implements `PunchoutGatewayService` (`core/gateway/gateway.service.type.ts`) and converts to and from the gateway's format.
- A client that calls the gateway's API.
- Routes that call `PunchoutService`.

Create the instances in `src/app.ts` and mount the routes in `src/server.ts` under `/<name>`.
