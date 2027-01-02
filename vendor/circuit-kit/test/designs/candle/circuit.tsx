// Candle light. A Seeed XIAO RP2040 plugs into two sockets at the back of a round board.
// Twelve candle coloured LEDs in four groups: flame tip (1), flame middle (2), flame low (3) and the glow ring (6).
// Each LED: 5 V, LED, 150 ohm, MOSFET, ground. A microphone at the front hears a blow, a button switches and dims.

export const plugIn = [{ ref: "U1", what: "Seeed Studio XIAO RP2040, pins already soldered", mfr: "102010630", plugsInto: ["J1", "J2"], w: 17.8, h: 21, tall: 15.5 }]

// What the parts take, read in their datasheets. The engine compares it with what this circuit gives them.
export const ratings = {
  C2969844: { supply: [1.6, 3.6], mA: 1, from: "IMP34DT05, page 3: supply voltage 1.6 to 3.6 V, 0.65 mA" },
  C7371920: { volts: [2.8, 3.4], mA: 60, from: "XL-2835YWC-02, page 3: forward voltage at 60 mA, and 60 mA is the most it takes" },
}

const free = (...pins) => Object.fromEntries(pins.map((p) => [p, { doNotConnect: true }]))

// Where every part sits: x, y in mm from the middle of the board, and its turn.
const at = {
  J1: [-7.62, 21.2, -90], J2: [7.62, 21.2, -90], C1: [4.2, 27.5, -90],
  // the flame, and its resistors in a column beside it
  D1: [0, 0, 0], D2: [-5.3, 1.7, 0], D3: [5.3, 1.7, 180], D4: [0, 5.5, 0], D5: [-3.3, -4.4, 0], D6: [3.3, -4.4, 180],
  R1: [-11.8, -1.2, 180], R2: [-11.8, 1.7, 180], R3: [-11.8, 8.1, 180], R4: [-11.8, 5.5, 180], R5: [-11.8, -4.4, 180], R6: [-11.8, -7.3, 180],
  // the ring: 60 degrees apart, 28 mm from the middle
  D7: [14, 24.25, 90], D8: [28, 0, 0], D9: [14, -24.25, -90], D10: [-14, -24.25, -90], D11: [-28, 0, 180], D12: [-14, 24.25, 90],
  R7: [14, 19.9, -90], R8: [26, -5, -90], R9: [14, -19.9, 90], R10: [-14, -19.9, 90], R11: [-26, -5, -90], R12: [-14, 19.9, -90],
  // the dimmers
  Q1: [-16.6, 0.3, 0], Q2: [-16.6, 5.5, 0], Q3: [-16.6, -4.4, 0], Q4: [-16.6, -9, 0],
  R21: [-20, 0.3, -90], R22: [-20, 5.5, -90], R23: [-20, -4.4, -90], R24: [-20, -9, -90],
  // microphone and button
  MK1: [0, -17, 180], R30: [5, -14.4, 180], C3: [5, -16.9, 0], C2: [5, -19.4, 0], SW1: [0, -26.5, 180],
}
const place = (ref) => ({ name: ref, pcbX: at[ref][0], pcbY: at[ref][1], pcbRotation: at[ref][2] })

const Light = ({ n, sx, sy }) => (
  <led {...place(`D${n}`)} color="warm white" footprint="jlcpcb:C7371920" supplierPartNumbers={{ jlcpcb: ["C7371920"] }}
    pinLabels={{ pin1: "anode", pin2: "cathode" }} schX={sx} schY={sy} schRotation={-90}
    connections={{ anode: "net.V5" }} />
)
const LightResistor = ({ n, sx, sy, group }) => (
  <resistor {...place(`R${n}`)} resistance="150" footprint="0603" schX={sx} schY={sy} schRotation={-90}
    connections={{ pin1: `D${n}.cathode`, pin2: `net.${group}_K` }} />
)
// A dimmer is a MOSFET and the resistor that keeps it off while the brain starts.
const Dimmer = ({ n, sx, sy, group }) => (
  <>
    <mosfet {...place(`Q${n}`)} channelType="n" mosfetMode="enhancement" footprint="sot23" supplierPartNumbers={{ jlcpcb: ["C20917"] }}
      pinLabels={{ pin1: "gate", pin2: "source", pin3: "drain" }} schX={sx - 0.3} schY={sy}
      connections={{ gate: `net.${group}`, source: "net.GND", drain: `net.${group}_K` }} />
    <resistor {...place(`R${20 + n}`)} resistance="100k" footprint="0603"
      schX={sx - 1.9} schY={sy - 1.4} schRotation={-90} connections={{ pin1: `net.${group}`, pin2: "net.GND" }} />
  </>
)
const flame = [[1, "TIP", 0], [2, "MIDDLE", 6], [3, "MIDDLE", 8], [4, "LOW", 14], [5, "LOW", 16], [6, "LOW", 18]]
const ring = [7, 8, 9, 10, 11, 12]

