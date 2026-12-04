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
- **E-procurement system.** The purchasing software of the buyer's company, such as SAP Ariba or Coupa. Employees raise requisitions in it, and it routes them through the company's approval rules and budgets before it turns them into purchase orders for the supplier. It does not hold the supplier's catalog. It sends the employee to the supplier's own site, and takes the cart back from there as a requisition. It speaks cXML or OCI, depending on the system.
- **TradeCentric.** The PunchOut gateway that sits between the buyers' e-procurement systems and the merchant. Every e-procurement system has its own protocol, setup and quirks, and each buyer needs its own connection. TradeCentric handles all of that on the buyer side, and gives the connector one JSON API for every buyer, so the merchant integrates once instead of once per system and per buyer. It sends the connector the setup requests and the approved purchase orders, and takes the return cart from it.
- **Connector.** This repository. It speaks TradeCentric's JSON on one side and offers the merchant a small API on the other, and it does the work in commercetools that every merchant needs.
- **Merchant system.** The merchant's B2B site and backend. It signs the buyer in, shows the site in punchout mode, and can customise the flow through [hooks](docs/openapi.yaml).
- **commercetools.** The commerce platform behind the merchant's B2B site. It holds the customers, the products and the carts the merchant already works with.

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
    C->>CT: Transfer the cart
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
    TC-->>EP: Order confirmation, or the refusal
```

### 1. Create the punchout session

The goal is to sign the requisitioner into the merchant site in punchout mode, as a known buyer of their company. TradeCentric sends only what the buyer's e-procurement system chose to send, which is sometimes not even an email.

1. **Find the customer.** The connector looks for the commercetools customer whose id or key is the buyer's id, else the one with the buyer's email.

2. **Ask the customer hook when none matches.** If the merchant configured a [customer hook](docs/openapi.yaml), it picks or creates the customer, or refuses the buyer. A buyer that ends up without a customer is refused the way TradeCentric expects, with the merchant's error page as `start_url`.

3. **Answer with the start URL.** It carries the session id as `?session=<id>`, and the merchant site reads the session from it to sign the customer in.

### 2. Transfer the cart

The goal is to hand the cart back to the e-procurement system, where it becomes a requisition that the buyer's company approves. Instead of checking out, the requisitioner presses *Transfer cart*.

1. **Send the cart id.** The merchant system calls the connector with the id of the cart, and optionally the values it wants to override.

2. **Build the return cart.** The connector reads the cart from commercetools and describes each line from it, using the overrides where there are any.

3. **Hand it over.** The connector sends the return cart to TradeCentric and answers the merchant with the URL to redirect the browser to.

TradeCentric requires some product data on each line, such as the unit of measure or the classification, and the connector expects to read it from specific fields of the product. The [API reference](docs/openapi.yaml) describes them. The merchant can always override any of them when it calls the transfer endpoint.


### 3. Purchase order

The goal is to turn the approved purchase order into an order. It arrives hours or days after the cart was transferred, with nobody on the site, and it does not always match that cart, because the buyer's company can change it before approving. What the buyer's company approved wins over the original cart.

1. **Find the original cart.** Without it, the purchase order is refused. TradeCentric can send the same purchase order more than once, and the connector answers the order it already created instead of creating another.

2. **Compare.** The connector builds a new cart with the lines of the purchase order and lists how it differs from the original cart, as issues: a changed price or quantity, a removed or added line, or a missing shipping address or method. A changed price is only accepted while the cart is recent.

3. **Create the order.** The connector creates the order from the new cart, unless an issue is not among the ones it is configured to accept. The merchant can always provide an [order hook](docs/openapi.yaml) to take over: it receives the new cart and the issues, and it can create the order, change the cart first or refuse the purchase order.


The order keeps TradeCentric's purchase order id in the custom field `tradeCentricOrderId`, because TradeCentric requires it in every invoice, advance shipment notice and acknowledgment, and TradeCentric's session id in `tradeCentricSessionId`. 

The [API reference](docs/openapi.yaml) describes each issue and each response, and the [configuration](#configuration) lists which issues are accepted without an order hook and how old a cart can be.

## API reference

The full contract is [`docs/openapi.yaml`](docs/openapi.yaml), an OpenAPI 3.1 description of every endpoint the connector exposes and the different hooks it calls. 

`.github/workflows/docs.yml` publishes it as a page on GitHub Pages on every push to `main` that changes `docs/`.

To work with it locally:

```bash
# Build it as a static page, docs/api.html, and open that file in the browser
npx @redocly/cli build-docs docs/openapi.yaml -o docs/api.html

