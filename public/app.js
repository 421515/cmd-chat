/* cmd://chat — command prompt flow and shared main chat */
(() => {
  "use strict";

  const USERNAME_RE = /^[\p{L}\p{N}][\p{L}\p{N}_.-]{1,19}$/u;
  const CLIENT_RE = /^[A-Za-z0-9-]{8,64}$/;
  const RESERVED_NAMES = new Set([
    "admin",
    "administrator",
    "moderator",
    "mod",
    "system",
    "server",
    "cmd",
    "cmdchat",
  ]);

  const MAX_USERNAME = 20;
  const MAX_MESSAGE = 400;
  const POLL_MS = 1200;
  const RETRY_MS = 2500;
  const REQUEST_TIMEOUT_MS = 9000;

  const BOOT_PROMPT = "C:\\Users\\guest>";
  const SIGNUP_PROMPT = "C:\\chat\\signup>";
  const CHAT_PROMPT = "C:\\chat\\main>";

  const rawConfig = window.CMD_CHAT_CONFIG || {};
  const API_BASE =
    typeof rawConfig.apiBase === "string"
      ? rawConfig.apiBase.trim().replace(/\/+$/, "")
      : "";

  const timeFormatter = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  const motionQuery =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : { matches: false };

  class ApiError extends Error {
    constructor(message, status) {
      super(message);
      this.name = "ApiError";
      this.status = status;
    }
  }

  function byId(id) {
    return document.getElementById(id);
  }

  const els = {
    app: byId("app"),
    consoleView: byId("view-console"),
    consoleLog: byId("console-log"),
    commandForm: byId("command-form"),
    commandPrompt: byId("command-prompt"),
    commandInput: byId("command-input"),
    bootHint: byId("boot-hint"),
    signupHint: byId("signup-hint"),
    chatView: byId("view-chat"),
    livePill: byId("live-pill"),
    liveLabel: byId("live-label"),
    leaveButton: byId("leave-button"),
    currentUsername: byId("current-username"),
    messageCount: byId("message-count"),
    messageFeed: byId("message-feed"),
    emptyState: byId("empty-state"),
    emptyTitle: byId("empty-title"),
    emptyText: byId("empty-text"),
    newMessagesButton: byId("new-messages-button"),
    messageForm: byId("message-form"),
    composerPrompt: byId("composer-prompt"),
    messageInput: byId("message-input"),
    charCount: byId("char-count"),
    sendButton: byId("send-button"),
    sendLabel: byId("send-label"),
    composerError: byId("composer-error"),
    messageTemplate: byId("message-template"),
  };

  function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
      ""
    );
  }

  function getClientId() {
    try {
      const existing = window.localStorage.getItem("cmdchat.clientId");
      if (existing && CLIENT_RE.test(existing)) {
        return existing;
      }
      const id = createId();
      window.localStorage.setItem("cmdchat.clientId", id);
      return id;
    } catch (error) {
      return createId();
    }
  }

  const state = {
    view: "boot",
    username: "",
    clientId: getClientId(),
    messages: new Map(),
    elements: new Map(),
    lastId: 0,
    total: 0,
    hasLoadedOnce: false,
    online: "connecting",
    generation: 0,
    pollInFlight: false,
    pollTimer: 0,
    unread: 0,
    sending: false,
  };

  function scrollBehavior() {
    return motionQuery.matches ? "auto" : "smooth";
  }

  function isValidMessage(value) {
    return Boolean(value) &&
      Number.isInteger(value.id) &&
      value.id > 0 &&
      typeof value.username === "string" &&
      value.username.length > 0 &&
      value.username.length <= 40 &&
      typeof value.body === "string" &&
      value.body.length > 0 &&
      value.body.length <= MAX_MESSAGE &&
      typeof value.client === "string" &&
      value.client.length > 0 &&
      typeof value.createdAt === "number" &&
      Number.isFinite(value.createdAt) &&
      value.createdAt > 0 &&
      value.createdAt < 8640000000000000;
  }

  async function api(path, options = {}) {
    const controller = new AbortController();
    const timer = window.setTimeout(
      () => controller.abort(),
      REQUEST_TIMEOUT_MS
    );
    try {
      let response;
      try {
        response = await fetch(API_BASE + path, {
          ...options,
          cache: "no-store",
          credentials: "omit",
          signal: controller.signal,
        });
      } catch (error) {
        throw new ApiError("The chat server is not responding.", 0);
      }

      let data = null;
      try {
        const text = await response.text();
        data = text ? JSON.parse(text) : null;
      } catch (error) {
        data = null;
      }

      if (!response.ok) {
        const message =
          data && typeof data.error === "string"
            ? data.error
            : `The chat server returned an error (${response.status}).`;
        throw new ApiError(message, response.status);
      }

      if (!data || typeof data !== "object") {
        throw new ApiError("The chat server sent an invalid reply.", 502);
      }
      return data;
    } finally {
      window.clearTimeout(timer);
    }
  }

  /* ---------- Console helpers ---------- */

  function appendEcho(promptText, text) {
    const line = document.createElement("p");
    line.className = "console-line console-echo";
    const prompt = document.createElement("span");
    prompt.className = "echo-prompt";
    prompt.textContent = promptText;
    line.append(prompt, document.createTextNode(` ${text}`));
    els.consoleLog.append(line);
  }

  function appendLine(text, className) {
    const line = document.createElement("p");
    line.className = `console-line${className ? ` ${className}` : ""}`;
    line.textContent = text;
    els.consoleLog.append(line);
    return line;
  }

  function appendError(text) {
    return appendLine(`[!] ${text}`, "console-error");
  }

  function appendBlock({ kicker, title, lines = [], commands = null }) {
    const block = document.createElement("div");
    block.className = "console-block";

    if (kicker) {
      const kickerLine = document.createElement("p");
      kickerLine.className = "console-kicker";
      kickerLine.textContent = kicker;
      block.append(kickerLine);
    }

    if (title) {
      const titleLine = document.createElement("p");
      titleLine.className = "console-title";
      titleLine.textContent = title;
      block.append(titleLine);
    }

    for (const line of lines) {
      const copy = document.createElement("p");
      copy.className = "console-copy";
      copy.textContent = line;
      block.append(copy);
    }

    if (commands) {
      const list = document.createElement("dl");
      list.className = "command-list";
      for (const [command, description] of commands) {
        const term = document.createElement("dt");
        term.textContent = command;
        const detail = document.createElement("dd");
        detail.textContent = description;
        list.append(term, detail);
      }
      block.append(list);
    }

    els.consoleLog.append(block);
  }

  function scrollCommandIntoView() {
    window.requestAnimationFrame(() => {
      els.commandInput.scrollIntoView({ block: "nearest" });
    });
  }

  function focusCommandInput() {
    els.commandInput.focus({ preventScroll: true });
  }

  function showConsoleMode(mode) {
    const isSignup = mode === "signup";
    els.commandPrompt.textContent = isSignup ? SIGNUP_PROMPT : BOOT_PROMPT;
    els.commandInput.placeholder = isSignup ? "username" : "type a command...";
    els.commandInput.maxLength = isSignup ? MAX_USERNAME : 80;
    els.commandInput.setAttribute(
      "aria-label",
      isSignup ? "Choose a username" : "Enter a command"
    );
    els.commandInput.setAttribute(
      "aria-describedby",
      isSignup ? "signup-hint" : "boot-hint"
    );
    els.bootHint.hidden = isSignup;
    els.signupHint.hidden = !isSignup;
  }

  function usernameProblem(name) {
    const length = Array.from(name).length;
    if (length < 2) {
      return "Usernames need at least 2 characters. Try again.";
    }
    if (length > MAX_USERNAME) {
      return "Usernames can have at most 20 characters. Try again.";
    }
    if (!USERNAME_RE.test(name)) {
      return "Start with a letter or number. Then use letters, numbers, _ . - only. Try again.";
    }
    if (RESERVED_NAMES.has(name.toLowerCase())) {
      return "That username is reserved. Pick another one.";
    }
    return "";
  }

  function beginSignup() {
    state.view = "signup";
    els.app.dataset.view = "signup";
    appendBlock({
      kicker: "main chat · #main",
      title: "Choose a username.",
      lines: [
        "Pick a display name to join the public room.",
        "Your username is only a label. No account or password is needed.",
      ],
    });
    showConsoleMode("signup");
    els.commandInput.value = "";
    scrollCommandIntoView();
    focusCommandInput();
  }

  function handleCommandSubmit(event) {
    event.preventDefault();
    if (state.view === "chat") {
      return;
    }

    const raw = els.commandInput.value.replace(/\s+/g, " ").trim();
    if (!raw) {
      return;
    }

    if (state.view === "signup") {
      els.commandInput.value = "";
      appendEcho(SIGNUP_PROMPT, raw);
      const problem = usernameProblem(raw);
      if (problem) {
        appendError(problem);
        scrollCommandIntoView();
        focusCommandInput();
        return;
      }
      enterChat(raw);
      return;
    }

    const command = raw.toLowerCase();
    els.commandInput.value = "";
    appendEcho(BOOT_PROMPT, raw);

    if (
      command === "enter chat" ||
      command === "enterchat" ||
      command === "chat"
    ) {
      beginSignup();
      return;
    }

    if (command === "enter") {
      appendLine(
        'Add "chat" to that command: type "enter chat" and press Enter.'
      );
    } else if (command === "help") {
      appendBlock({
        kicker: "commands",
        title: "What you can type",
        commands: [
          ["enter chat", "Join the public main chat"],
          ["clear", "Clear this screen"],
          ["help", "Show this list"],
          ["about", "What this terminal is"],
        ],
      });
    } else if (command === "clear" || command === "cls") {
      els.consoleLog.replaceChildren();
      focusCommandInput();
      return;
    } else if (command === "about") {
      appendBlock({
        kicker: "about",
        title: "A public room in a command prompt.",
        lines: [
          'Type "enter chat" to pick a username and join #main.',
          "Every message in #main is visible to everyone. There are no private messages and no accounts.",
          "Your username is only a display name. Anyone can choose any name.",
        ],
      });
    } else {
      const shown = raw.length > 40 ? `${raw.slice(0, 40)}...` : raw;
      appendError(
        `"${shown}" is not recognized as a command. Type "enter chat" to join, or "help" for commands.`
      );
    }

    scrollCommandIntoView();
    focusCommandInput();
  }

  /* ---------- Chat lifecycle ---------- */

  function enterChat(username) {
    const generation = state.generation + 1;
    state.generation = generation;
    window.clearTimeout(state.pollTimer);
    state.pollTimer = 0;
    state.pollInFlight = false;

    state.view = "chat";
    state.username = username;
    state.messages.clear();
    state.elements.clear();
    state.lastId = 0;
    state.total = 0;
    state.hasLoadedOnce = false;
    state.online = "connecting";
    state.unread = 0;
    state.sending = false;

    els.messageFeed.replaceChildren();
    els.messageFeed.scrollTop = 0;
    hideComposerError();
    els.messageInput.value = "";
    resizeComposer();
    updateComposerState();
    setUnread(0);
    setOnline("connecting", { refreshEmpty: false });
    updateMessageCount();
    updateEmptyState();

    els.currentUsername.textContent = username;
    els.composerPrompt.textContent = `${username}@main>`;
    els.app.dataset.view = "chat";
    els.consoleView.hidden = true;
    els.chatView.hidden = false;
    document.title = `MAIN CHAT · ${username}`;

    els.consoleLog.replaceChildren();
    els.commandInput.value = "";
    showConsoleMode("boot");

    els.messageInput.focus({ preventScroll: true });
    pollMessages(generation);
  }

  function leaveChat() {
    if (state.view !== "chat") {
      return;
    }

    const previousName = state.username;
    state.generation += 1;
    window.clearTimeout(state.pollTimer);
    state.pollTimer = 0;
    state.pollInFlight = false;

    state.view = "boot";
    state.username = "";
    state.messages.clear();
    state.elements.clear();
    state.lastId = 0;
    state.total = 0;
    state.hasLoadedOnce = false;
    state.online = "connecting";
    state.unread = 0;
    state.sending = false;

    els.chatView.hidden = true;
    els.consoleView.hidden = false;
    els.app.dataset.view = "boot";
    document.title = "cmd://main chat";

    els.messageFeed.replaceChildren();
    els.messageInput.value = "";
    hideComposerError();
    setUnread(0);

    els.consoleLog.replaceChildren();
    appendEcho(CHAT_PROMPT, "leave");
    appendLine(
      `Left the main chat${previousName ? ` (${previousName})` : ""}. Type "enter chat" to join again.`
    );
    showConsoleMode("boot");
    els.commandInput.value = "";
    scrollCommandIntoView();
    focusCommandInput();
  }

  function setOnline(status, options = {}) {
    state.online = status;
    els.livePill.classList.toggle("is-live", status === "live");
    els.livePill.classList.toggle("is-offline", status === "offline");
    els.livePill.classList.toggle("is-connecting", status === "connecting");

    if (status === "live") {
      els.liveLabel.textContent = "LIVE";
      els.livePill.title = "Connected to the chat server";
    } else if (status === "offline") {
      els.liveLabel.textContent = "OFFLINE · RETRYING";
      els.livePill.title = "Cannot reach the chat server. Retrying.";
    } else {
      els.liveLabel.textContent = "CONNECTING";
      els.livePill.title = "Connecting to the chat server";
    }

    if (options.refreshEmpty !== false) {
      updateEmptyState();
    }
  }

  function updateEmptyState() {
    if (state.view !== "chat") {
      return;
    }

    if (state.messages.size > 0) {
      els.emptyState.hidden = true;
      return;
    }

    els.emptyState.hidden = false;
    if (state.online === "offline") {
      els.emptyTitle.textContent = state.hasLoadedOnce
        ? "[ offline ]"
        : "[ cannot reach the chat server ]";
      els.emptyText.textContent = state.hasLoadedOnce
        ? "Reconnecting..."
        : "Retrying every few seconds.";
    } else if (state.online === "live" && state.hasLoadedOnce) {
      els.emptyTitle.textContent = "[ no messages yet ]";
      els.emptyText.textContent = "Be the first to say something below.";
    } else {
      els.emptyTitle.textContent = "[ connecting to main chat... ]";
      els.emptyText.textContent = "Fetching the latest messages.";
    }
  }

  function updateMessageCount() {
    const count = Math.max(state.total, state.messages.size);
    els.messageCount.textContent =
      count === 1 ? "1 message" : `${count.toLocaleString()} messages`;
  }

  function setUnread(count) {
    state.unread = Math.max(0, count);
    if (state.unread === 0) {
      els.newMessagesButton.hidden = true;
      return;
    }
    els.newMessagesButton.hidden = false;
    els.newMessagesButton.textContent = `↓ ${state.unread} new message${state.unread === 1 ? "" : "s"}`;
  }

  function schedulePoll(generation, delay) {
    if (generation !== state.generation || state.view !== "chat") {
      return;
    }
    window.clearTimeout(state.pollTimer);
    state.pollTimer = 0;
    if (document.hidden) {
      return;
    }
    state.pollTimer = window.setTimeout(() => {
      pollMessages(generation);
    }, delay);
  }

  async function pollMessages(generation) {
    if (
      generation !== state.generation ||
      state.view !== "chat" ||
      state.pollInFlight
    ) {
      return;
    }

    state.pollInFlight = true;
    const after = state.lastId;

    try {
      const data = await api(`/api/messages?after=${after}&limit=100`);
      if (generation !== state.generation) {
        return;
      }
      if (!Array.isArray(data.messages)) {
        throw new ApiError("The chat server sent an invalid reply.", 502);
      }

      const incoming = data.messages
        .filter(isValidMessage)
        .sort((a, b) => a.id - b.id);

      const isInitial = !state.hasLoadedOnce;
      const wasNearBottom = isNearBottom();
      const fresh = incoming.filter((message) => !state.messages.has(message.id));

      if (typeof data.total === "number" && Number.isFinite(data.total)) {
        state.total = Math.max(0, Math.floor(data.total));
      } else {
        state.total = Math.max(state.total, state.messages.size);
      }

      let added = 0;
      for (const message of fresh) {
        if (addMessage(message, { animate: !isInitial })) {
          added += 1;
        }
      }

      if (incoming.length > 0) {
        const newest = incoming[incoming.length - 1];
        state.lastId = Math.max(state.lastId, newest.id);
      }

      state.total = Math.max(state.total, state.messages.size);
      state.hasLoadedOnce = true;
      updateMessageCount();
      setOnline("live");

      if (added > 0) {
        const ownAdded = fresh.some(
          (message) => message.client === state.clientId
        );
        if (isInitial || ownAdded || wasNearBottom) {
          scrollToBottom(isInitial ? "auto" : scrollBehavior());
          setUnread(0);
        } else {
          setUnread(state.unread + added);
        }
      }

      schedulePoll(generation, POLL_MS);
    } catch (error) {
      if (generation !== state.generation) {
        return;
      }
      setOnline("offline");
      schedulePoll(generation, RETRY_MS);
    } finally {
      if (generation === state.generation) {
        state.pollInFlight = false;
      }
    }
  }

  /* ---------- Message rendering ---------- */

  function dayKey(timestamp) {
    const date = new Date(timestamp);
    return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  }

  function sameLocalDay(a, b) {
    return (
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate()
    );
  }

  function formatDay(timestamp) {
    const date = new Date(timestamp);
    const now = new Date();
    if (sameLocalDay(date, now)) {
      return "TODAY";
    }
    const yesterday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 1
    );
    if (sameLocalDay(date, yesterday)) {
      return "YESTERDAY";
    }
    const options = { month: "short", day: "numeric" };
    if (date.getFullYear() !== now.getFullYear()) {
      options.year = "numeric";
    }
    return date.toLocaleDateString(undefined, options).toUpperCase();
  }

  function initialsFor(name) {
    const parts = name.split(/[\s_.-]+/).filter(Boolean);
    if (parts.length > 1) {
      return (
        Array.from(parts[0])[0] + Array.from(parts[1])[0]
      ).toUpperCase();
    }
    return Array.from(name).slice(0, 2).join("").toUpperCase();
  }

  function toneFor(name) {
    let hash = 0;
    for (const char of name.toLowerCase()) {
      hash = (hash * 31 + char.codePointAt(0)) >>> 0;
    }
    return hash % 5;
  }

  function updateDayLabels() {
    let previousDay = null;
    for (const child of els.messageFeed.children) {
      const show = child.dataset.day !== previousDay;
      const label = child.querySelector(".day-row");
      if (label) {
        label.hidden = !show;
        if (show) {
          label.textContent = child.dataset.dayLabel || "";
        }
      }
      previousDay = child.dataset.day;
    }
  }

  function addMessage(message, { animate = true } = {}) {
    if (state.messages.has(message.id)) {
      return false;
    }

    const mine = message.client === state.clientId;
    state.messages.set(message.id, message);

    const node = els.messageTemplate.content.firstElementChild.cloneNode(true);
    node.dataset.id = String(message.id);
    node.dataset.day = dayKey(message.createdAt);
    node.dataset.dayLabel = formatDay(message.createdAt);
    node.classList.toggle("is-mine", mine);
    if (!animate) {
      node.classList.add("no-animation");
    }

    const avatar = node.querySelector(".avatar");
    avatar.textContent = initialsFor(message.username);
    avatar.dataset.tone = String(toneFor(message.username));

    node.querySelector(".author").textContent = message.username;
    node.querySelector(".you-tag").hidden = !mine;
    node.querySelector(".message-id").textContent = `#${String(message.id).padStart(4, "0")}`;

    const time = node.querySelector(".time");
    const created = new Date(message.createdAt);
    time.dateTime = created.toISOString();
    time.textContent = timeFormatter.format(created);

    node.querySelector(".message-body").textContent = message.body;

    let next = null;
    for (const child of els.messageFeed.children) {
      if (Number(child.dataset.id) > message.id) {
        next = child;
        break;
      }
    }
    els.messageFeed.insertBefore(node, next);
    state.elements.set(message.id, node);
    updateDayLabels();
    return true;
  }

  function isNearBottom() {
    const feed = els.messageFeed;
    return feed.scrollHeight - feed.scrollTop - feed.clientHeight < 110;
  }

  function scrollToBottom(behavior = "auto") {
    const feed = els.messageFeed;
    feed.scrollTo({
      top: feed.scrollHeight,
      behavior: behavior === "smooth" ? scrollBehavior() : "auto",
    });
  }

  /* ---------- Composer ---------- */

  function resizeComposer() {
    const input = els.messageInput;
    input.style.height = "auto";
    const nextHeight = Math.max(24, Math.min(input.scrollHeight, 132));
    input.style.height = `${nextHeight}px`;
  }

  function updateComposerState() {
    const remaining = Math.max(0, MAX_MESSAGE - els.messageInput.value.length);
    els.charCount.textContent = String(remaining);
    els.charCount.classList.toggle("is-low", remaining <= 40);
    els.sendButton.disabled =
      state.sending || els.messageInput.value.trim().length === 0;
  }

  function showComposerError(message) {
    els.composerError.textContent = message;
    els.composerError.hidden = false;
  }

  function hideComposerError() {
    els.composerError.textContent = "";
    els.composerError.hidden = true;
  }

  function handleMessageInput() {
    hideComposerError();
    resizeComposer();
    updateComposerState();
  }

  function handleMessageKeydown(event) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.isComposing &&
      event.keyCode !== 229
    ) {
      event.preventDefault();
      if (!els.sendButton.disabled) {
        els.messageForm.requestSubmit();
      }
    }
  }

  async function handleMessageSubmit(event) {
    event.preventDefault();
    if (state.view !== "chat" || state.sending) {
      return;
    }

    const text = els.messageInput.value.replace(/\r\n?/g, "\n").trim();
    if (!text) {
      return;
    }
    if (text.length > MAX_MESSAGE) {
      showComposerError("Message is too long. Keep it to 400 characters or fewer.");
      return;
    }

    const generation = state.generation;
    hideComposerError();
    state.sending = true;
    els.sendLabel.textContent = "SENDING";
    els.sendButton.setAttribute("aria-busy", "true");
    updateComposerState();

    try {
      const data = await api("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: state.username,
          body: text,
          client: state.clientId,
        }),
      });

      if (generation !== state.generation) {
        return;
      }

      const message = data.message;
      if (!isValidMessage(message)) {
        throw new ApiError("The chat server sent an invalid reply.", 502);
      }

      if (!state.messages.has(message.id)) {
        addMessage(message, { animate: true });
        state.total = Math.max(state.total + 1, state.messages.size);
        updateMessageCount();
        updateEmptyState();
        setUnread(0);
        scrollToBottom("smooth");
      }

      els.messageInput.value = "";
      hideComposerError();
      resizeComposer();
      setOnline("live");
      window.clearTimeout(state.pollTimer);
      schedulePoll(generation, 120);
    } catch (error) {
      if (generation !== state.generation) {
        return;
      }

      const isClientError =
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 404;

      if (isClientError) {
        showComposerError(error.message);
      } else {
        showComposerError(
          "Could not send. The chat server is not responding. Your message is still here — try again."
        );
        setOnline("offline");
        window.clearTimeout(state.pollTimer);
        schedulePoll(generation, RETRY_MS);
      }
      els.messageInput.focus({ preventScroll: true });
    } finally {
      if (generation === state.generation) {
        state.sending = false;
        els.sendLabel.textContent = "SEND";
        els.sendButton.setAttribute("aria-busy", "false");
        updateComposerState();
      }
    }
  }

  function handleVisibilityChange() {
    if (state.view !== "chat") {
      return;
    }
    if (document.hidden) {
      window.clearTimeout(state.pollTimer);
      state.pollTimer = 0;
    } else {
      window.clearTimeout(state.pollTimer);
      pollMessages(state.generation);
    }
  }

  /* ---------- Init ---------- */

  function init() {
    state.view = "boot";
    els.app.dataset.view = "boot";
    els.consoleView.hidden = false;
    els.chatView.hidden = true;
    showConsoleMode("boot");
    updateComposerState();
    document.title = "cmd://main chat";

    els.commandForm.addEventListener("submit", handleCommandSubmit);
    els.leaveButton.addEventListener("click", leaveChat);
    els.messageForm.addEventListener("submit", handleMessageSubmit);
    els.messageInput.addEventListener("input", handleMessageInput);
    els.messageInput.addEventListener("keydown", handleMessageKeydown);

    els.messageFeed.addEventListener(
      "scroll",
      () => {
        if (isNearBottom()) {
          setUnread(0);
        }
      },
      { passive: true }
    );

    els.newMessagesButton.addEventListener("click", () => {
      scrollToBottom("smooth");
      setUnread(0);
      els.messageFeed.focus({ preventScroll: true });
    });

    document.addEventListener("visibilitychange", handleVisibilityChange);

    els.commandInput.focus({ preventScroll: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
