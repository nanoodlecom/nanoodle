/**
 * Our own drawings of parts: what was read in the makers' datasheets, and what was drawn from it. scripts/drawings.mjs makes web/drawings.json from this file.
 *
 * Every drawing is made from the numbers of a datasheet (or, where it says so, from an open pattern of tscircuit). None was copied or traced from a library.
 * All lengths are mm. A part lies here as the sheet shows it, seen from above on the board: x goes right, y goes up, and 0, 0 is where it suits the sheet.
 *
 *   sheet, read   the address, and for each page what was read there
 *   land          "recommended": the maker gives this pad layout. "package": only the part is drawn, and the pads follow from it by the rule in `rule`
 *   pads          flat ones: [pin, x, y, width, height]. With a hole: [pin, x, y, diameter of the copper, same, diameter of the hole]
 *   pins          the names in the sheet. The symbol in the schematic is a plain box with the names that the code gives them, drawn by tscircuit
 *   body          what the part covers: [left, bottom, right, top]. tall: its height, with the tolerance where the sheet gives one. below: how far its legs reach under the top of the board
 *   dot, plus, bar   what is printed: a dot at pin 1, a + at the plus, a bar at the cathode. The outline of the body is printed by itself, clear of the pads
 *   ring          a printed circle around the middle of the body, and its diameter. round: the body is round, so nothing else is printed of it
 *   shape         the simple 3D body: [colour, lowest, highest, "box", left, bottom, right, top] or [colour, lowest, highest, "round", x, y, diameter]
 *   opens         where the plug or the wire goes in: [dx, dy], or "up". amps: what one pin carries
 *   joined        pins that are one contact inside
 *   pattern       the pattern of tscircuit that CONTRACT-circuit.md names for the part. The script checks that it lies on the pads drawn here
 *
 *   zero, zeroFrom   how the factory counts the turn. cpl.csv says how far a part is turned from the position that the factory has as 0 for that part number.
 *                 zero = degrees, counterclockwise, by which the drawing here has to be turned to lie in that position. Wrong, and the part is soldered on
 *                 turned. zeroFrom is a measurement of 1 January 2027: the drawing here was laid over the supplier's for that part number, and only the
 *                 angle was read off. It can change there.
 *   tape          a second witness, and the one that the factory names: "Zero orientation for PCB library should match the component orientation in the
 *                 packaging(tape/reel)" (jlcpcb.com/help/article/pcb-assembly-faqs-part-2, seen on 1 January 2027, last changed on 9 September 2026). In its
 *                 pictures the tape runs upwards with the feed holes on the left. [the angle that this gives for the drawing here, where the tape is shown].
 *                 Parts without it have no tape, or a sheet that does not show how they lie in it: for them the measurement is the only witness
 *   open          why the angle is not settled: the two witnesses do not agree, or there is no second one and other lists say something else. Such a part is
 *                 left out of web/drawings.json, and so out of the browser edition and of the table in CONTRACT-circuit.md. To bring it back, look at it in
 *                 the factory's preview of an order, set `zero` to what is right there, say so in `zeroFrom`, and take the line `open` away
 *   stock         only for a part that is scarce at the factory: how many it had, and when
 *   twin          [number, name] of a part that lies on the same pads with the same pins, is better stocked, and is not settled
 */
const LCSC = (hash, c) => `https://datasheet.lcsc.com/datasheet/pdf/${hash}.pdf?productCode=${c}`;
/** Two rows of pins, counted counterclockwise from the upper left. */
const twoRows = (count, pitch, x, w, h) => Array.from({ length: count }, (_, i) => { const half = count / 2, left = i < half; return [i + 1, left ? -x : x, +(((left ? (half - 1) / 2 - i : i - half - (half - 1) / 2)) * pitch).toFixed(4), w, h]; });
/** One row of pins with a pitch of 2.54 mm, counted from the left. */
const row = (count, copper, hole) => Array.from({ length: count }, (_, i) => [i + 1, +((i - (count - 1) / 2) * 2.54).toFixed(4), 0, copper, copper, hole]);
const legs = (pads, from, to, width, tall = 0.25) => pads.map(([, x, y]) => ["metal", 0.02, tall, "box", x < 0 ? -to : from, +(y - width / 2).toFixed(4), x < 0 ? -from : to, +(y + width / 2).toFixed(4)]);

/** The board gets the hole of the pattern, 1.0. A plated hole may come out 0.08 smaller, and then the pin still goes in. */
const HEADER = (pin) => `copper 1.5 and hole 1.0, as in the pattern. A pin is ${pin} from corner to corner`;

