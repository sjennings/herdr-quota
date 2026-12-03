// Limits from model-runway, which reads this computer's credentials itself; this file never
// sees them.
//   Claude       written as the statusline cache the collector reads (collect.mjs claudeLimits
//                falls back to QUOTA_CACHE), so the widget and the dialog both get it.
//   OTHERS       Fable, OpenCode Go, Kimi, Z.AI, and Gemini (Antigravity): their windows, for
//                the sidebar widget.
// Percentages here are used, as the rest of agent-usage counts them (model-runway reports
// remaining).
import { exec, home, readTextFile, writeTextFile } from "herdr";

export const QUOTA_CACHE = () => `${home()}/.local/state/herdr-usage/quota-claude.json`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const TIMEOUT = 60_000;
const NOT_STARTED = /could not be started|cannot run|not found|no such file|permission denied|ENOENT|EACCES|os error 2/i;
// A Dock-launched Herdr may lack version-manager shims on PATH; check common install locations.
const CANDIDATES = () => [
  "model-runway",
  `${home()}/.local/share/mise/shims/model-runway`,
  `${home()}/.local/bin/model-runway`,
  "/opt/homebrew/bin/model-runway",
  "/usr/local/bin/model-runway",
];

let found = null;

async function modelRunway(args) {
  if (found) return exec(found, args, { timeout: TIMEOUT });
  let last = null;
  for (const bin of CANDIDATES()) {
    try {
      const result = await exec(bin, args, { timeout: TIMEOUT });
      found = bin;
      return result;
    } catch (e) {
      last = e;
      if (!NOT_STARTED.test(String(e?.message ?? e))) throw e;
    }
  }
  throw last;
}

const time = (s) => { const t = typeof s === "string" ? Date.parse(s) : NaN; return Number.isFinite(t) ? t : null; };

// One window as { pct used, resets ms, windowMs }, or null when model-runway has no figure for it.
function windowOf(w, windowMs) {
  const resets = time(w?.resetsAt);
  if (typeof w?.percentRemaining !== "number" || !resets) return null;
  return { pct: Math.max(0, Math.min(100, 100 - w.percentRemaining)), resets, windowMs };
}

const usable = (p) => p?.state?.status === "fresh" || p?.state?.status === "stale";
const byId = (p, id) => (Array.isArray(p?.windows) ? p.windows : []).find((w) => w?.id === id);

// The widget's other agents: model-runway's provider, the widget's agent key and name, and the
// windows shown, each with the label it gets when it's that agent's worst and its length.
// The first label is the agent's weekly one (the widget says "<name> week" for it alone).
export const OTHERS = [
  // Claude's own weekly limit for Fable, beside the all-models one the Claude row shows.
  { provider: "claude", agent: "fable", name: "Fable", windows: [["model:fable", "Fable", 7 * DAY]] },
  { provider: "opencode-go", agent: "opencode", name: "OpenCode", windows: [
    ["weekly", "OpenCode", 7 * DAY], ["rolling", "OpenCode 5h", 5 * HOUR], ["monthly", "OpenCode mo", 30 * DAY]] },
  { provider: "kimi", agent: "kimi", name: "Kimi", windows: [
    ["month_total", "Kimi mo", 30 * DAY], ["five_hour", "Kimi 5h", 5 * HOUR]] },
  { provider: "zai", agent: "zai", name: "Z.ai", windows: [
    ["weekly", "Z.ai", 7 * DAY], ["five_hour", "Z.ai 5h", 5 * HOUR], ["mcp_month", "Z.ai MCP", 30 * DAY]] },
  // Gemini through Antigravity (model-runway's "agy" provider).
  { provider: "agy", agent: "gemini", name: "Gemini", windows: [
    ["gemini_weekly", "Gemini", 7 * DAY], ["gemini_5h", "Gemini 5h", 5 * HOUR]] },
];

/** Convert a parsed `model-runway --json` report into agent-usage's used-percent shape. */
export function parseQuotaReport(report) {
  const providers = new Map((report?.providers ?? []).map((p) => [p?.provider, p]));
  const c = providers.get("claude");
  const others = {};
  for (const o of OTHERS) {
    const p = providers.get(o.provider);
    if (!usable(p)) continue;
    others[o.agent] = o.windows
      .map(([id, label, windowMs]) => { const w = windowOf(byId(p, id), windowMs); return w && { label, ...w }; })
      .filter(Boolean);
  }
  return {
    claude: usable(c) ? { week: windowOf(byId(c, "seven_day"), 7 * DAY), fiveHour: windowOf(byId(c, "five_hour"), 5 * HOUR) } : null,
    others,
  };
}

/** { claude: { week, fiveHour } | null, others: { [agent]: [{ label, pct, resets, windowMs }] } } */
export async function readQuota() {
  const ids = [...new Set(["claude", ...OTHERS.map((o) => o.provider)])];
  const r = await modelRunway(["--json", "--no-credential-refresh", "--max-age", "4m", "--provider", ids.join(",")]);
  if (r.code !== 0) throw new Error((r.stderr ?? "").trim().split("\n").pop() || `model-runway exited ${r.code}`);
  return parseQuotaReport(JSON.parse(r.stdout));
}

/** Claude's reading in the statusline cache's shape. Written on every poll, since the file's
 *  time is the reading's time (an unchanged figure is still a fresh one). */
export async function writeClaudeCache(claude) {
  if (!claude?.week) return;
  const iso = (t) => new Date(t).toISOString();
  const text = JSON.stringify({
    source: "model-runway",
    checked: Date.now(),
    sevenDay: claude.week.pct,
    sevenDayResets: iso(claude.week.resets),
    ...(claude.fiveHour ? { fiveHour: claude.fiveHour.pct, fiveHourResets: iso(claude.fiveHour.resets) } : {}),
  });
  const path = QUOTA_CACHE();
  await writeTextFile(path, text, await readTextFile(path));
}
