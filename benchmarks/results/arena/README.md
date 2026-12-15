# Does replay help on longer browsing tasks?

[Protocol and reproduction](../../arena.md) · [Task manifest](protocol.json) · [Runner](../../arena.py)

**Full screenshots solved 17 of 20 tasks. Live crops and replay each solved 16.** Screenshots solved every task either alternative solved. The live crop mode had the lowest average time and model cost per success. Screenshots had the fastest median on the 15 tasks all three solved. The one-task accuracy difference is too small to establish a reliable ranking.

Replay averaged **43.79 seconds per task** and **$0.216 per success**. Compared with full screenshots, that was 44% longer and 31% more expensive per success. The completed trials cost an estimated $8.60 in model tokens.

## Where the time went

1. **Replay never sent a patch.** Out of 211 observations, 91 were initial views or document resets. Another 109 sent full frames and 11 indicated no change. Live screenshot comparison produced 35 patches. The pilot did not log individual fallback reasons.
2. **Initial views and document resets dominated replay time.** These 91 observations took 174 of the 211 seconds spent preparing observations. This includes tab metadata, recorder setup, rebuilding the document and capturing the first image.
3. **Two tasks accounted for 23 of the 29 extra calls relative to screenshots.** Comparing canceled and completed orders took 26 calls versus 15. Looking up personal projects without stars took 26 versus 14. Both interfaces ultimately solved both tasks.
4. **Visual drift is a risk.** In separate GitLab preflight sessions the mirror shifted project names to the right and omitted some icons. Clicks use absolute coordinates on the live page. No full reference images were captured during timed replay, so this observation cannot explain individual failures conclusively.

The next experiment should use the live screenshot crop mode as a baseline and measure whether selective full refreshes help on tasks that require comparing several pages. For the replay path, log fallback reasons before optimizing further. Reuse the same tasks only as development checks.

## WebArena-Verified Hard retrieval pilot · 20 matched episodes

gpt-6.2-astra, low effort · Chromium 125.0.6422.26 · Linux · WebArena-Verified 1.2.3

| Interface | Solved | Calls | Mean seconds (all) | Median seconds (shared wins) | Token USD | USD per success |
|---|---:|---:|---:|---:|---:|---:|
| replay | 16/20 | 211 | 43.79 | 34.81 | 3.45209 | 0.21576 |
| crop | 16/20 | 172 | 28.30 | 27.92 | 2.35036 | 0.14690 |
| screenshot | 17/20 | 182 | 30.31 | 25.46 | 2.80043 | 0.16473 |

Shared wins cover 15 episodes. Cost includes completed failures.

| Mode | Full frames | Patches | Unchanged | New PNG bytes | Total input tokens |
|---|---:|---:|---:|---:|---:|
| replay | 200 | 0 | 11 | 17,728,140 | 1803226 |
| crop | 137 | 35 | 0 | 14,392,410 | 981687 |
| screenshot | 182 | 0 | 0 | 16,839,714 | 1306678 |

Mirror captured 184,320,000/194,457,600 pixels (94.8%). Skipped 11/211 captures. Pixel fidelity is tested separately. Recorder event data 127,717,134 bytes before compression.

| Mode | Initial views and resets | Mean observation ms | Total model s | Total browser + grading s | Grade errors |
|---|---:|---:|---:|---:|---:|
| replay | 91 | 999.2 | 527.08 | 348.78 | 0 |
| crop | 93 | 172.7 | 413.11 | 152.85 | 0 |
| screenshot | 95 | 210.8 | 440.85 | 165.33 | 0 |

