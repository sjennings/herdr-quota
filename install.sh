#!/bin/sh
# Links this checkout into herdr-app, PATH and Claude Code. Rerun after moving it.
# Pass --with-agent-usage to also copy the agent-usage bridge (quota.js and icons/zai.svg).
set -eu
with_agent_usage=0
for arg in "$@"; do
  case "$arg" in
    --with-agent-usage) with_agent_usage=1 ;;
    -h|--help)
      echo "usage: ./install.sh [--with-agent-usage]"
      exit 0
      ;;
    *)
      echo "install.sh: unknown option: $arg" >&2
      echo "usage: ./install.sh [--with-agent-usage]" >&2
      exit 2
      ;;
  esac
done

here=$(cd "$(dirname "$0")" && pwd)
herdr_home=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
link() { mkdir -p "$(dirname "$2")"; ln -sfn "$1" "$2"; echo "linked $2 -> $1"; }
link "$here/mods/quota" "$herdr_home/mods/quota"
link "$here/bin/quota-herdr" "$HOME/.local/bin/quota-herdr"
link "$here/skill/quota-herdr" "$HOME/.claude/skills/quota-herdr"
herdr-app check "$herdr_home/mods/quota"

if [ "$with_agent_usage" -eq 1 ]; then
  au_dir="$herdr_home/mods/agent-usage"
  if [ ! -d "$au_dir" ]; then
    echo "install.sh: $au_dir does not exist; install or copy Herdr's agent-usage mod first (see docs/AGENT_USAGE.md)" >&2
    exit 1
  fi
  copy() { mkdir -p "$(dirname "$2")"; rm -f "$2"; cp "$1" "$2"; echo "copied $2 <- $1"; }
  # Herdr's module loader rejects relative imports that symlink outside the mod directory.
  copy "$here/integrations/agent-usage/quota.js" "$au_dir/quota.js"
  copy "$here/integrations/agent-usage/icons/zai.svg" "$au_dir/icons/zai.svg"
  herdr-app check "$au_dir"
  if [ ! -f "$au_dir/glance.js" ] || ! grep -q './quota.js' "$au_dir/glance.js" 2>/dev/null; then
    echo "note: $au_dir/glance.js does not import ./quota.js yet — see docs/AGENT_USAGE.md to finish wiring it."
  fi
fi
