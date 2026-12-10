# Stage (18+) prototype

A chatroom-style stage game. Verified adult performers upload an ordered set of photos,
each with a point threshold. The audience tips **points** (no real money). Tips from the
whole room add up, and each performer's card moves up a tier when the total passes the
next threshold, until their last photo is showing.

## Run it (Windows, macOS or Linux)

Needs Node.js 22.13 or newer (it uses Node's built-in SQLite, so no C++ build tools are needed). You may see an "SQLite is an experimental feature" warning when it starts; that's harmless.

**Windows shortcut:** double-click `Start Game.bat`. The first time it installs packages and creates the demo data, then it starts the server and opens the game in your browser. Close its window to stop the server.

Or by hand:

```
npm install
npm run seed      # demo data (use `npm run seed -- --reset` to start over)
npm run dev       # server on :3417, web app on http://localhost:5280
```

If port 5280 or 3417 is busy, set `CLIENT_PORT` or `PORT` before `npm run dev`, e.g. in PowerShell: `$env:CLIENT_PORT=5290; npm run dev`.

Demo logins (password `password123`): `admin` (moderator), `viewer` (audience),
`Ruby`, `Jade`, `Sky` (verified demo performers with placeholder photos).
On a fresh database without seeding, the first account you register becomes the moderator.

## Hosting and joining games

It works like ProjectPhotoGames: someone hosts, the game gets a 4-letter code, and friends join with it.
After the 18+ gate, log in on the start menu, then:

- **Host a game** and pick its type:
  - **Cards Against Modesty**: the fill-the-blank card game (below). Pick the price to stay dressed: 50, 100, 250 or 500 points.
  - **Report Card**: the photo grading game (below).
  - **Stage show**: the tipping show. Performers go on stage from the Avatar tab ("My own photos"); tips unlock their tiers.
    Moderators can tick "Put the demo performers on stage" to test with Ruby, Jade and Sky.
- **Join a game** with the host's code. The **Players** tab shows the code (and an invite link), who's in the game,
  and lets the host remove someone (they can't rejoin that game). If the host leaves, the next player becomes host.
- Reloading the page puts you back in your game. **Leave game** takes you back to the menu (and off its stage or table).
- A game with nobody connected for 10 minutes ends. Games live in memory, so restarting the server ends them all.
- Friends on your Wi-Fi first open your server's network address: it's under "Friends on other Wi-Fi or another server"
  on the menu, and the server prints it when it starts. The first time, Windows may ask whether Node.js can use the network:
  allow it on private networks. The same section can also send you to another computer's server by address.
- Name your server with `SERVER_NAME`, e.g. in PowerShell: `$env:SERVER_NAME="Ruby's Lounge"; npm run dev`. It defaults to "The Velvet Burrow".

Accounts, verification, moderation and the voting leaderboard are server-wide. Who's in the room, the chat, the stage and the
card table belong to one game, and photos are only served to people in the same game.

## The room and avatars

In a Stage show, the Stage tab is a chibi-style club: performers dance on the stage under a photo screen showing their current tier,
and everyone else online stands on the floor. Chat lines pop up as speech bubbles, and tips float up over the performer.
Click a performer to tip, vote or report in the panel below the room. On the Avatar tab everyone either picks one of 49 painted characters
(shared with ProjectPhotoGames, in `client/public/art/`) or builds their own chibi: human or animal (cat, fox, bunny, wolf, raccoon, bear, pig, monkey),
skin or fur, hair, eyes, 12 outfits from sweaters to gowns, leather and latex, and 8 hats.
Avatars are cartoon characters and are always clothed.

## Cards Against Modesty (the card game)

Sit down at the table (3 to 10 players; the host can **Add bots** to fill seats) and press Start. Each round there's a
prompt card, and everyone plays the funniest answer from a hand of 7. Then the whole table votes for the funniest answer
(one vote each, never for your own, and nobody can tell whose answer is whose until the votes are counted).
If nothing in your hand fits the prompt, you can swap your whole hand once per round before you play.

- About every third or fourth round is a **TRUTH card**: instead of playing a card, everyone types their own true answer
  to the question, and the table votes on those. Not answering counts as zero votes.
- The answer with the **most votes** wins the round. A tie at the top means each of them wins it.
- Whoever got the **fewest votes** (everyone tied at the bottom, and anyone who played no card) has to choose:
  - **Strip**: their next approved photo tier shows to the table. Free.
  - Players in the game can open a performer's photo full size and flip back through every photo that performer has already
    shown this game (never ones not yet shown). The performer sees who is looking, with a thumbnail of which photo.
  - **Tease**: stay at the same tier and show another of their photos from it, for half the stake. It can be an extra already
    in their set, or a new photo uploaded right there (they get extra time to pick it, and it joins the set as an extra).
  - **Pay**: the full stake in points to the round's winner (shared if several won).
- Everyone in between is safe. If every answer gets the same number of votes, it's a dead heat and nobody loses.
- First to 5 round wins takes the game (if two players get there together, play goes on until one is in front).

A performer gives a tier an extra photo by uploading another one with the same tier number on the Avatar tab. Extras
go through the same consent statement and moderator approval as every other photo, and the Stage show ignores them.

- Only players with moderator-approved photos can put photos in play (and, when verification is on, only ID-verified ones), and only by ticking
  "Show me as: My photos" at the table themselves (they can switch back to their avatar at any time). Anyone else always pays.
- Stripping and teasing are always an explicit choice: if the timer runs out, the player pays. A performer can take
  their photos out of play at any time.
- The table only ever sees the one photo a performer is showing right now, and only people in that game can load it.
- Bots are the demo performers (they strip, tease or pay at random, placeholder pictures) or house bots that only pay.
  Their photo sets are AI-generated painted demo art of invented adults (`art-source/demo_sets/`, made by
  `art-source/tools/demo_sets/gen_sets.py` with a local ComfyUI). Each one is stamped "AI-generated demo · not a real person"
  and goes from fully dressed to lingerie or underwear. Running `npm run seed` on an existing database rebuilds just those sets.
- The deck is original, deliberately rude, and lives in `server/deck.ts` (listed in `DECK.md`). House rules: consenting adults
  only, nothing involving minors, no real private people, no hate toward any group. Anyone can suggest new cards under the table; they only join
  the deck once a moderator approves them on the Moderation tab.

## Report Card (the photo grading game)

- A player picks a photo of themselves (from their stage set, or a new one uploaded just for grading, with the usual consent tick), chooses **Woman** or **Man**, unticks any category the photo doesn't show, confirms it's them, and gets in line.
- The host presses **Grade the next photo**. Everyone else in the game gives a letter (A, B, C, D or F) in each category. Grades stay hidden until the reveal, which happens when everyone has handed in, after 90 seconds, or when the host presses **Reveal grades now**.
- The game stamps the photo: each category is the average of the table's grades rounded to a letter, and **Overall** is the average of the categories on the college scale with + and - (A,B,B,B = B+).
- Every grade comes from a player. Nothing rates anyone automatically.
- Only your own photos can be put up (the server checks). The person in the photo can download their stamped copy, and they or the host can take a report card down. Reported photos vanish from the table.
- Categories live in `server/grading.ts` (`GRADE_DIVISIONS`): Woman = Face, Body, Boobs, Ass, Pussy; Man = Face, Body, Chest, Ass, Dick.

## Voting and rounds

- Performers choose a division (Women or Men) on the Perform page, or stay out of voting, and can untick any category
  they don't want to be voted on. Women: boobs, butt, face, body, pussy. Men: chest, butt, face, body, dick
  (edit `server/voting.ts` to change them).
- Each viewer gets one vote per category per round and can change it. Nobody can vote for themselves.
- The Leaderboard tab shows live standings for the current round: most tips, plus the leader in every category.
- A moderator ends a round from the Leaderboard tab. That locks in the winners, adds them to "Past rounds",
  resets every performer back to their first tier and starts a new round.

## Safety features

- **18+ gate** on entry, and date of birth plus an 18+ confirmation at sign-up (under-18 sign-ups are refused).
- **Demo photo sets**: `npm run seed` makes nine AI-generated demo performers (not real people, underwear level at most).
  They join card tables as bots, and any player can pick one of their sets on the Avatar tab ("Demo photo set")
  to play as "My photos" without uploading anything.
  New sets are picked up automatically: any folder `art-source/demo_sets/<Name>/` holding `t1.jpg`, `t2.jpg`... (extras as
  `t1_x.jpg`, `t1_anything.jpg`) becomes a demo performer, and changed folders are reloaded (`server/demoSets.ts`).
- **Photo manager** (Avatar tab, "My own photos"): drop image files to upload (each becomes a new tier), drop onto a tier to add an extra,
  and drag photos between tiers or into the gaps to rearrange. The order saves itself.
- **Performer verification hook** (`server/verification.ts`) **and moderator review of uploads, both switched off by default**
  while the game is private between friends: uploads go live as soon as the consent box is ticked. Start the server with `REQUIRE_VERIFICATION=1` (PowerShell: `$env:REQUIRE_VERIFICATION=1; npm run dev`) before
  opening it to the public. With it on, nobody can go on stage, and no photo can be approved,
  until the performer's ID and age check is approved. It's kept short: the performer gives their legal name and ticks one box,
  and the moderator approves them and all their waiting photos with one button (the Moderation tab shows a count of what's waiting).
  A moderator's own verification and uploads are approved straight away, since they are the one doing the check. The prototype uses a manual moderator check;
  swap in a real provider (Veriff, Yoti, Persona, Onfido...) by implementing `VerificationProvider`.
- **Consent attestation on every upload**: the performer confirms they are the person pictured, were 18+ when it
  was taken, and consent to it being shown. The text, time and IP are stored with the photo.
- **Moderation queue** (public mode only, `REQUIRE_VERIFICATION=1`): uploads stay hidden until a moderator approves them.
- **Report and takedown**: every image has a Report button. A report hides the image immediately; moderators
  can take it down (file deleted) or restore it. Consent and underage reports sort to the top.
- Performers can delete any of their photos or leave the stage at any time.
- Images are only served to signed-in members in the same game, and only up to the tier that game has unlocked.
- **Performers see who is looking**: click a photo on the table or the stage to open it full size. While it's open, the performer
  gets a 👀 notice naming the viewer, and the viewer is told the performer can see that.
- Everything important goes into an `audit_log` table.

## Before any public launch

This is a prototype. Turn performer verification and photo review back on first (`REQUIRE_VERIFICATION=1`). Hosting user-uploaded explicit content publicly carries legal duties that vary by country
and state, for example record-keeping of performer age and ID (18 U.S.C. 2257 in the US), age-verification laws
for visitors in many US states, the UK and the EU, takedown obligations, and CSAM detection and reporting
(e.g. hash matching and NCMEC reports in the US). Get legal advice first. Real-money tipping would also need an
adult-friendly payment processor and their compliance rules (Visa/Mastercard adult content standards).

## Layout

- `server/` Express + Socket.IO + SQLite (built-in `node:sqlite`). Data and uploads live in `data/`.
- `client/` React (Vite) app.
- `scripts/seed.ts` demo data with generated placeholder SVGs.
