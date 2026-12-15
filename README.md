# AXLoop

[![Check](https://github.com/Gio99c/axloop/actions/workflows/check.yml/badge.svg)](https://github.com/Gio99c/axloop/actions/workflows/check.yml)
[MIT](LICENSE) · Node.js 22+ · Playwright · Chromium

AXLoop lets a vision agent work against a reconstructed browser viewport. The agent sees pixels and acts at coordinates on the original Playwright page. [rrweb](https://rrweb.com/docs/recipes/live-mode) captures an initial document and streams mutations, form and scroll events to an offline replay context. AXLoop renders that context and sends a positioned PNG when the view changes.

[**WebArena-Verified Hard pilot**](benchmarks/results/arena/README.md) · [MiniWoB++ visual pilot](benchmarks/results/visual/README.md) · [Run the comparison](benchmarks/README.md) · [Earlier graph-only pilot](benchmarks/results/README.md)

## See what the agent gets

```sh
git clone https://github.com/Gio99c/axloop.git
cd axloop
npm ci
npx playwright install chromium --only-shell
npm run demo:visual
```

With Google Chrome installed, skip the browser download and run `AXLOOP_CHANNEL=chrome npm run demo:visual`. No API key required.

The [scripted demo](examples/visual.mjs) starts with this 720 × 438 image from the reconstructed page.

![Reconstructed appointment calendar before selection](benchmarks/results/visual/initial.png)

A click at (487, 236) updates the selected day and the sidebar. The next observation is this 491 × 195 crop, positioned at (34, 199). Both changes fit in a single rectangle.

![Only the new pixels in the bounding rectangle](benchmarks/results/visual/patch.png)

The demo saves the [composed result](benchmarks/results/visual/composed.png) under `.benchmarks/visual-demo` and verifies it against a fresh rendering of the mirror.

## Use it with Playwright

```js
import { attachVisual } from '@gio99c/axloop/visual'

const view = await attachVisual(page) // a loaded Playwright page
try {
  const initial = await view.observe()
  // Supply initial.png to your model. Use the original viewport for actions.
  await page.mouse.click(487, 236) // demo coordinate
  const next = await view.observe()
  console.log(next.kind, next.captured, next.rect, next.png?.length)
} finally {
  await view.close()
}
```

- **Full.** Start with a full PNG. Refresh every fifth subsequent observation, when the capture covers at least 70% of the viewport, when the affected area is uncertain, or on `observe({ full: true })`.
- **Patch.** Replace the region at `rect.x, rect.y` in the previous image. A 16-pixel margin gives the model local context. Apply updates in sequence. For a point relative to the patch, add the offsets once before acting.
- **Unchanged.** Both `rect` and `png` are null. No image needs to be sent.

The session follows main-frame navigation automatically. To switch to another tab in the same context, call `await view.observe({ page: otherTab })`. The next observation starts with a full image and subsequent reads follow that tab. Close and reattach after resizing the current document. Use a single recorder per page. Interact with the source through Playwright, including keyboard, mouse and drag operations. The model or its host must keep visual history to interpret patches.

### Event-driven capture

AXLoop uses rrweb node IDs to locate the affected controls in the mirror. It includes both the old and new locations. For DOM edits it also checks element geometry for reflow. Temporary attribute writes that cancel out between reads can be skipped. The browser still manages layout and painting internally.

- A local update requests one clipped screenshot with a 32 CSS pixel safety margin. Only that region is compared with the cached viewport. The returned patch trims matching pixels and keeps up to 16 pixels of context.
- An idle read can skip the screenshot entirely. `captured` tells you what was actually read. It can be larger than the patch in `rect`, or null when capture was skipped.
- Full refreshes replace the cache directly. Scrolling, stylesheet changes, complex selectors, uncertain geometry and large edits can trigger them. The layout check falls back to full capture above 2,000 descendants.

[Local capture measurements](benchmarks/regions.md) cover observation time and correctness. The earlier paid pilot below used full-frame comparison.

### Costs and boundaries

The live source supplies DOM events. The mirror runs in a separate offline context with a sandboxed replay iframe. Region selection is a heuristic. Large shadows, pseudo-elements, animations and other effects outside the measured boxes can leave stale pixels until a refresh. Use `observe({ full: true })` when needed. This prototype reduces the amount of new image data sent to the model when only a small region changes. It adds a second rendering context, replay overhead, and a stream of DOM events. Neither lower latency nor lower model cost follows automatically.

Use short sessions on trusted, non-sensitive pages. Recorded events can contain private text and form contents. The replayer retains history until closed. Stylesheets need to be readable by the recorder. Missing assets, cross-origin frames, canvas, video, hover, focus and animations can change what the agent sees. The replay does not execute the application's scripts. It cannot infer missing pixels from the live screenshot. A full refresh shows the current mirror and cannot repair missing source events.

## Browser-agent benchmark

In the [20-task WebArena-Verified Hard retrieval pilot](benchmarks/results/arena/README.md), full screenshots solved 17 tasks, live crops solved 16 and replay solved 16. Replay sent zero patches across 211 observations and had the highest average task time and cost per success. The comparison uses the official grader on a selected subset.

```sh
python3 benchmarks/report.py benchmarks/results/arena
```

Before event-driven capture, all three interfaces solved **10/10** tasks in a [matched MiniWoB++ pilot](benchmarks/results/visual/README.md). Replay used 31% fewer input tokens and cost 14% less in estimated model fees than full screenshots. Mean task time was 9.30 s with replay, 9.01 s with live crops and 9.19 s with full screenshots. Ten tasks with one seed each cannot establish a speed advantage or a leaderboard score.

```sh
npm run bench
```

Print the saved three-way comparison for free. [Run new tasks](benchmarks/README.md) with the same model and coordinate actions across replay patches, live screenshot patches and full screenshots.

## Optional semantic graph

Imagine a store with 300 products. Every row has the same **Choose** button. You want the first product you observe under €50. A script can wait for the price change and select the button belonging to that row.

```js
import { attach } from '@gio99c/axloop'

const ui = await attach(page) // an existing Playwright Page
try {
  await ui.click(ui.one({ role: 'button', name: 'Refresh prices' }))
  const deal = await ui.waitFor(g =>
    g.query({ role: 'listitem' }).find(row => {
      const price = g.one({ within: row, role: 'paragraph' }).text
      return Number(price.slice(1)) < 50
    })
  )
  const changes = await ui.click(ui.one({ within: deal, name: 'Choose' }))
  console.log(changes.updated.map(n => [n.id, n.role, n.text]))
} finally {
  await ui.close()
}
```

The example assumes the markup and euro price format in the [runnable demo](examples/demo.mjs). The script supplies the meaning of a price. AXLoop supplies element identity, accessible names, relationships and change detection.

Run the graph demo with `npm run demo`.

### How the graph works

1. **Attach once.** A browser-side observer indexes rendered semantic elements in the main document. It uses [dom-accessibility-api](https://github.com/eps1lon/dom-accessibility-api) for roles and accessible names. IDs live in a WeakMap, leaving page markup untouched.
2. **Track edits.** A MutationObserver and form listeners collect affected elements, subtrees, ancestors and label/control references. The next sync recomputes those candidates and sends added, changed and removed nodes to Node.js. Repeated changes before a sync coalesce.
3. **Run code locally.** Synchronous queries scan the in-memory graph without a browser round trip. Click and fill recheck the original element before using Playwright's actionability checks. Full document navigation rebuilds the graph at the next sync and retires old IDs.

### API

| Operation | Behavior |
| --- | --- |
| `await attach(page)` | Build the initial graph for one Playwright page. |
| `ui.query(filter)`, `ui.one(filter)` | Read the last synchronized view. `one` requires exactly one match. |
| `ui.get(id)`, `ui.size` | Follow parent and controls links or count nodes. |
| `await ui.sync()` | Drain pending edits. Returns `{ added, updated, removed, visited }`. Removed entries are IDs. |
| `await ui.waitFor(g => ..., timeoutMs)` | Evaluate a synchronous predicate after syncing and on page changes. Return its first truthy value. Default timeout is 5 seconds. |
| `await ui.click(node)`, `await ui.fill(node, text)` | Act on a current node and return the immediate sync result. Use `waitFor` for delayed effects. |
| `await ui.close()` | Disconnect the observer. The caller owns the page and browser. |

Filters support role, exact name or regular expression, a parent node via `within`, and disabled, checked, selected or expanded state. Results follow graph insertion order. Use the current node from `ui.get(id)` after an update. A replacement element gets a new ID, even when it has the same name. [Type definitions](src/types.ts) describe the fields.

### Boundaries

- This is a DOM-derived approximation of the accessibility tree. It covers the main document's light DOM. Cross-frame content, shadow roots, canvas pixels, occlusion, geometry and arbitrary unmarked text require other tools. Use the same Playwright page for screenshots and custom actions.
- CSS-only changes, external stylesheets and programmatic property writes without events can escape observation. Use `await ui.sync({ full: true })` when needed. A resize also invalidates the whole view. Changes to large containers can require substantial work.
- Run trusted scripts in your own process. AXLoop is a library, with no hosted code runner or sandbox. Treat page content as untrusted. Filter sensitive text and form data before sending observations to a model. Keep approval for consequential actions in your agent.
- This is a prototype. The observer runs in the page context and sites can interfere with it. An action can race a redraw. Check the resulting state before deciding whether to retry.

## Browser-only microbenchmark

```sh
npm test
npm run bench:micro
```

The [benchmark](test/bench.mjs) changes the selection among 300 plain buttons. Every method must find the same selected label. Each runs a warm-up and two 40-edit passes in opposite order. The pass total includes setup, page edits and reads. The read timer excludes the edit. The Playwright baselines solve the narrower text lookup without computing accessible names or preserving a graph.

One local run on Chrome 158, in milliseconds. Use these as an example, not a performance guarantee.

| Read strategy | Setup | Median read | Median 40-edit pass |
| --- | ---: | ---: | ---: |
| Playwright, filter inside the page | 0.01 | 0.18 | 15.71 |
| Playwright, transfer all button texts | 0.01 | 0.70 | 42.41 |
| AXLoop, incremental | 8.29 | 0.33 | 35.88 |
| AXLoop, full rescan | 8.55 | 1.03 | 67.45 |

For a known selector with a simple predicate, direct in-page Playwright was fastest. The incremental approach visited a median of 4 elements per edit versus 303 for a full rescan. This measures a local browser operation. For end-to-end agent behavior, see the [separate paired runs](benchmarks/results/README.md).

## Maintenance

[CI](.github/workflows/check.yml) runs tests, demo, benchmark and packaging checks on pull requests, main and a weekly schedule, with both Playwright Chromium and Chrome. The benchmark checks result correctness and the number of visited elements to catch accidental full rescans without a machine-specific latency threshold. Dependabot proposes weekly dependency and action updates.

A maintainer can push a version tag matching package.json, such as `v0.1.0`, to create a GitHub Release with a built package after both browser jobs pass. The workflow does not publish to npm.
