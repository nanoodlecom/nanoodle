export const plugIn = [XIAO]
export const ratings = { C910544: { supply: [2.5, 5.5], mA: 350, from: "datasheet page 4" } }
const AMP = { pin1: "DIN", pin2: "GAIN", pin3: "G_A", pin4: "SD", pin5: "N_A", pin6: "N_B", pin7: "VDD_A", pin8: "VDD_B", pin9: "OUTP", pin10: "OUTN", pin11: "G_B", pin12: "N_C", pin13: "N_D", pin14: "LRCLK", pin15: "G_C", pin16: "BCLK", pin17: "EP" }
const MIC = { pin1: "VDD", pin2: "LR", pin3: "CLK", pin4: "DATA", pin5: "G_A", pin6: "G_B", pin7: "G_C", pin8: "G_D" }
export default () => (
  <board width="50mm" height="44mm" borderRadius="3mm" {...WIRES}>
    {Nets(["V5", "0.5mm"], ["V3V3", "0.3mm"], ["GND", "0.5mm"])}
    {Xiao(-12, 10, { D0: "net.BCLK", D1: "net.LRCLK", D2: "net.SOUND", D3: "net.MUTE", D4: "net.UP", D5: "net.DOWN", D6: "net.PLAY", D9: "net.MIC_CLK", D10: "net.MIC_DATA", V5: "net.V5", GND: "net.GND", V3V3: "net.V3V3" })}
    {Chip("U1", "C910544", AMP, 8, 0, 0, { DIN: "net.SOUND", GAIN: "net.GND", G_A: "net.GND", SD: "net.MUTE", VDD_A: "net.V5", VDD_B: "net.V5", OUTP: "net.SPK_P", OUTN: "net.SPK_N", G_B: "net.GND", LRCLK: "net.LRCLK", G_C: "net.GND", BCLK: "net.BCLK", EP: "net.GND" }, ["N_A", "N_B", "N_C", "N_D"])}
    {C("C1", "10uF", 14, -4, 90, "net.V5", "net.GND", "0805")}
    {C("C2", "100nF", 11, -5, 90, "net.V5", "net.GND")}
    {R("R1", "100k", 3, -5, 90, "net.MUTE", "net.GND")}
    {Chip("J3", "C8465", { pin1: "SPK_P", pin2: "SPK_N" }, 19, 8, -90, { SPK_P: "net.SPK_P", SPK_N: "net.SPK_N" })}
    {Chip("MK1", "C51928215", MIC, 8, 15, 0, { VDD: "net.V3V3", LR: "net.GND", CLK: "net.MIC_CLK", DATA: "net.MIC_DATA", G_A: "net.GND", G_B: "net.GND", G_C: "net.GND", G_D: "net.GND" })}
    {C("C3", "100nF", 3, 18, 90, "net.V3V3", "net.GND")}
    {Key("SW1", -16, -16, 0, "net.DOWN", "net.GND")}
    {Key("SW2", 0, -16, 0, "net.PLAY", "net.GND")}
    {Key("SW3", 16, -16, 0, "net.UP", "net.GND")}
    {Hole("H1", -8, -8)}{Hole("H2", 21, -8)}
    {Ground}<copperpour layer="top" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" />
  </board>
)
