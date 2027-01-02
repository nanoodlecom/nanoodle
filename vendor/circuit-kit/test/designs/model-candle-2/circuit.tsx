// Pillar candle light: 3-group flickering flame, 6-LED glow ring, PDM microphone blow sensor,
// push button (tap on/off, hold to dim), and plug-in Seeed Studio XIAO RP2040 with pre-soldered pins.
const free = (...pins) => Object.fromEntries(pins.map((p) => [p, { doNotConnect: true }]))

export const plugIn = [
  {
    ref: "U1",
    what: "Seeed Studio XIAO RP2040, pins already soldered",
    mfr: "102010630",
    tall: 15.5,
    plugsInto: ["J1", "J2"],
  },
]

const flameRingLeds = [
  // Flame tip (1 LED)
  { n: 1, group: "FLAME_TIP", x: 0, y: 31, rx: -4.5, ry: 31 },
  // Flame middle (2 LEDs)
  { n: 2, group: "FLAME_MID", x: -4, y: 25, rx: -8.5, ry: 25 },
  { n: 3, group: "FLAME_MID", x: 4, y: 25, rx: 8.5, ry: 25 },
  // Flame low (3 LEDs)
  { n: 4, group: "FLAME_LOW", x: -7, y: 19, rx: -11.5, ry: 19 },
  { n: 5, group: "FLAME_LOW", x: 0, y: 19, rx: 0, ry: 15 },
  { n: 6, group: "FLAME_LOW", x: 7, y: 19, rx: 11.5, ry: 19 },
  // Glow ring (6 LEDs, centered at (0, 3), radius 10 mm)
  { n: 7, group: "GLOW_RING", x: 10, y: 3, rx: 14.5, ry: 3 },
  { n: 8, group: "GLOW_RING", x: 5, y: 11.6, rx: 9.5, ry: 11.6 },
  { n: 9, group: "GLOW_RING", x: -5, y: 11.6, rx: -9.5, ry: 11.6 },
  { n: 10, group: "GLOW_RING", x: -10, y: 3, rx: -14.5, ry: 3 },
  { n: 11, group: "GLOW_RING", x: -5, y: -5.6, rx: -9.5, ry: -5.0 },
  { n: 12, group: "GLOW_RING", x: 5, y: -5.6, rx: 9.5, ry: -5.6 },
]

const mosfets = [
  { n: 1, netName: "FLAME_TIP", gate: "J1.D0", x: -16, y: -5, rx: -16, ry: -9 },
  { n: 2, netName: "FLAME_MID", gate: "J1.D1", x: -16, y: -15, rx: -16, ry: -19 },
  { n: 3, netName: "FLAME_LOW", gate: "J1.D2", x: -16, y: -25, rx: -16, ry: -29 },
  { n: 4, netName: "GLOW_RING", gate: "J1.D3", x: -10, y: -8, rx: -10, ry: -11.5 },
]

