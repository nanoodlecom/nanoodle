"""Offline tests for the voice search. No corpus or meter weights required."""

import itertools
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from cast_search import acceptable, combine
from evidence import distance_check, paired
from hillclimb import (
    allowed,
    blends,
    expression_gap,
    local_steps,
    prompts,
    propose,
    readable,
    stable,
    voice_limits,
)
from naturalness import FLOOR, KEYS, compare, describe, prosody, scales
from performance import AXES, check_settings, check_tuning, model_settings, shared_axes
from readings import identities, objective, subset
from score import transcript_loss


class MeterCacheTest(unittest.TestCase):
    def test_reuse_only_identical_pcm_and_text(self):
        import sqlite3
        from contextlib import closing

        from readings import Meters, meter_cache

        samples = np.arange(80, dtype="f") / 80
        events = []

        def worker(db):
            meter = Meters.__new__(Meters)
            meter.cache = db

            def infer(items):
                events.append([label for label, _ in items])
                return [
                    (float(data[0]), np.full(256, data[-1], dtype="f"), {"asr": label})
                    for label, data in items
                ]

            meter.infer = infer
            return meter

        with (
            meter_cache() as path,
            closing(sqlite3.connect(path)) as first,
            closing(sqlite3.connect(path)) as second,
        ):
            one, two = worker(first), worker(second)
            original = one.score([("wait", samples), ("go", samples)])
            other = two.score(
                [("go", samples.copy()), ("wait", samples[::-1]), ("why", samples), ("wait", samples)]
            )
            self.assertEqual(events, [["wait", "go"], ["wait", "why"]])
            self.assertEqual([r[2]["asr"] for r in other], ["go", "wait", "why", "wait"])
            self.assertEqual(original[0][0], other[-1][0])
            self.assertNotEqual(original[0][0], other[1][0])
            self.assertEqual(other[-1][1].dtype, np.float32)
            np.testing.assert_array_equal(original[0][1], other[-1][1])
            self.assertEqual(first.execute("SELECT COUNT(*),MAX(length(key)) FROM clips").fetchone(), (4, 32))
            with meter_cache(False) as disabled:
                self.assertIsNone(disabled)
                worker(disabled).score([("go", samples)])
                self.assertEqual(events[-1], ["go"])
        self.assertFalse(path.exists())

    def test_competing_workers(self):
        import sqlite3
        import threading
        from concurrent.futures import ThreadPoolExecutor
        from contextlib import closing

        from readings import Meters, meter_cache

        gate = threading.Barrier(2, timeout=10)

        def infer(items):
            gate.wait()
            return [(3.5, np.ones(256, dtype="f"), {"asr": "wait"})]

        def run(path):
            with closing(sqlite3.connect(path)) as db:
                meter = Meters.__new__(Meters)
                meter.cache = db
                meter.infer = infer
                return meter.score([("wait", np.ones(8000, dtype="f"))])[0][0]

        with meter_cache() as path, ThreadPoolExecutor(2) as pool:
            self.assertEqual(list(pool.map(run, [path, path])), [3.5, 3.5])
            with closing(sqlite3.connect(path)) as db:
                self.assertEqual(db.execute("SELECT COUNT(*) FROM clips").fetchone(), (1,))


class JournalTest(unittest.TestCase):
    def setUp(self):
        from journal import Journal

        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.first = self.folder / "prior"
        self.make = Journal
        self.old = {"index": 0, "tuning": [{"gain": 0.1}], "fold": "first", "utility": 4.0}
        self.context = {"reference": "a", "weights": {"articulation": 0.8}}
        with Journal(self.first, self.context) as f:
            f.append(self.old)

    def test_torn_end_only_needs_one_new_measurement(self):
        from concurrent.futures import ThreadPoolExecutor

        path = self.first / "trials.jsonl"
        path.write_bytes(path.read_bytes() + b'{"partial":')
        before = path.read_bytes()
        calls = []

        def work(fold):
            calls.append(fold)
            return dict(self.old, index=1, fold=fold)

        with (
            self.make(self.folder / "new", self.context, self.first) as journal,
            ThreadPoolExecutor(1) as pool,
        ):
            for fold in ("first", "second"):
                expected = {"fold": fold, "tuning": self.old["tuning"]}
                row = journal.submit(expected, pool, work, fold).result()
                self.assertEqual(row["fold"], fold)
                journal.append(row)
            self.assertEqual(journal.used, 1)
        self.assertEqual(path.read_bytes(), before)
        self.assertEqual(calls, ["second"])

    def test_reject_changed_prompt_or_settings(self):
        for key, value in [("weights", {}), ("reference", "b")]:
            with self.assertRaisesRegex(ValueError, "scorer"):
                self.make(self.folder / "new", self.context | {key: value}, self.first)
        for name, expected in [("fold", {"fold": "second"}), ("tuning", {"tuning": []})]:
            with (
                self.assertRaisesRegex(ValueError, name),
                self.make(self.folder / name, self.context, self.first) as run,
            ):
                run.submit(expected, None, None)

    def test_damaged_or_extra_data(self):
        with (
            self.assertRaisesRegex(ValueError, "more trials"),
            self.make(self.folder / "short", self.context, self.first),
        ):
            pass
        path = self.first / "trials.jsonl"
        row = json.loads(path.read_text())
        row["utility"] += 1
        path.write_text(json.dumps(row) + "\n")
        with (
            self.assertRaisesRegex(ValueError, "Damaged"),
            self.make(self.folder / "changed", self.context, self.first) as run,
        ):
            run.submit({}, None, None)


class BreakTest(unittest.TestCase):
    def test_words_at_edges_and_predictor_layout(self):
        from boundaries import design

        # "the" and "a" are function words. Unknown words stay visible
        # through their length, and each row sees at most four words.
        examples = [
            (["a", "lantern", "the", "constellations"], [0.1, 0.03, 0.0], None),
            (["one", "the"], [0.19], None),
        ]
        words = {"the": 0, "lantern": 1}
        x, gaps = design(examples, words)
        self.assertEqual(x.shape, (4, 17))
        np.testing.assert_array_equal(gaps, [0.1, 0.03, 0.0, 0.19])
        np.testing.assert_array_equal(
            x.toarray()[:, 5:9], [[0, 1, 0, 1], [1, 0, 1, 0], [0, 1, 0, 0], [0, 0, 1, 0]]
        )
        w = np.arange(17, dtype=float)
        expected = [
            2 / 9 + 7 * 3 / 9 + 3 * 4 / 9 + 6 + 8 + 14 + 15,
            1 / 9 + 7 * 2 / 9 + 3 * 3 / 9 + 4 + 5 + 7 + 12 + 13,
            7 / 9 + 3 * 2 / 9 + 3 + 6 + 10 + 11,
            3 * 2 / 9 + 3 * 3 / 9 + 7 + 13,
        ]
        np.testing.assert_allclose(x @ w, expected)

    def test_break_diagnostic_is_about_one_decision_per_line(self):
        from boundaries import quantitative

        gaps = np.array([0.5, 0.02, 0.08])
        pair = (["a", "b", "c", "d"], gaps, np.array([24, 21, 10, 16]))
        two = [pair, pair]
        reference = np.tile(gaps, 2)
        logits = np.array([5.0, 1.0, 0.0, 0.0, 1.0, 2.0])
        r = quantitative(two, logits, reference, 0.5)
        self.assertEqual(r["longRows"], 2)
        self.assertEqual(r["longAt100ms"], [0.0, 0.5, 1.0])
        self.assertEqual(r["meanCappedMS"], [20.0, 215.0, 350.0])
        self.assertEqual(r["constant"], 0.25)


