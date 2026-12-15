#!/usr/bin/env bash
set -euo pipefail
if [ "$#" -eq 0 ]; then
  python3 benchmarks/report.py benchmarks/results/visual
  exit
fi
mode=graph
options=(--python 3.11 benchmarks/run.py)
if [ "$1" = "--visual" ]; then
  mode=visual
  options+=(--visual)
  shift
fi
suite=${1:-}
case "$suite" in
  tiny) eta=1m ;;
  pilot) eta=3m ;;
  full) eta=4h ;;
  *) echo "Use tiny, pilot, or full" >&2; exit 2 ;;
esac
if [ "$mode" = visual ]; then
  case "$suite" in
    tiny) eta=2m ;;
    pilot) eta=6m ;;
    full) eta=6h ;;
  esac
fi
out=${2:-".benchmarks/$mode-$suite"}
mkdir -p "$out"
LOG="$out/session.log"
exec > >(tee -a "$LOG") 2>&1
command -v agent-progress >/dev/null && CLAUDE_CODE_SESSION_ID="${CODEX_THREAD_ID:-}" agent-progress start "axloop-$suite" --pid $$ --log "$LOG" --eta "$eta" >/dev/null 2>&1 || true
: "${OPENAI_API_KEY:?Set OPENAI_API_KEY to run paid trials}"
npm run build
uv run "${options[@]}" "$suite" "$out"
python3 benchmarks/report.py "$out"
