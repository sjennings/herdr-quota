import { describe, test, expect, mock, beforeEach } from "bun:test";

const calls = [];
const files = new Map();
let execHandler = async () => ({ code: 0, stdout: JSON.stringify({ providers: [] }), stderr: "" });

mock.module("herdr", () => ({
  home: () => "/tmp/test-home",
  exec: async (bin, args, opts) => {
    calls.push({ bin, args, opts });
    return execHandler(bin, args, opts);
  },
  readTextFile: async (path) => files.get(path) ?? null,
  writeTextFile: async (path, text, prev) => {
    const cur = files.get(path) ?? null;
    if (cur !== prev) throw new Error("cas mismatch");
    files.set(path, text);
  },
}));

const { OTHERS, QUOTA_CACHE, parseQuotaReport, readQuota, writeClaudeCache } = await import(
  "../integrations/agent-usage/quota.js"
);

beforeEach(() => {
  calls.length = 0;
  files.clear();
  execHandler = async () => ({ code: 0, stdout: JSON.stringify({ providers: [] }), stderr: "" });
});

describe("parseQuotaReport", () => {
  test("converts remaining % to used % for claude and OTHERS windows", () => {
    const report = {
      providers: [
        {
          provider: "claude",
          state: { status: "fresh" },
          windows: [
            { id: "seven_day", percentRemaining: 62, resetsAt: "2026-12-09T00:00:00.000Z" },
            { id: "five_hour", percentRemaining: 85, resetsAt: "2026-12-02T22:00:00.000Z" },
            { id: "model:fable", percentRemaining: 40, resetsAt: "2026-12-09T00:00:00.000Z" },
          ],
        },
        {
          provider: "opencode-go",
          state: { status: "fresh" },
          windows: [
            { id: "weekly", percentRemaining: 75, resetsAt: "2026-12-09T00:00:00.000Z" },
            { id: "rolling", percentRemaining: 90, resetsAt: "2026-12-02T22:00:00.000Z" },
          ],
        },
        {
          provider: "zai",
          state: { status: "stale" },
          windows: [
            { id: "weekly", percentRemaining: 32, resetsAt: "2026-12-09T00:00:00.000Z" },
          ],
        },
        {
          provider: "kimi",
          state: { status: "auth_required" },
          windows: [
            { id: "month_total", percentRemaining: 50, resetsAt: "2026-12-31T00:00:00.000Z" },
          ],
        },
        {
          provider: "agy",
          state: { status: "fresh" },
          windows: [
            { id: "gemini_weekly", percentRemaining: 100, resetsAt: "2026-12-09T00:00:00.000Z" },
            { id: "gemini_5h", percentRemaining: 0, resetsAt: "2026-12-02T22:00:00.000Z" },
          ],
        },
      ],
    };

    const parsed = parseQuotaReport(report);
    expect(parsed.claude.week.pct).toBe(38);
    expect(parsed.claude.fiveHour.pct).toBe(15);
    expect(parsed.others.fable).toHaveLength(1);
    expect(parsed.others.fable[0].pct).toBe(60);
    expect(parsed.others.opencode.map((w) => [w.label, w.pct])).toEqual([
      ["OpenCode", 25],
      ["OpenCode 5h", 10],
    ]);
    expect(parsed.others.zai[0].pct).toBe(68);
    expect(parsed.others.kimi).toBeUndefined();
    expect(parsed.others.gemini.map((w) => [w.label, w.pct])).toEqual([
      ["Gemini", 0],
      ["Gemini 5h", 100],
    ]);
  });
});

describe("readQuota and writeClaudeCache", () => {
  test("invokes model-runway with all configured providers and --no-credential-refresh", async () => {
    execHandler = async () => ({
      code: 0,
      stdout: JSON.stringify({ providers: [] }),
      stderr: "",
    });
    await readQuota();
    expect(calls).toHaveLength(1);
    expect(calls[0].bin).toBe("model-runway");
    expect(calls[0].args).toEqual([
      "--json",
      "--no-credential-refresh",
      "--max-age",
      "4m",
      "--provider",
      [...new Set(["claude", ...OTHERS.map((o) => o.provider)])].join(","),
    ]);
  });

  test("writes statusline-shaped cache with source model-runway", async () => {
    const weekReset = Date.parse("2026-12-09T00:00:00.000Z");
    const fiveReset = Date.parse("2026-12-02T22:00:00.000Z");
    await writeClaudeCache({
      week: { pct: 42, resets: weekReset },
      fiveHour: { pct: 18, resets: fiveReset },
    });
    const written = JSON.parse(files.get(QUOTA_CACHE()));
    expect(written.source).toBe("model-runway");
    expect(written.sevenDay).toBe(42);
    expect(written.sevenDayResets).toBe("2026-12-09T00:00:00.000Z");
    expect(written.fiveHour).toBe(18);
    expect(written.fiveHourResets).toBe("2026-12-02T22:00:00.000Z");
  });

  test("skips cache write when claude weekly window is absent", async () => {
    await writeClaudeCache(null);
    await writeClaudeCache({ week: null, fiveHour: { pct: 10, resets: 1000 } });
    expect(files.size).toBe(0);
  });
});
