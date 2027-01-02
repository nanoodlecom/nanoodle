# Writing a circuit

You write one TSX file. An engine runs it, checks it, lays the wires when the rest is right, and returns a report. When a check fails, you repair the code: move, turn or exchange parts, and never leave out what was asked for.

Answer with the code only. No imports, no network, no files. Plain JavaScript such as `map` is fine.

## The file

```
export const plugIn = [ ... ]          // only when something is plugged in by hand
export const ratings = { ... }         // what chips and LEDs take, read in their datasheets
export default () => ( <board ...> parts, nets, holes </board> )
```

## Rules

1. Every part has a unique `name`: R1, C1, D1, Q1, U1, SW1, J1.
2. Every part has a place on the board: `pcbX`, `pcbY`, `pcbRotation`. Numbers are mm. 0,0 is the middle of the board, x goes right, y goes up, you look at the top. The place is the middle of the part. `pcbRotation` turns counterclockwise, in steps of 90.
3. In a printed case the board lies flat, parts up, also in a tall object. So a tall, slim object needs a small board, and a light for its top goes to the middle. All parts go on the top. Leave 2 mm between parts, 3 mm around chips with fine pads and around sockets, and 1 mm to the board edge.
4. Every part has a place in the schematic: `schX`, `schY`, `schRotation`. See "Schematic".
5. Every pin is wired, or marked as free. A light or a part with no wire does nothing and fails.
6. Every part that the factory places has a real part number. Resistors and ceramic capacitors up to 10uF get one by themselves from value and `footprint` (0402, 0603, 0805).
7. Never invent a module: use a part from the table or from the parts search, or a module that is sold, with its real name and pin order. Prefer a chip that the factory places.
8. Every LED has its own resistor, or each chain of LEDs in series has one.
9. The common return is called `GND`. Name supplies by their voltage: `V5`, `V3V3`, `V12`. Names start with a letter.

## Board

```
<board width="50mm" height="50mm" borderRadius="25mm" ...>        a circle: the radius is half the width
<board width="60mm" height="40mm" borderRadius="3mm" ...>         rounded corners
<board outline={[{ x: -30, y: -20 }, { x: 30, y: -20 }, { x: 0, y: 25 }]} ...>   any shape, no width or height
```

Always add `minTraceWidth="0.25mm" nominalTraceWidth="0.25mm" minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm"`.

- Mounting hole for M3: `<hole name="H1" diameter="3.2mm" pcbX={16} pcbY={13} />`. Keep its middle 4 mm from the board edge and 5 mm from parts.
- Ground under everything: `<copperpour layer="bottom" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" />`.
- Lettering: `<silkscreentext text="5V IN" pcbX={0} pcbY={17} fontSize="1.4mm" />`, 1.2 mm or more. A lone + or - is too small to print: draw it with `<silkscreenpath strokeWidth="0.25mm" route={[{ x: 4.4, y: 7 }, { x: 5.6, y: 7 }]} />`. Part names, pin names and polarity marks are printed by themselves.

## Wires

`connections={{ pin: target }}` on a part, or `<trace from="J2.V5" to="net.V5" />`. A target is `net.NAME` or `PART.pin`. Say each connection once. Wide copper for supplies:

```
<net name="V5" isPowerNet nominalTraceWidth="0.5mm" />
<net name="GND" isGroundNet nominalTraceWidth="0.5mm" />
```

Free pins: `pinAttributes={{ D2: { doNotConnect: true } }}`.

A supply of more than 1 A (3 A take copper 0.9 mm wide, 6 A 2.3 mm) comes in through a screw terminal, because a 2.54 mm pin takes 3 A at most, and has a big capacitor beside it. A copper area joins the terminal with every plug that it feeds, and GND goes back through its area on the bottom: `<copperpour layer="top" connectsTo="net.V5" outline={[{ x: -40, y: 5 }, { x: 40, y: 5 }, ...]} />`. `ratings` says what it gives.

## Voltage and current

The engine compares what each part gets with what it takes. The code says the limits from the datasheets, under the part number or the part name:

```
export const ratings = {
  C7593: { supply: [4.5, 16], mA: 6, from: "datasheet pages 4 and 6" }, // a chip: lowest and highest supply voltage, and what it draws
  C7371920: { volts: [2.8, 3.4], mA: 60, from: "datasheet page 3" }, // an LED: its voltage and the most it takes
  J3: { mA: 300 }, // something plugged in outside, such as a motor. Every such plug on a supply needs this
  V5: { mA: 1500 }, // a supply that gives more than a plain USB port's 500 mA
}
```

