"""Training diagnostics. Use the CPU PyTorch and ParticleGAN environment."""

import base64
import unittest

import numpy as np
import torch
from export_voice import prior_scales, quantize_generator
from geometry import ConditionalMoments, ConditionalScore, coordinates
from particles import mlp
from prosody_rank import MAXIMUM, D, N, Preference, input_only, interpolation, recover


class SequenceTest(unittest.TestCase):
    @staticmethod
    def layer(w, k, spacing=1):
        raw = np.array(w, dtype="i1")
        return [k, spacing, [0.125] * len(raw), [0.0] * len(raw), base64.b64encode(raw).decode()]

    def test_one_latent_controls_a_whole_sequence_and_gets_gradients(self):
        from sequence import Sequence

        model = {"layers": [self.layer([[1, 3], [5, -2]], 1), self.layer([[2, 1]], 1)]}
        g = Sequence("stability", model, 2, 0.05)
        x = torch.tensor([[[1.0, 0.5]]]).expand(2, 7, 2)
        z = torch.tensor([[1.0, -1.0], [-1.0, 1.0]], requires_grad=True)
        result = g(x, z)
        self.assertEqual(result.shape, (2, 7, 1))
        torch.testing.assert_close(result[:, :1].expand_as(result), result)
        self.assertFalse(torch.equal(result[0], result[1]))
        torch.testing.assert_close(g(x, None), g(x, torch.zeros_like(z)))
        result.square().mean().backward()
        for parameter in [*g.parameters(), z]:
            self.assertTrue(torch.isfinite(parameter.grad).all() and parameter.grad.abs().sum() > 0)

    def test_tap_order_and_padding_match_the_player(self):
        from packing import pack_filter
        from sequence import Tap

        row = self.layer([[1, 2, 3, 4, 5, 6]], 3, 2)
        packed = pack_filter({"layers": [row]})
        layer = Tap(packed["layers"][0], packed["counts"])
        x = torch.tensor([[[1.0, 0, 3, 0, 5], [2.0, 0, 4, 0, 6]]])
        expected = torch.tensor([[[50.0, 0, 91, 0, 50]]]) / 8
        torch.testing.assert_close(layer(x), expected)

    def test_temporal_windows_never_cross_recording_boundaries(self):
        from sequence_data import windows

        choose = windows([3, 6, 4], 4, 4, "cpu")
        self.assertEqual(set(choose(0)[:, 0].tolist()), {3, 4, 5, 9})
        mask = np.zeros(13, dtype=bool)
        mask[[6, 11]] = True
        take = windows([3, 6, 4], 4, 2, "cpu", mask)
        self.assertEqual(set(take(0)[:, 0].tolist()), {4, 9})

    def test_the_game_uses_only_updated_rows(self):
        import particlegan as pg
        from sequence_export import row_ids

        recipe = pg.get_recipe("bispf_optimized", z_dim=8, num_particles=20000, prior_kind="particles")
        prior = pg.init.deterministic_orthogonal_(recipe.make_prior(), seed=4).z.detach()
        table = prior.clone()
        table[::5, 1] += 0.15
        cfg = {"group": "render", "z": 8, "seed": 4}
        state = {"config": cfg, "z": table, "fit": {"changedRows": 4000}}
        ids, initial = row_ids(state, 64)
        self.assertTrue(torch.equal(initial, prior[ids]))
        self.assertEqual(ids.unique().numel(), 64)
        self.assertTrue(torch.all(ids % 5 == 0))
        with self.assertRaises(ValueError):
            row_ids(dict(state, z=prior), 64)


class PulseProfileTest(unittest.TestCase):
    def test_fitted_map_rejects_bad_shapes_and_mismatched_controls(self):
        from profiles import TARGETS, fitted_profile

        mapping = {"centers": np.zeros((4, 48)).tolist(), "head": TARGETS.tolist(), "width": 0.01}
        data = {"blend": None, "pitch_range": 1, "readout": mapping}
        self.assertEqual(fitted_profile(data, None, 1), mapping)
        for blend, pitch in [(0.3, 1), (None, 1.1)]:
            with self.assertRaises(ValueError):
                fitted_profile(data, blend, pitch)
        for change in [
            {"width": 0},
            {"width": float("nan")},
            {"head": np.ones_like(TARGETS).tolist()},
            {"centers": mapping["centers"][:3]},
            {"centers": np.full((4, 48), "0").tolist()},
        ]:
            with self.assertRaises(ValueError):
                fitted_profile(dict(data, readout=dict(mapping, **change)), None, 1)


