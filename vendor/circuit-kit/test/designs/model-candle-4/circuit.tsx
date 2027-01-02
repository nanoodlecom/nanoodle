// Pillar candle light: 3 flame groups + 6-LED glow ring + PDM mic blow sensor + push button + plug-in XIAO RP2040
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

const flameLow = [
  { n: 4, x: -7, y: -10 },
  { n: 5, x: 0, y: -10 },
  { n: 6, x: 7, y: -10 },
]

const glowRing = [
  { n: 7, x: -20, y: 11, rx: -16, ry: 9 },
  { n: 8, x: -22, y: -6, rx: -18, ry: -5 },
  { n: 9, x: -11, y: -20, rx: -9, ry: -16 },
  { n: 10, x: 11, y: -20, rx: 9, ry: -16 },
  { n: 11, x: 22, y: -6, rx: 18, ry: -5 },
  { n: 12, x: 20, y: 11, rx: 16, ry: 9 },
]

export default () => (
  <board
    width="64mm"
    height="64mm"
    borderRadius="32mm"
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

    {/* XIAO RP2040 sockets at top edge so USB-C cable plugs in easily */}
    <pinheader
      name="J1"
      pinCount={7}
      gender="female"
      footprint="pinrow7_female"
      supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["D0", "D1", "D2", "D3", "D4", "D5", "D6"]}
      pinAttributes={free("D5", "D6")}
      pcbX={-7.62}
      pcbY={18}
      pcbRotation={-90}
      schX={-10}
      schY={2}
    />
    <pinheader
      name="J2"
      pinCount={7}
      gender="female"
      footprint="pinrow7_female"
      supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["V5", "GND", "V3V3", "D10", "D9", "D8", "D7"]}
      pinAttributes={free("D10", "D9")}
      pcbX={7.62}
      pcbY={18}
      pcbRotation={-90}
      schX={-10}
      schY={-3}
    />
    <trace from="J2.V5" to="net.V5" />
    <trace from="J2.V3V3" to="net.V3V3" />
    <trace from="J2.GND" to="net.GND" />

    {/* Flame tip group: 1 warm LED */}
    <resistor
      name="R1"
      resistance="180"
      footprint="0805"
      pcbX={0}
      pcbY={-1.5}
      schX={0}
      schY={6}
      schRotation={-90}
      connections={{ pin1: "net.V5", pin2: "D1.anode" }}
    />
    <led
      name="D1"
      color="yellow"
      footprint="jlcpcb:C7371920"
      supplierPartNumbers={{ jlcpcb: ["C7371920"] }}
      pinLabels={{ pin1: "anode", pin2: "cathode" }}
      pcbX={0}
      pcbY={3}
      schX={0}
      schY={3.5}
      schRotation={-90}
      connections={{ cathode: "net.FLAME_TIP" }}
    />

    {/* Flame middle group: 2 warm LEDs */}
    {[-4.5, 4.5].map((x, i) => {
      const n = 2 + i
      return (
        <resistor
          key={`R${n}`}
          name={`R${n}`}
          resistance="180"
          footprint="0805"
          pcbX={x}
          pcbY={-6}
          schX={3 + 2 * i}
          schY={6}
          schRotation={-90}
          connections={{ pin1: "net.V5", pin2: `D${n}.anode` }}
        />
      )
    })}
    {[-4.5, 4.5].map((x, i) => {
      const n = 2 + i
      return (
        <led
          key={`D${n}`}
          name={`D${n}`}
          color="yellow"
          footprint="jlcpcb:C7371920"
          supplierPartNumbers={{ jlcpcb: ["C7371920"] }}
          pinLabels={{ pin1: "anode", pin2: "cathode" }}
          pcbX={x}
          pcbY={-2}
          schX={3 + 2 * i}
          schY={3.5}
          schRotation={-90}
          connections={{ cathode: "net.FLAME_MID" }}
        />
      )
    })}

    {/* Flame low group: 3 warm LEDs */}
    {flameLow.map(({ n, x, y }, i) => (
      <resistor
        key={`R${n}`}
        name={`R${n}`}
        resistance="180"
        footprint="0805"
        pcbX={x}
        pcbY={y - 4}
        schX={8 + 2 * i}
        schY={6}
        schRotation={-90}
        connections={{ pin1: "net.V5", pin2: `D${n}.anode` }}
      />
    ))}
    {flameLow.map(({ n, x, y }, i) => (
      <led
        key={`D${n}`}
        name={`D${n}`}
        color="yellow"
        footprint="jlcpcb:C7371920"
        supplierPartNumbers={{ jlcpcb: ["C7371920"] }}
        pinLabels={{ pin1: "anode", pin2: "cathode" }}
        pcbX={x}
        pcbY={y}
        schX={8 + 2 * i}
        schY={3.5}
        schRotation={-90}
        connections={{ cathode: "net.FLAME_LOW" }}
      />
    ))}

    {/* Glow ring: 6 warm LEDs around the edge */}
    {glowRing.map(({ n, rx, ry }, i) => (
      <resistor
        key={`R${n}`}
        name={`R${n}`}
        resistance="180"
        footprint="0805"
        pcbX={rx}
        pcbY={ry}
        schX={0 + 2 * i}
        schY={-1}
        schRotation={-90}
        connections={{ pin1: "net.V5", pin2: `D${n}.anode` }}
      />
    ))}
    {glowRing.map(({ n, x, y }, i) => (
      <led
        key={`D${n}`}
        name={`D${n}`}
        color="yellow"
        footprint="jlcpcb:C7371920"
        supplierPartNumbers={{ jlcpcb: ["C7371920"] }}
        pinLabels={{ pin1: "anode", pin2: "cathode" }}
        pcbX={x}
        pcbY={y}
        schX={0 + 2 * i}
        schY={-3.5}
        schRotation={-90}
        connections={{ cathode: "net.GLOW_RING" }}
      />
    ))}

    {/* 4 N-MOSFET drivers with 100k gate pulldowns */}
    <mosfet
      name="Q1"
      channelType="n"
      mosfetMode="enhancement"
      footprint="sot23"
      supplierPartNumbers={{ jlcpcb: ["C20917"] }}
      pinLabels={{ pin1: "gate", pin2: "source", pin3: "drain" }}
      pcbX={-11}
      pcbY={3}
      schX={0}
      schY={1}
      connections={{ gate: "J1.D0", source: "net.GND", drain: "net.FLAME_TIP" }}
    />
    <resistor
      name="R13"
      resistance="100k"
      footprint="0603"
      pcbX={-15}
      pcbY={3}
      schX={-1.8}
      schY={0}
      schRotation={-90}
      connections={{ pin1: "Q1.gate", pin2: "net.GND" }}
    />

    <mosfet
      name="Q2"
      channelType="n"
      mosfetMode="enhancement"
      footprint="sot23"
      supplierPartNumbers={{ jlcpcb: ["C20917"] }}
      pinLabels={{ pin1: "gate", pin2: "source", pin3: "drain" }}
      pcbX={-11}
      pcbY={-1}
      schX={4}
      schY={1}
      connections={{ gate: "J1.D1", source: "net.GND", drain: "net.FLAME_MID" }}
    />
    <resistor
      name="R14"
      resistance="100k"
      footprint="0603"
      pcbX={-15}
      pcbY={-1}
      schX={2.2}
      schY={0}
      schRotation={-90}
      connections={{ pin1: "Q2.gate", pin2: "net.GND" }}
    />

    <mosfet
      name="Q3"
      channelType="n"
      mosfetMode="enhancement"
      footprint="sot23"
      supplierPartNumbers={{ jlcpcb: ["C20917"] }}
      pinLabels={{ pin1: "gate", pin2: "source", pin3: "drain" }}
      pcbX={11}
      pcbY={-1}
      schX={10}
      schY={1}
      connections={{ gate: "J1.D2", source: "net.GND", drain: "net.FLAME_LOW" }}
    />
    <resistor
      name="R15"
      resistance="100k"
      footprint="0603"
      pcbX={15}
      pcbY={-1}
      schX={8.2}
      schY={0}
      schRotation={-90}
      connections={{ pin1: "Q3.gate", pin2: "net.GND" }}
    />

    <mosfet
      name="Q4"
      channelType="n"
      mosfetMode="enhancement"
      footprint="sot23"
      supplierPartNumbers={{ jlcpcb: ["C20917"] }}
      pinLabels={{ pin1: "gate", pin2: "source", pin3: "drain" }}
      pcbX={11}
      pcbY={3}
      schX={5}
      schY={-6}
      connections={{ gate: "J1.D3", source: "net.GND", drain: "net.GLOW_RING" }}
    />
    <resistor
      name="R16"
      resistance="100k"
      footprint="0603"
      pcbX={15}
      pcbY={3}
      schX={3.2}
      schY={-7}
      schRotation={-90}
      connections={{ pin1: "Q4.gate", pin2: "net.GND" }}
    />

    {/* PDM microphone blow sensor (3.3 V) */}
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
      pcbX={14}
      pcbY={-12}
      pcbRotation={180}
      schX={-5}
      schY={-6}
      connections={{
        VDD: "net.V3V3",
        LR: "net.GND",
        CLK: "J2.D8",
        DOUT: "J2.D7",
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
      pcbX={14}
      pcbY={-7.5}
      schX={-8}
      schY={-6}
      schRotation={-90}
      connections={{ pin1: "net.V3V3", pin2: "net.GND" }}
    />

    {/* Push button: tap on/off, hold dim */}
    <pushbutton
      name="SW1"
      footprint="jlcpcb:C318884"
      supplierPartNumbers={{ jlcpcb: ["C318884"] }}
      pinLabels={{ pin1: "A1", pin2: "A2", pin3: "B1", pin4: "B2" }}
      internallyConnectedPins={[["A1", "A2"], ["B1", "B2"]]}
      pcbX={0}
      pcbY={-23}
      schX={-5}
      schY={2}
      connections={{ A1: "J1.D4", B1: "net.GND" }}
    />

    <silkscreentext text="CANDLE" pcbX={0} pcbY={28} fontSize="1.4mm" />
    <silkscreentext text="MIC" pcbX={14} pcbY={-16} fontSize="1.2mm" />
    <copperpour layer="bottom" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" />
  </board>
)