Write only numbers that you have read in the datasheet of exactly that part. If you do not know them, leave them out: the report then says "not checked", and a person looks. An invented number turns this check into a trap. The parts in the table below need no ratings.

- No part on a higher supply than it takes, also not through a resistor. Most sensors and microphones take 3.6 V at most: `V3V3`, never `V5`.
- A chip on 5 V must not send into a 3.3 V controller pin.
- All LEDs and parts on `V5` together stay below 500 mA, the controller's own 100 mA included, when the 5 V comes from USB.

## Pins and polarity

The pin numbers are those of the chosen part, and they differ between parts that look the same. On some LEDs pin 1 is the cathode, on others the anode. Always write `pinLabels` exactly as in the table.

| Part | Number | Element | footprint | pinLabels |
|---|---|---|---|---|
| LED warm white 0805, 3.3 V, 20 mA | C965820 | led | led0805 | 1 cathode, 2 anode |
| LED white 0603, 3 V, 20 mA | C2290 | led | led0603 | 1 anode, 2 cathode |
| LED red 0603, 2 V, 20 mA | C2286 | led | led0603 | 1 anode, 2 cathode |
| LED green 0805, 3 V, 20 mA | C2297 | led | led0805 | 1 anode, 2 cathode |
| LED blue 0805, 3 V, 20 mA | C2293 | led | led0805 | 1 anode, 2 cathode |
| LED candle-warm 2835, 3 V, 60 mA | C7371920 | led | jlcpcb:C7371920 | 1 anode, 2 cathode |
| Colour LED with data line, WS2812B, 5 V | C52917433 | chip | jlcpcb:C52917433 | 1 VDD, 2 DOUT, 3 GND, 4 DIN |
| N-MOSFET AO3400A, opens fully at 3.3 V, 2 A | C20917 | mosfet | sot23 | 1 gate, 2 source, 3 drain |
| P-MOSFET AO3401A | C15127 | mosfet | sot23 | 1 gate, 2 source, 3 drain |
| NPN transistor MMBT3904, 100 mA | C20526 | transistor | sot23 | 1 base, 2 emitter, 3 collector |
| Schottky diode SS14, 1 A | C2480 | diode | sma | 1 cathode, 2 anode |
| Regulator AMS1117-3.3, 5 V to 3.3 V | C6186 | chip | jlcpcb:C6186 | 1 GND, 2 VOUT, 3 VIN, 4 TAB |
| PDM microphone IMP34DT05, 3.3 V, sound from above | C2969844 | chip | jlcpcb:C2969844 | 1 VDD, 2 LR, 3 CLK, 4 DOUT, 5 G_A, 6 G_B, 7 G_C, 8 G_D |
| Servo or LED driver PCA9685, 16 outputs, I2C | C92206 | chip | jlcpcb:C92206 | 1 to 5 A0 to A4, 6 to 13 LED0 to LED7, 14 VSS, 15 to 22 LED8 to LED15, 23 OE, 24 A5, 25 EXTCLK, 26 SCL, 27 SDA, 28 VDD |
| Push button 5 mm | C318884 | pushbutton | jlcpcb:C318884 | 1 A1, 2 A2, 3 B1, 4 B2 |
| Capacitor 100uF 6.3 V | C15008 | capacitor | 1206 | |
| Capacitor 1000uF 16 V, 17.5 mm tall | C338175 | capacitor | jlcpcb:C338175 | 1 is + |
| Screw terminal for 2 wires, 10 A | C8465 | chip | jlcpcb:C8465 | your names |
| Male header 1x3 | C49257 | pinheader | pinrow3 | your names |
| Male header 1x4 | C492403 | pinheader | pinrow4 | your names |
| Female header 1x3 | C541850 | pinheader | pinrow3_female | your names |
| Female header 1x7 | C2832270 | pinheader | pinrow7_female | your names |
| Battery or supply socket JST PH, 2 pins | C173752 | chip | jlcpcb:C173752 | your names |

