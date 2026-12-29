const COOKIE = "dnbradio_attr";
const STORAGE_KEY = "dnbradio:attribution";
const VISIT_KEY = "dnbradio:attribution-visit";
const PLAY_COOLDOWN_MS = 20000;
const TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ENDPOINT = "/api/attribution/events";
const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
];

const lastPlayAt = new Map();

export function campaignQuery(query = {}) {
  const kept = {};
  for (const key of UTM_KEYS) {
    if (typeof query[key] === "string" && query[key] !== "") {
      kept[key] = query[key];
    }
  }
  return kept;
}

function token(value, fallback = "") {
  const cleaned = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, 64);
  return cleaned || fallback;
}

function aliasSource(source) {
  if (source === "twitter") return "x";
  if (source === "fb") return "facebook";
  if (source === "ig") return "instagram";
  if (source === "yt") return "youtube";
  return source;
}

function readCookie() {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split("; ")
    .find((part) => part.startsWith(`${COOKIE}=`));
  if (!match) return null;
  try {
    return JSON.parse(decodeURIComponent(match.slice(COOKIE.length + 1)));
  } catch {
    return null;
  }
}

function persist(tags) {
  const payload = JSON.stringify(tags);
  try {
    localStorage.setItem(STORAGE_KEY, payload);
    sessionStorage.setItem(STORAGE_KEY, payload);
  } catch {
    // Private mode still keeps the cookie.
  }
  if (typeof document !== "undefined") {
    const expires = new Date(Date.now() + TTL_MS).toUTCString();
    document.cookie = `${COOKIE}=${encodeURIComponent(payload)}; expires=${expires}; path=/; SameSite=Lax`;
  }
}

function readStored() {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : readCookie();
  } catch {
    return readCookie();
  }
}

export function tagsFromQuery(query = {}) {
  if (!UTM_KEYS.some((key) => typeof query[key] === "string" && query[key])) {
    return null;
  }
  const source = aliasSource(token(query.utm_source, "direct"));
  return {
    source,
    medium: token(
      query.utm_medium,
      source === "direct" ? "none" : source === "share" ? "share" : "social",
    ),
    campaign: token(
      query.utm_campaign,
      source === "direct" ? "none" : "site",
    ),
    content: token(query.utm_content) || null,
    captured_at: Date.now(),
  };
}

export function currentTags(query = {}) {
  const incoming = tagsFromQuery(query);
  if (incoming) {
    persist(incoming);
    return incoming;
  }
  const stored = readStored();
  if (stored?.captured_at && Date.now() - stored.captured_at < TTL_MS) {
    persist(stored);
    return stored;
  }
  return {
    source: "direct",
    medium: "none",
    campaign: "none",
    content: null,
    captured_at: Date.now(),
  };
}

function send(event, extra, tags) {
  const body = JSON.stringify({
    event,
    source: tags.source,
    medium: tags.medium,
    campaign: tags.campaign,
    content: tags.content,
    path: typeof location === "undefined" ? "/player/" : location.pathname,
    ...extra,
  });
  fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body,
    keepalive: true,
  }).catch(() => {});
  if (typeof window !== "undefined" && typeof window.plausible === "function") {
    const name = event === "play" ? "Play" : event === "share" ? "Share" : null;
    if (name) {
      window.plausible(name, {
        props: {
          source: tags.source,
          campaign: tags.campaign,
          content: tags.content || "none",
          kind: extra.play_kind || event,
        },
      });
    }
  }
}

export function recordVisit(query = {}) {
  const tags = currentTags(query);
  const stamp = `${tags.source}|${tags.campaign}|${tags.content || ""}|player`;
  try {
    if (sessionStorage.getItem(VISIT_KEY) === stamp) return;
    sessionStorage.setItem(VISIT_KEY, stamp);
  } catch {
    // Continue and record the visit.
  }
  send("visit", {}, tags);
}

export function recordPlay(kind, mixId, query = {}) {
  const key = `${kind}:${mixId || "live"}`;
  const now = Date.now();
  if ((lastPlayAt.get(key) || 0) + PLAY_COOLDOWN_MS > now) return;
  lastPlayAt.set(key, now);
  send(
    "play",
    {
      play_kind: kind,
      mix_id: mixId,
    },
    currentTags(query),
  );
}

export default function ({ route, router, store }) {
  const query = () => router?.currentRoute?.value?.query || route.query || {};
  recordVisit(query());
  let lastStatus = store.state.player.status;
  store.watch(
    (state) => state.player.status,
    (status) => {
      if (
        status === "playing" &&
        lastStatus !== "playing" &&
        lastStatus !== "reconnecting"
      ) {
        const source = store.state.player.source;
        const mixId =
          source?.kind === "episode" ? Number(source.episode?.id) || null : null;
        recordPlay(mixId ? "mix" : "live", mixId, query());
      }
      lastStatus = status;
    },
  );
}
