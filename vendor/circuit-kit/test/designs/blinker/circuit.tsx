// Two LEDs take turns about once a second. NE555 timer, 5 V. Parts, values and wires as in figure 7.4 of the book.

// What the chip takes, read in the datasheet of exactly this part (Texas Instruments SLFS022K).
export const ratings = {
  C7593: { supply: [4.5, 16], mA: 6, from: "NE555, table 5.3: supply 4.5 to 16 V. Table 5.5: 6 mA at most at 5 V, output low, without load" },
}

export default () => (
  <board width="52mm" height="32mm" borderRadius="3mm" thickness="1.6mm" solderMaskColor="green"
    minTraceWidth="0.25mm" nominalTraceWidth="0.25mm" minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm">
    <net name="V5" isPowerNet nominalTraceWidth="0.5mm" />
    <net name="GND" isGroundNet nominalTraceWidth="0.5mm" />

    {/* supply: the wire openings look out over the left edge, plus is the lower one. This part opens upwards (+y) at 0 degrees, 5.6 mm from its pins */}
    <chip name="J1" footprint="jlcpcb:C8465" supplierPartNumbers={{ jlcpcb: ["C8465"] }}
      pinLabels={{ pin1: "V5", pin2: "GND" }} schPinArrangement={{ rightSide: { direction: "top-to-bottom", pins: ["V5", "GND"] } }}
      pcbX={-20} pcbY={0} pcbRotation={90} schX={-5.2} schY={0} connections={{ V5: "net.V5", GND: "net.GND" }} />

    {/* timer */}
    <chip name="U1" footprint="jlcpcb:C7593" supplierPartNumbers={{ jlcpcb: ["C7593"] }} manufacturerPartNumber="NE555DR"
      pinLabels={{ pin1: "GND", pin2: "TRIG", pin3: "OUT", pin4: "RESET", pin5: "CTRL", pin6: "THRES", pin7: "DISCH", pin8: "VCC" }}
      schPinArrangement={{
        leftSide: { direction: "top-to-bottom", pins: ["DISCH", "THRES", "TRIG"] },
        topSide: { direction: "left-to-right", pins: ["RESET", "VCC"] },
        rightSide: { direction: "top-to-bottom", pins: ["OUT"] },
        bottomSide: { direction: "left-to-right", pins: ["GND", "CTRL"] },
      }}
      schPinStyle={{ DISCH: { marginBottom: 1.6 }, THRES: { marginBottom: 0.5 }, RESET: { marginRight: 0.8 }, GND: { marginRight: 0.8 } }}
      schWidth={2.6} schHeight={4}
      pcbX={0} pcbY={-3} pcbRotation={0} schX={1.5} schY={0}
      connections={{ GND: "net.GND", TRIG: "U1.THRES", RESET: "net.V5", VCC: "net.V5" }} />

    {/* timing: R1, R2, C1 from supply to ground */}
    <resistor name="R1" resistance="10k" footprint="0805" pcbX={-6} pcbY={4} pcbRotation={0}
      schX={-1.6} schY={2.2} schRotation={-90} connections={{ pin1: "net.V5", pin2: "U1.DISCH" }} />
    <resistor name="R2" resistance="68k" footprint="0805" pcbX={-1} pcbY={4} pcbRotation={0}
      schX={-1.6} schY={0.3} schRotation={-90} connections={{ pin1: "R1.pin2", pin2: "U1.THRES" }} />
    <capacitor name="C1" capacitance="10uF" footprint="0805"
      pcbX={5.5} pcbY={4} pcbRotation={0} schX={-1.6} schY={-2.2} schRotation={-90} connections={{ pin1: "R2.pin2", pin2: "net.GND" }} />
    <capacitor name="C2" capacitance="10nF" footprint="0603" pcbX={6} pcbY={-1} pcbRotation={0}
      schX={2} schY={-3.6} schRotation={-90} connections={{ pin1: "U1.CTRL", pin2: "net.GND" }} />

    {/* the two LEDs, in turn: green while OUT is low, red while OUT is high */}
    <resistor name="R4" resistance="330" footprint="0805" pcbX={13} pcbY={4} pcbRotation={0}
      schX={4.6} schY={3.2} schRotation={-90} connections={{ pin1: "net.V5", pin2: "LED2.anode" }} />
    <led name="LED2" color="green" footprint="led0805" supplierPartNumbers={{ jlcpcb: ["C2297"] }} pinLabels={{ pin1: "anode", pin2: "cathode" }}
      pcbX={18.5} pcbY={4} pcbRotation={0} schX={4.6} schY={1.6} schRotation={-90} connections={{ cathode: "U1.OUT" }} />
    <resistor name="R3" resistance="330" footprint="0805" pcbX={13} pcbY={-7} pcbRotation={0}
      schX={4.6} schY={-1.2} schRotation={-90} connections={{ pin1: "U1.OUT", pin2: "LED1.anode" }} />
    <led name="LED1" color="red" footprint="led0603" supplierPartNumbers={{ jlcpcb: ["C2286"] }} pinLabels={{ pin1: "anode", pin2: "cathode" }}
      pcbX={18.5} pcbY={-7} pcbRotation={0} schX={4.6} schY={-2.8} schRotation={-90} connections={{ cathode: "net.GND" }} />

    {/* + and - beside the terminal, drawn as lines: printed letters of this kind come out too small */}
    <silkscreenpath strokeWidth="0.3mm" route={[{ x: -14.3, y: -2.54 }, { x: -12.3, y: -2.54 }]} />
    <silkscreenpath strokeWidth="0.3mm" route={[{ x: -13.3, y: -3.54 }, { x: -13.3, y: -1.54 }]} />
    <silkscreenpath strokeWidth="0.3mm" route={[{ x: -14.3, y: 2.54 }, { x: -12.3, y: 2.54 }]} />
    <silkscreentext text="5V DC" pcbX={-20.5} pcbY={-7.5} fontSize="1.4mm" />
    <silkscreentext text="TWO-LED FLASHER" pcbX={1} pcbY={11.5} fontSize="1.6mm" />
    <hole name="H1" diameter="3.2mm" pcbX={-22} pcbY={12} />
    <hole name="H2" diameter="3.2mm" pcbX={22} pcbY={12} />
    <hole name="H3" diameter="3.2mm" pcbX={-22} pcbY={-12} />
    <hole name="H4" diameter="3.2mm" pcbX={22} pcbY={-12} />
    <copperpour layer="bottom" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" />
  </board>
)