- Any other part: `<chip footprint="jlcpcb:C12345" supplierPartNumbers={{ jlcpcb: ["C12345"] }} pinLabels={{ pin1: "...", ... }} />`, with number and pins from the parts search. Names hold letters, digits and _; several ground pins are G_A, G_B, not GND1, GND2. Do not use `soic8` and the like: those pads are too narrow.
- `mosfet` needs `channelType="n" mosfetMode="enhancement"` (or `"p"`), `transistor` needs `type="npn"`. Do not write `schottky` on a diode: its symbol would be drawn backwards.
- A MOSFET gate needs 100k to GND (P type: to its source), so that it stays off while the controller starts.
- Regulator: TAB is VOUT too. Wire both to the same net, with 10uF at VIN and at VOUT.
- Button: A1 and A2 are joined inside, B1 and B2 as well. Wire one net to A1, the other to B1, and write `internallyConnectedPins={[["A1", "A2"], ["B1", "B2"]]}`. Then A2 and B2 need nothing.
- LED resistor: (supply − LED volts) ÷ 0.010 A. 5 V and a white LED: 150 to 180 Ω. A 3.3 V supply is too low for white, blue and warm white LEDs.
- A controller pin gives at most 10 mA. More LEDs go through a MOSFET.
- WS2812B: 100nF next to each, 100uF at the supply, DOUT of one to DIN of the next.
- JST PH socket and screw terminal: at `pcbRotation={0}` they open upwards (+y), 6.3 and 5.5 mm from `pcbY`; `{90}` turns the opening to the left, `{-90}` to the right. Put it at the board edge.
- Microphone: VDD to `V3V3` with 100nF and 1uF, LR and the G pins to GND. Nothing above its sound hole.
- PCA9685: VDD to `V3V3` with 100nF; VSS, OE, EXTCLK and A0 to A5 to GND; SDA and SCL each with 4.7k to `V3V3`.
- Motors, relays and other coils: a diode across the coil, cathode at the supply.
- A part that the person solders: add `doNotPlace`. It then needs no number.

## A module in sockets (Seeed XIAO and others)

A XIAO is not soldered to the board. It sits in two female 1x7 headers, and `plugIn` says so. Seen from above with the USB plug up:

```
        USB
 D0  o       o  V5         left socket  = ["D0", "D1", "D2", "D3", "D4", "D5", "D6"]
 D1  o       o  GND        right socket = ["V5", "GND", "V3V3", "D10", "D9", "D8", "D7"]
 D2  o       o  V3V3
 D3  o       o  D10        rows 15.24 mm apart, pins 2.54 mm
 D4  o       o  D9         the module covers 17.8 x 21 mm
 D5  o       o  D8
 D6  o       o  D7
```

- `pcbRotation={-90}` on both sockets puts pin 1 at the top. Module in the middle at x, y: left socket at `pcbX={x - 7.62}`, right socket at `pcbX={x + 7.62}`, both at `pcbY={y}`.
- `V5` is the 5 V from USB. All other pins are 3.3 V. D0 to D3 can measure voltages, D4 is SDA, D5 is SCL.
- Order numbers: XIAO RP2040 `102010428`, XIAO ESP32-C3 `113991054`, both with loose pins. Where nobody shall solder: `what: "Seeed Studio XIAO RP2040, pins already soldered", mfr: "102010630", tall: 15.5`, for the ESP32-C3 `102010633`.
- The module stands 14.5 mm above the board. Its USB plug sticks out 1.5 mm past the top end: turn that end to the board edge and leave room for the cable.
- Nothing that must be seen or touched goes under the module.
- `export const plugIn = [{ ref: "U1", what: "Seeed Studio XIAO RP2040", mfr: "102010428", plugsInto: ["J1", "J2"] }]`
- Another module: give its size as well, `w`, `h` and `tall` in mm, and name the socket pins in the order of its datasheet. The engine cannot check that order.
- `plugIn` says of every header with `doNotPlace` what goes on it, as in example 2.

## Schematic

People read it. One unit is about one short wire.

- Signals run left to right, supply on top, ground below. Controller sockets at the left.
- At least 2 units between small parts, 3 below each other, 4 beside parts with many pins.
- `schRotation={-90}` on a resistor puts pin 1 on top, on an LED the anode on top, on a transistor the collector on top. A MOSFET stands right without it: gate left, drain on top.
- A chip: `schPinArrangement={{ leftSide: { direction: "top-to-bottom", pins: ["VDD", "DIN"] }, rightSide: { direction: "top-to-bottom", pins: ["DOUT", "GND"] } }}`

## Example 1: lamp with a button, XIAO in sockets

