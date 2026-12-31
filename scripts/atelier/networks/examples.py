"""Original MIT game response profiles. Each latent family has three related styles."""

import numpy as np


def collision(z):
    # Each row describes a material, across normalized approach speeds.
    # A damped contact loses more energy at high speed. A softer surface
    # deforms for longer, with less rebound. All deformation is visual.
    compliance, tack, loss, finish, grain, stretch, soften, relax = z
    speed = np.linspace(0, 1, 4)
    ends = np.array([0.0, 1.0])
    result = []
    # rubber, stone, gel: damping ratio, friction, compression, duration
    for ratio, mu, squash, seconds in [(.044, .52, .27, .16), (.22, .29, .055, .08), (.47, .73, .40, .32)]:
        damping = ratio * (1 + .33 * loss + .16 * compliance + .09 * grain)
        damping = np.clip(damping + (.023 + ratio * .17) * (1 + .65 * soften) * speed**1.4, .018, .86)
        rebound = np.exp(-np.pi * damping / np.sqrt(1 - damping**2))
        friction = mu * (1 + .31 * tack + .09 * grain - .09 * finish) * (1 - (.18 + .13 * relax) * ends)
        deform = squash * (1 + .22 * compliance + .13 * stretch - .06 * finish)
        deform = deform * (.13 + .87 * speed ** (.66 + .25 * soften))
        duration = seconds * (1 + .22 * compliance - .11 * grain + .17 * relax) * (1 - (.13 + .1 * finish) * ends)
        result.extend((rebound, friction, deform, duration))
    return np.concatenate(result, axis=1)


def effects(z):
    # One short-lived group of particles with a shared launch and decay.
    # Count, cone half-angle (rad), speed, speed spread, gravity, wind,
    # lifetime, life spread, size, emission window, tilt, secondary lobe.
    pressure, grit, wind, mist, heat, twist, trail, size = z
    result = []
    # sparks, dust, bloom
    for count, cone, speed, gravity, life, radius, delay, split in [
        (24, 1.05, 230, 350, .39, 2.3, .048, .15),
        (15, 1.48, 68, -38, .68, 5.8, .115, .06),
        (31, 2.74, 112, 56, .58, 3.8, .17, .39),
    ]:
        n = count * (1 + .23 * grit + .13 * pressure - .18 * size)
        spread = cone * (1 + .23 * mist - .14 * pressure + .06 * twist)
        push = speed * (1 + .29 * pressure - .18 * mist + .08 * heat)
        speed_spread = .37 + .16 * grit + .12 * mist - .04 * pressure
        pull = gravity * (1 + .27 * size - .26 * heat - .14 * mist)
        drift = speed * (.51 * wind + .18 * twist)
        hang = life * (1 + .21 * heat + .14 * mist + .10 * trail - .13 * pressure)
        scatter = .29 + .12 * grit + .1 * trail
        width = radius * (1 + .25 * size - .17 * grit + .13 * heat)
        window = delay * (1 + .45 * trail + .23 * mist)
        tilt = .28 * twist + .11 * wind
        lobe = split * (1 + .48 * twist + .24 * trail - .11 * grit)
        result.extend((n, spread, push, speed_spread, pull, drift, hang, scatter, width, window, tilt, lobe))
    return np.concatenate(result, axis=1)


def steering(z):
    # One periodic locomotion cycle, sampled at eight equally spaced times.
    # The approach, circling and retreat share an actor's gait. A quicker
    # turn can lead the target further. A meandering path travels slower.
    pace, focus, heft, sway, phase, step, pitch, lead = z
    t = np.arange(8) * np.pi / 4 + np.pi * phase
    result = []
    # seek, orbit, evade: frequency, cruise fraction, look-ahead seconds,
    # turn rate per second, lateral deflection in radians
    for hz, speed, ahead, rate, bend in [
        (.86, .84, .18, 6.5, .31), (.64, .74, .08, 7.5, .25), (1.56, .94, .26, 10, .55)
    ]:
        frequency = hz * (1 + .31 * pace + .16 * pitch - .1 * heft)
        cruise = speed * (1 + .09 * pace - .08 * sway + .06 * focus)
        turn = rate * (1 - .3 * heft + .21 * focus + .11 * step)
        prediction = ahead * (1 + .26 * focus - .22 * heft + .36 * lead)
        arc = bend * (1 + .53 * sway - .24 * focus)
        weave = arc * (np.sin(t) + (.28 + .21 * step) * np.sin(2 * t + np.pi * pitch))
        result.extend((frequency, cruise, prediction, turn, weave))
    return np.concatenate(result, axis=1)


DOMAINS = {"collision": collision, "effects": effects, "steering": steering}


def dataset(kind):
    # Separate streams keep the holdout fixed when training size changes.
    def draw(seed, count):
        rng = np.random.default_rng(seed)
        z = rng.uniform(-1, 1, (8, count, 1))
        return DOMAINS[kind](z).astype("<f")

    return draw(0, 16384), draw(1, 4096)
