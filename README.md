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

## Test data

Open **Dev tools**, press **Load test data**, then pick someone to sign in as. Loading again resets
these accounts and the fake users, and leaves any other accounts alone.

| Account | Phone | Good for trying |
|---|---|---|
| Alice Moreau | `+44 7700 900001` | Everything below. Has one chat in each state |
| Ben Achebe | `+44 7700 900002` | Chatting live with Alice, revealing, offering to swap names |
| Chloe Tan | `+44 7700 900003` | Approving or declining a name check, in **Dev tools**. Once approved, Chloe can be found by name |
| Any other number | | Signing up from the start |

There are also 45 fake users in Hyde Park. They accept requests, reply and accept name swaps.

Things to try as Alice:

- **Nearby:** write to someone, set a status, change username, block someone.
- **Search:** look for Priya (there are two), Tom or Marta.
- **Chats:** answer a request from someone nearby, and one from someone who searched for Alice. Accept
  an offer to swap names. See a chat where the other person has revealed who they are, and one still
  waiting for an answer.
- **You:** add a photo, or turn search and distance on and off.

To be two people at once, sign in as Alice at <http://alice.localhost:5190> and as Ben at
<http://bob.localhost:5190>. They already have a chat open.

With your own account, pick the same place as the others in **Dev tools**. If you add your real name,
**Dev tools** also has the button that approves it.

In development the nearby list opens with 3 people around, counting you. Real users need 20 others,
because with only a few it's easy to work out who's who. To test that rule, run
`CROWD_MINIMUM=20 pnpm dev`. Production ignores the setting.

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