class WorkbenchTest(unittest.TestCase):
    def fixture(self):
        from voice_lab import MARK, PROFILES, dump

        model = {"profiles": list(PROFILES), "hz": 16000}
        for part in ("pulses", "fricatives", "delivery"):
            model[part] = {"layers": [1]}
        return "// Test export\n" + MARK + dump(model) + ";\n"

    def test_model_is_data(self):
        from voice_lab import copy_to_bank, exported

        with tempfile.TemporaryDirectory() as d:
            base = Path(d)
            model = base / "voice.mjs"
            for src in (
                "throw 1;\n" + self.fixture(),
                self.fixture() + "x();",
                self.fixture().replace("bright", "deep"),
            ):
                model.write_text(src)
                with self.assertRaises(ValueError):
                    exported(model)
            model.write_text(self.fixture())
            r = copy_to_bank(base, "input", model)
            data, sha = exported(base / "input" / "voice.mjs")
            self.assertEqual(sha, r["preparedSha256"])
            self.assertEqual(data, exported(model)[0])

    def test_apply_and_bind(self):
        from voice_lab import apply, exported

        with tempfile.TemporaryDirectory() as d:
            base, out = Path(d) / "source.mjs", Path(d) / "custom.mjs"
            base.write_text(self.fixture())
            before, sha = exported(base)
            with self.assertRaises(ValueError):
                apply(base, {"voice": "someone-else", "controls": {"timing": 1.1}}, out)
            with self.assertRaises(ValueError):
                apply(base, {"timing": 0}, out)
            with self.assertRaises(ValueError):
                apply(base, [{}, {"stress": 0.04}, {}, {}], out)
            self.assertFalse(out.exists())
            fingerprint = apply(base, {"voice": sha, "controls": {"timing": 1.05}}, out)
            model, got = exported(out)
            self.assertEqual(fingerprint, got)
            self.assertEqual(model.pop("performance"), {"timing": 1.05})
            self.assertEqual(before, model)
            with self.assertRaises(FileExistsError):
                apply(base, {}, out)
            alt = Path(d) / "second.mjs"
            apply(out, [{}, {"vowelTurn": 0.45}, {}, {}], alt)
            self.assertEqual(exported(alt)[0]["tuning"][1]["vowelTurn"], 0.45)


class CoherenceTest(unittest.TestCase):
    def test_interpolation_lag_and_energy(self):
        from coherence import STEPS, at_lag, resample

        x = np.arange(20, dtype=float) ** 2
        points = np.arange(2, 16, 0.1)
        np.testing.assert_allclose(resample(x, points), points**2, atol=1.0e-10)
        with self.assertRaises(ValueError):
            resample(x, points - 2)
        base = np.cos(2 * np.pi * np.arange(STEPS) / STEPS)
        cycle = np.tile(base, 5)[None, :]
        for lag in (1, 3):
            same, shimmer = at_lag(cycle, lag)
            self.assertAlmostEqual(same[0], 40.0)
            self.assertAlmostEqual(shimmer[0], 0.0)
            altered = cycle.copy()
            altered[:, 2 * STEPS : 3 * STEPS] *= -0.3
            different, jump = at_lag(altered, lag)
            self.assertTrue(np.isfinite(different).all() and np.isfinite(jump).all())
            if lag == 1:
                self.assertLess(different[0], same[0] - 5)

    def test_independent_pitch_and_levels(self):
        from coherence import compare, measure

        t = np.arange(16000) / 16000
        source = np.sin(2 * np.pi * t * 120.0) + 0.19 * np.sin(2 * np.pi * t * 360.0)
        a = measure(source)
        both = []
        describe(source, cycles=both)
        np.testing.assert_allclose(a, both[0])
        np.testing.assert_allclose(a, measure(source * 0.25), atol=0.0001)
        values = np.stack([a, a])[None]
        self.assertEqual(compare(values, values)["gap"], 0)
        self.assertGreater(compare(values, values + 0.6)["gap"], 0)
        with self.assertRaises(ValueError):
            measure(np.zeros(6000))
        with self.assertRaises(ValueError):
            compare(values, values[:, :1])

    def test_score_and_guard(self):
        from cast_search import merit

        r = {"utility": 10.0, "words": {"natsPerLetter": 0.07}, "cycles": {"gap": 0.75}, "expressionGap": 0.4}
        weights = {"expression": 0.0, "clarity": 0.0, "coupling": 0.0, "beats": 0.0, "cycles": 4.0}
        self.assertAlmostEqual(merit(r, weights), 7.0)


class ModulationTest(unittest.TestCase):
    def test_audio_scale_and_rate(self):
        from modulation import BANDS, RATES, measure

        t = np.arange(32000) / 16000.0
        x = sum(np.sin(2 * np.pi * t * f) for f in (204, 895, 2030, 3960, 5030))
        for j, (a, b) in enumerate(RATES):
            y = x * (1 + 0.72 * np.sin(2 * np.pi * t * (a + b) * 0.5))
            saved = y.copy()
            scores = measure(y)
            self.assertEqual(scores.shape, (len(BANDS), len(RATES)))
            self.assertTrue(np.isfinite(scores).all())
            np.testing.assert_array_equal(y, saved)
            self.assertTrue((scores.argmax(1) == j).all())
            np.testing.assert_allclose(measure(0.05 * y + 0.2), scores, atol=0.0001)
        for bad in (np.zeros(8400), np.ones(6000), x[:320], x[:, None], np.full(4000, np.nan)):
            with self.assertRaises(ValueError):
                measure(bad)

    def test_within_voice_distributions(self):
        from cast_search import merit
        from modulation import BANDS, RATES, compare

        size = (4, 3, len(BANDS), len(RATES))
        a = np.arange(np.prod(size), dtype=float).reshape(size)
        self.assertEqual(compare(a, a[:, ::-1])["gapDB"], 0.0)
        self.assertGreater(compare(a, a[::-1])["gapDB"], 0.0)
        b = a.copy()
        b[1, :, :, -1] -= 3
        result = compare(a, b)
        self.assertEqual(result["signedByRate"][-1], -0.75)
        self.assertEqual(result["byRate"][-1], 0.75)
        self.assertEqual(result["byVoice"], [0, 0.5, 0, 0])
        self.assertEqual(result["gapDB"], 0.125)
        r = {"utility": 10.0, "words": {"natsPerLetter": 0.0}, "expressionGap": 0.0, "modulation": result}
        weights = {"expression": 0.0, "clarity": 0.0, "coupling": 0.0, "beats": 0.0, "modulation": 4.0}
        self.assertAlmostEqual(merit(r, weights), 9.5)
        for bad in (a[:, :2], a[0], np.full(size, np.nan)):
            with self.assertRaises(ValueError):
                compare(a, bad)


class BreathTest(unittest.TestCase):
    def test_treble_concentration(self):
        from breath_check import compare, moments

        t = np.arange(16000) / 16000.0
        f0 = 125.0
        centers = np.arange(1100, 14800, 157)
        air = np.sin(2 * np.pi * 6000 * t)
        flat = moments(air, centers, np.full(centers.shape, f0))
        pulse = moments(air * (1 + 0.8 * np.cos(2 * np.pi * f0 * t)), centers, np.full(centers.shape, f0))
        self.assertLess(abs(flat[:, 3, 0]).max(), 0.001)
        self.assertAlmostEqual(abs(pulse[:, 3, 0]).mean(), 0.8 / (1 + 0.8**2 / 2), delta=0.003)
        wrong = moments(air * (1 + 0.8 * np.cos(2 * np.pi * f0 * t)), centers, np.full(centers.shape, 195.0))
        self.assertLess(abs(wrong[:, 3, 0]).mean(), 0.1)
        values = np.arange(4 * 4 * 4 * 4).reshape(4, 4, 4, 4) / 256.0
        self.assertAlmostEqual(compare(values, values[:, ::-1])["gap"], 0.0)
        self.assertGreater(compare(values, values[::-1])["gap"], 0.2)
        with self.assertRaises(ValueError):
            moments(air, np.array([1]), np.array([120.0]))
        with self.assertRaises(ValueError):
            compare(values, values[:1])