const SAME = "its pads, laid over the supplier's drawing by their numbers, fit at this angle and no other";
/** The case of ST's microphones, 3 x 4 mm: VDD, L/R, CLK, DOUT, and the ground ring as four pads. */
const HCLGA = [[1, 0.425, -0.675, 0.4, 0.95], [2, 0.425, 0.675, 0.4, 0.95], [3, -0.425, 0.675, 0.4, 0.95], [4, -0.425, -0.675, 0.4, 0.95], [5, 0, -1.725, 1.1, 0.35], [6, 1.225, 0, 0.35, 2.1], [7, 0, 1.725, 1.1, 0.35], [8, -1.225, 0, 0.35, 2.1]];
const HCLGA_PINS = { 1: "VDD", 2: "L/R", 3: "CLK", 4: "DOUT", 5: "GND", 6: "GND", 7: "GND", 8: "GND" };
const HCLGA_SHAPE = [["green", 0.02, 0.25, "box", -1.5, -2, 1.5, 2], ["black", 0.25, 0.98, "box", -1.5, -2, 1.5, 2], ["metal", 0.98, 1, "round", 0, 0.78, 0.7]];
const TSSOP28 = twoRows(28, 0.65, 2.9, 1.5, 0.4), SO8 = twoRows(8, 1.27, 2.7, 1.55, 0.6);
const PCA9685_PINS = Object.fromEntries(["A0", "A1", "A2", "A3", "A4", ...[0, 1, 2, 3, 4, 5, 6, 7].map((n) => `LED${n}`), "VSS", ...[8, 9, 10, 11, 12, 13, 14, 15].map((n) => `LED${n}`), "OE", "A5", "EXTCLK", "SCL", "SDA", "VDD"].map((name, i) => [i + 1, name]));
const PCA9685_SHAPE = [["black", 0.1, 1.08, "box", -2.2, -4.85, 2.2, 4.85], ["metal", 1.08, 1.1, "round", -1.5, 4.1, 0.7], ...legs(TSSOP28, 2.2, 3.2, 0.25, 0.2)];

/** Parts of the table that do the same job: when one runs out, another can stand in for it. Here the LEDs for white and warm light. */
export const sameJob = [["C965820", "C7371920", "C2290"]];