class WaveformLossTest(unittest.TestCase):
    def test_cast_matches_each_speaker(self):
        from render_train import BINS, Synth

        n = 30
        rows = [
            {
                "contrast": 1.7,
                "energy": 0.71,
                "definition": 0.3,
                "transition": 0.43,
                "brightness": 0.4,
                "depth": 0.2,
            },
            {"hiss": 0.94, "onset": 2.3, "airiness": 1.02, "sibilance": 0.9},
            {"voicedTreble": 0.86, "balance": 0.3, "breathTilt": 2.4},
            {},
        ]
        colour = np.linspace(-0.7, 0.2, 4 * 2 * BINS).reshape(4, 2, BINS)
        labels = torch.tensor([2, 1, 2, 3, 0])
        x = 0.5 + 0.64 * torch.sin(torch.arange(len(labels) * n * 74).reshape(-1, n, 74))
        x[..., 1] -= 2.7
        x[..., 10:] -= 4.0
        batch = Synth(n, colour, 16, performance={"presence": 0.18}, tuning=rows).magnitudes(x, labels)
        for j, sp in enumerate(labels):
            solo = Synth(n, colour, 16, performance=dict(presence=0.18, **rows[sp]))
            # Keep the same matrix shapes for numerically identical CPU reductions.
            torch.testing.assert_close(batch[j], solo.magnitudes(x, labels)[j])

    def test_game_attacks(self):
        from render_check import transient_detail
        from render_train import Transients

        t = torch.linspace(0.0, 47.0, 16 * 400)
        w = (torch.sin(t * 125) * torch.cos(t) + 0.4 * torch.sin(t * 11)).repeat(4, 1).requires_grad_(True)
        speakers = torch.tensor([3, 0, 1, 2])
        tunings = [{}, {"lowAttack": 0.45}, {"highAttack": 0.3}, {"lowAttack": 0.25, "highAttack": 0.0}]
        trans = Transients({"highAttack": 0.18}, tunings)
        output = trans(w, speakers)
        for i, row in enumerate(speakers):
            c = tunings[row]
            reference = transient_detail(
                w.detach().numpy()[i], c.get("lowAttack", 0.0), c.get("highAttack", 0.18)
            )
            np.testing.assert_allclose(output[i].detach().numpy(), reference, atol=2.0e-6, rtol=2.0e-5)
        output.square().mean().backward()
        self.assertTrue(torch.isfinite(w.grad).all())
        self.assertGreater(w.grad.abs().max().item(), 0.0)

    def test_larger_filter_preserves_outputs(self):
        from render_train import Correction
        from render_tune import expand_filter

        config = {"width": 12, "outputs": 6, "phase": 4, "detail": True, "focus": True}
        before = Correction.from_config(config).eval()
        with torch.no_grad():
            w = before.last.weight
            w.copy_(torch.sin(torch.arange(w.numel()).reshape_as(w)) * 0.2)
            before.last.bias.copy_(torch.linspace(-0.3, 0.6, len(before.last.bias)))
        x = torch.sin(torch.arange(23 * 74).reshape(1, 23, 74))
        x[..., 0] += 152.0
        t = torch.tensor([[0.7, 0.0, 0.3, 0.0]])
        reference = before(x, t)
        state = {"config": config, "model": before.state_dict(), "step": 320}
        for width in (12, 19, 24):
            for refine in (False, True):
                new = expand_filter(state, width, refine)
                after = Correction.from_config(new["config"]).eval()
                after.load_state_dict(new["model"])
                out = after(x, t)
                if refine:
                    out = torch.cat([b[..., ::2] for b in out.split((11, 11, 7), dim=2)], dim=2)
                torch.testing.assert_close(out, reference, rtol=1.0e-5, atol=1.0e-6)
        with self.assertRaises(ValueError):
            expand_filter(state, 25)

    def test_cycle_loss(self):
        from cycle_loss import HOP, HZ, CycleLoss

        frames = 48
        t = torch.arange(frames * HOP, dtype=torch.float32) / HZ
        raw = torch.sin(2 * torch.pi * t * 175.0)[None]
        smooth = raw.repeat(2, 1)
        target = smooth * (1.0 + 0.3 * torch.sin(2 * torch.pi * t * 46.0))
        labels = torch.zeros(2, frames, 3)
        labels[..., 0] = 175.0
        labels[:, 5:-5, 2] = 1.0
        measure = CycleLoss()
        self.assertAlmostEqual(measure(smooth, smooth, labels).item(), 0.0)
        self.assertAlmostEqual(measure(smooth * 0.25, smooth, labels).item(), 0.0, places=5)
        value = measure(smooth.requires_grad_(), target, labels)
        self.assertGreater(value.item(), 0.001)
        value.backward()
        self.assertTrue(torch.isfinite(smooth.grad).all())
        self.assertGreater(smooth.grad.abs().max().item(), 0.0)
        labels[..., 2] = 0.0
        self.assertEqual(measure(smooth, target, labels).item(), 0.0)
        with self.assertRaises(ValueError):
            measure(smooth, target[:, :-1], labels)

    def test_envelopes(self):
        from attack_loss import EnvelopeLoss

        n = 6400
        t = torch.arange(n, dtype=torch.float32) / 16000.0
        raw = torch.sin(2 * torch.pi * t * 160.0)[None]
        measure = EnvelopeLoss(n)
        self.assertAlmostEqual(measure(raw, raw).item(), 0.0)
        changed = raw * (1.0 + 0.4 * torch.sin(2 * torch.pi * t * 35.0))
        loss = measure(raw.requires_grad_(), changed)
        self.assertGreater(loss.item(), 0.01)
        loss.backward()
        self.assertTrue(torch.isfinite(raw.grad).all())
        self.assertGreater(raw.grad.abs().max().item(), 0.0)
        with self.assertRaises(ValueError):
            EnvelopeLoss(3999)


class DistillationTest(unittest.TestCase):
    def test_quantiles_are_conditional(self):
        from distill import MEAS, STEPS, N, S, conditional_loss

        x = torch.zeros(1, 6, N + S + 10)
        x[0, range(6), [4, 4, 4, 5, 0, 3]] = 1
        x[0, range(6), [N, N, N + 1, N, N, N]] = 1
        y = torch.zeros(1, 6, 2 + STEPS * MEAS)
        y[0, :5, 0] = 1
        y[0, range(6), 1] = torch.arange(6, dtype=torch.float32)
        y[0, range(6), 3] = torch.arange(6, dtype=torch.float32) * 0.2
        # The first two tokens are the same phone and role. The last
        # two are silence and padding, neither contributes to the loss.
        p = y[:, [1, 0, 2, 3, 5, 4], 1:].clone().requires_grad_()
        self.assertEqual(conditional_loss(p, y, x).item(), 0.0)
        for i in [2, 3]:
            altered = p.clone()
            altered[:, [i, 1]] = p[:, [1, i]]
            value = conditional_loss(altered, y, x)
            self.assertGreater(value.item(), 0.0)
            grad = torch.autograd.grad(value, p)[0]
            self.assertTrue(torch.isfinite(grad).all())
            self.assertGreater(grad.abs().max().item(), 0.0)
            self.assertEqual(grad[:, 4:].abs().sum().item(), 0.0)
        self.assertEqual(conditional_loss(p, torch.zeros_like(y), x).item(), 0.0)

    def test_conditioning_and_padding(self):
        from distill import N, S, perform

        x = torch.ones(1, 4, N + S + 10)
        x[0, :3, -4] = torch.tensor([-1.0, -0.25, 1.0])
        x[0, 3, :N] = 0.0
        copy = x.clone()
        timbre = torch.tensor([[-0.5, 0.8, 0.02, 0.58]])
        takes = torch.arange(20.0)[None, :]
        y = perform(x, takes, timbre)
        torch.testing.assert_close(x, copy)
        torch.testing.assert_close(y[0, 3], torch.zeros_like(y[0, 3]))
        torch.testing.assert_close(y[0, :3, N : N + S], timbre.expand(3, -1))
        torch.testing.assert_close(
            y[0, :3, -3:], torch.tensor([[0.0, 9.0, 16.4], [0.5, 10.5, 17.9], [8 / 6.0, 13.0, 20.4]])
        )
        torch.testing.assert_close(y[:, :3, N + S : -3], x[:, :3, N + S : -3])
        torch.testing.assert_close(perform(x, takes[:, :19], timbre), y)

    def test_cycle_roles(self):
        from distill import N, S, choose

        table = torch.eye(S)
        takes = torch.arange(S * 19 * 6.0).view(S, 6, 19)
        for count in (19, 20, 21, 22):
            rows = torch.arange(count)
            x = torch.ones(count, 1, N + S + 12)
            generated = choose(x, rows, table, takes, 0, S * count)
            who = generated[:, 0, N : N + S].argmax(-1).view(S, count)
            torch.testing.assert_close(who.sort(dim=0).values, torch.arange(S)[:, None].expand(-1, count))
            # Dividing a batch can never change a chosen ParticleGAN row.
            torch.testing.assert_close(generated[count : count * 2], choose(x, rows, table, takes, 1, count))

    def test_physical_interpolation(self):
        from distill import MEAS, STEPS, combine

        a = torch.zeros((1, 2, 1 + STEPS * MEAS))
        b = torch.ones_like(a)
        c = torch.zeros(a.shape[-1])
        s = torch.ones_like(c)
        c[3] = -0.5
        s[3] = 2.0
        v = combine(a, b, c, s, [0.1, 0.4, 0.95, 0.25])
        self.assertAlmostEqual(float(v[0, 0, 0]), 0.1)
        for j in range(STEPS):
            self.assertAlmostEqual(float(v[0, 0, 1 + j * MEAS]), 0.4)
            self.assertAlmostEqual(float(v[0, 0, 2 + j * MEAS]), 0.6)
        c[3] = -9
        self.assertAlmostEqual(float(combine(a, b, c, s, [0.1, 0.4, 0.95, 0.25])[0, 0, 2]), 0.25)

    def test_matched_waveforms(self):
        import json
        import tempfile
        from pathlib import Path

        from render_tune import HOP, WIDTH, same_reference

        with tempfile.TemporaryDirectory() as tmp:
            paths = [Path(tmp) / name for name in ("a", "b")]
            ref = {"width": WIDTH, "speakers": ["one"], "train": [["a", 2]], "dev": [["b", 2]]}
            for i, path in enumerate(paths):
                path.mkdir()
                (path / "index.json").write_text(json.dumps(ref))
                cached = np.zeros((2, WIDTH), dtype="<f2")
                cached[:, :-HOP] = i
                for part in ["train", "dev"]:
                    cached.tofile(path / (part + ".bin"))
            self.assertTrue(same_reference(*paths))
            cached[1, -1] = 0.01
            cached.tofile(paths[0] / "dev.bin")
            self.assertFalse(same_reference(*paths))
            (paths[1] / "index.json").write_text(json.dumps(dict(ref, train=[["z", 2]])))
            cached.tofile(paths[1] / "dev.bin")
            self.assertFalse(same_reference(*paths))


