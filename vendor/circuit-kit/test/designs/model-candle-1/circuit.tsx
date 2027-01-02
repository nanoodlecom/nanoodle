// Pillar candle light: Seeed XIAO RP2040 plugs into two sockets (USB-C powered).
// 2 flame LED groups (1 tip, 2 low) + 3 glow ring LEDs, each group driven from
// 5 V via an N-MOSFET so they can flicker independently.
// A 3-pin female header takes a plug-in 3.3 V analog microphone module (blow sensor).
// A push button handles tap (on/off) and hold (dim).

const free = (...pins) => Object.fromEntries(pins.map((p) => [p, { doNotConnect: true }]))

export const plugIn = [
  { ref: "U1", what: "Seeed Studio XIAO RP2040", mfr: "102010428", plugsInto: ["J1", "J2"] },
  { ref: "M1", what: "3.3V analog microphone module", plugsInto: ["J3"] },
]

const flameLeds = [
  { n: 1, r: 1, group: "TIP", x: 0, y: 15 },
  { n: 2, r: 2, group: "LOW", x: -7, y: 13 },
  { n: 3, r: 3, group: "LOW", x: 7, y: 13 },
]

const ringLeds = [
  { n: 4, r: 4, angle: 90 },
  { n: 5, r: 5, angle: 240 },
  { n: 6, r: 6, angle: 300 },
].map((led) => {
  const rad = (led.angle * Math.PI) / 180
  return {
    ...led,
    x: Number((24 * Math.cos(rad)).toFixed(2)),
    y: Number((24 * Math.sin(rad)).toFixed(2)),
    rx: Number((19.5 * Math.cos(rad)).toFixed(2)),
    ry: Number((19.5 * Math.sin(rad)).toFixed(2)),
  }
})

