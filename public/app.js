/* 515 - site gate, accounts, chat, wons and packs */

(() => {
  "use strict";

  const USERNAME_RE = /^[\p{L}\p{N}][\p{L}\p{N}_.-]{1,19}$/u;
  const CLIENT_RE = /^[A-Za-z0-9_-]{8,64}$/;
  const RESERVED_NAMES = new Set([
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

  const MAX_USERNAME = 20;
  const MIN_PASSWORD = 6;
  const MAX_PASSWORD = 72;
  const MAX_MESSAGE = 400;
  const PACKS = {
    "515": { name: "515 pack", cost: 515 },
    "777": { name: "777 pack", cost: 777 },
  };
  const POLL_MS = 1200;
  const RETRY_MS = 2500;
  const REQUEST_TIMEOUT_MS = 9000;

  const TOKEN_KEY = "site515.token";
  const CLIENT_KEY = "site515.clientId";
  const TABS = ["chat", "about", "gamble", "leaderboards"];
  const GAMBLE_TABS = ["games", "packs"];
  const EVENT_KINDS = new Set(["gift", "grant", "set", "take", "reset"]);
  const REPLY_TITLES = { help: "COMMANDS", users: "ACCOUNTS", owner: "OWNER" };
  const CARD_RE = /^(A|[2-9]|10|[JQK])[SHDC]$/;
  const BLACKJACK_STATUSES = new Set([
    "active",
    "player_blackjack",
    "dealer_blackjack",
    "win",
    "lose",
    "push",
    "bust",
  ]);

  const rawConfig = window.CMD_CHAT_CONFIG || {};
  const API_BASE =
    typeof rawConfig.apiBase === "string"
      ? rawConfig.apiBase.trim().replace(/\/+$/, "")
      : "";

  const wonFormatter = new Intl.NumberFormat("en-US");
  const timeFormatter = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  const openTimeFormatter = new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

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
    bootView: byId("view-boot"),
    gateView: byId("view-gate"),
    gateForm: byId("gate-form"),
    gateInput: byId("gate-input"),
    gateSubmit: byId("gate-submit"),
    gateError: byId("gate-error"),
    authView: byId("view-auth"),
    authTabLogin: byId("auth-tab-login"),
    authTabRegister: byId("auth-tab-register"),
    authForm: byId("auth-form"),
    authUsername: byId("auth-username"),
    authPassword: byId("auth-password"),
    authConfirmField: byId("auth-confirm-field"),
    authConfirm: byId("auth-confirm"),
    authHelp: byId("auth-help"),
    authError: byId("auth-error"),
    authSubmit: byId("auth-submit"),
    authBack: byId("auth-back"),
    siteView: byId("view-site"),
    walletAmount: byId("wallet-amount"),
    currentUsername: byId("current-username"),
    ownerTag: byId("owner-tag"),
    ownerHint: byId("owner-hint"),
    logoutButton: byId("logout-button"),
    sideTabs: Array.from(document.querySelectorAll(".side-tab")),
    chatUnread: byId("chat-unread"),
    panels: {
      chat: byId("tab-chat"),
      about: byId("tab-about"),
      gamble: byId("tab-gamble"),
      leaderboards: byId("tab-leaderboards"),
    },
    livePill: byId("live-pill"),
    liveLabel: byId("live-label"),
    messageCount: byId("message-count"),
    messageFeed: byId("message-feed"),
    emptyState: byId("empty-state"),
    emptyTitle: byId("empty-title"),
    emptyText: byId("empty-text"),
    newMessagesButton: byId("new-messages-button"),
    messageForm: byId("message-form"),
    messageInput: byId("message-input"),
    charCount: byId("char-count"),
    sendButton: byId("send-button"),
    sendLabel: byId("send-label"),
    composerError: byId("composer-error"),
    commandReply: byId("command-reply"),
    commandReplyTitle: byId("command-reply-title"),
    commandReplyText: byId("command-reply-text"),
    commandReplyClose: byId("command-reply-close"),
    messageTemplate: byId("message-template"),
    gambleBalances: {
      "515": byId("gamble-balance"),
      "777": byId("gamble-777-balance"),
    },
    openPackButtons: {
      "515": byId("open-pack-button"),
      "777": byId("open-pack-777-button"),
    },
    packResults: {
      "515": byId("pack-result"),
      "777": byId("pack-777-result"),
    },
    gambleErrors: {
      "515": byId("gamble-error"),
      "777": byId("gamble-777-error"),
    },
    packHistory: byId("pack-history"),
    flipBalance: byId("flip-balance"),
    flipForm: byId("flip-form"),
    flipAmount: byId("flip-amount"),
    flipButton: byId("flip-button"),
    flipResult: byId("flip-result"),
    flipError: byId("flip-error"),
    flipCoin: byId("flip-coin"),
    flipCoinFace: byId("flip-coin-face"),
    gambleTabButtons: Array.from(document.querySelectorAll(".gamble-tab")),
    gamblePanels: {
      games: byId("gamble-panel-games"),
      packs: byId("gamble-panel-packs"),
    },
    blackjackLauncherArt: byId("blackjack-launcher-art"),
    blackjackLauncherBalance: byId("blackjack-launcher-balance"),
    blackjackOpenButton: byId("blackjack-open-button"),
    blackjackLauncherNote: byId("blackjack-launcher-note"),
    blackjackModal: byId("blackjack-modal"),
    blackjackLeave: byId("blackjack-leave"),
    blackjackDealerHand: byId("blackjack-dealer-hand"),
    blackjackDealerCards: byId("blackjack-dealer-cards"),
    blackjackDealerTotal: byId("blackjack-dealer-total"),
    blackjackPlayerCards: byId("blackjack-player-cards"),
    blackjackPlayerTotal: byId("blackjack-player-total"),
    blackjackMessage: byId("blackjack-message"),
    blackjackBetForm: byId("blackjack-bet-form"),
    blackjackBet: byId("blackjack-bet"),
    blackjackChipButtons: Array.from(
      document.querySelectorAll("[data-blackjack-chip]")
    ),
    blackjackBalance: byId("blackjack-balance"),
    blackjackDeal: byId("blackjack-deal"),
    blackjackActions: byId("blackjack-actions"),
    blackjackHit: byId("blackjack-hit"),
    blackjackStand: byId("blackjack-stand"),
    blackjackError: byId("blackjack-error"),
    leaderboardRefresh: byId("leaderboard-refresh"),
    leaderboardBody: byId("leaderboard-body"),
    leaderboardEmpty: byId("leaderboard-empty"),
    leaderboardError: byId("leaderboard-error"),
    profileModal: byId("profile-modal"),
    profileClose: byId("profile-close"),
    profileTitle: byId("profile-title"),
    profileLoading: byId("profile-loading"),
    profileError: byId("profile-error"),
    profileBody: byId("profile-body"),
    profileUsername: byId("profile-username"),
    profileOwnerTag: byId("profile-owner-tag"),
    profileBalance: byId("profile-balance"),
    profileMade: byId("profile-made"),
    profileLost: byId("profile-lost"),
    profileNet: byId("profile-net"),
    profileWins: byId("profile-wins"),
    profileLosses: byId("profile-losses"),
    profileRatio: byId("profile-ratio"),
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
      const existing = window.localStorage.getItem(CLIENT_KEY);
      if (existing && CLIENT_RE.test(existing)) {
        return existing;
      }
      const id = createId();
      window.localStorage.setItem(CLIENT_KEY, id);
      return id;
    } catch (error) {
      return createId();
    }
  }

  function readStoredToken() {
    try {
      const token = window.localStorage.getItem(TOKEN_KEY);
      return typeof token === "string" && /^[a-f0-9]{64}$/i.test(token)
        ? token
        : "";
    } catch (error) {
      return "";
    }
  }

  function storeToken(token) {
    try {
      if (token) {
        window.localStorage.setItem(TOKEN_KEY, token);
      } else {
        window.localStorage.removeItem(TOKEN_KEY);
      }
    } catch (error) {
      // A blocked storage area only means the login will not survive a reload.
    }
  }

  const state = {
    screen: "boot",
    authMode: "login",
    tab: "chat",
    token: "",
    gatePassword: "",
    user: null,
    recentOpens: [],
    clientId: getClientId(),
    generation: 0,
    messages: new Map(),
    elements: new Map(),
    lastId: 0,
    total: 0,
    hasLoadedOnce: false,
    online: "connecting",
    pollInFlight: false,
    pollTimer: 0,
    unread: 0,
    sending: false,
    openingPack: false,
    flipping: false,
    gambleTab: "games",
    blackjackOpen: false,
    blackjackHand: null,
    blackjackLoading: false,
    blackjackBusy: false,
    blackjackAction: "",
    blackjackError: "",
    blackjackLoadId: 0,
    blackjackReturnFocus: null,
    blackjackHandTimer: 0,
    walletEpoch: 0,
    leaderboard: [],
    leaderboardLoading: false,
    profileRequest: 0,
    profileReturnFocus: null,
  };

  function formatWon(value) {
    const number = Number(value);
    const amount =
      Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
    return `₩${wonFormatter.format(amount)}`;
  }

  function isValidUser(value) {
    return (
      Boolean(value) &&
      typeof value.username === "string" &&
      value.username.length > 0 &&
      value.username.length <= MAX_USERNAME &&
      Number.isInteger(value.balance) &&
      value.balance >= 0
    );
  }

  function cleanUser(value) {
    if (!isValidUser(value)) {
      return null;
    }
    return {
      username: value.username,
      balance: value.balance,
      isOwner: value.isOwner === true,
    };
  }

  function normalizeOpen(value) {
    if (!value || typeof value !== "object") {
      return null;
    }
    const id = Number(value.id);
    const cost = Number(value.cost);
    const payout = Number(value.payout);
    const createdAt = Number(value.createdAt);
    if (
      !Number.isInteger(id) ||
      id < 0 ||
      !Number.isInteger(cost) ||
      cost < 0 ||
      !Number.isInteger(payout) ||
      payout < 0 ||
      !Number.isFinite(createdAt) ||
      createdAt <= 0
    ) {
      return null;
    }
    return { id, cost, payout, createdAt };
  }

  function normalizeRecentOpens(value) {
    if (!Array.isArray(value)) {
      return [];
    }
    return value
      .map(normalizeOpen)
      .filter(Boolean)
      .slice(0, 10);
  }

  function normalizeLeaderboardEntry(value) {
    if (!isValidUser(value)) {
      return null;
    }
    const rank = Number(value.rank);
    if (!Number.isInteger(rank) || rank < 1 || rank > 10) {
      return null;
    }
    return {
      rank,
      username: value.username,
      balance: value.balance,
      isOwner: value.isOwner === true,
    };
  }

  function normalizeProfile(value) {
    if (!value || typeof value !== "object") {
      return null;
    }
    if (
      typeof value.username !== "string" ||
      value.username.length < 1 ||
      value.username.length > MAX_USERNAME
    ) {
      return null;
    }
    for (const field of ["balance", "made", "lost", "wins", "losses"]) {
      if (!Number.isInteger(value[field]) || value[field] < 0) {
        return null;
      }
    }
    const net = Number.isInteger(value.net)
      ? value.net
      : value.made - value.lost;
    const winRate =
      value.winRate === null || value.winRate === undefined
        ? null
        : Number(value.winRate);
    const lossRate =
      value.lossRate === null || value.lossRate === undefined
        ? null
        : Number(value.lossRate);
    if (
      (winRate !== null &&
        (!Number.isFinite(winRate) || winRate < 0 || winRate > 100)) ||
      (lossRate !== null &&
        (!Number.isFinite(lossRate) || lossRate < 0 || lossRate > 100))
    ) {
      return null;
    }
    return {
      username: value.username,
      balance: value.balance,
      isOwner: value.isOwner === true,
      made: value.made,
      lost: value.lost,
      net,
      wins: value.wins,
      losses: value.losses,
      winRate,
      lossRate,
    };
  }

  function isCardCode(value) {
    return typeof value === "string" && CARD_RE.test(value);
  }

  function normalizeBlackjackHand(value) {
    if (!value || typeof value !== "object") {
      return null;
    }
    const id = Number(value.id);
    const bet = Number(value.bet);
    const status = typeof value.status === "string" ? value.status : "";
    if (
      !Number.isInteger(id) ||
      id < 1 ||
      !Number.isInteger(bet) ||
      bet < 1 ||
      !BLACKJACK_STATUSES.has(status)
    ) {
      return null;
    }
    if (
      !Array.isArray(value.playerCards) ||
      value.playerCards.length < 2 ||
      value.playerCards.length > 20 ||
      !value.playerCards.every(isCardCode)
    ) {
      return null;
    }
    if (
      !Array.isArray(value.dealerCards) ||
      value.dealerCards.length < 1 ||
      value.dealerCards.length > 20 ||
      !value.dealerCards.every(isCardCode)
    ) {
      return null;
    }
    if (typeof value.dealerHidden !== "boolean") {
      return null;
    }
    const active = status === "active";
    if (active) {
      if (!value.dealerHidden || value.dealerCards.length !== 1) {
        return null;
      }
    } else if (value.dealerHidden || value.dealerCards.length < 2) {
      return null;
    }
    const playerTotal = Number(value.playerTotal);
    if (
      !Number.isInteger(playerTotal) ||
      playerTotal < 0 ||
      playerTotal > 99
    ) {
      return null;
    }
    let dealerTotal = null;
    if (active) {
      if (value.dealerTotal !== null) {
        return null;
      }
    } else {
      dealerTotal = Number(value.dealerTotal);
      if (
        !Number.isInteger(dealerTotal) ||
        dealerTotal < 0 ||
        dealerTotal > 99
      ) {
        return null;
      }
    }
    const payout = Number(value.payout);
    if (!Number.isInteger(payout) || payout < 0) {
      return null;
    }
    const createdAt = Number(value.createdAt);
    if (!Number.isFinite(createdAt) || createdAt <= 0) {
      return null;
    }
    return {
      id,
      bet,
      status,
      playerCards: value.playerCards.slice(),
      dealerCards: value.dealerCards.slice(),
      dealerHidden: value.dealerHidden,
      playerTotal,
      dealerTotal,
      payout,
      createdAt,
    };
  }

  function formatPercent(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) {
      return "0%";
    }
    return `${Number.isInteger(number) ? number : number.toFixed(1)}%`;
  }

  function normalizeMessage(value) {
    if (!value || typeof value !== "object") {
      return null;
    }
    const id = value.id;
    if (!Number.isInteger(id) || id < 1) {
      return null;
    }
    if (
      typeof value.username !== "string" ||
      value.username.length < 1 ||
      value.username.length > 40
    ) {
      return null;
    }
    if (
      typeof value.body !== "string" ||
      value.body.length < 1 ||
      value.body.length > MAX_MESSAGE
    ) {
      return null;
    }
    if (typeof value.client !== "string" || value.client.length < 1) {
      return null;
    }
    if (
      typeof value.createdAt !== "number" ||
      !Number.isFinite(value.createdAt) ||
      value.createdAt <= 0 ||
      value.createdAt >= 8640000000000000
    ) {
      return null;
    }

    let kind = "text";
    if (value.kind === "flex") {
      kind = "flex";
    } else if (EVENT_KINDS.has(value.kind)) {
      kind = value.kind;
    }

    let amount = null;
    let target = null;
    if (kind === "flex" || EVENT_KINDS.has(kind)) {
      if (!Number.isInteger(value.amount) || value.amount < 0) {
        return null;
      }
      amount = value.amount;
    }
    if (EVENT_KINDS.has(kind)) {
      if (
        typeof value.target !== "string" ||
        value.target.length < 1 ||
        value.target.length > 40
      ) {
        return null;
      }
      target = value.target;
    }

    return {
      id,
      username: value.username,
      body: value.body,
      client: value.client,
      createdAt: value.createdAt,
      kind,
      amount,
      target,
    };
  }

  function usernameProblem(name) {
    const length = Array.from(name).length;
    if (length < 2) {
      return "Usernames need at least 2 characters.";
    }
    if (length > MAX_USERNAME) {
      return "Usernames can have at most 20 characters.";
    }
    if (!USERNAME_RE.test(name)) {
      return "Start with a letter or number. Then use letters, numbers, _ . - only.";
    }
    if (RESERVED_NAMES.has(name.toLowerCase())) {
      return "That username is reserved. Pick another one.";
    }
    return "";
  }

  function passwordProblem(password) {
    const length = Array.from(password).length;
    if (length < MIN_PASSWORD) {
      return "Passwords need at least 6 characters.";
    }
    if (length > MAX_PASSWORD) {
      return "Passwords can have at most 72 characters.";
    }
    return "";
  }

  async function api(path, options = {}) {
    const { auth = true, headers: rawHeaders, ...fetchOptions } = options;
    const headers = new Headers(rawHeaders || {});
    if (auth && state.token) {
      headers.set("Authorization", `Bearer ${state.token}`);
    }

    const controller = new AbortController();
    const timer = window.setTimeout(
      () => controller.abort(),
      REQUEST_TIMEOUT_MS
    );

    try {
      let response;
      try {
        response = await fetch(API_BASE + path, {
          ...fetchOptions,
          headers,
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal,
        });
      } catch (error) {
        throw new ApiError("The server is not responding. Try again.", 0);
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
            : `The server returned an error (${response.status}).`;
        throw new ApiError(message, response.status);
      }

      if (!data || typeof data !== "object") {
        throw new ApiError("The server sent an invalid reply.", 502);
      }
      return data;
    } finally {
      window.clearTimeout(timer);
    }
  }

  /* ---------- Simple screen helpers ---------- */

  function setFormMessage(element, message) {
    element.textContent = message || "";
    element.hidden = !message;
  }

  function hideAllViews() {
    els.bootView.hidden = true;
    els.gateView.hidden = true;
    els.authView.hidden = true;
    els.siteView.hidden = true;
  }

  function showBoot() {
    state.screen = "boot";
    els.app.dataset.view = "boot";
    hideAllViews();
    els.bootView.hidden = false;
    document.title = "515";
  }

  function showGate(message = "", options = {}) {
    state.screen = "gate";
    els.app.dataset.view = "gate";
    state.gatePassword = "";
    state.user = null;
    state.recentOpens = [];
    els.ownerTag.hidden = true;
    els.ownerHint.hidden = true;
    if (!options.keepToken) {
      state.token = "";
      storeToken("");
    }
    resetChatState();
    hideAllViews();
    els.gateView.hidden = false;
    document.title = "515";
    setFormMessage(els.gateError, message);
    els.gateInput.value = "";
    els.gateInput.readOnly = false;
    els.gateSubmit.disabled = false;
    els.gateSubmit.textContent = "enter";
    window.requestAnimationFrame(() => {
      els.gateInput.focus({ preventScroll: true });
    });
  }

  function setAuthMode(mode) {
    const register = mode === "register";
    state.authMode = register ? "register" : "login";
    els.authTabLogin.classList.toggle("is-active", !register);
    els.authTabRegister.classList.toggle("is-active", register);
    els.authTabLogin.setAttribute("aria-pressed", String(!register));
    els.authTabRegister.setAttribute("aria-pressed", String(register));
    els.authConfirmField.hidden = !register;
    els.authHelp.textContent = register
      ? "2 to 20 characters. Start with a letter or number. Letters, numbers, _ . - only. Password: 6+ characters."
      : "Use the username and password for your 515 account.";
    els.authPassword.setAttribute(
      "autocomplete",
      register ? "new-password" : "current-password"
    );
  }

  function setAuthBusy(busy) {
    els.authSubmit.disabled = busy;
    els.authTabLogin.disabled = busy;
    els.authTabRegister.disabled = busy;
    els.authBack.disabled = busy;
    els.authSubmit.textContent = busy
      ? state.authMode === "register"
        ? "Creating..."
        : "Logging in..."
      : state.authMode === "register"
        ? "Create account"
        : "Log in";
  }

  function showAuth(mode = "login", message = "") {
    state.screen = "auth";
    els.app.dataset.view = "auth";
    hideAllViews();
    els.authView.hidden = false;
    document.title = "515 // log in";
    setAuthMode(mode);
    els.authUsername.value = "";
    els.authPassword.value = "";
    els.authConfirm.value = "";
    setAuthBusy(false);
    setFormMessage(els.authError, message);
    window.requestAnimationFrame(() => {
      els.authUsername.focus({ preventScroll: true });
    });
  }

  async function handleGateSubmit(event) {
    event.preventDefault();
    if (state.screen !== "gate" || els.gateSubmit.disabled) {
      return;
    }

    const password = els.gateInput.value;
    if (!password) {
      setFormMessage(els.gateError, "Type the password.");
      els.gateInput.focus({ preventScroll: true });
      return;
    }

    setFormMessage(els.gateError, "");
    els.gateSubmit.disabled = true;
    els.gateSubmit.textContent = "checking...";
    els.gateInput.readOnly = true;

    try {
      await api("/api/gate", {
        method: "POST",
        auth: false,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      state.gatePassword = password;
      els.gateInput.value = "";
      showAuth("login");
    } catch (error) {
      setFormMessage(
        els.gateError,
        error instanceof ApiError
          ? error.message
          : "Something went wrong. Try again."
      );
      els.gateInput.readOnly = false;
      els.gateInput.select();
    } finally {
      els.gateSubmit.disabled = false;
      els.gateSubmit.textContent = "enter";
      els.gateInput.readOnly = false;
    }
  }

  function handleAuthModeChange(mode) {
    if (els.authSubmit.disabled || state.authMode === mode) {
      return;
    }
    setAuthMode(mode);
    els.authPassword.value = "";
    els.authConfirm.value = "";
    setFormMessage(els.authError, "");
    els.authUsername.focus({ preventScroll: true });
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    if (state.screen !== "auth" || els.authSubmit.disabled) {
      return;
    }

    const register = state.authMode === "register";
    const username = els.authUsername.value.normalize("NFC").trim();
    const password = els.authPassword.value;
    const confirm = els.authConfirm.value;

    if (!username) {
      setFormMessage(els.authError, "Type your username.");
      els.authUsername.focus({ preventScroll: true });
      return;
    }
    if (!password) {
      setFormMessage(els.authError, "Type your password.");
      els.authPassword.focus({ preventScroll: true });
      return;
    }
    if (register) {
      const nameProblem = usernameProblem(username);
      if (nameProblem) {
        setFormMessage(els.authError, nameProblem);
        els.authUsername.focus({ preventScroll: true });
        return;
      }
      const passProblem = passwordProblem(password);
      if (passProblem) {
        setFormMessage(els.authError, passProblem);
        els.authPassword.focus({ preventScroll: true });
        return;
      }
      if (password !== confirm) {
        setFormMessage(els.authError, "The passwords do not match.");
        els.authConfirm.focus({ preventScroll: true });
        return;
      }
    }

    setFormMessage(els.authError, "");
    setAuthBusy(true);

    try {
      const data = await api(register ? "/api/register" : "/api/login", {
        method: "POST",
        auth: false,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gate: state.gatePassword,
          username,
          password,
        }),
      });

      if (
        typeof data.token !== "string" ||
        !/^[a-f0-9]{64}$/i.test(data.token) ||
        !isValidUser(data.user)
      ) {
        throw new ApiError("The server sent an invalid reply.", 502);
      }

      state.gatePassword = "";
      enterSite({
        token: data.token,
        user: data.user,
        recentOpens: data.recentOpens,
      });
    } catch (error) {
      if (
        error instanceof ApiError &&
        error.status === 403 &&
        /site password/i.test(error.message)
      ) {
        showGate("Enter the site password again.");
        return;
      }
      setFormMessage(
        els.authError,
        error instanceof ApiError
          ? error.message
          : "Something went wrong. Try again."
      );
      els.authPassword.value = "";
      els.authConfirm.value = "";
      els.authPassword.focus({ preventScroll: true });
    } finally {
      setAuthBusy(false);
    }
  }

  /* ---------- Site, wons and tabs ---------- */

  function renderGambleButton() {
    for (const key of Object.keys(PACKS)) {
      const pack = PACKS[key];
      const button = els.openPackButtons[key];
      if (state.openingPack) {
        button.disabled = true;
        button.textContent =
          state.openingPack === key ? "Opening..." : `Open ${key} pack (-${formatWon(pack.cost)})`;
        continue;
      }
      if (state.flipping) {
        button.disabled = true;
        button.textContent = "Flipping coin...";
        continue;
      }
      if (!state.user || state.user.balance < pack.cost) {
        button.disabled = true;
        button.textContent = `Not enough wons (need ${formatWon(pack.cost)})`;
      } else {
        button.disabled = false;
        button.textContent = `Open ${key} pack (-${formatWon(pack.cost)})`;
      }
    }
  }

  function updateAccountUi() {
    const balance = state.user ? state.user.balance : 0;
    const isOwner = Boolean(state.user && state.user.isOwner);
    els.walletAmount.textContent = formatWon(balance);
    const username = state.user ? state.user.username : "";
    els.currentUsername.textContent = username;
    if (username) {
      els.currentUsername.dataset.profileUser = username;
    } else {
      delete els.currentUsername.dataset.profileUser;
    }
    els.ownerTag.hidden = !isOwner;
    els.ownerHint.hidden = !isOwner;
    els.gambleBalances["515"].textContent = formatWon(balance);
    els.gambleBalances["777"].textContent = formatWon(balance);
    els.flipBalance.textContent = formatWon(balance);
    els.blackjackLauncherBalance.textContent = formatWon(balance);
    els.blackjackBalance.textContent = formatWon(balance);
    renderGambleButton();
    renderFlipButton();
    renderBlackjackLauncher();
  }

  function enterSite(data) {
    state.token = data.token || state.token;
    storeToken(state.token);
    state.user = cleanUser(data.user) || {
      username: data.user.username,
      balance: data.user.balance,
      isOwner: false,
    };
    state.recentOpens = normalizeRecentOpens(data.recentOpens);
    state.screen = "site";
    els.app.dataset.view = "site";
    hideAllViews();
    els.siteView.hidden = false;
    updateAccountUi();
    renderPackHistory();
    setTab("chat");
    resetChatState();
    document.title = "515 // chat";
    pollMessages(state.generation);
  }

  function handleLogout() {
    if (state.token) {
      api("/api/logout", { method: "POST" }).catch(() => {});
    }
    showGate();
  }

  function expireSession(message) {
    showGate(message);
  }

  function setTab(tab) {
    if (!TABS.includes(tab)) {
      tab = "chat";
    }
    state.tab = tab;
    for (const button of els.sideTabs) {
      const active = button.dataset.tab === tab;
      button.classList.toggle("is-active", active);
      if (active) {
        button.setAttribute("aria-current", "page");
      } else {
        button.removeAttribute("aria-current");
      }
    }
    for (const name of TABS) {
      els.panels[name].hidden = name !== tab;
    }
    document.title = tab === "chat" ? "515 // chat" : `515 // ${tab}`;
    if (tab === "chat") {
      setUnread(0);
      window.requestAnimationFrame(() => {
        if (state.screen === "site" && state.tab === "chat") {
          scrollToBottom();
        }
      });
    }
    if (tab === "leaderboards" && state.screen === "site") {
      loadLeaderboard();
    }
  }

  function setGambleTab(tab) {
    if (!GAMBLE_TABS.includes(tab)) {
      tab = "games";
    }
    state.gambleTab = tab;
    for (const button of els.gambleTabButtons) {
      const active = button.dataset.gambleTab === tab;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-selected", String(active));
      button.tabIndex = active ? 0 : -1;
    }
    for (const name of GAMBLE_TABS) {
      els.gamblePanels[name].hidden = name !== tab;
    }
  }

  function resetChatState() {
    state.generation += 1;
    state.walletEpoch += 1;
    window.clearTimeout(state.pollTimer);
    state.pollTimer = 0;
    state.pollInFlight = false;
    state.sending = false;
    state.unread = 0;
    state.messages.clear();
    state.elements.clear();
    state.lastId = 0;
    state.total = 0;
    state.hasLoadedOnce = false;
    state.online = "connecting";

    els.messageFeed.replaceChildren();
    els.messageFeed.scrollTop = 0;
    els.messageInput.value = "";
    els.sendButton.setAttribute("aria-busy", "false");
    els.sendLabel.textContent = "SEND";
    hideComposerError();
    hideCommandReply();
    resizeComposer();
    setUnread(0);
    setOnline("connecting", { refreshEmpty: false });
    updateMessageCount();
    updateEmptyState();
    updateComposerState();
    hideGambleMessages();
    hideFlipMessages();
    resetFlipCoin();
    els.flipForm.reset();
    state.openingPack = false;
    state.flipping = false;
    renderGambleButton();
    renderFlipButton();
    closeBlackjack({ restoreFocus: false });
    window.clearTimeout(state.blackjackHandTimer);
    state.blackjackLoadId += 1;
    state.blackjackHand = null;
    state.blackjackLoading = false;
    state.blackjackBusy = false;
    state.blackjackAction = "";
    state.blackjackError = "";
    state.blackjackReturnFocus = null;
    els.blackjackBetForm.reset();
    setFormMessage(els.blackjackError, "");
    setGambleTab("games");
    renderBlackjackUi();
    state.leaderboard = [];
    state.leaderboardLoading = false;
    els.leaderboardBody.replaceChildren();
    els.leaderboardEmpty.hidden = true;
    setFormMessage(els.leaderboardError, "");
    els.leaderboardRefresh.disabled = false;
    closeProfile({ restoreFocus: false });
  }

  /* ---------- Gamble ---------- */

  function hideGambleError(packKey) {
    setFormMessage(els.gambleErrors[packKey], "");
  }

  function showGambleError(packKey, message) {
    setFormMessage(els.gambleErrors[packKey], message);
  }

  function hideGambleMessages() {
    for (const key of Object.keys(PACKS)) {
      hideGambleError(key);
      const result = els.packResults[key];
      result.hidden = true;
      result.textContent = "";
      result.removeAttribute("data-outcome");
    }
  }

  function packNameFromCost(cost) {
    for (const key of Object.keys(PACKS)) {
      if (PACKS[key].cost === cost) {
        return PACKS[key].name;
      }
    }
    return "pack";
  }

  function renderPackHistory() {
    els.packHistory.replaceChildren();
    if (!state.recentOpens.length) {
      const empty = document.createElement("li");
      empty.className = "pack-history-empty";
      empty.textContent = "No packs opened yet.";
      els.packHistory.append(empty);
      return;
    }
    for (const open of state.recentOpens) {
      const item = document.createElement("li");
      const name = document.createElement("span");
      name.textContent = packNameFromCost(open.cost);
      const payout = document.createElement("span");
      payout.className = `history-payout${open.payout === 0 ? " is-zero" : ""}`;
      payout.textContent = `+${formatWon(open.payout)}`;
      const date = document.createElement("span");
      date.className = "history-date";
      date.textContent = openTimeFormatter.format(new Date(open.createdAt));
      item.append(name, payout, date);
      els.packHistory.append(item);
    }
  }

  function showPackResult(packKey, payout, balance) {
    const pack = PACKS[packKey];
    const difference = payout - pack.cost;
    let outcome = "loss";
    if (payout > pack.cost) {
      outcome = "win";
    } else if (payout === pack.cost) {
      outcome = "even";
    }

    const headline =
      payout === 0 ? "Empty pack. You got ₩0." : `You got ${formatWon(payout)}!`;
    let detail = `You lost ${formatWon(-difference)}.`;
    if (difference > 0) {
      detail = `You won ${formatWon(difference)}.`;
    } else if (difference === 0) {
      detail = "You broke even.";
    }

    const title = document.createElement("b");
    title.textContent = headline;
    const copy = document.createElement("span");
    copy.textContent = `${detail} Your balance is ${formatWon(balance)}.`;
    const result = els.packResults[packKey];
    result.replaceChildren(title, copy);
    result.dataset.outcome = outcome;
    result.hidden = false;
  }

  async function handleOpenPack(packKey) {
    const pack = PACKS[packKey];
    if (
      !pack ||
      state.screen !== "site" ||
      state.openingPack ||
      state.flipping ||
      !state.user
    ) {
      return;
    }
    if (state.user.balance < pack.cost) {
      showGambleError(
        packKey,
        `Not enough wons. A ${pack.name} costs ${formatWon(pack.cost)}.`
      );
      return;
    }

    state.walletEpoch += 1;
    state.openingPack = packKey;
    hideGambleMessages();
    hideFlipMessages();
    resetFlipCoin();
    renderGambleButton();
    renderFlipButton();

    try {
      const data = await api("/api/gamble/open", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pack: packKey }),
      });
      if (
        !data ||
        !Number.isInteger(data.balance) ||
        data.balance < 0 ||
        !Number.isInteger(data.payout) ||
        data.payout < 0
      ) {
        throw new ApiError("The server sent an invalid reply.", 502);
      }

      state.user.balance = data.balance;
      const open = normalizeOpen(data.open);
      if (open) {
        state.recentOpens.unshift(open);
        state.recentOpens = state.recentOpens.slice(0, 10);
      }

      updateAccountUi();
      renderPackHistory();
      showPackResult(packKey, data.payout, data.balance);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        expireSession("Your session ended. Enter the site password again.");
        return;
      }
      showGambleError(
        packKey,
        error instanceof ApiError
          ? error.message
          : "Something went wrong. Try again."
      );
    } finally {
      state.openingPack = false;
      renderGambleButton();
      renderFlipButton();
    }
  }

  function delay(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function parseBetAmount(raw) {
    const compact = String(raw || "").replace(/,/g, "").trim();
    if (!/^\d{1,12}$/.test(compact)) {
      return null;
    }
    const amount = Number(compact);
    if (!Number.isSafeInteger(amount) || amount < 1) {
      return null;
    }
    return amount;
  }

  function hideFlipMessages() {
    setFormMessage(els.flipError, "");
    els.flipResult.hidden = true;
    els.flipResult.textContent = "";
    els.flipResult.removeAttribute("data-outcome");
  }

  function resetFlipCoin() {
    els.flipCoin.classList.remove("is-flipping");
    els.flipCoin.removeAttribute("data-side");
    els.flipCoinFace.textContent = "?";
  }

  function renderFlipButton() {
    els.flipButton.disabled = state.flipping || state.openingPack;
    els.flipButton.textContent = state.flipping ? "Flipping..." : "Flip coin";
  }

  function showFlipResult(data) {
    const landed = data.landed === "heads" ? "Heads" : "Tails";
    const picked = data.side === "heads" ? "heads" : "tails";
    const amount = formatWon(data.amount);
    const title = document.createElement("b");
    const copy = document.createElement("span");
    if (data.win) {
      title.textContent = `It landed on ${landed}! You win!`;
      copy.textContent = `You won ${formatWon(data.payout)} (double your ${amount} bet, ${formatWon(data.amount)} profit). Your balance is ${formatWon(data.balance)}.`;
    } else {
      title.textContent = `It landed on ${landed}. You lose.`;
      copy.textContent = `You picked ${picked}. You lost ${amount}. Your balance is ${formatWon(data.balance)}.`;
    }
    els.flipResult.replaceChildren(title, copy);
    els.flipResult.dataset.outcome = data.win ? "win" : "loss";
    els.flipResult.hidden = false;
    els.flipCoin.dataset.side = data.landed;
    els.flipCoinFace.textContent = data.landed.toUpperCase();
  }

  async function handleFlipSubmit(event) {
    event.preventDefault();
    if (
      state.screen !== "site" ||
      state.flipping ||
      state.openingPack ||
      !state.user
    ) {
      return;
    }

    const amount = parseBetAmount(els.flipAmount.value);
    if (amount === null) {
      setFormMessage(els.flipError, "Use a whole number of wons above 0, like 100.");
      els.flipAmount.focus({ preventScroll: true });
      return;
    }

    const picked = els.flipForm.querySelector('input[name="side"]:checked');
    if (!picked) {
      setFormMessage(els.flipError, "Pick heads or tails.");
      return;
    }

    if (state.user.balance < amount) {
      setFormMessage(
        els.flipError,
        `Not enough wons. You have ${formatWon(state.user.balance)}.`
      );
      return;
    }

    state.walletEpoch += 1;
    state.flipping = true;
    hideGambleMessages();
    hideFlipMessages();
    renderFlipButton();
    renderGambleButton();
    els.flipCoin.classList.remove("is-flipping");
    void els.flipCoin.offsetWidth;
    els.flipCoin.classList.add("is-flipping");
    els.flipCoin.removeAttribute("data-side");
    els.flipCoinFace.textContent = "?";

    try {
      const [data] = await Promise.all([
        api("/api/gamble/flip", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ amount, side: picked.value }),
        }),
        delay(650),
      ]);

      if (
        !data ||
        typeof data.win !== "boolean" ||
        (data.landed !== "heads" && data.landed !== "tails") ||
        !Number.isInteger(data.amount) ||
        data.amount < 1 ||
        !Number.isInteger(data.payout) ||
        data.payout < 0 ||
        !Number.isInteger(data.balance) ||
        data.balance < 0
      ) {
        throw new ApiError("The server sent an invalid reply.", 502);
      }

      state.user.balance = data.balance;
      updateAccountUi();
      showFlipResult(data);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        expireSession("Your session ended. Enter the site password again.");
        return;
      }
      setFormMessage(
        els.flipError,
        error instanceof ApiError
          ? error.message
          : "Something went wrong. Try again."
      );
      resetFlipCoin();
    } finally {
      state.flipping = false;
      els.flipCoin.classList.remove("is-flipping");
      renderFlipButton();
      renderGambleButton();
    }
  }

  /* ---------- Blackjack pixel art and table ---------- */

  const PIXEL_HAND_COLORS = {
    outline: "#2b1726",
    dark: "#a34e49",
    mid: "#cf7a63",
    light: "#e9a67a",
    hi: "#f8cda2",
    cuffDark: "#252a42",
    cuff: "#3e476f",
    cuffHi: "#6b76aa",
  };

  const PIXEL_HAND_RECTS = [
    [5, 5, 6, 12, "outline"],
    [10, 2, 6, 13, "outline"],
    [15, 3, 6, 13, "outline"],
    [20, 7, 6, 10, "outline"],
    [1, 10, 8, 7, "outline"],
    [5, 10, 21, 12, "outline"],
    [10, 21, 11, 6, "outline"],
    [9, 26, 14, 6, "outline"],
    [6, 6, 4, 10, "mid"],
    [11, 3, 4, 12, "mid"],
    [16, 4, 4, 12, "mid"],
    [21, 8, 4, 8, "mid"],
    [2, 11, 5, 4, "mid"],
    [6, 6, 4, 2, "hi"],
    [6, 8, 2, 8, "light"],
    [11, 3, 4, 2, "hi"],
    [11, 5, 2, 10, "light"],
    [16, 4, 4, 2, "hi"],
    [16, 6, 2, 10, "light"],
    [21, 8, 4, 2, "hi"],
    [21, 10, 2, 6, "light"],
    [2, 11, 4, 2, "hi"],
    [2, 13, 2, 2, "light"],
    [6, 11, 19, 10, "mid"],
    [6, 11, 13, 2, "light"],
    [7, 13, 8, 4, "hi"],
    [11, 16, 5, 1, "dark"],
    [20, 14, 5, 7, "dark"],
    [8, 19, 12, 2, "dark"],
    [11, 21, 9, 5, "mid"],
    [11, 21, 2, 5, "light"],
    [18, 22, 2, 4, "dark"],
    [10, 27, 12, 5, "cuff"],
    [10, 27, 12, 1, "cuffHi"],
    [10, 29, 12, 1, "cuffDark"],
  ];

  const RANK_GLYPHS = {
    A: [".X.", "X.X", "XXX", "X.X", "X.X"],
    "2": ["XX.", "..X", ".X.", "X..", "XXX"],
    "3": ["XXX", "..X", ".XX", "..X", "XXX"],
    "4": ["X.X", "X.X", "XXX", "..X", "..X"],
    "5": ["XXX", "X..", "XXX", "..X", "XXX"],
    "6": ["XXX", "X..", "XXX", "X.X", "XXX"],
    "7": ["XXX", "..X", ".X.", ".X.", ".X."],
    "8": ["XXX", "X.X", "XXX", "X.X", "XXX"],
    "9": ["XXX", "X.X", "XXX", "..X", "XXX"],
    "1": [".X.", "XX.", ".X.", ".X.", "XXX"],
    "0": ["XXX", "X.X", "X.X", "X.X", "XXX"],
    J: ["XXX", "..X", "..X", "X.X", ".X."],
    Q: ["XXX", "X.X", "X.X", "XXX", "..X"],
    K: ["X.X", "X.X", "XX.", "X.X", "X.X"],
  };

  const SUIT_PATTERNS = {
    H: [".XX.XX.", "XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX..", "...X..."],
    D: ["...X...", "..XXX..", ".XXXXX.", "XXXXXXX", ".XXXXX.", "..XXX..", "...X..."],
    S: ["...X...", "..XXX..", ".XXXXX.", "XXXXXXX", ".XXXXX.", "...X...", "..XXX.."],
    C: ["..XXX..", "..XXX..", ".XXXXX.", "XXX.XXX", "XXXXXXX", "..XXX..", "...X..."],
  };

  const SUIT_NAMES = {
    S: "spades",
    H: "hearts",
    D: "diamonds",
    C: "clubs",
  };

  const PIP_LAYOUTS = {
    "2": [
      [21, 18],
      [21, 45],
    ],
    "3": [
      [21, 14],
      [21, 31],
      [21, 48],
    ],
    "4": [
      [14, 16],
      [29, 16],
      [14, 43],
      [29, 43],
    ],
    "5": [
      [14, 16],
      [29, 16],
      [21, 30],
      [14, 44],
      [29, 44],
    ],
    "6": [
      [14, 14],
      [29, 14],
      [14, 31],
      [29, 31],
      [14, 48],
      [29, 48],
    ],
    "7": [
      [14, 14],
      [29, 14],
      [21, 23],
      [14, 31],
      [29, 31],
      [14, 48],
      [29, 48],
    ],
    "8": [
      [14, 14],
      [29, 14],
      [21, 23],
      [14, 31],
      [29, 31],
      [21, 39],
      [14, 48],
      [29, 48],
    ],
    "9": [
      [14, 13],
      [29, 13],
      [14, 24],
      [29, 24],
      [21, 31],
      [14, 38],
      [29, 38],
      [14, 49],
      [29, 49],
    ],
    "10": [
      [14, 16],
      [29, 16],
      [21, 22],
      [14, 25],
      [29, 25],
      [14, 35],
      [29, 35],
      [21, 39],
      [14, 44],
      [29, 44],
    ],
  };

  function pixelHandSvg() {
    const rects = PIXEL_HAND_RECTS.map(
      ([x, y, width, height, color]) =>
        `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${PIXEL_HAND_COLORS[color]}"/>`
    ).join("");
    return `<svg class="pixel-hand" viewBox="0 0 32 32" shape-rendering="crispEdges" aria-hidden="true" focusable="false">${rects}</svg>`;
  }

  function svgPattern(x, y, scale, rows, color) {
    let out = "";
    for (let ry = 0; ry < rows.length; ry += 1) {
      const row = rows[ry];
      let start = -1;
      for (let rx = 0; rx <= row.length; rx += 1) {
        const on = rx < row.length && row[rx] === "X";
        if (on && start < 0) {
          start = rx;
        }
        if (!on && start >= 0) {
          out += `<rect x="${x + start * scale}" y="${y + ry * scale}" width="${
            (rx - start) * scale
          }" height="${scale}" fill="${color}"/>`;
          start = -1;
        }
      }
    }
    return out;
  }

  function svgGlyph(text, x, y, scale, color) {
    let out = "";
    let cursor = x;
    for (const char of String(text)) {
      const rows = RANK_GLYPHS[char];
      if (!rows) {
        continue;
      }
      out += svgPattern(cursor, y, scale, rows, color);
      cursor += (rows[0].length + 1) * scale;
    }
    return out;
  }

  function cardCornerMarkup(rank, suit, color) {
    const single = rank.length === 1;
    const suitX = single ? 4 : 7;
    return (
      svgGlyph(rank, 4, 4, 2, color) +
      svgPattern(suitX, 17, 1, SUIT_PATTERNS[suit], color)
    );
  }

  function faceCardMarkup(suit, color) {
    const clothes = suit === "H" || suit === "D" ? "#c62b2d" : "#3d3f79";
    const gold = "#e8b63b";
    const skin = "#f2c39c";
    const shade = "#d99a76";
    return [
      `<rect x="11" y="19" width="28" height="35" fill="#1c1722"/>`,
      `<rect x="13" y="21" width="24" height="31" fill="#efe2c6"/>`,
      `<rect x="17" y="24" width="16" height="3" fill="${gold}"/>`,
      `<rect x="17" y="21" width="3" height="3" fill="${gold}"/>`,
      `<rect x="23" y="20" width="4" height="4" fill="${gold}"/>`,
      `<rect x="30" y="21" width="3" height="3" fill="${gold}"/>`,
      `<rect x="24" y="23" width="2" height="2" fill="${color}"/>`,
      `<rect x="17" y="28" width="2" height="12" fill="#5a342c"/>`,
      `<rect x="31" y="28" width="2" height="12" fill="#5a342c"/>`,
      `<rect x="19" y="28" width="12" height="10" fill="${skin}"/>`,
      `<rect x="19" y="36" width="12" height="2" fill="${shade}"/>`,
      `<rect x="21" y="31" width="2" height="2" fill="#1c1722"/>`,
      `<rect x="27" y="31" width="2" height="2" fill="#1c1722"/>`,
      `<rect x="24" y="34" width="2" height="2" fill="${shade}"/>`,
      `<rect x="22" y="37" width="6" height="1" fill="#8b2b2b"/>`,
      `<rect x="15" y="40" width="20" height="12" fill="${clothes}"/>`,
      `<rect x="15" y="40" width="20" height="2" fill="${gold}"/>`,
      `<rect x="20" y="42" width="10" height="4" fill="#f7f1e1"/>`,
      `<rect x="24" y="44" width="2" height="8" fill="${gold}"/>`,
      `<rect x="17" y="45" width="2" height="2" fill="${gold}"/>`,
      `<rect x="31" y="45" width="2" height="2" fill="${gold}"/>`,
    ].join("");
  }

  function cardFaceSvg(code) {
    const rank = code.slice(0, -1);
    const suit = code.slice(-1);
    const red = suit === "H" || suit === "D";
    const color = red ? "#d3262a" : "#1c1722";
    let center = "";
    if (rank === "A") {
      center = svgPattern(18, 28, 2, SUIT_PATTERNS[suit], color);
    } else if (rank === "J" || rank === "Q" || rank === "K") {
      center = faceCardMarkup(suit, color);
    } else if (PIP_LAYOUTS[rank]) {
      center = PIP_LAYOUTS[rank]
        .map(([x, y]) => svgPattern(x, y, 1, SUIT_PATTERNS[suit], color))
        .join("");
    }
    const corner = cardCornerMarkup(rank, suit, color);
    return `<svg class="bj-card-svg" viewBox="0 0 50 70" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><rect x="0" y="0" width="50" height="70" fill="#1c1722"/><rect x="2" y="2" width="46" height="66" fill="#fbf6e8"/>${corner}<g transform="rotate(180 25 35)">${corner}</g>${center}</svg>`;
  }

  function cardBackSvg() {
    const gold = "#f2c14e";
    const pattern = [
      svgPattern(18, 28, 2, SUIT_PATTERNS.D, gold),
      svgPattern(8, 12, 1, SUIT_PATTERNS.D, gold),
      svgPattern(35, 12, 1, SUIT_PATTERNS.D, gold),
      svgPattern(8, 51, 1, SUIT_PATTERNS.D, gold),
      svgPattern(35, 51, 1, SUIT_PATTERNS.D, gold),
    ].join("");
    return `<svg class="bj-card-svg" viewBox="0 0 50 70" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><rect x="0" y="0" width="50" height="70" fill="#1c1722"/><rect x="2" y="2" width="46" height="66" fill="#7a1c2a"/><rect x="5" y="5" width="40" height="60" fill="#a12636"/><rect x="7" y="7" width="36" height="56" fill="#8d1e2e"/>${pattern}</svg>`;
  }

  function cardLabel(code) {
    const rank = code.slice(0, -1);
    const suit = code.slice(-1);
    const names = { A: "Ace", J: "Jack", Q: "Queen", K: "King" };
    return `${names[rank] || rank} of ${SUIT_NAMES[suit] || "cards"}`;
  }

  function createBlackjackCardElement(code, faceUp, options = {}) {
    const card = document.createElement("div");
    card.className = "bj-card";
    if (options.enter) {
      card.classList.add("is-enter");
    }
    if (options.late) {
      card.classList.add("is-late");
    }
    if (options.reveal) {
      card.classList.add("is-reveal");
    }
    card.innerHTML = faceUp ? cardFaceSvg(code) : cardBackSvg();
    return card;
  }

  function renderBlackjackLauncher() {
    if (!els.blackjackOpenButton) {
      return;
    }
    const active = Boolean(
      state.blackjackHand && state.blackjackHand.status === "active"
    );
    els.blackjackOpenButton.textContent = active
      ? "Resume blackjack hand"
      : "Play blackjack";
    els.blackjackLauncherNote.textContent = active
      ? "You have a hand in progress at the dealer's table."
      : "Opens at the dealer's pixel table. You can leave any time.";
  }

  function animateDealerHand() {
    if (!els.blackjackDealerHand) {
      return;
    }
    els.blackjackDealerHand.classList.remove("is-dealing");
    void els.blackjackDealerHand.offsetWidth;
    els.blackjackDealerHand.classList.add("is-dealing");
    window.clearTimeout(state.blackjackHandTimer);
    state.blackjackHandTimer = window.setTimeout(() => {
      els.blackjackDealerHand.classList.remove("is-dealing");
    }, 520);
  }

  function blackjackResultText(hand) {
    const bet = formatWon(hand.bet);
    const won = formatWon(Math.max(0, hand.payout - hand.bet));
    switch (hand.status) {
      case "player_blackjack":
        return `BLACKJACK! You win ${won}.`;
      case "dealer_blackjack":
        return `Dealer has blackjack. You lose ${bet}.`;
      case "win":
        return `You win ${won}!`;
      case "push":
        return `Push. Your ${bet} bet is returned.`;
      case "bust":
        return `Bust! You lose ${bet}.`;
      case "lose":
        return `Dealer wins. You lose ${bet}.`;
      default:
        return "";
    }
  }

  function blackjackMessageText() {
    if (state.blackjackLoading) {
      return "Shuffling the deck...";
    }
    if (state.blackjackBusy) {
      if (state.blackjackAction === "deal") {
        return "Dealing...";
      }
      if (state.blackjackAction === "hit") {
        return "Hit me...";
      }
      return "Dealer's turn...";
    }
    const hand = state.blackjackHand;
    if (!hand) {
      return "Place your bet.";
    }
    if (hand.status === "active") {
      return "Your turn. Hit or stand.";
    }
    return blackjackResultText(hand);
  }

  function blackjackOutcomeKind(hand) {
    if (!hand || hand.status === "active") {
      return "neutral";
    }
    if (hand.status === "win" || hand.status === "player_blackjack") {
      return "win";
    }
    if (hand.status === "push") {
      return "push";
    }
    return "lose";
  }

  function renderBlackjackCards(anim = {}) {
    const hand = state.blackjackHand;
    els.blackjackDealerCards.replaceChildren();
    els.blackjackPlayerCards.replaceChildren();
    if (!hand) {
      els.blackjackDealerTotal.textContent = "—";
      els.blackjackPlayerTotal.textContent = "—";
      els.blackjackDealerTotal.dataset.bust = "false";
      els.blackjackPlayerTotal.dataset.bust = "false";
      els.blackjackDealerCards.setAttribute("aria-label", "Dealer cards: none");
      els.blackjackPlayerCards.setAttribute("aria-label", "Your cards: none");
      return;
    }

    const allEnter = anim.allEnter === true;
    const reveal = anim.revealDealer === true;
    hand.playerCards.forEach((code, index) => {
      const isNew =
        allEnter ||
        (Number.isInteger(anim.playerNewFrom) && index >= anim.playerNewFrom);
      els.blackjackPlayerCards.append(
        createBlackjackCardElement(code, true, {
          enter: isNew,
          late: !allEnter && isNew,
        })
      );
    });

    const dealerFaces = hand.dealerCards.slice();
    if (hand.dealerHidden) {
      dealerFaces.push(null);
    }
    dealerFaces.forEach((code, index) => {
      let enter = allEnter;
      let revealCard = false;
      if (reveal && index === 1) {
        revealCard = true;
      } else if (reveal && index >= 2) {
        enter = true;
      }
      els.blackjackDealerCards.append(
        createBlackjackCardElement(code, code !== null, {
          enter: enter && !revealCard,
          reveal: revealCard,
        })
      );
    });

    els.blackjackDealerTotal.textContent = hand.dealerHidden
      ? "?"
      : String(hand.dealerTotal);
    els.blackjackPlayerTotal.textContent = String(hand.playerTotal);
    els.blackjackDealerTotal.dataset.bust =
      !hand.dealerHidden && hand.dealerTotal > 21 ? "true" : "false";
    els.blackjackPlayerTotal.dataset.bust =
      hand.playerTotal > 21 ? "true" : "false";
    const dealerNames = hand.dealerHidden
      ? hand.dealerCards.map(cardLabel).concat("one face-down card")
      : hand.dealerCards.map(cardLabel);
    els.blackjackDealerCards.setAttribute(
      "aria-label",
      `Dealer cards: ${dealerNames.join(", ")}`
    );
    els.blackjackPlayerCards.setAttribute(
      "aria-label",
      `Your cards: ${hand.playerCards.map(cardLabel).join(", ")}`
    );
  }

  function renderBlackjackUi(anim = {}) {
    const hand = state.blackjackHand;
    const active = Boolean(hand && hand.status === "active");
    const finished = Boolean(hand && hand.status !== "active");
    const loading = state.blackjackLoading;
    const busy = state.blackjackBusy;
    const action = state.blackjackAction;

    renderBlackjackCards(anim);
    els.blackjackMessage.textContent = blackjackMessageText();
    let tone = "neutral";
    if (!loading && !busy) {
      if (active) {
        tone = "active";
      } else if (finished) {
        tone = blackjackOutcomeKind(hand);
      }
    }
    els.blackjackMessage.dataset.outcome = tone;
    els.blackjackModal.dataset.hand = active
      ? "active"
      : finished
        ? "done"
        : "idle";

    setFormMessage(els.blackjackError, state.blackjackError);

    const showBet = !loading && !active && !(busy && action === "deal");
    els.blackjackBetForm.hidden = !showBet;
    els.blackjackActions.hidden = !active;
    els.blackjackBet.disabled = busy || loading;
    els.blackjackDeal.disabled = busy || loading;
    els.blackjackDeal.textContent = loading
      ? "LOADING..."
      : busy && action === "deal"
        ? "DEALING..."
        : finished
          ? "DEAL AGAIN"
          : "DEAL";
    for (const chip of els.blackjackChipButtons) {
      chip.disabled = busy || loading;
    }
    els.blackjackHit.disabled = busy || loading || !active;
    els.blackjackStand.disabled = busy || loading || !active;
    els.blackjackHit.textContent = busy && action === "hit" ? "HITTING..." : "HIT";
    els.blackjackStand.textContent =
      busy && action === "stand" ? "STANDING..." : "STAND";
    els.blackjackBalance.textContent = formatWon(
      state.user ? state.user.balance : 0
    );
    els.blackjackLeave.disabled = false;
    renderBlackjackLauncher();
  }

  function openBlackjack() {
    if (state.screen !== "site" || !state.user) {
      return;
    }
    state.blackjackOpen = true;
    state.blackjackReturnFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    state.blackjackError = "";
    els.blackjackModal.hidden = false;
    renderBlackjackUi();
    if (!state.blackjackBusy) {
      loadBlackjackTable();
    }
    window.requestAnimationFrame(() => {
      if (state.blackjackOpen) {
        els.blackjackLeave.focus({ preventScroll: true });
      }
    });
  }

  function closeBlackjack(options = {}) {
    const restoreFocus = options.restoreFocus !== false;
    if (!state.blackjackOpen && els.blackjackModal.hidden) {
      return;
    }
    state.blackjackOpen = false;
    els.blackjackModal.hidden = true;
    state.blackjackError = "";
    window.clearTimeout(state.blackjackHandTimer);
    if (els.blackjackDealerHand) {
      els.blackjackDealerHand.classList.remove("is-dealing");
    }
    renderBlackjackLauncher();
    const target = state.blackjackReturnFocus;
    state.blackjackReturnFocus = null;
    if (
      restoreFocus &&
      target &&
      document.contains(target) &&
      typeof target.focus === "function"
    ) {
      target.focus({ preventScroll: true });
    }
  }

  async function loadBlackjackTable() {
    if (state.screen !== "site" || !state.user) {
      return;
    }
    state.blackjackLoadId += 1;
    const requestId = state.blackjackLoadId;
    state.blackjackLoading = true;
    state.blackjackError = "";
    if (state.blackjackOpen) {
      renderBlackjackUi();
    }
    try {
      const data = await api("/api/gamble/blackjack");
      if (requestId !== state.blackjackLoadId || state.screen !== "site") {
        return;
      }
      if (
        !data ||
        !Number.isInteger(data.balance) ||
        data.balance < 0
      ) {
        throw new ApiError("The server sent an invalid reply.", 502);
      }
      let hand = null;
      if (data.hand !== null && data.hand !== undefined) {
        hand = normalizeBlackjackHand(data.hand);
        if (!hand) {
          throw new ApiError("The server sent an invalid reply.", 502);
        }
      }
      state.blackjackLoading = false;
      state.user.balance = data.balance;
      state.blackjackHand = hand;
      updateAccountUi();
      if (state.blackjackOpen) {
        renderBlackjackUi();
      } else {
        renderBlackjackLauncher();
      }
    } catch (error) {
      if (requestId !== state.blackjackLoadId) {
        return;
      }
      state.blackjackLoading = false;
      if (error instanceof ApiError && error.status === 401) {
        expireSession("Your session ended. Enter the site password again.");
        return;
      }
      state.blackjackError =
        error instanceof ApiError
          ? error.message
          : "Something went wrong. Try again.";
      if (state.blackjackOpen) {
        renderBlackjackUi();
      }
    }
  }

  function handleBlackjackChip(chip) {
    if (state.blackjackBusy || state.blackjackLoading || !state.user) {
      return;
    }
    const value =
      chip === "max"
        ? state.user.balance
        : Number(chip);
    if (!Number.isSafeInteger(value) || value < 1) {
      return;
    }
    els.blackjackBet.value = String(value);
    state.blackjackError = "";
    setFormMessage(els.blackjackError, "");
  }

  async function handleBlackjackDeal(event) {
    event.preventDefault();
    if (
      state.screen !== "site" ||
      !state.user ||
      state.blackjackLoading ||
      state.blackjackBusy
    ) {
      return;
    }
    const amount = parseBetAmount(els.blackjackBet.value);
    if (amount === null) {
      state.blackjackError = "Use a whole number of wons above 0, like 100.";
      renderBlackjackUi();
      els.blackjackBet.focus({ preventScroll: true });
      return;
    }
    if (state.user.balance < amount) {
      state.blackjackError = `Not enough wons. You have ${formatWon(
        state.user.balance
      )}.`;
      renderBlackjackUi();
      els.blackjackBet.focus({ preventScroll: true });
      return;
    }

    state.walletEpoch += 1;
    state.blackjackBusy = true;
    state.blackjackAction = "deal";
    state.blackjackError = "";
    state.blackjackHand = null;
    renderBlackjackUi();
    animateDealerHand();

    try {
      const [data] = await Promise.all([
        api("/api/gamble/blackjack/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bet: amount }),
        }),
        delay(480),
      ]);
      const hand = normalizeBlackjackHand(data && data.hand);
      if (
        !hand ||
        !Number.isInteger(data.balance) ||
        data.balance < 0
      ) {
        throw new ApiError("The server sent an invalid reply.", 502);
      }
      state.blackjackBusy = false;
      state.blackjackAction = "";
      state.blackjackHand = hand;
      state.user.balance = data.balance;
      state.blackjackError = "";
      updateAccountUi();
      renderBlackjackUi({
        allEnter: true,
        revealDealer: hand.status !== "active",
      });
    } catch (error) {
      state.blackjackBusy = false;
      state.blackjackAction = "";
      if (error instanceof ApiError && error.status === 401) {
        expireSession("Your session ended. Enter the site password again.");
        return;
      }
      state.blackjackError =
        error instanceof ApiError
          ? error.message
          : "Something went wrong. Try again.";
      if (state.blackjackOpen) {
        renderBlackjackUi();
      }
    }
  }

  async function handleBlackjackHit() {
    const hand = state.blackjackHand;
    if (
      state.screen !== "site" ||
      !state.user ||
      !hand ||
      hand.status !== "active" ||
      state.blackjackLoading ||
      state.blackjackBusy
    ) {
      return;
    }
    const playerNewFrom = hand.playerCards.length;
    state.walletEpoch += 1;
    state.blackjackBusy = true;
    state.blackjackAction = "hit";
    state.blackjackError = "";
    renderBlackjackUi();
    animateDealerHand();

    try {
      const [data] = await Promise.all([
        api("/api/gamble/blackjack/hit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ handId: hand.id }),
        }),
        delay(360),
      ]);
      const next = normalizeBlackjackHand(data && data.hand);
      if (
        !next ||
        !Number.isInteger(data.balance) ||
        data.balance < 0
      ) {
        throw new ApiError("The server sent an invalid reply.", 502);
      }
      const revealed = next.status !== "active";
      state.blackjackBusy = false;
      state.blackjackAction = "";
      state.blackjackHand = next;
      state.user.balance = data.balance;
      state.blackjackError = "";
      updateAccountUi();
      renderBlackjackUi({ playerNewFrom, revealDealer: revealed });
    } catch (error) {
      state.blackjackBusy = false;
      state.blackjackAction = "";
      if (error instanceof ApiError && error.status === 401) {
        expireSession("Your session ended. Enter the site password again.");
        return;
      }
      if (error instanceof ApiError && error.status === 409) {
        await loadBlackjackTable();
        return;
      }
      state.blackjackError =
        error instanceof ApiError
          ? error.message
          : "Something went wrong. Try again.";
      if (state.blackjackOpen) {
        renderBlackjackUi();
      }
    }
  }

  async function handleBlackjackStand() {
    const hand = state.blackjackHand;
    if (
      state.screen !== "site" ||
      !state.user ||
      !hand ||
      hand.status !== "active" ||
      state.blackjackLoading ||
      state.blackjackBusy
    ) {
      return;
    }
    state.walletEpoch += 1;
    state.blackjackBusy = true;
    state.blackjackAction = "stand";
    state.blackjackError = "";
    renderBlackjackUi();
    animateDealerHand();

    try {
      const [data] = await Promise.all([
        api("/api/gamble/blackjack/stand", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ handId: hand.id }),
        }),
        delay(620),
      ]);
      const next = normalizeBlackjackHand(data && data.hand);
      if (
        !next ||
        !Number.isInteger(data.balance) ||
        data.balance < 0
      ) {
        throw new ApiError("The server sent an invalid reply.", 502);
      }
      state.blackjackBusy = false;
      state.blackjackAction = "";
      state.blackjackHand = next;
      state.user.balance = data.balance;
      state.blackjackError = "";
      updateAccountUi();
      renderBlackjackUi({ revealDealer: true });
    } catch (error) {
      state.blackjackBusy = false;
      state.blackjackAction = "";
      if (error instanceof ApiError && error.status === 401) {
        expireSession("Your session ended. Enter the site password again.");
        return;
      }
      if (error instanceof ApiError && error.status === 409) {
        await loadBlackjackTable();
        return;
      }
      state.blackjackError =
        error instanceof ApiError
          ? error.message
          : "Something went wrong. Try again.";
      if (state.blackjackOpen) {
        renderBlackjackUi();
      }
    }
  }

  function initBlackjackArt() {
    if (els.blackjackLauncherArt) {
      els.blackjackLauncherArt.innerHTML = pixelHandSvg();
    }
    if (els.blackjackDealerHand) {
      els.blackjackDealerHand.innerHTML = pixelHandSvg();
    }
  }

  /* ---------- Leaderboards and profiles ---------- */

  function renderLeaderboardLoading() {
    els.leaderboardBody.replaceChildren();
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 3;
    cell.className = "leaderboard-loading";
    cell.textContent = "Loading...";
    row.append(cell);
    els.leaderboardBody.append(row);
    els.leaderboardEmpty.hidden = true;
    setFormMessage(els.leaderboardError, "");
  }

  function renderLeaderboard() {
    els.leaderboardBody.replaceChildren();
    els.leaderboardEmpty.hidden = state.leaderboard.length > 0;
    setFormMessage(els.leaderboardError, "");
    const myName = state.user ? state.user.username.toLowerCase() : "";
    for (const entry of state.leaderboard) {
      const row = document.createElement("tr");
      if (entry.username.toLowerCase() === myName) {
        row.className = "is-you";
      }
      const rankCell = document.createElement("td");
      rankCell.className = "leaderboard-rank";
      rankCell.textContent = `#${entry.rank}`;
      const nameCell = document.createElement("td");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "username-button leaderboard-name";
      button.dataset.profileUser = entry.username;
      button.title = `View ${entry.username}'s profile`;
      button.textContent = entry.username;
      nameCell.append(button);
      if (entry.isOwner) {
        const tag = document.createElement("span");
        tag.className = "owner-tag leaderboard-owner";
        tag.textContent = "owner";
        nameCell.append(" ", tag);
      }
      const wonCell = document.createElement("td");
      wonCell.className = "leaderboard-wons";
      wonCell.textContent = formatWon(entry.balance);
      row.append(rankCell, nameCell, wonCell);
      els.leaderboardBody.append(row);
    }
  }

  async function loadLeaderboard() {
    if (state.screen !== "site" || state.leaderboardLoading) {
      return;
    }
    const generation = state.generation;
    state.leaderboardLoading = true;
    els.leaderboardRefresh.disabled = true;
    renderLeaderboardLoading();
    try {
      const data = await api("/api/leaderboard");
      if (generation !== state.generation) {
        return;
      }
      if (!Array.isArray(data.leaderboard)) {
        throw new ApiError("The server sent an invalid reply.", 502);
      }
      state.leaderboard = data.leaderboard
        .map(normalizeLeaderboardEntry)
        .filter(Boolean)
        .slice(0, 10);
      renderLeaderboard();
    } catch (error) {
      if (generation !== state.generation) {
        return;
      }
      if (error instanceof ApiError && error.status === 401) {
        expireSession("Your session ended. Enter the site password again.");
        return;
      }
      els.leaderboardBody.replaceChildren();
      els.leaderboardEmpty.hidden = true;
      setFormMessage(
        els.leaderboardError,
        error instanceof ApiError
          ? error.message
          : "Could not load leaderboards. Try again."
      );
    } finally {
      if (generation === state.generation) {
        state.leaderboardLoading = false;
        els.leaderboardRefresh.disabled = false;
      }
    }
  }

  function clearProfileFields() {
    els.profileUsername.textContent = "";
    els.profileOwnerTag.hidden = true;
    els.profileBalance.textContent = formatWon(0);
    els.profileMade.textContent = formatWon(0);
    els.profileLost.textContent = formatWon(0);
    els.profileNet.textContent = formatWon(0);
    els.profileNet.removeAttribute("data-outcome");
    els.profileWins.textContent = "0";
    els.profileLosses.textContent = "0";
    els.profileRatio.textContent = "—";
  }

  function closeProfile(options = {}) {
    state.profileRequest += 1;
    els.profileModal.hidden = true;
    els.profileLoading.hidden = true;
    els.profileBody.hidden = true;
    setFormMessage(els.profileError, "");
    clearProfileFields();
    if (
      options.restoreFocus !== false &&
      state.profileReturnFocus &&
      document.contains(state.profileReturnFocus)
    ) {
      state.profileReturnFocus.focus({ preventScroll: true });
    }
    state.profileReturnFocus = null;
  }

  function renderProfile(profile) {
    const isYou = Boolean(
      state.user &&
        profile.username.toLowerCase() === state.user.username.toLowerCase()
    );
    els.profileTitle.textContent = isYou ? "YOUR PROFILE" : "PROFILE";
    els.profileUsername.textContent = profile.username;
    els.profileOwnerTag.hidden = !profile.isOwner;
    els.profileBalance.textContent = formatWon(profile.balance);
    els.profileMade.textContent =
      profile.made > 0 ? `+${formatWon(profile.made)}` : formatWon(0);
    els.profileLost.textContent =
      profile.lost > 0 ? `-${formatWon(profile.lost)}` : formatWon(0);
    if (profile.net > 0) {
      els.profileNet.textContent = `+${formatWon(profile.net)}`;
      els.profileNet.dataset.outcome = "win";
    } else if (profile.net < 0) {
      els.profileNet.textContent = `-${formatWon(-profile.net)}`;
      els.profileNet.dataset.outcome = "loss";
    } else {
      els.profileNet.textContent = formatWon(0);
      els.profileNet.removeAttribute("data-outcome");
    }
    els.profileWins.textContent = String(profile.wins);
    els.profileLosses.textContent = String(profile.losses);
    const hasRatio = profile.winRate !== null && profile.lossRate !== null;
    els.profileRatio.textContent = hasRatio
      ? `${formatPercent(profile.winRate)} / ${formatPercent(profile.lossRate)}`
      : "—";
    els.profileLoading.hidden = true;
    els.profileBody.hidden = false;
    setFormMessage(els.profileError, "");
  }

  function openProfile(username) {
    const name = typeof username === "string" ? username.trim() : "";
    if (!name || state.screen !== "site") {
      return;
    }
    const trigger =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    state.profileRequest += 1;
    const requestId = state.profileRequest;
    state.profileReturnFocus = trigger;
    clearProfileFields();
    setFormMessage(els.profileError, "");
    els.profileTitle.textContent = "PROFILE";
    els.profileLoading.hidden = false;
    els.profileBody.hidden = true;
    els.profileModal.hidden = false;
    window.requestAnimationFrame(() => {
      if (!els.profileModal.hidden) {
        els.profileClose.focus({ preventScroll: true });
      }
    });

    api(`/api/profile?username=${encodeURIComponent(name)}`)
      .then((data) => {
        if (requestId !== state.profileRequest) {
          return;
        }
        const profile = normalizeProfile(data && data.profile);
        if (!profile) {
          throw new ApiError("The server sent an invalid reply.", 502);
        }
        renderProfile(profile);
      })
      .catch((error) => {
        if (requestId !== state.profileRequest) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          closeProfile({ restoreFocus: false });
          expireSession("Your session ended. Enter the site password again.");
          return;
        }
        els.profileLoading.hidden = true;
        els.profileBody.hidden = true;
        setFormMessage(
          els.profileError,
          error instanceof ApiError
            ? error.message
            : "Could not load this profile. Try again."
        );
      });
  }

  /* ---------- Chat status and polling ---------- */

  function setOnline(status, options = {}) {
    state.online = status;
    els.livePill.classList.toggle("is-live", status === "live");
    els.livePill.classList.toggle("is-offline", status === "offline");

    if (status === "live") {
      els.liveLabel.textContent = "LIVE";
      els.livePill.title = "Connected to the server";
    } else if (status === "offline") {
      els.liveLabel.textContent = "OFFLINE - RETRYING";
      els.livePill.title = "Cannot reach the server. Retrying.";
    } else {
      els.liveLabel.textContent = "CONNECTING";
      els.livePill.title = "Connecting to the server";
    }

    if (options.refreshEmpty !== false) {
      updateEmptyState();
    }
  }

  function updateEmptyState() {
    if (state.screen !== "site") {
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
        : "[ cannot reach the server ]";
      els.emptyText.textContent = state.hasLoadedOnce
        ? "Reconnecting..."
        : "Trying again in a few seconds.";
    } else if (state.online === "live" && state.hasLoadedOnce) {
      els.emptyTitle.textContent = "[ no messages yet ]";
      els.emptyText.textContent = "Be the first to say something below.";
    } else {
      els.emptyTitle.textContent = "[ connecting to chat... ]";
      els.emptyText.textContent = "Getting the latest messages.";
    }
  }

  function updateMessageCount() {
    const count = Math.max(state.total, state.messages.size);
    els.messageCount.textContent =
      count === 1 ? "1 message" : `${count.toLocaleString("en-US")} messages`;
  }

  function setUnread(count) {
    const next = Math.max(0, Math.floor(Number(count)) || 0);
    state.unread = next;
    els.chatUnread.hidden = next === 0;
    els.chatUnread.textContent = next > 99 ? "99+" : String(next);
    if (next === 0) {
      els.newMessagesButton.hidden = true;
      return;
    }
    els.newMessagesButton.hidden = state.tab !== "chat";
    els.newMessagesButton.textContent = `${next} new message${next === 1 ? "" : "s"}`;
  }

  function schedulePoll(generation, delay) {
    if (generation !== state.generation || state.screen !== "site") {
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
      state.screen !== "site" ||
      state.pollInFlight
    ) {
      return;
    }

    state.pollInFlight = true;
    const after = state.lastId;
    const walletEpoch = state.walletEpoch;

    try {
      const data = await api(`/api/messages?after=${after}&limit=100`);
      if (generation !== state.generation) {
        return;
      }
      if (!Array.isArray(data.messages)) {
        throw new ApiError("The server sent an invalid reply.", 502);
      }

      const incoming = data.messages
        .map(normalizeMessage)
        .filter(Boolean)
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
        if (addMessage(message)) {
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

      // The server sends the current balance with each poll, so gifts and
      // owner commands show up in the wallet without a reload.
      if (
        walletEpoch === state.walletEpoch &&
        !state.sending &&
        !state.openingPack &&
        !state.flipping &&
        !state.blackjackBusy &&
        data.viewer
      ) {
        const viewer = cleanUser(data.viewer);
        if (viewer && state.user && viewer.username === state.user.username) {
          const changed =
            viewer.balance !== state.user.balance ||
            viewer.isOwner !== state.user.isOwner;
          state.user = viewer;
          if (changed) {
            updateAccountUi();
          }
        }
      }

      if (added > 0) {
        const ownAdded = fresh.some(
          (message) => message.client === state.clientId
        );
        if (state.tab !== "chat") {
          setUnread(state.unread + added);
        } else if (isInitial || ownAdded || wasNearBottom) {
          scrollToBottom();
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

  function toneFor(name) {
    let hash = 0;
    for (const char of name.toLowerCase()) {
      hash = (hash * 31 + char.codePointAt(0)) >>> 0;
    }
    return hash % 6;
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

  function appendStrong(parent, text) {
    const strong = document.createElement("strong");
    strong.textContent = text;
    parent.append(strong);
  }

  function displayName(name, isYou) {
    return `${name}${isYou ? " (you)" : ""}`;
  }

  function appendProfileName(parent, text, username) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cmd-name";
    button.dataset.profileUser = username;
    button.title = `View ${username}'s profile`;
    button.textContent = text;
    parent.append(button);
  }

  function renderCommandMessage(node, message) {
    const box = node.querySelector(".cmd-box");
    const tag = node.querySelector(".cmd-tag");
    const copy = node.querySelector(".cmd-copy");
    const myName = state.user ? state.user.username.toLowerCase() : "";
    const senderIsYou = message.username.toLowerCase() === myName;
    const targetIsYou = message.target.toLowerCase() === myName;
    const selfTarget =
      message.username.toLowerCase() === message.target.toLowerCase();
    const targetLabel = selfTarget
      ? senderIsYou
        ? "yourself"
        : message.target
      : targetIsYou
        ? "you"
        : message.target;
    const amount = formatWon(message.amount);

    box.hidden = false;
    box.dataset.kind = message.kind;
    copy.replaceChildren();

    if (message.kind === "gift") {
      tag.textContent = "*** GIFT ***";
      appendProfileName(
        copy,
        displayName(message.username, senderIsYou),
        message.username
      );
      copy.append(" gifted ");
      appendStrong(copy, amount);
      copy.append(" to ");
      appendProfileName(copy, targetLabel, message.target);
      return;
    }

    tag.textContent = "*** OWNER ***";
    appendStrong(copy, displayName(message.username, senderIsYou));
    if (message.kind === "grant") {
      copy.append(" gave ");
      appendStrong(copy, amount);
      copy.append(" to ");
      appendStrong(copy, targetLabel);
    } else if (message.kind === "set") {
      copy.append(selfTarget ? " set your own wons to " : " set ");
      if (!selfTarget) {
        appendStrong(copy, targetIsYou ? "your" : `${message.target}'s`);
        copy.append(" wons to ");
      }
      appendStrong(copy, amount);
    } else if (message.kind === "take") {
      copy.append(" took ");
      appendStrong(copy, amount);
      copy.append(" from ");
      appendStrong(copy, targetLabel);
    } else {
      copy.append(" reset ");
      appendStrong(copy, targetLabel);
      copy.append(" to ");
      appendStrong(copy, amount);
    }
  }

  function addMessage(message) {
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

    if (message.kind === "flex") {
      node.querySelector(".flex-box").hidden = false;
      node.querySelector(".message-row").hidden = true;
      const flexName = node.querySelector(".flex-name");
      flexName.textContent = `${message.username}${mine ? " (you)" : ""}`;
      flexName.dataset.profileUser = message.username;
      flexName.title = `View ${message.username}'s profile`;
      node.querySelector(".flex-amount").textContent = formatWon(message.amount);
    } else if (EVENT_KINDS.has(message.kind)) {
      node.querySelector(".flex-box").hidden = true;
      node.querySelector(".message-row").hidden = true;
      renderCommandMessage(node, message);
    } else {
      node.querySelector(".flex-box").hidden = true;
      node.querySelector(".cmd-box").hidden = true;
      node.querySelector(".message-row").hidden = false;
      const author = node.querySelector(".author");
      author.textContent = message.username;
      author.dataset.tone = String(toneFor(message.username));
      author.dataset.profileUser = message.username;
      author.title = `View ${message.username}'s profile`;
      node.querySelector(".you-tag").hidden = !mine;

      const time = node.querySelector(".time");
      const created = new Date(message.createdAt);
      time.dateTime = created.toISOString();
      time.textContent = timeFormatter.format(created);
      node.querySelector(".message-body").textContent = message.body;
    }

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
    return feed.scrollHeight - feed.scrollTop - feed.clientHeight < 90;
  }

  function scrollToBottom() {
    els.messageFeed.scrollTop = els.messageFeed.scrollHeight;
  }

  /* ---------- Composer ---------- */

  function hideCommandReply() {
    els.commandReply.hidden = true;
    els.commandReplyTitle.textContent = "COMMAND";
    els.commandReplyText.textContent = "";
  }

  function showCommandReply(kind, text) {
    els.commandReplyTitle.textContent = REPLY_TITLES[kind] || "COMMAND";
    els.commandReplyText.textContent = text;
    els.commandReply.hidden = false;
  }

  function resizeComposer() {
    const input = els.messageInput;
    input.style.height = "auto";
    const nextHeight = Math.max(37, Math.min(input.scrollHeight, 124));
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
    if (state.screen !== "site" || state.sending) {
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
    hideCommandReply();
    state.walletEpoch += 1;
    state.sending = true;
    els.sendLabel.textContent = "SENDING";
    els.sendButton.setAttribute("aria-busy", "true");
    updateComposerState();

    try {
      const data = await api("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: text, client: state.clientId }),
      });

      if (generation !== state.generation) {
        return;
      }

      if (data.user) {
        const nextUser = cleanUser(data.user);
        if (nextUser) {
          state.user = nextUser;
          updateAccountUi();
        }
      }

      // /help and /users answer only the person who typed them.
      if (
        data.reply &&
        typeof data.reply.text === "string" &&
        data.reply.text.length > 0
      ) {
        const replyKind =
          typeof data.reply.kind === "string" ? data.reply.kind : "command";
        showCommandReply(replyKind, data.reply.text.slice(0, 8000));
        els.messageInput.value = "";
        hideComposerError();
        resizeComposer();
        setOnline("live");
        window.clearTimeout(state.pollTimer);
        schedulePoll(generation, 120);
        return;
      }

      const message = normalizeMessage(data.message);
      if (!message) {
        throw new ApiError("The server sent an invalid reply.", 502);
      }

      if (!state.messages.has(message.id)) {
        addMessage(message);
        state.total = Math.max(state.total + 1, state.messages.size);
        updateMessageCount();
        updateEmptyState();
        setUnread(0);
        scrollToBottom();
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

      if (error instanceof ApiError && error.status === 401) {
        expireSession("Your session ended. Enter the site password again.");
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
          "Could not send. The server is not responding. Your message is still here. Try again."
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
    if (state.screen !== "site") {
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

  /* ---------- Start ---------- */

  function bindEvents() {
    els.gateForm.addEventListener("submit", handleGateSubmit);
    els.authTabLogin.addEventListener("click", () =>
      handleAuthModeChange("login")
    );
    els.authTabRegister.addEventListener("click", () =>
      handleAuthModeChange("register")
    );
    els.authForm.addEventListener("submit", handleAuthSubmit);
    els.authBack.addEventListener("click", () => showGate());
    els.logoutButton.addEventListener("click", handleLogout);

    for (const button of els.sideTabs) {
      button.addEventListener("click", () => {
        if (state.screen === "site") {
          setTab(button.dataset.tab);
        }
      });
    }

    for (const button of els.gambleTabButtons) {
      button.addEventListener("click", () => {
        if (state.screen === "site") {
          setGambleTab(button.dataset.gambleTab);
        }
      });
    }
    for (const key of Object.keys(PACKS)) {
      els.openPackButtons[key].addEventListener("click", () =>
        handleOpenPack(key)
      );
    }
    els.blackjackOpenButton.addEventListener("click", openBlackjack);
    els.blackjackLeave.addEventListener("click", () => closeBlackjack());
    els.blackjackModal.addEventListener("click", (event) => {
      if (event.target === els.blackjackModal) {
        closeBlackjack();
      }
    });
    els.blackjackBetForm.addEventListener("submit", handleBlackjackDeal);
    els.blackjackBet.addEventListener("input", () => {
      state.blackjackError = "";
      setFormMessage(els.blackjackError, "");
    });
    for (const chip of els.blackjackChipButtons) {
      chip.addEventListener("click", () =>
        handleBlackjackChip(chip.dataset.blackjackChip)
      );
    }
    els.blackjackHit.addEventListener("click", handleBlackjackHit);
    els.blackjackStand.addEventListener("click", handleBlackjackStand);
    els.flipForm.addEventListener("submit", handleFlipSubmit);
    els.flipAmount.addEventListener("input", () => {
      setFormMessage(els.flipError, "");
    });
    for (const radio of els.flipForm.querySelectorAll('input[name="side"]')) {
      radio.addEventListener("change", () => setFormMessage(els.flipError, ""));
    }
    els.messageForm.addEventListener("submit", handleMessageSubmit);
    els.messageInput.addEventListener("input", handleMessageInput);
    els.messageInput.addEventListener("keydown", handleMessageKeydown);
    els.commandReplyClose.addEventListener("click", () => {
      hideCommandReply();
      els.messageInput.focus({ preventScroll: true });
    });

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
      scrollToBottom();
      setUnread(0);
      els.messageFeed.focus({ preventScroll: true });
    });

    els.leaderboardRefresh.addEventListener("click", () => {
      if (state.screen === "site") {
        loadLeaderboard();
      }
    });

    els.profileClose.addEventListener("click", () => closeProfile());
    els.profileModal.addEventListener("click", (event) => {
      if (event.target === els.profileModal) {
        closeProfile();
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") {
        return;
      }
      if (!els.blackjackModal.hidden) {
        event.preventDefault();
        closeBlackjack();
        return;
      }
      if (!els.profileModal.hidden) {
        event.preventDefault();
        closeProfile();
      }
    });
    document.addEventListener("click", (event) => {
      const target =
        event.target instanceof Element
          ? event.target.closest("[data-profile-user]")
          : null;
      if (!target || state.screen !== "site") {
        return;
      }
      event.preventDefault();
      openProfile(target.dataset.profileUser);
    });

    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  async function init() {
    initBlackjackArt();
    bindEvents();
    showBoot();

    const token = readStoredToken();
    if (!token) {
      showGate();
      return;
    }

    state.token = token;
    try {
      const data = await api("/api/me");
      if (!data || !isValidUser(data.user)) {
        throw new ApiError("The server sent an invalid reply.", 502);
      }
      enterSite({
        token,
        user: data.user,
        recentOpens: data.recentOpens,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        state.token = "";
        storeToken("");
        showGate("Please log in again.");
      } else {
        showGate(
          error instanceof ApiError
            ? error.message
            : "Could not load your account. Try again.",
          { keepToken: true }
        );
      }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
