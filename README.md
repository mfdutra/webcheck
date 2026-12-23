# WebCheck

Reusable check lists, as an installable web app. Each user has their own lists; a list has sections,
and a section has entries. Sign-in is by passkey only.

The account page exports all lists to a CSV file and imports the same format. The columns are `List`,
`Section`, `Entry` and `Checked` (`yes` or `no`, optional), with one row per entry. Neighbouring rows with
the same names belong together. Importing always adds new lists.

## Development

Needs Node 24+ and a Postgres server. The defaults expect Postgres on `localhost:5432` with an
`admin`/`admin` superuser, which is used only to create the app's own role and databases.

1. `npm install`
2. `cp .env.example .env`, then set `SESSION_SECRET` (`openssl rand -hex 32`)
3. `npm run db:setup` creates the `webcheck` role and the `webcheck` and `webcheck_test` databases
4. `npm run db:migrate`
5. `npm run dev`, then open http://localhost:5173

| Command | What it does |
| --- | --- |
| `npm test` | Server tests, against `webcheck_test` (which they empty first) |
| `npm run test:e2e` | Builds, then tests in installed Chrome with a virtual passkey device |
| `npm run typecheck` | Type-checks every package |
| `npm run db:generate` | Writes a migration after a change to `server/src/db/schema.ts` |

Do not run the two test suites at the same time: they share a database.

## Production

`npm run build`, `npm run db:migrate`, then `npm start`. The server serves both the API and the client.

- Put it behind an HTTPS proxy. Browsers only allow passkeys over HTTPS, or on `localhost`.
- Set `ORIGIN` to the public URL. Passkeys are bound to its hostname, so moving to another hostname
  later makes every existing passkey unusable.
- Set `TRUST_PROXY` if the proxy is on another machine. It must send `X-Forwarded-Proto` and
  `X-Forwarded-For`, or sign-in will not stick.

To try the app on a phone, it needs an HTTPS address too, such as a tunnel, with `ORIGIN` set to it.
