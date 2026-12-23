# WebCheck

Reusable check lists (list → sections → entries). TypeScript npm workspaces. See README.md for setup.

- `shared/`: zod schemas and types for the API, used by both sides
- `server/`: Fastify, Drizzle, Postgres
- `client/`: React, Vite, TanStack Query, plain CSS, `vite-plugin-pwa`
- `e2e/`: Playwright, using installed Chrome and a virtual WebAuthn authenticator

## Conventions

- Node runs the server's TypeScript directly, with no build. Use only erasable syntax (no enums or
  parameter properties) and `.ts` import extensions.
- Prefer functional style over loops, and well-known libraries over custom code.
- Schema changes: edit `server/src/db/schema.ts`, then `npm run db:generate` and `npm run db:migrate`.
- Before finishing: `npm run typecheck`, `npm test`, `npm run test:e2e`. Run the two test suites one
  after the other, since they share the `webcheck_test` database.

## Deployment

- `Dockerfile` and `compose.yaml` run only the app: Postgres and the HTTPS proxy are external. Settings come
  from `.env.production` (not committed).
- The container migrates the database on start, then runs the server's TypeScript directly. Anything the
  server needs at runtime must be in `dependencies`, not `devDependencies`.
- The app can be served under a path, taken from `ORIGIN`. The server strips it from requests and writes it
  into `<base>` in `index.html`; the client is built with relative URLs. So never start a client URL with
  `/` (except React Router paths). The e2e tests run both at the root and under `/webcheck/`.

## Auth

- A sign-in method is an `AuthProvider` (`server/src/auth/provider.ts`). It owns its credential table and
  its routes under `/api/auth/<id>`, and calls `signIn()`. Everything else only sees `session.userId`.
- To add OIDC: add `'oidc'` to `authProviderIdSchema` in `shared/`, write a server provider and pass it in
  `buildApp`'s `providers`, and register its UI in `client/src/auth/providers.ts`.
- Removing a passkey signs out the user's other sessions. The last credential across all providers cannot
  be removed.
- Account names are unique, ignoring case. Providers must add users with `createUser()`
  (`server/src/auth/users.ts`), which enforces it.
- New accounts are limited to 5 an hour per IPv4 address or IPv6 /60, in memory (`sign-up-limit.ts`). A new
  provider that creates accounts must apply it too.
- There is no account recovery: losing every passkey loses the account.

## MCP and access tokens (`server/src/mcp/`)

- `/mcp` serves AI assistants, stateless, with the official SDK v2. It sits outside `/api` so that sessions never
  apply: it takes only access tokens, and access tokens work nowhere else.
- Only the SHA-256 of a token is stored, and the token is shown once. Removing a passkey leaves tokens alone.
- Tools (`tools.ts`) call the repository with the token's user ID. A read-only token is not offered the tools
  that write. Return errors through `respond()`, which hides internal ones.
- There are deliberately no tools that delete or rename.

## Data rules

- Every repository method takes the user ID and filters by owner. Other users' rows give 404, not 403.
- Order is set by `PUT /checklists/:id/layout`, which must list exactly the current sections and entries,
  otherwise it returns 409.
- CSV import (`server/src/checklists/csv.ts`) only ever adds lists, all or nothing. An export must import back
  exactly, including empty and same-named lists and sections.
- Offline is read-only by design. "Offline" means the server is unreachable, not `navigator.onLine`
  (`client/src/query.ts`). Query results persist in IndexedDB and are cleared on sign-out.
- List edits go through `useEdit` (`client/src/checklists/queries.ts`): run in order, optimistic, and
  rolled back to the last server-confirmed copy.
