# Contributing

Thanks for contributing to `mercadona-cli`.

## Development

```bash
npm install
npm test
npm run typecheck
npm run build
```

Run the CLI locally with:

```bash
npx tsx src/index.ts --help
```

## Contribution guidelines

- Keep the project focused on the existing CLI scope and avoid unrelated refactors.
- Add or update tests when changing parsing, formatting, state transitions, or command behavior.
- Keep README examples and fixture data synthetic. Do not commit real JWTs, customer UUIDs, addresses, order IDs, list IDs, or screenshots containing personal data.
- Treat `~/.mercadona/` contents as sensitive local data and do not copy them into issues, pull requests, or docs.
- If Mercadona changes a private endpoint, document the behavioral change clearly in the pull request.

## Pull requests

- Keep changes reviewable and explain any user-visible behavior changes.
- Run `npm test`, `npm run typecheck`, `npm run build`, and `npm pack --dry-run` before opening or updating a pull request.
- Update public docs when commands, flags, output, or packaging behavior changes.
