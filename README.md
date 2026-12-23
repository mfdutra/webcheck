# WebCheck

Reusable check lists, as an installable web app. Each user has their own lists; a list has sections,
and a section has entries. Sign-in is by passkey only.

The account page exports all lists to a CSV file and imports the same format. The columns are `List`,
`Section`, `Entry` and `Checked` (`yes` or `no`, optional), with one row per entry. Neighbouring rows with
the same names belong together. Importing always adds new lists.

## Use it from an AI assistant

Assistants that support [MCP](https://modelcontextprotocol.io) can read your lists and, if you allow it, create
lists, add to them, and check or reset entries. They cannot rename or delete anything.

1. On the account page, under "AI assistants", create an access token. It is shown only once.
2. Give the assistant the address from the same page, and the token as a bearer token. In Claude Code:

   ```bash
   claude mcp add --transport http webcheck https://mfdutra.com/webcheck/mcp --header "Authorization: Bearer YOUR_TOKEN"
   ```

   In Claude's apps, add a custom connector with the same address, and an `Authorization` header with the
   value `Bearer YOUR_TOKEN`.

A token opens your lists without a passkey, so keep it as safe as a password, and remove it from the account
page when you no longer need it. Whatever an assistant reads is sent to the company that runs it.

## Use it for free

You can use the app at https://mfdutra.com/webcheck/ for free. It is run on a best-effort basis, with no
guarantee of availability or data integrity: it may be offline at times, and data may be lost. Export your
lists from the account page now and then to keep a copy of your own.

**Privacy:** your lists are not encrypted in the database, so as the person hosting the app I can technically
read them. I don't intend to do anything with your data, but please don't store anything sensitive there. If
that matters to you, you can host your own copy.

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

## Production with Docker

The image holds the server and the built client. It needs a Postgres server and an HTTPS reverse proxy,
since browsers only allow passkeys over HTTPS.

1. Create the database, as a Postgres superuser:

   ```sql
   create role webcheck login password 'CHANGE_ME';
   create database webcheck owner webcheck;
   ```

2. `cp .env.production.example .env.production`, then fill it in
3. `docker compose up -d --build`
4. Point the proxy at `http://127.0.0.1:3001`. It must send `X-Forwarded-Proto` and `X-Forwarded-For`, or
   sign-in will not stick. For nginx:

   ```nginx
   location / {
     proxy_pass http://127.0.0.1:3001;
     proxy_set_header Host $host;
     proxy_set_header X-Forwarded-For $remote_addr;
     proxy_set_header X-Forwarded-Proto $scheme;
     client_max_body_size 5m;
   }
   ```

To serve the app under a path, such as `https://example.com/webcheck/`, include the path in `ORIGIN` and
use `location /webcheck/` in the proxy. No rebuild is needed, and it does not matter whether the proxy
removes the path before passing requests on.

Each address can create 5 accounts an hour (for IPv6, each /60 block). This relies on `X-Forwarded-For`: if
the proxy does not send the visitor's address, all visitors share one limit.

To update, get the new code and repeat step 3. Database migrations run each time the container starts, so
back up the database first, and run a single container.

Passkeys are bound to the hostname in `ORIGIN`. Moving to another hostname later makes every existing
passkey unusable.

To build on a Mac with Apple silicon for an Intel or AMD server:
`docker build --platform linux/amd64 -t webcheck .`

AI assistants connect to `/mcp` under the app's address. Nothing extra is needed, as long as the proxy passes on
the `Authorization` header, which nginx does by default.

Without Docker: `npm run build`, `npm run db:migrate`, then `npm start`, with the same settings in `.env`.

To try the app on a phone, it needs an HTTPS address too, such as a tunnel, with `ORIGIN` set to it.

## License

WebCheck is free software under the GNU General Public License, version 3. It comes with no warranty. See
[LICENSE](LICENSE).
