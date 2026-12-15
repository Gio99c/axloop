# Measure the browsing agent

[WebArena-Verified Hard pilot](arena.md) · [MiniWoB++ visual pilot](results/visual/README.md) · [Earlier text graph experiments](results/README.md)

## MiniWoB++

The visual protocol compares three ways of showing the same MiniWoB++ tasks to a vision agent. All three send images and use the same coordinate, pointer and keyboard actions. Each episode runs independently on its own live source page.

| Mode | What supplies the pixels | What the model receives |
|---|---|---|
| replay | Sandboxed rrweb reconstruction in an offline context | Initial viewport, then patches |
| crop | Live BrowserGym screenshot | Patches from a full pixel comparison |
| screenshot | Live BrowserGym screenshot | Full viewport on every decision |

The [original pilot](results/visual/README.md) at commit `8d869b7` used full-frame comparison for both replay and crop. New replay trials use [event-driven capture](regions.md). The crop control continues to compare full screenshots. The comparison now includes the cost and behavior of each update algorithm.

Replay limits readback to predicted regions and compares just the captured pixels. An idle observation can skip capture. A broad or uncertain update sends a full image. Both patch modes send absolute offsets and refresh every fifth update. The model returns full viewport coordinates.

For all three modes, the pinned HTML files are served over loopback for same-origin stylesheet access. The replay browser can retrieve local fixture images and fonts from disk. BrowserGym generates live screenshots for every mode. Replay uses only their dimensions, with a persistent mirror capture session at BrowserGym's scale. Model input always comes from reconstructed pixels. New reports show captured area and skipped captures. Full-frame fidelity checks run separately to keep their cost out of agent timing.

Pixel agreement counts the fraction of identical RGB pixels in a viewport. Large unchanged backgrounds can hide small but important differences. New PNG bytes count each newly added image once. Requests also resend prior conversation history. Event bytes are the size of the recorder events encoded with Python JSON before compression. They travel between the source and mirror, separate from the model's input.

## Read the results for free

From the repository root with Node and Python 3 installed, run

```sh
npm run bench
```

This reports the saved ten-task pilot. GitHub Actions checks all saved reports, the report logic and the browser-only microbenchmark. CI never needs an inference key.

## Run new trials

1. Install Node.js 22+, Python 3, [uv](https://docs.astral.sh/uv/) and curl. Use macOS or Linux. A Linux host also needs the system libraries for Playwright Chromium.
2. Install the project, pinned MiniWoB++ tasks and the Chromium build used by BrowserGym.

```sh
npm ci
npm run bench:setup
```

3. Set `OPENAI_API_KEY` in your environment. Choose **one** suite. The following commands make paid API requests.

| Command | Episodes per arm | Max decisions per episode | Purpose |
| --- | ---: | ---: | --- |
| `npm run bench -- --visual tiny` | 4 | 5 | BrowserGym's complete miniwob_tiny_test, two tasks with two seeds each |
| `npm run bench -- --visual pilot` | 10 | 10 | Hand-selected interaction types, first manifest seed per task |
| `npm run bench -- --visual full` | 625 | 10 | BrowserGym's miniwob manifest, 125 tasks with five seeds each |

The full visual comparison can make up to **18,750 requests**. There is no automatic spend cap. The tiny and pilot timings on the machines used here were about 40 seconds and two minutes respectively in the older two-arm experiment. Budget about six minutes for the visual pilot. Provider queues and retries can change wall time.

An optional second argument selects a new output directory.

```sh
npm run bench -- --visual pilot .benchmarks/experiment-2
python3 benchmarks/report.py .benchmarks/experiment-2
```

Rerunning with the same directory resumes completed episodes, including scored failures. Changes to the runner, browser bundle, task files, platform, model settings or manifest require a fresh directory. An interrupted attempt can incur charges before it is saved. Provider failures abort the run. The runner uses a 120-second request timeout. Keep local outputs private, as they include simulated goals, actions and model output. Incomplete runs do not receive a summary.

Omit `--visual` to run the original semantic graph versus screenshot comparison. Each protocol uses its own default output directory under `.benchmarks/`.

## Protocol

- **Environment.** BrowserGym 0.14.3's [MiniWoB++ port](https://github.com/ServiceNow/BrowserGym/blob/main/browsergym/miniwob/README.md), [pinned upstream tasks](https://github.com/Farama-Foundation/miniwob-plusplus/tree/7fd85d71a4b60325c6585396ec4f48377d049838), default BrowserGym action set, Chromium and automatic reward. We take seeds and limits directly from [BrowserGym's benchmark definitions](https://github.com/ServiceNow/BrowserGym/blob/main/browsergym/experiments/src/browsergym/experiments/benchmark/configs.py). Each episode gets a fresh environment. Runs rotate which interface goes first by manifest position within the selection.
- **Model.** GPT-6.2 Astra, low reasoning, Responses API, a 1,024-token generation cap per call, with all prior observations and replies in the current episode. Same goal, common instructions and one JSON action per model decision. An invalid action consumes a no-op step. A stop ends the attempt. The model receives no grader state or reward.
- **Graph-only variant.** Run the built browser-side observer on BrowserGym's own page. Send semantic nodes once, followed by additions, changes and removals. A graph click revalidates the element and maps its ID to BrowserGym's click action. The script drives this through Python to use the standard grader. The Node graph API and model-generated programs are outside this test.
- **Screenshot.** Send BrowserGym's viewport image at its native observation size. Use image coordinates for clicks, pointer movement, double clicks and button down/up. Both arms can type, press keys and scroll. The graph arm lacks pixel actions and image fallback. This measures each interface together with its targeting tools. The screenshot arm uses a custom prompt, separate from the provider's native computer tool or any commercial product.
- **Metrics.** Success means positive cumulative task reward. Elapsed time starts before environment creation and includes reset, observation, model requests, actions and grading through the final step, excluding teardown. BrowserGym generates its standard observations in both arms. Mean seconds includes stops and failures. Shared-win median compares the same successful episodes. USD per success divides total estimated model spend across all completed attempts by wins. [Standard short-context rates](https://developers.openai.com/api/docs/models/gpt-6.2-astra) in USD per million tokens are 8 input, 0.40 cached input, 10 cache write and 40 output. The report omits cost if usage is missing or outside the supported context range. Excludes infrastructure and aborted attempts.

## Scope

This is a local benchmark of browser interactions. A full BrowserGym run, a live multi-site browsing evaluation and desktop computer-use benchmarks answer different questions. Do not rank the ten-task pilot against results from other protocols. For details on the task suites see [The BrowserGym Ecosystem for Web Agent Research](https://arxiv.org/abs/2412.05467).
