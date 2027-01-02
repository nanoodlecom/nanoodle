export const plugIn = [{ ref: "U9", what: "Seeed Studio XIAO RP2040", mfr: "102010428", plugsInto: ["J1", "J2"] }, { ref: "M1", what: "motor A", plugsInto: ["J4"], w: 5.1, h: 2.6, tall: 14 }, { ref: "M2", what: "motor B", plugsInto: ["J5"], w: 5.1, h: 2.6, tall: 14 }]
export const ratings = { V6: { mA: 3000 }, J4: { mA: 1200 }, J5: { mA: 1200 }, C141517: { supply: [2.7, 13.5], mA: 5 } }
export default () => (
  <board width="56mm" height="44mm" borderRadius="3mm" minTraceWidth="0.25mm" nominalTraceWidth="0.25mm" minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm">
    <net name="V6" isPowerNet nominalTraceWidth="1.2mm" /><net name="GND" isGroundNet nominalTraceWidth="0.8mm" /><net name="V3V3" isPowerNet nominalTraceWidth="0.3mm" />
    {["AP", "AN", "BP", "BN"].map((n) => <net name={n} nominalTraceWidth="0.8mm" />)}
    <pinheader name="J1" pinCount={7} gender="female" footprint="pinrow7_female" supplierPartNumbers={{ jlcpcb: ["C2832270"] }} pinLabels={["D0", "D1", "D2", "D3", "D4", "D5", "D6"]} pinAttributes={free("D6")} pcbX={-7.62} pcbY={10} pcbRotation={-90} schX={-5} schY={1} />
    <pinheader name="J2" pinCount={7} gender="female" footprint="pinrow7_female" supplierPartNumbers={{ jlcpcb: ["C2832270"] }} pinLabels={["V5", "GND", "V3V3", "D10", "D9", "D8", "D7"]} pinAttributes={free("V5", "D10", "D9", "D8", "D7")} pcbX={7.62} pcbY={10} pcbRotation={-90} schX={-5} schY={-2} connections={{ GND: "net.GND", V3V3: "net.V3V3" }} />
    <chip name="J3" footprint="jlcpcb:C8465" supplierPartNumbers={{ jlcpcb: ["C8465"] }} pinLabels={{ pin1: "V6", pin2: "GND" }} pcbX={-22} pcbY={-8} pcbRotation={90} schX={-9} connections={{ V6: "net.V6", GND: "net.GND" }} />
    <chip name="U1" footprint="jlcpcb:C141517" supplierPartNumbers={{ jlcpcb: ["C141517"] }} pcbX={2.39} pcbY={-9.02} schX={5} schY={0}
      pinLabels={{ pin1: "AO1A", pin2: "AO1B", pin3: "PGND1A", pin4: "PGND1B", pin5: "AO2A", pin6: "AO2B", pin7: "BO2A", pin8: "BO2B", pin9: "PGND2A", pin10: "PGND2B", pin11: "BO1A", pin12: "BO1B", pin13: "VMB", pin14: "VMC", pin15: "PWMB", pin16: "BINB", pin17: "BINA", pin18: "GND", pin19: "STBY", pin20: "VCC", pin21: "AINA", pin22: "AINB", pin23: "PWMA", pin24: "VMA" }}
      connections={{ AO1A: "net.AP", AO1B: "net.AP", AO2A: "net.AN", AO2B: "net.AN", BO1A: "net.BP", BO1B: "net.BP", BO2A: "net.BN", BO2B: "net.BN", PGND1A: "net.GND", PGND1B: "net.GND", PGND2A: "net.GND", PGND2B: "net.GND", GND: "net.GND", VMA: "net.V6", VMB: "net.V6", VMC: "net.V6", VCC: "net.V3V3", STBY: "net.V3V3", PWMA: "J1.D0", AINA: "J1.D1", AINB: "J1.D2", PWMB: "J1.D3", BINA: "J1.D4", BINB: "J1.D5" }} />
    <capacitor name="C1" capacitance="10uF" footprint="0805" pcbX={-9} pcbY={-9} pcbRotation={90} schX={-4} schY={5} connections={{ pin1: "net.V6", pin2: "net.GND" }} />
    <capacitor name="C2" capacitance="100nF" footprint="0603" pcbX={12} pcbY={-2} schX={-2} schY={5} connections={{ pin1: "net.V3V3", pin2: "net.GND" }} />
    <pinheader name="J4" doNotPlace pinCount={2} gender="male" footprint="pinrow2" pinLabels={["P", "N"]} pcbX={24} pcbY={-4} pcbRotation={90} schX={12} schY={2} connections={{ P: "net.AP", N: "net.AN" }} />
    <pinheader name="J5" doNotPlace pinCount={2} gender="male" footprint="pinrow2" pinLabels={["P", "N"]} pcbX={24} pcbY={-14} pcbRotation={90} schX={12} schY={-2} connections={{ P: "net.BP", N: "net.BN" }} />
    <copperpour layer="bottom" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" />
  </board>)