class ClarityTest(unittest.TestCase):
    def test_alignment_by_enumeration(self):
        # Include adjacent repeated letters, a word break, and an optional
        # apostrophe, with four distinct distributions over the alphabet.
        v = np.array(
            [
                [0.53, 0.26, 0.03, 0.18],
                [0.31, 0.33, 0.24, 0.12],
                [0.16, 0.35, 0.39, 0.10],
                [0.23, 0.05, 0.53, 0.19],
            ]
        )
        for labels in ([1], [1, 1], [1, 2, 1]):
            total = 0.0
            for path in itertools.product(range(4), repeat=len(v)):
                collapsed = [k for k, _ in itertools.groupby(0 if k == 3 else k for k in path) if k]
                if collapsed in (labels, [*labels, 2]):
                    total += np.prod(v[range(len(v)), path])
            score = transcript_loss(np.log(v) + 600, labels, 2, 3)
            self.assertAlmostEqual(np.exp(-score), total, places=11)

    def test_repeated_letters_and_bad_input(self):
        self.assertTrue(np.isinf(transcript_loss(np.zeros((2, 3)), [1, 1], 2)))
        self.assertTrue(np.isfinite(transcript_loss(np.zeros((3, 3)), [1, 1], 2)))
        for seq in ([], [0, 1], [3]):
            with self.assertRaises(ValueError):
                transcript_loss(np.zeros((10, 3)), seq, 2)
        with self.assertRaises(ValueError):
            transcript_loss(np.full((2, 3), np.nan), [1], 2)

    def test_interpolation_and_cumulative_limits(self):
        a = {
            "words": {"edits": 10, "characterEdits": 18, "natsPerLetter": 0.09},
            "mos": 4.0,
            "quality": {"gap": 0.4},
        }
        for field, val in [("edits", 12), ("characterEdits", 21), ("natsPerLetter", 0.092)]:
            self.assertFalse(readable(dict(a, words=dict(a["words"], **{field: val})), a))
        self.assertTrue(readable(a, a))
        pt = {"pitchScale": 1.0, "depth": 0.35, "timing": 1.0, "balance": 0}
        moves = []
        for key, new in propose(pt, 1.0, {"timing"}):
            x = (new[key] - pt[key]) / AXES[key][0]
            # Optimum at half a step except at the depth limit.
            moves.append((key, dict(a, settings=new, mos=4.0 + 0.1 * x * (1 - x))))
        steps = list(local_steps(pt, a, moves, 12, 0, 1.0))
        self.assertEqual(len(steps), 2)
        for _, new in steps:
            check_settings(new)
            self.assertEqual(new["timing"], 1.0)
            self.assertEqual(new["balance"], 0.0)
        self.assertAlmostEqual(steps[0][1]["pitchScale"], 1.065, delta=0.002)
        self.assertEqual(steps[0][1]["depth"], 0.36)

    def test_search_axes(self):
        settings = {"timing": 1.0, "brightness": 0.0, "smoothing": 2.0}
        self.assertEqual(shared_axes(settings, None), set(settings))
        self.assertEqual(shared_axes(settings, [{}, {"brightness": 0.1}, {}, {"smoothing": 1.5}]), {"timing"})
        with self.assertRaises(ValueError):
            shared_axes(settings, [{}, {}, {}, {"timing": 1.1}])


class AcousticTest(unittest.TestCase):
    def setUp(self):
        self.x = np.ones((4, 4, len(KEYS)))
        self.x[..., KEYS.index("speechSeconds")] = [1, 2, 3, 4]

    def test_self_and_scale(self):
        self.assertEqual(len(KEYS), 22)
        self.assertEqual(compare(self.x, self.x, FLOOR)["gap"], 0)
        self.assertTrue(np.all(scales(self.x) >= FLOOR))
        x = self.x.copy()
        x[:, :, 1] = np.arange(4)[:, None] * 10
        self.assertEqual(scales(x)[1], FLOOR[1])
        # Do not let another voice compensate for a badly matched voice.
        result = compare(x, x[::-1], FLOOR)
        self.assertEqual(result["features"][KEYS[1]], 4.0)
        self.assertAlmostEqual(result["gap"], 0.2)

    def test_sorted_vs_aligned(self):
        x = self.x.copy()
        x[:, :, 0] = np.arange(4)
        y = x[:, ::-1].copy()
        gap = compare(x, y, FLOOR)
        self.assertEqual(gap["features"][KEYS[0]], 0.0)
        self.assertGreater(gap["features"]["speechSeconds"], 0.0)
        self.assertEqual(gap["groups"]["resonance"], 0.0)
        self.assertGreater(gap["groups"]["rhythm"], 0.0)

    def test_corruption(self):
        for y in (np.zeros_like(self.x), self.x * np.nan, self.x[:, 1:]):
            with self.assertRaises(ValueError):
                compare(self.x, y, FLOOR)
        for scale in (np.zeros_like(FLOOR), -FLOOR, FLOOR[:-1]):
            with self.assertRaises(ValueError):
                compare(self.x, self.x, scale)
        with self.assertRaises(ValueError):
            describe(np.zeros(16000))

    def test_motion(self):
        x = np.ones((4, 5, 26))
        shape = prosody(x)
        self.assertEqual(shape["variationST"], [0.0] * 4)
        self.assertEqual(expression_gap({"recorded": shape, "synthesized": shape}), 0)
        x[:, 0, 2:6] += 4
        lively = prosody(x)
        self.assertGreater(lively["variationST"][0], 0.0)
        self.assertAlmostEqual(lively["declineST"][0], 0.8)
        self.assertGreater(expression_gap({"recorded": lively, "synthesized": shape}), 0.0)
        with self.assertRaises(ValueError):
            prosody(x[:, :1, :])

    def test_paired(self):
        x = np.array([[1.0, 2.0, 2.0, 3.0]])
        change = np.array([[1.0, 2.0, -1.0, 0.0]])
        r = paired(x, x + change, np.ones_like(x))
        self.assertEqual(r["delta"], 0.5)
        self.assertEqual((r["increased"], r["decreased"], r["tied"]), (2, 1, 1))
        self.assertAlmostEqual(r["jackknifeSE"], np.std(change, ddof=1) / 2)
        # Repeating all observations for four people creates no new prompts.
        four = paired(*[np.tile(t, (4, 1)) for t in (x, x + change, np.ones_like(x))])
        self.assertEqual(four, r)
        rate = paired(x, x + change, np.array([[2, 6, 2, 6]]))
        self.assertAlmostEqual(rate["delta"], 2 / 16)
        before = self.x.copy()
        before[:, :, 0] += 1.0
        result = distance_check(self.x, before, self.x, FLOOR)
        self.assertEqual(result["gap"]["betterWithout"], 4)
        self.assertEqual(result["gap"]["range"], [-0.05, -0.05])


