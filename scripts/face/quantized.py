"""Fold batch normalization and quantize temporal networks for the JS decoder."""

import base64

import numpy as np
import torch
from torch import nn


def encode(net):
    layers, rounded = [], []
    for i in range(0, len(net), 4):
        layer = net[i]
        if i + 1 < len(net):
            layer = torch.nn.utils.fusion.fuse_conv_bn_eval(layer, net[i + 1])
        w = layer.weight.detach().numpy()
        scale = np.maximum(np.abs(w).max((1, 2)) / 127, 1e-10)
        q = np.round(w / scale[:, None, None]).astype("i1")
        layers.append(
            [
                layer.kernel_size[0],
                layer.dilation[0],
                scale.tolist(),
                layer.bias.detach().tolist(),
                base64.b64encode(q.transpose(0, 2, 1).copy().tobytes()).decode(),
            ]
        )
        layer.weight.data.copy_(torch.from_numpy(q * scale[:, None, None]))
        rounded.append(layer)
        if i + 1 < len(net):
            rounded.append(nn.ReLU())
    return nn.Sequential(*rounded).eval(), layers
