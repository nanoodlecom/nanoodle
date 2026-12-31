#!/usr/bin/env node
// Exercise the same layout the editor and app builder use. Local files only.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { cardLayout } from '../share-card.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = ['noodle-graph.json'];
for (const dir of ['examples', 'scripts/fixtures/mcp']) {
  for (const file of readdirSync(join(root,dir),{recursive:true})) {
    if (file.endsWith('.json')) files.push(join(dir,file));
  }
}

let count=0, compact=0;
for (const file of files) {
  const json=JSON.parse(readFileSync(join(root,file),'utf8'));
  const graph=json?.graph || json;
  // Ignore the catalogs and standalone run logs.
  if (!Array.isArray(graph?.nodes) || !Array.isArray(graph?.links)) continue;
  const before=JSON.stringify(graph), layout=cardLayout(graph);
  assert.ok(layout,file);
  assert.equal(JSON.stringify(graph),before,file);
  const {nodes,wires,width,height,highlights}=layout;
  assert.equal(nodes.length,graph.nodes.filter(n=>n.type!=='comment').length,file);
  assert.equal(wires.length,graph.links.length,file);
  for (const [i,n] of nodes.entries()) {
    assert.ok(n.title && n.type!=='Step','Unlabeled step in '+file);
    assert.ok(n.x-width/2>=50 && n.x+width/2<=1150,file);
    assert.ok(n.y-height/2>105 && n.y+height/2<(highlights.length ? 378 : 520),file);
    for (const m of nodes.slice(i+1)) {
      assert.ok(Math.abs(n.x-m.x)>width || Math.abs(n.y-m.y)>height,'Overlapping steps in '+file);
    }
  }
  for (const {from,to,kind} of wires) {
    assert.ok(from.x<to.x && from.outputs.has(kind) && to.inputs.has(kind),file);
  }
  if (highlights.length) {
    assert.equal(new Set(highlights).size,3,file);
    assert.ok(highlights.every(n=>nodes.includes(n)),file);
    compact++;
  }
  count++;
}
assert.ok(count>=300 && compact>0);

const unknown={id:'start',type:'future',name:'  A\n  name  '};
const step=(type,id=type)=>({id,type});
const connect=(a,b,port='text')=>({from:{node:a,port},to:{node:b}});
const neverRead=()=>assert.fail('Read a field, media, or note while preparing the preview');
const first=Object.defineProperties(step('text'),{fields:{get:neverRead},media:{get:neverRead}});
const comment=Object.defineProperty(step('comment'),'name',{get:neverRead});
const graph={nodes:[first,step('music'),comment,unknown],links:[connect('text','music')]};
const parsed=cardLayout(graph);
assert.equal(parsed.nodes.length,3);
assert.equal(parsed.nodes[2].title,'A name');
assert.deepEqual([...parsed.nodes[1].outputs],['audio']);
assert.deepEqual([...cardLayout({nodes:[step('endpoint')]}).nodes[0].outputs],[]);
for (const [type,kind] of Object.entries({artdirector:'text',build3d:'model3d',spellforge:'image',livingworlds:'model3d'})) {
  assert.deepEqual([...cardLayout({nodes:[step(type)]}).nodes[0].outputs],[kind]);
}
const network=Object.defineProperty(step('voicenet'),'fields',{get:neverRead});
const talk=cardLayout({nodes:[network,step('game')],links:[connect('voicenet','game','network')]});
assert.equal(talk.nodes[0].title,'Voice Network');
assert.equal(talk.wires[0].kind,'network');
assert.deepEqual([...cardLayout({nodes:[network]}).nodes[0].outputs],['network']);
const face=Object.defineProperty(step('lipsync3d'),'fields',{get:neverRead});
assert.deepEqual([...cardLayout({nodes:[face]}).nodes[0].outputs],['model3d']);
const line=cardLayout({nodes:[step('aupload'),face],links:[connect('aupload','lipsync3d','audio')]});
assert.deepEqual([...line.nodes[1].outputs],['model3d','audio']);
const island=cardLayout({
  nodes:[step('livingworlds'),step('llm')],
  links:[connect('livingworlds','llm','map')],
});
assert.equal(island.wires[0].kind,'text');
for (const type of ['collisionnet','effectsnet','steeringnet','voicenet']) {
  assert.deepEqual([...cardLayout({nodes:[step(type)]}).nodes[0].outputs],['network']);
  const layout=cardLayout({nodes:[step(type),step('game')],links:[connect(type,'game','network')]});
  assert.equal(layout.wires[0].kind,'network');
}
const source=['sheet','layout','frame7','model','yes','no'];
const paired=cardLayout({
  nodes:[step('slice-3d','a'),step('llm','b')],
  links:source.map(port=>connect('a','b',port)),
});
assert.deepEqual(paired.wires.map(w=>w.kind),['image','text','image','model3d','text','text']);
assert.equal(cardLayout({nodes:[comment]}),null);
assert.equal(cardLayout({nodes:[step('text'),step('llm')],links:[connect('text','llm'),connect('llm','text')]}),null);
assert.equal(cardLayout({nodes:Array.from({length:30},(_,i)=>step('text',i))}),null);
assert.equal(cardLayout(null),null);
console.log(`Checked ${count} graph layouts, including ${compact} compact diagrams, port colors and label privacy.`);
