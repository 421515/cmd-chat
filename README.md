# 515

**Live site:** <https://421515.github.io/cmd-chat/>  
**Server:** <https://cmd-chat-4lreps.freebuff.site>  
**Preview (test database):** <https://cmd-chat-4lreps-preview.freebuff.site>

## How to use 515

1. Open the site. A black screen asks for the site password. The default password is `515`.
2. After the right password, log in or create an account. Usernames have 2–20 characters: start with a letter or number, then letters, numbers, `_`, `.` or `-`. Usernames must be unique. You cannot use a name that an existing account has, even with different capital letters. Passwords need 6 or more characters.
3. New accounts start with **₩10,000**. The balance is always shown at the top right.
4. The side tabs are **Chat**, **About**, **Gamble**, **Stocks** and **Leaderboards**.
5. In Chat, type `/flex` as a whole message. The server reads your real balance and posts a flex message. Every logged-in user can see it.
6. Type `/gift username amount` (for example, `/gift arjun 500`) to give wons to another player. Type `/help` to see the command list.
7. The owner account has more commands: `/give username amount` adds wons (use your own name to add to yourself), `/set username amount` sets an exact balance, `/take username amount` removes wons, `/reset username` sets a player back to ₩10,000, and `/users` lists all accounts and balances. Owner money commands are private: the server does not post them in the chat, and only the owner sees the reply. `/gift` is still public and shows in the chat.
8. Gamble has two tabs: **Games** and **Packs**. The Games tab has **Blackjack** and **Flip**. The Packs tab has the 515 and 777 packs.
9. In Packs, open a **515 Pack** for **₩515** or a **777 Pack** for **₩777**. A 515 pack pays one random prize: ₩0 (40%), ₩100 (25%), ₩250 (20%), ₩515 (10%), ₩1,030 (3%), ₩5,150 (1.8%) or ₩51,500 (0.2%). A 777 pack has the same chances with bigger prizes: ₩0 (40.13%), ₩150 (25%), ₩375 (20%), ₩777 (10%), ₩1,550 (3%), ₩7,770 (1.8%) or ₩7,000,000,000 (0.07%).
10. In Games, **Flip** lets you bet wons and pick heads or tails. If the coin lands on your side, you win double your bet (you get 2× the bet back). The server sets the win chance. The page does not show the exact chance.
11. In Games, **Blackjack** opens a pixel-art popup table. Play one on one against the dealer. Type a bet and press Deal. Get closer to 21 than the dealer without going over. Face cards count as 10 and aces count as 1 or 11. Press Hit to take another card or Stand to hold. The dealer stands on 17. A normal win pays 2× your bet, blackjack pays 3 to 2, and a push returns your bet. Press **Leave table** to close the popup at any time. A hand in progress stays saved, so you can resume it later.
12. **Stocks** is a simulated market with five stocks: **515** (`515`), **Faker** (`FAKR`), **Samsang** (`SMSG`), **Bapple** (`BAPL`) and **Calvin Klein** (`CK`). Prices move every 10 seconds with market noise, trends and news jumps. Pick a stock to see its 15-minute chart. Type a number of shares to buy or sell, or use the quick buttons. You can own more than one stock. Your portfolio shows the current value, profit or loss, and your last 10 trades. All trades and prices use play wons.
13. **Leaderboards** shows the top 10 players with the most wons. Click a username in chat or on the leaderboard to open a profile popup. The profile shows the player's wons, total made, total lost, net, wins, losses, and win/loss ratio in percentages. Stats count 515 packs, 777 packs, Flip games and Blackjack hands.

Wons are play money. They have no real value. Chat messages and balances are stored on the server. Passwords are stored as PBKDF2-SHA-256 hashes, and login tokens are stored as SHA-256 hashes.

## Owner commands

The owner name defaults to `hyvn`. To use another account name, set an `OWNER_USERNAMES` variable in Sites with a comma-separated list. The server checks the owner on every owner command, so nobody can get owner commands by editing the page.

