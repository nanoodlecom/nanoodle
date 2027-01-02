# Candle light for the Seeed Studio XIAO RP2040, CircuitPython 9 or newer.
# Copy this file to the CIRCUITPY drive as code.py. It needs no extra libraries.
#
# Tap the button: on or off. Hold it: dimmer, step by step, then bright again. Blow at the flame: out.

import array
import math
import random
import time

import board
import digitalio
import pwmio
import supervisor

# ---- Pins. The names are the names of the wires in netlist.txt ------------------------------------------------------
TIP = board.D5          # 1 light
MIDDLE = board.D6       # 2 lights
LOW = board.D4          # 3 lights
RING = board.D3         # 6 lights under the pool
MIC_CLK = board.D8
MIC_DATA = board.D7
BUTTON = board.D9       # pressed = low

# ---- Numbers to play with. Brightness is as the eye sees it, 0 to 1. Times are in seconds ---------------------------
PWM_HZ = 2000           # far above what an eye or a phone camera sees
GAMMA = 2.2             # the eye: half as bright needs only a fifth of the light

#               low   middle  tip
LEVEL       = (0.84, 0.82, 0.78)    # brightness of a calm flame, the rest is room for it to flare up
FOLLOW      = (0.26, 0.62, 1.30)    # how much each part moves with the flame: the tip most
LAG         = (0.00, 0.05, 0.10)    # how late each part moves: the tip last. At most 0.3
OWN         = (0.008, 0.022, 0.045)  # how much each part trembles by itself
SHIMMER     = (0.006, 0.020, 0.042)  # the fast, faint flutter of the tip

WANDER = 0.060          # slow wandering of the whole flame: how far
WANDER_TIME = 1.8       # and how slowly
DRAFT_EVERY = 4.0       # a draft comes about this often when the air is restless
DRAFT_DEPTH = (0.15, 0.68)          # how far it pushes the flame down
DRAFT_TIME = (0.05, 0.20)           # for how long
SPRING_HZ = 3.0         # how fast the flame stands up again
SPRING_DAMPING = 0.42   # below 1 it overshoots a little: 0.42 by a fifth of the dip
SHIMMER_HZ = (8.0, 12.0)

RING_LEVEL = 0.80       # glow of the wax beside the flame. Plastic that lets much light through: lower
RING_TIME = 1.1         # it follows slowly

GROW_TIME = 1.0         # from the first spark to a full flame
SNUFF_TIME = 0.35       # switched off with the button
BLOWN_TIME = 0.16       # blown out
EMBER = 0.24            # the wick glows on after a puff
EMBER_TIME = 2.2        # until it is dark

DIM_STEPS = (1.0, 0.80, 0.62, 0.46)
HOLD_TIME = 0.6         # longer than this is a hold, and then one step each time it passes again
DEBOUNCE = 0.02

# The ear. Sound levels are in steps of the 16 bit samples, 94 dB is about 1160.
SAMPLE_RATE = 24000     # not 16000: this microphone wants a clock of 1.2 MHz or more, and gets 64 times this
BLOCK = 256             # 11 thousandths of a second. The flame stands still for that time
LOW_HZ = 200            # a puff is a rumble below this
PUFF_LEVEL = 700        # how loud that rumble must be. Too hard to blow out: lower. Goes out by itself: higher
PUFF_OVER_ROOM = 8      # and how many times louder than the room
PUFF_SHARE = 0.55       # and how much of all the sound it must be: speech and claps are mostly higher
PUFF_TIME = 0.17        # and for how long: a clap or a knock on the table is over sooner
ROOM_TIME = 4.0         # how slowly the ear gets used to a noisy room
SHOW_SOUND = False      # True writes what the ear hears to the serial console, to find the right PUFF_LEVEL

# ---- Small tools -------------------------------------------------------------------------------------------------
TWO_PI = 2 * math.pi


def clamp(v, a=0.0, b=1.0):
    return a if v < a else b if v > b else v


def smooth(v):
    v = clamp(v)
    return v * v * (3 - 2 * v)


def nudge():
    """Random, mostly near 0, about 1 wide."""
    return 2 * (random.random() + random.random() + random.random()) - 3


def wander(v, size, slow, dt):
    """One step of something that drifts around 0 and is always drawn back."""
    return v - v * dt / slow + size * math.sqrt(2 * dt / slow) * nudge()


