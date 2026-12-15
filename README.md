# AXLoop

[![Check](https://github.com/Gio99c/axloop/actions/workflows/check.yml/badge.svg)](https://github.com/Gio99c/axloop/actions/workflows/check.yml)
[MIT](LICENSE) · Node.js 22+ · Playwright · Chromium

A live, queryable graph of a web page for browser agents. Write a program that watches the page, picks a target, and acts. The program can keep intermediate observations out of the model's context.

## Browser-agent benchmark

[**MiniWoB++ results**](benchmarks/results/README.md) · [Run the comparison](benchmarks/README.md)

On a local 10-task BrowserGym pilot, AXLoop solved **4/10** and the same model with screenshots solved **9/10**. AXLoop cost less per success. It missed interactive controls and was slightly slower on the four tasks both agents solved. These are exploratory results.

```sh
npm run bench
```

This prints the checked-in pilot results offline. A new paired run requires an explicit suite and an API key.

## Example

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

## Try it locally

```sh
git clone https://github.com/Gio99c/axloop.git
cd axloop
npm ci
npx playwright install chromium --only-shell
npm run demo
```

With Google Chrome already installed, you can skip the browser download and use `AXLOOP_CHANNEL=chrome npm run demo`. The demo runs on an in-memory page with no model, API keys or external site.

```text
Watching 2 products
Under €50: Ink €48 Choose
Graph update: [ [ 11, 'status', 'Selected Ink' ] ]
```

## How it works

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
