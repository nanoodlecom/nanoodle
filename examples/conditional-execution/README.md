# Send a request to one of three writers

[Open this example from the guide](https://nanoodle.com/guide/graph-format#choose-a-writer)
or save [noodle-graph.json](noodle-graph.json) and use **Load** in the editor.
Save your current work first. You can follow the wires for free. Running the
workflow uses NanoGPT balance.

## Follow the request

**Technical topic?** looks at **Request** first. A No sends the request to
**Creative topic?**. Try changing the text in **Request** to see a different
route. Live decisions can vary.

| Request | Expected decisions | Writer |
| --- | --- | --- |
| How does a phone know which way is up? | Yes | Technical answer |
| Tell a tiny story about a lost mitten. | No → Yes | Playful answer |
| Make a grocery list for a picnic. | No → No | Direct answer |

**Shared context** suggests one point to cover. On the active route, a Join
step puts that point below the original request. Each writer keeps its own
style instructions. Read the selected reply in **Answer**. The other writers
should be skipped. The estimate allows for all six model steps. A successful
run normally uses three calls for the phone question or four for the other
two examples.

## Make your own branch

1. Add **Decide**, select **yes / no** and check **Enable Yes/No branching**.
2. Connect **yes** and **no** to the first step on each route. The selected
   port passes on the input text, or the answer if there was no text. In the
   editor, a prompt you typed in the next step then stays as it is.
   The regular **text** port carries the decision.
3. Send any shared information to both routes. It cannot activate a route
   by itself. Use **Join** at the end to collect the active reply, or wire
   both routes into the same input.

An invalid decision opens neither port. An older Decide gate keeps its original
behavior. Choose a runner that supports `decide-branch` and export a fresh
standalone app if you add branching to an existing workflow.

## Check the routes offline

From the repository root, use the Playwright installation from the
[browser tests](../../CONTRIBUTING.md). The test imports the original gate
and this graph, then checks the editor, app preview and standalone export.
The SDK and MCP tests use the same graph with simulated decisions.

```sh
NANOODLE_PLAYWRIGHT=/path/to/playwright/index.mjs node scripts/smoke-decider-branches.mjs
```