class DiagnosticsTest(unittest.TestCase):
    def test_word_matches(self):
        from soundalikes import check, collect

        same = ("F", "AO", "R")
        lookup = {"for": same, "four": same, "shore": ("SH", "AO", "R")}
        first = {"reference": "Four keys.", "asr": "for keys", "edits": 1, "words": 2}
        self.assertEqual(check(first, lookup)["folded"], 0)
        other = {"reference": "Four keys.", "asr": "shore doors", "edits": 2, "words": 2}
        self.assertEqual(check(other, lookup)["folded"], 2)
        both = collect([first, other], lookup)
        self.assertEqual([both[k] for k in ("raw", "folded", "sameSounds", "words")], [3, 2, 1, 4])
        with self.assertRaises(ValueError):
            check(dict(first, edits=0), lookup)

    def test_game_dialogue(self):
        from game_check import matches, prompts

        sets = prompts()
        self.assertEqual(len(sets["watch"]), 48)
        x = np.eye(4)
        clips = np.repeat(x[:, None, :], 5, axis=1)
        self.assertEqual(matches(x, clips)["hits"], 20)
        self.assertEqual(matches(x, clips[[0, 3, 2, 1]])["hits"], 10)
        self.assertEqual(matches(x, np.zeros_like(clips))["hits"], 0)
        with self.assertRaises(ValueError):
            matches(x[:-1], clips)

    def test_match_path(self):
        from match_speech import path

        for n, m in ((1, 1), (3, 7), (5, 4), (13, 7), (16, 16)):
            cost = (np.arange(n * m).reshape(n, m) * 37 % 13).astype(float)
            i, j, w = path(cost, 1.5)
            self.assertEqual(w.sum(), n + m)
            np.testing.assert_equal(np.unique(i), np.arange(n))
            np.testing.assert_equal(np.unique(j), np.arange(m))
            np.testing.assert_equal(np.diff(i) + np.diff(j), w[1:])
            # Compare the vectorized search to the scalar recurrence.
            ref = np.full((n + 1, m + 1), np.inf)
            ref[0, 0] = 0
            for a, b in np.ndindex(cost.shape):
                c = cost[a, b]
                ref[a + 1, b + 1] = min(ref[a, b] + 2 * c, ref[a + 1, b] + c + 1.5, ref[a, b + 1] + c + 1.5)
            self.assertAlmostEqual((w * cost[i, j] + 1.5 * (w == 1)).sum(), ref[-1, -1])
        with self.assertRaises(ValueError):
            path([[1, np.nan]])

    def test_line_correspondence(self):
        from match_speech import distance, features

        t = np.arange(32000) / 16000
        x = (1 + 0.42 * np.sin(2 * np.pi * 4 * t)) * np.sin(
            2 * np.pi * 144 * t + 4 * np.sin(2 * np.pi * 3 * t)
        )
        a = features(x)
        np.testing.assert_allclose(distance(a, a), 0, atol=1.0e-6)
        np.testing.assert_allclose(distance(a, features(x * 0.25)), 0, atol=1.0e-4)
        other = features(x[::-1])
        self.assertGreater(distance(a, other)[0], 0.0)
        with self.assertRaises(ValueError):
            features(np.zeros_like(x))

    def test_particles_by_label(self):
        from source_metrics import compare as check
        from source_metrics import summary

        points = np.linspace(-1, 1, 97)[:, None]
        rows = summary([points - 3, points, points + 2.3])
        self.assertEqual(check(rows, rows)["effectError"], 0)
        self.assertEqual(check(rows, rows)["closest"], 3)
        # A global shift does not disturb the relative class offsets.
        moved = summary([points - 2, points + 1, points + 3.3])
        self.assertAlmostEqual(check(moved, rows)["effectError"], 0, places=10)
        reversed_labels = summary([points + 2.3, points, points - 3])
        report = check(reversed_labels, rows)
        self.assertEqual(report["closest"], 1)
        self.assertGreater(report["quantiles"], report["otherLabels"])
        self.assertGreater(report["effectError"], report["effectRMS"])

    def test_select_served(self):
        from representative import intervals, select, syllables

        values = np.arange(7)[:, None]
        np.testing.assert_allclose(intervals(values, 2).ravel(), [9 / 7, 33 / 7])
        t = np.arange(561)[:, None] * np.arange(1, 16)[None, :]
        bank = np.sin(t * 0.02)
        ids = list(range(32))
        result, loss = syllables(bank, ids, 48)
        self.assertEqual(len(set(result)), 48)
        self.assertEqual(result[-4:], ids[-4:])
        self.assertTrue(all(0 <= j < len(bank) for j in result))
        self.assertTrue(np.all(np.diff(loss) <= 1.0e-10))
        self.assertLess(loss[-1], loss[0])
        self.assertEqual(result, syllables(bank, ids, 48)[0])
        for err in ([0, 0], [-1, 1], [0, 561], [], [0.0, 0.5]):
            with self.assertRaises(ValueError):
                select(bank, err)

    def test_preconditioning(self):
        from geometry import coordinates

        t = np.linspace(-1.0, 1.0, 50)
        p = np.stack([t, 1.4 * t + 0.1 * t * t, t**3], axis=1)
        q = p + [0.3, -0.1, 0.0]
        plain, _ = coordinates([p, q], 0.0, 1.0)
        np.testing.assert_array_equal(plain, np.eye(3))
        change, undo = coordinates([p, q], 0.77, 1.8)
        np.testing.assert_allclose(change @ undo, np.eye(3), atol=1.0e-6)
        x = np.vstack((p, q))
        self.assertAlmostEqual(x.var(0).sum(), (x @ change).var(0).sum(), places=5)
        with self.assertRaises(ValueError):
            coordinates([p, q], 1.9, 1.0)
        with self.assertRaises(ValueError):
            coordinates([p * 0, q * 0], 0.3, 1.1)

    def test_meters(self):
        import hashlib

        from meters import obtain, verify

        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "meter"
            p.write_bytes(b"local")
            good = hashlib.sha256(p.read_bytes()).hexdigest()
            obtain(p, "unused", good)
            with self.assertRaises(ValueError):
                verify(p, "wrong")
            with self.assertRaises(ValueError):
                obtain(p, "unused", "wrong")
            self.assertEqual(p.read_bytes(), b"local")

    def test_second_meter_input(self):
        from second_opinion import features

        t = np.arange(19800) / 16000
        y = 0.09 * np.sin(2 * np.pi * 131 * t)
        data = features(y)
        self.assertEqual(data["wave"].shape, (1, 48000))
        self.assertAlmostEqual(float(data["wave"].mean()), 0.0, places=5)
        self.assertAlmostEqual(float(data["wave"].std()), 1.0, places=4)
        self.assertEqual(data["specs"].shape, (1, 8, 512, 512))
        self.assertEqual(data["domain"].shape, (1, 10))
        self.assertGreater(data["specs"].max(), 0.9)
        self.assertLessEqual(data["specs"].max(), 1.0 + 1e-6)
        self.assertGreaterEqual(data["specs"].min(), 0.0)
        np.testing.assert_array_equal(data["specs"], features(y)["specs"])
        with self.assertRaises(ValueError):
            features(y * 0.0)

    def test_phone_duration(self):
        from phrases import PHONES
        from rhythm import SIZES, categories, design, evaluate, fit

        positions = [categories(i, PHONES.index("ah"), 1, 0, 1, 1, 0, 3) for i in range(4)]
        observations = np.array([[i, 1, 0.08, 0.088, *positions[i % 4]] for i in range(300)])
        self.assertEqual(design(observations).nnz, 300 * len(SIZES))
        result = evaluate(observations, fit(observations))
        self.assertLess(result["calibrated"]["ms"], result["original"]["ms"])
        with self.assertRaises(ValueError):
            observations[0, -1] = 200
            design(observations)

    def test_regulator(self):
        from base64 import b64encode

        from pulse_control import CHANNELS, WIDTH, frame_data
        from stability import controls

        # Neither the phase of a rendered pulse nor a privileged recording
        # pitch can enter the predictor at runtime.
        f = np.zeros((100, WIDTH + 3 * 80))
        f[:, 0] = 148
        f[:, 2] = 0.75
        wave = np.sin(2 * np.pi * 151 * np.arange(8000) / 16000)
        f[:, -80:] = wave.reshape(len(f), -1)
        x = frame_data(f)
        z = frame_data(f, contours=True)
        self.assertEqual(z.shape, (100, CHANNELS + 2))
        self.assertGreater(z[:, -1].sum(), 50)
        np.testing.assert_array_equal(x[:, :-1], z[:, :-3])
        net = {
            "center": [0.0] * 22,
            "scale": [1.0] * 22,
            "contourScale": [0.25, 0.5],
            "layers": [[1, 1, [0.01] * 5, [-1, 0.4, 1, 2.0, -1.0], b64encode(bytes(110)).decode()]],
        }
        a, level, change = controls(f, net, {"localPitch": 1.5, "pitchTurn": 0.5})
        b, _, other = controls(f, net, {"edgeLift": 0.75})
        np.testing.assert_allclose(b, a + 0.75 * (a - 1))
        np.testing.assert_allclose(level, -0.58 * 0.4 * 0.4 * 0.75)
        np.testing.assert_allclose(change, 0.5)
        np.testing.assert_allclose(other, 0.0)
        f[:, 0] = 0
        f[:, -80:] = 0
        np.testing.assert_array_equal(b, controls(f, net, {"edgeLift": 0.75})[0])

    def test_regulator_detail(self):
        from pulse_control import CHANNELS, PROFILE, frame_data
        from stability import WIDTH, features

        raw = np.zeros((142, WIDTH + 240), "f")
        raw[:, 1:] = np.cos(np.arange(len(raw))[:, None] * 0.05)
        raw[:, 10:74] += np.repeat(np.arange(16), 4)
        x = features(raw, True)
        self.assertEqual(x.shape, (142, 40))
        np.testing.assert_allclose(x[:, 22:38] - x[:, 22:23], np.tile(np.arange(16), (142, 1)), atol=2e-6)
        self.assertAlmostEqual(x[5, -1], raw[15, 2] - raw[0, 2])
        raw[:, 0] = np.arange(len(raw)) * 1.25
        raw[:, WIDTH:] = 0
        np.testing.assert_array_equal(features(raw, True), x)
        row = frame_data(raw, True, True)
        self.assertEqual(row.shape, (142, CHANNELS + PROFILE + 2))
        np.testing.assert_allclose(row[:, :40], x, atol=1.0e-6)
        self.assertFalse(row[:, -1].any())

    def test_pauses(self):
        from pause_check import compare as intervals
        from pauses import features, fit, quiet

        t = np.arange(16000) / 16000
        wave = np.sin(t * 310 * 2 * np.pi)
        wave[7200:8800] = 0.0
        gap = quiet(wave, 0.50, 0.50)
        self.assertAlmostEqual(gap, 0.1, delta=0.006)
        self.assertEqual(gap, quiet(wave * 0.31, 0.50, 0.50))
        self.assertEqual(quiet(wave, 0.2, 0.2), 0.0)
        self.assertEqual(quiet(wave, 0.0, 0.0), 0.0)
        v = features(0, 5, 1, 4, 1, "wait", "for", "t", "f", 3)
        self.assertEqual(len(v), 24)
        obs = np.array([[0.0], [0.0], [1.0], [1.0]])
        head = fit(obs, np.array([0.0, 0.0, 1.0, 1.0]))
        self.assertLess(head[0], 0)
        self.assertGreater(head.sum(), 0)
        data = np.arange(12).reshape(4, 3) * 0.01
        self.assertEqual(intervals(data[:, ::-1], data)["cast"]["distanceMS"], 0)
        self.assertGreater(intervals(data[:, ::-1], data)["cast"]["maeMS"], 0)
        with self.assertRaises(ValueError):
            intervals(data[:-1], data)

    def test_selection(self):
        from phrases import PHONES
        from routing import cue, representatives

        style = np.cos(np.arange(19 * 80).reshape(80, 19) * 0.251)
        prior = list(range(12))
        found = representatives(style, prior, 36)
        self.assertEqual(found[:12], prior)
        self.assertEqual(len(set(found)), 48)
        self.assertEqual(found, representatives(style, prior, 36))
        with self.assertRaises(ValueError):
            representatives(style, prior, 76)
        x = np.zeros((5, len(PHONES) + 20))
        x[1:4, PHONES.index("aa")] = 2.0
        x[1:4, -16 + 7] = 1.0
        r = cue(x)
        self.assertEqual(len(r), 146)
        self.assertTrue(np.allclose(r[2:].reshape(9, -1)[:, [0, 8]], 1.0))
        self.assertTrue(np.allclose(r[2:].reshape(9, -1)[:, 1:8], 0.0))
        controls = model_settings({"delivery": {"cues": {"kinds": ["aa"]}}, "pauses": [0.0] * 25})
        check_settings({"inflection": 0.7, "elasticity": 0.3, "pauseJoin": 0.6, "pauseLength": 0.6}, controls)
        with self.assertRaises(ValueError):
            check_tuning([{"pauseJoin": 0.6}] * 4, controls)

    def test_blends(self):
        point = {"stress": 0.02, "movement": 1.0, "mix": 0.65}
        ranked = [
            (key, {"settings": {key: value}})
            for key, value in [("stress", 0.04), ("stress", 0.03), ("movement", 1.2), ("mix", 0.66)]
        ]
        changes = list(blends(point, ranked, True))
        self.assertEqual(len(changes), 3)
        self.assertEqual(changes[1][1], {"stress": 0.03, "movement": 1.1, "mix": 0.65})
        self.assertEqual(changes[2][1], {"stress": 0.04, "movement": 1.2, "mix": 0.66})
        self.assertEqual(point, {"stress": 0.02, "movement": 1.0, "mix": 0.65})

    def test_cast_thresholds(self):
        x = {
            "perVoice": [3.9] * 4,
            "quality": {"perVoice": [0.5] * 4},
            "identity": {"perVoice": [20] * 4},
            "words": {"words": 600, "perVoice": [6] * 4},
        }
        self.assertTrue(voice_limits(x, x))
        self.assertFalse(voice_limits(dict(x, perVoice=[4.1, 4.1, 3.71, 4.0]), x))
        self.assertFalse(voice_limits(dict(x, quality={"perVoice": [0.2, 0.2, 0.64, 0.2]}), x))
        self.assertFalse(voice_limits(dict(x, identity={"perVoice": [19, 20, 20, 20]}), x))
        self.assertFalse(voice_limits(dict(x, words={"words": 600, "perVoice": [2, 3, 2, 10]}), x))

    def test_packing(self):
        from base64 import b64encode

        from packing import pack_filter, unpack_bytes

        raw = bytes([0, 1, 255, 0, 0, 255, 255, 1, 0, 255, 0, 1, 255, 0, 1, 1, 1, 0])
        layer = [3, 2, [0.5, 0.25], [0, 1], b64encode(raw).decode()]
        packed = pack_filter({"layers": [layer]})
        self.assertEqual([packed["counts"][k] for k in [0, 1, 255]], [1593, 1365, 1138])
        self.assertEqual(packed["layers"][0][-1], [18, "CcRQXV6FKQ=="])
        self.assertEqual(layer[-1], b64encode(raw).decode())
        self.assertEqual(unpack_bytes(layer[-1]), raw)
        self.assertEqual(unpack_bytes(packed["layers"][0][-1], packed["counts"]), raw)
        with self.assertRaises(ValueError):
            unpack_bytes([18, "CcRQXV6F"], packed["counts"])
        with self.assertRaises(ValueError):
            pack_filter(packed)


