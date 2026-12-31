#!/usr/bin/env node
// Test triangle intersections between the posed left and right boots.
import { intersections } from "./intersections.mjs";
const groups = ["Left", "Right"].map((side) => [side + "Foot", side + "Toes"]);
console.log(JSON.stringify(intersections(process.argv[2], groups, [[0, 1]], process.argv[3], process.argv[4]), null, 2));
