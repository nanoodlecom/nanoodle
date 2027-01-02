// Factory-assembled board; the pre-pinned XIAO plugs into two sockets, so assembly needs no soldering.
// Each LED has a 200 ohm resistor for about 10 mA. Four N-MOSFETs provide three independent
// flame channels and one glow-ring channel. The exported firmware supplies different flicker
// patterns, slow ring breathing, tap/hold button handling, and PDM microphone blow detection.
const free = (...pins) => Object.fromEntries(pins.map((p) => [p, { doNotConnect: true }]))

// Arduino firmware for the plugged-in Seeed XIAO RP2040 (Mbed core, PDM library).
// D0/D1/D2 drive tip/middle/low, D3 drives the ring, D6/D7 are microphone CLK/DATA,
// and D10 reads the active-low button. Upload this source after plugging in U1.
export const firmware = String.raw`
#include <Arduino.h>
#include <PDM.h>

constexpr uint8_t FLAME_PIN[3] = { D0, D1, D2 };
constexpr uint8_t RING_PIN = D3;
constexpr uint8_t BUTTON_PIN = D10;
constexpr size_t AUDIO_WORDS = 256;

volatile int16_t audioData[AUDIO_WORDS];
volatile size_t audioCount = 0;
volatile bool audioReady = false;

bool candleOn = true;
float dimLevel = 1.0f;
float dimDirection = -1.0f;
bool held = false;
bool buttonWasDown = false;
uint32_t buttonChangedAt = 0;
uint32_t buttonPressedAt = 0;

uint32_t randomState = 0x6d2b79f5UL;
uint32_t nextRandom() {
  randomState ^= randomState << 13;
  randomState ^= randomState >> 17;
  randomState ^= randomState << 5;
  return randomState;
}

float flameLevel[3] = { 0.65f, 0.65f, 0.65f };
float flameTarget[3] = { 0.8f, 0.8f, 0.8f };
uint32_t nextFlameChange[3] = { 0, 0, 0 };
const uint32_t flamePeriod[3] = { 31, 47, 73 };
const float flameResponse[3] = { 0.42f, 0.28f, 0.18f };

void microphoneReceive() {
  const int bytes = PDM.available();
  if (bytes <= 0) return;
  int16_t incoming[AUDIO_WORDS];
  int words = PDM.read(incoming, sizeof(incoming)) / 2;
  if (words <= 0) return;
  if (words > AUDIO_WORDS) words = AUDIO_WORDS;
  noInterrupts();
  for (int i = 0; i < words; ++i) audioData[i] = incoming[i];
  audioCount = words;
  audioReady = true;
  interrupts();
}

void writeLights(uint32_t now) {
  if (!candleOn) {
    for (uint8_t pin : FLAME_PIN) analogWrite(pin, 0);
    analogWrite(RING_PIN, 0);
    return;
  }

  for (uint8_t i = 0; i < 3; ++i) {
    if ((int32_t)(now - nextFlameChange[i]) >= 0) {
      // Unequal update rates, depths and smoothing make the groups independent.
      flameTarget[i] = 0.48f + (nextRandom() % 520) / 1000.0f;
      if ((nextRandom() % (i == 0 ? 19 : 31)) == 0) {
        flameTarget[i] *= 0.35f; // an occasional short, natural dip
      }
      nextFlameChange[i] = now + flamePeriod[i] + nextRandom() % 23;
    }
    flameLevel[i] += (flameTarget[i] - flameLevel[i]) * flameResponse[i];
    const float pwm = constrain(flameLevel[i] * dimLevel, 0.0f, 1.0f);
    analogWrite(FLAME_PIN[i], (int)(255.0f * pwm + 0.5f));
  }

  // A slow 5.6-second breathing cycle, deliberately unlike the flame flicker.
  const float phase = (now % 5600UL) * (2.0f * PI / 5600.0f);
  const float ring = 0.28f + 0.72f * (0.5f + 0.5f * sinf(phase - PI / 2.0f));
  analogWrite(RING_PIN, (int)(255.0f * ring * dimLevel + 0.5f));
}

void serviceButton(uint32_t now) {
  const bool down = digitalRead(BUTTON_PIN) == LOW;
  if (down != buttonWasDown && now - buttonChangedAt >= 25) {
    buttonWasDown = down;
    buttonChangedAt = now;
    if (down) {
      buttonPressedAt = now;
      held = false;
    } else if (!held) {
      candleOn = !candleOn; // a short tap toggles the candle
    }
  }

  if (down && buttonWasDown) {
    const uint32_t duration = now - buttonPressedAt;
    if (duration >= 450) {
      held = true;
      candleOn = true;
      dimLevel += dimDirection * 0.0035f;
      if (dimLevel <= 0.08f) {
        dimLevel = 0.08f;
        dimDirection = 1.0f;
      } else if (dimLevel >= 1.0f) {
        dimLevel = 1.0f;
        dimDirection = -1.0f;
      }
    }
  }
}

void serviceMicrophone() {
  if (!audioReady) return;
  int16_t samples[AUDIO_WORDS];
  noInterrupts();
  const size_t count = audioCount;
  for (size_t i = 0; i < count; ++i) samples[i] = audioData[i];
  audioReady = false;
  interrupts();
  if (count == 0) return;

  double energy = 0.0;
  for (size_t i = 0; i < count; ++i) {
    const float sample = samples[i];
    energy += sample * sample;
  }
  const float rms = sqrtf((float)(energy / count));
  static float roomNoise = 150.0f;
  static uint8_t loudWindows = 0;
  static uint32_t lastBlow = 0;
  const uint32_t now = millis();

  // Adapt slowly to room noise, but not to the loud broadband burst of a blow.
  if (rms < roomNoise * 1.8f) roomNoise = 0.995f * roomNoise + 0.005f * rms;
  const bool blowing = rms > 1800.0f && rms > roomNoise * 3.0f + 250.0f;
  loudWindows = blowing ? min<uint8_t>(loudWindows + 1, 8) : 0;
  if (candleOn && loudWindows >= 2 && now - lastBlow > 1200) {
    candleOn = false;
    loudWindows = 0;
    lastBlow = now;
  }
}

void setup() {
  for (uint8_t pin : FLAME_PIN) {
    pinMode(pin, OUTPUT);
    analogWrite(pin, 0);
  }
  pinMode(RING_PIN, OUTPUT);
  analogWrite(RING_PIN, 0);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  randomState ^= micros();

  PDM.setBufferSize(sizeof(int16_t) * AUDIO_WORDS);
  PDM.onReceive(microphoneReceive);
  PDM.setPins(D7, D6); // microphone DATA, then CLK
  if (!PDM.begin(1, 16000)) {
    // Keep the light and button usable even if microphone initialization fails.
    candleOn = true;
  }
  PDM.setGain(40);
}

void loop() {
  const uint32_t now = millis();
  serviceButton(now);
  serviceMicrophone();
  writeLights(now);
  delay(4);
}
`;

