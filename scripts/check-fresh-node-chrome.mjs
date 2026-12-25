import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bootEditor, graphHash, ORIGIN } from "./check-create-app.mjs";

const nodes=["text","image"].map((type,i)=>({id:type,type,x:i*300,y:0,fields:{}}));
const page=await bootEditor(ORIGIN+await graphHash({nodes,links:[]}),{},{});
const source=readFileSync(new URL("../index.html",import.meta.url),"utf8");
for(const {type} of nodes){
  const n=page.addNode(type,0,0);
  const html=n.el.innerHTML;
  assert.equal(n.el.dataset.status,"idle");
  assert.match(html,/class="dot"/);
  assert.match(source,/\.node\[data-status=idle\] \.dot\s*\{\s*display:none/);
  assert.match(html,/class="node-name"[^>]*placeholder="name…"/);
  const hint=type==="text" ? /optional input/ : /blank = random/;
  assert.match(html,hint);
  const body=html.replace(/<details><summary>(?:Model|Input) options<\/summary>[\s\S]*?<\/details>/g,"");
  assert.doesNotMatch(body,hint);
  console.log(type,"dot: hidden","placeholder: name…","hints top-level: 0");
}
console.log("ok");
