# Using herdr-quota with agent-usage

Herdr's `agent-usage` mod tracks Claude and Codex limits out of the box.
The bridge in `integrations/agent-usage/` feeds `model-runway` readings
into `agent-usage` so you get two extra things:

1. **More provider rows in the sidebar widget** — Fable (`claude`
   `model:fable`), OpenCode Go, Kimi, Z.AI, and Gemini (Antigravity)
   appear alongside Claude and Codex, ranked by danger with their
   tightest window, used percentage, and even-pace tick.
2. **Claude fallback without a statusline cache** — when
   `~/.claude/statusline/.usage-cache.json` is absent, the bridge writes
   Claude's 7-day and 5-hour readings to
   `~/.local/state/herdr-usage/quota-claude.json` in the same JSON shape,
   so both the sidebar widget and the full `agent-usage` dialog stay
   populated.

`quota.js` never reads credentials itself. Every 5 minutes it runs
`model-runway --json --no-credential-refresh --max-age 4m --provider ...`
and converts `model-runway`'s `percentRemaining` into the used percentage
that `agent-usage` expects.

## Bundled files

- `integrations/agent-usage/quota.js` — `model-runway` bridge exporting
  `OTHERS`, `QUOTA_CACHE`, `parseQuotaReport`, `readQuota`, and
  `writeClaudeCache`.
- `integrations/agent-usage/icons/zai.svg` — monochrome Z.AI icon. Herdr
  already ships `claude.svg`, `opencode.svg`, `kimi.svg`, and
  `gemini.svg` under `~/.config/herdr-app/icons/`.

## 1. Copy the bridge into agent-usage

Assuming you have a local copy of the `agent-usage` mod at
`~/.config/herdr-app/mods/agent-usage`:

```sh
./install.sh --with-agent-usage
```

This links the `quota` mod as usual, copies `quota.js` and
`icons/zai.svg` into `~/.config/herdr-app/mods/agent-usage/`, and checks
both mods with `herdr-app check`.

> **Why copy instead of symlink?** Herdr's module loader rejects relative
> imports (`./quota.js`) whose resolved target sits outside the mod's own
> directory. Rerun `./install.sh --with-agent-usage` after pulling
> updates to `herdr-quota` to refresh the copied files.

## 2. Wire `glance.js`

Apply these five small hooks to `~/.config/herdr-app/mods/agent-usage/glance.js`:

### Import the bridge and poll interval

```js
import { OTHERS, QUOTA_CACHE, readQuota, writeClaudeCache } from "./quota.js";

const QUOTA_EVERY = 5 * 60_000;
```

### Add provider icons

```js
export const ICON = {
  claude: "icons/claude.svg",
  codex: "mods/agent-usage/icons/openai.svg",
  opencode: "icons/opencode.svg",
  kimi: "icons/kimi.svg",
  zai: "mods/agent-usage/icons/zai.svg",
  gemini: "icons/gemini.svg",
  fable: "icons/claude.svg",
};

const TINTED = new Set(["codex", "opencode", "kimi", "zai", "gemini"]);
```

### Track state in `init()` and poll in `look()`

In `init(cx, role)`:

```js
this.others = {};
this.quotaAt = 0;
```

In `look(cx, forceCodex, manual = false)`, right before `this.readClaude()`:

```js
// Poll model-runway first so it writes the fallback cache readClaude() reads.
if (forceCodex || now - this.quotaAt >= QUOTA_EVERY) {
  this.quotaAt = now;
  try {
    const q = await readQuota();
    this.others = q.others;
    await writeClaudeCache(q.claude);
  } catch {}
}
```

### Fall back to `QUOTA_CACHE()` in `readClaude()`

Where `readClaude()` reads Claude's statusline cache:

```js
let text = await readTextFile(file);
if (text == null) {
  file = QUOTA_CACHE();
  text = await readTextFile(file);
}
```

### Merge `OTHERS` rows in `work(now)`

After adding the `claude` and `codex` blocks:

```js
for (const o of OTHERS) {
  for (const w of this.others?.[o.agent] ?? []) add(o.agent, w.label, w, w.windowMs);
}
```

Include `OTHERS` when picking each agent's worst window and checking
whether a label is a weekly window:

```js
const perAgent = [];
for (const agent of ["claude", "codex", ...OTHERS.map((o) => o.agent)]) {
  const worst = byDanger(blocks.filter((x) => x.agent === agent), (x) => x.b)[0];
  if (worst) perAgent.push(worst);
}
```

```js
week:
  x.label === "Claude" ||
  x.label === "Codex" ||
  OTHERS.some((o) => o.windows[0][1] === x.label && o.windows[0][2] === WEEK_MS),
```

And for the all-clear verdict when more than two agents are on pace:

```js
words: dimOf(worst)
  ? `as of ${WEEKDAYS[new Date(r.at).getDay()]} ${clock(r.at)}`
  : both
    ? (rows.length > 2 ? "all on pace" : "both on pace")
    : short(worst.b, now),
```

## 3. Wire the Claude fallback in `collect.mjs` (optional)

So the full `agent-usage` dialog also uses the `model-runway` Claude
fallback when Claude's statusline cache is absent, add one line in
`claudeLimits(home)` inside `~/.config/herdr-app/mods/agent-usage/collect.mjs`:

```js
function claudeLimits(home) {
  let p = path.join(home, '.claude', 'statusline', '.usage-cache.json');
  if (!fs.existsSync(p)) p = path.join(home, '.local', 'state', 'herdr-usage', 'quota-claude.json');
  // ...existing code...
}
```

## 4. Verify

```sh
herdr-app check ~/.config/herdr-app/mods/agent-usage
```

You should see `check passed: ...agent-usage`. Reload Herdr (or click
the refresh button in the `agent-usage` sidebar widget) to pull fresh
readings.

## Customize providers or windows

The `OTHERS` table in `integrations/agent-usage/quota.js` maps
`model-runway` provider and window IDs to sidebar rows:

```js
{
  provider: "zai",
  agent: "zai",
  name: "Z.ai",
  windows: [
    ["weekly", "Z.ai", 7 * DAY],
    ["five_hour", "Z.ai 5h", 5 * HOUR],
    ["mcp_month", "Z.ai MCP", 30 * DAY],
  ],
}
```

Run `model-runway --json` to inspect provider IDs and window IDs for any
built-in or custom JSON provider (`~/.config/model-runway/providers/`).
Add a matching entry in `glance.js`'s `ICON` map (and `TINTED` if the
SVG is monochrome), then rerun `./install.sh --with-agent-usage`.

## Uninstall

Revert the hooks in `glance.js` and `collect.mjs`, then remove the
copied bridge files and cached Claude fallback:

```sh
rm -f ~/.config/herdr-app/mods/agent-usage/quota.js \
      ~/.config/herdr-app/mods/agent-usage/icons/zai.svg \
      ~/.local/state/herdr-usage/quota-claude.json
```
