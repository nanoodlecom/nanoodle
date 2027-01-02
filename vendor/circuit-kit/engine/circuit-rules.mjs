// What the factory can make, in mm. The checks judge by these numbers and the router keeps to them, so both take them from here.
// JLCPCB, rigid boards with two sides, 35 µm copper, at the standard price: https://jlcpcb.com/capabilities/pcb-capabilities, read on 2027-01-02.
export const FACTORY = {
  COPPER_GAP: 0.1, // "Min. trace width and spacing (1oz)": 0.10/0.10 mm. "Pad to track clearance (1oz)": 0.1 mm, "stay well above if possible"
  HOLE_GAP: 0.2, // "NPTH to Track", and "Via hole to Track"
  DRILL_GAP: 0.28, // "PTH to Track": 0.28 mm, measured from the edge of the hole
  EDGE_GAP: 0.2, // "Copper clearance from routed board edges"
  VIA_TO_VIA: 0.2, // "Via Hole-to-Hole Spacing"
  VIA_TO_HOLE: 0.45, // "Pad Hole-to-Hole Spacing"
  VIA_HOLE: 0.3, VIA_RING: 0.2, // a hole of 0.2 or 0.25 mm with less than 0.45 mm of copper around it "will cost more". 0.3 mm never does. VIA_RING: how much wider than the hole its copper is at least
  WIRE: 0.15, // 0.1 mm can be made. This is the least that a board of this kit gets
};
