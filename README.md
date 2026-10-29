# connect-punchout-integration-tradecentric

A commercetools Connect connector that lets a merchant's B2B site sell through PunchOut, with TradeCentric as the PunchOut gateway between the merchant and its buyers' e-procurement systems (SAP Ariba, Coupa and others).

## Flow

```mermaid
sequenceDiagram
    autonumber
    actor R as Requisitioner
    participant EP as E-procurement system
    participant TC as TradeCentric
    participant C as Connector
    participant M as Merchant system

    Note over R,M: 1. Create the punchout session
    R->>EP: Open the supplier's catalog
    EP->>TC: Setup request
    TC->>C: POST /tradecentric/punchout-sessions
    C-->>TC: start_url on the merchant site
    R->>M: Browser opens the start URL
    M->>C: GET /punchout-sessions/{id}
    Note over R,M: 2. Transfer the cart
    R->>M: Transfer cart
    M->>C: POST /punchout-sessions/{id}/cart-transfers
    C->>TC: Return cart
    M-->>R: Back to the e-procurement system
    Note over R,M: 3. Purchase order
    EP->>TC: Approved purchase order
    TC->>C: POST /tradecentric/purchase-orders
    C->>M: Validate and create the order (signed)
    Note over R,M: 4. Acknowledgment
    M->>C: POST /purchase-orders/{id}/acks
    C->>TC: Order confirmation
```

[docs/flow.md](docs/flow.md) details every step with its own diagram, payloads and credentials.

## Endpoints

| Called by | Endpoint | Purpose |
|---|---|---|
| TradeCentric | `POST /tradecentric/punchout-sessions` | Open a session; answers `{ start_url }` |
| TradeCentric | `POST /tradecentric/purchase-orders` | Deliver a purchase order; answers `{ order_id }` |
| Merchant system | `GET /punchout-sessions/{id}` | Read the session at the start URL |
| Merchant system | `POST /punchout-sessions/{id}/cart-transfers` | Send the cart back; answers `{ redirectUrl }` |
| Merchant system | `POST /purchase-orders/{id}/acks` | Confirm a purchase order line by line |
| Anyone | `GET /health` | Liveness |

TradeCentric's routes answer in TradeCentric's formats; the merchant API answers errors in the commercetools error format.

## Configuration

Connect provides the commercetools API client (`CTP_PROJECT_KEY`, `CTP_CLIENT_ID`, `CTP_CLIENT_SECRET`, `CTP_SCOPE`, `CTP_AUTH_URL`, `CTP_API_URL`) through `inheritAs` in `connect.yaml`. The rest is set on the deployment:

| Variable | Secured | Description |
|---|---|---|
| `CTP_SESSION_URL` | | Session API URL of the project's region |
| `MERCHANT_START_URL` | | Merchant page that signs the buyer in; the connector appends `?session=<id>` |
| `MERCHANT_ERROR_URL` | | Merchant page that explains why a punchout session could not open; the connector appends `?error=<type>` (`unknown_buyer`, `missing_buyer_email`) |
| `MERCHANT_ORDER_URL` | | Merchant endpoint that validates a purchase order and creates the order |
| `MERCHANT_BUYER_URL` | | Optional merchant endpoint that resolves or refuses a buyer |
| `TRADECENTRIC_API_URL` | | TradeCentric's API, `https://connect.tradecentric.com` by default; `https://stage-connect.tradecentric.com` for sandbox. The return cart goes here too: the connector takes only the path of the session's return URL |
| `MERCHANT_INBOUND_API_KEY` | yes | Key the merchant system sends to the connector in the `x-api-key` header |
| `MERCHANT_OUTBOUND_HMAC_KEY` | yes | Key the connector signs its calls to the merchant system with |
| `TRADECENTRIC_INBOUND_API_KEY` | yes | Key TradeCentric sends to the connector in the `x-api-key` header |
| `TRADECENTRIC_OUTBOUND_API_KEY` | yes | The `apikey` TradeCentric issued for the supplier account, sent in the body of confirmations |

Every URL must be HTTPS, except `http://localhost` for local development, and the keys the connector generates must be at least 32 base64url characters. The connector refuses to start otherwise and names the variables at fault, never their values.

## Running locally

Requires Node 24.

```sh
cd punchout
npm install
cp .env.template .env           # fill CTP_* with an API client that has manage_sessions
npm run --prefix ../tools generate-secrets   # writes the three keys to .env and prints them once
npm run dev                     # http://localhost:8080/health
```

`npm test`, `npm run typecheck` and `npm run lint` cover both the service and the tools.

## Deployment

The commands in `tools/commands/` are the scripts of `tools/package.json`; run them from `tools/` with `npm run <command>`. They need no dependencies and read `tools/.env`, copied from `tools/.env.template`, which documents every variable. Its API client needs `manage_connectors`, `manage_connectors_deployments` and `manage_api_clients`.

1. Give the GitHub user `connect-mu` read access to the repository, which Connect clones through its SSH URL.
2. Create the staged connector at a tag, or point the existing one at it, and wait until Connect has built it:

   ```sh
   npm run create-connector -- --tag v0.1.0   # --timeout <seconds>, 600 by default
   ```

3. Install it in the project with the configuration in `punchout/.env`. Running it again redeploys the existing installation with the connector's current tag and the current values:

   ```sh
   npm run deploy-connector                   # --timeout <seconds>, 900 by default
   ```

4. Check or remove it:

   ```sh
   npm run connector-status                   # connector tag and build state, deployment status and URL
   npm run undeploy-connector                 # uninstall the deployment
   ```

From then on, GitHub Actions keep the connector up to date: `latest.yml` moves the `latest` tag on every push to `main`, and `previewable.yml` points the connector at each `latest` or `vX.Y.Z` tag and makes it previewable. They need the repository secrets `CONNECT_CLIENT_ID`, `CONNECT_CLIENT_SECRET` and `CONNECTOR_KEY`, and optionally the variable `CONNECT_REGION`. `ci.yml` checks every push, and `bump.yml`, run by hand from the Actions tab, opens a pull request that bumps the version (patch, minor or major); once it is merged, tag the merge commit `vX.Y.Z` to make that version previewable.

## Extending and upgrading

`src/core` comes from the PunchOut connector template and is replaced whole on every upgrade: delete it, copy the new one, align the dependencies with the template's `package.json` and run the tests. The compiler points out anything a changed interface breaks in `src/tradecentric`.

Code of your own goes outside `core`: instances are created in `src/app.ts`, extra routes are registered in `src/server.ts`, and setup in the project goes in `src/connectors/post-deploy.ts`. A change that core needs belongs in the template, not in a patch to `core`.

Another PunchOut gateway is another folder next to `src/tradecentric`, with a service that implements `PunchoutGatewayService` (`core/gateway/gateway.service.type.ts`), converting to and from its own format and calling its API through its own client, and routes that call `PunchoutService`, created in `src/app.ts` and mounted in `src/server.ts` under `/<name>`.
