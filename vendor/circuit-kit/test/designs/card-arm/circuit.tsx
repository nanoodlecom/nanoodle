// Board for a small robot arm: a XIAO ESP32-C3 plugs in, a PCA9685 drives five servos, two MOSFETs switch a vacuum pump and a release valve.
// 5 V 6 A enters at the screw terminal and runs in copper areas: V5 on top, GND on the bottom.
const free = (...pins) => Object.fromEntries(pins.map((p) => [p, { doNotConnect: true }]))
const SERVOS = ["BASE", "SHOULDER", "ELBOW", "WRIST", "LIFT"]
const servoX = (i) => -18 + 11 * i

// What the parts take, read in the datasheets of exactly these parts. The five servos are left out on purpose: the drawing does not name them.
export const ratings = {
  C92206: { supply: [2.3, 5.5], mA: 10, from: "NXP PCA9685 rev. 4, table 14: supply 2.3 to 5.5 V, 10 mA at most without load" },
  J10: { mA: 1000, from: "the most this output may give, not what the pump takes: diode D2 (SS14) carries 1 A" },
  J11: { mA: 1000, from: "the most this output may give, not what the valve takes: diode D3 (SS14) carries 1 A" },
  V5: { mA: 6000, from: "the supply in the drawing: 5 V 6 A" },
}

export const plugIn = [
  { ref: "U1", what: "Seeed Studio XIAO ESP32C3", mfr: "113991054", plugsInto: ["J1", "J2"] },
  { ref: "S1", what: "Card sensor with a 3-wire cable: 3V3, GND, OUT", plugsInto: ["J9"], w: 2, h: 7.6, tall: 14 },
]

// + and - as lines: printed letters of this kind come out too small
const Minus = ({ x, y, r }) => <silkscreenpath strokeWidth="0.3mm" route={[{ x: x - r, y }, { x: x + r, y }]} />
const Plus = ({ x, y, r }) => <><Minus x={x} y={y} r={r} /><silkscreenpath strokeWidth="0.3mm" route={[{ x, y: y - r }, { x, y: y + r }]} /></>

// one switched 5 V output: gate resistor, MOSFET, flyback diode, plug. Drain, anode and plug pin 2 lie on one line, V5 reaches the group from below.
const Switch = ({ q, r, d, j, name, net, x, y, dy = 0, sx, sy }) => (
  <>
    <resistor name={r} resistance="100k" footprint="0603" pcbX={x - 20} pcbY={y + 1.4} pcbRotation={-90}
      schX={sx - 2} schY={sy - 1.4} schRotation={-90} connections={{ pin1: `net.ON_${net}`, pin2: "net.GND" }} />
    <mosfet name={q} channelType="n" mosfetMode="enhancement" footprint="sot23" supplierPartNumbers={{ jlcpcb: ["C20917"] }}
      pinLabels={{ pin1: "gate", pin2: "source", pin3: "drain" }} pcbX={x - 15} pcbY={y + 1.25} schX={sx} schY={sy}
      connections={{ gate: `net.ON_${net}`, source: "net.GND", drain: `net.NEG_${net}` }} />
    <via pcbX={x - 16.2} pcbY={y - 1.2} fromLayer="top" toLayer="bottom" holeDiameter="0.3mm" outerDiameter="0.6mm" connectsTo="net.GND" />
    <via pcbX={x - 15.2} pcbY={y - 1.2} fromLayer="top" toLayer="bottom" holeDiameter="0.3mm" outerDiameter="0.6mm" connectsTo="net.GND" />
    <diode name={d} footprint="sma" supplierPartNumbers={{ jlcpcb: ["C2480"] }} pinLabels={{ pin1: "cathode", pin2: "anode" }}
      pcbX={x - 8} pcbY={y - 0.75 - dy} pcbRotation={90} schX={sx + 2.2} schY={sy + 2.2} schRotation={90}
      connections={{ cathode: "net.V5", anode: `net.NEG_${net}` }} />
    <chip name={j} footprint="jlcpcb:C158012" supplierPartNumbers={{ jlcpcb: ["C158012"] }} pinLabels={{ pin1: "V5", pin2: "MINUS" }}
      schPinArrangement={{ leftSide: { direction: "top-to-bottom", pins: ["V5", "MINUS"] } }} schPinStyle={{ V5: { marginBottom: 0.6 } }}
      pcbX={x} pcbY={y} pcbRotation={-90} schX={sx + 4.8} schY={sy + 2.2} connections={{ V5: "net.V5", MINUS: `net.NEG_${net}` }} />
    <schematictext text={name} schX={sx + 5.4} schY={sy + 3.5} fontSize={0.24} />
    <silkscreentext text={name} pcbX={x - 3} pcbY={y + 7.6} fontSize="1.3mm" />
    <silkscreentext text="5V 1A MAX" pcbX={x - 5} pcbY={y + 5.6} fontSize="1.2mm" />
    <Plus x={x - 4.9} y={y - 1.25} r={0.6} />
    <Minus x={x - 4.9} y={y + 1.25} r={0.6} />
  </>
)

