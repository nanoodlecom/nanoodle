"""Batch the offline price API of the selected SDK, outside any developer checkout."""

import json
import sys
from importlib.metadata import distribution
from pathlib import Path


def main():
    jobs, source, command = sys.argv[1:]
    if source:
        sys.path.insert(0, source)
    import nanoodle

    if source:
        if Path(nanoodle.__file__).resolve().parent != Path(source, "nanoodle").resolve():
            raise RuntimeError("Python imported the wrong source checkout")
    else:
        package = distribution("nanoodle")
        # Refuse an unrelated library in the current interpreter, even at the
        # same version. Both the wheel and its console script must be here.
        installed = {file.locate().resolve() for file in package.files or []
                     if file.name in ("nanoodle-py", "__init__.py")}
        if package.version != nanoodle.__version__ or not {
            Path(command).resolve(), Path(nanoodle.__file__).resolve()
        }.issubset(installed):
            raise RuntimeError("Install nanoodle-py and its library in the same virtual environment")

    data = json.loads(Path(jobs).read_text(encoding="utf-8"))
    results = []
    for graph, index, chars in data["graphs"]:
        try:
            if chars is not None:
                node = graph["nodes"][0]
                field = "question" if node["type"] == "decide" else "prompt"
                node["fields"][field] = "x" * chars
            estimate = nanoodle.estimate_graph_cost(graph, data["catalogs"][index])
            item, = (entry for entry in estimate.items if entry["node_id"] == "v")
            results.append({"usd": item["usd"], "basis": item["basis"]})
        except Exception as error:
            results.append({"error": type(error).__name__})
    print(json.dumps({"version": nanoodle.__version__, "results": results}, allow_nan=False))


if __name__ == "__main__":
    main()