# ---- The flame -----------------------------------------------------------------------------------------------------
class Flame:
    def __init__(self):
        self.drift = 0.0          # slow wandering
        self.height = 1.0         # 1 = calm
        self.speed = 0.0
        self.push = 0.0           # a draft that presses on it now
        self.push_left = 0.0
        self.next_draft = 3.0
        self.restless = 0.7       # calm spells and restless spells take turns
        self.next_mood = 8.0
        self.phase = 0.0
        self.shimmer_hz = 10.0
        self.shimmer = 0.5
        self.past = [1.0] * 20    # the last heights, the newest first
        self.own = [0.0, 0.0, 0.0]
        self.parts = [0.0, 0.0, 0.0]

    def light(self):
        """A new flame starts small and shoots up."""
        self.height, self.speed, self.push_left = 0.55, 2.0, 0.0
        self.past = [self.height] * 20

    def step(self, dt, wind):
        self.next_mood -= dt
        if self.next_mood <= 0:
            self.restless = random.uniform(0.3, 1.0)
            self.next_mood = random.uniform(6, 18)
        self.next_draft -= dt * self.restless
        if self.next_draft <= 0:
            d = random.random()
            self.push = DRAFT_DEPTH[0] + (DRAFT_DEPTH[1] - DRAFT_DEPTH[0]) * d * d    # mostly small ones
            self.push_left = random.uniform(DRAFT_TIME[0], DRAFT_TIME[1])
            # drafts like to come in twos and threes
            self.next_draft = random.uniform(0.25, 0.7) if random.random() < 0.3 else random.uniform(0.4, 1.6) * DRAFT_EVERY
        push = self.push if self.push_left > 0 else 0.0
        self.push_left -= dt

        # the flame is a weight on a spring: pushed down it comes back, and a little too far
        self.drift = wander(self.drift, WANDER, WANDER_TIME, dt)
        w = TWO_PI * SPRING_HZ
        pull = (1 + self.drift - max(push * 1.7, wind) - self.height) * w * w
        self.speed += (pull - 2 * SPRING_DAMPING * w * self.speed) * dt
        self.height = clamp(self.height + self.speed * dt, 0.1, 1.3)

        # the flutter: its pace and its strength drift too
        self.shimmer_hz = clamp(self.shimmer_hz + 6 * nudge() * math.sqrt(dt), SHIMMER_HZ[0], SHIMMER_HZ[1])
        self.shimmer = clamp(self.shimmer + 1.2 * nudge() * math.sqrt(dt), 0.15, 1.0)
        self.phase = (self.phase + TWO_PI * self.shimmer_hz * dt) % TWO_PI

        self.past.pop()
        self.past.insert(0, self.height)
        for i in range(3):
            height = self.past[min(19, int(LAG[i] / dt + 0.5))]                          # what moves the flame climbs from below
            self.own[i] = wander(self.own[i], OWN[i], 0.35, dt)
            flutter = SHIMMER[i] * self.shimmer * math.sin(self.phase - 0.9 * i)
            self.parts[i] = clamp(LEVEL[i] * (1 + FOLLOW[i] * (height - 1) + self.own[i] + flutter), 0.1)


