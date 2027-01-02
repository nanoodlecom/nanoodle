// Every part of the table in CONTRACT-circuit.md that its examples do not use, on one board, wired the way the contract says.
export const plugIn = [
  { ref: "M1", what: "small 5 V DC motor on two wires", plugsInto: ["J9"], w: 5.1, h: 2.6, tall: 14 },
]
export const ratings = { V5: { mA: 6000 }, J2: { mA: 500 }, J9: { mA: 300 }, J5: { mA: 400 }, J4: { mA: 50 } }
const free = (...pins) => Object.fromEntries(pins.map((p) => [p, { doNotConnect: true }]))
const out = Array.from({ length: 16 }, (_, i) => `LED${i}`)
const n = (k) => ({ pinLabels: { pin1: k[0], pin2: k[1] } })
const leds = [["C965820", "led0805", "cathode", "anode"], ["C2290", "led0603", "anode", "cathode"], ["C2286", "led0603", "anode", "cathode"], ["C2297", "led0805", "anode", "cathode"], ["C2293", "led0805", "anode", "cathode"], ["C7371920", "jlcpcb:C7371920", "anode", "cathode"]]
export default () => (
  <board width="110mm" height="80mm" minTraceWidth="0.2mm" nominalTraceWidth="0.25mm" minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm">
    <net name="V5" isPowerNet nominalTraceWidth="0.5mm" />
    <net name="V3V3" isPowerNet nominalTraceWidth="0.3mm" />
    <net name="GND" isGroundNet nominalTraceWidth="0.4mm" />
    <chip name="J1" footprint="jlcpcb:C8465" supplierPartNumbers={{ jlcpcb: ["C8465"] }} pinLabels={{ pin1: "V5", pin2: "GND" }} schPinArrangement={{ rightSide: { direction: "top-to-bottom", pins: ["V5", "GND"] } }}
      pcbX={-48.5} pcbY={28} pcbRotation={90} schX={-12} schY={8} connections={{ V5: "net.V5", GND: "net.GND" }} />
    <chip name="J2" footprint="jlcpcb:C173752" supplierPartNumbers={{ jlcpcb: ["C173752"] }} pinLabels={{ pin1: "PLUS", pin2: "MINUS" }} schPinArrangement={{ rightSide: { direction: "top-to-bottom", pins: ["PLUS", "MINUS"] } }}
      pcbX={30} pcbY={33.5} schX={-12} schY={4} connections={{ PLUS: "net.V5", MINUS: "net.GND" }} />
    <capacitor name="C1" capacitance="1000uF" polarized footprint="jlcpcb:C338175" supplierPartNumbers={{ jlcpcb: ["C338175"] }} pcbX={-33} pcbY={28} schX={-9} schY={8} schRotation={-90} connections={{ pin1: "net.V5", pin2: "net.GND" }} />
    <capacitor name="C2" capacitance="100uF" footprint="1206" supplierPartNumbers={{ jlcpcb: ["C15008"] }} pcbX={-22} pcbY={28} schX={-6} schY={8} schRotation={-90} connections={{ pin1: "net.V5", pin2: "net.GND" }} />
    <chip name="U1" footprint="jlcpcb:C6186" supplierPartNumbers={{ jlcpcb: ["C6186"] }} pinLabels={{ pin1: "GND", pin2: "VOUT", pin3: "VIN", pin4: "TAB" }} schPinArrangement={{ leftSide: { direction: "top-to-bottom", pins: ["VIN", "GND"] }, rightSide: { direction: "top-to-bottom", pins: ["VOUT", "TAB"] } }}
      pcbX={-12} pcbY={28} schX={-2} schY={8} connections={{ GND: "net.GND", VIN: "net.V5", VOUT: "net.V3V3", TAB: "net.V3V3" }} />
    <capacitor name="C3" capacitance="10uF" footprint="0805" pcbX={-3} pcbY={28} schX={2} schY={8} schRotation={-90} connections={{ pin1: "net.V3V3", pin2: "net.GND" }} />
    <chip name="MK1" footprint="jlcpcb:C2969844" supplierPartNumbers={{ jlcpcb: ["C2969844"] }} pinLabels={{ pin1: "VDD", pin2: "LR", pin3: "CLK", pin4: "DOUT", pin5: "G_A", pin6: "G_B", pin7: "G_C", pin8: "G_D" }}
      pcbX={10} pcbY={28} schX={8} schY={8} connections={{ VDD: "net.V3V3", LR: "net.GND", CLK: "J6.CLK", DOUT: "J6.SOUND", G_A: "net.GND", G_B: "net.GND", G_C: "net.GND", G_D: "net.GND" }} />
    <capacitor name="C4" capacitance="100nF" footprint="0603" pcbX={10} pcbY={34} schX={12} schY={8} schRotation={-90} connections={{ pin1: "net.V3V3", pin2: "net.GND" }} />
    <capacitor name="C5" capacitance="1uF" footprint="0603" pcbX={4} pcbY={34} schX={12} schY={5} schRotation={-90} connections={{ pin1: "net.V3V3", pin2: "net.GND" }} />
    <pinheader name="J6" pinCount={3} gender="male" footprint="pinrow3" supplierPartNumbers={{ jlcpcb: ["C49257"] }} pinLabels={["CLK", "SOUND", "GND"]} pcbX={10} pcbY={14} schX={-12} schY={-6} connections={{ GND: "net.GND" }} />
    <pinheader name="J4" pinCount={4} gender="male" footprint="pinrow4" supplierPartNumbers={{ jlcpcb: ["C492403"] }} pinLabels={["SCL", "SDA", "V3V3", "GND"]} pcbX={4} pcbY={2} schX={-12} schY={-2} connections={{ V3V3: "net.V3V3", GND: "net.GND" }} />
    <chip name="U2" footprint="jlcpcb:C92206" supplierPartNumbers={{ jlcpcb: ["C92206"] }}
      pinLabels={{ pin1: "A0", pin2: "A1", pin3: "A2", pin4: "A3", pin5: "A4", ...Object.fromEntries(out.map((l, i) => [`pin${i < 8 ? 6 + i : 7 + i}`, l])), pin14: "VSS", pin23: "OE", pin24: "A5", pin25: "EXTCLK", pin26: "SCL", pin27: "SDA", pin28: "VDD" }}
      pinAttributes={free(...out.slice(4))} pcbX={-10} pcbY={2} pcbRotation={-90} schX={-2} schY={-2}
      connections={{ VDD: "net.V3V3", VSS: "net.GND", OE: "net.GND", EXTCLK: "net.GND", A0: "net.GND", A1: "net.GND", A2: "net.GND", A3: "net.GND", A4: "net.GND", A5: "net.GND", SCL: "J4.SCL", SDA: "J4.SDA", LED0: "J5.SIG", LED1: "Q1.gate", LED2: "R7.pin1", LED3: "Q3.gate" }} />
    <capacitor name="C7" capacitance="100nF" footprint="0603" pcbX={-20} pcbY={8} schX={3} schY={-6} schRotation={-90} connections={{ pin1: "net.V3V3", pin2: "net.GND" }} />
    <resistor name="R1" resistance="4.7k" footprint="0603" pcbX={0} pcbY={14} schX={-9} schY={-1} schRotation={-90} connections={{ pin1: "net.V3V3", pin2: "J4.SCL" }} />
    <resistor name="R2" resistance="4.7k" footprint="0603" pcbX={0} pcbY={18} schX={-7} schY={-1} schRotation={-90} connections={{ pin1: "net.V3V3", pin2: "J4.SDA" }} />
    <pinheader name="J5" pinCount={3} gender="male" footprint="pinrow3" supplierPartNumbers={{ jlcpcb: ["C49257"] }} pinLabels={["SIG", "V5", "GND"]} pcbX={-40} pcbY={5} schX={8} schY={-2} connections={{ V5: "net.V5", GND: "net.GND" }} />
    <mosfet name="Q1" channelType="n" mosfetMode="enhancement" footprint="sot23" supplierPartNumbers={{ jlcpcb: ["C20917"] }} pinLabels={{ pin1: "gate", pin2: "source", pin3: "drain" }} pcbX={-10} pcbY={-14} schX={14} schY={-2} connections={{ source: "net.GND", drain: "net.ROW" }} />
    <resistor name="R3" resistance="100k" footprint="0603" pcbX={-10} pcbY={-18} schX={12} schY={-5} schRotation={-90} connections={{ pin1: "Q1.gate", pin2: "net.GND" }} />
    <mosfet name="Q3" channelType="p" mosfetMode="enhancement" footprint="sot23" supplierPartNumbers={{ jlcpcb: ["C15127"] }} pinLabels={{ pin1: "gate", pin2: "source", pin3: "drain" }} pcbX={8} pcbY={-12} schX={20} schY={-2} connections={{ source: "net.V3V3", drain: "R8.pin1" }} />
    <resistor name="R9" resistance="100k" footprint="0603" pcbX={8} pcbY={-7} schX={18} schY={2} schRotation={-90} connections={{ pin1: "net.V3V3", pin2: "Q3.gate" }} />
    <resistor name="R8" resistance="1k" footprint="0603" pcbX={14} pcbY={-12} schX={22} schY={-5} schRotation={-90} connections={{ pin2: "net.GND" }} />
    <transistor name="Q2" type="npn" footprint="sot23" supplierPartNumbers={{ jlcpcb: ["C20526"] }} pinLabels={{ pin1: "base", pin2: "emitter", pin3: "collector" }} pcbX={28} pcbY={0} schX={28} schY={-2} connections={{ emitter: "net.GND", collector: "J9.MINUS" }} />
    <resistor name="R7" resistance="1k" footprint="0603" pcbX={22} pcbY={0} schX={25} schY={-2} connections={{ pin2: "Q2.base" }} />
    <diode name="D9" footprint="sma" supplierPartNumbers={{ jlcpcb: ["C2480"] }} pinLabels={{ pin1: "cathode", pin2: "anode" }} pcbX={36} pcbY={0} pcbRotation={90} schX={31} schY={1} schRotation={90} connections={{ cathode: "net.V5", anode: "J9.MINUS" }} />
    <pinheader name="J9" doNotPlace pinCount={2} gender="male" footprint="pinrow2" pinLabels={["PLUS", "MINUS"]} pcbX={46} pcbY={0} pcbRotation={90} schX={34} schY={1} schRotation={180} connections={{ PLUS: "net.V5" }} />
    {leds.map(([c, f, a, b], i) => (
      <led name={`D${i + 1}`} footprint={f} supplierPartNumbers={{ jlcpcb: [c] }} {...n([a, b])} pcbX={-42 + 14 * i} pcbY={-26} schX={-6 + 3 * i} schY={-12} schRotation={-90} connections={{ cathode: "net.ROW" }} />
    ))}
    {leds.map((_, i) => <resistor name={`R${11 + i}`} resistance="330" footprint="0805" pcbX={-42 + 14 * i} pcbY={-32} schX={-6 + 3 * i} schY={-9} schRotation={-90} connections={{ pin1: "net.V5", pin2: `D${i + 1}.anode` }} />)}
    <chip name="U3" footprint="jlcpcb:C52917433" supplierPartNumbers={{ jlcpcb: ["C52917433"] }} pinLabels={{ pin1: "VDD", pin2: "DOUT", pin3: "GND", pin4: "DIN" }} pinAttributes={free("DOUT")} pcbX={44} pcbY={18} schX={20} schY={8} connections={{ VDD: "net.V5", GND: "net.GND", DIN: "J7.IN" }} />
    <capacitor name="C6" capacitance="100nF" footprint="0603" pcbX={44} pcbY={23} schX={24} schY={8} schRotation={-90} connections={{ pin1: "net.V5", pin2: "net.GND" }} />
    <pinheader name="J7" pinCount={3} gender="male" footprint="pinrow3" supplierPartNumbers={{ jlcpcb: ["C49257"] }} pinLabels={["IN", "BTN", "GND"]} pcbX={30} pcbY={18} schX={14} schY={8} connections={{ GND: "net.GND" }} />
    <pushbutton name="SW1" footprint="jlcpcb:C318884" supplierPartNumbers={{ jlcpcb: ["C318884"] }} pinLabels={{ pin1: "A1", pin2: "A2", pin3: "B1", pin4: "B2" }} internallyConnectedPins={[["A1", "A2"], ["B1", "B2"]]} pcbX={42} pcbY={-20} schX={28} schY={5} connections={{ A1: "J7.BTN", B1: "net.GND" }} />
    <copperpour layer="top" connectsTo="net.V5" outline={[{ x: -52, y: 37 }, { x: -14, y: 37 }, { x: -14, y: 22.5 }, { x: -26, y: 22.5 }, { x: -37, y: 1 }, { x: -52, y: 1 }]} />
    <copperpour layer="bottom" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" />
  </board>
)
