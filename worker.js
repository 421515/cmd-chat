/**
 * 515
 *
 * Shared chat, accounts, wons and 515 packs.
 * Storage: Cloudflare D1 binding `DB` (schema is created on first use).
 *
 * API
 *   GET  /api/health
 *   POST /api/gate              { password }
 *   POST /api/register          { gate, username, password }
 *   POST /api/login             { gate, username, password }
 *   POST /api/logout            (Bearer token)
 *   GET  /api/me                (Bearer token)
 *   POST /api/gamble/open       (Bearer token)
 *   POST /api/gamble/flip       { amount, side } (Bearer token)
 *   GET  /api/gamble/blackjack  (Bearer token) Current active Blackjack hand.
 *   POST /api/gamble/blackjack/start  { bet } (Bearer token)
 *   POST /api/gamble/blackjack/hit    { handId } (Bearer token)
 *   POST /api/gamble/blackjack/stand  { handId } (Bearer token)
 *   GET  /api/stocks            (Bearer token) Simulated market, holdings and trades.
 *   POST /api/stocks/buy        { symbol, shares } (Bearer token)
 *   POST /api/stocks/sell       { symbol, shares } (Bearer token)
 *   GET  /api/leaderboard       (Bearer token) Top 10 players by wons.
 *   GET  /api/profile?username=<name>   (Bearer token) Player balance and game stats.
 *   GET  /api/messages?after=<id>&limit=<n>   (Bearer token is optional; adds viewer balance)
 *   POST /api/messages          { body, client } (Bearer token)
 *                               Text, /flex, /gift, /help, and private owner commands.
 */

const SITE_PASSWORD_FALLBACK = "515";
const STARTING_BALANCE = 10000;
const PACKS = {
  "515": {
    name: "515 pack",
    cost: 515,
    tiers: [
      { payout: 0, chance: 4000 },
      { payout: 100, chance: 2500 },
      { payout: 250, chance: 2000 },
      { payout: 515, chance: 1000 },
      { payout: 1030, chance: 300 },
      { payout: 5150, chance: 180 },
      { payout: 51500, chance: 20 },
    ],
  },
  "777": {
    name: "777 pack",
    cost: 777,
    tiers: [
      { payout: 0, chance: 4013 },
      { payout: 150, chance: 2500 },
      { payout: 375, chance: 2000 },
      { payout: 777, chance: 1000 },
      { payout: 1550, chance: 300 },
      { payout: 7770, chance: 180 },
      { payout: 7000000000, chance: 7 },
    ],
  },
};
const DEFAULT_PACK = "515";
const FLIP_START_AMOUNT = 10000;
const FLIP_BASE_CHANCE = 50;
const FLIP_DROP_PER_STEP = 5;
const FLIP_MIN_CHANCE = 5;

const STOCK_TICK_MS = 10_000;
const STOCK_HISTORY_LENGTH = 90;
const STOCK_SEED_TICKS = 72;
const STOCK_MAX_CATCHUP_TICKS = 720;
const STOCK_MAX_SHARES_PER_TRADE = 1_000_000;
const STOCK_DAY_MS = 24 * 60 * 60 * 1000;
const STOCK_DEFS = [
  {
    symbol: "515",
    name: "515 Corp",
    blurb: "The old-web company behind this site.",
    start: 515,
    anchor: 515,
    vol: 0.0042,
    drift: 0.000015,
    beta: 0.8,
  },
  {
    symbol: "FAKR",
    name: "Faker",
    blurb: "A jumpy meme stock. High risk, high noise.",
    start: 51,
    anchor: 51,
    vol: 0.012,
    drift: 0.000005,
    beta: 1.2,
  },
  {
    symbol: "SMSG",
    name: "Samsang",
    blurb: "Big electronics maker. Slower moves.",
    start: 1515,
    anchor: 1515,
    vol: 0.0048,
    drift: 0.000018,
    beta: 1,
  },
  {
    symbol: "BAPL",
    name: "Bapple",
    blurb: "Shiny phones and fruit computers.",
    start: 1890,
    anchor: 1890,
    vol: 0.0055,
    drift: 0.000022,
    beta: 1.05,
  },
  {
    symbol: "CK",
    name: "Calvin Klein",
    blurb: "Fashion label known for jeans and basics.",
    start: 1250,
    anchor: 1250,
    vol: 0.0026,
    drift: 0.0018,
    beta: 0.35,
    reversion: 0.00002,
    downChance: 0.018,
    downMin: 0.012,
    downSpan: 0.04,
    upChance: 0.015,
    upMin: 0.006,
    upSpan: 0.018,
    recovery: 0.014,
    trendDecay: 0.6,
  },
];
const STOCK_BY_SYMBOL = new Map(STOCK_DEFS.map((stock) => [stock.symbol, stock]));

// The owner can be changed with the OWNER_USERNAMES secret (comma-separated).
const OWNER_NAMES_FALLBACK = ["hyvn"];
const EVENT_KINDS = new Set(["gift", "grant", "set", "take", "reset"]);
const MONEY_COMMANDS = new Set(["/gift", "/give", "/set", "/take", "/reset"]);
const MAX_WONS_AMOUNT = 999_999_999_999;

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERATIONS = 100000;

const SHORT_WINDOW_MS = 10_000;
const SHORT_MAX = 10;
const LONG_WINDOW_MS = 60_000;
const LONG_MAX = 40;
const MAX_BODY_LENGTH = 400;
const DEFAULT_LIMIT = 80;
const MAX_LIMIT = 100;
const MAX_REQUEST_BYTES = 8192;

const USERNAME_RE = /^[\p{L}\p{N}][\p{L}\p{N}_.-]{1,19}$/u;
const CLIENT_RE = /^[A-Za-z0-9_-]{8,64}$/;
const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "moderator",
  "mod",
  "system",
  "server",
  "cmd",
  "cmdchat",
  "root",
  "owner",
  "515",
]);

const schemaReady = new WeakMap();
const encoder = new TextEncoder();

function json(payload, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
  headers.set("access-control-allow-headers", "authorization, content-type");
  headers.set("access-control-max-age", "86400");
  return new Response(JSON.stringify(payload), {
    status: options.status || 200,
    headers,
  });
}

function fail(status, error, headers = {}) {
  return json({ error }, { status, headers });
}

function preflight() {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, POST, OPTIONS",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-max-age": "86400",
    },
  });
}

function ensureSchema(db) {
  let pending = schemaReady.get(db);
  if (!pending) {
    pending = (async () => {
      await db.batch([
        db.prepare(`
          CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL,
            body TEXT NOT NULL,
            client TEXT NOT NULL,
            ip_hash TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            kind TEXT NOT NULL DEFAULT 'text',
            amount INTEGER
          )
        `),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_messages_ip_created_at ON messages(ip_hash, created_at)"
        ),
        db.prepare(`
          CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL,
            username_key TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            password_salt TEXT NOT NULL,
            balance INTEGER NOT NULL DEFAULT 10000,
            created_at INTEGER NOT NULL
          )
        `),
        db.prepare(`
          CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            expires_at INTEGER NOT NULL
          )
        `),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)"
        ),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at)"
        ),
        db.prepare(`
          CREATE TABLE IF NOT EXISTS pack_opens (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            cost INTEGER NOT NULL,
            payout INTEGER NOT NULL,
            created_at INTEGER NOT NULL
          )
        `),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_pack_opens_user ON pack_opens(user_id, id)"
        ),
        db.prepare(`
          CREATE TABLE IF NOT EXISTS flip_plays (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            cost INTEGER NOT NULL,
            payout INTEGER NOT NULL,
            created_at INTEGER NOT NULL
          )
        `),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_flip_plays_user ON flip_plays(user_id, id)"
        ),
        db.prepare(`
          CREATE TABLE IF NOT EXISTS blackjack_hands (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            bet INTEGER NOT NULL,
            deck TEXT NOT NULL,
            player_cards TEXT NOT NULL,
            dealer_cards TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'active',
            payout INTEGER NOT NULL DEFAULT 0,
            settle_token TEXT,
            created_at INTEGER NOT NULL,
            finished_at INTEGER
          )
        `),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_blackjack_hands_user ON blackjack_hands(user_id, status)"
        ),
        db.prepare(`
          CREATE TABLE IF NOT EXISTS blackjack_plays (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            cost INTEGER NOT NULL,
            payout INTEGER NOT NULL,
            created_at INTEGER NOT NULL
          )
        `),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_blackjack_plays_user ON blackjack_plays(user_id, id)"
        ),
        db.prepare(`
          CREATE TABLE IF NOT EXISTS stock_market (
            symbol TEXT PRIMARY KEY,
            price INTEGER NOT NULL,
            prev_close INTEGER NOT NULL,
            tick INTEGER NOT NULL,
            day_key INTEGER NOT NULL,
            history TEXT NOT NULL,
            updated_at INTEGER NOT NULL
          )
        `),
        db.prepare(`
          CREATE TABLE IF NOT EXISTS stock_holdings (
            user_id INTEGER NOT NULL,
            symbol TEXT NOT NULL,
            shares INTEGER NOT NULL,
            cost_wons INTEGER NOT NULL,
            PRIMARY KEY (user_id, symbol)
          )
        `),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_stock_holdings_user ON stock_holdings(user_id)"
        ),
        db.prepare(`
          CREATE TABLE IF NOT EXISTS stock_trades (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            symbol TEXT NOT NULL,
            side TEXT NOT NULL,
            shares INTEGER NOT NULL,
            price INTEGER NOT NULL,
            total_wons INTEGER NOT NULL,
            profit_wons INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL
          )
        `),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_stock_trades_user ON stock_trades(user_id, id)"
        ),
      ]);

      // Older copies of the chat database do not have these two columns yet.
      const info = await db.prepare("PRAGMA table_info(messages)").all();
      const columns = new Set(
        (Array.isArray(info.results) ? info.results : []).map((row) =>
          String(row.name)
        )
      );
      const additions = [
        ["kind", "TEXT NOT NULL DEFAULT 'text'"],
        ["amount", "INTEGER"],
      ];
      for (const [name, ddl] of additions) {
        if (!columns.has(name)) {
          try {
            await db
              .prepare(`ALTER TABLE messages ADD COLUMN ${name} ${ddl}`)
              .run();
          } catch (error) {
            // A parallel request may have added the column first.
          }
        }
      }

      const check = await db.prepare("PRAGMA table_info(messages)").all();
      const finalColumns = new Set(
        (Array.isArray(check.results) ? check.results : []).map((row) =>
          String(row.name)
        )
      );
      if (!finalColumns.has("kind") || !finalColumns.has("amount")) {
        throw new Error("The messages table is missing required columns.");
      }
    })().catch((error) => {
      schemaReady.delete(db);
      throw error;
    });
    schemaReady.set(db, pending);
  }
  return pending;
}