class AlternateTest(unittest.TestCase):
    @staticmethod
    def selection():
        from retakes import policy_grid

        texts = list("abcdefgh")
        setup = {
            "folds": {"choose": texts[:4], "check": texts[4:]},
            "texts": texts,
            "policies": policy_grid()[:3],
        }

        def study(name, scores):
            return {
                "model": name,
                "runtime": "player",
                "setup": setup,
                "results": [
                    {
                        fold: {"lines": 4, "score": s, "p95PacePct": 7, "correct": [16] * 4}
                        for fold in setup["folds"]
                    }
                    for s in scores
                ],
            }

        return [study("first", [8, 10, 7]), study("second", [7, 6, 12])]

    def test_choose_across_models_and_protect_identity_and_timing(self):
        from pick_takes import select

        a, b = self.selection()
        self.assertEqual(select([a, b])[0], 2)
        b["results"][2]["check"]["correct"][3] -= 1
        self.assertEqual(select([a, b])[0], 1)
        a["results"][1]["choose"]["p95PacePct"] = 15.01
        self.assertEqual(select([a, b])[0], 0)
        b["results"][0]["check"]["p95PacePct"] = 16
        with self.assertRaises(ValueError):
            select([a, b])

    def test_take_selection_disallows_shared_lines_or_held_out_results(self):
        from pick_takes import select

        a, b = self.selection()
        with self.assertRaises(ValueError):
            select([a, a])
        b["runtime"] = "other"
        with self.assertRaises(ValueError):
            select([a, b])
        a["setup"]["folds"]["verify"] = ["held out"]
        with self.assertRaises(ValueError):
            select([a])
        a, b = self.selection()
        a["setup"]["folds"]["check"][0] = "a"
        with self.assertRaises(ValueError):
            select([a])
        a, b = self.selection()
        a["results"][1]["check"]["correct"][0] -= 1
        with self.assertRaises(ValueError):
            select([a, b])

    def test_diversity_separates_pitch_pace_and_shape(self):
        from retakes import diversity, policy_grid, validate

        for policy in policy_grid():
            validate(policy)
        for change in [{"ending": float("nan")}, {"repeat": 1}, {"variety": -1}, {"extra": 1}]:
            with self.assertRaises(ValueError):
                validate(dict(policy_grid()[0], **change))
        f = np.arange(6, dtype=float)
        db = np.array([0.8, 1.0, 1.2] * 2)
        tracks = [(f, db), (f + 3.0, db), (f, db), (f[::-1], db)]
        values = diversity(tracks, [1, 1, 1.15, 1])
        self.assertEqual(len(values), 6)
        self.assertEqual(values[0], [3, 0, 0, 0, 3])
        self.assertAlmostEqual(np.expm1(values[1][3]), 0.15)
        self.assertEqual(values[1][0], 0)
        self.assertGreater(values[2][1], 1.0)
        with self.assertRaises(ValueError):
            diversity(tracks[:3], [1, 1, 1, 1])

    def test_other_lines_are_the_only_identity_reference(self):
        from retakes import summary

        index = np.arange(48).reshape(4, 3, 4)
        ids = np.eye(4).repeat(12, 0)
        tracks = [(np.zeros(3), np.zeros(3))] * 48
        scores = [
            (4.0, None, {"edits": 0, "words": 3, "characterEdits": 0, "letters": 8, "ctcNats": 2.0})
        ] * 48

        def run():
            return summary(index, tracks, np.ones(48), scores, ids)

        stats = run()
        self.assertEqual(stats["correct"], [12] * 4)
        self.assertEqual(stats["pairs"], 72)
        self.assertEqual(stats["pitchST"], 0.0)
        self.assertEqual(stats["edits"][2]["words"], 144)
        ids[2] = ids[12]
        self.assertEqual(run()["correct"], [12, 12, 11, 12])


