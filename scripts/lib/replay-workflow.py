"""Replay one workflow against the local test provider and report step status."""

import json
from pathlib import Path
import sys

from nanoodle import Workflow


graph, catalog, origin = sys.argv[1:]
if not origin.startswith("http://127.0.0.1:") or not origin.split(":")[-1].isdigit():
    raise ValueError("The test server must be local")

workflow = Workflow.load(
    graph,
    api_key="test-only",
    base_url=origin,
    catalog=json.loads(Path(catalog).read_text()),
    poll_intervals={"audio": 0.001, "video": 0.001, "model3d": 0.001},
)
result = workflow.run(timeout=180)
# Keep the joined text for the writer route check. Leave media in the child process.
print(json.dumps({
    "loadWarnings": workflow.warnings,
    "cost": result.cost_usd,
    "errors": result.errors,
    "nodes": {key: {"status": node.status, "skipReason": node.skip_reason} for key, node in result.nodes.items()},
    "outputs": {output.key: result.outputs[output.key] if output.type == "join" else bool(result.outputs[output.key])
                for output in workflow.outputs},
}))
