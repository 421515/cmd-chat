# cmd://chat

A black, full-screen command prompt with a shared public chat room.

Open the site and the prompt `C:\Users\guest>` waits in the top-left corner. Type `enter chat` and press Enter, choose a username, and join `#main`. Every message is stored on the server and shown to everyone in the room.

**Live site:** <https://421515.github.io/cmd-chat/>  
**Chat server:** <https://cmd-chat-4lreps.freebuff.site>  
**Preview (test room):** <https://cmd-chat-4lreps-preview.freebuff.site>

## Try it

1. Open the site.
2. Type `enter chat` and press Enter.
3. Choose a username: 2–20 characters. Start with a letter or number, then letters, numbers, `_`, `.` or `-` are allowed.
4. Type a message and press Enter. `Shift` + `Enter` adds a new line.
5. Click `[leave]` to go back to the command prompt.

Other commands at the prompt: `help`, `about`, `clear`.

## How it works

- `public/` is the static front end: plain HTML, CSS and JavaScript. It can be hosted on GitHub Pages.
- `worker.js` is a Cloudflare Worker. It serves `/api/*`, validates messages, applies rate limits and falls back to the static files.
- The Worker uses a Cloudflare D1 database binding called `DB`. The `messages` table and its index are created automatically on the first API request.
- The chat page checks for new messages every 1.2 seconds. Messages are saved, so new visitors see the latest 100 posts.
- A message is public and permanent until the database row is removed. There are no accounts, private messages, edits or deletes. Anyone can use any allowed username.

### API

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Check the Worker and database. |
| `GET` | `/api/messages?after=<id>&limit=<n>` | Get the latest messages (`after=0`) or messages newer than an id. |
| `POST` | `/api/messages` | Send `{ "username": "...", "body": "...", "client": "<uuid>" }`. |

Limits: username 2–20 characters, message up to 400 characters, 10 messages per 10 seconds and 40 per minute for each IP address. API responses allow cross-origin calls so GitHub Pages can use a separately hosted API.

## Run locally

Requires Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open <http://localhost:3002>. Wrangler creates a local D1 database in `.wrangler/` and the schema is created on the first request.

Check JavaScript syntax:

```bash
npm run check
```

## GitHub Pages

GitHub Pages hosts the front end at <https://421515.github.io/cmd-chat/>. It cannot store chat messages, so the page calls the chat server at <https://cmd-chat-4lreps.freebuff.site>.

This repository is already set up: **Pages → Source** is **GitHub Actions**, and the Actions variable `CHAT_API_URL` holds the chat server URL. The **Deploy GitHub Pages** workflow in `.github/workflows/pages.yml` runs on every push to `main` and can be started by hand.

To set up another copy:

1. Push the project to a GitHub repository.
2. Open **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.
3. In **Settings → Secrets and variables → Actions → Variables**, add `CHAT_API_URL` with your chat server URL and no trailing slash. Example: `https://cmd-chat-4lreps.freebuff.site`.
4. Run the **Deploy GitHub Pages** workflow, or push to `main`.

The workflow copies `public/`, writes the API URL from `CHAT_API_URL` into `public/config.js`, and deploys that folder to Pages. Without `CHAT_API_URL`, the page calls `/api` on its own origin and the chat stays offline on Pages.

For a custom server, set `apiBase` by hand in `public/config.js`:

```js
window.CMD_CHAT_CONFIG = {
  apiBase: "https://chat.example.com"
};
```

## Deploy the API on Sites

The project has a Sites manifest at `sites.manifest.json` and a D1 binding at `site.json`. The production server is `https://cmd-chat-4lreps.freebuff.site`; its D1 database starts empty. The preview server is `https://cmd-chat-4lreps-preview.freebuff.site`; it has its own test database.
