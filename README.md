# herdr-quota

Watch local provider quota windows in a herdr-app pane instead of a
terminal dump.

![Quota mod card](preview.png)

![Quota in a herdr pane](docs/screenshot.png)

`model-runway` keeps its normal CLI, readings, and output for agents.
Only the surface changes: the report opens as a native pane beside the
agent's terminal and refreshes on a timer. Each provider shows its
tightest window, remaining %, reset time, and pace. Providers that are
not set up or have expired credentials are shown plainly, folded into
one line until you expand them.

## What is model-runway?

[model-runway](https://github.com/sjennings/model-runway) reports how
much quota you have left across local AI coding agents: Claude, Codex,
Antigravity, Z.AI, Kimi, OpenCode Go, DeepSeek, Grok, MiniMax, MiMo,
OpenRouter, plus any custom providers you add as JSON manifests. It
reads your local auth sources and queries each vendor's endpoints for
remaining windows, reset times, and burn pace. It never routes requests,
logs you in, or mints credentials. By default it may ask a vendor's CLI
to refresh an expired session, which `--no-credential-refresh` disables.

## Install

Needs `herdr-app`, `model-runway` on `PATH` (`model-runway --help`
works), and `jq`.

```sh
git clone https://github.com/sjennings/herdr-quota
cd herdr-quota && ./install.sh
```

This links three paths to this checkout:

- `mods/quota/` as the herdr mod `quota` (`~/.config/herdr-app/mods/quota`)
- `bin/quota-herdr` into `~/.local/bin`
- `skill/quota-herdr` into `~/.claude/skills`, so agents know the command

Pass `--with-agent-usage` to also copy the `agent-usage` sidebar bridge
into `~/.config/herdr-app/mods/agent-usage/`. See
[Using with agent-usage](docs/AGENT_USAGE.md) for the `glance.js` and
`collect.mjs` hooks.

## Use

Ask an agent for quota status "in herdr", or run it directly:

```sh
quota-herdr                 # opens (or splits) the Quota pane
quota-herdr --json          # any model-runway arguments pass straight through
quota-herdr --provider claude
```

With no herdr window, no-argument `quota-herdr` prints the plain
`model-runway` table and says so on stderr. Set `QUOTA_HERDR_PLACE` to
`down` or `tab` to open the pane there instead of on the right.

The same mod doubles as a status bar: when docked short (56 px or less),
it renders one row of the tightest providers. To keep one in your
layout, clone your active layout and add a block like
`{ "id": "quota", "type": "block", "size": { "px": 34 }, "content": { "mod": "quota" } }`,
or open it as a pane and drag it into place. Clicking the bar opens the
full pane in a tab.

## What you see

| State | In the pane |
| --- | --- |
| Live provider | name, plan, tightest scope and limiting window(s), remaining % with a colored bar (green ≥ 60, yellow ≥ 30, red below), "resets in …", pace, spend priority |
| Stale / credential expired | the same, plus a `stale` badge and the error with its remedy (`run kimi to refresh`) |
| Credits-only provider (e.g. DeepSeek) | `usd · 29.36 remaining` |
| Not set up / signed out | one folded line (`6 not set up: deepseek · openrouter · …`) with `show` to list each reason |

The header shows how old the reading is. **Refresh** forces a fresh
`model-runway` read.

## How it behaves

- Polls `model-runway --json` every 5 minutes and recounts reset
  countdowns every minute. Polls pass `--max-age 4m` so `model-runway`
  can reuse its last reading instead of re-querying every vendor.
- Passes `--no-credential-refresh` on every read: the pane only reads
  quota state and never mints, renews, or delegates credentials. Expired
  providers show as expired.
- Resolves `model-runway` from `PATH`, falling back to common install
  paths (mise shims, `~/.local/bin`, Homebrew) when the app's
  environment lacks version managers.
- Leaves `model-runway` as the source of truth for `--provider` lanes,
  accounts, pace, and priority: `quota-herdr <args>` returns its full
  output unchanged.

## Using with agent-usage

If you use Herdr's `agent-usage` mod, `integrations/agent-usage/quota.js`
feeds `model-runway` readings into its sidebar widget (Fable, OpenCode Go,
Kimi, Z.AI, and Gemini/Antigravity) and writes a fallback Claude cache
when Claude's statusline cache is absent. Run `./install.sh --with-agent-usage`
and follow [docs/AGENT_USAGE.md](docs/AGENT_USAGE.md) to wire the hooks.

## Develop

```sh
bun test                      # model: parsing, tightest-window, formatting
sh tests/launcher.test.sh     # launcher: pane/tab/fallback decisions
herdr-app check mods/quota    # after every mod change
```

To try `install.sh` without touching your real setup:

```sh
tmp=$(mktemp -d)
HOME="$tmp" HERDR_APP_HOME="$tmp/.config/herdr-app" ./install.sh
```

## Uninstall

Remove the three links (no data is stored elsewhere):

```sh
rm -f ~/.config/herdr-app/mods/quota ~/.local/bin/quota-herdr ~/.claude/skills/quota-herdr
```

MIT licensed — see [LICENSE](LICENSE).