export const plugIn = [
  {
    ref: "U1",
    what: "Seeed Studio XIAO RP2040, pins already soldered",
    mfr: "102010630",
    tall: 15.5,
    plugsInto: ["J1", "J2"],
  },
]

const groups = [
  {
    net: "FLAME_TIP",
    gate: "J1.D0",
    q: "Q1",
    pull: "R13",
    qX: 5,
    schY: 14,
    leds: [
      { led: "D1", r: "R1", x: -25, y: 42, rx: -15, ry: 42, sx: -2 },
    ],
  },
  {
    net: "FLAME_MIDDLE",
    gate: "J1.D1",
    q: "Q2",
    pull: "R14",
    qX: 17,
    schY: 10,
    leds: [
      { led: "D2", r: "R2", x: -29, y: 34, rx: -37, ry: 34, sx: -4 },
      { led: "D3", r: "R3", x: -21, y: 34, rx: -13, ry: 34, sx: 1 },
    ],
  },
  {
    net: "FLAME_LOW",
    gate: "J1.D2",
    q: "Q3",
    pull: "R15",
    qX: 29,
    schY: 6,
    leds: [
      { led: "D4", r: "R4", x: -31, y: 26, rx: -39, ry: 26, sx: -6 },
      { led: "D5", r: "R5", x: -25, y: 26, rx: -32, ry: 18.5, sx: -1 },
      { led: "D6", r: "R6", x: -19, y: 26, rx: -11, ry: 26, sx: 4 },
    ],
  },
  {
    net: "GLOW_RING",
    gate: "J1.D3",
    q: "Q4",
    pull: "R16",
    qX: 41,
    schY: 0,
    leds: [
      { led: "D7", r: "R7", x: -22, y: 17, rx: -16, ry: 18, sx: -9 },
      { led: "D8", r: "R8", x: -10.7, y: 10.5, rx: -4, ry: 17.5, sx: -5 },
      { led: "D9", r: "R9", x: -10.7, y: -2.5, rx: 2, ry: -4, sx: -1 },
      { led: "D10", r: "R10", x: -22, y: -9, rx: -22, ry: -15, sx: 3 },
      { led: "D11", r: "R11", x: -33.3, y: -2.5, rx: -40, ry: -4, sx: 7 },
      { led: "D12", r: "R12", x: -33.3, y: 10.5, rx: -40, ry: 16.5, sx: 11 },
    ],
  },
]

