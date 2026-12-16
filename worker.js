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
     )`
  )
    .bind(target.id, target.id)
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
