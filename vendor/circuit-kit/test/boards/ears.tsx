export const plugIn = [XIAO]
export const ratings = { C5656610: { supply: [1.65, 3.63], mA: 1, from: "datasheet" } }
const MIC = { pin1: "WS", pin2: "LR", pin3: "GND", pin4: "SCK", pin5: "VDD", pin6: "SD" }
export default () => (
  <board width="60mm" height="40mm" borderRadius="3mm" {...WIRES}>
    {Nets(["V3V3", "0.3mm"], ["GND", "0.5mm"])}
    {Xiao(0, 8, { D0: "net.WS", D1: "net.SCK", D2: "net.SD", D3: "net.KEY", GND: "net.GND", V3V3: "net.V3V3" })}
    {[1, 2].map((n) => Chip("MK" + n, "C5656610", MIC, n === 1 ? -22 : 22, -10, 0, { WS: "net.WS", LR: n === 1 ? "net.GND" : "net.V3V3", GND: "net.GND", SCK: "net.SCK", VDD: "net.V3V3", SD: "net.SD" }))}
    {[1, 2].map((n) => C("C" + n, "100nF", n === 1 ? -22 : 22, -5, 0, "net.V3V3", "net.GND"))}
    {R("R1", "100k", 6, -12, 90, "net.SD", "net.GND")}
    {Key("SW1", 0, -15, 0, "net.KEY", "net.GND")}
    {Hole("H1", -25, 15)}{Hole("H2", 25, 15)}
    {Ground}
  </board>
)