## Site password

The Worker checks the site password on the server. It uses the `SITE_PASSWORD` environment variable when it is set, and falls back to `515` when it is empty. To change the password for a Sites deployment, set a secret named `SITE_PASSWORD` in the Sites panel and deploy again.

## Run locally

Requires Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open <http://localhost:3002>. Wrangler creates a local D1 database in `.wrangler/`. Tables and the new message columns are created on the first API request.

Check JavaScript syntax:

```bash
npm run check
```

## API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Check the Worker and database. |
| `POST` | `/api/gate` | Check `{ "password": "..." }`. |
| `POST` | `/api/register` | Make an account with `{ "gate", "username", "password" }`. Returns a token. |
| `POST` | `/api/login` | Log in with `{ "gate", "username", "password" }`. Returns a token. |
| `POST` | `/api/logout` | End the current session. Needs `Authorization: Bearer <token>`. |
| `GET` | `/api/me` | Get the user, balance and last 10 packs. Needs a token. |
| `POST` | `/api/gamble/open` | Buy and open one pack. Needs a token. Send `{ "pack": "515" }` or `{ "pack": "777" }`; no body opens a 515 pack. |
| `POST` | `/api/gamble/flip` | Flip for `{ "amount": 100, "side": "heads" }`. Needs a token. Returns `win`, `landed`, `payout` and the new `balance`. |
| `GET` | `/api/gamble/blackjack` | Get your active Blackjack hand, if one is in progress. Needs a token. |
| `POST` | `/api/gamble/blackjack/start` | Start a Blackjack hand with `{ "bet": 100 }`. Needs a token. An active hand is resumed instead of charging again. |
| `POST` | `/api/gamble/blackjack/hit` | Take a card for `{ "handId": 1 }`. Needs a token. |
| `POST` | `/api/gamble/blackjack/stand` | Stand and let the dealer draw for `{ "handId": 1 }`. Needs a token. |
| `GET` | `/api/stocks` | Get the simulated market, your holdings, your portfolio totals and your last 10 trades. Needs a token. |
| `POST` | `/api/stocks/buy` | Buy shares with `{ "symbol": "515", "shares": 2 }`. Needs a token. Returns the updated market and holdings plus the new `trade`. |
| `POST` | `/api/stocks/sell` | Sell shares with `{ "symbol": "FAKR", "shares": 1 }`. Needs a token. Returns the updated market and holdings plus the new `trade`. |
| `GET` | `/api/leaderboard` | Get the top 10 accounts by wons. Needs a token. |
| `GET` | `/api/profile?username=<name>` | Get one player's balance and pack/Flip/Blackjack stats. Needs a token. |
| `GET` | `/api/messages?after=<id>&limit=<n>` | Get the latest messages or messages newer than an id. With a token, also returns the viewer's current balance. |
| `POST` | `/api/messages` | Send `{ "body": "...", "client": "<uuid>" }` with a token. Handles text, `/flex`, `/gift`, `/help`, and private owner commands. Owner commands return a private `reply` and do not add a chat message. |

Limits: message up to 400 characters, 10 posts per 10 seconds and 40 per minute for each IP address. API responses allow cross-origin calls so GitHub Pages can use a separately hosted API.

## GitHub Pages

GitHub Pages hosts the front end at <https://421515.github.io/cmd-chat/>. It calls the server at <https://cmd-chat-4lreps.freebuff.site>.

`.github/workflows/pages.yml` runs on every push to `main`. It copies `public/`, writes the API URL from the Actions variable `CHAT_API_URL` into `public/config.js`, and deploys that folder to Pages.

## Deploy the server on Sites

The project has a Sites manifest at `sites.manifest.json` and a D1 binding at `site.json`. The production server is `https://cmd-chat-4lreps.freebuff.site`; the preview server is `https://cmd-chat-4lreps-preview.freebuff.site` with its own test database. Both use the D1 binding `DB`.