class EnvelopeTrainingTest(unittest.TestCase):
    def test_modulation_gradient(self):
        from attack_loss import EnvelopeLoss

        t = torch.arange(6400, dtype=torch.float32) / 16000.0
        wave = torch.stack([torch.sin(2 * torch.pi * f * t) for f in (126, 200, 275)]) * 0.1
        y = wave * (1 + 0.65 * torch.sin(2 * torch.pi * 36 * t))
        loss = EnvelopeLoss(len(t))
        self.assertEqual(float(loss(y, y)), 0.0)
        self.assertLess(float(loss(y * 2, y)), 0.001)
        self.assertEqual(float(loss(y, torch.zeros_like(y))), 0.0)
        guess = wave.clone().requires_grad_()
        value = loss(guess, y)
        self.assertGreater(float(value.detach()), 0.08)
        value.backward()
        self.assertTrue(torch.isfinite(guess.grad).all())
        self.assertGreater(float(guess.grad.norm()), 0.0)
        with self.assertRaises(ValueError):
            loss.features(wave[:, :3200])


class AirMotionTest(unittest.TestCase):
    def test_pulse_and_level(self):
        from focus import HOP, AirMotion

        f = AirMotion()
        n = 52
        t = torch.arange(n * HOP, dtype=torch.float32)[None, :] / 16000.0
        tone = torch.cos(2 * torch.pi * t * 6000) * 0.10
        mod = tone * (1 + 0.8 * torch.cos(2 * torch.pi * t * 125))
        other = tone * (1 + 0.8 * torch.sin(2 * torch.pi * t * 125))
        info = torch.tensor([125.0, -1.5, 1.0]).repeat(1, n, 1)
        for value in f(mod, mod, info):
            self.assertAlmostEqual(value.item(), 0.0, places=5)
        alternative = tone.clone().requires_grad_()
        pulse, colour = f(alternative, mod, info)
        self.assertGreater(pulse.item(), 0.12)
        self.assertLess(f(other, mod, info)[0].item(), 0.025)
        (pulse + colour).backward()
        self.assertTrue(torch.isfinite(alternative.grad).all())
        self.assertGreater(alternative.grad.norm(), 0.0)
        info[..., 2] = 0.0
        self.assertEqual(f(tone, mod, info)[0].item(), 0.0)
        silence = torch.zeros_like(mod)
        self.assertTrue(all(torch.isfinite(p) for p in f(silence, silence, info)))


class BankTest(unittest.TestCase):
    def test_grain_subset(self):
        from representative import select_breath

        p = np.arange(64) / 64.0
        t = np.arange(48)[:, None]
        x = np.sin(2 * np.pi * p * (1 + (t * 7) % 12) + t)
        roles = [x, x * np.cos(7 * np.pi * p)]
        refs = [v[18:] for v in roles]
        selected, fit = select_breath(roles, refs, count=15)
        self.assertLess(fit["final"], fit["initial"])
        self.assertEqual(len(set(selected)), 15)
        self.assertGreaterEqual(min(selected), 0)
        self.assertLess(max(selected), 48)
        self.assertEqual((selected, fit), select_breath(roles, refs, count=15))
        with self.assertRaises(ValueError):
            select_breath(roles, refs, count=49)


