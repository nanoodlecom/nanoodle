#!/usr/bin/env node
// No provider, browser or FFmpeg needed. Check each thumbnail and clip against
// its capture, then exercise the editor's exact mode and catalog matching.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { modelSamples } from "./gen-model-samples.mjs";
import { editorVM, editorSource } from "./lib/editor-vm.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";

const samples = modelSamples();
const priors = JSON.parse(readFileSync(new URL("../vendor/next-action/corpus/model-suggest.json",import.meta.url))).byNodeType;
const { pickerSampleGroups } = editorVM(["pickerSampleGroups"], { MODEL_SAMPLE_SETS:samples });
const ids = groups => groups.flatMap(g=>g.items.map(i=>i.id));
const matches = ids(samples).map(id=>({ id, name:"catalog " + id, price:"$0.01" }));
for(const [type,mode] of [["image","gen"],["ivideo","i2v"],["tvideo","t2v"]]){
  const groups = pickerSampleGroups(mode, matches);
  assert(groups.length);
  const covered = ids(groups);
  assert.equal(covered.length,new Set(covered).size, "one capture per model per input mode");
  for(const id of Object.keys(priors[type] || {})) assert(covered.includes(id), "No sample for " + id);
  for(const group of groups){
    assert(group.prompt.length > 20);
    if(mode==="i2v") assert(group.frame || group.stillPrompt, "Identify the input, even when the original still is missing");
    for(const row of group.items){
      assert.equal(row.model.name, "catalog " + row.id);
      if(mode!=="gen") assert(row.clip && row.settings.includes(" s"));
    }
  }
  console.log("✓ " + covered.length + " " + type + " model previews from verified captures");
}
const turbo = [{ id:"minimax/h3-max-turbo" }];
assert.equal(pickerSampleGroups("i2v",turbo)[0].frame, "lake-frame");
assert.equal(pickerSampleGroups("t2v",turbo)[0].title, "Two balloons");
assert.equal(pickerSampleGroups("v2v",turbo).length,0);
assert.equal(pickerSampleGroups("edit",matches).length,0);
assert.equal(pickerSampleGroups("gen",[{id:"meta/muse-image"}]).length,0, "no prefix matching");
assert.equal(pickerSampleGroups("gen",[{id:"openai/gpt-image-2.5/flare/text-to-image"}]).length,0,
  "the newer workflow used Flare where a retired Krea made the captured poster");
assert.equal(pickerSampleGroups("i2v",[]).length,0,"no samples for hidden/filtered models");
const ui = editorSource.slice(editorSource.indexOf("function samplePicture("), editorSource.indexOf("function openPicker("));
for(const key of ["Model samples","No sample","Source frame","End frame","Sample prompt","Shared prompt",
  "Source prompt · frame unavailable", ...samples.map(g=>g.title).filter(Boolean),
  ...Array.from(ui.matchAll(/\bt\("([^"]+)"\)/g), m=>m[1])]) assert(inAllLanguages(key),"Missing translation for " + key);
console.log("✓ sample labels and model matching respect catalog visibility, input mode and translations");