class ConsonantTest(unittest.TestCase):
    def test_phone_offsets_shrink_rare_sounds_and_ignore_outliers(self):
        from phone_colour import CENTERS, SIZE, TAPS, observe, table, validate
        from phrases import PHONES

        z = PHONES.index("z")
        phones = np.array(
            [(0, 1, z, 0, 0)] * 400 + [(0, 2, z, 0, 0)] * 200 + [(0, 1, PHONES.index("v"), 0, 0)]
        )
        truth = np.full((len(phones), len(TAPS), SIZE + 1), -12.0)
        dry = truth.copy()
        dry[:400, :, -1] += 4.0
        dry[-1, :, -1] += 4.0
        dry[0, :, -1] -= 60.0
        data = table(phones, truth, dry)
        self.assertLess(data[1, z, 1, -1], -3.0)
        self.assertGreater(data[2, z, 1, -1], -1.5)
        self.assertGreater(data[1, PHONES.index("v"), 1, -1], -0.2)
        self.assertEqual(data[0, 0].max(), 0.0)
        model = {"centers": CENTERS, "offsets": np.rint(data * 100).astype(int).reshape(4, -1).tolist()}
        validate(model)
        model["offsets"][0][1] = 1
        with self.assertRaises(ValueError):
            validate(model)
        with self.assertRaises(ValueError):
            observe(np.zeros(320), [])
        labels = [(z, 0, 0, "zero", 0.01, 0.08)]
        x = np.sin(2 * np.pi * 5120 * np.arange(2000) / 16000)
        _, _, b = observe(x, labels)
        np.testing.assert_allclose(b[0, :, -1], 0.0, atol=0.15)

    def test_matched_hiss_and_missing_phone(self):
        from consonants import KEYS, compare, segments
        from phrases import PHONES

        time = np.arange(9600) / 16000
        low = np.sin(2 * np.pi * time * 380)
        high = np.sin(2 * np.pi * time * 4600)

        def sound(h):
            return np.where(time < 0.3, low, low * 0.5 + h * high)

        cues = [(PHONES.index("iy"), 0, 1, "east", 0, 0.25), (PHONES.index("s"), 0, 0, "east", 0.3, 0.5)]
        left = segments(sound(0.4), cues)
        right = segments(sound(0.8), cues[1:])
        notes = compare([[left], [left], [right]])
        self.assertEqual(set(notes), {"s"})
        self.assertEqual(notes["s"]["count"], 1)
        zeros, control, change = notes["s"]["delta"]
        np.testing.assert_array_equal(zeros, control)
        self.assertAlmostEqual(change[KEYS.index("tiltDB")], 6.02, places=2)
        self.assertAlmostEqual(notes["s"]["median"][0][-1], 4600, delta=16)
        # Global gain changes cannot alter the spectrum relative to the line.
        same = segments(0.3 * sound(0.4), cues)
        np.testing.assert_allclose(left[1], same[1], atol=1.0e-4)
        with self.assertRaises(ValueError):
            segments(np.zeros(3000), cues)
        with self.assertRaises(ValueError):
            compare([[left], []])


class BeatTest(unittest.TestCase):
    @staticmethod
    def line(a, b):
        return (
            ["the", "bell"],
            [[[0, [0.0, 70.0, 0.0, 0.0, -1.0]]], [[1, [a, 90.0 + b, b, 0.25 * b, b - 0.5]]]],
        )

    def test_agreement_and_weak_stress(self):
        from beats import consecutive, dynamics

        ref = [self.line(180 + j, j - 3) for j in range(8)]
        weak = [self.line(180 + j, (j - 3) * 0.1) for j in range(8)]
        perfect = dynamics([ref] * 4, [ref] * 4)
        self.assertLess(abs(perfect["gap"]), 1.0e-8)
        self.assertGreater(dynamics([ref] * 4, [weak] * 4)["gap"], 0.35)
        self.assertGreater(dynamics([ref] * 4, [ref[::-1]] * 4)["gap"], 1.0)
        missing = self.line(180.0, 3.0)
        missing[1][-1].append([2, [200.0, 50.0, 0.0, 1.0, 0.0]])
        self.assertEqual(consecutive(ref[0], [missing]), [])
        with self.assertRaises(ValueError):
            dynamics([ref[:4]] * 4, [ref[:4]] * 4)

    def test_word_extrema(self):
        from beats import emphasis, emphasis_stats, word_peaks
        from reporting import emphasis_table

        def read(f, voice=0):
            return (
                ["go", "back", "slowly"],
                [
                    [[0, [50.0, 64.0, voice + 3 * f, 3 * f, 2 * f]]],
                    [[1, [180.0, 64 * 2.0**f, voice, 0.0, -f]]],
                    [
                        [2, [275.0, 64.0, voice - f, -4 * f, 0.0]],
                        [3, [400.0, 64.0, voice - 2 * f, -5 * f, 0.7 * f]],
                    ],
                ],
            )

        x = read(1.0)
        row = word_peaks(x, [read(1.0, 12.0), read(0.12), read(0)])
        self.assertEqual(row.shape, (4, 3, 4))
        self.assertEqual(row[0, 1, 0], 7.0)
        equal, same, weak, flat, shifted = emphasis_stats([row])["rows"]
        np.testing.assert_allclose(same["agreement"], np.ones(4))
        self.assertLess(equal["gap"], 1.0e-7)
        self.assertGreater(weak["gap"], 0.6)
        self.assertGreater(shifted["gap"], 1.0)
        self.assertEqual(flat["gap"], 1.0)
        np.testing.assert_allclose(flat["peak"], np.ones(4) / 3.0)
        with self.assertRaises(ValueError):
            emphasis_stats([None])
        mismatch = read(1.0)
        mismatch[1][2].pop()
        self.assertIsNone(word_peaks(x, [mismatch]))
        out = emphasis([[x]] * 4, [[read(1.0, -7.0)]] * 4)
        self.assertAlmostEqual(out["gap"], 0.0)
        self.assertIn("33.3%", "\n".join(emphasis_table([("a", {"peaks": out})])))

    def test_wrong_utterances(self):
        from beats import other_lines

        block = [[[[i]] for _ in range(j)] for i, j in enumerate([2, 3, 2, 3])]
        self.assertTrue(np.all(other_lines(block).ravel() != np.array([0, 0, 1, 1, 1, 2, 2, 3, 3, 3])))
        with self.assertRaises(ValueError):
            other_lines(block[:2])

    def test_delete_one_pulse(self):
        from breath_check import compare as measure
        from evidence import pulse_check

        t = np.arange(4 * 10 * 4 * 4).reshape(4, 10, 4, 4) * 1.0e-4
        data = [{"moments": x.tolist(), "coupling": measure(t, x)} for x in (t + 0.2, t + 0.1)]
        result = pulse_check(t, data)
        self.assertAlmostEqual(result["delta"], -0.1)
        self.assertEqual(result["betterWithout"], 10)
        data[-1]["coupling"]["gap"] = 0.5
        with self.assertRaises(ValueError):
            pulse_check(t, data)

    def test_delete_one_rates_and_cycles(self):
        import coherence
        import modulation
        from evidence import diagnostic_check

        for k, shape, field, compare_feature in [
            (
                "modulation",
                (len(modulation.BANDS), len(modulation.RATES)),
                "perModulation",
                modulation.compare,
            ),
            ("cycles", (len(coherence.BANDS), len(coherence.SCORES)), "perCycle", coherence.compare),
        ]:
            target = np.zeros((4, 7, *shape))
            a = target.copy()
            a[:, 2] = 0.2
            rows = [{field: x.tolist(), k: compare_feature(target, x)} for x in (a, target)]
            result = diagnostic_check(target, rows, k)
            self.assertLess(result["delta"], 0)
            self.assertEqual(result["range"][1], 0.0)
            self.assertEqual(result["betterWithout"], 6)
            rows[0][field] = target.tolist()
            with self.assertRaises(ValueError):
                diagnostic_check(target, rows, k)