class AcousticTest(unittest.TestCase):
    def test_beat_contrast_masks_and_breaks(self):
        from train import MEAS, STEPS, beat_loss

        x = torch.zeros(1, 9, D)
        x[0, [1, 3, 6, 8], -9] = 1.0
        x[0, 4, 0] = 2.0
        y = torch.zeros(1, 9, 2 + STEPS * MEAS)
        y[0, :8, 0] = 1.0
        pred = y[..., 1:].clone()
        pred[0, [1, 3], 0] = 1.0  # same shift, so same interval
        pred[0, 6, 0] = 1.7  # across a break
        pred[0, 8, 0] = 6.0  # padding
        self.assertAlmostEqual(beat_loss(pred, y, x).item(), 0.0)
        pred[0, 3, 0] = 0.0
        self.assertGreater(beat_loss(pred, y, x).item(), 0.04)
        pred = y[..., 1:].clone()
        pred[0, 6, MEAS + 1] = 1.8
        pred.requires_grad_()
        loss = beat_loss(pred, y, x)
        self.assertGreater(loss.item(), 0.03)
        loss.backward()
        self.assertTrue(torch.isfinite(pred.grad).all())
        self.assertTrue(torch.equal(pred.grad[0, 8], torch.zeros_like(pred.grad[0, 8])))
        x.zero_()
        self.assertEqual(beat_loss(pred, y, x).item(), 0.0)

    def test_cold_start_ema_and_embeddings(self):
        from train import ExponentialAverage

        m = torch.nn.BatchNorm1d(5)
        t = torch.nn.Embedding(4, 2)
        avg = ExponentialAverage(m, t, 0.9)
        with torch.no_grad():
            for j in (1, 2):
                m.weight.fill_(j)
                m.running_var.fill_(j)
                t.weight.fill_(j)
                avg.update(j)
                target = 1.0 if j == 1 else 2.9 / 1.9
                for obj in (avg.table.weight, avg.net.running_var, avg.net.weight):
                    torch.testing.assert_close(obj, torch.full_like(obj, target))

    def test_mixture_keeps_the_same_primary_reader(self):
        from tune import interpolate_channels

        x = torch.zeros(4, 3, D)
        x[:, :2, N : N + 4] = torch.eye(4)[:, None]
        x[:, 1, -1] = 0.55
        y = interpolate_channels(x, 0.20)
        self.assertTrue(torch.equal(y[:, :2, N : N + 4].argmax(2), torch.arange(4)[:, None].expand(-1, 2)))
        torch.testing.assert_close(y[0, 0, N : N + 4], torch.tensor([0.8, 0.0, 0.2, 0.0]))
        self.assertTrue(torch.equal(y[:, 2], x[:, 2]))
        self.assertTrue(torch.equal(y[:, :, N + 4 :], x[:, :, N + 4 :]))
        self.assertEqual(x[0, 0, N], 1.0)
        with self.assertRaises(ValueError):
            interpolate_channels(x, 0.50)

    def test_movement_keeps_phone_edges(self):
        from train import MEAS, STEPS, match_transients

        ref = torch.zeros((2, 4, 2 + STEPS * MEAS))
        ref[..., 0:2] = torch.tensor([1.0, 0.23])
        x = ref[..., 2:].unflatten(-1, (STEPS, MEAS))
        x[..., 0] = torch.linspace(-1, 2, STEPS)
        x[..., 4:, 1:] = 2.5
        est = ref[..., 1:].clone()
        v = est[..., 1:].unflatten(-1, (STEPS, MEAS))
        v[0, :2, 3, 1:] = 2.5
        v[1, :, 4, 1:] = 0.0
        y = match_transients(est, ref, 0.85)
        self.assertTrue(torch.equal(y[..., :2], ref[..., :2]))
        warped = y[..., 2:].unflatten(-1, (STEPS, MEAS))
        self.assertTrue(torch.equal(warped[..., 0], x[..., 0]))
        self.assertTrue(torch.equal(warped[..., [0, -1], :], x[..., [0, -1], :]))
        self.assertTrue(torch.equal(x[0, 2:], warped[0, 2:]))
        self.assertLess((v - warped).abs().sum(), (v - x).abs().sum())
        self.assertTrue(torch.equal(match_transients(est, ref, 0), ref))

    def test_shortcut_bake(self):
        from train import EMBED, Articulate, N, S, bake

        width = 24
        model = Articulate(N + EMBED + 16, width, [3, 5, 1], skip=0.6, refine=12, shortcut=17).eval()
        export = Articulate(N + S + 16, width, [3, 5, 1], refine=12, shortcut=17).eval()
        embedding = torch.nn.Embedding(S, EMBED)
        export.load_state_dict(bake(model, embedding))
        phones = torch.eye(N)[None, :16].expand(S, -1, -1)
        codes = torch.eye(S)

        def encode(z):
            return torch.cat((phones, z[:, None, :].expand(-1, 16, -1), torch.zeros(S, 16, 16)), -1)

        with torch.no_grad():
            torch.testing.assert_close(
                model(encode(embedding.weight)), export(encode(codes)), atol=1.0e-6, rtol=1.0e-5
            )
        with self.assertRaises(ValueError):
            Articulate(N + S + 16, width, [3, 5, 1], shortcut=width + 1)

    def test_dilated_decoders(self):
        from export_voice import linear
        from train import EMBED, Articulate, N, S, bake

        cfg = {
            "features": N + S + 16,
            "width": 24,
            "kernels": [3, 5, 1],
            "shortcut": 17,
            "refine": 12,
            "anchorDilations": [1, 2, 1, 1],
            "fineDilations": [1, 2, 3, 1],
        }
        model = Articulate(
            N + EMBED + 16,
            24,
            [3, 5, 1],
            skip=0.6,
            shortcut=17,
            refine=12,
            anchors=cfg["anchorDilations"],
            detail=cfg["fineDilations"],
        ).eval()
        export = Articulate.from_config(cfg).eval()
        embedding = torch.nn.Embedding(S, EMBED)
        export.load_state_dict(bake(model, embedding))
        for layers, dilations in [
            (export.decode, cfg["anchorDilations"]),
            (export.fine, cfg["fineDilations"]),
        ]:
            self.assertEqual([linear(layer)[1] for layer in layers], dilations)
        phones = torch.eye(N)[None, :21].expand(S, -1, -1)

        def encode(z):
            return torch.cat((phones, z[:, None, :].expand(-1, 21, -1), torch.zeros(S, 21, 16)), -1)

        with torch.no_grad():
            torch.testing.assert_close(
                model(encode(embedding.weight)), export(encode(torch.eye(S))), atol=1.0e-6, rtol=1.0e-5
            )
        for invalid in [{"anchorDilations": []}, {"fineDilations": [1, -1]}, {"refine": 0}]:
            with self.assertRaises(ValueError):
                Articulate.from_config(cfg | invalid)
        old = {"features": N + S + 16, "width": 24, "kernels": [3, 5, 1], "guided": True}
        self.assertEqual(
            [layer[0].dilation for layer in Articulate.from_config(old).decode], [(1,), (1,), (2,)]
        )