/* ---------- Small helpers ---------- */

function bytesToHex(bytes) {
  let out = "";
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
}

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function randomHex(byteCount) {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return bytesToHex(new Uint8Array(digest));
}

async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: hexToBytes(saltHex),
      iterations: PBKDF2_ITERATIONS,
    },
    key,
    256
  );
  return bytesToHex(new Uint8Array(bits));
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  if (left.length !== right.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left[i] ^ right[i];
  }
  return diff === 0;
}

function sitePassword(env) {
  return typeof env.SITE_PASSWORD === "string" && env.SITE_PASSWORD.length > 0
    ? env.SITE_PASSWORD
    : SITE_PASSWORD_FALLBACK;
}

function gateOk(payload, env) {
  return (
    typeof payload.gate === "string" &&
    constantTimeEqual(payload.gate, sitePassword(env))
  );
}

function usernameProblem(username) {
  const length = Array.from(username).length;
  if (length < 2 || length > 20) {
    return "Choose a username with 2 to 20 characters.";
  }
  if (!USERNAME_RE.test(username)) {
    return "Start with a letter or number. Then use letters, numbers, _ . - only.";
  }
  if (RESERVED_USERNAMES.has(username.toLowerCase())) {
    return "That username is reserved. Pick another one.";
  }
  return "";
}

function passwordProblem(password) {
  const length = Array.from(password).length;
  if (length < 6) {
    return "Passwords need at least 6 characters.";
  }
  if (length > 72) {
    return "Passwords can have at most 72 characters.";
  }
  return "";
}