const drivers = [
  { name: "Q1", rGate: "R7", gate: "J1.D2", net: "TIP", x: -15, y: 11, rx: -15, ry: 7, schX: -1, schY: -5 },
  { name: "Q2", rGate: "R8", gate: "J1.D3", net: "LOW", x: 15, y: 11, rx: 15, ry: 7, schX: 3, schY: -5 },
  { name: "Q3", rGate: "R9", gate: "J1.D4", net: "RING", x: 15, y: 2, rx: 15, ry: -2, schX: 7, schY: -5 },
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

    <pinheader
      name="J1"
      pinCount={7}
      gender="female"
      footprint="pinrow7_female"
      supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["D0", "D1", "D2", "D3", "D4", "D5", "D6"]}
      pinAttributes={free("D5", "D6")}
      pcbX={-7.62}
      pcbY={-4}
      pcbRotation={-90}
      schX={-8}
      schY={2}
    />
    <pinheader
      name="J2"
      pinCount={7}
      gender="female"
      footprint="pinrow7_female"
      supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["V5", "GND", "V3V3", "D10", "D9", "D8", "D7"]}
      pinAttributes={free("D10", "D9", "D8", "D7")}
      pcbX={7.62}
      pcbY={-4}
      pcbRotation={-90}
      schX={-8}
      schY={-3}
    />
    <trace from="J2.V5" to="net.V5" />
    <trace from="J2.GND" to="net.GND" />
    <trace from="J2.V3V3" to="net.V3V3" />

    {/* Plug-in 3.3 V analog microphone module (blow sensor) */}
    <pinheader
      name="J3"
      pinCount={3}
      gender="female"
      footprint="pinrow3_female"
      supplierPartNumbers={{ jlcpcb: ["C541850"] }}
      pinLabels={["V3V3", "GND", "OUT"]}
      pcbX={-17}
      pcbY={-8}
      pcbRotation={-90}
      schX={-4}
      schY={3}
      connections={{ V3V3: "net.V3V3", GND: "net.GND", OUT: "J1.D0" }}
    />

    {/* Button: tap = on/off, hold = dim */}
    <pushbutton
      name="SW1"
      footprint="jlcpcb:C318884"
      supplierPartNumbers={{ jlcpcb: ["C318884"] }}
      pinLabels={{ pin1: "A1", pin2: "A2", pin3: "B1", pin4: "B2" }}
      internallyConnectedPins={[
        ["A1", "A2"],
        ["B1", "B2"],
      ]}
      pcbX={17}
      pcbY={-8}
      schX={-4}
      schY={-1}
      connections={{ A1: "J1.D1", B1: "net.GND" }}
    />

    {/* Flame LEDs: 1 tip, 2 low */}
    {flameLeds.map((led, idx) => (
      <resistor
        key={`R${led.r}`}
        name={`R${led.r}`}
        resistance="180"
        footprint="0805"
        pcbX={led.x}
        pcbY={led.y - 3}
        pcbRotation={180}
        schX={-1 + idx * 2}
        schY={5}
        schRotation={-90}
        connections={{ pin1: "net.V5", pin2: `D${led.n}.anode` }}
      />
    ))}
    {flameLeds.map((led, idx) => (
      <led
        key={`D${led.n}`}
        name={`D${led.n}`}
        color="white"
        footprint="led0805"
        supplierPartNumbers={{ jlcpcb: ["C965820"] }}
        pinLabels={{ pin1: "cathode", pin2: "anode" }}
        pcbX={led.x}
        pcbY={led.y}
        pcbRotation={180}
        schX={-1 + idx * 2}
        schY={2.5}
        schRotation={-90}
        connections={{ cathode: `net.${led.group}` }}
      />
    ))}

    {/* Glow ring: 3 warm white LEDs */}
    {ringLeds.map((led, idx) => (
      <resistor
        key={`R${led.r}`}
        name={`R${led.r}`}
        resistance="180"
        footprint="0805"
        pcbX={led.rx}
        pcbY={led.ry}
        schX={-1 + idx * 2}
        schY={0}
        schRotation={-90}
        connections={{ pin1: "net.V5", pin2: `D${led.n}.anode` }}
      />
    ))}
    {ringLeds.map((led, idx) => (
      <led
        key={`D${led.n}`}
        name={`D${led.n}`}
        color="white"
        footprint="led0805"
        supplierPartNumbers={{ jlcpcb: ["C965820"] }}
        pinLabels={{ pin1: "cathode", pin2: "anode" }}
        pcbX={led.x}
        pcbY={led.y}
        schX={-1 + idx * 2}
        schY={-2.5}
        schRotation={-90}
        connections={{ cathode: "net.RING" }}
      />
    ))}

    {/* Low-side N-MOSFET drivers for each LED group */}
    {drivers.map((drv) => (
      <mosfet
        key={drv.name}
        name={drv.name}
        channelType="n"
        mosfetMode="enhancement"
        footprint="sot23"
        supplierPartNumbers={{ jlcpcb: ["C20917"] }}
        pinLabels={{ pin1: "gate", pin2: "source", pin3: "drain" }}
        pcbX={drv.x}
        pcbY={drv.y}
        schX={drv.schX}
        schY={drv.schY}
        connections={{ gate: drv.gate, source: "net.GND", drain: `net.${drv.net}` }}
      />
    ))}
    {drivers.map((drv) => (
      <resistor
        key={drv.rGate}
        name={drv.rGate}
        resistance="100k"
        footprint="0603"
        pcbX={drv.rx}
        pcbY={drv.ry}
        schX={drv.schX - 1.5}
        schY={drv.schY - 2}
        schRotation={-90}
        connections={{ pin1: `${drv.name}.gate`, pin2: "net.GND" }}
      />
    ))}

    <silkscreentext text="CANDLE LIGHT" pcbX={0} pcbY={-16} fontSize="1.4mm" />
    <silkscreentext text="MIC" pcbX={-17} pcbY={-13} fontSize="1.2mm" />
    <silkscreentext text="BTN" pcbX={17} pcbY={-13} fontSize="1.2mm" />

    <hole name="H1" diameter="3.2mm" pcbX={-18} pcbY={-16} />
    <hole name="H2" diameter="3.2mm" pcbX={18} pcbY={-16} />
    <copperpour layer="bottom" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" />
  </board>
)