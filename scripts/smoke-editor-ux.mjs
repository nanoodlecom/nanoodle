#!/usr/bin/env node
// Fresh browser, local static assets and stubbed Describe changes only. Never
// attaches to a signed-in browser; external POSTs fail before leaving the page.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const {chromium}=await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : 'playwright');
const mime={'.html':'text/html','.js':'application/javascript','.mjs':'application/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.css':'text/css','.wasm':'application/wasm'};
const hook='window.__describeTest={submit,selectVersion,capture:captureDescribeState,restore:restoreDescribeState,isBusy:()=>busy,setPlanner:fn=>{runGptdiff=fn;}};\n';
const server=createServer(async(req,res)=>{try{
 const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
 const asset=pathname.endsWith('/') ? pathname+'index.html' : extname(pathname) ? pathname : pathname+'.html';
 const path=resolve(root,'.'+asset);if(!path.startsWith(root+'/'))throw Error('path');
 let bytes=await readFile(path);if(path===resolve(root,'index.html')){const text=bytes.toString();assert(text.includes('  async function submit(){'));bytes=Buffer.from(text.replace('  async function submit(){',hook+'  async function submit(){'));}
 res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream'});res.end(bytes);
 }catch(e){console.error('fixture asset failure',req.url,e.message);res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://localhost:'+server.address().port;
let browser;const errors=[],externalPosts=[];
try{
 browser=await chromium.launch({...(process.env.NANOODLE_CHROMIUM?{executablePath:process.env.NANOODLE_CHROMIUM}:{})});
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 await context.route('**/*',route=>{
  const req=route.request(),u=new URL(req.url());if(u.origin===base)return route.continue();
  if(req.method()!=='GET'){externalPosts.push({method:req.method(),host:u.host,path:u.pathname});return route.abort();}
  if(/\/api\/v1\/(?:chat|image|video|audio|3d)-models$/.test(u.pathname))return route.fulfill({contentType:'application/json',body:'{"data":[]}'});
  return route.abort();
 });
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async d=>{errors.push(d.message());await d.dismiss();});await page.goto(base);
 await page.waitForFunction(()=>window.__describeTest&&typeof readWorkspaces==='function'&&!wsRestorePending&&readWorkspaces());
 await page.evaluate(()=>{
  claimInitialCanvas();ensureAuth=()=>true;window.__allRuns=0;window.__plans=0;
  const startRun=runAll;
  runAll=fresh=>{window.__allRuns++;window.__fresh=fresh;startRun(fresh);};
  applyGraphData({v:1,nodes:[{id:'n1',type:'text',x:0,y:0,fields:{text:'A before'}}],links:[]});flushSave();
  window.__describeTest.setPlanner(async prev=>{window.__plans++;const next=structuredClone(prev);next.nodes[0].fields.text='A applied '+window.__plans;return {rawDiff:'offline',next};});
 });
 await page.keyboard.press('Control+Enter');
 await page.locator('.node[data-id="n1"][data-status="done"]').waitFor();
 assert.equal(await page.evaluate(()=>window.__allRuns),1,'the first canvas shortcut runs once');
 assert.equal(await page.evaluate(()=>window.__fresh),true,'the canvas shortcut requests a fresh run');
 const input=page.locator('#describegoal'), prompt='  make the first change  ';
 await input.fill(prompt);await input.press('Control+Enter');
 await page.waitForFunction(()=>!window.__describeTest.isBusy()&&window.__describeTest.capture().versions.length===2);
 assert.equal(await input.inputValue(),prompt);
 await page.locator('#describego').click();
 await page.waitForFunction(()=>!window.__describeTest.isBusy()&&window.__describeTest.capture().versions.length===3);
 assert.equal(await input.inputValue(),prompt);assert.equal(await page.evaluate(()=>window.__plans),2);
 assert.equal(await page.evaluate(()=>window.__allRuns),1);
 await input.fill('A next request');const a=await page.evaluate(()=>readWorkspaces().active);
 const b=await page.evaluate(()=>{openExampleWorkspace({v:1,nodes:[{id:'n1',type:'text',fields:{text:'B'}}],links:[]},'B','offline-b');return readWorkspaces().active;});
 assert.equal(await input.inputValue(),'');await input.fill('B request');await page.evaluate(id=>switchWorkspace(id),a);
 assert.equal(await input.inputValue(),'A next request');assert.equal(await page.locator('#describeversions [data-ver]').count(),3);
 const before=await page.evaluate(()=>JSON.stringify(window.__describeTest.capture()));
 await page.evaluate(id=>{const old=workspaceStorage.setItem;let writes=0;workspaceStorage.setItem=(k,v)=>{if(k==='noodle_graph'&&++writes===3)throw Error('offline final-save fixture');return old(k,v);};try{switchWorkspace(id);}finally{workspaceStorage.setItem=old;}},b);
 assert.equal(await page.evaluate(()=>readWorkspaces().active),a);assert.equal(await page.evaluate(()=>JSON.stringify(window.__describeTest.capture())),before);
 await page.locator('#describeversions [data-ver="0"]').click();assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('data-ver')),'0');assert.equal(await input.inputValue(),'A next request');
 for(const flags of [{isComposing:true},{keyCode:229}])await input.evaluate((el,flags)=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...flags})),flags);
 assert.equal(await page.evaluate(()=>window.__plans),2);assert.equal(await input.inputValue(),'A next request');
 await input.press('Enter');await page.waitForFunction(()=>!window.__describeTest.isBusy()&&window.__plans===3);assert.equal(await page.evaluate(()=>window.__allRuns),1);
 console.log('✓ real editor Apply: Ctrl+Enter and Apply reuse the exact prompt, IME ignored, focused version chip, distinct A/B drafts/history and failed-switch rollback');
 const tabA=page.locator('.wstab[data-id="'+a+'"]');
 const tabB=page.locator('.wstab[data-id="'+b+'"]');
 await tabA.press('ArrowRight');
 assert.equal(await page.evaluate(()=>document.activeElement.dataset.id),b);
 await page.keyboard.down('Control');
 await page.keyboard.down('Enter');
 await page.keyboard.down('Enter'); // repeat while held
 await page.keyboard.up('Enter');
 await page.keyboard.up('Control');
 assert.equal(await page.evaluate(()=>window.__allRuns),2,'the first Ctrl+Enter after switching tabs runs once');
 await page.locator('.node[data-id="n1"][data-status="done"]').waitFor();
 await page.keyboard.press('ArrowLeft');
 assert.equal(await page.evaluate(()=>document.activeElement.dataset.id),a);
 await page.keyboard.press('Meta+Enter');
 assert.equal(await page.evaluate(()=>window.__allRuns),3,'Cmd+Enter also runs from keyboard-selected tabs');
 await page.locator('.node[data-id="n1"][data-status="done"]').waitFor();
 await tabB.press('Enter');
 assert.equal(await page.evaluate(()=>readWorkspaces().active),b,'plain Enter activates the focused tab');
 assert.equal(await page.evaluate(()=>window.__allRuns),3);
 const nodeText=page.locator('.node[data-id="n1"] textarea').first();
 const text=await nodeText.inputValue();
 await nodeText.press('End');
 await nodeText.press('Enter');
 assert.equal(await nodeText.inputValue(),text+'\n','plain Enter still inserts a newline in node text');
 await nodeText.press('Control+Enter');
 assert.equal(await page.evaluate(()=>window.__allRuns),3,'editing a node field keeps the Run shortcut inactive');
 await tabA.press('Enter');
 console.log('✓ real editor Run: first canvas and tab shortcuts, plain Enter tab activation, and node input focus');
 // FileReader is a real asynchronous graph-replacement path. Resolve the
 // original planner only after a new graph/draft/status own the composer.
 await input.fill('request for the old graph');
 await page.evaluate(()=>{
  window.__describeTest.setPlanner(prev=>new Promise(resolve=>{window.__finishOldPlan=()=>{const next=structuredClone(prev);next.nodes[0].fields.text='STALE PLANNER OUTPUT';resolve({rawDiff:'offline',next});};}));
  window.__pendingOldPlan=window.__describeTest.submit();
 });
 await page.waitForFunction(()=>window.__describeTest.isBusy()&&window.__finishOldPlan);
 const savedText='A long draft saved at the original card size. '.repeat(30);
 const loadDraft=()=>page.locator('#loadfile').setInputFiles({name:'replacement.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({v:1,nodes:[{id:'n1',type:'text',x:0,y:0,fields:{text:savedText}}],links:[]}))});
 await loadDraft();
 assert.match(await page.locator('#status').textContent(),/Stop first/,'File Load normally waits for Describe to finish');
 // As in the switch test below, simulate a late replacement in the fixture only.
 const guard=await page.evaluateHandle(()=>window.describeChangeBusy);
 try{
  await page.evaluate(()=>{window.describeChangeBusy=()=>false;});
  await loadDraft();
  await page.waitForFunction(text=>serializeGraph().nodes[0]?.fields.text===text,savedText);
 }finally{await page.evaluate(original=>{window.describeChangeBusy=original;},guard);await guard.dispose();}
 assert.ok(await nodeText.evaluate(el=>el.scrollHeight>el.clientHeight&&!el.style.height),'opening a saved draft does not fit it as generated text');
 const replacement=await page.evaluate(()=>{document.querySelector('#describegoal').value='new file draft';document.querySelector('#describestatus').textContent='new file status';return JSON.stringify({graph:serializeGraph(),describe:window.__describeTest.capture(),status:document.querySelector('#describestatus').innerHTML});});
 await page.evaluate(async()=>{window.__finishOldPlan();await window.__pendingOldPlan;});
 assert.equal(await page.evaluate(()=>JSON.stringify({graph:serializeGraph(),describe:window.__describeTest.capture(),status:document.querySelector('#describestatus').innerHTML})),replacement,'a late planner must not overwrite a real File Load, its versions, draft or status');
 console.log('✓ deferred planner after actual File Load preserves the replacement graph, versions, draft and status');
 for(const awayBack of [false,true]){
  await input.fill('request before switching');
  const navigation=await page.evaluate(()=>{
   const source=readWorkspaces().active,other=readWorkspaces().tabs.find(t=>t.id!==source).id;
   window.__describeTest.setPlanner(prev=>new Promise(resolve=>{window.__finishSwitchPlan=()=>{const next=structuredClone(prev);next.nodes[0].fields.text='STALE SWITCH OUTPUT';resolve({rawDiff:'offline',next});};}));
   window.__pendingSwitchPlan=window.__describeTest.submit();return {source,other};
  });
  await page.waitForFunction(()=>window.__describeTest.isBusy()&&window.__finishSwitchPlan);
  await page.evaluate(id=>switchWorkspace(id),navigation.other);
  assert.equal(await page.evaluate(()=>readWorkspaces().active),navigation.source,'the normal busy guard still blocks switching');
  // Fault injection only: exercise the real switch transaction as if a stale
  // navigation arrived despite its UI busy guard. Never weaken production guards.
  const state=await page.evaluate(({source,other,awayBack})=>{
   const guard=window.describeChangeBusy;window.describeChangeBusy=()=>false;
   try{switchWorkspace(other);if(awayBack)switchWorkspace(source);}finally{window.describeChangeBusy=guard;}
   document.querySelector('#describegoal').value='draft after navigation';document.querySelector('#describestatus').textContent='status after navigation';
   return JSON.stringify({active:readWorkspaces().active,graph:serializeGraph(),describe:window.__describeTest.capture(),status:document.querySelector('#describestatus').innerHTML});
  },{...navigation,awayBack});
  await page.evaluate(async()=>{window.__finishSwitchPlan();await window.__pendingSwitchPlan;});
  assert.equal(await page.evaluate(()=>JSON.stringify({active:readWorkspaces().active,graph:serializeGraph(),describe:window.__describeTest.capture(),status:document.querySelector('#describestatus').innerHTML})),state);
 }
 console.log('✓ deferred switch and away/back completions preserve the owning workspace; normal busy guard remains enforced');
 // Grow by actual Blank/Example paths; a file Load intentionally replaces the
 // selected graph, and must leave every other workspace and its bytes intact.
 const expected=new Map();for(const id of await page.evaluate(()=>readWorkspaces().tabs.map(t=>t.id))){const text=await page.evaluate(id=>{switchWorkspace(id);return serializeGraph().nodes.find(n=>n.type==='text')?.fields.text;},id);expected.set(id,text);}
 for(let count=3;count<=33;count++){
  const id=await page.evaluate(count=>{const g={v:1,nodes:[{id:'n1',type:'text',x:0,y:0,fields:{text:'workspace '+count}}],links:[]};if(count%2){chooseWorkspace('blank');applyGraphData(g);flushSave();}else openExampleWorkspace(g,'Example '+count,'offline-example-'+count);return readWorkspaces().active;},count);
  expected.set(id,'workspace '+count);assert.equal(await page.evaluate(()=>readWorkspaces().tabs.length),count);
  if([16,17,33].includes(count)){
   const text='loaded file '+count;await page.locator('#loadfile').setInputFiles({name:'offline-load.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({v:1,nodes:[{id:'n1',type:'text',fields:{text}}],links:[]}))});
   await page.waitForFunction(text=>serializeGraph().nodes[0]?.fields.text===text,text);expected.set(id,text);assert.equal(await page.evaluate(()=>readWorkspaces().tabs.length),count);
  }
 }
 const strip=await page.locator('#wstabs').evaluate(el=>({overflow:el.scrollWidth>el.clientWidth,vertical:el.scrollHeight>el.clientHeight+2}));assert(strip.overflow);assert.equal(strip.vertical,false);
 await page.waitForFunction(()=>!workspacePersistence().pending);await page.reload();await page.waitForFunction(()=>!wsRestorePending&&readWorkspaces()?.tabs.length===33);
 for(const [id,text] of expected){assert.equal(await page.evaluate(id=>{switchWorkspace(id);return serializeGraph().nodes.find(n=>n.type==='text')?.fields.text;},id),text);}
 await page.setViewportSize({width:390,height:844});await page.locator('#wsdrop').click();assert.equal(await page.locator('#wsdropmenu .wsrow').count(),33);
 const menu=await page.locator('#wsdropmenu').evaluate(el=>({scroll:el.scrollHeight>el.clientHeight,left:el.getBoundingClientRect().left,right:el.getBoundingClientRect().right}));assert(menu.scroll);assert(menu.left>=0&&menu.right<=390);
 await page.locator('#wsdropmenu .wsname').first().click();assert.equal(await page.locator('#wsdropmenu').isVisible(),false);
 await page.setViewportSize({width:1440,height:1000});
 const fileInput=page.locator('#loadfile');
 const suffixes=(await fileInput.getAttribute('accept')).split(',').filter(s=>s.startsWith('.')).sort();
 assert.deepEqual(suffixes,['.json','.noodle']);
 const local={v:1,files:['private.jpg'],bindings:[{node:'photo',field:'image',path:'private.jpg'}]};
 const workflow={v:1,name:'Århus edit',nodes:[
  {id:'photo',type:'upload',x:0,y:0,fields:{}},
  {id:'note',type:'text',x:320,y:0,fields:{text:'A new workflow'}},
  {id:'service',type:'endpoint',x:660,y:0,fields:{auth:'private credential'}}
 ],links:[],desktop:local};
 const original=await page.evaluate(()=>readWorkspaces().active);
 await fileInput.setInputFiles({name:'download (2).NOODLE',mimeType:'application/octet-stream',buffer:Buffer.from(JSON.stringify(workflow))});
 await page.waitForFunction(()=>readWorkspaces()?.tabs.length===34 && graph.nodes[1]?.fields.text==='A new workflow');
 await page.getByText('Attach the linked media here to run this desktop workflow.',{exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>readWorkspaces().tabs.find(t=>t.id===readWorkspaces().active).name),workflow.name);
 if(!await page.locator('#save').isVisible()) await page.locator('#morebtn').click();
 const [saved]=await Promise.all([page.waitForEvent('download'),page.locator('#save').click()]);
 assert.equal(saved.suggestedFilename(),'Århus edit.noodle');
 const bytes=await readFile(await saved.path(),'utf8');
 const copy=JSON.parse(bytes);
 assert.equal(copy.name,workflow.name);
 assert.deepEqual(copy.nodes.map(n=>n.id),workflow.nodes.map(n=>n.id));
 assert(!bytes.includes('private') && !copy.desktop && !copy.graph);
 await page.evaluate(id=>switchWorkspace(id),original);
 assert.equal(await page.evaluate(()=>serializeGraph().nodes.find(n=>n.type==='text')?.fields.text),expected.get(original));
 await page.evaluate(text=>{
  const dt=new DataTransfer();
  dt.items.add(new File([text],'backup.noodle',{type:'application/json'}));
  document.querySelector('#editor').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
 },bytes);
 await page.waitForFunction(()=>readWorkspaces()?.tabs.length===35 && graph.nodes[1]?.fields.text==='A new workflow');
 // Open the same pre-.noodle web backup under each supported filename.
 const oldWeb=await readFile(resolve(root,'scripts/fixtures/legacy-noodle-graph.json'));
 const prior=JSON.parse(oldWeb);
 for(const name of ['Night desk.json','Night desk.noodle-graph.json','Night desk.noodle']){
  await fileInput.setInputFiles({name,mimeType:'application/json',buffer:oldWeb});
  await page.waitForFunction(text=>serializeGraph().nodes[0]?.fields.text===text,prior.nodes[0].fields.text);
  const loaded=await page.evaluate(()=>serializeGraph());
  assert.equal(loaded.nodes[1].fields.image,prior.nodes[1].fields.image);
  assert.deepEqual(loaded.links,prior.links);
  assert.deepEqual(loaded.view,prior.view);
  if(name.endsWith('.json')){
   assert.equal(await page.evaluate(()=>readWorkspaces().tabs.length),35);
   await page.evaluate(()=>undo());
   await page.waitForFunction(()=>graph.nodes[1]?.fields.text==='A new workflow');
  }
 }
 await page.waitForFunction(()=>readWorkspaces()?.tabs.length===36 && readWorkspaces().tabs.some(t=>t.name==='Night desk'));
 const [again]=await Promise.all([page.waitForEvent('download'),page.locator('#save').click()]);
 assert.equal(again.suggestedFilename(),'Night desk.noodle');
 const reopened=JSON.parse(await readFile(await again.path(),'utf8'));
 assert.equal(reopened.v,1);
 assert.equal(reopened.nodes[1].fields.image,prior.nodes[1].fields.image);
 assert.deepEqual(reopened.view,prior.view);
 assert(!reopened.graph && !reopened.desktop);
 assert.deepEqual(externalPosts,[]);assert.deepEqual(errors,[]);
 console.log('✓ .noodle picker, filename, drop, desktop links, private fields and older web JSON backups');
 console.log('✓ 33 workspaces: Blank/Example beyond16, file Load at16/17/33, every graph restored after reload, desktop strip and mobile picker usable; zero external POSTs');
}catch(e){console.error('Browser fixture errors:',JSON.stringify(errors));throw e;}
finally{await browser?.close();await new Promise(r=>server.close(r));}
