# Train the Local Skeleton fitter

This small model has one job. Given six measured fields, optional corrections and any fixed values, write a unified diff for Patchling to apply to `motion.json`. The measurements come from the mesh survey in `nanoodle-js/src/humanoid/fit.mjs`. The model reads numbers and short English notes. It gets no images. You can inspect the resulting joints before using [Moveset](../README.md).

## Reproduce

Run from the web project root. Use Python 3.12, PyTorch 2.13.0 and NumPy 2.6.0. The [motion requirements](../requirements.txt) include both. Node.js 24 and the matching local JavaScript SDK are required for the last step. After installation these commands use no network.

```sh
scripts=scripts/humanoid/compact
out=out/compact
sdk="${NANOODLE_JS:-../nanoodle-js}"
python "$scripts/dataset.py" "$out/arrays" --train 262144
python "$scripts/train.py" "$out/arrays" "$out/run" --steps 7600
python "$scripts/export.py" "$out/arrays" "$out/run/editor.pt" "$out/run"
python "$scripts/export.py" "$out/arrays" "$out/run/editor.pt" "$out/run" --test
python "$scripts/probes.py" "$out/phrases.json"
node "$scripts/compare.mjs" "$sdk" "$out/run/compact.json" "$out/phrases.json" "$out/observations.json"
```

Training uses CUDA when available. Choose `--no-graph` to run CUDA without graph capture or `--cpu` to train on the CPU. The fixed array seeds are 20391 for training, 7325 for development and 84012 for testing. The optimizer uses seed 3201 with batches of 128. The checkpoint is chosen by exact development sequence matches. A repeated GPU training run can give different weights.

## What is learned

- `samples.py` generates measured candidates and instructions about facing, hips, shoulders, neck, wrists and wrist reach. It supplies word tokens, exact values, and candidate offsets for relative adjustments. The targets are complete edits.
- `model.py` uses four causal transformer blocks of width 64. At each output position a single softmax selects a literal token, a pointer to a number or direction in the context, or the end of the edit. This lets a new decimal value pass through verbatim.
- `export.py` checks the checkpoint and the quantized copy. It emits `weights.mjs` for the SDK and `compact.json` for evaluation. The deployed model has 156,688 parameters. Row-scaled signed bytes and floating-point vectors use 171,144 bytes before base64 and metadata.
- `compare.mjs` runs the SDK decoder, Patchling’s one-file edit and the fit validator. It exits with a failure if a generated fit differs from the expected plan. The Local Skeleton step separately validates pin syntax, verifies every pin after generation and refuses a failed edit. The binding and skinning code only runs after validation.

For a candidate release, compare the model to the bundled one in `$sdk/src/humanoid/compact/weights.mjs`. To stage a new model, copy the exported `weights.mjs` there. Rerun the SDK’s humanoid tests and regenerate the shared makers page, Python and Rust fixtures, and web engine using the SDK’s contributor instructions. The ordinary Skeleton card continues to use the selected chat or vision model.

## What the checks measure

The stored model predicted 32,768 of 32,768 held-out synthetic edits exactly under teacher forcing, both before and after quantization. Repeating the 7,600 updates from scratch on the same RTX A6000 gave 32,766 of 32,768 on each check. Both models generated 150 of 150 plans correctly in the short-phrase exercise with the JavaScript decoder. That exercise was used during development. It repeats a small set of phrases on ten profiles and is useful as a regression check.

These scores measure following corrections on a supplied plan. They cannot tell whether the measured hips, wrists or face direction match the actual character. Review the joint sheet. Prefer an exact pin such as `wrists=41` or `facing=-Z` for a correction the model misses. A standing character with space around the hands and feet works best.
