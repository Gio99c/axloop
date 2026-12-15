# BrowserGym MiniWoB++ · December 15, 2026

**AXLoop solved 4 of 10 pilot tasks. The screenshot agent solved 9.** The four shared wins took seven model calls per interface. AXLoop gave up on the first decision in five episodes. This lowers mean duration and total spend, so use the paired timing column to compare speed at equal success.

These are two local comparisons. The [protocol](../README.md) uses the BrowserGym grader, task seeds and limits. Both agents used a custom one-action prompt. This is a measurement of the observation and targeting interfaces. The model did not write JavaScript. No leaderboard submission was made.

## pilot · 10 paired episodes

gpt-6.2-astra, low effort · Chromium 125.0.6422.26 · Linux · BrowserGym 0.14.3

| Interface | Solved | Calls | Mean seconds (all) | Median seconds (shared wins) | Token USD | USD per success |
|---|---:|---:|---:|---:|---:|---:|
| axloop | 4/10 | 16 | 3.86 | 4.71 | 0.04975 | 0.01244 |
| screenshot | 9/10 | 33 | 8.68 | 4.45 | 0.20177 | 0.02242 |

Shared wins cover 4 pairs. Cost includes failed attempts.

| Task | Seed | AXLoop | Screenshot |
|---|---:|---|---|
| miniwob.click-button | 13 | pass · 1 calls · 3.23s | pass · 1 calls · 3.05s |
| miniwob.click-link | 10 | stop · 1 calls · 1.75s | pass · 1 calls · 2.73s |
| miniwob.click-checkboxes | 0 | pass · 2 calls · 4.92s | pass · 2 calls · 5.85s |
| miniwob.click-tab | 32 | pass · 1 calls · 4.50s | pass · 1 calls · 2.90s |
| miniwob.enter-text | 0 | pass · 3 calls · 7.32s | pass · 3 calls · 7.13s |
| miniwob.login-user | 0 | stop · 1 calls · 1.82s | pass · 5 calls · 11.16s |
| miniwob.choose-date | 2 | stop · 4 calls · 9.00s | limit · 10 calls · 29.44s |
| miniwob.click-color | 29 | stop · 1 calls · 1.79s | pass · 1 calls · 2.67s |
| miniwob.drag-box | 32 | stop · 1 calls · 2.17s | pass · 4 calls · 9.84s |
| miniwob.email-inbox-reply | 13 | stop · 1 calls · 2.05s | pass · 5 calls · 12.02s |

### What failed

| Task | Observation or action gap |
|---|---|
| Link and color | AXLoop returned no semantic nodes on a replay of these seeds. |
| Login | The username field appeared. The password label appeared without an actionable password field. |
| Email | The graph exposed the inbox heading and omitted the message rows. |
| Drag | Only Submit appeared. The AXLoop prompt also lacked a pointer-drag action. |
| Calendar | Both opened the calendar and typed a date. AXLoop attempted submit and stopped. The screenshot agent repeated a click until its step cap. |

**Recommendation.** Fix missing controls first. Compare graph-only, screenshot-only and a hybrid with the same pointer actions and fresh seeds. These ten examples are now development cases.

## tiny · 4 paired episodes

gpt-6.2-astra, low effort · Chromium 125.0.6422.26 · Darwin · BrowserGym 0.14.3

| Interface | Solved | Calls | Mean seconds (all) | Median seconds (shared wins) | Token USD | USD per success |
|---|---:|---:|---:|---:|---:|---:|
| axloop | 4/4 | 7 | 4.77 | 5.18 | 0.01805 | 0.00451 |
| screenshot | 4/4 | 7 | 5.25 | 5.70 | 0.03102 | 0.00776 |

Shared wins cover 4 pairs. Cost includes failed attempts.

| Task | Seed | AXLoop | Screenshot |
|---|---:|---|---|
| miniwob.click-dialog | 28 | pass · 1 calls · 4.77s | pass · 1 calls · 2.53s |
| miniwob.click-dialog | 14 | pass · 1 calls · 2.34s | pass · 1 calls · 7.08s |
| miniwob.click-checkboxes | 7 | pass · 2 calls · 5.59s | pass · 2 calls · 4.40s |
| miniwob.click-checkboxes | 20 | pass · 3 calls · 6.39s | pass · 3 calls · 6.99s |

### Reproduction notes

The tiny suite ran on macOS. The pilot ran on Linux with Liberation fonts and a local API relay over SSH for both arms. Latencies include the relay. The browser and task files were pinned for both runs. The tiny runner predates a dependency declaration for pandas and tqdm. The two runner fingerprints therefore differ.

Each folder has a protocol file and one record per attempt. Public records replace goals with SHA-256 digests for pairing and omit raw actions, model text, and feedback. The local runner retains these for debugging. Pass means positive cumulative reward, stop means the model chose to stop, limit means it reached the step cap, and terminal without a pass means the environment ended with zero reward.

The 625-episode manifest has not been run for AXLoop. These samples cannot support a claim about state of the art.