class ContrastTest(unittest.TestCase):
    def test_both_directions(self):
        from endings import contrasts, totals

        fixed = totals([[-40, -40], [30, 30]])
        self.assertEqual(fixed["both"], 0)
        self.assertEqual(fixed["separated"], 0)
        self.assertAlmostEqual(fixed["pairLoss"], np.log(2))
        improved = totals([[-2, 3], [2, 4], [-1, 0]])
        self.assertEqual(improved["both"], 1)
        self.assertEqual(improved["separated"], 3)
        self.assertLess(improved["pairLoss"], fixed["pairLoss"])
        for bad in ([], [[0]], [[1, np.nan]]):
            with self.assertRaises(ValueError):
                totals(bad)
        for split in ("dev", "check"):
            for suite, size in [("endings", 24), ("stops", 16)]:
                tests, _ = contrasts(split, suite)
                self.assertEqual(len(tests), size)
                self.assertEqual(len({k for k, pair in tests}), 4)
        with self.assertRaises(ValueError):
            contrasts("dev", "other")
        from reporting import contrasts_table

        prompt = "<pair>"
        score = {"all": improved, "byGroup": {prompt: improved}, "byVoice": [improved] * 4}
        table = contrasts_table(
            {"part": "check", "suite": "stops", "delivery": "natural", "results": {"voice": score}}
        )
        self.assertIn("1/3", table)
        self.assertIn("&lt;pair&gt;", table)
        self.assertNotIn(prompt, table)


class GestureTest(unittest.TestCase):
    def test_speaker_specific_usage(self):
        from readings import gesture_usage
        from reporting import gesture_table

        events = [[[0, 0, 4], [0, 0, 4], [2, 1, 4]], [[0, 1, 4], [0, 2, 4], [3, 1, 4]], [], []]
        result = gesture_usage(events)
        a, b, c, d = result["categories"]
        self.assertEqual(a["voices"], 2)
        self.assertEqual(a["count"], 4)
        self.assertAlmostEqual(a["topShare"], 0.75)
        self.assertAlmostEqual(a["effective"], 1.5)
        self.assertEqual(c["distinct"], 1.0)
        self.assertEqual(d["count"], 1)
        self.assertEqual(b["count"], 0)
        self.assertIn("75.0%", "\n".join(gesture_table([("a", {"gestures": result})])))
        self.assertIsNone(gesture_usage([[]] * 4))
        for wrong in [[[[4, 0, 4]]] * 4, [[[1, 4, 4]]] * 4, [[[2, 0, 3], [2, 1, 4]]] * 4, events[:-1]]:
            with self.assertRaises(ValueError):
                gesture_usage(wrong)


class ReportingTest(unittest.TestCase):
    def test_quotes_and_orders_examples(self):
        from reporting import misses

        raw = [
            {"asr": "<tag>", "reference": "N|yx [p](url)", "edits": errors, "characterEdits": 1}
            for errors in [0, 1, 3, 2]
        ]
        text = "\n".join(misses([("a", {"ctc": raw, "identity": {"trials": 4}})], limit=2))
        self.assertNotIn("<tag>", text)
        self.assertIn("&lt;tag&gt;", text)
        self.assertIn("N&#124;yx", text)
        self.assertNotIn("warm", text)
        self.assertLess(text.index("clear"), text.index("deep"))

    def test_summary_with_costs(self):
        from reporting import breakdown, extract

        row = {
            "mos": 4.0,
            "quality": {"gap": 0.4},
            "utility": 72.0,
            "merit": 68.0,
            "expressionGap": 0.5,
            "modulation": {"gapDB": 1.0},
            "words": {"edits": 4, "words": 10, "characterEdits": 4, "letters": 80},
            "identity": {"hits": 3, "trials": 4},
            "render": {"realtime": 0.1, "pcm": "hash"},
        }
        data = extract(row)
        self.assertEqual(data["merit"], 68)
        self.assertEqual(data["wer"], 0.4)
        self.assertEqual(data["modulation_gap_db"], 1)
        text = "\n".join(breakdown({"First": data}, {"expression": 2, "modulation": 3}))
        self.assertIn("2 × pitch + 3 × envelope (dB)", text)
        self.assertIn("68.0000", text)