// Copper drawn by hand. Points are board places in mm, "via" goes through to the other side.
const Copper = ({ from, to, w = 0.25, by = [] }) => {
  const [cx, cy, turn] = at[from.split(".")[0]]
  const a = (-turn * Math.PI) / 180
  const local = ([x, y]) => ({ x: (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), y: (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a) })
  let side = "top"
  const path = by.flatMap((p) => {
    if (p[2] !== "via") return [local(p)]
    const other = side === "top" ? "bottom" : "top"
    const hole = { ...local(p), via: true, fromLayer: side, toLayer: other }
    side = other
    return [local(p), hole, local(p)]
  })
  return <trace from={from} to={to} width={`${w}mm`} pcbPath={path} />
}
const arc = (r, start, end, steps) => Array.from({ length: steps + 1 }, (_, i) => {
  const t = ((start + ((end - start) * i) / steps) * Math.PI) / 180
  return [r * Math.cos(t), r * Math.sin(t)]
})

const copper = [
  // 5 V: into the capacitor, down under the module to the flame, and around the edge for the ring
  ["J2.V5", "C1.pin1", 0.6, [[7.3, 28.5]]],
  ["C1.pin1", "D4.anode", 0.6, [[1.9, 28.3], [1.3, 27.7], [1.3, 9.5, "via"], [1.3, 7, "via"]]],
  ["D4.anode", "D1.anode", 0.5, []],
  ["D4.anode", "D3.anode", 0.5, [[1.3, 2.75], [3, 2.75]]],
  ["D4.anode", "D2.anode", 0.5, [[1.3, 2.75], [-3, 2.75]]],
  ["D1.anode", "D6.anode", 0.5, [[1.3, -4.4]]],
  ["D6.anode", "D5.anode", 0.5, []],
  ["J2.V5", "D7.anode", 0.6, [[8.4, 29.6], ...arc(31.2, 70, 63, 2), [14, 26.9]]],
  ["D7.anode", "D8.anode", 0.6, [[14, 26.9], ...arc(31.2, 63, 0, 12)]],
  ["D8.anode", "D9.anode", 0.6, [...arc(31.2, 0, -63, 12), [14, -26.9]]],
  ["D9.anode", "D10.anode", 0.6, [[14, -26.9], ...arc(31.2, -63, -117, 12), [-14, -26.9]]],
  ["D10.anode", "D11.anode", 0.6, [[-14, -26.9], ...arc(31.2, -117, -180, 12)]],
  ["D11.anode", "D12.anode", 0.6, [...arc(31.2, 180, 117, 12), [-14, 26.9]]],

  // flame LEDs to their resistors
  ["D1.cathode", "R1.pin1", 0.3, [[-2.15, -1.2]]],
  ["D2.cathode", "R2.pin1", 0.3, []],
  ["D3.cathode", "R3.pin1", 0.3, [[7.1, 1.7], [7.8, 2.4], [7.8, 6.1], [5.8, 8.1]]],
  ["D4.cathode", "R4.pin1", 0.3, []],
  ["D5.cathode", "R5.pin1", 0.3, []],
  ["D6.cathode", "R6.pin1", 0.3, [[4.25, -6.2], [3.15, -7.3]]],
  // resistors to their MOSFETs
  ["R1.pin2", "Q1.drain", 0.3, [[-14, -1.2]]],
  ["R3.pin2", "Q2.drain", 0.3, [[-13.5, 8.1], [-14.1, 7.5], [-14.1, 5.5]]],
  ["R2.pin2", "Q2.drain", 0.3, [[-13.5, 1.7], [-14.1, 2.3], [-14.1, 5.5]]],
  ["R4.pin2", "R5.pin2", 0.3, [[-13.4, 5.5, "via"], [-13.4, -4.4, "via"]]],
  ["R5.pin2", "Q3.drain", 0.3, []],
  ["R6.pin2", "Q3.drain", 0.3, [[-13.5, -7.3], [-14.1, -6.7], [-14.1, -4.4]]],

  // ring LEDs to their resistors, and the line that joins the ring
  ["D7.cathode", "R7.pin1", 0.4, []], ["D9.cathode", "R9.pin1", 0.4, []],
  ["D10.cathode", "R10.pin1", 0.4, []], ["D12.cathode", "R12.pin1", 0.4, []],
  ["D8.cathode", "R8.pin1", 0.4, [[26, -1]]], ["D11.cathode", "R11.pin1", 0.4, [[-26, -1]]],
  ["Q4.drain", "R11.pin2", 0.4, [[-15.47, -10.6], [-16.27, -11.4], [-20.4, -11.4], [-24.6, -7.2]]],
  ["R11.pin2", "R12.pin2", 0.4, [[-25.4, -5.8], [-24.6, -5], [-24.6, 7], [-20.6, 12.5], [-20.6, 17.6], [-19.1, 19.1]]],
  ["Q4.drain", "R10.pin2", 0.4, [[-15.47, -17.6]]],
  ["R10.pin2", "R9.pin2", 0.4, [[-12.9, -19.1], [-10.4, -21.6], [10.4, -21.6], [12.9, -19.1]]],
  ["R9.pin2", "R8.pin2", 0.4, [[16, -17], [20.5, -12], [24.8, -7]]],
  ["R8.pin2", "R7.pin2", 0.4, [[24.6, -5.8], [23.4, -4.6], [23.4, 7.5], [19.5, 13], [14.9, 18.2]]],

  // brain to MOSFET gates
  ["J1.D6", "Q2.gate", 0.25, [[-16.5, 13.58], [-17.77, 12.31]]],
  ["J1.D5", "R21.pin1", 0.25, [[-17, 16.12], [-18.5, 14.62], [-18.5, 11.2], [-21.2, 7.5], [-21.2, 1.5], [-20.8, 1.12]]],
  ["J1.D4", "R23.pin1", 0.25, [[-9.2, 18.66], [-10.5, 17.36], [-17.36, 17.36], [-19.1, 15.62], [-19.1, 11.5], [-21.8, 7.8], [-21.8, -3.2], [-21.4, -3.58]]],
  ["J1.D3", "R24.pin1", 0.25, [[-9.2, 21.2], [-12.3, 18.1], [-17.52, 18.1], [-19.7, 15.92], [-19.7, 11.8], [-22.4, 8.1], [-22.4, -7.8], [-22, -8.18]]],
  ["R21.pin1", "Q1.gate"], ["R22.pin1", "Q2.gate"], ["R23.pin1", "Q3.gate"], ["R24.pin1", "Q4.gate"],

  // microphone: data, clock, and its filtered supply
  ["J2.D7", "MK1.DOUT", 0.2, [[9.7, 13.58], [11, 12.28], [11, -10.5], [10, -11.5], [-2.6, -11.5], [-3.6, -12.5], [-3.6, -16.7], [-1.4, -18.9], [-0.5, -18]]],
  ["J2.D8", "MK1.CLK", 0.2, [[10, 16.12], [11.7, 14.42], [11.7, -10.8], [10.3, -12.2], [-1.3, -12.2], [-2.2, -13.1], [-2.2, -14.3], [-0.5, -16]]],
  ["J2.V3V3", "R30.pin1", 0.3, [[10.3, 23.74], [10.8, 23.24], [10.8, 20.6], [13.1, 18.3], [13.1, -14.4, "via"], [10.5, -14.4, "via"]]],
  ["R30.pin2", "C3.pin1", 0.3, []], ["C3.pin1", "C2.pin1", 0.3, []],
  ["MK1.VDD", "C2.pin1", 0.2, [[0.5, -18], [1.9, -19.4]]],
  // button, with a hop below the ring line
  ["J2.D9", "SW1.A1", 0.25, [[10.3, 18.66], [12.4, 16.56], [12.4, -17.1], [9.2, -20.3, "via"], [9.2, -23, "via"], [9.2, -24.5], [5.35, -28.35]]],

  // ground: each pad goes through to the copper on the back
  ["C1.pin2", "J2.GND", 0.5, []],
  ...[1, 2, 3, 4].flatMap((n) => {
    const y = at[`Q${n}`][1] - 0.9
    return [[`R${20 + n}.pin2`, "J2.GND", 0.3, [[-18.9, y, "via"], [-18.9, 11], [-1, 11], [-1, 24], [2, 26.28]]], [`Q${n}.source`, `R${20 + n}.pin2`, 0.3, [[-18.9, y]]]]
  }),
  ["MK1.LR", "J2.GND", 0.2, [[0.5, -16], [1.9, -14.6, "via"], [-1, -11.7], [-1, 24], [2, 26.28]]],
  ["MK1.G_C", "MK1.LR", 0.2, [[1.3, -15.2]]],
  ["MK1.G_B", "MK1.LR", 0.2, [[1.3, -15.2]]],
  ["MK1.G_D", "J2.GND", 0.3, [[-2.3, -17, "via"], [-1, -15.7], [-1, 24], [2, 26.28]]],
  ["MK1.G_A", "J2.GND", 0.3, [[0, -19.9, "via"], [-1, -18.9], [-1, 24], [2, 26.28]]],
  ["C3.pin2", "J2.GND", 0.3, [[7, -16.9, "via"], [7, -10], [-1, -2], [-1, 24], [2, 26.28]]],
  ["C2.pin2", "J2.GND", 0.3, [[7, -19.4, "via"], [7, -10], [-1, -2], [-1, 24], [2, 26.28]]],
  ["SW1.B1", "J2.GND", 0.3, [[4.8, -24.65, "via"], [4.8, -12], [-1, -6.2], [-1, 24], [2, 26.28]]],
]