| Task | Task revision | replay | crop | screenshot |
|---|---:|---|---|---|
| shopping.235 | 2 | failure · 9 calls · 45.76s | failure · 9 calls · 37.49s | failure · 9 calls · 37.11s |
| shopping.165 | 2 | pass · 3 calls · 11.45s | pass · 3 calls · 9.40s | pass · 3 calls · 9.70s |
| shopping.148 | 2 | pass · 10 calls · 45.15s | pass · 10 calls · 32.73s | pass · 10 calls · 34.92s |
| shopping.323 | 2 | pass · 10 calls · 49.97s | pass · 10 calls · 37.14s | pass · 10 calls · 52.12s |
| shopping.142 | 2 | failure · 10 calls · 50.25s | failure · 10 calls · 36.70s | failure · 10 calls · 34.41s |
| shopping_admin.186 | 2 | failure · 8 calls · 26.30s | pass · 5 calls · 15.33s | pass · 10 calls · 32.20s |
| shopping_admin.196 | 2 | pass · 26 calls · 106.62s | pass · 14 calls · 43.73s | pass · 15 calls · 44.64s |
| shopping_admin.212 | 2 | failure · 9 calls · 29.76s | failure · 8 calls · 24.22s | failure · 5 calls · 15.39s |
| shopping_admin.110 | 2 | pass · 20 calls · 60.99s | pass · 19 calls · 52.14s | pass · 18 calls · 47.53s |
| shopping_admin.42 | 2 | pass · 2 calls · 8.04s | pass · 2 calls · 6.89s | pass · 2 calls · 6.74s |
| reddit.31 | 2 | pass · 8 calls · 34.81s | pass · 8 calls · 28.02s | pass · 8 calls · 22.18s |
| reddit.29 | 2 | pass · 7 calls · 22.16s | pass · 7 calls · 20.37s | pass · 7 calls · 20.58s |
| reddit.68 | 2 | pass · 16 calls · 78.59s | failure · 10 calls · 32.21s | pass · 16 calls · 51.66s |
| reddit.66 | 2 | pass · 7 calls · 24.06s | pass · 8 calls · 21.98s | pass · 6 calls · 13.72s |
| reddit.28 | 2 | pass · 9 calls · 32.83s | pass · 9 calls · 26.45s | pass · 9 calls · 25.46s |
| gitlab.297 | 2 | pass · 9 calls · 46.18s | pass · 8 calls · 28.93s | pass · 8 calls · 29.69s |
| gitlab.788 | 4 | pass · 5 calls · 25.91s | pass · 5 calls · 16.61s | pass · 5 calls · 18.09s |
| gitlab.303 | 2 | pass · 10 calls · 41.59s | pass · 8 calls · 27.92s | pass · 10 calls · 40.39s |
| gitlab.172 | 2 | pass · 26 calls · 107.49s | pass · 14 calls · 44.53s | pass · 14 calls · 48.03s |
| gitlab.349 | 3 | pass · 7 calls · 27.98s | pass · 5 calls · 23.17s | pass · 7 calls · 21.64s |

## What the pilot measured

- All three modes used GPT-6.2 Astra with low reasoning effort, the complete observation history for that attempt, one JSON action per decision and a 30-decision limit. One attempt per mode and task. The [manifest](protocol.json) identifies the task revisions, browser viewport and runner fingerprint.
- The [official WebArena-Verified evaluator](https://github.com/ServiceNow/webarena-verified) scored the final retrieval responses with each session's HAR. The pilot covers five simulated tasks per site, selected from the Hard split. The task mix omits state changes, multiple-site tasks and the other environments. The sites and tasks were known during development. This is a local interface comparison. A published full-suite score would use a different task mix.
- Timing starts before browser context creation and includes authentication, navigation, observation, model requests, actions, teardown and grading. Model time includes the network and SSH relay. The other time includes browser work and grading. Observation time includes reading tab metadata. Trials ran in parallel on a shared Linux host, with one active mode per task. The published runner defaults to serial execution. Tiny timing differences are inconclusive.
- The [model token rates](https://developers.openai.com/api/docs/models/gpt-6.2-astra) account for input, cache reads and writes, and output. USD per success includes all completed failures. Infrastructure costs are excluded. The relay allowed two retries on API errors. The standalone client allows one.
- An initial run stopped during navigation while reading tab titles. No episode completed before the fix. Its 19 model requests used 81,464 input and 234 output tokens and are excluded from the tables. Cache details were unavailable for these requests. A fresh directory was used for the entire scored pilot.

## Reproduce the tables

The JSON files contain goal hashes, timings, usage and grades. Model outputs, screenshots, site credentials and HAR files are omitted.

```sh
python3 benchmarks/report.py benchmarks/results/arena
```