class ParticleTest(unittest.TestCase):
    def test_conditional_moments(self):
        groups = [np.sin(np.arange(28).reshape(7, 4) + j).astype("f") for j in (1, 3)]
        t, inv = coordinates(groups, 0.47, 1.8)
        objective = ConditionalMoments([x @ t for x in groups], inv, 6, "cpu")
        y = torch.linspace(-0.75, 0.75, 24).reshape(6, 4).requires_grad_()
        result = objective(y)
        ref = []
        for i, items in enumerate(y.chunk(2)):
            x = items @ objective.mapping
            means = x - objective.means[i]
            squares = x[:, :, None] * x[:, None, :] - objective.second[i]
            for j in range(3):
                for k in range(3):
                    if j != k:
                        ref.append((means[j] * means[k]).mean() + (squares[j] * squares[k]).sum() / 4.0)
        target = torch.stack(ref).mean()
        torch.testing.assert_close(result, target)
        torch.testing.assert_close(torch.autograd.grad(result, y), torch.autograd.grad(target, y))
        with self.assertRaises(ValueError):
            ConditionalMoments(groups, None, 5, "cpu")

    def test_score_and_gradient(self):
        # Include duplicate reference coordinates to check CDF boundaries.
        g = [np.sin(np.arange(192).reshape(32, 6) * k).astype("f") for k in (0.17, 0.31)]
        g[0][:, 0] = 0.03
        f, inv = coordinates(g, 0.38, 1.52)
        criterion = ConditionalScore([x @ f for x in g], inv, 18, "cpu", bins=16)
        z = torch.cos(torch.arange(18 * 6).reshape(18, 6) * 0.31).requires_grad_(True)
        result = criterion(z)
        x = (z @ criterion.axes).reshape(2, 9, -1).transpose(1, 2)
        target = criterion.points
        absolute = (x[..., None] - target[..., None, :]).abs().mean()
        pairs = (x[..., None] - x[..., None, :]).abs().mean() * 9 / 8
        offset = (target[..., None] - target[..., None, :]).abs().mean()
        explicit = absolute - 0.5 * (pairs + offset)
        torch.testing.assert_close(result, explicit, rtol=2.0e-5, atol=2.0e-6)
        a = torch.autograd.grad(result, z)[0]
        b = torch.autograd.grad(explicit, z)[0]
        torch.testing.assert_close(a, b, rtol=1.0e-5, atol=1.0e-6)
        with self.assertRaises(ValueError):
            criterion(z[:6])
        with self.assertRaises(ValueError):
            ConditionalScore(g, None, 3, "cpu")

    def test_shared_latents(self):
        table = torch.sin(torch.arange(23 * 7).reshape(23, 7) * 0.45)
        ids = [[1, 6, 14, 5]] * 3
        classes = torch.eye(3)

        def evaluate(v, c):
            return torch.cat((v + c.sum(), v * c.max()), 1)

        means = [evaluate(table, c) for c in classes]
        scales, encoded, approx = prior_scales(table, ids, classes, means, evaluate, shared=True)
        self.assertEqual(len(scales), 4)
        data = np.frombuffer(base64.b64decode(encoded), np.int8).reshape(4, 7)
        self.assertLess(abs(np.array(scales)[:, None] * data - approx.numpy()).max(), 1.0e-6)
        self.assertLess((approx - table[ids[0]]).abs().mean().item(), 0.004)
        with self.assertRaises(ValueError):
            prior_scales(table, ids[:2] + [[1, 6, 12, 5]], classes, means, evaluate, shared=True)

    @torch.no_grad()
    def test_int8_layers(self):
        torch.manual_seed(0)
        net = mlp(10, 24, 16, 3).eval()
        table = torch.sin(torch.arange(733 * 7).reshape(733, 7) * 0.831)
        c = torch.eye(3) * 1.24
        inputs = torch.cat([torch.cat((table, r.expand(len(table), -1)), 1) for r in c])
        before = net(inputs)
        tensors = quantize_generator(net, table, c)
        y = inputs
        for i, (k, d, scale, bias, payload) in enumerate(tensors):
            self.assertEqual((k, d), (1, 1))
            w = np.frombuffer(base64.b64decode(payload), np.int8).reshape(len(scale), -1)
            y = y @ torch.from_numpy(w * np.array(scale)[:, None]).float().T + torch.tensor(bias)
            if i + 1 < len(tensors):
                y = torch.nn.functional.leaky_relu(y, 0.2)
        torch.testing.assert_close(y, net(inputs))
        self.assertLess((y - before).abs().mean().item(), 0.001)


class RankerTest(unittest.TestCase):
    def test_packed_labels(self):
        for n in (11, 23, 41, 73):
            x = np.zeros((3, n, D), "f")
            y = np.sin(np.arange(3 * 19).reshape(3, 19) * 0.37)
            x[:, :, -3] = y[:, :9] @ interpolation(n, 9).T / 6
            x[:, :, -2] = y[:, 9:14] @ interpolation(n, 5).T
            x[:, :, -1] = y[:, 14:] @ interpolation(n, 5).T + 2.4
            np.testing.assert_allclose(recover(x), y, atol=1.0e-6)
            unseen = x.copy()
            unseen[:, :, -3:] = np.nan
            unseen[:, :, N : N + 4] = np.nan
            self.assertTrue(np.array_equal(input_only(unseen, 2), input_only(x, 2)))
            self.assertTrue(np.isfinite(input_only(unseen, None)).all())

    def test_temporal(self):
        torch.manual_seed(0)
        net = Preference(12, [1, 2, 1])
        x = torch.cos(torch.arange(3 * D * MAXIMUM).reshape(3, MAXIMUM, D) * 0.13)
        n = torch.tensor([6, 21, 32])
        x[torch.arange(MAXIMUM)[None, :] >= n[:, None]] = 0.0
        y = net(x, n)
        for i, length in enumerate(n):
            z = x[i, :length].T[None, :]
            for layer in net.layers:
                z = torch.nn.functional.leaky_relu(layer(z), 0.1)
            raw = net.output(z)[0]
            expect = torch.cat(
                [
                    raw[0] @ net.pitch[length, :, :length].T,
                    (raw[1:] @ net.weight[length, :, :length].T).flatten(),
                ]
            )
            torch.testing.assert_close(y[i], expect, atol=1.0e-6, rtol=1.0e-5)