// a plus sign beside the anode of every LED, drawn with lines that the factory can print. D5 and D6 share the one between them.
const plus = [[2.95, -0.75], [-2.3, 3], [2.3, 3], [3, 5.5], [0, -4.4], [16.8, 25.5], [29.2, -2.6], [16.8, -25.5], [-16.8, -25.5], [-29.2, -2.6], [-16.8, 25.5]]
const Plus = ({ x, y, r = 0.6 }) => (
  <>
    <silkscreenpath strokeWidth="0.25mm" route={[{ x: x - r, y }, { x: x + r, y }]} />
    <silkscreenpath strokeWidth="0.25mm" route={[{ x, y: y - r }, { x, y: y + r }]} />
  </>
)

export default () => (
  <board width="66mm" height="66mm" borderRadius="33mm" thickness="1.6mm" solderMaskColor="green"
    minTraceWidth="0.2mm" nominalTraceWidth="0.25mm" minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm"
    minTraceToPadEdgeClearance="0.15mm" minViaEdgeToPadEdgeClearance="0.15mm" pcbStyle={{ viaHoleDiameter: "0.3mm", viaPadDiameter: "0.6mm" }}>
    <net name="V5" isPowerNet nominalTraceWidth="0.5mm" />
    <net name="GND" isGroundNet nominalTraceWidth="0.5mm" />

    <pinheader {...place("J1")} pinCount={7} gender="female" footprint="pinrow7_female" supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["D0", "D1", "D2", "D3", "D4", "D5", "D6"]} pinAttributes={free("D0", "D1", "D2")} schX={-9} schY={4}
      connections={{ D3: "net.RING", D4: "net.LOW", D5: "net.TIP", D6: "net.MIDDLE" }} />
    <pinheader {...place("J2")} pinCount={7} gender="female" footprint="pinrow7_female" supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["V5", "GND", "V3V3", "D10", "D9", "D8", "D7"]} pinAttributes={free("D10")} schX={-9} schY={-1}
      connections={{ V5: "net.V5", GND: "net.GND", V3V3: "net.V3V3", D9: "net.BUTTON", D8: "net.MIC_CLK", D7: "net.MIC_DATA" }} />
    <capacitor {...place("C1")} capacitance="1uF" footprint="0603" schX={-5.8} schY={-2} schRotation={-90}
      connections={{ pin1: "net.V5", pin2: "net.GND" }} />

    {flame.map(([n, , sx]) => <Light key={n} n={n} sx={sx} sy={6} />)}
    {flame.map(([n, group, sx]) => <LightResistor key={n} n={n} group={group} sx={sx} sy={3.8} />)}
    <Dimmer n={1} group="TIP" sx={0} sy={1} />
    <Dimmer n={2} group="MIDDLE" sx={6} sy={1} />
    <Dimmer n={3} group="LOW" sx={14} sy={1} />
    {ring.map((n, i) => <Light key={n} n={n} sx={2 * i} sy={-5} />)}
    {ring.map((n, i) => <LightResistor key={n} n={n} group="RING" sx={2 * i} sy={-7.2} />)}
    <Dimmer n={4} group="RING" sx={0} sy={-10} />

    <chip {...place("MK1")} footprint="jlcpcb:C2969844" supplierPartNumbers={{ jlcpcb: ["C2969844"] }}
      pinLabels={{ pin1: "VDD", pin2: "LR", pin3: "CLK", pin4: "DOUT", pin5: "G_A", pin6: "G_B", pin7: "G_C", pin8: "G_D" }}
      schPinArrangement={{ leftSide: { direction: "top-to-bottom", pins: ["VDD", "LR", "G_A", "G_B", "G_C", "G_D"] }, rightSide: { direction: "top-to-bottom", pins: ["CLK", "DOUT"] } }}
      schX={20} schY={-7} connections={{ VDD: "net.MIC_V", LR: "net.GND", CLK: "net.MIC_CLK", DOUT: "net.MIC_DATA", G_A: "net.GND", G_B: "net.GND", G_C: "net.GND", G_D: "net.GND" }} />
    <resistor {...place("R30")} resistance="100" footprint="0603" schX={14} schY={-5} schRotation={-90} connections={{ pin1: "net.V3V3", pin2: "net.MIC_V" }} />
    <capacitor {...place("C3")} capacitance="1uF" footprint="0603" schX={14} schY={-8} schRotation={-90} connections={{ pin1: "net.MIC_V", pin2: "net.GND" }} />
    <capacitor {...place("C2")} capacitance="100nF" footprint="0603" maxDecouplingTraceLength="100mm" schX={16} schY={-8} schRotation={-90} connections={{ pin1: "net.MIC_V", pin2: "net.GND" }} />
    <pushbutton {...place("SW1")} footprint="jlcpcb:C318884" supplierPartNumbers={{ jlcpcb: ["C318884"] }}
      pinLabels={{ pin1: "A1", pin2: "A2", pin3: "B1", pin4: "B2" }} internallyConnectedPins={[["A1", "A2"], ["B1", "B2"]]}
      schX={-8} schY={-7.5} connections={{ A1: "net.BUTTON", B1: "net.GND" }} />

    {copper.map(([from, to, w, by]) => <Copper key={from + to} from={from} to={to} w={w} by={by} />)}
    <copperpour layer="bottom" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" useThermalReliefs />

    <hole name="H1" diameter="2.7mm" pcbX={24.25} pcbY={14} />
    <hole name="H2" diameter="2.7mm" pcbX={-24.25} pcbY={14} />
    <hole name="H3" diameter="2.7mm" pcbX={-24.25} pcbY={-14} />
    <hole name="H4" diameter="2.7mm" pcbX={24.25} pcbY={-14} />
    {plus.map(([x, y], i) => <Plus key={i} x={x} y={y} />)}
    <silkscreentext text="candle light" pcbX={0} pcbY={-9.4} fontSize="1.6mm" />
    <silkscreentext text="MIC" pcbX={-6.4} pcbY={-16.5} fontSize="1.5mm" />
    <silkscreentext text="BUTTON" pcbX={-8.4} pcbY={-27.4} fontSize="1.4mm" />
  </board>
)