export const parts = [
  // ---- drawn from a datasheet ----
  {
    part: "C173752", name: "S2B-PH-K-S(LF)(SN)", maker: "JST", what: "socket JST PH, 2 pins, lying",
    sheet: "https://www.jst-mfg.com/product/pdf/eng/ePH.pdf",
    read: ["page 1, PC board layout, side entry, seen from the side of the parts: holes 0.7 +0.1/0, 2.0 apart, pin 1 left when the mouth points down; 1.95 from a pin to the side, 6.25 from the pins to the mouth", "page 1: 2 A with AWG 24 wire", "page 3, S2B-PH-K-S: 5.9 wide, 7.6 deep, 4.8 high, pins 3.4 long under the body"],
    land: "recommended", rule: "hole 0.8, the largest the sheet allows, because a plated hole may come out 0.08 smaller. Copper 1.4 leaves a ring of 0.3 and 0.6 between the pads",
    pads: [[1, -1, 0, 1.4, 1.4, 0.8], [2, 1, 0, 1.4, 1.4, 0.8]], pins: { 1: "1", 2: "2" },
    body: [-2.95, -6.25, 2.95, 1.35], tall: 4.8, below: 3.4, opens: [0, -1], amps: 2, dot: [-3.5, 0],
    shape: [["cream", 0.1, 0.9, "box", -2.95, -6.25, 2.95, 1.35], ["cream", 4, 4.8, "box", -2.95, -6.25, 2.95, 1.35], ["cream", 0.9, 4, "box", -2.95, -6.25, -2.15, 1.35], ["cream", 0.9, 4, "box", 2.15, -6.25, 2.95, 1.35], ["cream", 0.9, 4, "box", -2.15, -0.4, 2.15, 1.35],
      ["metal", 2.2, 2.7, "box", -1.25, -5.2, -0.75, -0.4], ["metal", 2.2, 2.7, "box", 0.75, -5.2, 1.25, -0.4], ["metal", -3.4, 0.1, "box", -1.25, -0.25, -0.75, 0.25], ["metal", -3.4, 0.1, "box", 0.75, -0.25, 1.25, 0.25]],
    zero: 180, zeroFrom: SAME + ", and there the body also reaches out upwards",
  },
  {
    part: "C158012", name: "B2B-XH-A(LF)(SN)", maker: "JST", what: "socket JST XH, 2 pins, standing",
    sheet: "https://www.jst-mfg.com/product/pdf/eng/eXH.pdf",
    read: ["page 2, PC board layout, top entry, 2 circuits, seen from the side of the parts: holes 1.0 +-0.05, 2.5 apart, pin 1 right when the slots for the lock point down", "page 1: 3 A with AWG 22 wire", "page 5, B2B-XH-A: 7.4 x 5.75, the pins 2.35 from the side with the slots and 3.4 from the other, 7 high, pins 3.4 long under the body"],
    land: "recommended", rule: "hole 1.05, the largest the sheet allows. Copper 1.65 leaves a ring of 0.3, as on the PH socket, and 0.85 between the pads",
    pads: [[1, 1.25, 0, 1.65, 1.65, 1.05], [2, -1.25, 0, 1.65, 1.65, 1.05]], pins: { 1: "1", 2: "2" },
    body: [-3.7, -2.35, 3.7, 3.4], tall: 7, below: 3.4, opens: "up", amps: 3, dot: [4.3, 0],
    shape: [["cream", 0.1, 1.6, "box", -3.7, -2.35, 3.7, 3.4], ["cream", 1.6, 7, "box", -3.7, 2.6, 3.7, 3.4], ["cream", 1.6, 7, "box", -3.7, -2.35, -2.9, 3.4], ["cream", 1.6, 7, "box", 2.9, -2.35, 3.7, 3.4], ["cream", 1.6, 7, "box", -2.9, -2.35, -2, -1.55], ["cream", 1.6, 7, "box", -0.5, -2.35, 0.5, -1.55], ["cream", 1.6, 7, "box", 2, -2.35, 2.9, -1.55],
      ["metal", -3.4, 5.6, "box", -1.57, -0.32, -0.93, 0.32], ["metal", -3.4, 5.6, "box", 0.93, -0.32, 1.57, 0.32]],
    zero: 0, zeroFrom: SAME,
  },
  {
    part: "C8465", name: "WJ500V-5.08-2P", maker: "Ningbo Kangnex", what: "screw terminal, 2 wires",
    sheet: LCSC("5a3d038c44f6e3872ef57456c5bdf975", "C8465"),
    read: ["page 1, PCB layout: holes 1.5, 5.08 apart", "page 1: 2 x 5.08 wide and a dovetail of 0.6 on the right when the wires go in below, 10.0 deep, the pins 4.5 from the back and 5.5 from the mouth, 14.07 high, pins 0.9 x 0.8 and 4.2 long under the body", "page 1: 10 A by UL, 24 A by IEC"],
    land: "recommended", rule: "copper 2.5. The sheet does not number the pins: pin 1 is the left one when the wires go in above, as in CONTRACT-circuit.md",
    pads: [[1, 2.54, 0, 2.5, 2.5, 1.5], [2, -2.54, 0, 2.5, 2.5, 1.5]], pins: { 1: "1", 2: "2" },
    body: [-5.08, -5.5, 5.68, 4.5], tall: 14.07, below: 4.2, opens: [0, -1], amps: 10, dot: [2.54, 5.15],
    shape: [["green", 0.1, 10, "box", -5.08, -5.5, 5.08, 4.5], ["green", 1, 9, "box", 5.08, -1, 5.68, 1], ["green", 10, 14.07, "box", -5.08, -3.6, 5.08, 3.6], ["metal", 14.07, 14.09, "round", -2.54, 0, 3.6], ["metal", 14.07, 14.09, "round", 2.54, 0, 3.6], ["black", 14.09, 14.1, "box", -4, -0.25, -1.08, 0.25], ["black", 14.09, 14.1, "box", 1.08, -0.25, 4, 0.25],
      ["black", 1.6, 5.8, "box", -4.4, -5.52, -0.7, -5.5], ["black", 1.6, 5.8, "box", 0.7, -5.52, 4.4, -5.5], ["metal", -4.2, 0.1, "box", -2.99, -0.4, -2.09, 0.4], ["metal", -4.2, 0.1, "box", 2.09, -0.4, 2.99, 0.4]],
    zero: 180, zeroFrom: "its two pads fit at 0 and at 180. The body decides: in the supplier's drawing it reaches out 5.5 upwards and 4.5 downwards, and the dovetail is left",
  },
  {
    part: "C318884", name: "TS-1187A-B-A-B", maker: "XKB Connection", what: "push button 5.1 x 5.1",
    sheet: LCSC("56c8799ae5193945a16a1ffbe378246a", "C318884"),
    read: ["page 1, P.C.B. layout, seen from above: four pads 1.0 x 0.75, 7.0 over the outer ends and 5.0 between the inner ones, 4.5 and 3.0 the other way", "page 1: 5.1 x 5.1, 6.5 over the contacts, 1.5 high for the code A, plunger 2.0 across, frame 0.9 high", "page 1, circuit: A and B (above) are one contact, C and D (below) the other"],
    land: "recommended",
    pads: [[1, -3, 1.875, 1, 0.75], [2, 3, 1.875, 1, 0.75], [3, -3, -1.875, 1, 0.75], [4, 3, -1.875, 1, 0.75]], pins: { 1: "A", 2: "B", 3: "C", 4: "D" }, joined: [["1", "2"], ["3", "4"]],
    body: [-2.55, -2.55, 2.55, 2.55], tall: 1.5, below: 0, dot: [-3, 2.75], ring: 2.6,
    shape: [["black", 0.05, 0.5, "box", -2.55, -2.55, 2.55, 2.55], ["metal", 0.5, 0.9, "box", -2.55, -2.55, 2.55, 2.55], ["black", 0.9, 1.5, "round", 0, 0, 2], ...[[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([i, j]) => ["metal", 0.02, 0.15, "box", i < 0 ? -3.25 : 2.55, j * 1.875 - 0.3, i < 0 ? -2.55 : 3.25, j * 1.875 + 0.3])],
    zero: 0, zeroFrom: SAME + ". Turned by 180 the button works just the same",
  },
  {
    part: "C338175", name: "16ZLH1000MEFC10X16", maker: "Rubycon", what: "electrolytic capacitor 1000 uF 16 V, standing",
    sheet: "https://www.rubycon.co.jp/wp-content/uploads/catalog-aluminum/ZLH.pdf",
    read: ["page 2, dimensions: 10 across (10.5 at most), 16 long (17.5 at most), wires 0.6 thick and 5.0 +-0.5 apart, the longer one is +. That the stripe on the can is at - is the custom of all makers, the page does not say it"],
    land: "package", rule: "hole 0.9, which is the wire and 0.3. Copper 1.8 leaves a ring of 0.45",
    pads: [[1, 0, 2.5, 1.8, 1.8, 0.9], [2, 0, -2.5, 1.8, 1.8, 0.9]], pins: { 1: "+", 2: "-" }, round: true, ring: 10.5,
    body: [-5.25, -5.25, 5.25, 5.25], tall: 17.5, below: 3, plus: [0, 4.3],
    shape: [["black", 0.1, 17.4, "round", 0, 0, 10], ["metal", 17.4, 17.5, "round", 0, 0, 8.6], ["cream", 1, 16.5, "box", -1.2, -5.04, 1.2, -4.9], ["metal", -3, 0.1, "round", 0, 2.5, 0.6], ["metal", -3, 0.1, "round", 0, -2.5, 0.6]],
    zero: 90, zeroFrom: SAME + ". There + is left",
  },
  {
    part: "C72484", name: "RVT1E100M0405", maker: "Roqang", what: "electrolytic capacitor 10 uF 25 V, flat",
    sheet: LCSC("28b7f65130241c48e650f325ce318c84", "C72484"),
    read: ["page 1, dimensions, size 4 x 5.4: can 4.0 across, base 4.3 x 4.3, 5.1 over the contacts, 5.4 +-0.5 high, the base has cut corners at +, the can a black mark at -", "page 6, recommended land size, size 4: 2.6 long, 1.6 wide, 1.0 between them"],
    land: "recommended",
    pads: [[1, 0, 1.8, 1.6, 2.6], [2, 0, -1.8, 1.6, 2.6]], pins: { 1: "+", 2: "-" },
    body: [-2.15, -2.15, 2.15, 2.15], tall: 5.9, below: 0, plus: [-1.6, 3.35],
    shape: [["black", 0.05, 0.9, "box", -2.15, -2.15, 2.15, 1.4], ["black", 0.05, 0.9, "box", -1.4, 1.4, 1.4, 2.15], ["metal", 0.9, 5.4, "round", 0, 0, 4], ["black", 5.4, 5.42, "box", -1.1, -1.65, 1.1, -0.9], ["metal", 0.02, 0.2, "box", -0.33, -2.55, 0.33, -2.15], ["metal", 0.02, 0.2, "box", -0.33, 2.15, 0.33, 2.55]],
    zero: 90, zeroFrom: "its two pads fit at 90 and at 270. The cut corners of the base and the + of the symbol decide: in the supplier's drawing + is left",
    open: "90 by the supplier's drawing (+ left). 270 by three public lists that correct angles for this factory (they turn every flat electrolytic by 180, which puts + right). The sheet shows no tape. Backwards it can burst",
  },
  {
    part: "C2969844", name: "IMP34DT05TR", maker: "STMicroelectronics", what: "PDM microphone, the sound comes in from above",
    sheet: "https://www.st.com/resource/en/datasheet/imp34dt05.pdf",
    read: ["page 15 (DS12725 revision 4, June 2021), land pattern, seen from above: CLK upper left, L/R upper right, DOUT lower left, VDD lower right, each 0.40 x 0.95; GND above and below 1.30 x 0.35, left and right 0.35 x 2.30, in an outline of 3.0 x 4.0 with 0.85 from its corners to their ends; \"Pad + solder paste\"", "page 14, package: 3.0 x 4.0 x 1.00, each +-0.1; contacts 0.45 x 0.95, 0.85 and 1.35 apart; the ground ring 2.8 x 3.8 outside; the sound hole 0.25 across in the lid, 0.78 from the middle; the mark of pin 1 at the other end",
      "page 2: 1 VDD, 2 L/R, 3 CLK, 4 DOUT, 5 the ground ring", "page 3: supply 1.6 to 3.6 V, 0.65 mA at 1.8 V; clock 1.2 to 3.25 MHz, which is page 4 too", "page 6: 100 nF and 1 uF beside pin 1, L/R to VDD or GND"],
    land: "recommended", rule: "the sheet gives the sizes of the pads 1 to 4 and not where they lie: they lie on the contacts of page 14, as in its picture. The ground ring has one number, and its four pads have 5 to 8 here, from below counterclockwise, so that each gets its wire. They are 0.1 shorter at each end than in the sheet: then a wire of 0.4 gets out between two of them with 0.15 on either side. With the full length, 0.25 was the most, and two of four boards that models had made got no wires without a fault",
    pads: HCLGA, pins: HCLGA_PINS,
    body: [-1.5, -2, 1.5, 2], tall: 1.1, below: 0, dot: [0.9, -2.6],
    shape: HCLGA_SHAPE,
    zero: 180, zeroFrom: SAME + ". Its sound hole is then below", tape: [180, "page 7, figure 7: with the feed holes above, the sound hole lies left. In the factory's view, with the holes left, it lies below, and here it is above"],
    stock: [88, "2 January 2027"], twin: ["C2688664", "MP34DT05TR-A"],
  },
  {
    part: "C2688664", name: "MP34DT05TR-A", maker: "STMicroelectronics", what: "PDM microphone, the sound comes in from above",
    sheet: "https://www.st.com/resource/en/datasheet/mp34dt05-a.pdf",
    read: ["pages 2, 3, 6, 7, 14 and 15 (DS12239 revision 5, June 2021): pins, supply, clock, package, pads and tape are those of the IMP34DT05"],
    land: "recommended", rule: "the same as for C2969844",
    pads: HCLGA, pins: HCLGA_PINS,
    body: [-1.5, -2, 1.5, 2], tall: 1.1, below: 0, dot: [0.9, -2.6],
    shape: HCLGA_SHAPE,
    zero: 270, zeroFrom: SAME, tape: [180, "page 7, figure 7: as the IMP34DT05"],
    open: "270 by the supplier's drawing. 180 by the tape in the maker's sheet, which is also how the supplier draws the same case of the IMP34DT05TR (C2969844). Turned by a quarter, its contacts do not meet their pads",
  },
  {
    part: "C52917433", name: "WS2812B-V6", maker: "Worldsemi", what: "colour LED with a data line",
    sheet: LCSC("0689d8fd6dabfc7959e82552d4ffad8b", "C52917433"),
    read: ["page 2, recommended pad size: four pads 1.5 x 1.0, 3.4 between them, 4.3 over the outer ends the other way", "page 2, from above: 1 VDD upper left, 2 DOUT lower left, 3 VSS lower right at the notch, 4 DIN upper right", "page 2: 5.0 x 5.0, 5.4 over the contacts, 1.57 high"],
    land: "recommended",
    pads: [[1, -2.45, 1.65, 1.5, 1], [2, -2.45, -1.65, 1.5, 1], [3, 2.45, -1.65, 1.5, 1], [4, 2.45, 1.65, 1.5, 1]], pins: { 1: "VDD", 2: "DOUT", 3: "VSS", 4: "DIN" },
    body: [-2.5, -2.5, 2.5, 2.5], tall: 1.57, below: 0, dot: [-3.6, 1.65],
    shape: [["white", 0.05, 1.55, "box", -2.5, -2.5, 2.5, 2.5], ["light", 1.55, 1.57, "round", 0, 0, 4], ["black", 1.55, 1.57, "box", 1.9, -2.5, 2.5, -1.9], ...[[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([i, j]) => ["metal", 0.02, 0.5, "box", i < 0 ? -2.7 : 2.5, j * 1.65 - 0.45, i < 0 ? -2.5 : 2.7, j * 1.65 + 0.45])],
    zero: 0, zeroFrom: SAME + ". The pocket of the tape (page 5) lets it lie at 0 or at 180, and the sheet does not show which",
  },
  {
    part: "C7371920", name: "XL-2835YWC-02", maker: "Xinglight", what: "LED candle-warm 2835",
    sheet: LCSC("10776953560631243342213ae8a1df33", "C7371920"),
    read: ["page 7, recommended soldering pattern: 3.7 long, 2.3 wide, the small pad 1.0 and the large one 2.1, 0.6 between them", "page 7, from above: + at the small pad, - at the large one", "page 7: 3.5 x 2.8 x 0.79"],
    land: "recommended", rule: "the sheet numbers - as 1 and + as 2. The parts table numbers the anode 1, and this drawing follows the table. What counts is the pad: the large one is the cathode, in the sheet and here",
    pads: [[1, -1.35, 0, 1, 2.3], [2, 0.8, 0, 2.1, 2.3]], pins: { 1: "A", 2: "K" },
    body: [-1.75, -1.4, 1.75, 1.4], tall: 0.79, below: 0, bar: [2.2, -1.4, 2.2, 1.4],
    shape: [["white", 0.03, 0.77, "box", -1.75, -1.4, 1.75, 1.4], ["light", 0.77, 0.79, "round", 0, 0, 2.3], ["black", 0.77, 0.79, "box", 1.35, -1.4, 1.75, -1]],
    zero: 180, zeroFrom: SAME + ". There the large pad, the cathode, is left", tape: [180, "page 8: the cathode lies towards the feed holes"],
  },
  {
    part: "C7593", name: "NE555DR", maker: "Texas Instruments", what: "timer 555",
    sheet: "https://www.ti.com/lit/ds/symlink/ne555.pdf",
    read: ["page 29, land pattern example D0008A: pads 1.55 x 0.6, 1.27 apart, the rows 5.4 apart, pin 1 upper left", "page 28, D0008A: 4.81 to 5.0 x 3.81 to 3.98, 5.8 to 6.19 over the pins, 1.75 high at most, pins 0.31 to 0.51 wide", "page 3: 1 GND, 2 TRIG, 3 OUT, 4 RESET, 5 CONT, 6 THRES, 7 DISCH, 8 VCC"],
    land: "recommended",
    pads: SO8, pins: { 1: "GND", 2: "TRIG", 3: "OUT", 4: "RESET", 5: "CONT", 6: "THRES", 7: "DISCH", 8: "VCC" },
    body: [-1.95, -2.45, 1.95, 2.45], tall: 1.75, below: 0, dot: [-2.7, 2.65],
    shape: [["black", 0.15, 1.73, "box", -1.95, -2.45, 1.95, 2.45], ["metal", 1.73, 1.75, "round", -1.3, 1.8, 0.6], ...legs(SO8, 1.95, 3, 0.42)],
    zero: 90, zeroFrom: SAME + ". There pin 1 is at the lower left", tape: [90, "page 24: pin 1 in quadrant Q1, the pocket 6.4 across the tape and 5.2 along it"],
  },
  {
    part: "C92206", name: "PCA9685PW/Q900,118", maker: "NXP", what: "driver for 16 servos or LEDs",
    sheet: "https://www.nxp.com/docs/en/data-sheet/PCA9685.pdf",
    read: ["pages 6 and 7 (revision 4, 16 April 2015), pins of the TSSOP28: 1 to 5 A0 to A4, 6 to 13 LED0 to LED7, 14 VSS, 15 to 22 LED8 to LED15, 23 OE, 24 A5, 25 EXTCLK, 26 SCL, 27 SDA, 28 VDD", "page 4: PCA9685PW/Q900 is the PCA9685PW, tested for cars", "page 44, SOT361-1: 9.6 to 9.8 x 4.3 to 4.5, 6.2 to 6.6 over the pins, pins 0.19 to 0.30 wide and 0.65 apart, 0.50 to 0.75 of them on the board, 1.1 high at most", "read in a copy of revision 4 at another address, because this one refused the download"],
    land: "package", rule: "IPC-7351, usual density: 7.3 over the outer ends, 4.3 between the inner ones, 0.43 wide. Taken: 1.5 x 0.40, rows 5.8 apart. Texas Instruments recommends the same rows and lengths, and 0.45, for this kind of package (tca9548a.pdf, page 37, PW0024A)",
    pads: TSSOP28, pins: PCA9685_PINS,
    body: [-2.2, -4.85, 2.2, 4.85], tall: 1.1, below: 0, dot: [-3.2, 4.95],
    shape: PCA9685_SHAPE,
    zero: 90, zeroFrom: SAME, tape: [90, "page 4, ordering options, PCA9685PW/Q900,118: \"REEL 13\" Q1/T1\", so pin 1 is in quadrant Q1. The sheet has no picture of it. Texas Instruments shows one for the same case: 28 pins, Q1, in a pocket 10.2 long across a tape of 16 (msp430g2553.pdf, page 68)"],
    stock: [37, "2 January 2027"], twin: ["C2678753", "PCA9685PW,118"],
  },
  {
    part: "C2678753", name: "PCA9685PW,118", maker: "NXP", what: "driver for 16 servos or LEDs",
    sheet: "https://www.nxp.com/docs/en/data-sheet/PCA9685.pdf",
    read: ["pages 4, 6, 7 and 44 (revision 4, 16 April 2015): pins, case and tape are those of the PCA9685PW/Q900"],
    land: "package", rule: "the same as for C92206",
    pads: TSSOP28, pins: PCA9685_PINS,
    body: [-2.2, -4.85, 2.2, 4.85], tall: 1.1, below: 0, dot: [-3.2, 4.95],
    shape: PCA9685_SHAPE,
    zero: 0, zeroFrom: "by the numbers of its pads, which fit at this angle and no other. The supplier's pads are 0.3 further out",
    tape: [90, "page 4, ordering options: as the PCA9685PW/Q900"],
    open: "0 by the supplier's drawing. 90 by the order code of the maker, and by the supplier's drawings of nearly all other chips of this kind, also of the PCA9685PW/Q900 (C92206). Turned by a quarter, the legs lie across the pads",
  },

  // ---- drawn from an open pattern, because the sheet gives no pads ----
  {
    part: "C6186", name: "AMS1117-3.3", maker: "Advanced Monolithic Systems", what: "regulator, 3.3 V",
    sheet: "http://www.advanced-monolithic.com/pdf/ds1117.pdf",
    read: ["page 1: 1 ground, 2 VOUT, 3 VIN from left to right when the tab is above", "page 1: \"tab is output\", said at the TO-252 case. In a SOT-223 the tab is one piece with pin 2, which is VOUT", "page 7, SOT-223: 6.30 to 6.71 x 3.30 to 3.71, 6.71 to 7.29 over the pins, 1.80 high at most, pins 2.3 apart and 0.64 to 0.84 wide, tab 2.95 to 3.15 wide"],
    land: "package", drawFrom: "sot223", rule: "the pattern sot223 of tscircuit: pads 2.0 x 1.5 and 2.0 x 3.8, 6.3 apart. Every pin of the sheet ends inside its pad",
    pins: { 1: "GND", 2: "VOUT", 3: "VIN", 4: "VOUT" },
    body: [-1.75, -3.25, 1.75, 3.25], tall: 1.8, below: 0, dot: [-3.15, 3.5],
    shape: [["black", 0.1, 1.8, "box", -1.75, -3.25, 1.75, 3.25], ...[2.3, 0, -2.3].map((y) => ["metal", 0.02, 0.3, "box", -3.5, y - 0.37, -1.75, y + 0.37]), ["metal", 0.02, 0.3, "box", 1.75, -1.52, 3.5, 1.52]],
    zero: 180, zeroFrom: SAME + ". There the tab is left", tape: [180, "its own sheet shows no tape. Texas Instruments puts the same case in with the tab towards the feed holes, quadrant Q3 (lm1117.pdf, package materials)"],
  },

  // ---- everyday parts: the board gets an open pattern of tscircuit, and here stands what that is compared with ----
  {
    part: "C965820", name: "XL-2012WWC", maker: "Xinglight", what: "LED warm white 0805",
    sheet: LCSC("d941455ebb224a8ce1ffd83a663e289c", "C965820"),
    read: ["page 8, recommended soldering pattern: two pads 0.6 x 1.2, 1.0 between them", "page 8, polarity: 1 is -, 2 is +", "page 8: 2.0 x 1.25 x 0.8"],
    land: "recommended", pattern: "led0805", pads: [[1, -0.8, 0, 0.6, 1.2], [2, 0.8, 0, 0.6, 1.2]], pins: { 1: "K", 2: "A" }, body: [-1, -0.625, 1, 0.625], tall: 0.8, below: 0,
    zero: 0, zeroFrom: SAME + ". There the cathode is left", tape: [0, "page 9: the cathode, with the green mark, lies towards the feed holes"],
  },
  ...[["C2290", "KT-0603W", "white", "8238ae278d43fbd59fd57ef71ae67c27"], ["C2286", "KT-0603R", "red", "d1a7845c5eb60024140297e93d3bfe26"]].map(([part, name, colour, hash]) => ({
    part, name, maker: "Hubei Kento", what: `LED ${colour} 0603`, sheet: LCSC(hash, part),
    read: ["page 2, soldering pad suggested: two pads 0.7 long and 0.7 apart. The width is not written: 0.8, as wide as the LED", "page 2, polarity: 1 is +, 2 is -", "page 2: 1.6 x 0.8 x 0.6"],
    land: "recommended", pattern: "led0603", pads: [[1, -0.7, 0, 0.7, 0.8], [2, 0.7, 0, 0.7, 0.8]], pins: { 1: "A", 2: "K" }, body: [-0.8, -0.4, 0.8, 0.4], tall: 0.7, below: 0,
    zero: 180, zeroFrom: SAME + ". There the cathode is left", tape: [180, "page 6: the - side lies towards the feed holes"],
  })),
  ...[["C2297", "KT-0805G", "green", "e627bf50df035b606eb9a77ffbd24ba1"], ["C2293", "KT-0805B", "blue", "bb09d7e3350e2b0a5ec0f257ab5903f0"]].map(([part, name, colour, hash]) => ({
    part, name, maker: "Hubei Kento", what: `LED ${colour} 0805`, sheet: LCSC(hash, part),
    read: ["page 2, soldering pad suggested: two pads 1.0 x 1.4, 0.9 between them", "page 2, polarity: 1 is +, 2 is -", "page 2: 2.0 x 1.25 x 0.85"],
    land: "recommended", pattern: "led0805", pads: [[1, -0.95, 0, 1, 1.4], [2, 0.95, 0, 1, 1.4]], pins: { 1: "A", 2: "K" }, body: [-1, -0.625, 1, 0.625], tall: 0.95, below: 0,
    zero: 180, zeroFrom: SAME + ". There the cathode is left", tape: [180, "page 6: the - side lies towards the feed holes"],
  })),
  ...[["C20917", "AO3400A", "N-MOSFET"], ["C15127", "AO3401A", "P-MOSFET"]].map(([part, name, what]) => ({
    part, name, maker: "Alpha and Omega", what, sheet: "https://www.aosmd.com/res/packaging_information/SOT23.pdf",
    read: [`${name}.pdf on the same site, page 1, from above: gate and source on the side with two pins, drain alone. With the two pins left, gate is the upper one`, "package outline PO-00001, recommended land pattern: pads 0.8 x 0.8, 1.9 apart, the single one 2.4 from the others", "the same page: 2.8 to 3.1 x 1.4 to 1.8, 2.6 to 3.0 over the pins, 1.25 high at most"],
    land: "recommended", pattern: "sot23", pads: [[1, -1.2, 0.95, 0.8, 0.8], [2, -1.2, -0.95, 0.8, 0.8], [3, 1.2, 0, 0.8, 0.8]], pins: { 1: "G", 2: "S", 3: "D" }, body: [-0.8, -1.45, 0.8, 1.45], tall: 1.25, below: 0,
    zero: 180, zeroFrom: SAME + ". There the single pin is left", tape: [180, "www.aosmd.com/res/tape_reel/SOT23.pdf: the single pin lies towards the feed holes. The factory's own picture of a SOT23-3 shows the same"],
  })),
  {
    part: "C20526", name: "MMBT3904", maker: "JSCJ", what: "NPN transistor",
    sheet: LCSC("9335632bcfa83df8351353eab379720e", "C20526"),
    read: ["page 1: 1 base, 2 emitter, 3 collector", "page 3, suggested pad layout: pads 0.6 x 0.8, 1.9 apart, the single one 2.02 from the others", "page 3: 2.8 to 3.0 x 1.2 to 1.4, 2.25 to 2.55 over the pins, 1.15 high at most"],
    land: "recommended", pattern: "sot23", pads: [[1, -1.01, 0.95, 0.8, 0.6], [2, -1.01, -0.95, 0.8, 0.6], [3, 1.01, 0, 0.8, 0.6]], pins: { 1: "B", 2: "E", 3: "C" }, body: [-0.65, -1.45, 0.65, 1.45], tall: 1.15, below: 0,
    zero: 180, zeroFrom: SAME + ". There the single pin is left", tape: [180, "page 4: the single pin lies towards the feed holes"],
  },
  {
    part: "C2480", name: "SS14", maker: "Microdiode (MDD)", what: "Schottky diode, 1 A",
    sheet: LCSC("9977bb85cd7e349115b7bcb7054cfa0d", "C2480"),
    read: ["page 3, suggested pad layout: two pads 1.52 x 1.68, their middles 3.93 apart", "page 1: the band is at the cathode", "page 1, SMA: 3.8 to 4.5 x 2.3 to 2.8, 4.7 to 5.3 over the pins, 2.45 high at most"],
    land: "recommended", pattern: "sma", rule: "the sheet does not number the pins: 1 is the cathode, as in the parts table", pads: [[1, -1.965, 0, 1.52, 1.68], [2, 1.965, 0, 1.52, 1.68]], pins: { 1: "K", 2: "A" }, body: [-2.5, -1.3, 2.5, 1.3], tall: 2.45, below: 0,
    zero: 0, zeroFrom: SAME + ". There the cathode is left", tape: [0, "page 3: the band, the cathode, lies towards the feed holes"],
  },
  ...[["C49257", "2.54-1*3P", "Boomele", 3, "pinrow3", LCSC("d52c83a07830c4e9e9a614accc55f5cd", "C49257"), 1.0, [-1.27, 1.27], 8.4, ["page 1, P.C.B. layout: holes 1.0, 2.54 apart", "page 1: 2.54 wide, the plastic 2.5 high, the pins 5.7 above it and 3.0 below, 0.64 square"]],
    ["C492401", "PZ254V-11-02P", "XFCN", 2, "pinrow2", LCSC("3b85a1cdf6ed945f2e278f00c1e42442", "C492401"), 1.02, [-1.25, 1.25], 8.8],
    ["C492403", "PZ254V-11-04P", "XFCN", 4, "pinrow4", LCSC("3b85a1cdf6ed945f2e278f00c1e42442", "C492403"), 1.02, [-1.25, 1.25], 8.8],
  ].map(([part, name, maker, count, pattern, sheet, hole, [low, high], tall, read]) => ({
    part, name, maker, what: `male header 1x${count}`, sheet, read: read || ["page 1, P.C.B. hole layout: holes 1.02, 2.54 apart", "page 1: 2.5 wide, the plastic 2.5 high, the pins 6.1 +-0.2 above it and 3.0 +-0.2 below, 0.64 square"],
    land: "recommended", pattern, rule: HEADER(0.91), pads: row(count, 1.5, hole), pins: Object.fromEntries(row(count).map(([n]) => [n, String(n)])), body: [-count * 1.27, low, count * 1.27, high], tall, below: 3.2,
    zero: 0, zeroFrom: SAME + ". The row lies from left to right",
  })),
  ...[["C541850", "PM254V-11-03-H85", 3, "pinrow3_female", "af0d96c840da8f18a05276b787d46de6", 0.15, 0.2], ["C2832270", "PM254V-11-07-H85", 7, "pinrow7_female", "5aa023c30ffb4f607882b69ea05af7aa", 0.25, 0.25]].map(([part, name, count, pattern, hash, more, longer]) => ({
    part, name, maker: "XFCN", what: `female header 1x${count}`, sheet: LCSC(hash, part),
    read: ["page 1, PCB layout: holes 1.02, 2.54 apart", `page 1: ${(count * 2.54 + 0.5).toFixed(2)} x 2.5, 8.5 +-${more} high, pins 3.2 +-${longer} long under the body and 0.64 x 0.40 thick, 3 A`],
    land: "recommended", pattern, rule: HEADER(0.76), pads: row(count, 1.5, 1.02), pins: Object.fromEntries(row(count).map(([n]) => [n, String(n)])), body: [-count * 1.27 - 0.25, -1.25, count * 1.27 + 0.25, 1.25], tall: 8.5 + more, below: +(3.2 + longer).toFixed(2),
    zero: 0, zeroFrom: SAME + ". The row lies from left to right",
  })),
];

/**
 * Plain resistors and ceramic capacitors, by their size and not by their number: they are made alike by everybody and work either way round.
 * They lie from left to right, at 0 as at 180, as all of them do in the supplier's drawings that were looked at (0402 to 1206).
 */
export const sizes = {
  resistor: {
    words: "Chip Resistor - Surface Mount", maker: "Vishay", sheet: "https://www.vishay.com/docs/20035/dcrcwe3.pdf", land: "recommended",
    read: "page 11, D/CRCW e3: length, width and largest height; recommended pads for reflow soldering G (between them), Y (length), X (width)",
    //        long  wide  tall   G     Y     X
    "0402": [1.0, 0.5, 0.4, 0.45, 0.6, 0.6], "0603": [1.55, 0.85, 0.5, 0.75, 0.75, 1.0], "0805": [2.0, 1.25, 0.6, 1.0, 0.95, 1.45], "1206": [3.2, 1.6, 0.6, 1.5, 1.05, 1.8],
  },
  capacitor: {
    words: "Multilayer Ceramic Capacitors", maker: "Samsung", sheet: LCSC("02336ea48ea44ca18c72517dd3cb7b47", "C15008"), land: "package", rule: "the patterns 0402 to 1206 of tscircuit. The sheet has limits and no numbers (page 76): a pad narrower than the part and wider than 2/3 of it, and reaching out beyond it by 2/3 to 1 times its height, because with more solder there is more stress on the part and it cracks sooner. These patterns are 12 to 28 % wider than the part and reach out less, so they are usual and not what this sheet prefers",
    read: "page 6, dimensions: length, width and height of the highest kind of each size, such as C15008 (1206, 1.6 +-0.2)",
    "0402": [1.0, 0.5, 0.55], "0603": [1.6, 0.8, 0.9], "0805": [2.0, 1.25, 1.45], "1206": [3.2, 1.6, 1.8],
  },
};