class BeatScorerTest(unittest.TestCase):
    def test_only_linguistic_conditions_and_true_length(self):
        from beat_rank import linguistic

        n = np.array([5, 7, 5])
        x = np.zeros((3, 8, D), "f")
        x[0, 5:] = 6
        x[0, :5, -3:] = [10, -5, 0.6]
        x[2, :, N : N + 4] = [1, 2, 1, 5]
        z = linguistic(x, n, 1)
        np.testing.assert_array_equal(z[0], z[2])
        self.assertFalse(z[0, 5:].any())
        for row, end in enumerate(n):
            for role in [1, None]:
                a = linguistic(x, n, role)[row, :end]
                b = input_only(x[row : row + 1, :end], role)[0]
                np.testing.assert_allclose(a, b, atol=1.0e-7)

    def test_accent_targets(self):
        from beat_rank import MEAS, SCALE, STEPS, K, targets

        n = np.array([6])
        x = np.zeros((1, 8, D), "f")
        y = np.zeros((1, 8, 2 + MEAS * STEPS), "f")
        x[:, [1, 2, 4, 7], -9] = 1.0
        y[:, [1, 4, 7], 4::MEAS] = 1.0
        y[:, [1, 4], 2::MEAS] = 2.0
        x[:, 4, -3] = 0.5
        y[:, 1, 1] = -0.35
        y[:, 4, 1] = 0.2
        t = targets(x, y, n)
        np.testing.assert_equal(t[0, :, K], [0, 1, 0, 0, 1, 0, 0, 0])
        self.assertGreater(t[0, 4, 0], 0.2)
        self.assertGreater(t[0, 4, 3], 0.2)
        np.testing.assert_allclose(t[0, 1, :K], -t[0, 4, :K], atol=1.0e-6)
        # Offsets are inaudible to the local accent comparison. Padding
        # and an unvoiced vowel cannot alter the centre.
        y[:, :, 2::MEAS] += 2.3
        y[:, [2, 7], 2::MEAS] += 8.0
        y[:, :, 1] -= 1.0
        t2 = targets(x, y, n)
        np.testing.assert_allclose(t2[0, [1, 4]], t[0, [1, 4]], atol=1.0e-6)
        y[:, 1, 2 : 2 + 3 * MEAS : MEAS] -= 0.6
        t3 = targets(x, y, n)
        self.assertAlmostEqual(float((t3[0, 1, 0] - t3[0, 1, 2]) * SCALE[0]), -0.6, places=5)

    def test_objective_and_export(self):
        from beat_rank import BeatPreference, K, objective
        from export_voice import linear, validate_accent_rank

        model = BeatPreference(12, [1, 2])
        x = torch.zeros((2, 9, D))
        n = torch.tensor([4, 9])
        z = model(x, n)
        torch.testing.assert_close(z[0, :4], model(x[:1, :4], n[:1])[0])
        y = torch.zeros((2, 9, K + 1))
        y[1, [3, 6], K] = 1
        self.assertEqual(float(objective(y[:, :, :K], y, 1.0)), 0)
        loss = objective(z, y, 1.0)
        loss.backward()
        self.assertTrue(all(p.grad.isfinite().all() for p in model.parameters()))
        layers = [linear(l) for l in [*model.layers, model.output]]
        rule = {"layers": layers, "scale": [1.0] * K, "gain": [1.0] * K, "radius": 5.0}
        validate_accent_rank(rule)
        with self.assertRaises(ValueError):
            validate_accent_rank(dict(rule, radius=0))
        with self.assertRaises(ValueError):
            validate_accent_rank(dict(rule, layers=layers[:-1]))


class WindowTest(unittest.TestCase):
    def test_windows(self):
        from window_reader import CHANNELS, MEAS, STEPS, Windows

        inputs = torch.zeros((2, 5, 1 + MEAS * STEPS))
        inputs[0, 1, 2::MEAS] = 1.0
        inputs[1, 1, 2::MEAS] = 1.0
        inputs[1, 1, 0] = -1.0
        active = torch.tensor([[True, True, True, False, False]] * 2)
        net = Windows(torch.zeros(1), torch.ones(1))
        value = net(inputs, active).reshape(2, 5, 7, CHANNELS)
        self.assertGreater(value[0, 1, 3, 0].item(), 0.95)
        self.assertLess(value[1, 1, 3, 0].item(), value[0, 1, 3, 0].item())
        self.assertTrue((value[:, 0, -1, 0] > 0.65).all())
        self.assertFalse(value[:, 3:].any())
        changed = inputs.clone()
        changed[:, 3:] = 1.0
        torch.testing.assert_close(value.flatten(2), net(changed, active))
        torch.testing.assert_close(value[:, :3].flatten(2), net(inputs[:, :3], active[:, :3]))

    def test_gradient(self):
        from window_reader import MEAS, STEPS, N, WindowReader, labels

        net = WindowReader(torch.zeros(1), torch.ones(1))
        x = torch.zeros(2, 4, N + 20)
        x[:, 0, 2] = x[:, 1, 1] = x[:, 2, 3] = 1.0
        self.assertEqual(labels(x)[0, 1].tolist(), [1, 2, 3])
        y = torch.zeros((2, 4, 1 + MEAS * STEPS))
        y[:, 1, 2::MEAS] = 1.0
        y.requires_grad_(True)
        loss = net(y, x, x[:, :, :N].sum(-1))
        loss.backward()
        self.assertTrue(torch.isfinite(y.grad).all())
        self.assertGreater(y.grad[:, :, 0].abs().max().item(), 1e-7)
        self.assertFalse(y.grad[:, -1].any())


class GesturePathTest(unittest.TestCase):
    def test_matches_all_paths(self):
        from itertools import product

        from gesture_path import partition

        valid = torch.tensor([[1, 1, 1], [1, 1, 0], [1, 0, 0], [0, 0, 0]], dtype=torch.bool)
        emissions = torch.sin(torch.arange(24, dtype=torch.float64)).reshape(4, 3, 2).requires_grad_()
        edges = torch.cos(torch.arange(32, dtype=torch.float64)).reshape(4, 2, 2, 2)
        actual = partition(emissions, edges, valid)
        best = partition(emissions, edges, valid, decode=True)
        marginals = torch.autograd.grad(actual.sum(), emissions)[0]
        for b, n in enumerate([3, 2, 1, 0]):
            self.assertEqual(best[b, n:].tolist(), [-1] * (3 - n))
            if n:
                options = list(product(range(2), repeat=n))

                def value(path, b=b, n=n):
                    local = sum(emissions[b, i, c] for i, c in enumerate(path))
                    return local + sum(edges[b, j, path[j], path[j + 1]] for j in range(n - 1))

                scores = torch.stack([value(path) for path in options])
                self.assertEqual(best[b, :n].tolist(), list(options[scores.argmax()]))
                expected = scores.logsumexp(0)
            else:
                expected = emissions[b].sum() * 0.0
            torch.testing.assert_close(actual[b], expected)
            independent = torch.autograd.grad(expected, emissions)[0][b]
            torch.testing.assert_close(marginals[b], independent)
        torch.testing.assert_close(marginals.sum(-1), valid.double())

    def test_local_emphasis(self):
        from gesture_path import local

        valid = torch.tensor([[1, 1, 1, 1, 0]], dtype=torch.bool)
        strong = torch.tensor([[1, 1, 0, 1, 0]], dtype=torch.bool)
        choices = torch.zeros(1, 5, 2, 15)
        z = local(choices, strong, strong, valid, 1.0)
        for i, pitch in enumerate([1.8, 0.12, -0.44, 1.38]):
            last = i == 3
            left = pitch * (1.05 if last else 0.38)
            middle = pitch * (0.12 if last else 1.0)
            right = -1.72 if last else pitch * 0.4
            dt = 0.155 if last else -0.05 if i == 2 else 0.04
            expected = (
                0.4 * left**2
                + 0.7 * middle**2
                + 0.46 * right**2
                + 0.16 * (0.7 * (right - left)) ** 2
                + 7 * dt**2
                + 3 * (0.13 * pitch) ** 2
            )
            self.assertAlmostEqual(-float(z[0, i, 0]), expected, places=5)