# ---- The ear -------------------------------------------------------------------------------------------------------
class Ear:
    def __init__(self):
        self.mic = None
        self.samples = array.array("H", [0] * BLOCK)
        self.view = memoryview(self.samples)
        k = 1 - math.exp(-TWO_PI * 1.55 * LOW_HZ / (SAMPLE_RATE / 16))               # two soft filters in a row
        self.keep = k
        self.middle = None        # where silence lies, the microphone has an offset
        self.a = self.b = 0.0
        self.room = 50.0
        self.level = self.share = 0.0
        self.puff = 0.0           # for how long it has sounded like a puff
        self.deaf = 0
        try:
            import audiobusio
            self.mic = audiobusio.PDMIn(MIC_CLK, MIC_DATA, sample_rate=SAMPLE_RATE, bit_depth=16)
        except Exception as e:    # a candle without an ear is still a candle
            print("no microphone:", e)

    def forget(self):
        self.puff = self.level = self.share = 0.0

    def listen(self, dt):
        """Hear one block. True when somebody has blown long enough."""
        if self.mic is None:
            return False
        try:
            n = self.mic.record(self.samples, BLOCK) // 16 * 16
        except Exception as e:
            print("the microphone stopped:", e)
            self.mic = None
            return False
        if n < 64:
            return False          # too few samples to say anything
        view = self.view
        sums = [sum(view[i:i + 16]) / 16 for i in range(0, n, 16)]                     # 1500 points a second
        mean = sum(sums) / len(sums)
        if max(sums) == min(sums):
            self.deaf = min(self.deaf + 1, 1000)
            if self.deaf == 200:
                print("the microphone is silent, the candle burns on without it")
            self.level = self.share = 0.0
            self.puff = 0.0
            return False
        self.deaf = 0
        if self.middle is None:
            self.middle = mean
        self.middle += (mean - self.middle) * clamp(dt / 1.5)
        middle, a, b, k, low = self.middle, self.a, self.b, self.keep, 0.0
        for s in sums:
            a += k * (s - middle - a)
            b += k * (a - b)
            low += b * b
        self.a, self.b = a, b
        every = 0.0
        for i in range(0, n, 4):
            d = view[i] - middle
            every += d * d
        low /= len(sums)
        every = every / (n // 4) + 1
        self.level = math.sqrt(low)
        self.share = clamp(low / every)
        blowing = self.level > max(PUFF_LEVEL, PUFF_OVER_ROOM * self.room) and self.share > PUFF_SHARE
        if blowing:
            self.puff += dt
        else:
            self.puff = max(0.0, self.puff - dt)            # a puff comes in gusts
            self.room += (min(self.level, 4 * self.room + 20) - self.room) * clamp(dt / ROOM_TIME)
        return self.puff >= PUFF_TIME

    def wind(self):
        """How hard the air presses on the flame, 0 to 0.8. A soft breath only makes it duck."""
        return 0.8 * clamp((self.level - 0.4 * PUFF_LEVEL) / (2.5 * PUFF_LEVEL)) if self.share > PUFF_SHARE else 0.0


# ---- The button ----------------------------------------------------------------------------------------------------
class Button:
    def __init__(self):
        self.pin = digitalio.DigitalInOut(BUTTON)
        self.pin.direction = digitalio.Direction.INPUT
        self.pin.pull = digitalio.Pull.UP
        self.down = False
        self.steady = 0.0         # for how long the pin has said something else
        self.held = 0.0
        self.steps = 0
        self.quiet = 0.0          # for how long it has been left alone

    def look(self, dt):
        """Says tap, or step again and again while it is held, or None."""
        down = not self.pin.value
        self.quiet = 0.0 if down or self.down else self.quiet + dt
        if down != self.down:
            self.steady += dt
            if self.steady < DEBOUNCE:
                return None
            self.down, self.steady = down, 0.0
            if down:
                self.held, self.steps = 0.0, 0
                return None
            return None if self.steps else "tap"
        self.steady = 0.0
        if down:
            self.held += dt
            if self.held >= HOLD_TIME * (self.steps + 1):
                self.steps += 1
                return "step"
        return None


# ---- The candle ----------------------------------------------------------------------------------------------------
lights = [pwmio.PWMOut(pin, frequency=PWM_HZ, duty_cycle=0) for pin in (LOW, MIDDLE, TIP)]
ring = pwmio.PWMOut(RING, frequency=PWM_HZ, duty_cycle=0)


def shine(light, seen):
    light.duty_cycle = int(65535 * clamp(seen) ** GAMMA + 0.5)


try:
    supervisor.runtime.rgb_status_brightness = 0      # no coloured status light beside the flame if the program ever stops
except Exception:
    pass

flame, ear, button = Flame(), Ear(), Button()
lit, grown, ember = True, 0.0, 0.0      # plugged in, it burns
shrink = SNUFF_TIME
step, dim, glow, shown = 0, 1.0, 0.0, 0.0
flame.light()
print("lit")

last = supervisor.ticks_ms()
while True:
    now = supervisor.ticks_ms()
    passed = ((now - last) & 0x1FFFFFFF) / 1000
    if passed < 0.008:                  # without a microphone nothing else slows the loop down
        time.sleep(0.01 - passed)
        continue
    last = now
    dt = min(passed, 0.05)              # the flame must not jump after a pause

    act = button.look(passed)
    if act == "tap":
        lit, shrink = not lit, SNUFF_TIME
        print("lit" if lit else "switched off")
        if lit:
            flame.light()
    elif act == "step":
        if not lit:
            lit, shrink = True, SNUFF_TIME
            flame.light()
            print("lit")
        else:
            step = (step + 1) % len(DIM_STEPS)
            print("dimmed to", DIM_STEPS[step])

    if lit:
        blown = ear.listen(passed)
        if button.quiet < 0.25:         # the click of the button is right beside the microphone
            ear.forget()
            blown = False
        if blown:
            lit, ember, shrink = False, EMBER, BLOWN_TIME
            ear.forget()
            print("blown out")
        if SHOW_SOUND:
            shown += passed
            if shown > 0.1:
                shown = 0.0
                print("rumble", int(ear.level), "room", int(ear.room), "share", round(ear.share, 2), "for", round(ear.puff, 2))

    # grow or shrink, the low part comes first and goes last
    grown = min(1.0, grown + dt / GROW_TIME) if lit else max(0.0, grown - dt / shrink)
    ember = 0.0 if lit else max(0.0, ember - EMBER * dt / EMBER_TIME)
    dim += (DIM_STEPS[step] - dim) * clamp(dt / 0.15)

    if lit or grown > 0 or ember > 0 or glow > 0.002:
        wind = ear.wind() if lit and button.quiet > 0.25 else 0.8 if shrink == BLOWN_TIME else 0.0
        flame.step(dt, wind)
        parts = [flame.parts[i] * smooth(1.6 * grown - 0.3 * i) * dim for i in range(3)]
        glow += (RING_LEVEL * sum(parts) / 3 / 0.81 - glow) * clamp(dt / (RING_TIME if lit else 0.35))
        shine(ring, glow if glow > 0.02 else 0)
        parts[0] = max(parts[0], ember * (0.9 + 0.1 * math.sin(flame.phase)) * dim)
        for i in range(3):
            shine(lights[i], parts[i])
    else:
        ring.duty_cycle = 0
        for light in lights:
            light.duty_cycle = 0
