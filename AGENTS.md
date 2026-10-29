# AGENTS.md

Connect connector between TradeCentric and a merchant's B2B site for PunchOut. The service is `punchout/`; run every command from there.

## Commands

- `npm run dev`, `npm test`, `npm run typecheck`, `npm run lint`. The last three must pass; `npm run lint:fix` formats.
- One test: `npx vitest run tests/<path>.test.ts`. Tools tests: `node --test ../tools/tests/<commands|helpers>/<name>.test.ts`; every tools command is a script in `tools/package.json`.

## Rules

- `src/core/` comes from the connector template and is replaced whole on upgrades: it imports nothing outside it.
- "Merchant" in `core/`; "supplier" only inside `tradecentric/`, where the DTOs follow TradeCentric's docs.
- Throw `AppError` subclasses; `privateFields` are logged, never answered. Never log or return credentials.
