"""Train the fit editor on one GPU or on CPU."""

import argparse
import json
import math
import time
from pathlib import Path

import numpy as np
import torch
from model import Editor, measure


def main():
    args = argparse.ArgumentParser()
    args.add_argument("data", type=Path)
    args.add_argument("out", type=Path)
    args.add_argument("--width", type=int, default=64)
    args.add_argument("--layers", type=int, default=4)
    args.add_argument("--steps", type=int, default=4000)
    args.add_argument("--batch", type=int, default=128)
    args.add_argument("--seed", type=int, default=3201)
    args.add_argument("--lr", type=float, default=0.002)
    args.add_argument("--no-graph", action="store_true")
    args.add_argument("--cpu", action="store_true")
    a = args.parse_args()
    start = time.monotonic()
    a.out.mkdir(exist_ok=True, parents=True)
    use_gpu = torch.cuda.is_available() and not a.cpu
    dev = "cuda" if use_gpu else "cpu"
    use_graph = use_gpu and not a.no_graph
    torch.manual_seed(a.seed)
    torch.set_num_threads(1)
    model = Editor(a.width, a.layers).to(dev)
    torch.set_float32_matmul_precision("high")
    train, valid = (
        torch.from_numpy(np.load(a.data / (split + ".npy"))).long().to(dev) for split in ["train", "dev"]
    )
    print(
        dev, torch.__version__, sum(p.numel() for p in model.parameters()), "parameters", vars(a), flush=True
    )
    i = torch.arange(a.steps + 10, dtype=torch.float32)
    schedule = a.lr * torch.minimum(
        (i + 1) / 120, 0.525 + 0.475 * ((i - 120).clamp(min=0) / (a.steps - 120) * math.pi).cos()
    )
    schedule = schedule.to(dev)
    counter = torch.zeros(1, device=dev, dtype=torch.long)
    rate = schedule[0].clone()
    optimizer = torch.optim.AdamW(
        model.parameters(), lr=rate, weight_decay=0.025, betas=(0.9, 0.98), capturable=use_graph, fused=use_gpu
    )
    enable_amp = use_gpu and torch.cuda.is_bf16_supported()

    def run():
        optimizer.zero_grad(set_to_none=True)
        rate.copy_(schedule.gather(0, counter).squeeze(0))
        counter.add_(1)
        rows = torch.randint(len(train), (a.batch,), device=dev)
        batch = train.index_select(0, rows)
        with torch.autocast(device_type=dev, dtype=torch.bfloat16, enabled=enable_amp):
            loss = model.loss(batch)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
        return loss.detach()

    if use_graph:
        stream = torch.cuda.Stream()
        stream.wait_stream(torch.cuda.current_stream())
        with torch.cuda.stream(stream):
            for _ in range(5):
                run()
        torch.cuda.current_stream().wait_stream(stream)
        graph = torch.cuda.CUDAGraph()
        with torch.cuda.graph(graph, stream=stream):
            result = run()
    best = -1
    record = []
    for step in range(6 if use_graph else 1, a.steps + 1):
        if use_graph:
            graph.replay()
        else:
            result = run()
        if step % 250 == 0 or step in {10, 50, 100, a.steps}:
            loss = result.item()
            data = {"step": step, "loss": round(loss, 7), "seconds": round(time.monotonic() - start, 2)}
            if not math.isfinite(loss):
                raise ValueError(data)
            if step % 250 == 0 or step == a.steps:
                data.update(measure(model, valid))
                if data["exact"] >= best:
                    best = data["exact"]
                    torch.save(
                        {"weights": model.state_dict(), "cfg": model.config(), "dev": data},
                        a.out / "editor.pt",
                    )
                (a.out / "curve.json").write_text(json.dumps(record + [data], indent=2) + "\n")
            record.append(data)
            print(json.dumps(data), flush=True)
    print("train updates", counter.item(), "top dev", best, flush=True)


if __name__ == "__main__":
    main()