class GestureCalibrationTest(unittest.TestCase):
    def test_calibration_reduces_excess_reuse(self):
        from gesture_mix import calibrate

        score = torch.tensor(
            [[[0.36, 0.0], [0.38, 0.0], [0.33, 0.0]], [[0.42, 0.0], [0.32, 0.0], [19.0, 0.0]]]
        )
        g = torch.zeros((2, 3), dtype=torch.long)
        ok = torch.tensor([[True, True, True], [True, True, False]])
        edges = torch.zeros((2, 2, 2, 2))
        targets = torch.full_like(score, 0.5)
        weights, start, end = calibrate((score, g, ok, targets, edges), (1, 2), 0.1, 0.04, 20)
        self.assertLess(end, start)
        self.assertLess(weights[0, 0].item(), 0.0)
        self.assertLess(weights.abs().max().item(), 1.0)
        a = score[ok].softmax(-1).mean(0)
        b = (score[ok] + weights).softmax(-1).mean(0)
        self.assertLess((b - 0.5).abs().sum(), (a - 0.5).abs().sum())
        score[~ok] = -1000
        targets[~ok] = 1.0
        repeat = calibrate((score, g, ok, targets, edges), (1, 2), 0.1, 0.04, 20)[0]
        torch.testing.assert_close(weights, repeat)

    def test_decode_export_and_offsets(self):
        from affinity import Preference, quantized
        from export_voice import validate_affinity
        from gesture_mix import decode

        net = Preference(12, [1, 2])
        reference, layers = quantized(net)
        rule = {
            "layers": layers,
            "center": [0.0] * 12,
            "scale": [1.0] * 12,
            "plain": False,
            "offsets": [[0.6, -0.6]] * 16,
        }
        validate_affinity(rule, 2)
        for weights in ([[0.5, 0.3]] * 15, [[0.5, 0.3, 0]] * 16, [[np.nan, 0]] * 16, [[0.2, 1.01]] * 16):
            with self.assertRaises(ValueError):
                validate_affinity(dict(rule, offsets=weights), 2)
        check = decode(rule, {"width": 12, "dilations": [1, 2]})
        x = torch.linspace(-1.0, 1.0, steps=5 * D).view(1, 5, D)
        n = torch.tensor([4])
        torch.testing.assert_close(check(x, n), reference(x, n), atol=1e-5, rtol=1e-5)


class AffinityTest(unittest.TestCase):
    def test_label_order(self):
        from affinity import MEAS, STEPS, positions

        x = np.zeros((10, D), "f")
        y = np.zeros((10, 2 + MEAS * STEPS), "f")
        x[[1, 3, 6, 8], -9] = 1.0
        x[[3, 6], -13] = 1.0
        y[[1, 3, 6], 4::MEAS] = 1.0
        # Last vowel belongs to the phrase even when unvoiced. In that
        # case the previous voiced one is an interior gesture.
        row, col, mask, g = positions(x, y, np.array([5, 5]))
        np.testing.assert_array_equal(g[mask], [0, 3, 1])
        np.testing.assert_array_equal(row[mask], [0, 0, 1])
        np.testing.assert_array_equal(col[mask], [1, 3, 1])

    def test_only_assigned_rows(self):
        from affinity import assignments, coordinates, scores

        x = torch.zeros((1, 5, D))
        y = torch.zeros((1, 5, 17))
        y[0, 1, 15:] = torch.tensor([3.0, 1.0])
        y[0, 1, 4] = 1.0
        bank = torch.zeros((16, 2, 15))
        bank[:, 1, 4] = 1.0
        center, scale = torch.zeros(12), torch.ones(12)
        z = coordinates(bank, center, scale)
        _, w, island, _ = assignments((x, y, torch.tensor([5])), z, center, scale, 0.1)
        self.assertGreater(w[0, 1, 1].item(), 0.99)
        self.assertAlmostEqual(w.sum().item(), 1.0)
        self.assertEqual(island.tolist(), [[16, 3, 16, 16, 16]])
        z = torch.cat([z, torch.zeros_like(z[:1])])
        z[3] = z[3].flip(0)
        preference = torch.zeros((1, 5, 12))
        preference[0, 1, 0] = 1.0
        score = scores(preference, z, torch.zeros((17, 2)), island)
        self.assertAlmostEqual(score[0, 1, 0].item(), 1.0 / 12**0.5)
        self.assertEqual(score[0, 1, 1].item(), 0.0)

    def test_export(self):
        from affinity import Preference, linear
        from export_voice import validate_affinity

        net = Preference(24, [1, 2, 1])
        rule = {
            "layers": [linear(m) for m in [*net.layers, net.output]],
            "plain": True,
            "scale": [1.0] * 12,
            "center": [0.0] * 12,
        }
        validate_affinity(rule)
        for field, value in [
            ("scale", [0.0] * 12),
            ("center", [np.nan] * 12),
            ("layers", rule["layers"][:-1]),
        ]:
            with self.assertRaises(ValueError):
                validate_affinity(dict(rule, **{field: value}))