```tsx
// A MOSFET switches three LEDs, and a button asks for attention.
const free = (...pins) => Object.fromEntries(pins.map((p) => [p, { doNotConnect: true }]))

export const plugIn = [{ ref: "U1", what: "Seeed Studio XIAO RP2040", mfr: "102010428", plugsInto: ["J1", "J2"] }]

export default () => (
  <board width="50mm" height="50mm" borderRadius="25mm" thickness="1.6mm" solderMaskColor="green"
    minTraceWidth="0.25mm" nominalTraceWidth="0.25mm" minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm"
    minTraceToPadEdgeClearance="0.15mm" minViaEdgeToPadEdgeClearance="0.15mm">
    <net name="V5" isPowerNet nominalTraceWidth="0.5mm" />
    <net name="GND" isGroundNet nominalTraceWidth="0.5mm" />

    <pinheader name="J1" pinCount={7} gender="female" footprint="pinrow7_female" supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["D0", "D1", "D2", "D3", "D4", "D5", "D6"]} pinAttributes={free("D2", "D3", "D4", "D5", "D6")}
      pcbX={-7.62} pcbY={4} pcbRotation={-90} schX={-5} schY={1} />
    <pinheader name="J2" pinCount={7} gender="female" footprint="pinrow7_female" supplierPartNumbers={{ jlcpcb: ["C2832270"] }}
      pinLabels={["V5", "GND", "V3V3", "D10", "D9", "D8", "D7"]} pinAttributes={free("V3V3", "D10", "D9", "D8", "D7")}
      pcbX={7.62} pcbY={4} pcbRotation={-90} schX={-5} schY={-2} />
    <trace from="J2.V5" to="net.V5" />
    <trace from="J2.GND" to="net.GND" />

    {[1, 2, 3].map((n) => (
      <resistor name={`R${n}`} resistance="150" footprint="0805"
        pcbX={-17} pcbY={1.5 - 4.5 * n} pcbRotation={180} schX={2 * n} schY={3} schRotation={-90}
        connections={{ pin1: "net.V5", pin2: `D${n}.anode` }} />
    ))}
    {[1, 2, 3].map((n) => (
      <led name={`D${n}`} color="white" footprint="led0805" supplierPartNumbers={{ jlcpcb: ["C965820"] }}
        pinLabels={{ pin1: "cathode", pin2: "anode" }}
        pcbX={-12.5} pcbY={1.5 - 4.5 * n} pcbRotation={180} schX={2 * n} schY={1} schRotation={-90}
        connections={{ cathode: "net.LEDS" }} />
    ))}

    <mosfet name="Q1" channelType="n" mosfetMode="enhancement" footprint="sot23" supplierPartNumbers={{ jlcpcb: ["C20917"] }}
      pinLabels={{ pin1: "gate", pin2: "source", pin3: "drain" }} pcbX={0} pcbY={-13} schX={4} schY={-2}
      connections={{ gate: "J1.D0", source: "net.GND", drain: "net.LEDS" }} />
    <resistor name="R4" resistance="100k" footprint="0603" pcbX={0} pcbY={-17} schX={2} schY={-3.2} schRotation={-90}
      connections={{ pin1: "Q1.gate", pin2: "net.GND" }} />

    <pushbutton name="SW1" footprint="jlcpcb:C318884" supplierPartNumbers={{ jlcpcb: ["C318884"] }}
      pinLabels={{ pin1: "A1", pin2: "A2", pin3: "B1", pin4: "B2" }} internallyConnectedPins={[["A1", "A2"], ["B1", "B2"]]}
      pcbX={14} pcbY={-10} schX={-1.5} schY={1.5} connections={{ A1: "J1.D1", B1: "net.GND" }} />

    <hole name="H1" diameter="3.2mm" pcbX={-16} pcbY={13} />
    <hole name="H2" diameter="3.2mm" pcbX={16} pcbY={13} />
    <copperpour layer="bottom" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" />
  </board>
)
```

## Example 2: colour LEDs and a motor switch, own board shape

