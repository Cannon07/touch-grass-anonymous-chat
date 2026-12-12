# Touch Grass: product spec

Chat anonymously with people near you, and reveal who you are only if you choose to.

This records what was agreed in the design interview on 12 December 2026. Numbers marked
*(tunable)* are starting guesses, to be adjusted once there is real usage.

## The core idea

Everyone has two identities that the app never links for other users:

- **Nearby username:** a generated name such as `quietfox42`. This is all that people nearby see.
- **Real name:** verified, and only used if you turn on search or reveal yourself.

That gives two kinds of chat:

| Kind | Starts from | Who is anonymous |
|---|---|---|
| Nearby chat | The nearby list | Both people |
| Search chat | Searching a real name | Only the sender |

**Users are anonymous to each other, but not to us.** We can link a username to an account, which
is needed to handle abuse and valid legal requests. The app says so plainly.

## Rules

### Accounts

- Phone number signup. The number is never shown to anyone. One account per number.
- 18+ only. Date of birth is self-declared at signup. An age check is required to verify a name,
  and for anyone reported as underage.
- Using the app anonymously needs nothing more than that.
- A verified name is required to appear in search or to reveal yourself. We keep the result of the
  check, not the ID document.

### Nearby usernames

- Generated, with a shuffle button. Users cannot type their own.
- Replaceable at most once a day.
- Existing chats keep the old name, so contacts cannot link the old name to the new one.
- Replacing a name clears the status and delays reappearing in lists by a few random minutes.
  Otherwise the swap would be obvious to anyone watching.

### Nearby list

- Starts at about 1 km and widens to at most 10 km until it finds 20 people *(tunable)*.
- Shows the size of the area ("32 people within about 3 km"), never individual distances.
- Includes only people active in the last 30 minutes *(tunable)*. Location is used only while the
  app is open.
- If there are fewer than 20 people within 10 km, it says so and shows nobody, not even a count.
- Each entry can carry a status of up to 80 characters. Statuses are screened for abuse and contact
  details, and expire after 4 hours *(tunable)*.

### Location

- Locations are rounded to a grid of cells about 1 km across (H3 resolution 8).
- The browser does the rounding, so exact coordinates never reach the server.
- A browser location can be faked, so it is treated as a claim and not as proof.

### Starting a chat

- One text-only opening message, with no links or contact details, until the recipient accepts.
- The recipient can accept, ignore or block. Ignoring is silent: the sender only ever sees "sent".
- Accepted chats continue when people move apart. Proximity decides who you can meet, not who you
  can keep talking to.
- Text and emoji only.

### Search by real name

- Being searchable is opt-in and off by default.
- Results show a verified name and a photo or short description, because names are not unique.
- Results never show or hint at someone's nearby username.
- Each search chat uses a fresh, one-off name for the sender.
- Distance is a second opt-in, also off by default. It shows only "Nearby", "In your area" or
  "Far away", and is hidden when few people are around.
- Searches and search requests have low daily limits. Requests arrive in a separate inbox.

### Reveals

- One-way, and for one chat only. They show the verified name and photo, nothing else.
- Permanent, and they cover everything already said. The confirmation step says both.
- In nearby chats, one person can offer a mutual reveal. Neither name appears until both accept.
- The app never prompts anyone to reveal back. One mutual offer per person per chat.
- After a reveal, the app suggests a new nearby username.

### Blocking and reporting

- Report and block are available in every chat, profile and status.
- A block applies to the person, in both directions, across the list, search and chat, including
  future usernames. Neither person is told about other usernames it affects.
- Threats, sexual content involving minors and stalking suspend the account immediately, pending
  human review.
- Everything else escalates: warning, 7-day suspension, permanent ban. One appeal is allowed.
- Bans apply to the phone number and the verified identity.
- A named person reviews reports every day.

### Messages and data

- Encrypted in transit and at rest, but readable by the server. The app never claims to be
  end-to-end encrypted.
- Deleted after 30 days. Either person can delete a chat for both sides sooner.
- Reporting saves a copy of the recent messages, which survives deletion of the chat.
- Staff can open reported chats only, and every access is logged.
- Identities and messages live in separate database schemas. The chat schema never holds an account
  ID, phone number or real name.

## Technology

| Part | Choice |
|---|---|
| Web app | React and Vite, designed for phones first |
| Server | Node, Fastify and WebSockets |
| Database | Postgres in Docker |
| Location grid | H3 |
| Language | TypeScript throughout |

Everything goes through our own server, so there is one place to enforce and test privacy.

Outside services are faked locally: login codes are printed in the server console, identity and age
checks are approved with a button, and a developer panel sets your location and adds fake users.

## Build order

1. **Nearby chat:** login, usernames, the nearby list, statuses, opening requests, live chat, block
   and report, and the developer panel.
2. **Identity:** verified names, search, distance bands, one-off names and reveals.
3. **Safety operations:** report review, suspensions, bans, appeals, 30-day deletion, account
   deletion and access logs.

**Stage 3 must be finished before any real person uses the app.**

Not in the first version: photos, voice or video in chats, push notifications, shared local rooms,
native apps and payments.

## Known limits

- The other person can always screenshot a chat or a reveal.
- Someone watching the list closely when they block a person could notice another username vanish at
  the same moment, and guess that the two belong together.
- A faked location lets someone view the list somewhere they are not. The 1 km grid, the 20-person
  minimum and the limit on location changes reduce what they can learn.

## Parked until deployment

- **First audience and city.** Suggestion: one adult event of 200 or more people with a QR code at
  the entrance, then the neighbourhood where most of them live or work. Avoid a campus first.
- **Success measures.** Suggestion: 20% of attendees join, and 30% of opening messages are accepted.
- **Country-specific privacy and age-check laws.** Some may require an age check for everyone.
- **Real providers** for SMS, identity and age checks, and abuse screening.
- **App stores.** Apple's guideline 1.2 says apps used primarily for random or anonymous chat "do
  not belong on the App Store". Google Play names anonymous chat apps in its child safety rules,
  which require published standards, in-app reporting and a named contact.