export default () => (
  <board
    width="46mm"
    height="72mm"
    borderRadius="5mm"
    thickness="1.6mm"
    solderMaskColor="green"
    minTraceWidth="0.25mm"
    nominalTraceWidth="0.25mm"
    minViaHoleDiameter="0.3mm"
    minViaPadDiameter="0.6mm"
    minTraceToPadEdgeClearance="0.15mm"
    minViaEdgeToPadEdgeClearance="0.15mm"
  >
    <net name="V5" isPowerNet nominalTraceWidth="0.5mm" />
    <net name="V3V3" isPowerNet nominalTraceWidth="0.4mm" />
    <net name="GND" isGroundNet nominalTraceWidth="0.5mm" />

    {/* XIAO RP2040 sockets, rotated 180 deg so USB-C faces the bottom edge */}
    <pinheader
      name="J2"
      pinCount={7}
      gender="female"
      footprint="pinrow7_female"
      supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["V5", "GND", "V3V3", "D10", "D9", "D8", "D7"]}
      pinAttributes={free("D10", "D9", "D8", "D7")}
      pcbX={-9.62}
      pcbY={-23}
      pcbRotation={90}
      schX={-10}
      schY={-3}
    />
    <pinheader
      name="J1"
      pinCount={7}
      gender="female"
      footprint="pinrow7_female"
      supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["D0", "D1", "D2", "D3", "D4", "D5", "D6"]}
      pcbX={5.62}
      pcbY={-23}
      pcbRotation={90}
      schX={-10}
      schY={2}
    />
    <trace from="J2.V5" to="net.V5" />
    <trace from="J2.GND" to="net.GND" />
    <trace from="J2.V3V3" to="net.V3V3" />

    {/* 12 warm white LEDs with individual 180 ohm current-limiting resistors */}
    {flameRingLeds.map((l) => (
      <resistor
        key={`R${l.n}`}
        name={`R${l.n}`}
        resistance="180"
        footprint="0603"
        pcbX={l.rx}
        pcbY={l.ry}
        schX={-2 + ((l.n - 1) % 6) * 2.5}
        schY={l.n <= 6 ? 6 : 1}
        schRotation={-90}
        connections={{ pin1: "net.V5", pin2: `D${l.n}.anode` }}
      />
    ))}
    {flameRingLeds.map((l) => (
      <led
        key={`D${l.n}`}
        name={`D${l.n}`}
        color="white"
        footprint="led0805"
        supplierPartNumbers={{ jlcpcb: ["C965820"] }}
        pinLabels={{ pin1: "cathode", pin2: "anode" }}
        pcbX={l.x}
        pcbY={l.y}
        schX={-2 + ((l.n - 1) % 6) * 2.5}
        schY={l.n <= 6 ? 3.5 : -1.5}
        schRotation={-90}
        connections={{ cathode: `net.${l.group}` }}
      />
    ))}

    {/* 4 N-MOSFET low-side switches with 100k gate pull-downs */}
    {mosfets.map((m) => (
      <mosfet
        key={`Q${m.n}`}
        name={`Q${m.n}`}
        channelType="n"
        mosfetMode="enhancement"
        footprint="sot23"
        supplierPartNumbers={{ jlcpcb: ["C20917"] }}
        pinLabels={{ pin1: "gate", pin2: "source", pin3: "drain" }}
        pcbX={m.x}
        pcbY={m.y}
        schX={-2 + (m.n - 1) * 3.5}
        schY={-5}
        connections={{ gate: m.gate, source: "net.GND", drain: `net.${m.netName}` }}
      />
    ))}
    {mosfets.map((m) => (
      <resistor
        key={`R${12 + m.n}`}
        name={`R${12 + m.n}`}
        resistance="100k"
        footprint="0603"
        pcbX={m.rx}
        pcbY={m.ry}
        schX={-3.5 + (m.n - 1) * 3.5}
        schY={-7}
        schRotation={-90}
        connections={{ pin1: `Q${m.n}.gate`, pin2: "net.GND" }}
      />
    ))}

    {/* PDM microphone (blow sensor) on right side */}
    <chip
      name="U2"
      footprint="jlcpcb:C2969844"
      supplierPartNumbers={{ jlcpcb: ["C2969844"] }}
      pinLabels={{
        pin1: "VDD",
        pin2: "LR",
        pin3: "CLK",
        pin4: "DOUT",
        pin5: "G_A",
        pin6: "G_B",
        pin7: "G_C",
        pin8: "G_D",
      }}
      schPinArrangement={{
        leftSide: { direction: "top-to-bottom", pins: ["VDD", "CLK", "DOUT"] },
        rightSide: { direction: "top-to-bottom", pins: ["LR", "G_A", "G_B", "G_C", "G_D"] },
      }}
      pcbX={17}
      pcbY={-10}
      pcbRotation={180}
      schX={17}
      schY={2}
      connections={{
        VDD: "net.V3V3",
        CLK: "J1.D4",
        DOUT: "J1.D5",
        LR: "net.GND",
        G_A: "net.GND",
        G_B: "net.GND",
        G_C: "net.GND",
        G_D: "net.GND",
      }}
    />
    <capacitor
      name="C1"
      capacitance="100nF"
      footprint="0603"
      pcbX={17}
      pcbY={-5.5}
      schX={14}
      schY={3.5}
      schRotation={-90}
      connections={{ pin1: "net.V3V3", pin2: "net.GND" }}
    />

    {/* Push button on right side below the blow sensor */}
    <pushbutton
      name="SW1"
      footprint="jlcpcb:C318884"
      supplierPartNumbers={{ jlcpcb: ["C318884"] }}
      pinLabels={{ pin1: "A1", pin2: "A2", pin3: "B1", pin4: "B2" }}
      internallyConnectedPins={[["A1", "A2"], ["B1", "B2"]]}
      pcbX={16}
      pcbY={-22}
      schX={17}
      schY={-4}
      connections={{ A1: "J1.D6", B1: "net.GND" }}
    />

    <silkscreentext text="FLAME" pcbX={0} pcbY={34.2} fontSize="1.3mm" />
    <silkscreentext text="MIC" pcbX={17} pcbY={-2.5} fontSize="1.2mm" />
    <silkscreentext text="BTN" pcbX={16} pcbY={-27.5} fontSize="1.2mm" />
    <silkscreentext text="USB-C" pcbX={-2} pcbY={-34.2} fontSize="1.2mm" />

    <hole name="H1" diameter="3.2mm" pcbX={-17} pcbY={30} />
    <hole name="H2" diameter="3.2mm" pcbX={17} pcbY={30} />

    <copperpour layer="bottom" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" />
  </board>
)