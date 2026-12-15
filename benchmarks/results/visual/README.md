# Does reconstructing the viewport help?

[Protocol and reproduction](../../README.md) · [Task manifest](protocol.json) · [Scripted demo image](initial.png) → [patch](patch.png) → [composed view](composed.png)

**Every interface solved the same ten MiniWoB++ tasks.** A vision model acted on the live page with coordinates and keyboard commands. Replay supplied pixels rendered from rrweb events. Crop supplied the same kind of positioned updates from live screenshots. Screenshot supplied a complete live viewport every turn.

Replay used **30.6% fewer input tokens** than full screenshots and saved **13.8% in estimated model fees**. Cropping live screenshots alone saved 10.7% in fees. Replay cost 3.5% less than cropping in this sample, with one fewer model decision. This pilot cannot separate that small difference from run-to-run variation.

**Mean completion time did not improve with replay.** Across ten tasks the model calls took 57.12 s for replay and 61.62 s for full screenshots. Preparing observations took 3.89 s and 0.15 s respectively, excluding setup. The benchmark includes replay diagnostics and BrowserGym's own screenshot capture. The median favored replay, but this was one run per selected task and seed.

The mirror still renders a complete image locally. The model only sees the updates and conversation history. The largest visual discrepancies were on the inbox and tab tasks. Even high pixel agreement can hide a missing control. Recorded events also add local traffic, so fewer model input tokens alone cannot establish lower total bandwidth.

## pilot · 10 matched episodes

gpt-6.2-astra, low effort · Chromium 125.0.6422.26 · Linux · BrowserGym 0.14.3

| Interface | Solved | Calls | Mean seconds (all) | Median seconds (shared wins) | Token USD | USD per success |
|---|---:|---:|---:|---:|---:|---:|
| replay | 10/10 | 32 | 9.30 | 7.34 | 0.16983 | 0.01698 |
| crop | 10/10 | 33 | 9.01 | 7.65 | 0.17591 | 0.01759 |
| screenshot | 10/10 | 32 | 9.19 | 8.25 | 0.19702 | 0.01970 |

Shared wins cover 10 episodes. Cost includes completed failures.

| Mode | Full frames | Patches | Unchanged | New PNG bytes | Total input tokens |
|---|---:|---:|---:|---:|---:|
| replay | 11 | 18 | 3 | 153,000 | 19180 |
| crop | 12 | 17 | 4 | 161,767 | 20896 |
| screenshot | 32 | 0 | 0 | 226,933 | 27642 |

Exact frames 19/32. Mean pixel agreement 99.40%. Lowest frame agreement 95.35%. Recorder event data 929,079 bytes before compression.

| Task | Seed | replay | crop | screenshot |
|---|---:|---|---|---|
| miniwob.click-button | 13 | pass · 1 call · 6.37s | pass · 1 call · 5.26s | pass · 1 call · 2.95s |
| miniwob.click-link | 10 | pass · 1 call · 4.29s | pass · 1 call · 3.10s | pass · 1 call · 3.25s |
| miniwob.click-checkboxes | 0 | pass · 2 calls · 7.98s | pass · 2 calls · 6.22s | pass · 2 calls · 8.61s |
| miniwob.click-tab | 32 | pass · 1 call · 4.10s | pass · 1 call · 5.25s | pass · 1 call · 6.05s |
| miniwob.enter-text | 0 | pass · 3 calls · 6.71s | pass · 3 calls · 9.08s | pass · 3 calls · 7.89s |
| miniwob.login-user | 0 | pass · 5 calls · 11.96s | pass · 5 calls · 11.26s | pass · 5 calls · 12.31s |
| miniwob.choose-date | 2 | pass · 9 calls · 25.00s | pass · 10 calls · 24.06s | pass · 9 calls · 24.93s |
| miniwob.click-color | 29 | pass · 1 call · 2.53s | pass · 1 call · 2.47s | pass · 1 call · 2.67s |
| miniwob.drag-box | 32 | pass · 4 calls · 8.99s | pass · 4 calls · 9.64s | pass · 4 calls · 11.00s |
| miniwob.email-inbox-reply | 13 | pass · 5 calls · 15.07s | pass · 5 calls · 13.80s | pass · 5 calls · 12.24s |

## Run notes

- The pilot uses BrowserGym's automatic grader and a custom action prompt. It covers ten selected tasks from the 625-episode suite. It does not evaluate a vendor's computer-use product or establish a leaderboard ranking.
- Chromium ran on Linux with Liberation fonts. All three interfaces used the same SSH relay to a Mac for model requests. Timing includes relay overhead. Estimated fees cover model tokens only.
- After 12 completed episodes, an API request timed out during the crop run of enter-text. The first 12 records were retained. The interrupted episode restarted from its seed. Its incomplete attempt and downtime are excluded from the reported times and fees. The initial timeout was 45 seconds with no retries. On resumption it was 120 seconds with one SDK retry allowed.
- The recorded code hash identifies the runner used for this pilot. The published runner corrects the progress counter, simplifies a list assignment and defaults to 120 seconds without retries. The published JSON keeps goal hashes and metrics and omits the original goals, actions and model replies.

Regenerate the tables from the repository root without a model key.

```sh
npm run bench
```
