# CLAUDE.md

This file gives public-safe guidance to coding assistants working in this repository.

## Repository overview

`mercadona-cli` is a TypeScript CLI for interacting with Mercadona's private web
API. The source of truth lives in `src/`, and the npm package publishes the
built CLI from `dist/`.

## Working rules

- Never add real JWTs, customer UUIDs, addresses, order IDs, list IDs, or screenshots containing personal data.
- Keep examples and fixtures synthetic.
- Preserve the README disclaimers that the project is unofficial and unaffiliated with Mercadona.
- Keep packaging boundaries tight: publish built artifacts, not internal docs or source files.
- After substantive changes, run `npm test`, `npm run build`, and `npm pack --dry-run`.

## Useful commands

```bash
npm install
npm test
npm run build
npm run typecheck
npx tsx src/index.ts --help
node dist/index.js --help
```

## Layout

```text
src/
  index.ts          CLI command definitions
  api/              HTTP client and API wrappers
  config/           Local account/token state
  utils/            Token parsing and output formatting
  order-state.ts    Saved/draft order inspection helpers
  order-repeat.ts   Repeat-order cart reconstruction
  order-slot.ts     Order slot update helpers
test/               Focused TypeScript tests
```

## Constraints

- The CLI uses a private API with no stability guarantee.
- Direct username/password login is intentionally unsupported.
- Local state in `~/.mercadona/` is sensitive and should never be copied into the repo.
