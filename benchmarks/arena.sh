#!/usr/bin/env bash
set -euo pipefail
out=${1:-.benchmarks/arena}
if (( $# > 0 )); then shift; fi
mkdir -p "$out"
LOG="$out/session.log"
exec > >(tee -a "$LOG") 2>&1
command -v agent-progress >/dev/null && CLAUDE_CODE_SESSION_ID="${CODEX_THREAD_ID:-}" agent-progress start axloop-arena --pid $$ --log "$LOG" --eta 50m >/dev/null 2>&1 || true
: "${OPENAI_API_KEY:?Set OPENAI_API_KEY to run paid trials}"
: "${ARENA_CONFIG:?Set ARENA_CONFIG to the WebArena-Verified fixture config path}"
npm run build
uv run --python 3.12 benchmarks/arena.py "$out" "$@"
if (( $# == 0 )); then python3 benchmarks/report.py "$out"; fi
