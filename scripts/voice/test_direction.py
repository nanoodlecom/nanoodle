"""Exercise the same HNDL weights as the offline game."""

import hashlib
import json
import unittest
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import torch

from direction import BASE, Delivery, liveliness, neutral
from direction_export import install, served
from sequence_export import module_bytes


class DeliveryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root = Path(__file__).resolve().parents[2] / "vendor/face"
        text = (root / "voice.mjs").read_text()
        cls.voice = json.loads(text.split(" = ", 1)[1].strip().removesuffix(";"))
        cls.cue = cls.voice["delivery"].pop("direction")
        info = json.loads((root / "voice.json").read_text())["particlegan"]["delivery"]["direction"]
        cls.seed = info["config"]["seed"]

    def test_held_out_phrases_cannot_change_the_training_ranks(self):
        training = np.arange(16).reshape(4, 4)
        row = training[2:3]
        probe = np.concatenate([row, row * 120, -row])
        self.assertEqual(liveliness(row, training, "rank")[0], 0.5)
        self.assertEqual(liveliness(probe, training, "rank")[0], 0.5)
        np.testing.assert_array_equal(liveliness(probe, training, "rank"), [0.5, 1, 0])

    def test_only_the_delivery_input_changed(self):
        self.assertEqual(hashlib.sha256(module_bytes("voice", self.voice)).hexdigest(), BASE)
        net = Delivery(self.voice, SimpleNamespace(seed=self.seed))
        z, c = served(self.voice)
        with torch.no_grad():
            expected = net(z, neutral(c))
            install(net, self.cue)
            self.assertTrue(torch.equal(net(z, neutral(c)), expected))
            pairs = net(z, c).view(4, 2, -1, 20)
            self.assertTrue((pairs[:, 0] != pairs[:, 1]).any(-1).all())
            # Reversing the label reverses each pair without changing z.
            flipped = c.clone()
            flipped[:, [5, 6]] = c[:, [6, 5]]
            self.assertTrue(torch.equal(net(z, flipped).view_as(pairs), pairs.flip(1)))

    def test_only_the_conditioner_and_latent_receive_gradients(self):
        net = Delivery(self.voice, SimpleNamespace(seed=self.seed))
        install(net, self.cue)
        z, c = served(self.voice)
        z = z.requires_grad_()
        net(z, c).square().mean().backward()
        for p in [z, *net.learned().values()]:
            self.assertTrue(torch.isfinite(p.grad).all() and p.grad.abs().sum() > 0)
        self.assertTrue(all(p.grad is None for p in net.parameters() if not p.requires_grad))

    def test_invalid_layer_is_rejected(self):
        net = Delivery(self.voice, SimpleNamespace(seed=self.seed))
        with self.assertRaisesRegex(ValueError, "weights for gate"):
            install(net, {**self.cue, "gate": [1, "AA=="]})
        with self.assertRaisesRegex(ValueError, "delivery input"):
            install(net, {**self.cue, "labels": list(reversed(self.cue["labels"]))})


if __name__ == "__main__":
    unittest.main()
