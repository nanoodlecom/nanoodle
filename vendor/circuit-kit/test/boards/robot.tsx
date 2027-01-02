export const plugIn = [XIAO]
export const ratings = { C50506: { supply: [2.7, 10.8], mA: 900, from: "datasheet" }, V6: { mA: 2000 }, J4: { mA: 400 }, J5: { mA: 400 } }
const DRV = { pin1: "SLEEP", pin2: "AOUT1", pin3: "AISEN", pin4: "AOUT2", pin5: "BOUT2", pin6: "BISEN", pin7: "BOUT1", pin8: "FAULT", pin9: "BIN1", pin10: "BIN2", pin11: "VCP", pin12: "VM", pin13: "GND", pin14: "VINT", pin15: "AIN2", pin16: "AIN1", pin17: "EP" }
export default () => (
  <board width="60mm" height="50mm" borderRadius="4mm" {...WIRES}>
    {Nets(["V6", "1mm"], ["V3V3", "0.3mm"], ["GND", "0.8mm"])}
    {Xiao(-14, 13, { D0: "net.LINE1", D1: "net.LINE2", D2: "net.NFAULT", D3: "net.NSLEEP", D10: "net.IN1", D9: "net.IN2", D8: "net.IN3", D7: "net.IN4", GND: "net.GND", V3V3: "net.V3V3" })}
    {Chip("U1", "C50506", DRV, 6, -4, 0, { SLEEP: "net.NSLEEP", AOUT1: "net.MA1", AISEN: "net.GND", AOUT2: "net.MA2", BOUT2: "net.MB2", BISEN: "net.GND", BOUT1: "net.MB1", FAULT: "net.NFAULT", BIN1: "net.IN3", BIN2: "net.IN4", VCP: "net.VCP", VM: "net.V6", GND: "net.GND", VINT: "net.VINT", AIN2: "net.IN2", AIN1: "net.IN1", EP: "net.GND" })}
    {C("C1", "10nF", 12, -8, 0, "net.VCP", "net.V6")}
    {C("C2", "2.2uF", 12, -4, 0, "net.VINT", "net.GND")}
    {C("C3", "10uF", 12, 0, 0, "net.V6", "net.GND", "0805")}
    {R("R1", "10k", -2, -8, 90, "net.NFAULT", "net.V3V3")}
    {R("R2", "47k", -2, -1, 90, "net.NSLEEP", "net.GND")}
    {Chip("J3", "C8465", TERMINAL, 24, 12, -90, { POS: "net.V6", NEG: "net.GND" })}
    {C("C4", "1000uF", 10, 14, 0, "net.V6", "net.GND", "jlcpcb:C338175", "C338175")}
    {Chip("J4", "C8465", { pin1: "MA1", pin2: "MA2" }, 24, -4, -90, { MA1: "net.MA1", MA2: "net.MA2" })}
    {Chip("J5", "C8465", { pin1: "MB1", pin2: "MB2" }, 13, -19, 180, { MB1: "net.MB1", MB2: "net.MB2" })}
    {[1, 2].map((n) => Pins("J" + (n + 5), "C49257", ["OUT", "POWER", "GND"], -30 + 11 * n, -21, 0, { OUT: "net.LINE" + n, POWER: "net.V3V3", GND: "net.GND" }))}
    {Hole("H1", -26, 21)}{Hole("H2", 26, -21)}
    {Ground}
  </board>
)
