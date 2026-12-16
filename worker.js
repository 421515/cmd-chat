/**
 * cmd://chat
 *
 * Serves the shared "main" room API and falls back to static assets.
 * Storage: Cloudflare D1 binding `DB` (schema is created on first use).
 *
 * API
 *   GET  /api/health
 *   GET  /api/messages?after=<id>&limit=<n>
 *   POST /api/messages  { username, body, client }
 */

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
]);

const schemaReady = new WeakMap();

function json(payload, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-content-type-options", "nosniff");
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-allow-methods", "GET, POST, OPTIONS");
  headers.set("access-control-allow-headers", "content-type");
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
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "86400",
    },
  });
}

function ensureSchema(db) {
  let pending = schemaReady.get(db);
  if (!pending) {
    pending = db
      .batch([
        db.prepare(`
          CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL,
            body TEXT NOT NULL,
            client TEXT NOT NULL,
            ip_hash TEXT NOT NULL,
            created_at INTEGER NOT NULL
          )
        `),
        db.prepare(
          "CREATE INDEX IF NOT EXISTS idx_messages_ip_created_at ON messages(ip_hash, created_at)"
        ),
      ])
      .catch((error) => {
        schemaReady.delete(db);
        throw error;
      });
    schemaReady.set(db, pending);
  }
  return pending;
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

async function hashIp(request) {
  const forwarded = request.headers.get("x-forwarded-for");
  const ip =
    request.headers.get("cf-connecting-ip") ||
    (forwarded ? forwarded.split(",")[0].trim() : "") ||
    "local";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`cmd-chat:${ip}`)
  );
  return Array.from(new Uint8Array(digest).slice(0, 16), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

async function handleGet(url, env) {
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

  const rowsStatement =
    after > 0
      ? env.DB.prepare(
          "SELECT id, username, body, client, created_at FROM messages WHERE id > ? ORDER BY id ASC LIMIT ?"
        ).bind(after, limit)
      : env.DB.prepare(
          "SELECT id, username, body, client, created_at FROM messages ORDER BY id DESC LIMIT ?"
        ).bind(limit);

  const [rowsResult, countResult] = await env.DB.batch([
    rowsStatement,
    env.DB.prepare("SELECT COUNT(*) AS total FROM messages"),
  ]);

  let rows = Array.isArray(rowsResult && rowsResult.results)
    ? rowsResult.results
    : [];
  if (after === 0) {
    rows = rows.slice().reverse();
  }

  const rawTotal = countResult && countResult.results && countResult.results[0];
  const total = Number(rawTotal && rawTotal.total);

  const messages = rows.map((row) => ({
    id: Number(row.id),
    username: String(row.username),
    body: String(row.body),
    client: String(row.client),
    createdAt: Number(row.created_at),
  }));

  return json({
    messages,
    total: Number.isFinite(total) ? total : messages.length,
  });
}

async function handlePost(request, env) {
  const declaredBytes = Number(request.headers.get("content-length") || 0);
  if (declaredBytes > MAX_REQUEST_BYTES) {
    return fail(413, "That request is too large.");
  }

  const raw = await request.text();
  if (raw.length > MAX_REQUEST_BYTES) {
    return fail(413, "That request is too large.");
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch (error) {
    return fail(400, "Send a JSON body.");
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return fail(400, "Send a JSON object.");
  }

  const username =
    typeof payload.username === "string"
      ? payload.username.normalize("NFC").trim()
      : "";
  const nameProblem = usernameProblem(username);
  if (nameProblem) {
    return fail(400, nameProblem);
  }

  const body = typeof payload.body === "string" ? cleanBody(payload.body) : "";
  if (!body) {
    return fail(400, "Write a message before sending.");
  }
  if (body.length > MAX_BODY_LENGTH) {
    return fail(400, "Messages can have up to 400 characters.");
  }

  const client = typeof payload.client === "string" ? payload.client.trim() : "";
  if (!CLIENT_RE.test(client)) {
    return fail(400, "This chat client is not valid. Reload the page and try again.");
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

  const result = await env.DB.prepare(
    "INSERT INTO messages (username, body, client, ip_hash, created_at) VALUES (?, ?, ?, ?, ?)"
  )
    .bind(username, body, client, ipHash, now)
    .run();

  const id = Number(result && result.meta && result.meta.last_row_id);
  if (!Number.isInteger(id) || id < 1) {
    throw new Error("The database insert did not return a row id.");
  }

  return json(
    {
      message: {
        id,
        username,
        body,
        client,
        createdAt: now,
      },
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
    return fail(503, "The chat database is not available right now.");
  }

  if (pathname === "/api/health") {
    if (request.method !== "GET") {
      return fail(405, "Method not allowed.", { allow: "GET, OPTIONS" });
    }
    await ensureSchema(env.DB);
    return json({ ok: true });
  }

  if (pathname === "/api/messages") {
    if (request.method === "GET") {
      await ensureSchema(env.DB);
      return handleGet(url, env);
    }
    if (request.method === "POST") {
      await ensureSchema(env.DB);
      return handlePost(request, env);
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
        console.error("cmd-chat api error", error);
        return fail(500, "The chat server had a problem. Try again in a moment.");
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
