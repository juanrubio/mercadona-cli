# Security Policy

## Supported versions

Security fixes are applied to the latest development state of this repository.

## Reporting a vulnerability

Please do not open public issues for security problems, leaked credentials, or
account-specific data.

- Use GitHub's private vulnerability reporting flow for this repository if it is available.
- Otherwise, contact the maintainer privately through GitHub.
- Never include active JWTs, customer identifiers, addresses, order IDs, or checkout IDs in a report.

## Sensitive data

This project stores browser-derived JWTs locally in `~/.mercadona/`. Anyone
with access to a valid token may be able to act on the associated account.

If you believe a token or other account data has been exposed:

1. Revoke or replace the token by signing out and signing back in via the Mercadona website.
2. Remove the exposed local files from `~/.mercadona/`.
3. Report the incident privately with sanitized reproduction steps.
