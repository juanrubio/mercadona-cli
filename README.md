# mercadona-cli

Unofficial TypeScript CLI for interacting with Mercadona's private web API.
It supports multiple profiles, cart management, order inspection/editing,
checkout workflows, and `--json` output for automation.

> This project is unofficial, unsupported, and not affiliated with or endorsed by Mercadona.
> Mercadona's web API is private and may change or break at any time without notice.

## Important disclaimers

- Use it only with accounts and data you are authorized to access.
- Respect rate limits and avoid unnecessary request volume.
- Treat browser-derived JWTs and the contents of `~/.mercadona/` as sensitive.
- "Mercadona" is a trademark of Mercadona, S.A. It is referenced here only to describe compatibility.

## Installation

```bash
npm install -g mercadona-cli
mercadona --help
```

Node.js 18 or newer is required.

## Authentication

Mercadona's login flow is protected by reCAPTCHA, so the CLI does not support
logging in directly with a username and password. Instead, authenticate in the
browser and copy the JWT token from local storage.

1. Sign in at [tienda.mercadona.es](https://tienda.mercadona.es).
2. Open your browser DevTools.
3. Find the `MO-user` local storage entry.
4. Copy the `accessToken` value.
5. Store it in the CLI:

```bash
mercadona setup \
  --name example \
  --email example@example.com \
  --postal-code <postal-code> \
  --warehouse <warehouse-id> \
  --token <paste-jwt-here>
```

To refresh an expired token later:

```bash
mercadona login --token <new-jwt>
```

Tokens and profile state are stored locally in `~/.mercadona/`. Treat that
directory as sensitive.

## Usage

Examples below use placeholders only. Do not paste real tokens or personal data
into issues, pull requests, or documentation.

```bash
# Profiles
mercadona whoami
mercadona profile list
mercadona profile use <profile-name>

# Search and browsing
mercadona search "leche" [-l 20]
mercadona categories

# Cart
mercadona cart
mercadona cart add <product-id> [-q N]
mercadona cart remove <product-id> [-q N]
mercadona cart clear
mercadona cart add-from-list <list-id>
mercadona cart add-from-order <order-id>

# Orders and draft editing
mercadona orders
mercadona order <order-id>
mercadona order <order-id> lines
mercadona order <order-id> draft
mercadona order <order-id> diff
mercadona order <order-id> has <product-id>
mercadona order <order-id> find --match "<text>"
mercadona order <order-id> repeat
mercadona order <order-id> draft reset
mercadona order <order-id> draft rebuild-from-saved
mercadona order <order-id> add <product-id> [-q N]
mercadona order <order-id> remove <product-id> [-q N]
mercadona order <order-id> replace <old-product-id> <new-product-id>
mercadona order <order-id> replace --from-query "<text>" --to-query "<text>"
mercadona order <order-id> ensure-minimum --product <product-id>
mercadona order <order-id> slot <slot-id>
mercadona order <order-id> summary [--short|--detailed|--whatsapp]
mercadona order <order-id> export --format json|md|txt
mercadona order <order-id> save --dry-run
mercadona order <order-id> save [--force]

# Lists, addresses, and slots
mercadona lists
mercadona list <list-id>
mercadona addresses
mercadona slots [-a <address-id>]

# Checkout
mercadona checkout create
mercadona checkout
mercadona checkout slot <slot-id>
mercadona checkout confirm [--yes]
mercadona checkout status [--checkout-id <checkout-id>]
```

### Global flags

```bash
mercadona --json <command>
mercadona -p <profile-name> <command>
```

## Development

```bash
npm install
npm test
npm run typecheck
npm run build
```

Run the CLI without building:

```bash
npx tsx src/index.ts --help
```

## Project structure

```text
src/
  index.ts          CLI entry point
  api/              Mercadona and Algolia API helpers
  config/           Local profile and token storage
  utils/            Formatting and token helpers
  order-state.ts    Draft/saved order inspection helpers
  order-repeat.ts   Repeat-order workflow
  order-slot.ts     Order rescheduling helpers
```

## Contributing and security

- See [CONTRIBUTING.md](CONTRIBUTING.md) for development workflow and repo hygiene rules.
- See [SECURITY.md](SECURITY.md) for vulnerability reporting guidance.

## License

ISC. See [LICENSE](LICENSE).
