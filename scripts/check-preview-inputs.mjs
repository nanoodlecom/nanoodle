#!/usr/bin/env node
// Previewing a file can never start a run, open an imported URL or revive stale output.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = file => readFileSync(new URL("../"+file,import.meta.url),"utf8");
const site = read("index.html"), app = read("play.html");
const node = (id,type,fields={}) => ({id,type,fields,out:{},el:{dataset:{},isConnected:true,querySelector:()=>null}});
const connect = (from,to,port="image",out=port) => ({from:{node:from.id,port:out},to:{node:to.id,port}});
const input = node("a","upload"), dest = node("b","resize"), words = node("w","text",{text:"300"});
const byId = id => graph.nodes.find(n=>n.id===id);
const graph = {byId,nodes:[input,dest,words],links:[connect(input,dest),connect(words,dest,"width","text")]};
const local = "data:image/png;base64,AA==", url = "https://example.com/unopened.png";
const OPENED_LINKS = new Map(), INPUT_PREVIEWS = {"examples/clip.mp4":{}};
const step = () => new Promise(resolve=>queueMicrotask(resolve));
const wire = (n,port)=>byId(graph.links.find(l=> l.to.node===n.id && l.to.port===port)?.from.node)?.fields.text;
const setup = {
  graph,byId,OPENED_LINKS,INPUT_PREVIEWS,queueMicrotask,STATE:{graph},console,
  resultStands:n=>!!n.fresh, wiredFieldValue:wire, wiredFieldValuePlay:wire,
  wireOutput:(out,key)=>out?.[key], optNode:n=>!!n.fields.optional
};
const chunk = (source,a,b)=>{
  const i=source.indexOf(a), j=source.indexOf(b, i);
  assert(i>=0 && j>i, a);
  return source.slice(i,j);
};
const through = (source, start, fn, indent="")=>{
  const begin=source.indexOf(start), block=source.indexOf("function "+fn+"(",begin);
  const end=source.indexOf("\n"+indent+"}", block);
  assert(begin>=0 && block>=begin && end>block, fn);
  return source.slice(begin,end+indent.length+2)+"\n";
};
const common = chunk(site,"const leftEmpty =",";") + ";\n" + chunk(site,"const isLocalMedia =",";") + ";\n";
const editor = vm.runInNewContext(common
  +chunk(site,"const answersYesNo =", "// Does this wire open")
  +chunk(site,"function ancestors(targets)", "// the connected component")
  +through(site,"function previewMediaInput(", "refreshMediaPreviews")
  +"({input:previewMediaInput,watch:watchMediaPreview,refresh:refreshMediaPreviews})",{...setup});
const player = vm.runInNewContext(common
  +through(app,"const formPictures = new WeakMap()", "refreshPlayerPreviews", "  ")
  +"({input:playerPreviewInput,watch:watchPlayerPreview,refresh:refreshPlayerPreviews,formPictures})",{...setup});
for(const {input:resolve,watch,refresh} of [editor,player]){
  input.fields={optional:true};
  assert.equal(resolve(dest,"image").status,"empty");
  assert.equal(resolve(dest,"mask").status,"empty");
  input.fields={url,image:url};
  assert.equal(resolve(dest,"image").status,"pending");
  assert.equal(resolve(dest,"image").src,"");
  let paints=0;
  const dispose = watch(dest,()=>["image","width"],()=>paints++);
  await step();
  assert.equal(paints,1);
  refresh(); refresh(); await step();
  assert.equal(paints,1);
  input.fields.image=local;
  refresh(); refresh(); await step();
  assert.equal(paints,2);
  assert.equal(resolve(dest,"image").src,local);
  words.fields.text+="0";
  refresh(); await step();
  assert.equal(paints,3);
  dispose();
  input.fields.image="blob:local";
  refresh(); await step();
  assert.equal(paints,3);
  assert.equal(resolve(dest,"image").src,"blob:local");
}
input.fields={url,image:url};
OPENED_LINKS.set(url,local);
player.formPictures.set(input,{link:url,src:local});
assert.equal(player.input(dest,"image").src,local);
delete input.fields.image;
assert.equal(editor.input(dest,"image").src,local);
input.fields.url+="?different";
assert.equal(editor.input(dest,"image").src,"");
assert.equal(player.input(dest,"image").src,"");
const clip = node("c","vupload",{video:"examples/clip.mp4"});
graph.nodes.push(clip);
graph.links.push(connect(clip,dest,"video"));
assert.equal(editor.input(dest,"video").status,"pending");
clip.el.querySelector=()=>({src:"blob:played"});
assert.equal(editor.input(dest,"video").src,"blob:played");
let count=0;
editor.watch(dest,["image"],()=>count++);
await step();
dest.el={dataset:{},isConnected:true};
input.fields.image=local;
editor.refresh();
await step();
assert.equal(count,1,"detached card watcher must retire on rebuild");
input.type="lettering";
input.out={image:local,images:[local,"blob:second"]};
assert.equal(editor.input(dest,"image").status,"stale");
input.fresh=true;
assert.equal(editor.input(dest,"image").src,local);
assert.equal(player.input(dest,"image").src,"","player form must not borrow results from a lane");
input.el.dataset.status="run";
assert.equal(editor.input(dest,"image").status,"pending");
input.el.dataset.status="done";
graph.links[0].from.port="images";
assert.equal(editor.input(dest,"image").src,local);
const other = node("d","lettering"), decision = node("e","compare");
other.out={image:"blob:other"}; other.fresh=true;
graph.nodes.push(other,decision);
graph.links.push(connect(other,dest));
assert.equal(editor.input(dest,"image").status,"ambiguous");
graph.links.push(connect(decision,input,"runIf","yes"),connect(decision,other,"runIf","no"));
decision.out={decision:{branch:"yes"},yes:"yes",no:""};
assert.equal(editor.input(dest,"image").status,"ambiguous","unconfirmed branch");
decision.fresh=true;
assert.equal(editor.input(dest,"image").src,local);
decision.out={decision:{branch:"no"},yes:"",no:"no"};
assert.equal(editor.input(dest,"image").src,"blob:other");
decision.el.dataset.status="run";
assert.equal(editor.input(dest,"image").status,"ambiguous");
console.log("✓ Local previews follow current inputs, active branches and form edits without opening imported links");
