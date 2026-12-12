# Touch Grass

Chat anonymously with people near you, and reveal who you are only if you choose to.

[docs/spec.md](docs/spec.md) has the agreed rules, what is being built in which order, and what is
parked until deployment.

## Status

Stage 1, nearby chat, works locally: sign in, usernames, the nearby list, statuses, opening
requests, live chat, block and report.

**Not ready for real users.** Reports are saved but nobody can review them yet, messages aren't
deleted after 30 days yet, and login codes are printed in the terminal instead of being texted.
Search by real name and reveals are Stage 2.

## Run it

You need Node 24 or later, pnpm and Docker.

```sh
pnpm install
pnpm dev
```

Open <http://localhost:5190>. Any phone number with a country code works, such as `+44 7700 900123`.
The login code appears in the terminal, or under **Dev tools** in the app.

The nearby list stays empty until there are 20 other people around. To fill it, open **Dev tools**,
pick a place, then add fake users. They accept requests and reply.

To be two people at once, use <http://alice.localhost:5190> and <http://bob.localhost:5190>. Each has
its own sign-in.

## Check it

```sh
pnpm test
pnpm typecheck
```

The tests use their own database, `touchgrass_test`, and recreate it on every run. Besides checking
features, they check that no response ever contains anyone's account ID or phone number.

## Where things are

| Path | What it is |
|---|---|
| `apps/server` | The API, live updates and database migrations |
| `apps/web` | The React app |
| `packages/shared` | The types and limits both sides use |

The database keeps people (`identity`), locations (`nearby`) and conversations (`chat`) in separate
schemas. `chat` must never hold anything that links a username to an account.