class SearchTest(unittest.TestCase):
    @staticmethod
    def row():
        return {
            "utility": 70.0,
            "words": {"edits": 2, "words": 130, "letters": 790, "characterEdits": 6},
            "identity": {"hits": 80, "trials": 80, "p05": 0.3},
            "mos": 3.8,
            "quality": {"gap": 0.5, "groups": {"articulation": 0.35}},
            "render": {"realtime": 0.05},
        }

    def test_identity(self):
        same = np.ones((4, 5, 4))
        self.assertEqual(identities(same)["hits"], 0)
        distinct = np.repeat(np.eye(4)[:, None, :], 5, axis=1)
        self.assertEqual(identities(distinct)["hits"], 20)
        # Every embedding is unique to its sentence. Excluding the
        # sentence prevents obtaining credit just for matching itself.
        self.assertEqual(identities(np.eye(12).reshape(4, 3, 12))["hits"], 0)
        with self.assertRaises(ValueError):
            identities(distinct[:, :1])

    def test_penalties(self):
        r = self.row()
        score = objective(r["mos"], r["quality"]["gap"], r["words"], r["identity"])
        self.assertAlmostEqual(score, 76 - 7 - 45 * 6 / 790 - 13 * 2 / 130)
        for k in ("edits", "characterEdits"):
            w = dict(r["words"])
            w[k] += 1
            self.assertLess(objective(r["mos"], 0.5, w, r["identity"]), score)
        missed = dict(r["identity"], hits=79)
        self.assertAlmostEqual(objective(r["mos"], 0.5, r["words"], missed), score - 1.0)

    def test_guard(self):
        r = self.row()
        improved = dict(r, utility=70.04)
        self.assertTrue(allowed(improved, r))
        self.assertFalse(allowed(r, r))
        for changes in (
            {"identity": dict(r["identity"], hits=79)},
            {"identity": dict(r["identity"], p05=0.02)},
            {"render": {"realtime": 0.8}},
            {"mos": 3.70},
            {"quality": {"gap": 0.53}},
            {"words": dict(r["words"], edits=5)},
            {"words": dict(r["words"], characterEdits=10)},
        ):
            self.assertFalse(allowed(dict(improved, **changes), r))
        self.assertFalse(allowed(dict(improved, merit=69.9), dict(r, merit=70.0)))
        self.assertFalse(allowed(dict(improved, merit=71.0, utility=69.93), dict(r, merit=70.0)))
        self.assertTrue(allowed(dict(improved, merit=71.0, utility=69.97), dict(r, merit=70.0)))
        worse = dict(improved, quality={"gap": 0.49, "groups": {"articulation": 0.46}})
        self.assertFalse(stable(worse, r, ["articulation"]))
        self.assertTrue(stable(worse, r, []))
        self.assertFalse(acceptable(dict(worse, merit=72.0), dict(r, merit=70.0), r))

    def test_controls(self):
        available = model_settings({"delivery": {}})
        self.assertNotIn("movement", available)
        self.assertNotIn("airEdges", available)
        with self.assertRaises(ValueError):
            model_settings({"delivery": {}, "stability": {"hi": 0.2}})
        for wrong_type in (None, []):
            with self.assertRaises(TypeError):
                check_settings(wrong_type, available)
        for invalid in (
            {"hiss": True},
            {"pace": 1},
            {"mix": 0.8},
            {"timing": 1.2},
            {"pitchScale": float("nan")},
            {"hiss": float("inf")},
        ):
            with self.assertRaises(ValueError):
                check_settings(invalid, available)
        pt = {"pitchScale": 1.4, "hiss": 1.0, "timing": 1.0}
        trial = list(propose(pt, 1.0, {"timing"}))
        self.assertEqual(len(trial), 3)
        self.assertTrue(all(t["timing"] == 1.0 for _, t in trial))
        self.assertTrue(all(AXES[k][1] <= t[k] <= AXES[k][2] for k, t in trial))
        self.assertEqual(len({tuple(t.items()) for k, t in trial}), 3)
        check_tuning([{"pitchScale": 1.0}] * 4, available)
        for bad in ([{}] * 3, [{"timing": 0.93}] * 4, [{"mix": 0.8}] * 4):
            with self.assertRaises(ValueError):
                check_tuning(bad, available)

    def test_blend_heard_controls(self):
        from performance import blend

        a = {
            "delivery": {},
            "performance": {"hiss": 0.9, "timing": 1.0},
            "tuning": [{"hiss": 1.2}, {}, {}, {}],
        }
        b = {
            "delivery": {},
            "performance": {"hiss": 1.1, "timing": 0.94},
            "tuning": [{}, {"hiss": 0.8}, {}, {}],
        }
        controls, rows = blend(a, b, 0.5)
        self.assertEqual(controls["timing"], 0.97)
        self.assertEqual(controls["hiss"], 1.0)
        self.assertEqual(rows, [{"hiss": 1.15}, {"hiss": 0.85}, {}, {}])
        self.assertEqual(blend(a, b, 0), (model_settings(a), a["tuning"]))
        self.assertEqual(blend(a, b, 1), (model_settings(b), b["tuning"]))
        with self.assertRaises(ValueError):
            blend(a, dict(b, render={}), 0.5)
        for invalid in [True, 2.0, -0.2, float("nan")]:
            with self.assertRaises(ValueError):
                blend(a, b, invalid)

    def test_combining(self):
        start = [{"hiss": 1.0, "depth": 0.0}] * 4
        a, b, c = (
            {"tuning": [dict(start[0], **r)] * 4} for r in [{"hiss": 0.9}, {"hiss": 1.1}, {"depth": 0.15}]
        )
        combined = combine([[a, b, c], [b, a], [c], []], start, 2)
        self.assertEqual(
            combined,
            [
                {"hiss": 0.9, "depth": 0.15},
                {"hiss": 1.1, "depth": 0.0},
                {"hiss": 1.0, "depth": 0.15},
                start[0],
            ],
        )

    def test_game_prompts(self):
        from hillclimb import custom_lines

        d = {
            "text": "Nyx! There are 38 more.",
            "expected": "Nicks! There are thirty eight more.",
            "pronunciations": "Nyx = nicks",
            "pace": 102,
        }
        ref = {
            "split": "dev",
            "keys": KEYS,
            "scale": FLOOR.tolist(),
            "items": [
                {"text": f"Utterance {i}", "measurements": np.ones((4, len(KEYS))).tolist()}
                for i in range(94)
            ],
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "lines.json"
            source = Path(directory) / "voice.json"
            source.write_text(json.dumps(ref))
            path.write_text(
                json.dumps({"first": [d], "second": ["Go west."], "qualification": ["Now what?"]})
            )
            a = SimpleNamespace(reference=source, dialogue=path, fold="first", promote="second", compare=None)
            groups = prompts(a)
            self.assertEqual(len(groups["first"][0]), 13)
            self.assertEqual(groups["first"][0][-1], d["expected"])
            self.assertEqual(custom_lines(path, ref)[0]["training"], [d["expected"], "Go west."])
            self.assertEqual(a.overrides[d["expected"]], {k: v for k, v in d.items() if k != "expected"})
            self.assertNotIn("Now what?", a.overrides)
            bad = [
                d["expected"].upper().replace("!", "."),
                dict(d, expected="Other words"),
                "Utterance THREE",
                {"text": "Kyn", "pronunciations": "Kyn = kin"},
                {"text": "Stop!", "pace": True},
                {"text": "Stop!", "pace": 188},
                "",
                "Found 84!",
                {"text": "Now", "expr": "never"},
            ]
            for item in bad:
                path.write_text(json.dumps({"first": [d], "second": [item]}))
                with self.subTest(item=item), self.assertRaises(ValueError):
                    prompts(a)
            path.write_text(json.dumps({"first": ["Easy"]}))
            with self.assertRaises(ValueError):
                prompts(a)
            a.fold, a.compare = "audit", True
            ref["split"] = "test"
            source.write_text(json.dumps(ref))
            with self.assertRaises(ValueError):
                prompts(a)

    def test_game_guards_and_errors(self):
        from hillclimb import allowed
        from readings import game_scores
        from reporting import custom_dialogue

        lookup = {"Nicks": {"text": "<Nyx>|", "pace": 99, "pronunciations": "Nyx = nicks"}}
        good = {
            "reference": "Nicks",
            "asr": "nicks",
            "words": 1,
            "letters": 5,
            "edits": 0,
            "characterEdits": 0,
            "ctcNats": 2.0,
        }
        bad = dict(good, edits=1, characterEdits=1, asr="licks")
        ref = dict(bad, reference="ignore")
        score = game_scores([ref, good, ref, good, ref, bad, ref, good], lookup)
        self.assertEqual(score["perVoice"], [0, 0, 1, 0])
        self.assertEqual(score["readings"], 4)
        self.assertEqual(score["edits"], 1)
        self.assertAlmostEqual(score["natsPerLetter"], 0.4)
        current = dict(self.row(), dialogue=score)
        changed = dict(current, utility=71.0, dialogue=dict(score, perVoice=[0, 1, 0, 0]))
        self.assertFalse(allowed(changed, current))
        self.assertTrue(allowed(dict(changed, dialogue=score), current))
        report = "\n".join(custom_dialogue([("Input", current)], {"overrides": lookup}))
        self.assertIn("| clear | &lt;Nyx&gt;&#124; | Nicks | licks |", report)
        with self.assertRaises(ValueError):
            game_scores([ref, good, good, bad], lookup)

    def test_folds(self):
        ref = {
            "split": "dev",
            "keys": KEYS,
            "scale": FLOOR.tolist(),
            "items": [
                {"text": f"Utterance {i}", "measurements": np.ones((4, len(KEYS))).tolist()}
                for i in range(94)
            ],
        }
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "voice.json"
            source.write_text(json.dumps(ref))
            a = SimpleNamespace(reference=source, fold="first", promote="second", compare=None)
            groups = prompts(a)
            self.assertTrue(set(groups["first"][0]).isdisjoint(groups["second"][0]))
            self.assertEqual(len(groups["first"][0]), 20)
            a.fold = "audit"
            with self.assertRaises(ValueError):
                prompts(a)
            ref["split"] = "test"
            source.write_text(json.dumps(ref))
            with self.assertRaises(ValueError):
                prompts(a)
            a.compare = True
            self.assertEqual(len(prompts(a)["audit"][0]), 94)
            with self.assertRaises(ValueError):
                subset(ref, [1, 1], [])


if __name__ == "__main__":
    unittest.main()
