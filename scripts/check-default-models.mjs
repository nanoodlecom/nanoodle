import assert from "node:assert/strict";
import { editorSource, editorVM } from "./lib/editor-vm.mjs";

const pin = { image:"meta/muse-image/text-to-image", tvideo:"ltx-2-19b", ivideo:"kandinsky6-lite" };
const catalogs = {
  image:[{ id:"new-super-resolution",gen:true,sortUsd:.025 }, {id:pin.image,gen:true,sortUsd:.011}],
  video:[{id:"new-t2v",t2v:true},{id:"new-i2v",i2v:true},{id:pin.tvideo,t2v:true,i2v:true},{id:pin.ivideo,t2v:true,i2v:true}]
};
const NODE_TYPES = {
  image:{modelKind:"image",modelFilter:"gen"}, tvideo:{modelKind:"video",modelFilter:"t2v"},
  ivideo:{modelKind:"video",modelFilter:"i2v"}
};
const declaration = editorSource.match(/const RECOMMENDED_DEFAULTS = \{[\s\S]*?\n\};/)[0];
const { defModelFor } = editorVM(["defModelFor","imageDefaultOk","passesFilter"], {catalogs,NODE_TYPES},declaration);
for (const expected of [pin,{image:"new-super-resolution",tvideo:"new-t2v",ivideo:"new-i2v"}]) {
  for(const [type,id] of Object.entries(expected)){
    assert.equal(defModelFor(type),id);
    console.log(type,id);
  }
  for(const kind of Object.keys(catalogs)) catalogs[kind]=catalogs[kind].filter(m=>!Object.values(pin).includes(m.id));
}
console.log("ok");
