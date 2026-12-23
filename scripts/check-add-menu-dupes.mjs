import assert from "node:assert/strict";
import { editorVM } from "./lib/editor-vm.mjs";

const list = { querySelector: () => null };
const types = { text:"Text", image:"Image", ivideo:"Image to Video", upload:"Image input" };
const env = {
  NODE_TYPES: Object.fromEntries(Object.entries(types).map(([k,title])=>[k,{title, desc:"", group:"Nodes"}])),
  ADD_GROUPS:["Nodes"], ADD_STARTERS:["text","upload"], addRecent:[], LANG:"en", window:{}, esc:String,
  $: id => id==="addlist" ? list : {querySelector:()=>({})},
  addHintMap:()=>null, consumerTypeMap:()=>null, selectedConsumerConfident:()=>false,
  recentTypeMap:()=>null, nextActionHints:()=>null, addBranches:[], branchGroup:()=>""
};
const { renderAddList } = editorVM(["renderAddList","nodeRow","addMatchRank","add3dTie"], env);
for (const [recent,query] of [[[],""],[["text","image","ivideo"],""],[[],"image"]]) {
  env.addRecent = recent;
  renderAddList(query);
  const keys = [...list.innerHTML.matchAll(/data-type="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual([...new Set(keys)].sort(), query ? ["image","ivideo","upload"] : Object.keys(types).sort());
  const duplicates = keys.length - new Set(keys).size;
  assert.equal(duplicates,0);
  console.log("dupes:", duplicates);
}
console.log("ok");
