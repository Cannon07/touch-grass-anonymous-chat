# Touch Grass

Chat anonymously with people near you, and reveal who you are only if you choose to.

[docs/spec.md](docs/spec.md) has the agreed rules, what is being built in which order, and what is
parked until deployment.

## Status

These work locally:

- **Stage 1, nearby chat:** sign in, usernames, the nearby list, statuses, opening requests, live
  chat, block and report.
- **Stage 2, identity:** verified names, opt-in search, distance bands, one-off names for search
  chats, reveals and name swaps.

**Not ready for real users.** Reports are saved but nobody can review them yet, messages aren't
deleted after 30 days yet, there is no SMS provider to send login codes, and
names are "verified" by a button in Dev tools. Stage 3 covers safety.

## Run it

You need Node 24 or later, pnpm and Docker.

```sh
pnpm install
pnpm dev
```

Open <http://localhost:5190>. Any phone number with a country code works, such as `+44 7700 900123`.

Login codes are off in development, so entering a number signs you straight in. To test codes, run
`SKIP_LOGIN_CODE=0 pnpm dev`. The code then appears in the terminal, or under **Dev tools** in the app.
Codes can't be turned off in production.

The nearby list stays empty until there are 20 other people around. To fill it, open **Dev tools**,
pick a place, then add fake users. They accept requests and reply.

Some fake users can be found by name: search for Priya, Tom or Marta. To try being found yourself,
verify a name under **You**, approve it in **Dev tools**, and turn on search.

To be two people at once, use <http://alice.localhost:5190> and <http://bob.localhost:5190>. Each has
its own sign-in.

## Check it

```sh
pnpm test
pnpm typecheck
```

The tests use their own database, `touchgrass_test`, and recreate it on every run. Besides checking
features, they check that no response ever contains anyone's account ID or phone number, or a real
name that person hasn't chosen to share.

## Where things are

| Path | What it is |
|---|---|
| `apps/server` | The API, live updates and database migrations |
| `apps/web` | The React app |
| `packages/shared` | The types and limits both sides use |

The database keeps people (`identity`), locations (`nearby`) and conversations (`chat`) in separate
schemas. `chat` must never hold a real name, or anything that links a username to an account.

Read the comment at the top of `apps/server/src/blocks.ts` before changing how blocking works. The
obvious approach would let people unmask each other.