```tsx
const free = (...pins) => Object.fromEntries(pins.map((p) => [p, { doNotConnect: true }]))

export const plugIn = [{ ref: "M1", what: "small 5 V DC motor on two wires", plugsInto: ["J3"], w: 5.1, h: 2.6, tall: 14 }]
export const ratings = { V5: { mA: 1000 }, J3: { mA: 300 } } // what the power supply gives and what the motor takes

export default () => (
  <board minTraceWidth="0.2mm" nominalTraceWidth="0.25mm" minViaHoleDiameter="0.3mm" minViaPadDiameter="0.6mm"
    outline={[{ x: -30, y: -15 }, { x: -25, y: -20 }, { x: 30, y: -20 }, { x: 30, y: 20 }, { x: -30, y: 20 }]}>
    <net name="V5" isPowerNet nominalTraceWidth="0.6mm" />
    <net name="GND" isGroundNet nominalTraceWidth="0.6mm" />

    <chip name="J1" footprint="jlcpcb:C173752" supplierPartNumbers={{ jlcpcb: ["C173752"] }}
      pinLabels={{ pin1: "V5", pin2: "GND" }} schPinArrangement={{ rightSide: { direction: "top-to-bottom", pins: ["V5", "GND"] } }}
      pcbX={-20} pcbY={13.6} schX={-8} schY={3} connections={{ V5: "net.V5", GND: "net.GND" }} />
    <capacitor name="C1" capacitance="100uF" footprint="1206" supplierPartNumbers={{ jlcpcb: ["C15008"] }}
      pcbX={-20} pcbY={2} schX={-5} schY={2.6} schRotation={-90} connections={{ pin1: "net.V5", pin2: "net.GND" }} />
    <pinheader name="J2" pinCount={3} gender="male" footprint="pinrow3" supplierPartNumbers={{ jlcpcb: ["C49257"] }}
      pinLabels={["DATA", "MOTOR", "GND"]} pcbX={-20} pcbY={-10} schX={-8} schY={-2} connections={{ GND: "net.GND" }} />

    {[1, 2].map((n) => (
      <chip name={`U${n}`} footprint="jlcpcb:C52917433" supplierPartNumbers={{ jlcpcb: ["C52917433"] }}
        pinLabels={{ pin1: "VDD", pin2: "DOUT", pin3: "GND", pin4: "DIN" }} pinAttributes={n === 2 ? free("DOUT") : {}}
        schPinArrangement={{ leftSide: { direction: "top-to-bottom", pins: ["VDD", "DIN"] }, rightSide: { direction: "top-to-bottom", pins: ["DOUT", "GND"] } }}
        pcbX={-16 + 14 * n} pcbY={12} schX={-4 + 4 * n} schY={3}
        connections={{ VDD: "net.V5", GND: "net.GND", DIN: n === 1 ? "J2.DATA" : "U1.DOUT" }} />
    ))}
    {[1, 2].map((n) => (
      <capacitor name={`C${n + 1}`} capacitance="100nF" footprint="0603"
        pcbX={-16 + 14 * n} pcbY={7} schX={-4 + 4 * n} schY={0.5} connections={{ pin1: "net.V5", pin2: "net.GND" }} />
    ))}

    <pinheader name="J3" doNotPlace pinCount={2} gender="male" footprint="pinrow2" pinLabels={["MOTOR_POS", "MOTOR_NEG"]}
      pcbX={22} pcbY={-10} pcbRotation={90} schX={6} schY={-2} schRotation={180} connections={{ MOTOR_POS: "net.V5" }} />
    <diode name="D1" footprint="sma" supplierPartNumbers={{ jlcpcb: ["C2480"] }} pinLabels={{ pin1: "cathode", pin2: "anode" }}
      pcbX={12} pcbY={-10} pcbRotation={90} schX={3} schY={-2} schRotation={90} connections={{ cathode: "net.V5", anode: "J3.MOTOR_NEG" }} />
    <transistor name="Q1" type="npn" footprint="sot23" supplierPartNumbers={{ jlcpcb: ["C20526"] }}
      pinLabels={{ pin1: "base", pin2: "emitter", pin3: "collector" }} pcbX={2} pcbY={-10} schX={2} schY={-4.5} schRotation={-90}
      connections={{ collector: "J3.MOTOR_NEG", emitter: "net.GND" }} />
    <resistor name="R1" resistance="1k" footprint="0603" pcbX={-6} pcbY={-10} schX={-1} schY={-4.5}
      connections={{ pin1: "J2.MOTOR", pin2: "Q1.base" }} />

    <silkscreentext text="5V IN" pcbX={-11} pcbY={17} fontSize="1.4mm" />
    <hole name="H1" diameter="3.2mm" pcbX={26} pcbY={16} />
    <copperpour layer="bottom" connectsTo="net.GND" boardEdgeMargin="0.5mm" cutoutMargin="0.3mm" />
  </board>
)
```

## When a check fails

The report names the place and mostly says what to do. Beyond that:

| Report says | Do this |
|---|---|
| no router laid all wires, too full around ..., separate pieces of copper | Keep every part. Make the moves that the report names, all in one go. More room there: parts 3 mm apart, a larger board, parts that share a net closer together, a resistor on the other side of its light. |
| pin 1 is ..., not ... | Copy the `pinLabels` that the report gives. Leave the wires as they are: they go by name. |
| drawn on top of each other, cover each other | Change `schX`, `schY` only. The board stays as it is. |
| NOT CHECKED, the parts search was not reached | Change nothing. |
| NOT CHECKED, too few in stock | Change nothing. |
| NOT CHECKED, supply voltage or current of ... | Add `ratings` if you have the datasheet. If not, change nothing. |

## What is not checked

Whether the circuit does what was asked. Whether the ratings in the code are true. Heat, how signals look, and noise in a sensor.
