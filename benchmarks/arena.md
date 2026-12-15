# WebArena-Verified Hard retrieval pilot

[Results](results/arena/README.md) · [Runner](arena.py) · [Official WebArena-Verified project](https://github.com/ServiceNow/webarena-verified)

## What is measured

A custom Playwright agent completes 20 read-only tasks from the official 258-task Hard split. The published task IDs are fixed in the [manifest](results/arena/protocol.json). Five tasks come from each of four simulated sites. The selection uses only single-site retrieval tasks graded by AgentResponseEvaluator. We shuffled eligible tasks per site with Python random seed 42 in the order shopping, shopping admin, Reddit and GitLab, preferring distinct templates and filling remaining slots in shuffle order. Reddit has just two eligible templates. Task revisions occupy the legacy seed column in the JSON.

The runner checks split membership and task type before opening a page. Each attempt starts with a fresh browser context. The three modes rotate starting position by task index. Each model sees the same task description, tab titles, active tab, URL, decision count and action vocabulary. The two patch modes also receive patch instructions.

| Mode | Image source | Updates |
|---|---|---|
| screenshot | Live browser | Full viewport |
| crop | Live browser | Full capture, then compare and trim |
| replay | Sandboxed rrweb mirror | Capture predicted regions, with full fallback |

The active document resets on tab switches and main-frame navigation events. Resets require a complete image. This can include same-document URL changes. The mirror may reuse in-memory asset responses from the source for same-origin images, fonts and stylesheets. The agent sees no HTML, network log, grader feedback or reference answer. Missing assets and layout drift can change the coordinates of a target.

Each action is a JSON array parsed into an allowlisted mouse, keyboard, navigation, wait or finish operation. One decision per call, up to 30 including the final answer. The agent supplies retrieved items or reports that no answer was found. The runner wraps that answer in the official retrieval response schema and submits it with a temporary HAR to WebArena-Verified 1.2.3. Reaching the limit without an answer scores zero. Grader errors are reported separately. The [BrowserGym configuration](https://github.com/ServiceNow/BrowserGym/blob/main/browsergym/experiments/src/browsergym/experiments/benchmark/configs.py) also uses a 30-step ceiling. This pilot uses its own runner, task selection and prompt. Scores cannot be ranked against the complete benchmark.

## Read the saved scores offline

```sh
python3 benchmarks/report.py benchmarks/results/arena
```

## Run new trials

1. Use a disposable Linux environment with Docker, Node 22+, Python 3.12 and uv. Start the four [official fixture images](https://servicenow.github.io/webarena-verified/environments/) on loopback. The GitLab fixture alone requires a large download. Wait until each site responds before running trials.

```sh
docker run -d --name axloop-shopping -p 127.0.0.1:7770:80 am1n3e/webarena-verified-shopping@sha256:3e8cb9b945ea9b1c94ab26dba53e8d12dd0406abbf4bf686fd3bb2b6a5908feb
docker run -d --name axloop-shopping_admin -p 127.0.0.1:7780:80 am1n3e/webarena-verified-shopping_admin@sha256:d0531dd27ed98d0c459ff9e88118bf2ed8b660b0ed99c38837db46c065a5be13
docker run -d --name axloop-reddit -p 127.0.0.1:9999:80 am1n3e/webarena-verified-reddit@sha256:0594908059a03e5f610005689440a95c05e776e734006197c7b1eba12734cb46
docker run -d --name axloop-gitlab --shm-size=256m -p 127.0.0.1:8023:8023 am1n3e/webarena-verified-gitlab@sha256:673ba94d757c5b3f4bb55751ad8b745a33bad2b987349322403cbc41035a92e0
```

2. Install the browser and point ARENA_CONFIG at the official fixture credentials. Use the simulated accounts only. Keep the config and raw trials outside source control.

```sh
npm ci
uv run --python 3.12 --with playwright==1.44.0 playwright install chromium
mkdir -p .benchmarks
export ARENA_CONFIG="$PWD/.benchmarks/arena-fixtures.json"
curl -fsSL https://raw.githubusercontent.com/ServiceNow/webarena-verified/main/examples/configs/config.example.json -o "$ARENA_CONFIG"
```

3. Set OPENAI_API_KEY in the environment. These commands make **paid** requests to the Responses API. The first runs one selected task in all three modes. The second resumes the remaining tasks. The entire pilot allows up to 1,800 decisions plus retries and has no automatic spending cap.

```sh
bash benchmarks/arena.sh .benchmarks/arena --ids 165
bash benchmarks/arena.sh .benchmarks/arena
```

4. Stop your fixture containers when finished.

```sh
docker stop axloop-shopping axloop-shopping_admin axloop-reddit axloop-gitlab
```

The runner writes one file per completed attempt. Reuse an output directory only with the same protocol and fixture state. Reports require all three modes on all 20 tasks. The export utility strips private goals and model replies, retaining goal hashes and metrics.