class EqualizerTest(unittest.TestCase):
    def test_overlap_and_identity(self):
        from subband import HOP, Analysis, Equalizer

        bands = Analysis()
        wave = torch.sin(torch.arange(34 * HOP) * 0.091)[None] * 0.043
        profile = torch.tensor([[0.6, 0.2, 0.1, 0.1]])
        model = Equalizer()
        with torch.no_grad():
            self.assertTrue(torch.equal(bands(wave, profile, model), wave))
            model.out.bias.fill_(0.35)
            delta = 0.86 * np.tanh(0.35 / 0.86)
            changed = bands(wave, profile, model)
            torch.testing.assert_close(changed, wave * np.exp(delta), atol=3e-7, rtol=3e-6)
            self.assertTrue(torch.equal(bands(wave, profile, model, 0.0), wave))
            torch.testing.assert_close(bands(torch.zeros_like(wave), profile, model), torch.zeros_like(wave))
            with self.assertRaises(ValueError):
                bands(wave[:, :-1], profile, model)

    def test_waveform_tuning_preserves_silence_and_has_gradients(self):
        from types import SimpleNamespace

        from band_tune import export, measure_loss
        from export_voice import validate_subband
        from subband import FINE, HOP, Analysis, Equalizer, movement_loss

        args = SimpleNamespace(width=12, dilations=[1, 3], rotation=1.2)
        model = Equalizer(args.width, args.dilations, len(FINE), args.rotation)
        bank = Analysis(FINE)
        x = torch.arange(HOP * 72, dtype=torch.float)
        wave = (torch.sin(0.23 * x) + 0.18 * torch.cos(1.2 * x))[None] * 0.06
        voice = torch.tensor([[0.63, 0.1, 0.25, 0.02]])
        with torch.no_grad():
            self.assertTrue(torch.equal(bank(wave, voice, model), wave))
            model.out.bias[len(FINE) :].fill_(0.4)
            self.assertTrue(torch.equal(bank(wave * 0, voice, model), wave * 0))
            self.assertTrue(torch.equal(bank(wave, voice, model, 0.0), wave))
        out = bank(wave, voice, model)
        self.assertEqual(out.shape, wave.shape)
        self.assertGreater((out - wave).abs().mean().item(), 0.001)
        motion, colour = measure_loss(bank, wave, out)
        self.assertGreater(motion.item(), 0.0)
        same = measure_loss(bank, out, out)
        self.assertEqual(sum(same).item(), 0.0)
        (motion + colour).backward()
        self.assertTrue(model.out.bias.grad.isfinite().all())
        self.assertGreater(model.out.bias.grad[len(FINE) :].abs().max().item(), 0.0)
        data = export(model, args, FINE)
        for patch in ({"rotation": 0}, {"rotation": 2.01}, {"rotation": float("nan")}):
            with self.assertRaises(ValueError):
                validate_subband(dict(data, **patch))
        ramp = torch.linspace(-2, 0, 120)
        flat = torch.zeros(1, 120, 7)
        self.assertGreater(movement_loss(flat, ramp[None, :, None] + flat).item(), 0.001)

    def test_response_and_int8(self):
        from export_voice import linear, validate_subband
        from subband import (
            BANDS,
            CENTERS,
            HOP,
            LIMIT,
            Analysis,
            Equalizer,
            correction,
            decode,
        )

        x = torch.arange(160 * HOP, dtype=torch.float)
        wave = (torch.sin(0.134 * x) + 0.6 * torch.sin(0.081 * x) + 0.3 * torch.cos(0.58 * x))[None]
        analyzer = Analysis()
        n = torch.tensor([wave.shape[1]])
        _, p, energy, levels, _ = analyzer.measure(wave, n)
        common = p @ analyzer.cross
        left = torch.nn.functional.pad(common, (1, 0)) / (energy + 1.0e-6)
        right = torch.nn.functional.pad(common, (0, 1)) / (energy + 1.0e-6)
        gain = torch.linspace(-0.003, 0.003, BANDS).expand_as(energy)
        kernel = torch.ones((BANDS, 1, 1))
        smooth = torch.nn.functional.pad(kernel, (1, 1))
        predicted = correction(gain, levels, left, right, energy / (energy + 1.0e-6), smooth)
        fitted = 0.5 * ((p * (2 * gain @ analyzer.weights.T).exp()) @ analyzer.weights + 1.0e-6).log()
        torch.testing.assert_close(predicted - levels, fitted - levels, atol=5e-6, rtol=1.0e-5)
        net = Equalizer(12, [1, 3]).eval()
        with torch.no_grad():
            net.out.weight.fill_(0.04)
        meta = {
            "width": 12,
            "dilations": [1, 3],
            "centers": list(CENTERS),
            "limit": LIMIT,
            "layers": [linear(m) for m in [*net.blocks, net.out]],
        }
        validate_subband(meta)
        profile = torch.tensor([[0.25] * 4])
        with torch.no_grad():
            torch.testing.assert_close(
                analyzer(wave, profile, net), analyzer(wave, profile, decode(meta)), atol=0.006, rtol=0.002
            )
        for altered in ({"centers": [1]}, {"limit": 9.0}, {"layers": meta["layers"][:-1]}):
            with self.assertRaises(ValueError):
                validate_subband(dict(meta, **altered))


class GrainTest(unittest.TestCase):
    def test_power_matches_deployed_measurement(self):
        from geometry import ConditionalSpectrum
        from verify import spectrum

        # Distinct deterministic data in each label, with nonuniform scales.
        t = np.arange(64)[None]
        j = np.arange(29)[:, None]
        groups = [
            (np.sin(0.42 * (i + t) * j) + np.cos(0.07 * (j + 1) * (t + i))).astype("f") for i in range(1, 5)
        ]
        scale = np.linspace(0.3, 1.7, 64, dtype="f")
        forward, inverse = coordinates(groups, 0.35, 1.5)
        criterion = ConditionalSpectrum([g @ forward for g in groups], inverse, scale, 48, "cpu")
        for label, g in enumerate(groups):
            actual = criterion.target[label].numpy()
            db = 10 * np.log10(actual / actual.mean())
            np.testing.assert_allclose(db, spectrum(g * scale), atol=1.0e-5)
        # A reordering within a label may not change the score.
        x = torch.tensor(np.vstack([g[:12] @ forward for g in groups]), requires_grad=True)
        loss = criterion(x)
        flip = criterion(x.view(4, 12, 64).flip(1).reshape(48, 64))
        torch.testing.assert_close(loss, flip, atol=1.0e-6, rtol=1.0e-6)
        loss.backward()
        self.assertTrue(torch.isfinite(x.grad).all() and x.grad.abs().sum() > 0)
        with self.assertRaises(ValueError):
            criterion(x[:47])


if __name__ == "__main__":
    unittest.main()
