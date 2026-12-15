# Measuring event-driven capture

These tests isolate the cost of producing a visual observation. A clipped screenshot reduces the pixels read back from Chromium. Chromium still decides how much of the page to lay out and paint. The measurements do not establish end-to-end agent speed or model cost.

## Local Playwright comparison

The [test](../test/regions.mjs) used Chrome 158.0.8127.108 on macOS, a 1280 × 720 viewport and 120 grid cells. Four runs per build alternated order against [the previous version](https://github.com/Gio99c/axloop/tree/8d869b7). Each run started with an untimed full image. Ten timed observations followed, including two idle reads and two periodic refreshes. The timer covered the complete `observe()` call. After each call, the test applied the returned update to the previous image and compared the result to the live page outside the timer.

| Observation | Count per version | Previous mean | New mean |
|---|---:|---:|---:|
| Changed cell | 24 | 49.52 ms | 41.53 ms |
| Idle | 8 | 35.12 ms | 1.45 ms |
| Scheduled refresh | 8 | 41.24 ms | 34.40 ms |
| All | 40 | 44.99 ms | 32.09 ms |

Both builds matched the live pixels on all 40 updates. The new build requested **21.2%** of the previous screenshot area. Mean observation time fell **28.7%**. The update mix matters, especially the fraction of idle observations. Full-refresh timings also varied between runs.

Run locally with Chrome installed. The optional argument points to a previous build's visual.js alongside its original stream.js.

```sh
npm run build
AXLOOP_CHANNEL=chrome node test/regions.mjs
```

## MiniWoB++ replay check

[verify_trace.py](verify_trace.py) feeds prior replies through the action parser and the BrowserGym grader. It checks the composed mirror against an independent full capture of that same mirror at every decision. The extra verification images are excluded from capture counts. A match verifies reconstruction of the replay image. Fidelity to the live site is a separate question.

The ten tasks use the saved actions from the [original visual pilot](results/visual/README.md). Replay checks use Linux, Chromium 125, BrowserGym 0.14.3 and 1.5× capture scale. At this scale focus changes can repaint unrelated form controls, so they request full images. The check runs without a model call. Reusing the actions cannot measure how a model would respond to the new observations.

All **32/32** decision frames matched a fresh mirror image. The saved actions completed **10/10** tasks. Captures totaled **4,183,623 of 5,115,456 pixels** including the ten initial images, an 18.2% reduction. The patched reader spent 3.032 s preparing observations. An earlier diagnostic run that fell back to full capture on every step took 3.005 s. These single runs show no measurable speed advantage on the small MiniWoB++ viewport. The diagnostic run used the same persistent capture session and skipped pixel comparison, so it differs from the original paid pilot.

With the [benchmark dependencies](README.md) installed and a private pilot directory containing the original replies, run

```sh
python3 benchmarks/verify_trace.py .benchmarks/visual-pilot
```

The public result files omit the replies and cannot be used to replay actions.
