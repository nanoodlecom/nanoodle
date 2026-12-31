#!/usr/bin/env node
// Check each moving glove and forearm against the opposite arm, torso,
// head and legs. The report includes group numbers for each detected pair.
import { intersections } from "./intersections.mjs";
const sides = ["Left", "Right"];
const groups = [
  ...sides.map((side) => [side + "LowerArm", side + "Hand"]),
  ["Hips", "Spine", "Chest"],
  ["Neck", "Head"],
  sides.flatMap((side) => ["UpperLeg", "LowerLeg", "Foot", "Toes"].map((part) => side + part)),
];
const pairs = [
  [0, 1],
  ...sides.flatMap((_, i) => [
    [i, 2],
    [i, 3],
    [i, 4],
  ]),
];
console.log(JSON.stringify(intersections(process.argv[2], groups, pairs, process.argv[3], process.argv[4]), null, 2));
