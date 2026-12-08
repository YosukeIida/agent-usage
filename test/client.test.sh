#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
unset AGENT_USAGE_TOKEN_FILE
export TZ=Asia/Tokyo
export HOME="$scratch/home"
export PATH="$scratch/bin:$root/client:$PATH"
export TEST_REQUESTS="$scratch/requests"
mkdir -p "$scratch/bin" "$HOME/.config/agent-usage"

cat >"$scratch/bin/scutil" <<'MOCK'
#!/usr/bin/env bash
[[ $# == 2 && $1 == --get && $2 == LocalHostName ]] || exit 1
echo 'synthetic-test'
MOCK
cat >"$scratch/bin/curl" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
[[ $1 == --disable && ${!#} == 'https://usage.iodine2.net/v1/import/codexbar' ]]
while [[ $1 != --header ]]; do shift; done
grep -qx 'CF-Access-Client-Id: synthetic-id' "${2#@}"
grep -qx 'CF-Access-Client-Secret: synthetic=secret' "${2#@}"
grep -qx 'X-Agent-Usage-Machine: synthetic-test' "${2#@}"
body=$(cat)
printf '%s\n' "$body" >>"$TEST_REQUESTS"
if [[ $(jq -r '.days | length' <<<"$body") == 7 ]]; then
  printf 413
else
  printf 200
fi
MOCK
chmod +x "$scratch/bin/scutil" "$scratch/bin/curl"

[[ $(agent-usage-headers 2>"$scratch/error" || :) == '' ]]
grep -q 'missing or unreadable' "$scratch/error"
printf '%s\n' 'AGENT_USAGE_CLIENT_ID=synthetic-id' 'AGENT_USAGE_CLIENT_SECRET=synthetic=secret' \
  >"$HOME/.config/agent-usage/token.env"
agent-usage-headers | jq -e '.["CF-Access-Client-Secret"] == "synthetic=secret"' >/dev/null

for tool in claude codex; do
  file=$scratch/2026-12-03_synthetic-test_+0900_${tool}.json
  jq -n --arg tool "$tool" '[{provider: $tool, updatedAt: "2026-12-03T00:00:00.123Z",
    projects: [{path: "/synthetic/private"}],
    daily: [range(8; 0; -1) | {
      date: ("2026-12-0" + tostring), inputTokens: (if $tool == "codex" then 120 else 114 end),
      cacheReadTokens: 2, outputTokens: 3,
      modelBreakdowns: [{modelName: "synthetic-model", totalTokens: 123, cost: 0.01, path: "/synthetic/private"}]
    } | if $tool == "claude" then . + {cacheCreationTokens: 4} else . end]}]' >"$file"
  : >"$TEST_REQUESTS"
  agent-usage-import "$file"
  jq -es --arg tool "$tool" '
    (map(.days | length) == [7, 1, 1, 1, 1, 1, 1, 1, 1])
    and all(.[]; .tool == $tool and .captured_at == 1796256000)
    and ([.[1:][].days[].day] == [range(1;9) | "2026-12-0" + tostring])
    and (.[1].days[0] == {
      day: "2026-12-01", cacheReadTokens: 2, outputTokens: 3,
      cacheCreationTokens: (if $tool == "claude" then 4 else 0 end),
      modelBreakdowns: [{modelName: "synthetic-model", totalTokens: 123, cost: 0.01}]
    })
    and all(.. | strings; contains("/synthetic/private") | not)
  ' "$TEST_REQUESTS" >/dev/null
done

: >"$TEST_REQUESTS"
if TZ=UTC agent-usage-import "$file" 2>/dev/null; then exit 1; fi
cp "$file" "$scratch/2026-12-03_synthetic-test_codex.json"
if agent-usage-import "$scratch/2026-12-03_synthetic-test_codex.json" 2>/dev/null; then exit 1; fi
[[ ! -s $TEST_REQUESTS ]]

export TEST_SYNC="$scratch/sync"
cat >"$scratch/bin/agent-usage-import" <<'MOCK'
#!/usr/bin/env bash
printf 'import %s\n' "${1##*/}" >>"$TEST_SYNC"
[[ ${1##*/} != *fail* ]]
MOCK
cat >"$scratch/bin/codexbar" <<'MOCK'
#!/usr/bin/env bash
[[ $1 == cost && $2 == --provider && $4 == --format && $5 == json && $6 == --days ]] || exit 1
printf 'collect %s %s\n' "$3" "$7" >>"$TEST_SYNC"
echo '[]'
MOCK
chmod +x "$scratch/bin/agent-usage-import" "$scratch/bin/codexbar"

today=$(date +%F)
backfill=$HOME/.local/share/agent-usage/backfill
state=$HOME/.local/state/agent-usage
mkdir -p "$backfill"
old=$(/bin/date -v-35d +%F)_synthetic-test_+0900_claude.json
blocked=${today}_fail_+0900_codex.json
touch "$backfill/$old" "$backfill/$blocked"
if agent-usage-sync >"$scratch/output" 2>"$scratch/error"; then exit 1; fi
grep -qx "import $old" "$TEST_SYNC"
grep -qx 'collect claude 28' "$TEST_SYNC"
grep -q 'claude missing coverage' "$scratch/error"
[[ -f "$backfill/imported/$old" && -f "$backfill/$blocked" ]]
[[ $(cat "$state/last-sync-claude") == "$today" && ! -e "$state/last-sync-codex" ]]
mv "$backfill/$blocked" "$scratch/$blocked"
agent-usage-sync >"$scratch/output" 2>"$scratch/error"
grep -qx 'collect claude 14' "$TEST_SYNC"
grep -qx 'collect codex 365' "$TEST_SYNC"
[[ $(cat "$state/last-sync-codex") == "$today" ]]

echo 'Client tests passed'