function cleanBody(value) {
  return value
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u2028\u2029]/g, "\n")
    .replace(/\t/g, "  ")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ ]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function readJson(request) {
  const declaredBytes = Number(request.headers.get("content-length") || 0);
  if (declaredBytes > MAX_REQUEST_BYTES) {
    return { error: fail(413, "That request is too large.") };
  }

  const raw = await request.text();
  if (raw.length > MAX_REQUEST_BYTES) {
    return { error: fail(413, "That request is too large.") };
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch (error) {
    return { error: fail(400, "Send a JSON body.") };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { error: fail(400, "Send a JSON object.") };
  }
  return { payload };
}

async function readOptionalJson(request) {
  const raw = await request.text();
  if (!raw.trim()) {
    return { payload: {} };
  }
  if (raw.length > MAX_REQUEST_BYTES) {
    return { error: fail(413, "That request is too large.") };
  }
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch (error) {
    return { error: fail(400, "Send a JSON body.") };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { error: fail(400, "Send a JSON object.") };
  }
  return { payload };
}

async function hashIp(request) {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip =
    request.headers.get("cf-connecting-ip") ||
    (forwarded ? forwarded.split(",")[0].trim() : "") ||
    "local";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(`515:${ip}`)
  );
  return Array.from(new Uint8Array(digest).slice(0, 16), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

/* ---------- Owner, wons and command helpers ---------- */

function ownerNameSet(env) {
  const configured =
    typeof env.OWNER_USERNAMES === "string" ? env.OWNER_USERNAMES : "";
  const names = configured.trim()
    ? configured.split(",")
    : OWNER_NAMES_FALLBACK;
  return new Set(
    names
      .map((name) =>
        String(name).normalize("NFC").trim().replace(/^@/, "").toLowerCase()
      )
      .filter(Boolean)
  );
}

function isOwnerUser(username, env) {
  return ownerNameSet(env).has(
    String(username).normalize("NFC").trim().toLowerCase()
  );
}

function publicUser(username, balance, env) {
  return {
    username,
    balance,
    isOwner: isOwnerUser(username, env),
  };
}

function formatWonText(value) {
  const number = Number(value);
  const amount = Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
  return `₩${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

function parseWonAmount(raw, options = {}) {
  if (typeof raw !== "string") {
    return null;
  }
  const compact = raw.replace(/,/g, "");
  if (!/^\d{1,12}$/.test(compact)) {
    return null;
  }
  const amount = Number(compact);
  if (!Number.isSafeInteger(amount) || amount > MAX_WONS_AMOUNT) {
    return null;
  }
  if (amount === 0 && !options.allowZero) {
    return null;
  }
  return amount;
}

async function findUserByUsername(env, rawName) {
  const name = String(rawName || "")
    .normalize("NFC")
    .trim()
    .replace(/^@/, "");
  if (!name) {
    return null;
  }
  const row = await env.DB.prepare(
    "SELECT id, username, balance FROM users WHERE username_key = ?"
  )
    .bind(name.toLowerCase())
    .first();
  if (!row) {
    return null;
  }
  return {
    id: Number(row.id),
    username: String(row.username),
    balance: Number(row.balance),
  };
}

function helpText(isOwner) {
  const lines = [
    "COMMANDS",
    "/flex — show your real wons in chat.",
    "/gift username amount — give wons to another player (example: /gift arjun 500).",
    "/help — show this list.",
  ];
  if (isOwner) {
    lines.push(
      "",
      "OWNER COMMANDS",
      "These are private. Only you see the reply. They do not show in chat.",
      "/give username amount — add wons. Use your own name to add to yourself.",
      "/set username amount — set a player's wons to an exact amount.",
      "/take username amount — remove wons from a player.",
      "/reset username — set a player back to ₩10,000.",
      "/users — list all accounts and their wons."
    );
  }
  return lines.join("\n");
}

/* ---------- Accounts and sessions ---------- */

function bearerToken(request) {
  const header = request.headers.get("authorization") || "";
  const match = /^Bearer\s+([a-f0-9]{64})$/i.exec(header.trim());
  return match ? match[1].toLowerCase() : "";
}

async function createSession(env, userId, now) {
  const token = randomHex(32);
  const tokenHash = await sha256Hex(token);
  await env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?")
    .bind(now)
    .run();
  await env.DB.prepare(
    "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
  )
    .bind(tokenHash, userId, now, now + SESSION_TTL_MS)
    .run();
  return token;
}

async function getSessionUser(request, env) {
  const token = bearerToken(request);
  if (!token) {
    return null;
  }
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    "SELECT u.id, u.username, u.balance, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?"
  )
    .bind(tokenHash)
    .first();
  if (!row) {
    return null;
  }
  if (Number(row.expires_at) <= Date.now()) {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
      .bind(tokenHash)
      .run();
    return null;
  }
  return {
    id: Number(row.id),
    username: String(row.username),
    balance: Number(row.balance),
    tokenHash,
  };
}

async function getRecentOpens(env, userId) {
  const result = await env.DB.prepare(
    "SELECT id, cost, payout, created_at FROM pack_opens WHERE user_id = ? ORDER BY id DESC LIMIT 10"
  )
    .bind(userId)
    .all();
  return (Array.isArray(result.results) ? result.results : []).map((row) => ({
    id: Number(row.id),
    cost: Number(row.cost),
    payout: Number(row.payout),
    createdAt: Number(row.created_at),
  }));
}

/* ---------- Gate and auth handlers ---------- */

async function handleGate(request, env) {
  if (request.method !== "POST") {
    return fail(405, "Method not allowed.", { allow: "POST, OPTIONS" });
  }
  const { payload, error } = await readJson(request);
  if (error) {
    return error;
  }
  const password = typeof payload.password === "string" ? payload.password : "";
  if (!password || !constantTimeEqual(password, sitePassword(env))) {
    return fail(403, "Wrong password.");
  }
  return json({ ok: true });
}

async function handleRegister(request, env) {
  if (request.method !== "POST") {
    return fail(405, "Method not allowed.", { allow: "POST, OPTIONS" });
  }
  const { payload, error } = await readJson(request);
  if (error) {
    return error;
  }
  if (!gateOk(payload, env)) {
    return fail(403, "Enter the site password first.");
  }

  const username =
    typeof payload.username === "string"
      ? payload.username.normalize("NFC").trim()
      : "";
  const nameProblem = usernameProblem(username);
  if (nameProblem) {
    return fail(400, nameProblem);
  }

  const password = typeof payload.password === "string" ? payload.password : "";
  const passwordError = passwordProblem(password);
  if (passwordError) {
    return fail(400, passwordError);
  }

  const usernameKey = username.toLowerCase();
  const existing = await env.DB.prepare(
    "SELECT 1 AS found FROM users WHERE username_key = ?"
  )
    .bind(usernameKey)
    .first();
  if (existing) {
    return fail(409, "That username is taken. Pick another one.");
  }

  const salt = randomHex(16);
  const hash = await hashPassword(password, salt);
  const now = Date.now();

  let userId = 0;
  try {
    const result = await env.DB.prepare(
      "INSERT INTO users (username, username_key, password_hash, password_salt, balance, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    )
      .bind(
        username,
        usernameKey,
        hash,
        salt,
        STARTING_BALANCE,
        now
      )
      .run();
    userId = Number(result && result.meta && result.meta.last_row_id);
  } catch (insertError) {
    if (/unique/i.test(String(insertError && insertError.message))) {
      return fail(409, "That username is taken. Pick another one.");
    }
    throw insertError;
  }

  if (!Number.isInteger(userId) || userId < 1) {
    throw new Error("The user insert did not return a row id.");
  }

  const token = await createSession(env, userId, now);
  return json(
    {
      token,
      user: publicUser(username, STARTING_BALANCE, env),
      recentOpens: [],
    },
    { status: 201 }
  );
}

async function handleLogin(request, env) {
  if (request.method !== "POST") {
    return fail(405, "Method not allowed.", { allow: "POST, OPTIONS" });
  }
  const { payload, error } = await readJson(request);
  if (error) {
    return error;
  }
  if (!gateOk(payload, env)) {
    return fail(403, "Enter the site password first.");
  }

  const username =
    typeof payload.username === "string"
      ? payload.username.normalize("NFC").trim()
      : "";
  const password = typeof payload.password === "string" ? payload.password : "";
  if (!username || !password) {
    return fail(400, "Enter your username and password.");
  }

  const row = await env.DB.prepare(
    "SELECT id, username, password_hash, password_salt, balance FROM users WHERE username_key = ?"
  )
    .bind(username.toLowerCase())
    .first();
  if (!row) {
    return fail(401, "Wrong username or password.");
  }

  const hash = await hashPassword(password, String(row.password_salt));
  if (!constantTimeEqual(hash, String(row.password_hash))) {
    return fail(401, "Wrong username or password.");
  }

  const user = {
    id: Number(row.id),
    username: String(row.username),
    balance: Number(row.balance),
  };
  const now = Date.now();
  const token = await createSession(env, user.id, now);
  const recentOpens = await getRecentOpens(env, user.id);
  return json({
    token,
    user: publicUser(user.username, user.balance, env),
    recentOpens,
  });
}

async function handleLogout(request, env) {
  if (request.method !== "POST") {
    return fail(405, "Method not allowed.", { allow: "POST, OPTIONS" });
  }
  const token = bearerToken(request);
  if (token) {
    const tokenHash = await sha256Hex(token);
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
      .bind(tokenHash)
      .run();
  }
  return json({ ok: true });
}

async function handleMe(request, env) {
  if (request.method !== "GET") {
    return fail(405, "Method not allowed.", { allow: "GET, OPTIONS" });
  }
  const user = await getSessionUser(request, env);
  if (!user) {
    return fail(401, "Log in to continue.");
  }
  const recentOpens = await getRecentOpens(env, user.id);
  return json({
    user: publicUser(user.username, user.balance, env),
    recentOpens,
  });
}

/* ---------- Packs ---------- */

function secureRoll() {
  const range = 10000;
  const limit = Math.floor(0x100000000 / range) * range;
  const buffer = new Uint32Array(1);
  let value = 0;
  do {
    crypto.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= limit);
  return value % range;
}

function pickPayout(pack) {
  const roll = secureRoll();
  let total = 0;
  for (const tier of pack.tiers) {
    total += tier.chance;
    if (roll < total) {
      return tier.payout;
    }
  }
  return 0;
}

function flipChancePercent(amount) {
  let steps = 0;
  let threshold = FLIP_START_AMOUNT;
  while (amount >= threshold) {
    steps += 1;
    threshold *= 10;
  }
  return Math.max(FLIP_MIN_CHANCE, FLIP_BASE_CHANCE - FLIP_DROP_PER_STEP * steps);
}

async function handleGambleFlip(request, env) {
  if (request.method !== "POST") {
    return fail(405, "Method not allowed.", { allow: "POST, OPTIONS" });
  }
  const user = await getSessionUser(request, env);
  if (!user) {
    return fail(401, "Log in to continue.");
  }

  const { payload, error } = await readJson(request);
  if (error) {
    return error;
  }

  const amountInput =
    typeof payload.amount === "number" ? String(payload.amount) : payload.amount;
  const amount = parseWonAmount(amountInput);
  if (amount === null) {
    return fail(400, "Use a whole number of wons above 0, like 100.");
  }

  const side =
    typeof payload.side === "string"
      ? payload.side.trim().toLowerCase()
      : "";
  if (side !== "heads" && side !== "tails") {
    return fail(400, "Pick heads or tails.");
  }

  if (user.balance < amount) {
    return fail(400, `Not enough wons. You have ${formatWonText(user.balance)}.`);
  }

  const chance = flipChancePercent(amount);
  const win = secureRoll() < chance * 100;
  const landed = win ? side : side === "heads" ? "tails" : "heads";
  const payout = win ? amount * 2 : 0;
  const change = win ? amount : -amount;

  const result = await env.DB.prepare(
    "UPDATE users SET balance = balance + ? WHERE id = ? AND balance >= ? RETURNING balance"
  )
    .bind(change, user.id, amount)
    .all();
  const row = result && Array.isArray(result.results) ? result.results[0] : null;
  if (!row) {
    return fail(400, `Not enough wons. You have ${formatWonText(user.balance)}.`);
  }

  try {
    await env.DB.prepare(
      "INSERT INTO flip_plays (user_id, cost, payout, created_at) VALUES (?, ?, ?, ?)"
    )
      .bind(user.id, amount, payout, Date.now())
      .run();
  } catch (insertError) {
    console.error("515 flip history insert failed", insertError);
  }

  return json({
    win,
    side,
    landed,
    amount,
    payout,
    balance: Number(row.balance),
  });
}

/* ---------- Blackjack ---------- */

const BLACKJACK_SUITS = ["S", "H", "D", "C"];
const BLACKJACK_RANKS = [
  "A",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
];

function secureRandomInt(max) {
  if (!Number.isInteger(max) || max < 1) {
    throw new Error("Bad random range.");
  }
  const limit = Math.floor(0x100000000 / max) * max;
  const buffer = new Uint32Array(1);
  let value = 0;
  do {
    crypto.getRandomValues(buffer);
    value = buffer[0];
  } while (value >= limit);
  return value % max;
}

function shuffledBlackjackDeck() {
  const deck = [];
  for (const suit of BLACKJACK_SUITS) {
    for (const rank of BLACKJACK_RANKS) {
      deck.push(rank + suit);
    }
  }
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = secureRandomInt(i + 1);
    const swap = deck[i];
    deck[i] = deck[j];
    deck[j] = swap;
  }
  return deck;
}

function blackjackCardValue(card) {
  const rank = String(card).slice(0, -1);
  if (rank === "A") {
    return 11;
  }
  if (rank === "J" || rank === "Q" || rank === "K") {
    return 10;
  }
  const number = Number(rank);
  return Number.isInteger(number) && number >= 2 && number <= 10 ? number : 0;
}

function blackjackHandValue(cards) {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    total += blackjackCardValue(card);
    if (String(card).slice(0, -1) === "A") {
      aces += 1;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

function readStoredCards(raw) {
  const value = JSON.parse(String(raw));
  if (
    !Array.isArray(value) ||
    value.some((card) => typeof card !== "string")
  ) {
    throw new Error("Stored blackjack cards are invalid.");
  }
  return value;
}

function blackjackHandFromRow(row) {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    bet: Number(row.bet),
    deck: readStoredCards(row.deck),
    playerCards: readStoredCards(row.player_cards),
    dealerCards: readStoredCards(row.dealer_cards),
    status: String(row.status),
    payout: Number(row.payout),
    createdAt: Number(row.created_at),
    finishedAt:
      row.finished_at === null || row.finished_at === undefined
        ? null
        : Number(row.finished_at),
  };
}

function publicBlackjackHand(hand) {
  const active = hand.status === "active";
  return {
    id: hand.id,
    bet: hand.bet,
    status: hand.status,
    playerCards: hand.playerCards,
    dealerCards: active ? hand.dealerCards.slice(0, 1) : hand.dealerCards,
    dealerHidden: active,
    playerTotal: blackjackHandValue(hand.playerCards),
    dealerTotal: active ? null : blackjackHandValue(hand.dealerCards),
    payout: active ? 0 : hand.payout,
    createdAt: hand.createdAt,
  };
}

function blackjackHandId(value) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return value;
  }
  if (typeof value === "string" && /^\d{1,15}$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return 0;
}

function drawDealerCards(dealerCards, deck) {
  const cards = dealerCards.slice();
  while (blackjackHandValue(cards) < 17) {
    const card = deck.pop();
    if (!card) {
      break;
    }
    cards.push(card);
  }
  return cards;
}

function blackjackOutcome(playerTotal, dealerTotal, bet) {
  if (playerTotal > 21) {
    return { status: "bust", payout: 0 };
  }
  if (dealerTotal > 21 || playerTotal > dealerTotal) {
    return { status: "win", payout: bet * 2 };
  }
  if (playerTotal < dealerTotal) {
    return { status: "lose", payout: 0 };
  }
  return { status: "push", payout: bet };
}

async function findActiveBlackjackRow(env, userId) {
  return env.DB.prepare(
    "SELECT * FROM blackjack_hands WHERE user_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1"
  )
    .bind(userId)
    .first();
}

async function recordBlackjackPlay(env, userId, cost, payout, createdAt) {
  try {
    await env.DB.prepare(
      "INSERT INTO blackjack_plays (user_id, cost, payout, created_at) VALUES (?, ?, ?, ?)"
    )
      .bind(userId, cost, payout, createdAt)
      .run();
  } catch (insertError) {
    console.error("515 blackjack history insert failed", insertError);
  }
}

async function settleBlackjackHand(env, userId, oldHand, next) {
  const finishedAt = Date.now();
  const token = randomHex(8);
  const oldDeck = JSON.stringify(oldHand.deck);
  const oldPlayer = JSON.stringify(oldHand.playerCards);
  const newDeck = JSON.stringify(next.deck);
  const newPlayer = JSON.stringify(next.playerCards);
  const newDealer = JSON.stringify(next.dealerCards);

  const [updateResult] = await env.DB.batch([
    env.DB.prepare(
      "UPDATE blackjack_hands SET deck = ?, player_cards = ?, dealer_cards = ?, status = ?, payout = ?, settle_token = ?, finished_at = ? WHERE id = ? AND user_id = ? AND status = 'active' AND deck = ? AND player_cards = ?"
    ).bind(
      newDeck,
      newPlayer,
      newDealer,
      next.status,
      next.payout,
      token,
      finishedAt,
      oldHand.id,
      userId,
      oldDeck,
      oldPlayer
    ),
    env.DB.prepare(
      "UPDATE users SET balance = balance + ? WHERE id = ? AND EXISTS (SELECT 1 FROM blackjack_hands WHERE id = ? AND settle_token = ? AND status = ?)"
    ).bind(next.payout, userId, oldHand.id, token, next.status),
  ]);

  const changed =
    Number(updateResult && updateResult.meta && updateResult.meta.changes) || 0;
  if (changed !== 1) {
    return null;
  }

  const balanceRow = await env.DB.prepare(
    "SELECT balance FROM users WHERE id = ?"
  )
    .bind(userId)
    .first();
  if (!balanceRow || !Number.isFinite(Number(balanceRow.balance))) {
    throw new Error("The blackjack payout did not return a balance.");
  }

  await recordBlackjackPlay(
    env,
    userId,
    oldHand.bet,
    next.payout,
    finishedAt
  );

  return {
    hand: {
      ...oldHand,
      deck: next.deck,
      playerCards: next.playerCards,
      dealerCards: next.dealerCards,
      status: next.status,
      payout: next.payout,
      finishedAt,
    },
    balance: Number(balanceRow.balance),
  };
}

async function handleBlackjackGet(request, env) {
  if (request.method !== "GET") {
    return fail(405, "Method not allowed.", { allow: "GET, OPTIONS" });
  }
  const user = await getSessionUser(request, env);
  if (!user) {
    return fail(401, "Log in to continue.");
  }
  const activeRow = await findActiveBlackjackRow(env, user.id);
  return json({
    hand: activeRow
      ? publicBlackjackHand(blackjackHandFromRow(activeRow))
      : null,
    balance: user.balance,
  });
}

async function handleBlackjackStart(request, env) {
  if (request.method !== "POST") {
    return fail(405, "Method not allowed.", { allow: "POST, OPTIONS" });
  }
  const user = await getSessionUser(request, env);
  if (!user) {
    return fail(401, "Log in to continue.");
  }

  const { payload, error } = await readJson(request);
  if (error) {
    return error;
  }

  const activeRow = await findActiveBlackjackRow(env, user.id);
  if (activeRow) {
    return json({
      hand: publicBlackjackHand(blackjackHandFromRow(activeRow)),
      balance: user.balance,
    });
  }

  const betInput =
    typeof payload.bet === "number" ? String(payload.bet) : payload.bet;
  const bet = parseWonAmount(betInput);
  if (bet === null) {
    return fail(400, "Use a whole number of wons above 0, like 100.");
  }
  if (user.balance < bet) {
    return fail(
      400,
      `Not enough wons. You have ${formatWonText(user.balance)}.`
    );
  }

  const debit = await env.DB.prepare(
    "UPDATE users SET balance = balance - ? WHERE id = ? AND balance >= ? RETURNING balance"
  )
    .bind(bet, user.id, bet)
    .all();
  const debitRow =
    debit && Array.isArray(debit.results) ? debit.results[0] : null;
  if (!debitRow) {
    return fail(
      400,
      `Not enough wons. You have ${formatWonText(user.balance)}.`
    );
  }
  let balance = Number(debitRow.balance);

  const deck = shuffledBlackjackDeck();
  const firstPlayer = deck.pop();
  const firstDealer = deck.pop();
  const secondPlayer = deck.pop();
  const secondDealer = deck.pop();
  const playerCards = [firstPlayer, secondPlayer];
  const dealerCards = [firstDealer, secondDealer];
  const playerBlackjack = blackjackHandValue(playerCards) === 21;
  const dealerBlackjack = blackjackHandValue(dealerCards) === 21;

  const now = Date.now();
  let status = "active";
  let payout = 0;
  let finishedAt = null;
  if (playerBlackjack || dealerBlackjack) {
    finishedAt = now;
    if (playerBlackjack && dealerBlackjack) {
      status = "push";
      payout = bet;
    } else if (playerBlackjack) {
      status = "player_blackjack";
      payout = bet + Math.floor((bet * 3) / 2);
    } else {
      status = "dealer_blackjack";
      payout = 0;
    }
  }
  const settleToken = finishedAt ? randomHex(8) : null;

  let inserted;
  try {
    inserted = await env.DB.prepare(
      "INSERT INTO blackjack_hands (user_id, bet, deck, player_cards, dealer_cards, status, payout, settle_token, created_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
      .bind(
        user.id,
        bet,
        JSON.stringify(deck),
        JSON.stringify(playerCards),
        JSON.stringify(dealerCards),
        status,
        payout,
        settleToken,
        now,
        finishedAt
      )
      .run();
  } catch (insertError) {
    await env.DB.prepare("UPDATE users SET balance = balance + ? WHERE id = ?")
      .bind(bet, user.id)
      .run()
      .catch(() => {});
    throw insertError;
  }

  const id = Number(inserted && inserted.meta && inserted.meta.last_row_id);
  if (!Number.isInteger(id) || id < 1) {
    await env.DB.prepare("UPDATE users SET balance = balance + ? WHERE id = ?")
      .bind(bet, user.id)
      .run()
      .catch(() => {});
    throw new Error("The blackjack hand insert did not return a row id.");
  }

  const hand = {
    id,
    userId: user.id,
    bet,
    deck,
    playerCards,
    dealerCards,
    status,
    payout,
    createdAt: now,
    finishedAt,
  };

  if (status !== "active") {
    const credit = await env.DB.prepare(
      "UPDATE users SET balance = balance + ? WHERE id = ? AND EXISTS (SELECT 1 FROM blackjack_hands WHERE id = ? AND settle_token = ? AND status = ?) RETURNING balance"
    )
      .bind(payout, user.id, id, settleToken, status)
      .all();
    const creditRow =
      credit && Array.isArray(credit.results) ? credit.results[0] : null;
    if (!creditRow) {
      throw new Error("The blackjack payout did not return a balance.");
    }
    balance = Number(creditRow.balance);
    await recordBlackjackPlay(env, user.id, bet, payout, now);
  }

  return json({ hand: publicBlackjackHand(hand), balance });
}

async function handleBlackjackHit(request, env) {
  if (request.method !== "POST") {
    return fail(405, "Method not allowed.", { allow: "POST, OPTIONS" });
  }
  const user = await getSessionUser(request, env);
  if (!user) {
    return fail(401, "Log in to continue.");
  }

  const { payload, error } = await readJson(request);
  if (error) {
    return error;
  }
  const handId = blackjackHandId(payload.handId);
  if (!handId) {
    return fail(400, "Send a valid blackjack hand.");
  }

  const row = await env.DB.prepare(
    "SELECT * FROM blackjack_hands WHERE id = ? AND user_id = ?"
  )
    .bind(handId, user.id)
    .first();
  if (!row) {
    return fail(404, "That blackjack hand was not found.");
  }
  const hand = blackjackHandFromRow(row);
  if (hand.status !== "active") {
    return fail(409, "That blackjack hand is already over.");
  }

  const deck = hand.deck.slice();
  const card = deck.pop();
  if (!card) {
    throw new Error("The blackjack deck is empty.");
  }
  const playerCards = hand.playerCards.concat(card);
  const playerTotal = blackjackHandValue(playerCards);

  if (playerTotal > 21) {
    const settled = await settleBlackjackHand(env, user.id, hand, {
      deck,
      playerCards,
      dealerCards: hand.dealerCards,
      status: "bust",
      payout: 0,
    });
    if (!settled) {
      return fail(409, "That blackjack hand changed. Try again.");
    }
    return json({
      hand: publicBlackjackHand(settled.hand),
      balance: settled.balance,
    });
  }

  if (playerTotal === 21) {
    const dealerDeck = deck.slice();
    const dealerCards = drawDealerCards(hand.dealerCards, dealerDeck);
    const outcome = blackjackOutcome(
      playerTotal,
      blackjackHandValue(dealerCards),
      hand.bet
    );
    const settled = await settleBlackjackHand(env, user.id, hand, {
      deck: dealerDeck,
      playerCards,
      dealerCards,
      status: outcome.status,
      payout: outcome.payout,
    });
    if (!settled) {
      return fail(409, "That blackjack hand changed. Try again.");
    }
    return json({
      hand: publicBlackjackHand(settled.hand),
      balance: settled.balance,
    });
  }

  const result = await env.DB.prepare(
    "UPDATE blackjack_hands SET deck = ?, player_cards = ? WHERE id = ? AND user_id = ? AND status = 'active' AND deck = ? AND player_cards = ?"
  )
    .bind(
      JSON.stringify(deck),
      JSON.stringify(playerCards),
      hand.id,
      user.id,
      JSON.stringify(hand.deck),
      JSON.stringify(hand.playerCards)
    )
    .run();
  const changes = Number(result && result.meta && result.meta.changes) || 0;
  if (changes !== 1) {
    return fail(409, "That blackjack hand changed. Try again.");
  }

  return json({
    hand: publicBlackjackHand({ ...hand, deck, playerCards }),
    balance: user.balance,
  });
}

async function handleBlackjackStand(request, env) {
  if (request.method !== "POST") {
    return fail(405, "Method not allowed.", { allow: "POST, OPTIONS" });
  }
  const user = await getSessionUser(request, env);
  if (!user) {
    return fail(401, "Log in to continue.");
  }

  const { payload, error } = await readJson(request);
  if (error) {
    return error;
  }
  const handId = blackjackHandId(payload.handId);
  if (!handId) {
    return fail(400, "Send a valid blackjack hand.");
  }

  const row = await env.DB.prepare(
    "SELECT * FROM blackjack_hands WHERE id = ? AND user_id = ?"
  )
    .bind(handId, user.id)
    .first();
  if (!row) {
    return fail(404, "That blackjack hand was not found.");
  }
  const hand = blackjackHandFromRow(row);
  if (hand.status !== "active") {
    return fail(409, "That blackjack hand is already over.");
  }

  const deck = hand.deck.slice();
  const dealerCards = drawDealerCards(hand.dealerCards, deck);
  const playerTotal = blackjackHandValue(hand.playerCards);
  const outcome = blackjackOutcome(
    playerTotal,
    blackjackHandValue(dealerCards),
    hand.bet
  );
  const settled = await settleBlackjackHand(env, user.id, hand, {
    deck,
    playerCards: hand.playerCards,
    dealerCards,
    status: outcome.status,
    payout: outcome.payout,
  });
  if (!settled) {
    return fail(409, "That blackjack hand changed. Try again.");
  }
  return json({
    hand: publicBlackjackHand(settled.hand),
    balance: settled.balance,
  });
}

/* ---------- Stocks ---------- */

function stockTickDay(tick) {
  return Math.floor((tick * STOCK_TICK_MS) / STOCK_DAY_MS);
}

function stockRandomFn(tick, key) {
  const text = `${tick}:${key}`;
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  let seed = hash >>> 0;
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let value = seed;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function stockNormal(rand) {
  const first = Math.max(rand(), 1e-12);
  const second = rand();
  return Math.sqrt(-2 * Math.log(first)) * Math.cos(2 * Math.PI * second);
}

function stockDipEvent(def, tick) {
  if (!def.recovery) {
    return false;
  }
  const rand = stockRandomFn(tick, def.symbol);
  stockNormal(rand);
  return rand() < (def.downChance ?? 0.006);
}

function stockStep(def, price, prevClose, day, tick) {
  const tickDay = stockTickDay(tick);
  let close = prevClose;
  let nextDay = day;
  if (tickDay !== day) {
    close = price;
    nextDay = tickDay;
  }
  const marketMove = stockNormal(stockRandomFn(tick, "MARKET")) * 0.0022;
  const rand = stockRandomFn(tick, def.symbol);
  const ownMove = stockNormal(rand) * def.vol;
  const newsRoll = rand();
  const downChance = def.downChance ?? 0.006;
  const upChance = def.upChance ?? 0.006;
  const downMin = def.downMin ?? 0.018;
  const downSpan = def.downSpan ?? 0.05;
  const upMin = def.upMin ?? 0.018;
  const upSpan = def.upSpan ?? 0.05;
  let newsMove = 0;
  if (newsRoll < downChance) {
    newsMove = -(downMin + rand() * downSpan);
  } else if (newsRoll > 1 - upChance) {
    newsMove = upMin + rand() * upSpan;
  }
  const bounce =
    def.recovery && stockDipEvent(def, tick - 1) ? def.recovery : 0;
  const reversionStrength = def.reversion ?? 0.0012;
  const reversion = -reversionStrength * Math.log(price / def.anchor);
  let drift = def.drift;
  if (def.trendDecay) {
    const stretch = Math.max(0, Math.log(price / def.anchor));
    drift = drift / (1 + def.trendDecay * stretch * stretch);
  }
  const move = Math.max(
    -0.2,
    Math.min(
      0.2,
      drift + def.beta * marketMove + ownMove + newsMove + bounce + reversion
    )
  );
  const next = Math.max(1, Math.round(price * Math.exp(move)));
  return { price: next, prevClose: close, day: nextDay };
}

function parseStockHistory(raw) {
  try {
    const value = JSON.parse(String(raw));
    if (!Array.isArray(value)) {
      return [];
    }
    return value
      .map((item) => Number(item))
      .filter((item) => Number.isInteger(item) && item >= 1)
      .slice(-STOCK_HISTORY_LENGTH);
  } catch (error) {
    return [];
  }
}

async function loadStockRows(env) {
  const result = await env.DB.prepare(
    "SELECT symbol, price, prev_close, tick, day_key, history, updated_at FROM stock_market"
  ).all();
  return Array.isArray(result.results) ? result.results : [];
}

async function ensureStockMarketRows(env, now, targetTick) {
  let rows = await loadStockRows(env);
  const existing = new Set(rows.map((row) => String(row.symbol)));
  let added = false;
  for (const def of STOCK_DEFS) {
    if (existing.has(def.symbol)) {
      continue;
    }
    const startTick = targetTick - STOCK_SEED_TICKS;
    let price = def.start;
    let prevClose = def.start;
    let day = stockTickDay(startTick);
    const history = [price];
    for (let tick = startTick + 1; tick <= targetTick; tick += 1) {
      const step = stockStep(def, price, prevClose, day, tick);
      price = step.price;
      prevClose = step.prevClose;
      day = step.day;
      history.push(price);
      if (history.length > STOCK_HISTORY_LENGTH) {
        history.shift();
      }
    }
    await env.DB.prepare(
      "INSERT OR IGNORE INTO stock_market (symbol, price, prev_close, tick, day_key, history, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    )
      .bind(
        def.symbol,
        price,
        prevClose,
        targetTick,
        day,
        JSON.stringify(history),
        now
      )
      .run();
    added = true;
  }
  if (added) {
    rows = await loadStockRows(env);
  }
  return rows;
}

async function advanceStockMarket(env, now) {
  const targetTick = Math.floor(now / STOCK_TICK_MS);
  let rows = await ensureStockMarketRows(env, now, targetTick);
  let attempted = false;
  for (const row of rows) {
    const def = STOCK_BY_SYMBOL.get(String(row.symbol));
    if (!def) {
      continue;
    }
    const rowTick = Number(row.tick) || 0;
    if (rowTick >= targetTick) {
      continue;
    }
    attempted = true;
    const fromTick = Math.max(rowTick, targetTick - STOCK_MAX_CATCHUP_TICKS);
    let price = Math.max(1, Number(row.price) || def.start);
    let prevClose = Math.max(1, Number(row.prev_close) || price);
    let day = Number(row.day_key);
    if (!Number.isFinite(day)) {
      day = stockTickDay(fromTick);
    }
    let history = parseStockHistory(row.history);
    if (!history.length) {
      history = [price];
    }
    for (let tick = fromTick + 1; tick <= targetTick; tick += 1) {
      const step = stockStep(def, price, prevClose, day, tick);
      price = step.price;
      prevClose = step.prevClose;
      day = step.day;
      history.push(price);
      if (history.length > STOCK_HISTORY_LENGTH) {
        history.shift();
      }
    }
    await env.DB.prepare(
      "UPDATE stock_market SET price = ?, prev_close = ?, tick = ?, day_key = ?, history = ?, updated_at = ? WHERE symbol = ? AND tick = ?"
    )
      .bind(
        price,
        prevClose,
        targetTick,
        day,
        JSON.stringify(history),
        now,
        def.symbol,
        rowTick
      )
      .run();
  }
  if (attempted) {
    rows = await loadStockRows(env);
  }
  const state = new Map();
  for (const row of rows) {
    const def = STOCK_BY_SYMBOL.get(String(row.symbol));
    if (def) {
      state.set(def.symbol, { def, row });
    }
  }
  return state;
}

function publicStock(def, row) {
  const price = Math.max(1, Number(row.price) || def.start);
  const prevClose = Math.max(1, Number(row.prev_close) || price);
  const history = parseStockHistory(row.history);
  if (!history.length) {
    history.push(price);
  } else if (history[history.length - 1] !== price) {
    history.push(price);
    if (history.length > STOCK_HISTORY_LENGTH) {
      history.shift();
    }
  }
  const change = price - prevClose;
  const changePercent = Math.round((change / prevClose) * 10000) / 100;
  return {
    symbol: def.symbol,
    ticker: def.symbol,
    name: def.name,
    blurb: def.blurb,
    price,
    prevClose,
    change,
    changePercent,
    history,
    high: Math.max(price, ...history),
    low: Math.min(price, ...history),
    updatedAt: Number(row.updated_at),
  };
}

async function getStockMarket(env, now) {
  const state = await advanceStockMarket(env, now);
  return STOCK_DEFS.map((def) => {
    const entry = state.get(def.symbol);
    if (!entry) {
      throw new Error(`Missing stock market row for ${def.symbol}.`);
    }
    return publicStock(entry.def, entry.row);
  });
}

function stockTradeFromRow(row, nameBySymbol) {
  const symbol = String(row.symbol);
  return {
    id: Number(row.id),
    symbol,
    name: nameBySymbol.get(symbol) || symbol,
    side: row.side === "sell" ? "sell" : "buy",
    shares: Number(row.shares),
    price: Number(row.price),
    total: Number(row.total_wons),
    profit: Number(row.profit_wons) || 0,
    createdAt: Number(row.created_at),
  };
}

async function buildStockSnapshot(env, userId, now, trade = null) {
  const stocks = await getStockMarket(env, now);
  const stockBySymbol = new Map(stocks.map((stock) => [stock.symbol, stock]));
  const nameBySymbol = new Map(
    stocks.map((stock) => [stock.symbol, stock.name])
  );
  const [balanceResult, holdingsResult, tradesResult] = await env.DB.batch([
    env.DB.prepare("SELECT balance FROM users WHERE id = ?").bind(userId),
    env.DB.prepare(
      "SELECT symbol, shares, cost_wons FROM stock_holdings WHERE user_id = ? AND shares > 0 ORDER BY symbol"
    ).bind(userId),
    env.DB.prepare(
      "SELECT id, symbol, side, shares, price, total_wons, profit_wons, created_at FROM stock_trades WHERE user_id = ? ORDER BY id DESC LIMIT 10"
    ).bind(userId),
  ]);
  const balanceRow =
    balanceResult && Array.isArray(balanceResult.results)
      ? balanceResult.results[0]
      : null;
  if (!balanceRow || !Number.isFinite(Number(balanceRow.balance))) {
    throw new Error("Could not read the account balance for stocks.");
  }
  const balance = Math.max(0, Math.round(Number(balanceRow.balance)));

  const holdingRows =
    holdingsResult && Array.isArray(holdingsResult.results)
      ? holdingsResult.results
      : [];
  const holdings = [];
  for (const row of holdingRows) {
    const symbol = String(row.symbol);
    const stock = stockBySymbol.get(symbol);
    const shares = Number(row.shares);
    const costWons = Math.max(0, Math.round(Number(row.cost_wons) || 0));
    if (!stock || !Number.isInteger(shares) || shares < 1) {
      continue;
    }
    const valueWons = shares * stock.price;
    if (!Number.isSafeInteger(valueWons)) {
      continue;
    }
    const profitWons = valueWons - costWons;
    holdings.push({
      symbol,
      ticker: stock.ticker,
      name: stock.name,
      shares,
      avgCost: Math.round(costWons / shares),
      costWons,
      valueWons,
      profitWons,
      profitPercent:
        costWons > 0
          ? Math.round((profitWons / costWons) * 10000) / 100
          : 0,
    });
  }

  const tradeRows =
    tradesResult && Array.isArray(tradesResult.results)
      ? tradesResult.results
      : [];
  const trades = tradeRows.map((row) =>
    stockTradeFromRow(row, nameBySymbol)
  );
  const holdingsValue = holdings.reduce(
    (total, holding) => total + holding.valueWons,
    0
  );
  const holdingsCost = holdings.reduce(
    (total, holding) => total + holding.costWons,
    0
  );
  const holdingsProfit = holdingsValue - holdingsCost;

  const snapshot = {
    balance,
    stocks,
    holdings,
    trades,
    totals: {
      holdingsValue,
      holdingsCost,
      holdingsProfit,
      netWorth: balance + holdingsValue,
    },
    tickMs: STOCK_TICK_MS,
    serverTime: now,
  };
  if (trade) {
    snapshot.trade = trade;
  }
  return snapshot;
}

function parseStockShares(raw) {
  let value = NaN;
  if (typeof raw === "number") {
    value = raw;
  } else if (typeof raw === "string") {
    const compact = raw.replace(/,/g, "").trim();
    if (!/^\d{1,9}$/.test(compact)) {
      return null;
    }
    value = Number(compact);
  }
  if (
    !Number.isInteger(value) ||
    value < 1 ||
    value > STOCK_MAX_SHARES_PER_TRADE
  ) {
    return null;
  }
  return value;
}

async function restoreStockHolding(env, userId, symbol, shares, costWons) {
  if (shares < 1) {
    return;
  }
  await env.DB.prepare(
    "INSERT INTO stock_holdings (user_id, symbol, shares, cost_wons) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, symbol) DO UPDATE SET shares = excluded.shares, cost_wons = excluded.cost_wons"
  )
    .bind(userId, symbol, shares, costWons)
    .run();
}

async function recordStockTrade(
  env,
  userId,
  symbol,
  side,
  shares,
  price,
  total,
  profit,
  createdAt
) {
  let id = 0;
  try {
    const inserted = await env.DB.prepare(
      "INSERT INTO stock_trades (user_id, symbol, side, shares, price, total_wons, profit_wons, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    )
      .bind(userId, symbol, side, shares, price, total, profit, createdAt)
      .run();
    id = Number(inserted && inserted.meta && inserted.meta.last_row_id) || 0;
  } catch (error) {
    console.error("515 stock trade history insert failed", error);
  }
  return id;
}

async function handleStocksGet(request, env) {
  if (request.method !== "GET") {
    return fail(405, "Method not allowed.", { allow: "GET, OPTIONS" });
  }
  const user = await getSessionUser(request, env);
  if (!user) {
    return fail(401, "Log in to continue.");
  }
  const snapshot = await buildStockSnapshot(env, user.id, Date.now());
  return json(snapshot);
}

async function handleStockTrade(request, env, side) {
  if (request.method !== "POST") {
    return fail(405, "Method not allowed.", { allow: "POST, OPTIONS" });
  }
  const user = await getSessionUser(request, env);
  if (!user) {
    return fail(401, "Log in to continue.");
  }
  const { payload, error } = await readJson(request);
  if (error) {
    return error;
  }
  const rawSymbol =
    typeof payload.symbol === "string"
      ? payload.symbol.trim().toUpperCase()
      : "";
  const def = STOCK_BY_SYMBOL.get(rawSymbol);
  if (!def) {
    return fail(400, "Pick a stock: 515, FAKR, SMSG, BAPL or CK.");
  }
  const shares = parseStockShares(payload.shares);
  if (shares === null) {
    return fail(
      400,
      "Use a whole number of shares above 0. You can trade up to 1,000,000 shares at once."
    );
  }

  const now = Date.now();
  const stocks = await getStockMarket(env, now);
  const stock = stocks.find((item) => item.symbol === def.symbol);
  if (!stock) {
    throw new Error("The stock price is not ready.");
  }
  const price = stock.price;
  const total = price * shares;
  if (!Number.isSafeInteger(total)) {
    return fail(400, "That trade is too large.");
  }

  if (side === "buy") {
    const debit = await env.DB.prepare(
      "UPDATE users SET balance = balance - ? WHERE id = ? AND balance >= ? RETURNING balance"
    )
      .bind(total, user.id, total)
      .all();
    const debitRow =
      debit && Array.isArray(debit.results) ? debit.results[0] : null;
    if (!debitRow) {
      const fresh = await env.DB.prepare(
        "SELECT balance FROM users WHERE id = ?"
      )
        .bind(user.id)
        .first();
      const balance = fresh ? Number(fresh.balance) : user.balance;
      return fail(
        400,
        `Not enough wons. ${shares} share${shares === 1 ? "" : "s"} of ${def.name} cost ${formatWonText(total)} and you have ${formatWonText(balance)}.`
      );
    }

    try {
      await env.DB.prepare(
        "INSERT INTO stock_holdings (user_id, symbol, shares, cost_wons) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, symbol) DO UPDATE SET shares = shares + excluded.shares, cost_wons = cost_wons + excluded.cost_wons"
      )
        .bind(user.id, def.symbol, shares, total)
        .run();
    } catch (insertError) {
      await env.DB.prepare(
        "UPDATE users SET balance = balance + ? WHERE id = ?"
      )
        .bind(total, user.id)
        .run()
        .catch(() => {});
      throw insertError;
    }

    const tradeId = await recordStockTrade(
      env,
      user.id,
      def.symbol,
      "buy",
      shares,
      price,
      total,
      0,
      now
    );
    const snapshot = await buildStockSnapshot(env, user.id, now, {
      id: tradeId,
      symbol: def.symbol,
      name: def.name,
      side: "buy",
      shares,
      price,
      total,
      profit: 0,
      createdAt: now,
    });
    return json(snapshot);
  }

  const holding = await env.DB.prepare(
    "SELECT shares, cost_wons FROM stock_holdings WHERE user_id = ? AND symbol = ?"
  )
    .bind(user.id, def.symbol)
    .first();
  const owned = holding ? Number(holding.shares) || 0 : 0;
  if (!holding || owned < shares) {
    if (owned < 1) {
      return fail(400, `You do not own any shares of ${def.name}.`);
    }
    return fail(
      400,
      `You only own ${owned} share${owned === 1 ? "" : "s"} of ${def.name}.`
    );
  }
  const costWons = Math.max(0, Math.round(Number(holding.cost_wons) || 0));
  const releasedCost =
    shares === owned ? costWons : Math.round((costWons * shares) / owned);
  const safeReleasedCost = Math.min(costWons, Math.max(0, releasedCost));
  const nextShares = owned - shares;
  const nextCost = costWons - safeReleasedCost;

  let updated;
  if (nextShares === 0) {
    updated = await env.DB.prepare(
      "DELETE FROM stock_holdings WHERE user_id = ? AND symbol = ? AND shares = ? AND cost_wons = ?"
    )
      .bind(user.id, def.symbol, owned, costWons)
      .run();
  } else {
    updated = await env.DB.prepare(
      "UPDATE stock_holdings SET shares = ?, cost_wons = ? WHERE user_id = ? AND symbol = ? AND shares = ? AND cost_wons = ?"
    )
      .bind(nextShares, nextCost, user.id, def.symbol, owned, costWons)
      .run();
  }
  const changed =
    Number(updated && updated.meta && updated.meta.changes) || 0;
  if (changed !== 1) {
    return fail(409, "Your shares changed. Try again.");
  }

  let credited;
  try {
    credited = await env.DB.prepare(
      "UPDATE users SET balance = balance + ? WHERE id = ?"
    )
      .bind(total, user.id)
      .run();
  } catch (creditError) {
    await restoreStockHolding(env, user.id, def.symbol, owned, costWons).catch(
      () => {}
    );
    throw creditError;
  }
  if (Number(credited && credited.meta && credited.meta.changes) !== 1) {
    await restoreStockHolding(env, user.id, def.symbol, owned, costWons).catch(
      () => {}
    );
    throw new Error("The stock sale could not add wons to the account.");
  }

  const profit = total - safeReleasedCost;
  const tradeId = await recordStockTrade(
    env,
    user.id,
    def.symbol,
    "sell",
    shares,
    price,
    total,
    profit,
    now
  );
  const snapshot = await buildStockSnapshot(env, user.id, now, {
    id: tradeId,
    symbol: def.symbol,
    name: def.name,
    side: "sell",
    shares,
    price,
    total,
    profit,
    createdAt: now,
  });
  return json(snapshot);
}

async function handleLeaderboard(request, env) {
  if (request.method !== "GET") {
    return fail(405, "Method not allowed.", { allow: "GET, OPTIONS" });
  }
  const user = await getSessionUser(request, env);
  if (!user) {
    return fail(401, "Log in to continue.");
  }

  const result = await env.DB.prepare(
    "SELECT username, balance FROM users ORDER BY balance DESC, id ASC LIMIT 10"
  ).all();
  const rows = Array.isArray(result.results) ? result.results : [];
  const leaderboard = rows.map((row, index) => ({
    rank: index + 1,
    ...publicUser(String(row.username), Number(row.balance), env),
  }));
  return json({ leaderboard });
}

async function handleProfile(request, url, env) {
  if (request.method !== "GET") {
    return fail(405, "Method not allowed.", { allow: "GET, OPTIONS" });
  }
  const viewer = await getSessionUser(request, env);
  if (!viewer) {
    return fail(401, "Log in to continue.");
  }

  const rawName = url.searchParams.get("username") || "";
  const target = await findUserByUsername(env, rawName);
  if (!target) {
    const name = String(rawName).normalize("NFC").trim().replace(/^@/, "");
    return fail(404, `No account named "${name}".`);
  }

  const stats = await env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN payout > cost THEN payout - cost ELSE 0 END), 0) AS made,
       COALESCE(SUM(CASE WHEN payout < cost THEN cost - payout ELSE 0 END), 0) AS lost,
       COALESCE(SUM(CASE WHEN payout > cost THEN 1 ELSE 0 END), 0) AS wins,
       COALESCE(SUM(CASE WHEN payout < cost THEN 1 ELSE 0 END), 0) AS losses,
       COALESCE(SUM(CASE WHEN payout = cost THEN 1 ELSE 0 END), 0) AS evens
     FROM (
       SELECT cost, payout FROM pack_opens WHERE user_id = ?
       UNION ALL
       SELECT cost, payout FROM flip_plays WHERE user_id = ?
       UNION ALL
       SELECT cost, payout FROM blackjack_plays WHERE user_id = ?
     )`
  )
    .bind(target.id, target.id, target.id)
    .first();

  const made = Math.max(0, Math.round(Number(stats && stats.made) || 0));
  const lost = Math.max(0, Math.round(Number(stats && stats.lost) || 0));
  const wins = Math.max(0, Math.round(Number(stats && stats.wins) || 0));
  const losses = Math.max(0, Math.round(Number(stats && stats.losses) || 0));
  const evens = Math.max(0, Math.round(Number(stats && stats.evens) || 0));
  const decided = wins + losses;
  const winRate = decided > 0 ? Math.round((wins / decided) * 1000) / 10 : null;
  const lossRate = decided > 0 ? Math.round((100 - winRate) * 10) / 10 : null;

  return json({
    profile: {
      username: target.username,
      balance: target.balance,
      isOwner: isOwnerUser(target.username, env),
      made,
      lost,
      net: made - lost,
      wins,
      losses,
      evens,
      totalPlays: wins + losses + evens,
      winRate,
      lossRate,
    },
  });
}

async function handleGambleOpen(request, env) {
  if (request.method !== "POST") {
    return fail(405, "Method not allowed.", { allow: "POST, OPTIONS" });
  }
  const user = await getSessionUser(request, env);
  if (!user) {
    return fail(401, "Log in to continue.");
  }

  const { payload, error: bodyError } = await readOptionalJson(request);
  if (bodyError) {
    return bodyError;
  }

  const packKey =
    typeof payload.pack === "string" && payload.pack.trim()
      ? payload.pack.trim()
      : DEFAULT_PACK;
  const pack = PACKS[packKey];
  if (!pack) {
    return fail(400, "Pick the 515 pack or the 777 pack.");
  }

  const payout = pickPayout(pack);
  const now = Date.now();

  const debit = await env.DB.prepare(
    "UPDATE users SET balance = balance - ? + ? WHERE id = ? AND balance >= ? RETURNING balance"
  )
    .bind(pack.cost, payout, user.id, pack.cost)
    .all();
  const row = debit && Array.isArray(debit.results) ? debit.results[0] : null;
  if (!row) {
    return fail(
      400,
      `Not enough wons. A ${pack.name} costs ${formatWonText(pack.cost)}.`
    );
  }
  const balance = Number(row.balance);

  let openId = 0;
  try {
    const inserted = await env.DB.prepare(
      "INSERT INTO pack_opens (user_id, cost, payout, created_at) VALUES (?, ?, ?, ?)"
    )
      .bind(user.id, pack.cost, payout, now)
      .run();
    openId = Number(inserted && inserted.meta && inserted.meta.last_row_id) || 0;
  } catch (insertError) {
    console.error("515 pack history insert failed", insertError);
  }

  return json({
    pack: packKey,
    payout,
    cost: pack.cost,
    balance,
    open: { id: openId, cost: pack.cost, payout, createdAt: now },
  });
}

/* ---------- Chat ---------- */

function messageFromRow(row) {
  const base = {
    id: Number(row.id),
    username: String(row.username),
    body: String(row.body),
    client: String(row.client),
    createdAt: Number(row.created_at),
    kind: "text",
    amount: null,
    target: null,
  };

  const storedKind = typeof row.kind === "string" ? row.kind : "text";
  const rawAmount = row.amount;
  const storedAmount =
    rawAmount === null || rawAmount === undefined ? NaN : Number(rawAmount);
  const amountOk = Number.isInteger(storedAmount) && storedAmount >= 0;

  if (storedKind === "flex" && amountOk) {
    base.kind = "flex";
    base.amount = storedAmount;
  } else if (
    EVENT_KINDS.has(storedKind) &&
    amountOk &&
    typeof row.body === "string" &&
    row.body.length > 0
  ) {
    base.kind = storedKind;
    base.amount = storedAmount;
    base.target = String(row.body);
  }

  return base;
}

async function handleGetMessages(request, url, env) {
  const afterRaw = url.searchParams.get("after");
  let after = 0;
  if (afterRaw !== null) {
    if (!/^\d+$/.test(afterRaw)) {
      return fail(400, "The 'after' value must be a whole number.");
    }
    after = Number(afterRaw);
    if (!Number.isSafeInteger(after)) {
      return fail(400, "The 'after' value is too large.");
    }
  }

  const limitRaw = url.searchParams.get("limit");
  let limit = DEFAULT_LIMIT;
  if (limitRaw !== null) {
    if (!/^\d+$/.test(limitRaw)) {
      return fail(400, "The 'limit' value must be a whole number.");
    }
    limit = Number(limitRaw);
    if (limit < 1) {
      return fail(400, "The 'limit' value must be at least 1.");
    }
    limit = Math.min(limit, MAX_LIMIT);
  }

  // Older owner command boxes stay in the database, but they do not show in chat.
  const visibleSql =
    "kind NOT IN ('grant', 'set', 'take', 'reset')";
  const rowsStatement =
    after > 0
      ? env.DB.prepare(
          `SELECT id, username, body, client, created_at, kind, amount FROM messages WHERE id > ? AND ${visibleSql} ORDER BY id ASC LIMIT ?`
        ).bind(after, limit)
      : env.DB.prepare(
          `SELECT id, username, body, client, created_at, kind, amount FROM messages WHERE ${visibleSql} ORDER BY id DESC LIMIT ?`
        ).bind(limit);

  const [rowsResult, countResult] = await env.DB.batch([
    rowsStatement,
    env.DB.prepare(
      `SELECT COUNT(*) AS total FROM messages WHERE ${visibleSql}`
    ),
  ]);

  let rows = Array.isArray(rowsResult && rowsResult.results)
    ? rowsResult.results
    : [];
  if (after === 0) {
    rows = rows.slice().reverse();
  }

  const rawTotal = countResult && countResult.results && countResult.results[0];
  const total = Number(rawTotal && rawTotal.total);

  const messages = rows.map(messageFromRow);

  // Polling clients send their token so their wallet stays up to date after
  // gifts and owner commands. A missing or old token is still fine for reading.
  let viewer = null;
  if (bearerToken(request)) {
    const sessionUser = await getSessionUser(request, env);
    if (sessionUser) {
      viewer = publicUser(sessionUser.username, sessionUser.balance, env);
    }
  }

  return json({
    messages,
    total: Number.isFinite(total) ? total : messages.length,
    viewer,
  });
}

async function handlePostMessage(request, env) {
  const user = await getSessionUser(request, env);
  if (!user) {
    return fail(401, "Log in to send messages.");
  }

  const { payload, error } = await readJson(request);
  if (error) {
    return error;
  }

  const client = typeof payload.client === "string" ? payload.client.trim() : "";
  if (!CLIENT_RE.test(client)) {
    return fail(400, "This chat client is not valid. Reload the page and try again.");
  }

  const text = typeof payload.body === "string" ? cleanBody(payload.body) : "";
  if (!text) {
    return fail(400, "Write a message before sending.");
  }
  if (text.length > MAX_BODY_LENGTH) {
    return fail(400, "Messages can have up to 400 characters.");
  }

  const isOwner = isOwnerUser(user.username, env);
  const parts = text.split(/\s+/);
  const command = parts[0].startsWith("/") ? parts[0].toLowerCase() : "";
  const args = parts.slice(1);

  // These two commands answer only the person who typed them.
  if (command === "/help") {
    return json({
      reply: { kind: "help", text: helpText(isOwner) },
      user: publicUser(user.username, user.balance, env),
    });
  }

  if (command === "/users") {
    if (!isOwner) {
      return fail(403, "Only the owner can use /users.");
    }
    const result = await env.DB.prepare(
      "SELECT username, balance FROM users ORDER BY id ASC LIMIT 100"
    ).all();
    const rows = Array.isArray(result.results) ? result.results : [];
    const lines = rows.map(
      (row, index) =>
        `${index + 1}. ${String(row.username)} — ${formatWonText(Number(row.balance))}`
    );
    const replyText = rows.length
      ? `ACCOUNTS (${rows.length}${rows.length === 100 ? "+" : ""})\n${lines.join("\n")}`
      : "No accounts yet.";
    return json({
      reply: { kind: "users", text: replyText },
      user: publicUser(user.username, user.balance, env),
    });
  }

  let kind = "text";
  let amount = null;
  let target = null;
  let body = text;
  let ownerAction = false;

  if (command === "/flex" && args.length === 0) {
    kind = "flex";
    amount = user.balance;
    body = `FLEXED ${amount}`;
  } else if (MONEY_COMMANDS.has(command)) {
    const isOwnerCommand = command !== "/gift";
    if (isOwnerCommand && !isOwner) {
      return fail(403, `Only the owner can use ${command}.`);
    }

    if (command === "/reset") {
      if (args.length !== 1) {
        return fail(400, "Use /reset username.");
      }
    } else if (args.length !== 2) {
      return fail(
        400,
        `Use ${command} username amount. Example: ${command} arjun 1000`
      );
    }

    const targetName = (args[0] || "").replace(/^@/, "");
    target = await findUserByUsername(env, targetName);
    if (!target) {
      return fail(404, `No account named "${targetName}".`);
    }

    if (command === "/reset") {
      kind = "reset";
      amount = STARTING_BALANCE;
    } else {
      amount = parseWonAmount(args[1], { allowZero: command === "/set" });
      if (amount === null) {
        return fail(
          400,
          command === "/set"
            ? "Use a whole number of wons, like 0 or 1000."
            : "Use a whole number of wons above 0, like 1000."
        );
      }

      if (command === "/gift") {
        if (target.id === user.id) {
          return fail(400, "You cannot gift yourself.");
        }
        if (user.balance < amount) {
          return fail(
            400,
            `Not enough wons. You have ${formatWonText(user.balance)}.`
          );
        }
        kind = "gift";
      } else if (command === "/give") {
        kind = "grant";
        ownerAction = true;
      } else if (command === "/set") {
        kind = "set";
        ownerAction = true;
      } else if (command === "/take") {
        if (target.balance < amount) {
          return fail(
            400,
            `${target.username} only has ${formatWonText(target.balance)} wons.`
          );
        }
        kind = "take";
        ownerAction = true;
      }
    }

    if (kind === "reset") {
      ownerAction = true;
    }
    body = target.username;
  }

  const ipHash = await hashIp(request);
  const now = Date.now();

  const [shortResult, longResult] = await env.DB.batch([
    env.DB.prepare(
      "SELECT COUNT(*) AS count, COALESCE(MIN(created_at), 0) AS oldest FROM messages WHERE ip_hash = ? AND created_at > ?"
    ).bind(ipHash, now - SHORT_WINDOW_MS),
    env.DB.prepare(
      "SELECT COUNT(*) AS count, COALESCE(MIN(created_at), 0) AS oldest FROM messages WHERE ip_hash = ? AND created_at > ?"
    ).bind(ipHash, now - LONG_WINDOW_MS),
  ]);

  const shortRow = (shortResult.results && shortResult.results[0]) || {};
  const longRow = (longResult.results && longResult.results[0]) || {};

  let retryAfter = 0;
  if (Number(shortRow.count) >= SHORT_MAX) {
    const oldest = Number(shortRow.oldest) || now;
    retryAfter = Math.max(
      retryAfter,
      Math.ceil((oldest + SHORT_WINDOW_MS - now) / 1000)
    );
  }
  if (Number(longRow.count) >= LONG_MAX) {
    const oldest = Number(longRow.oldest) || now;
    retryAfter = Math.max(
      retryAfter,
      Math.ceil((oldest + LONG_WINDOW_MS - now) / 1000)
    );
  }

  if (retryAfter > 0) {
    retryAfter = Math.max(1, retryAfter);
    return fail(
      429,
      `Slow down a little. Try again in ${retryAfter} second${retryAfter === 1 ? "" : "s"}.`,
      { "retry-after": String(retryAfter) }
    );
  }

  let actingBalance = user.balance;
  let targetBalance = null;

  if (kind === "gift") {
    // Take the wons first with a balance check, so the sender can never go below 0.
    const debit = await env.DB.prepare(
      "UPDATE users SET balance = balance - ? WHERE id = ? AND balance >= ? RETURNING balance"
    )
      .bind(amount, user.id, amount)
      .all();
    const debited =
      debit && Array.isArray(debit.results) ? debit.results[0] : null;
    if (!debited) {
      return fail(
        400,
        `Not enough wons. You have ${formatWonText(user.balance)}.`
      );
    }
    actingBalance = Number(debited.balance);

    let credited = null;
    try {
      const credit = await env.DB.prepare(
        "UPDATE users SET balance = balance + ? WHERE id = ? RETURNING balance"
      )
        .bind(amount, target.id)
        .all();
      credited =
        credit && Array.isArray(credit.results) ? credit.results[0] : null;
    } catch (creditError) {
      console.error("515 gift credit failed", creditError);
    }

    if (!credited) {
      // Put the wons back if the other account could not be paid.
      await env.DB.prepare(
        "UPDATE users SET balance = balance + ? WHERE id = ?"
      )
        .bind(amount, user.id)
        .run();
      throw new Error("The gift could not be sent.");
    }
  } else if (ownerAction) {
    let changed = null;

    if (kind === "grant") {
      const result = await env.DB.prepare(
        "UPDATE users SET balance = balance + ? WHERE id = ? RETURNING balance"
      )
        .bind(amount, target.id)
        .all();
      changed =
        result && Array.isArray(result.results) ? result.results[0] : null;
    } else if (kind === "take") {
      const result = await env.DB.prepare(
        "UPDATE users SET balance = balance - ? WHERE id = ? AND balance >= ? RETURNING balance"
      )
        .bind(amount, target.id, amount)
        .all();
      changed =
        result && Array.isArray(result.results) ? result.results[0] : null;
      if (!changed) {
        return fail(400, `${target.username} no longer has that many wons.`);
      }
    } else {
      const result = await env.DB.prepare(
        "UPDATE users SET balance = ? WHERE id = ? RETURNING balance"
      )
        .bind(amount, target.id)
        .all();
      changed =
        result && Array.isArray(result.results) ? result.results[0] : null;
    }

    if (!changed) {
      throw new Error("The owner command could not update the account.");
    }
    targetBalance = Number(changed.balance);

    if (target.id === user.id) {
      actingBalance = Number(changed.balance);
    } else {
      const fresh = await env.DB.prepare(
        "SELECT balance FROM users WHERE id = ?"
      )
        .bind(user.id)
        .first();
      if (fresh) {
        actingBalance = Number(fresh.balance);
      }
    }
  }

  // Owner money commands are private. Only the owner sees this reply.
  if (ownerAction) {
    const isSelf = target.id === user.id;
    const targetWon = formatWonText(targetBalance);
    const amountWon = formatWonText(amount);
    let replyText;
    if (kind === "grant") {
      replyText = isSelf
        ? `Gave ${amountWon} to yourself. You now have ${targetWon}.`
        : `Gave ${amountWon} to ${target.username}. ${target.username} now has ${targetWon}.`;
    } else if (kind === "take") {
      replyText = isSelf
        ? `Took ${amountWon} from yourself. You now have ${targetWon}.`
        : `Took ${amountWon} from ${target.username}. ${target.username} now has ${targetWon}.`;
    } else if (kind === "set") {
      replyText = isSelf
        ? `Set your wons to ${targetWon}.`
        : `Set ${target.username}'s wons to ${targetWon}.`;
    } else {
      replyText = isSelf
        ? `Reset your wons to ${targetWon}.`
        : `Reset ${target.username} to ${targetWon}.`;
    }
    return json({
      reply: { kind: "owner", text: replyText },
      user: publicUser(user.username, actingBalance, env),
    });
  }

  const result = await env.DB.prepare(
    "INSERT INTO messages (username, body, client, ip_hash, created_at, kind, amount) VALUES (?, ?, ?, ?, ?, ?, ?)"
  )
    .bind(user.username, body, client, ipHash, now, kind, amount)
    .run();

  const id = Number(result && result.meta && result.meta.last_row_id);
  if (!Number.isInteger(id) || id < 1) {
    throw new Error("The database insert did not return a row id.");
  }

  return json(
    {
      message: {
        id,
        username: user.username,
        body,
        client,
        createdAt: now,
        kind,
        amount,
        target: EVENT_KINDS.has(kind) ? target.username : null,
      },
      user: publicUser(user.username, actingBalance, env),
    },
    { status: 201 }
  );
}

async function handleApi(request, env) {
  const url = new URL(request.url);
  const { pathname } = url;

  if (request.method === "OPTIONS") {
    return preflight();
  }

  if (!env.DB) {
    return fail(503, "The database is not available right now.");
  }

  if (pathname === "/api/health") {
    if (request.method !== "GET") {
      return fail(405, "Method not allowed.", { allow: "GET, OPTIONS" });
    }
    await ensureSchema(env.DB);
    return json({ ok: true, site: "515" });
  }

  await ensureSchema(env.DB);

  if (pathname === "/api/gate") {
    return handleGate(request, env);
  }
  if (pathname === "/api/register") {
    return handleRegister(request, env);
  }
  if (pathname === "/api/login") {
    return handleLogin(request, env);
  }
  if (pathname === "/api/logout") {
    return handleLogout(request, env);
  }
  if (pathname === "/api/me") {
    return handleMe(request, env);
  }
  if (pathname === "/api/gamble/open") {
    return handleGambleOpen(request, env);
  }
  if (pathname === "/api/gamble/flip") {
    return handleGambleFlip(request, env);
  }
  if (pathname === "/api/gamble/blackjack") {
    return handleBlackjackGet(request, env);
  }
  if (pathname === "/api/gamble/blackjack/start") {
    return handleBlackjackStart(request, env);
  }
  if (pathname === "/api/gamble/blackjack/hit") {
    return handleBlackjackHit(request, env);
  }
  if (pathname === "/api/gamble/blackjack/stand") {
    return handleBlackjackStand(request, env);
  }
  if (pathname === "/api/stocks") {
    return handleStocksGet(request, env);
  }
  if (pathname === "/api/stocks/buy") {
    return handleStockTrade(request, env, "buy");
  }
  if (pathname === "/api/stocks/sell") {
    return handleStockTrade(request, env, "sell");
  }
  if (pathname === "/api/leaderboard") {
    return handleLeaderboard(request, env);
  }
  if (pathname === "/api/profile") {
    return handleProfile(request, url, env);
  }
  if (pathname === "/api/messages") {
    if (request.method === "GET") {
      return handleGetMessages(request, url, env);
    }
    if (request.method === "POST") {
      return handlePostMessage(request, env);
    }
    return fail(405, "Method not allowed.", { allow: "GET, POST, OPTIONS" });
  }

  return fail(404, "API route not found.");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env);
      } catch (error) {
        console.error("515 api error", error);
        return fail(500, "The server had a problem. Try again in a moment.");
      }
    }

    if (!env.ASSETS) {
      return new Response("Not found", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    return env.ASSETS.fetch(request);
  },
};