export default () => (
  <board width="105mm" height="115mm" borderRadius="5mm" thickness="1.6mm" solderMaskColor="green"
    minTraceWidth="0.2mm" nominalTraceWidth="0.25mm" minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm"
    minTraceToPadEdgeClearance="0.15mm" minViaEdgeToPadEdgeClearance="0.15mm">
    <net name="V5" isPowerNet nominalTraceWidth="0.5mm" />
    <net name="V3V3" isPowerNet nominalTraceWidth="0.25mm" />
    <net name="GND" isGroundNet nominalTraceWidth="0.5mm" />

    <pinheader name="J1" pinCount={7} gender="female" footprint="pinrow7_female"
      supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["D0", "D1", "D2", "D3", "D4", "D5", "D6"]}
      pinAttributes={free("D4", "D5")}
      pcbX={17.38} pcbY={38} pcbRotation={-90} schX={-15} schY={9} />
    <pinheader name="J2" pinCount={7} gender="female" footprint="pinrow7_female"
      supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["V5", "GND", "V3V3", "D10", "D9", "D8", "D7"]}
      pinAttributes={free("D9", "D8")}
      pcbX={32.62} pcbY={38} pcbRotation={-90} schX={-15} schY={3} />
    <trace from="J2.V5" to="net.V5" />
    <trace from="J2.GND" to="net.GND" />
    <trace from="J2.V3V3" to="net.V3V3" />

    {groups.flatMap((g) => g.leds.map((p) => (
      <resistor name={p.r} resistance="200" footprint="0805"
        pcbX={p.rx} pcbY={p.ry} pcbRotation={90}
        schX={p.sx} schY={g.schY + 2.5} schRotation={-90}
        connections={{ pin1: "net.V5", pin2: `${p.led}.anode` }} />
    )))}

    {groups.flatMap((g) => g.leds.map((p) => (
      <led name={p.led} color="warm white" footprint="jlcpcb:C7371920"
        supplierPartNumbers={{ jlcpcb: ["C7371920"] }}
        pinLabels={{ pin1: "anode", pin2: "cathode" }}
        pcbX={p.x} pcbY={p.y} pcbRotation={0}
        schX={p.sx} schY={g.schY} schRotation={-90}
        connections={{ cathode: `net.${g.net}` }} />
    )))}

    {groups.map((g) => (
      <mosfet name={g.q} channelType="n" mosfetMode="enhancement" footprint="sot23"
        supplierPartNumbers={{ jlcpcb: ["C20917"] }}
        pinLabels={{ pin1: "gate", pin2: "source", pin3: "drain" }}
        pcbX={g.qX} pcbY={25} pcbRotation={0}
        schX={18} schY={g.schY - 1}
        connections={{ gate: g.gate, source: "net.GND", drain: `net.${g.net}` }} />
    ))}

    {groups.map((g) => (
      <resistor name={g.pull} resistance="100k" footprint="0603"
        pcbX={g.qX} pcbY={19} pcbRotation={0}
        schX={14} schY={g.schY - 2} schRotation={-90}
        connections={{ pin1: `${g.q}.gate`, pin2: "net.GND" }} />
    ))}

    <chip name="U2" footprint="jlcpcb:C2969844" supplierPartNumbers={{ jlcpcb: ["C2969844"] }}
      pinLabels={{ pin1: "VDD", pin2: "LR", pin3: "CLK", pin4: "DOUT", pin5: "G_A", pin6: "G_B", pin7: "G_C", pin8: "G_D" }}
      schPinArrangement={{
        leftSide: { direction: "top-to-bottom", pins: ["VDD", "CLK", "DOUT"] },
        rightSide: { direction: "top-to-bottom", pins: ["LR", "G_A", "G_B", "G_C", "G_D"] },
      }}
      pcbX={-32} pcbY={-27} pcbRotation={-90} schX={-5} schY={-8}
      connections={{
        VDD: "net.V3V3",
        LR: "net.GND",
        CLK: "J1.D6",
        DOUT: "J2.D7",
        G_A: "net.GND",
        G_B: "net.GND",
        G_C: "net.GND",
        G_D: "net.GND",
      }} />
    <capacitor name="C1" capacitance="100nF" footprint="0603"
      pcbX={-24} pcbY={-27} pcbRotation={0} schX={1} schY={-8} schRotation={-90}
      connections={{ pin1: "net.V3V3", pin2: "net.GND" }} />

    <pushbutton name="SW1" footprint="jlcpcb:C318884" supplierPartNumbers={{ jlcpcb: ["C318884"] }}
      pinLabels={{ pin1: "A1", pin2: "A2", pin3: "B1", pin4: "B2" }}
      internallyConnectedPins={[["A1", "A2"], ["B1", "B2"]]}
      pcbX={-20} pcbY={-39} pcbRotation={0} schX={-13} schY={-5}
      connections={{ A1: "J2.D10", B1: "net.GND" }} />

    <silkscreentext text="FLAME: TIP / MIDDLE / LOW" pcbX={-24} pcbY={47} fontSize="1.4mm" />
    <silkscreentext text="GLOW RING" pcbX={-22} pcbY={7} fontSize="1.4mm" />
    <silkscreentext text="BLOW" pcbX={-32} pcbY={-21} fontSize="1.4mm" />
    <silkscreentext text="TAP ON/OFF - HOLD DIM" pcbX={-17} pcbY={-45} fontSize="1.4mm" />
    <silkscreentext text="USB-C 5V" pcbX={25} pcbY={48} fontSize="1.4mm" />

    <hole name="H1" diameter="3.2mm" pcbX={39} pcbY={-44} />
    <hole name="H2" diameter="3.2mm" pcbX={-39} pcbY={-44} />
    <copperpour layer="bottom" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" />
  </board>
)