# Validate it
npx @redocly/cli lint docs/openapi.yaml
```

| Called by | Endpoint | Purpose |
|---|---|---|
| TradeCentric | `POST /tradecentric/punchout-sessions` | Opens the punchout session |
| TradeCentric | `POST /tradecentric/purchase-orders` | Delivers the approved purchase order |
| Merchant system | `GET /punchout-sessions/{id}` | Reads the session when the buyer lands on the site |
| Merchant system | `POST /punchout-sessions/{id}/carts` | Transfers the buyer's cart back |
| Connector, to the merchant | Customer hook (`MERCHANT_CUSTOMER_HOOK_URL`) | Picks, creates or refuses the customer when none matches |
| Connector, to the merchant | Order hook (`MERCHANT_ORDER_HOOK_URL`) | Takes over the creation of the order |


## Security

| Connection | Credential |
|---|---|
| TradeCentric to connector | `x-api-key: <TRADECENTRIC_INBOUND_API_KEY>`, the header configured on the TradeCentric connection |
| Merchant system to connector | `x-api-key: <MERCHANT_INBOUND_API_KEY>` |
| Connector to merchant system | HMAC signature in the `x-punchout-signature` header, signed with `MERCHANT_OUTBOUND_HMAC_KEY`. The merchant verifies it over the exact body it received and rejects old timestamps |


## Configuration

| Variable | Secured | Description |
|---|---|---|
| `CTP_PROJECT_KEY`, `CTP_CLIENT_ID`, `CTP_CLIENT_SECRET`, `CTP_SCOPE`, `CTP_AUTH_URL`, `CTP_API_URL` | `CTP_CLIENT_SECRET` | Provided by Connect through `inheritAs` in `connect.yaml`. The commercetools project and API client the connector uses |
| `CTP_SESSION_URL` | | Session API URL of the project's region. Must be HTTPS |
| `MERCHANT_START_URL` | | Merchant page that signs the buyer in. The connector appends `?session=<id>`. Must be HTTPS, or `http://localhost` for local development |
| `MERCHANT_ERROR_URL` | | Merchant page that explains why a punchout session could not open. The connector appends `?error=<type>` (`unknown_buyer`, `missing_buyer_identity`, `buyer_refused`, `unknown_error`). Must be HTTPS |
| `MERCHANT_CUSTOMER_HOOK_URL` | | Optional. The [customer hook](docs/openapi.yaml). Must be HTTPS |
| `MERCHANT_ORDER_HOOK_URL` | | Optional. The [order hook](docs/openapi.yaml). Must be HTTPS |
| `MERCHANT_TIMEOUT_MS` | | Optional. How long a call to a merchant hook may take, 30000 by default, between 1 and 60000 |
| `ORDER_CUSTOM_TYPE_KEY` | | Optional, `punchout-tradecentric-order-details` by default. The key of the custom type for orders that keeps the TradeCentric order id and session id, and that types the cart a purchase order becomes. The post-deploy script creates it, or adds the missing fields when it exists, so you can use your own order type. See [Purchase order](#3-purchase-order) |
| `PURCHASE_ORDER_MAX_CART_AGE_DAYS` | | Optional. How many days after its creation a transferred cart still accepts a changed price in its purchase order, 60 by default, and a whole number of at least 1. A cart's custom field `purchaseOrderMaxAgeDays` replaces it for that cart. See [Purchase order](#3-purchase-order) |
| `PURCHASE_ORDER_ACCEPTED_ISSUES` | | Optional. The issues of a purchase order the connector accepts when there is no order hook, separated by commas. `lineItemPriceMismatch,lineItemQuantityMismatch,lineItemRemoved,missingShippingMethod` by default. The list replaces the default, and the hook decides when there is one. See [Purchase order](#3-purchase-order) for the issues, the only ones the list accepts |
| `TRADECENTRIC_API_URL` | | TradeCentric's API, `https://connect.tradecentric.com` by default, or `https://stage-connect.tradecentric.com` for the sandbox. The return cart goes here too, at the path `/gateway/link/api/id/<session id>`. Must be HTTPS |
| `TRADECENTRIC_TIMEOUT_MS` | | Optional. How long a call to TradeCentric may take, 30000 by default, between 1 and 60000 |
| `LOG_LEVEL` | | Optional. The lowest level the connector logs: `error`, `warn`, `info` or `debug`. `info` by default |
| `MERCHANT_INBOUND_API_KEY` | yes | Key the merchant system sends to the connector in the `x-api-key` header. At least 32 base64url characters |
| `MERCHANT_OUTBOUND_HMAC_KEY` | yes | Key the connector signs its calls to the merchant system with. At least 32 base64url characters |
| `TRADECENTRIC_INBOUND_API_KEY` | yes | Key TradeCentric sends to the connector in the `x-api-key` header. At least 32 base64url characters |

## Running locally

Requires Node 24.

```sh
cd punchout
npm install
cp .env.template .env           # fill CTP_* with an API client that has the scopes in connect.yaml
npm run --prefix ../tools generate-secrets   # writes the three keys to .env and prints them once
npm run dev                     # http://localhost:8080/health
```

## Deployment

The deployment commands live in `tools/` and run with `npm run <command>` from that folder. They have no dependencies of their own.

They read their settings from `tools/.env`. Copy it from `tools/.env.template`, which documents every variable. The API client you put there needs the scopes `manage_connectors`, `manage_connectors_deployments` and `manage_api_clients`.

### First time only: create the connector

Skip this section if the connector already exists in Connect.

1. Give the GitHub user `connect-mu` read access to the repository. Connect clones it through its SSH URL.
2. Create the staged connector at a tag and wait until Connect has built it:

   ```sh
   npm run create-connector v0.1.0
   ```

   The command waits up to 600 seconds. If the connector already exists, the command points it at the new tag instead.

### Deploy

Install the connector in the project with the configuration in `punchout/.env`:

```sh
npm run deploy-connector
```

To use another file, pass its path, relative to `tools/`:

```sh
npm run deploy-connector ../punchout/.env.staging
```

The command waits up to 900 seconds for the deployment.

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

The connector has two layers:

- `src/core` is generic. It talks to commercetools and to the merchant system, and it comes from the PunchOut connector template.
- `src/tradecentric` is specific to TradeCentric. It adapts its API to core.

The split lets you bring in the template's changes by upgrading `core` by hand, instead of comparing file by file.

### Upgrading the core

To upgrade `core` to a newer version of the template:

1. Delete `src/core` and copy the new one from the template.
2. Align the dependencies with the template's `package.json`.
3. Run the tests. The compiler points out anything that a changed interface breaks in `src/tradecentric`.

If core needs a change, make it in the template, not as a patch to `core` here.

### Adding your own code

Your own code goes outside `core`:

- `src/app.ts` creates the instances.
- `src/server.ts` registers extra routes.
- `src/connectors/post-deploy.ts` holds any setup in the project. It creates the custom type for the order fields, or adds the missing fields to it.