export default () => (
  <board width="96mm" height="64mm" borderRadius="3mm" thickness="1.6mm" solderMaskColor="green"
    minTraceWidth="0.2mm" nominalTraceWidth="0.25mm" minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm">
    <net name="V5" isPowerNet nominalTraceWidth="0.8mm" />
    <net name="GND" isGroundNet nominalTraceWidth="0.5mm" />
    <net name="V3V3" isPowerNet nominalTraceWidth="0.4mm" />
    <net name="BRAIN_5V" isPowerNet nominalTraceWidth="0.6mm" />
    <net name="NEG_PUMP" nominalTraceWidth="1mm" />
    <net name="NEG_RELEASE" nominalTraceWidth="1mm" />

    {/* supply: the wire openings look out over the left edge, plus is the lower one. This part opens upwards (+y) at 0 degrees, 5.6 mm from its pins */}
    <chip name="J3" footprint="jlcpcb:C8465" supplierPartNumbers={{ jlcpcb: ["C8465"] }} pinLabels={{ pin1: "V5", pin2: "GND" }}
      schPinArrangement={{ rightSide: { direction: "top-to-bottom", pins: ["V5", "GND"] } }}
      pcbX={-41.8} pcbY={-5} pcbRotation={90} schX={-11.5} schY={6.5} connections={{ V5: "net.V5", GND: "net.GND" }} />
    <capacitor name="C1" capacitance="1000uF" polarized footprint="jlcpcb:C338175" supplierPartNumbers={{ jlcpcb: ["C338175"] }}
      pcbX={-27} pcbY={-8} schX={-8.5} schY={6.2} schRotation={-90} connections={{ pin1: "net.V5", pin2: "net.GND" }} />
    <diode name="D1" footprint="sma" supplierPartNumbers={{ jlcpcb: ["C2480"] }} pinLabels={{ pin1: "cathode", pin2: "anode" }}
      pcbX={-12} pcbY={20} pcbRotation={-90} schX={-5.5} schY={7.2} schRotation={0} connections={{ cathode: "net.BRAIN_5V", anode: "net.V5" }} />

    {/* brain: XIAO ESP32-C3 in two sockets, USB at the upper edge */}
    <pinheader name="J1" pinCount={7} gender="female" footprint="pinrow7_female" supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["D0", "D1", "D2", "D3", "D4", "D5", "D6"]} pinAttributes={free("D0", "D6")}
      pcbX={-36.62} pcbY={21} pcbRotation={-90} schX={-11.5} schY={-0.4}
      connections={{ D1: "net.CARD", D2: "net.ON_PUMP", D3: "net.ON_RELEASE", D4: "net.SDA", D5: "net.SCL" }} />
    <pinheader name="J2" pinCount={7} gender="female" footprint="pinrow7_female" supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["V5", "GND", "V3V3", "D10", "D9", "D8", "D7"]} pinAttributes={free("D10", "D9", "D8", "D7")}
      pcbX={-21.38} pcbY={21} pcbRotation={-90} schX={-11.5} schY={3}
      connections={{ V5: "net.BRAIN_5V", GND: "net.GND", V3V3: "net.V3V3" }} />

    {/* card sensor: a socket, so that no servo plug fits on it */}
    <pinheader name="J9" pinCount={3} gender="female" footprint="pinrow3_female" supplierPartNumbers={{ jlcpcb: ["C541850"] }}
      pinLabels={["3V3", "GND", "OUT"]} pcbX={-44.5} pcbY={14} pcbRotation={-90} schX={-11.5} schY={-3.6}
      connections={{ "3V3": "net.V3V3", GND: "net.GND", OUT: "net.CARD" }} />

    {/* servo driver */}
    <chip name="U2" footprint="jlcpcb:C92206" supplierPartNumbers={{ jlcpcb: ["C92206"] }} manufacturerPartNumber="PCA9685PW"
      pinLabels={{ pin1: "A0", pin2: "A1", pin3: "A2", pin4: "A3", pin5: "A4", pin6: "LED0", pin7: "LED1", pin8: "LED2", pin9: "LED3", pin10: "LED4",
        pin11: "LED5", pin12: "LED6", pin13: "LED7", pin14: "VSS", pin15: "LED8", pin16: "LED9", pin17: "LED10", pin18: "LED11", pin19: "LED12",
        pin20: "LED13", pin21: "LED14", pin22: "LED15", pin23: "OE", pin24: "A5", pin25: "EXTCLK", pin26: "SCL", pin27: "SDA", pin28: "VDD" }}
      pinAttributes={free("LED5", "LED6", "LED7", "LED8", "LED9", "LED10", "LED11", "LED12", "LED13", "LED14", "LED15")}
      schPinArrangement={{
        leftSide: { direction: "top-to-bottom", pins: ["VDD", "SDA", "SCL", "OE", "EXTCLK", "A0", "A1", "A2", "A3", "A4", "A5", "VSS"] },
        rightSide: { direction: "top-to-bottom", pins: ["LED0", "LED1", "LED2", "LED3", "LED4", "LED5", "LED6", "LED7", "LED8", "LED9", "LED10", "LED11", "LED12", "LED13", "LED14", "LED15"] },
      }} schWidth={2.6}
      pcbX={4} pcbY={-6} pcbRotation={0} schX={0} schY={0}
      connections={{ VDD: "net.V3V3", VSS: "net.GND", SDA: "net.SDA", SCL: "net.SCL", OE: "net.GND", EXTCLK: "net.GND",
        A0: "net.GND", A1: "net.GND", A2: "net.GND", A3: "net.GND", A4: "net.GND", A5: "net.GND",
        LED0: "net.PWM_BASE", LED1: "net.PWM_SHOULDER", LED2: "net.PWM_ELBOW", LED3: "net.PWM_WRIST", LED4: "net.PWM_LIFT" }} />
    <capacitor name="C2" capacitance="100nF" footprint="0603" pcbX={-4} pcbY={-3} pcbRotation={180}
      schX={-6.2} schY={3.3} schRotation={-90} connections={{ pin1: "net.V3V3", pin2: "net.GND" }} />
    <capacitor name="C3" capacitance="10uF" footprint="0805" pcbX={-4} pcbY={-6} pcbRotation={180}
      schX={-7.6} schY={3.3} schRotation={-90} connections={{ pin1: "net.V3V3", pin2: "net.GND" }} />
    <resistor name="R1" resistance="4.7k" footprint="0603" pcbX={-2.5} pcbY={2} pcbRotation={-90}
      schX={-4.2} schY={3.2} schRotation={-90} connections={{ pin1: "net.V3V3", pin2: "net.SDA" }} />
    <resistor name="R2" resistance="4.7k" footprint="0603" pcbX={1.5} pcbY={2} pcbRotation={-90}
      schX={-2.7} schY={3.2} schRotation={-90} connections={{ pin1: "net.V3V3", pin2: "net.SCL" }} />

    {/* five servo plugs, GND at the board edge */}
    {SERVOS.map((name, i) => (
      <resistor key={`R${3 + i}`} name={`R${3 + i}`} resistance="220" footprint="0603" pcbX={servoX(i)} pcbY={-15.5} pcbRotation={-90}
        schX={5} schY={4.6 - 2.4 * i} connections={{ pin1: `net.PWM_${name}`, pin2: `J${4 + i}.SIGNAL` }} />
    ))}
    {SERVOS.map((name, i) => (
      <pinheader key={`J${4 + i}`} name={`J${4 + i}`} pinCount={3} gender="male" footprint="pinrow3" supplierPartNumbers={{ jlcpcb: ["C49257"] }}
        pinLabels={["GND", "5V", "SIGNAL"]} pcbX={servoX(i)} pcbY={-25.96} pcbRotation={90} schX={8} schY={4.8 - 2.4 * i}
        schFacingDirection="left"
        connections={{ GND: "net.GND", "5V": "net.V5" }} />
    ))}
    {SERVOS.map((name, i) => <schematictext key={`word ${name}`} text={name} schX={8.6} schY={4.8 - 2.4 * i} anchor="left" fontSize={0.24} />)}
    <schematictext text="SUPPLY IN 5 V 6 A" schX={-11.5} schY={7.6} fontSize={0.24} />
    <schematictext text="BRAIN, XIAO ESP32-C3" schX={-11.5} schY={4.5} fontSize={0.24} />
    <schematictext text="CARD SENSOR" schX={-11.5} schY={-2.6} fontSize={0.24} />
    {SERVOS.map((name, i) => <silkscreentext key={name} text={name} pcbX={servoX(i)} pcbY={-20} fontSize="1.3mm" />)}

    {/* pump and valve */}
    <Switch q="Q1" r="R8" d="D2" j="J10" name="VACUUM PUMP" net="PUMP" x={43} y={16} sx={12} sy={3} />
    <Switch q="Q2" r="R9" d="D3" j="J11" name="RELEASE VALVE" net="RELEASE" x={43} y={2} dy={1} sx={12} sy={-3.5} />

    <silkscreentext text="CARD ROBOT ARM" pcbX={9} pcbY={27} fontSize="2mm" />
    <silkscreentext text="SUPPLY IN" pcbX={-38.5} pcbY={-13} fontSize="1.6mm" />
    <silkscreentext text="5V ONLY 6A MAX" pcbX={-37} pcbY={-15.6} fontSize="1.3mm" />
    <Plus x={-34.5} y={-7.54} r={1} />
    <Minus x={-34.5} y={-2.46} r={1} />
    <silkscreentext text="CARD SENSOR" pcbX={-41} pcbY={7.5} fontSize="1.2mm" />
    <hole name="H1" diameter="3.2mm" pcbX={-44} pcbY={28} />
    <hole name="H2" diameter="3.2mm" pcbX={44} pcbY={28} />
    <hole name="H3" diameter="3.2mm" pcbX={-44} pcbY={-28} />
    <hole name="H4" diameter="3.2mm" pcbX={44} pcbY={-28} />

    <copperpour layer="top" connectsTo="net.V5" outline={[
      { x: -47.2, y: 3 }, { x: -19, y: 3 }, { x: -19, y: -18 }, { x: 32, y: -18 }, { x: 32, y: 21 }, { x: 47.2, y: 21 },
      { x: 47.2, y: -23.5 }, { x: 39.5, y: -23.5 }, { x: 39.5, y: -31.2 }, { x: -39.5, y: -31.2 }, { x: -39.5, y: -23.5 }, { x: -47.2, y: -23.5 }]} />
    <copperpour layer="top" connectsTo="net.GND" outline={[{ x: 21, y: 21 }, { x: 31.2, y: 21 }, { x: 31.2, y: -2 }, { x: 21, y: -2 }]} />
    <copperpour layer="bottom" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" />
  </board>
)
