export const plugIn = [{ ref: "M1", what: "flat cable to the controller at the ear", plugsInto: ["J1"], w: 26, h: 2.5, tall: 10 }]
const N = 18, at = (n) => { const a = (n / N) * 2 * Math.PI; return [Number((32 + 17 * Math.cos(a)).toFixed(2)), Number((17 * Math.sin(a)).toFixed(2)), Number((32 + 11.5 * Math.cos(a)).toFixed(2)), Number((11.5 * Math.sin(a)).toFixed(2)), Math.abs(Math.cos(a)) > Math.abs(Math.sin(a)) ? (Math.cos(a) > 0 ? 0 : 180) : Math.sin(a) > 0 ? 90 : -90] }
const ring = (cx, from, to) => Array.from({ length: 25 }, (_, i) => { const a = ((from + ((to - from) * i) / 24) * Math.PI) / 180; return { x: Number((cx + 22 * Math.cos(a)).toFixed(2)), y: Number((22 * Math.sin(a)).toFixed(2)) } })
export default () => (
  <board outline={[...ring(-32, 6.525, 353.475), ...ring(32, 186.525, 533.475)]} {...WIRES}>
    {Nets(["GND", "0.3mm"])}
    <pinheader name="J1" doNotPlace pinCount={20} doubleRow gender="male" footprint="pinrow20_rows2" pinLabels={[...Array.from({ length: N }, (_, n) => "L" + n), "G_A", "G_B"]} pcbX={-32} pcbY={0} schX={-16} schY={0} connections={{ ...Object.fromEntries(Array.from({ length: N }, (_, n) => ["L" + n, "net.L" + n])), G_A: "net.GND", G_B: "net.GND" }} />
    {Array.from({ length: N }, (_, n) => { const [x, y, rx, ry, turn] = at(n); return [Red("D" + (n + 1), x, y, turn, "net.A" + n, "net.GND"), R("R" + (n + 1), "330", rx, ry, turn, "net.L" + n, "net.A" + n)] })}
    {Ground}
  </board>
)
