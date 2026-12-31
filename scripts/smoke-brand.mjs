#!/usr/bin/env node
// Exercise real editor CSS and both shortening paths. Every request is served
// locally or rejected, including the short-link POST. No public links or runs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { nodes as drawings, types } from './lib/brand-icons.mjs';

const playwright = await import(process.env.NANOODLE_PLAYWRIGHT
  ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : 'playwright');
const engine = process.env.NANOODLE_TEST_BROWSER || 'chromium';
assert(['chromium','firefox','webkit'].includes(engine));
const browser = await playwright[engine].launch({
  executablePath:engine==='chromium' ? process.env.NANOODLE_CHROMIUM : undefined, headless:true,
});
const root = new URL('../',import.meta.url);
const origin = 'https://nanoodle.com';
const link = 'https://link.nanoodle.com';
const graphs = await Promise.all([
  'examples/library/restore-the-photo.json', 'examples/library/bistable-check.json',
  'scripts/fixtures/mcp/sing.json', 'scripts/fixtures/mcp/humanize-comment.json',
  'scripts/fixtures/mcp/idea-to-3d-model.json', 'scripts/fixtures/mcp/talking-avatar.json',
  'examples/field-notes/domino-material-sounds.json', 'noodle-graph.json',
].map(async f=>JSON.parse(await readFile(new URL(f,root)))));
const photo = graphs[0];

function urlFor(graph,app=false,plain=false) {
  const json = JSON.stringify(app ? {v:1,graph} : graph);
  const prefix = app ? '/play#a='+(plain?'u':'') : plain ? '/#j=' : '/#g=';
  return origin+prefix+(plain ? Buffer.from(json) : gzipSync(json)).toString('base64url');
}

async function fixture(width,stall=false,options={}) {
  const context = await browser.newContext({viewport:{width,height:860},hasTouch:width<600,reducedMotion:'reduce',...options});
  // A sandboxed app frame cannot use service workers. Omit the feature here,
  // and exercise the actual registration in smoke-offline.mjs.
  await context.addInitScript(()=>{delete Navigator.prototype.serviceWorker;});
  const page = await context.newPage();
  const errors=[], posts=[], fetches=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',async route=>{
    const req=route.request(), {origin:host,pathname:path}=new URL(req.url());
    if (host===link && path==='/api/links') {
      const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Content-Type','Access-Control-Allow-Methods':'POST'};
      if (req.method()==='OPTIONS') return route.fulfill({status:204,headers});
      if (req.method()==='POST') {
        posts.push(req.postDataJSON());
        return route.fulfill({headers,json:{shortUrl:link+'/not-live'}});
      }
    }
    if (host!==origin || req.method()!=='GET' || path.includes('..') ||
        !/^\/(?:[\w.-]+|(?:brand|vendor|i18n)\/[\w./-]+)?$/.test(path)) return route.abort();
    const file=new URL(({'/':'index.html','/play':'play.html'})[path] || path.slice(1),root);
    if (path==='/share-card.mjs') {
      fetches.push(path);
      if (stall) return; // Leave the optional import pending until this context closes.
    }
    if (path==='/play') {
      const bytes=await readFile(file);
      // This host keeps its handlers module-private. Expose only the actual
      // shortening function on the local test copy.
      const body=bytes.toString().replace('async function shortenWith(', 'window.shortenWith=shortenWith;async function shortenWith(');
      return route.fulfill({body,contentType:'text/html; charset=utf-8'});
    }
    return route.fulfill({path:fileURLToPath(file),...(path.endsWith('.mjs')?{contentType:'text/javascript'}:{})})
      .catch(()=>route.abort());
  });
  async function shorten(url) {
    const result=await page.evaluate(url=>shortenWith('nanolink',url),url);
    assert.equal(result,link+'/not-live');
    assert.equal(posts.length,1);
    const body=posts.shift();
    assert.equal(body.url,url);
    return body.card;
  }
  return {page,errors,fetches,shorten,close:()=>context.close()};
}

// The phone intro spans the screen. Wider screens have room on either side.
async function holidayLayout(width,height) {
  const {page,errors,close}=await fixture(width,false,{viewport:{width,height}});
  try {
    await page.goto(origin+'/?holiday=christmas&lang=fr');
    await page.waitForFunction(()=>appWorkspaceReady && !wsRestorePending);
    await page.evaluate(()=>document.fonts.ready);
    const tree=page.locator('.fest-xmas .fest-right .fest-ornaments');
    await tree.waitFor({state:'visible'});
    const overlaps=await tree.evaluate(el=>{
      const a=el.getBoundingClientRect();
      return [...document.querySelectorAll('#canvashint,#world .node,#cornerpills,#sitelinks')].some(other=>{
        const b=other.getBoundingClientRect();
        return a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top;
      });
    });
    assert.equal(overlaps,false,'tree overlaps intro, nodes or links at '+width);
    assert.deepEqual(errors,[]);
  } finally { await close(); }
}

// The corner button is there only while decorations are. It never covers its
// neighbours, and it says where the decorations can be brought back.
async function holidayOff(width,height) {
  const {page,errors,close}=await fixture(width,false,{viewport:{width,height}});
  const art=page.locator('#holidays'), off=page.locator('#holidayoff');
  const ready=()=>page.waitForFunction(()=>appWorkspaceReady && !wsRestorePending);
  const inMenu=()=>page.evaluate(()=>!!$('holidaytoggle').closest('#morepop'));
  try {
    await page.goto(origin+'/?holiday=christmas-eve&lang='+(width>1100?'en':'fr'));
    await ready();
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(await off.getAttribute('aria-label'),width>1100?'Hide holiday decorations':'Masquer les décorations de fête');
    assert.equal(await off.evaluate(el=>el.textContent.trim()),'','just the symbol');
    const covered=await off.evaluate(el=>{
      // The list of running nodes opens just above this corner, and the
      // estimate and the view buttons reach toward it from the right.
      $('runest').hidden=false;
      $('runest').textContent='~$0.17 '+t('with live models');
      for(const id of ['undo','redo','fit']){ $(id).hidden=false; $(id).style.display='flex'; }
      const node=graph.nodes[0];
      node.el.dataset.status='run'; paintRunLive();
      const a=el.getBoundingClientRect(), hits=['examples','githublink','sitelinks','undo','redo','fit','runest','runlive','describebar'].filter(id=>{
        const b=$(id).getBoundingClientRect();
        return !b.width || a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top;
      });
      delete node.el.dataset.status; paintRunLive();
      return hits;
    });
    assert.deepEqual(covered,[],'corner button overlaps at '+width);
    const before=await page.evaluate(()=>JSON.stringify([serializeGraph(),panX,panY,scale]));
    await off.focus();
    await page.keyboard.press('Enter');
    assert.ok(await off.isHidden());
    assert.ok(await art.isHidden());
    assert.equal(await art.locator('.hd').count(),0);
    assert.equal(await page.evaluate(()=>document.activeElement.id),'examples');
    assert.match(await page.locator('#toast').textContent(),await inMenu() ? /⋯/ : /at the top/);
    assert.equal(await page.evaluate(()=>JSON.stringify([serializeGraph(),panX,panY,scale])),before);
    await page.reload();
    await ready();
    assert.ok(await off.isHidden(),'still off on reload');
    if(await inMenu()) await page.locator('#morebtn').click();
    await page.locator('#holidaytoggle').click();
    assert.ok(await art.isVisible());
    assert.ok(await off.evaluate(el=>!el.hidden));
    assert.deepEqual(errors,[]);
  } finally { await close(); }
}

// Visit in the evening west of UTC, when the UTC calendar is already a day ahead.
// The real midnight timer, a sleeping tab and the user's local preference must
// all work without changing the graph, its camera or its share link.
async function holidays() {
  const {page,errors,close}=await fixture(1366,false,{timezoneId:'America/Los_Angeles'});
  const art=page.locator('#holidays'), toggle=page.locator('#holidaytoggle');
  const graph=JSON.parse(await readFile(new URL('guide/greeting.json',root)));
  const ready=()=>page.waitForFunction(()=>appWorkspaceReady && !wsRestorePending);
  const snapshot=()=>page.evaluate(()=>JSON.stringify(serializeGraph()));
  const resume=async time=>{
    await page.clock.setSystemTime(new Date(time));
    await page.evaluate(()=>window.dispatchEvent(new Event('pageshow')));
  };
  try {
    await page.clock.install({time:new Date('2026-12-25T23:59:00-08:00')});
    await page.goto(urlFor(graph));
    await ready();
    await page.evaluate(()=>document.fonts.ready);
    const before=await snapshot();
    assert.equal(await art.getAttribute('data-season'),'christmas');
    await page.locator('#holidays .hd').waitFor();
    assert.equal(await art.getAttribute('data-day'),'christmas-day');
    assert.equal(await art.getAttribute('aria-hidden'),'true');
    assert.equal(await art.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
    assert.equal(await art.evaluate(el=>el.getAnimations({subtree:true}).length),0,'reduced motion');

    await page.clock.fastForward(61000);
    assert.equal(await art.getAttribute('data-season'),'new-year');
    assert.equal(await art.locator('.hd').count(),0,'Christmas Day is cleared away');
    assert.ok(await art.locator('.fest-xmas').first().isHidden());
    assert.ok(await page.locator('#holidayyear').isVisible());
    assert.equal(await page.locator('#holidayyear').textContent(),'2027');
    await toggle.click();
    assert.ok(await art.isHidden());
    assert.equal(await toggle.getAttribute('aria-pressed'),'false');
    assert.equal(await snapshot(),before);
    await page.reload();
    await ready();
    assert.ok(await art.isHidden(),'still off on reload');

    await page.setViewportSize({width:320,height:620});
    await page.locator('#morebtn').click();
    await page.locator('#morepop #holidaytoggle').click();
    assert.ok(await art.isVisible());
    assert.equal(await toggle.getAttribute('aria-pressed'),'true');
    assert.ok(await page.evaluate(()=>$('top').scrollWidth<=innerWidth+1));
    // Rewire the greeting by hand. The spark follows only a successful snap,
    // and the reduced-motion setting keeps it out of the gesture entirely.
    const wireToA=async id=>{
      const port=(node,port)=>page.locator(`.port[data-node="${node}"][data-port="${port}"]`);
      await port(id,'text').dragTo(port('n3','a'));
      assert.equal(await page.evaluate(()=>graph.links.find(l=>l.to.port==='a').from.node),id);
    };
    await wireToA('n2');
    const spark=()=>page.locator('#holidaypop').evaluate(el=>el.style.left);
    assert.equal(await spark(),'');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await wireToA('n1');
    assert.match(await spark(),/px$/);
    await resume('2027-01-05T23:59:00-08:00');
    assert.equal(await page.locator('#holidayyear').textContent(),'2027');
    await page.clock.fastForward(61000);
    assert.ok(await art.isHidden());
    assert.ok(await toggle.evaluate(el=>el.hidden));
    await resume('2027-11-30T23:59:00-08:00');
    assert.ok(await art.isHidden());
    await page.clock.fastForward(61000);
    assert.equal(await art.getAttribute('data-season'),'christmas');
    assert.ok(await art.isVisible());

    await page.goto(origin+'/?holiday=new-year&lang=de');
    await ready();
    assert.equal(await page.locator('#holidayyear').textContent(),'2028');
    assert.equal(await toggle.getAttribute('aria-label'),'Festtagsdeko');
    const url=new URL(await page.evaluate(()=>buildShareUrl('graph')));
    assert.equal(url.search,'?lang=de');
    assert.match(url.hash,/^#(g|j)=/);
    assert.deepEqual(errors,[]);
    console.log(engine,'Local holiday boundaries, reduced motion, mobile toggle and clean shares');
  } finally { await close(); }
}

// Special days bring a scene of their own from vendor/holidays. Cross midnight into and out of them in an open tab,
// far east and far west of UTC, and check that the workflow never changes and nothing is left behind.
async function specialDays(timezoneId,offset) {
  const {page,errors,close}=await fixture(1366,false,{timezoneId,reducedMotion:'no-preference'});
  const art=page.locator('#holidays'), scene=page.locator('#holidays .hd'), hat=page.locator('#top .hd-hat');
  const graph=JSON.parse(await readFile(new URL('guide/greeting.json',root)));
  const topping=()=>page.locator('#world .node').first().evaluate(el=>getComputedStyle(el,'::before').content);
  const day=async id=>{
    await page.waitForFunction(id=>holidayScene?.day===id,id);
    assert.equal(await art.getAttribute('data-day'),id);
    assert.equal(await scene.count(),1); assert.equal(await hat.count(),1);
    assert.equal(await art.locator('.fest-xmas').first().isVisible(),false,'only one scene at a time');
  };
  try {
    await page.clock.install({time:new Date('2026-12-23T23:58:30'+offset)});
    await page.goto(urlFor(graph));
    await page.waitForFunction(()=>appWorkspaceReady && !wsRestorePending);
    const before=await page.evaluate(()=>JSON.stringify(serializeGraph()));
    assert.equal(await art.getAttribute('data-day'),null);
    assert.ok(await art.locator('.fest-xmas .fest-left').isVisible());
    await page.clock.fastForward(91000);
    await day('christmas-eve');
    // A computer that slept with the tab in view sends no event. The clock is looked at every minute.
    await page.clock.setSystemTime(new Date('2026-12-25T07:30:00'+offset));
    await page.clock.runFor(61000);
    await day('christmas-day');
    assert.notEqual(await topping(),'none','snow on the cards');
    // The lights follow the wires, including while a card moves.
    const lit=()=>page.evaluate(()=>[document.querySelector('.hd-wires path[style]').getAttribute('d'),
      [...document.querySelectorAll('#wires path.wire')].map(p=>p.getAttribute('d')).join('')]);
    let [lights,wires]=await lit();
    assert.ok(wires); assert.equal(lights,wires);
    await page.evaluate(()=>{ panX+=30; applyWorld(); redraw(); });
    [lights,wires]=await lit();
    assert.equal(lights,wires);
    const gifts=()=>art.locator('.hd-gift:not([hidden])').count();
    const few=await gifts();
    await page.evaluate(()=>$('run').classList.add('running'));
    await page.evaluate(()=>{ for(const n of graph.nodes) n.el.dataset.status='done'; $('run').classList.remove('running'); });
    await page.waitForFunction(n=>document.querySelectorAll('.hd-gift:not([hidden])').length>n,few);
    await page.locator('#holidaytoggle').click();
    assert.equal(await scene.count(),0); assert.equal(await hat.count(),0);
    assert.equal(await topping(),'none'); assert.equal(await art.getAttribute('data-day'),null);
    await page.locator('#holidaytoggle').click();
    await day('christmas-day');
    await page.clock.setSystemTime(new Date('2026-12-25T23:59:30'+offset));
    await page.clock.runFor(61000);
    assert.equal(await scene.count(),0); assert.equal(await hat.count(),0); assert.equal(await topping(),'none');
    assert.equal(await art.getAttribute('data-season'),'new-year');
    assert.equal(await page.evaluate(()=>JSON.stringify({...serializeGraph(),view:undefined,panX:undefined})),JSON.stringify({...JSON.parse(before),view:undefined,panX:undefined}));
    // If the file cannot be loaded, the ordinary season stays.
    await page.route('**/vendor/holidays/*',route=>route.abort());
    await page.goto(origin+'/?holiday=christmas-day&lang=ja');
    await page.waitForFunction(()=>appWorkspaceReady && !wsRestorePending);
    await art.locator('.fest-xmas .fest-left').waitFor();
    assert.equal(await art.getAttribute('data-day'),null);
    assert.deepEqual(errors,[]);
    console.log(engine,timezoneId,'Christmas Eve and Day in an open tab, after sleep, hidden, and without their file');
  } finally { await close(); }
}

// A scene can still be downloading when its day ends or when someone hides the decorations.
async function slowScene() {
  const {page,errors,close}=await fixture(1366,false,{timezoneId:'America/Denver'});
  const art=page.locator('#holidays'), scenes=page.locator('#holidays .hd'), hats=page.locator('#top .hd-hat');
  let release, held=new Promise(done=>{release=done;});
  const midnight=async date=>{ await page.clock.setSystemTime(new Date(date)); await page.evaluate(()=>dispatchEvent(new Event('pageshow'))); };
  const settle=async()=>{ release(); await page.waitForTimeout(400); };
  try {
    await page.route('**/vendor/holidays/christmas.mjs',async route=>{ await held; await route.fallback(); });
    await page.clock.install({time:new Date('2026-12-24T23:59:40-07:00')});
    await page.goto(origin+'/');
    await page.waitForFunction(()=>appWorkspaceReady && !wsRestorePending);
    await midnight('2026-12-25T00:00:05-07:00');
    await settle();
    assert.equal(await art.getAttribute('data-day'),'christmas-day');
    assert.equal(await scenes.count(),1); assert.equal(await hats.count(),1);
    // Load again on Christmas night, hide it, and let the day end first.
    held=new Promise(done=>{release=done;});
    await midnight('2026-12-25T23:59:40-07:00');
    await page.reload();
    await page.waitForFunction(()=>appWorkspaceReady && !wsRestorePending);
    await page.locator('#holidaytoggle').click();
    await midnight('2026-12-26T00:00:05-07:00');
    await page.locator('#holidaytoggle').click();
    await settle();
    assert.equal(await scenes.count(),0); assert.equal(await hats.count(),0);
    assert.equal(await art.getAttribute('data-day'),null);
    assert.ok(await art.locator('.fest-ny .fest-right').isVisible(),'the ordinary season follows');
    // Off and on again quickly still leaves one scene.
    await midnight('2026-12-25T12:00:00-07:00');
    await page.evaluate(()=>{ for(let i=0;i<8;i++) $('holidaytoggle').click(); });
    await page.waitForFunction(()=>holidayScene?.day==='christmas-day');
    assert.equal(await scenes.count(),1); assert.equal(await hats.count(),1);
    // A large workflow moves first and is decorated when it is still. No lights stay behind on wires that have gone.
    const wires=n=>page.evaluate(n=>{ const nodes=[],links=[]; for(let i=0;i<=n;i++){ nodes.push({id:'n'+(i+1),type:'llm',x:i*260,y:0,fields:{}}); if(i) links.push({id:'l'+i,from:{node:'n'+i,port:'text'},to:{node:'n'+(i+1),port:'prompt'}}); }
      applyGraphData({v:1,nodes,links}); redraw(); return Promise.resolve().then(()=>!!document.querySelector('.hd.hd-busy')); },n);   // asked at once: the rest is short
    assert.ok(await wires(30),'a large workflow puts the scene aside');
    await wires(5);
    await page.waitForTimeout(400);
    assert.equal(await page.locator('.hd.hd-busy').count(),0);
    assert.equal(await page.evaluate(()=>document.querySelector('.hd-wires path[style]').getAttribute('d').split('M').length-1),5);
    assert.deepEqual(errors,[]);
    console.log(engine,'A slow scene, a day that ends first, quick hiding and a large workflow');
  } finally { release(); await close(); }
}

// Test machines have no graphics card, so the scenes above hold still. Say there is one, on a small page, and watch
// the lights and the snow start, celebrate a finished run, ignore a failed one, and stop for reduced motion.
async function movement() {
  const {page,errors,close}=await fixture(480,false,{viewport:{width:480,height:520},reducedMotion:'no-preference'});
  try {
    await page.addInitScript(()=>{ window.OffscreenCanvas=class{ getContext(){ return {getExtension:()=>null,getParameter:()=>'Test card',RENDERER:0}; } };
      window.drawn=0; const fill=CanvasRenderingContext2D.prototype.fill; CanvasRenderingContext2D.prototype.fill=function(...a){ if(this.canvas.className==='hd-sky') drawn++; return fill.apply(this,a); }; });
    await page.goto(origin+'/?holiday=christmas-day');
    await page.locator('.hd.hd-live').waitFor();
    await page.waitForFunction(()=>drawn>0);
    const finish=async status=>{
      await page.evaluate(()=>$('run').classList.add('running'));
      await page.locator('.hd.hd-running').waitFor();
      await page.evaluate(status=>{ for(const n of graph.nodes) n.el.dataset.status=''; for(const n of graph.nodes) n.el.dataset.status=status; $('run').classList.remove('running'); },status);
      await page.waitForTimeout(250);
      const from=await page.evaluate(()=>drawn);
      await page.waitForTimeout(500);
      return await page.evaluate(()=>drawn)-from;
    };
    const failed=await finish('error'), good=await finish('done');
    assert.ok(good>failed*2 && good>100,'a finished run is celebrated '+good+' '+failed);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.waitForTimeout(100);
    const from=await page.evaluate(()=>drawn);
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(()=>drawn),from,'nothing moves with reduced motion');
    assert.equal(await page.locator('.hd.hd-live').count(),0);
    // Rockets open in the middle of a frame. The sky is still drawn once a frame, and not at all once it is hidden.
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.goto(origin+'/?holiday=new-years-day');
    await page.locator('.hd.hd-live').waitFor();
    await page.evaluate(()=>{ window.skies=window.frames_=0; const clear=CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect=function(...a){ if(this.canvas.className==='hd-sky') skies++; return clear.apply(this,a); };
      (function count(){ frames_++; requestAnimationFrame(count); })(); });
    await finish('done');
    await page.waitForTimeout(4000);
    const sky=await page.evaluate(()=>[skies,frames_]);
    assert.ok(sky[0]>5 && sky[0]<=sky[1]+3,'one drawing a frame after the rockets: '+sky);
    await page.locator('#morebtn').click();
    await page.locator('#morepop #holidaytoggle').click();
    const hidden=await page.evaluate(()=>skies);
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(()=>skies),hidden,'hiding the scene stops the sky');
    assert.deepEqual(errors,[]);
    console.log(engine,'Moving scenes start, celebrate a finished run, and stop for reduced motion');
  } finally { await close(); }
}

// Count down in an open tab, let the year arrive at the visitor's own midnight, and finish on January 2.
async function newYear(width,timezoneId,offset) {
  const {page,errors,close}=await fixture(width,false,{timezoneId,reducedMotion:'no-preference'});
  const art=page.locator('#holidays');
  const scene=id=>page.waitForFunction(id=>holidayScene?.day===id && document.querySelectorAll('#holidays .hd').length===1,id);
  try {
    await page.clock.install({time:new Date('2027-12-31T21:14:30'+offset)});
    await page.goto(origin+'/?lang=pt');
    await page.waitForFunction(()=>appWorkspaceReady && !wsRestorePending);
    await scene('new-years-eve');
    assert.match(await page.locator('.hd-clock').textContent(),/^2:45:\d\d$/);
    assert.equal(await page.locator('.hd .fest-year').textContent(),'2028');
    assert.ok(await page.locator('.hd-last').isHidden());
    const ball=()=>page.locator('.hd-ball').evaluate(el=>parseFloat(el.style.transform.slice(11)));
    assert.equal(await ball(),0);
    await page.clock.setSystemTime(new Date('2027-12-31T23:59:50.500'+offset));
    await page.clock.runFor(1500);
    assert.ok(await ball()>100,'the ball is nearly down');
    assert.ok(await page.locator('.hd-last').isVisible());
    assert.ok(Number(await page.locator('.hd-last').textContent())<=10);
    await page.evaluate(()=>dispatchEvent(new Event('pageshow')));   // the clock was set by hand, so look at it again
    await page.clock.runFor(10000);
    await scene('new-years-day');
    assert.equal(await page.locator('.hd .fest-year').textContent(),'2028');
    assert.equal(await page.locator('.hd-greeting').textContent(),'Feliz Ano Novo');
    assert.ok(await page.locator('.hd-dawn svg').isHidden(),'still dark just after midnight');
    await page.clock.setSystemTime(new Date('2028-01-01T08:00:00'+offset));
    await page.clock.runFor(1500);
    assert.ok(await page.locator('.hd-dawn svg').isVisible());
    await page.clock.setSystemTime(new Date('2028-01-02T00:00:30'+offset));
    await page.clock.runFor(61000);
    assert.equal(await page.locator('#holidays .hd').count(),0);
    assert.ok(await art.locator('.fest-ny .fest-right').isVisible());
    assert.equal(await page.locator('#holidayyear').textContent(),'2028');
    await page.goto(origin+'/?holiday=midnight');
    await scene('new-years-eve');
    assert.equal(new URL(await page.evaluate(()=>buildShareUrl('graph'))).search,'');
    await page.clock.runFor(16000);
    await scene('new-years-day');
    assert.deepEqual(errors,[]);
    console.log(engine,width,timezoneId,'New Year countdown, midnight, morning and the day after');
  } finally { await close(); }
}

// The rest of the year in one open tab: every scene comes at midnight, speaks the visitor's language, and leaves
// nothing behind the day after. American days stay in American time zones.
async function restOfYear(width,timezoneId,lang,american) {
  const {page,errors,close}=await fixture(width,false,{timezoneId,reducedMotion:'no-preference'});
  const graph=JSON.parse(await readFile(new URL('guide/greeting.json',root)));
  // Local times, first and last day. The browser reads them in its own time zone.
  const days=[['valentines-day','2027-02-14','2027-02-14'],['st-patricks-day','2027-03-17','2027-03-17'],['easter','2027-03-26','2027-03-28'],
    ['mothers-day','2027-05-09','2027-05-09',true],['fathers-day','2027-06-20','2027-06-20',true],['independence-day','2027-07-04','2027-07-04',true],
    ['halloween','2027-10-25','2027-10-31'],['thanksgiving','2027-11-25','2027-11-28',true]];
  const at=async(date,time)=>{ await page.clock.setSystemTime(await page.evaluate(s=>+new Date(s),date+'T'+time)); await page.evaluate(()=>dispatchEvent(new Event('pageshow'))); };
  const state=()=>page.evaluate(()=>({ scenes:document.querySelectorAll('#holidays .hd').length, hats:document.querySelectorAll('#top .hd-hat').length,
    topping:getComputedStyle(document.querySelector('#world .node'),'::before').content, day:$('holidays').dataset.day||'', hidden:$('holidaytoggle').hidden, off:$('holidays').hidden,
    words:document.querySelector('.hd-greeting')?.textContent||'', moving:document.getAnimations().filter(a=>a.effect?.getComputedTiming().iterations===Infinity).length }));
  try {
    // WebKit names a graphics card on every machine. Say there is none, so that every engine draws the still scenes.
    await page.addInitScript(()=>{ window.OffscreenCanvas=class{ getContext(){ return null; } }; });
    await page.clock.install({time:new Date('2027-02-10T12:00:00Z')});
    await page.goto(urlFor(graph).replace('/#','/?lang='+lang+'#'));
    await page.waitForFunction(()=>appWorkspaceReady && !wsRestorePending);
    const before=await page.evaluate(()=>JSON.stringify(serializeGraph())), bare=await state();
    assert.deepEqual([bare.scenes,bare.hidden,bare.off],[0,true,true]);
    const said=new Set();
    for (const [id,first,last,us] of days) {
      await at(first,'00:00:01');
      if (us && !american) {
        await page.waitForTimeout(50);
        assert.deepEqual(await state(),bare,id+' stays in the United States');
        continue;
      }
      await page.waitForFunction(id=>holidayScene?.day===id,id);
      const on=await state();
      assert.deepEqual([on.scenes,on.hats,on.day,on.hidden,on.off],[1,1,id,false,false],id);
      assert.notEqual(on.topping,'none',id+' decorates the cards');
      assert.equal(on.moving,0,id+' holds still without a graphics card');
      assert.ok(on.words && !said.has(on.words),id); said.add(on.words);
      assert.equal(lang==='en',on.words.startsWith('Happy '),id+' is translated: '+on.words);
      assert.ok(await page.evaluate(()=>$('top').scrollWidth<=innerWidth+1),id+' hat fits the toolbar');
      // Results, a card with no wires and a run change the picture, never the graph.
      await page.evaluate(()=>{ $('run').classList.add('running'); });
      await page.evaluate(()=>{ for(const n of graph.nodes) n.el.dataset.status='done'; $('run').classList.remove('running'); });
      await page.clock.runFor(400);
      await page.evaluate(()=>{ for(const n of graph.nodes) n.el.dataset.status='idle'; });
      await at(last,'23:59:58');
      assert.equal((await state()).day,id);
      await page.clock.runFor(3000);
      assert.deepEqual(await state(),bare,id+' leaves nothing behind');
    }
    assert.equal(await page.evaluate(()=>JSON.stringify(serializeGraph())),before);
    assert.deepEqual(errors,[]);
    console.log(engine,width,timezoneId,lang,said.size,'holidays through the year in one tab');
  } finally { await close(); }
}

// With a graphics card every scene moves: at rest, while a wire is pulled, during a run, and after a good one.
async function yearMoves() {
  const {page,errors,close}=await fixture(390,false,{viewport:{width:390,height:760},reducedMotion:'no-preference'});   // tall enough for every drawing
  try {
    await page.addInitScript(()=>{ window.OffscreenCanvas=class{ getContext(){ return {getExtension:()=>null,getParameter:()=>'Test card',RENDERER:0}; } };
      window.drawn=0; const fill=CanvasRenderingContext2D.prototype.fill; CanvasRenderingContext2D.prototype.fill=function(...a){ if(this.canvas.className==='hd-sky') drawn++; return fill.apply(this,a); }; });
    for (const id of ['valentines-day','st-patricks-day','easter','mothers-day','fathers-day','independence-day','halloween','thanksgiving']) {
      await page.goto(origin+'/?holiday='+id);
      await page.locator('.hd.hd-live').waitFor();
      // The editor may still be drawing its wires, which takes the loose one away. Pull it again until the scene has seen it.
      await page.waitForFunction(()=>{ const wires=$('wires'), seen=document.querySelector('.hd-tip:not([hidden])');
        if(!wires.querySelector('.temp')){ const loose=document.createElementNS('http://www.w3.org/2000/svg','path'); loose.setAttribute('class','temp'); loose.setAttribute('d','M10 10C40 10 80 90 120 90'); wires.append(loose); }
        return !!seen; });
      await page.evaluate(()=>{ document.querySelector('#wires .temp')?.remove(); $('run').classList.add('running'); });
      await page.locator('.hd.hd-running').waitFor();
      const from=await page.evaluate(()=>{ for(const n of graph.nodes) n.el.dataset.status='done'; $('run').classList.remove('running'); return drawn; });
      await page.waitForFunction(from=>drawn>from+20,from);
      assert.ok(await page.evaluate(()=>document.getAnimations().some(a=>a.effect?.getComputedTiming().iterations===Infinity)),id+' moves');
      await page.locator('#morebtn').click();
      await page.locator('#morepop #holidaytoggle').click();
      assert.equal(await page.locator('.hd, .hd-hat').count(),0,id+' hides');
      await page.evaluate(()=>localStorage.removeItem('noodle_hide_holidays'));
      assert.deepEqual(errors,[],id);
    }
    console.log(engine,'Every holiday scene moves with a graphics card');
  } finally { await close(); }
}

async function savedApps(width) {
  const {page,close,errors}=await fixture(width);
  try {
    const greeting=JSON.parse(await readFile(new URL('guide/greeting.json',root)));
    greeting.nodes[0].name='Opening';
    await page.goto(urlFor(greeting,true));
    const frame=page.frameLocator('#appframe');
    await frame.locator('.step-symbol').first().waitFor({state:'visible'});
    assert.ok(await frame.locator('.step-symbol path').first().getAttribute('d'));
    await page.locator('#bar .brand img').evaluate(img=>img.decode());
    assert.ok(await page.locator('#bar .brand img').isVisible());
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);

    // Populate the local drawer just as the editor would. A missing media
    // type used to silently turn uploaded video, audio and models into Text.
    await page.evaluate(()=>{
      const apps=['text','upload','vupload','aupload','mupload'].map((type,i)=>({
        id:'saved-'+i,title:type,updated:Date.now()-i,
        graph:{v:1,nodes:[{id:'n1',type,x:0,y:0,fields:{}}],links:[]},
      }));
      localStorage.setItem('noodle_apps', JSON.stringify(apps));
    });
    await page.goto(origin+'/play');
    // On a shared app the small bar keeps Remix and Agent visible.
    // Its title, saved apps and language picker are in More together.
    if (width < 500) {
      await page.locator('body.recipient #openeditor').waitFor();
      await page.locator('#agentbtn').waitFor();
      await page.locator('#barmore').click();
    }
    await page.locator('#myapps').waitFor();
    if (width < 500) {
      await page.setViewportSize({width:320,height:680});
      await page.locator('#bar').evaluate(()=>document.fonts.ready);
      for (const label of ['My apps','Meine Apps','Mes apps','Mis apps','Meus apps','マイアプリ']) {
        const bar=await page.locator('#bar').evaluate((bar,name)=>{
          bar.querySelector('#myapps span').textContent=name;
          return {title:bar.querySelector('.title-wrap').clientWidth,lang:bar.querySelector('#langbtn-b select').clientWidth,
            width:bar.scrollWidth,available:innerWidth};
        },label);
        assert.ok(bar.title>=60 && bar.lang>=38 && bar.width<=bar.available+1, label+' '+JSON.stringify(bar));
      }
      await page.locator('#myapps span').evaluate(el=>el.textContent='My apps');
      await page.setViewportSize({width,height:860});
    }
    await page.locator('#myapps').click();
    for (const [title,type,label] of [['text','text','Text'],['upload','image','Image'],
      ['vupload','video','Video'],['aupload','audio','Audio'],['mupload','model3d','3D model']]) {
      const row=page.locator('.am-row').filter({has:page.getByText(title,{exact:true})});
      const chip=row.locator('.am-chip').first();
      assert.equal((await chip.innerText()).trim(),label);
      assert.equal(await chip.locator('path').getAttribute('d'),types[type]);
    }
    assert.deepEqual(errors,[]);
    console.log(engine,width,'Embedded app icons and all five saved app inputs');
  } finally { await close(); }
}

async function editor(width) {
  const {page,close,errors,fetches}=await fixture(width);
  try {
    await page.goto(urlFor(photo));
    await page.waitForFunction(n=>appWorkspaceReady && !wsRestorePending &&
      document.querySelectorAll('#wires .wire').length===n,photo.links.length);
    await page.evaluate(()=>document.fonts.ready);
    const measure=()=>page.evaluate(()=>{
      redraw();
      const wire=document.querySelector('#wires path.wire[data-link="l1"]');
      const stroke=()=>getComputedStyle(wire).strokeWidth;
      const result={
        snapshot:JSON.stringify(serializeGraph()),
        d:wire.getAttribute('d'), hit:getComputedStyle(wire.previousElementSibling).strokeWidth,
        color:wire.getAttribute('stroke'), width:stroke(), coarse:matchMedia('(pointer:coarse)').matches,
        port:getComputedStyle(document.querySelector('.port')).width,
        forward:wirePath(0,10,200,20), backward:wirePath(20,10,10,20),
      };
      wire.classList.add('eg-trace');
      result.trace=stroke();
      wire.classList.remove('eg-trace');
      wire.classList.add('armed');
      result.remove=stroke();
      wire.classList.remove('armed');
      return result;
    });
    const base=await measure();
    assert.equal(base.port,base.coarse?'16px':'13px');
    assert.equal(base.width,'2.5px');
    assert.equal(base.hit,'14px');
    assert.equal(base.trace,'4px');
    assert.equal(base.remove,'3.5px');
    assert.equal(base.color,'#ff79c6');
    assert.equal(base.forward,'M 0 10 C 100 10, 100 20, 200 20');
    assert.equal(base.backward,'M 20 10 C 60 10, -30 20, 10 20');
    const sheet=await page.addStyleTag({content:`:root {
      --nano-noodle-stroke:3.25px; --nano-noodle-hit:17px;
      --nano-noodle-min-bend:24px; --nano-noodle-bend-factor:0.75;
      --nano-noodle-port:15px; --nano-noodle-touch-port:18px;
      --nano-noodle-trace:5px; --nano-noodle-remove:4px;
      --nano-color-image-port:#ff9acf;
    }`});
    const changed=await measure();
    assert.equal(changed.port,changed.coarse?'18px':'15px');
    assert.equal(changed.width,'3.25px');
    assert.equal(changed.hit,'17px');
    assert.equal(changed.trace,'5px');
    assert.equal(changed.remove,'4px');
    assert.equal(changed.color,'#ff9acf');
    assert.equal(changed.forward,'M 0 10 C 150 10, 50 20, 200 20');
    assert.equal(changed.backward,'M 20 10 C 44 10, -14 20, 10 20');
    assert.notEqual(changed.d,base.d);
    assert.equal(changed.snapshot,base.snapshot);
    await sheet.evaluate(element=>element.remove());
    assert.deepEqual(await measure(),base);
    const headers=await page.locator('.node header').evaluateAll(items=>items.map(header=>{
      const icon=header.querySelector('svg.step-symbol');
      const port=header.closest('.node').querySelector('.col.out .port');
      return [icon?.dataset.stepInk,header.dataset.stepInk,port?.dataset.ptype || 'note'];
    }));
    assert.equal(headers.length,photo.nodes.length);
    for (const [icon,heading,port] of headers) {
      assert.equal(icon,port);
      assert.equal(heading,port);
    }
    await page.locator('#addbtn').click();
    // Suggestions can replace the list while it opens. Query and measure in
    // one browser task so detached buttons can't report zero-size drawings.
    const menu=await page.evaluate(()=>Array.from(document.querySelectorAll('#addpop button[data-type]'),button=>{
      const icon=button.querySelector('svg.step-symbol');
      const {width,height}=icon.querySelector('use').getBBox();
      return {id:button.dataset.type,ref:icon.firstElementChild.getAttribute('href'),
        ink:icon.dataset.stepInk,decorative:icon.getAttribute('aria-hidden'),
        drawn:width>0 && height>0 && getComputedStyle(icon).stroke!=='none',
        text:button.innerText.trim().length>0};
    }));
    assert.deepEqual(menu.map(x=>x.id).sort(),Object.keys(drawings).sort());
    for (const item of menu) {
      assert.equal(item.ref,'#step-drawing-'+item.id);
      assert.ok(item.drawn && item.text && item.decorative==='true',item.id);
      assert.equal(item.ink,drawings[item.id].kind,item.id);
    }
    await page.keyboard.press('Escape');
    for (const [type,mode,ink] of [['endpoint','audio','audio'],['render3d','video','video']]) {
      const actual=await page.evaluate(({type,mode})=>{
        const n=addNode(type,10,10,{});
        const control=n.el.querySelector('select[data-f=mode]');
        control.value=mode;
        control.dispatchEvent(new Event('change',{bubbles:true}));
        const header=n.el.querySelector('header');
        return [header.dataset.stepInk,header.querySelector('.step-symbol').dataset.stepInk];
      },{type,mode});
      assert.deepEqual(actual,[ink,ink],type);
    }
    assert.deepEqual(fetches,[]);
    assert.deepEqual(errors,[]);
    console.log(engine,width,'Restored the original wires and unchanged workflow after a studio edit');
  } finally { await close(); }
}

async function previews(app,reference) {
  const {page,shorten,fetches,errors,close}=await fixture(1280);
  try {
    await page.goto(origin+(app?'/play':'/'));
    await page.waitForFunction(()=>typeof shortenWith==='function');
    assert.deepEqual(fetches,[]);
    // Firefox adds a per-context deBG chunk to a canvas PNG. Compare all
    // decoded RGBA pixels, independent of ancillary metadata and compression.
    const pixels=b64=>page.evaluate(async data=>{
      const image=new Image();
      image.src='data:image/png;base64,'+data;
      await image.decode();
      const canvas=document.createElement('canvas');
      canvas.width=image.width;
      canvas.height=image.height;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(image,0,0);
      const rgba=ctx.getImageData(0,0,image.width,image.height).data;
      return [...new Uint8Array(await crypto.subtle.digest('SHA-256',rgba))].join(',');
    },b64);
    const cards=[];
    for (const [index,graph] of graphs.entries()) {
      const b64=await shorten(urlFor(graph,app));
      assert.ok(b64,'Missing preview '+index);
      const png=Buffer.from(b64,'base64');
      assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a');
      assert.equal(png.readUInt32BE(16),1200);
      assert.equal(png.readUInt32BE(20),630);
      assert.ok(png.length<=190*1024);
      const hash=await pixels(b64);
      if (reference) assert.equal(hash,reference[index],'Different editor and player preview '+index);
      cards.push(hash);
    }
    assert.equal(new Set(cards).size,graphs.length);
    const changed=structuredClone(photo);
    for (const n of changed.nodes) {
      n.fields={text:'Private input',prompt:'Sensitive prompt',image:'data:image/png;base64,AA==',auth:'private'};
      if (n.type==='comment') n.name='Private note';
    }
    assert.ok(await pixels(await shorten(urlFor(changed,app,true)))===cards[0],'Leaked fields, media or notes');
    changed.nodes.find(n=>n.type==='upload').name='Public name';
    assert.ok(await pixels(await shorten(urlFor(changed,app,true)))!==cards[0],'Ignored the shared name');
    assert.equal(await shorten(origin+'/#g=invalid'),undefined);
    assert.equal(fetches.length,1);
    assert.deepEqual(errors,[]);
    console.log(engine,app?'player':'editor',cards.length,'portable previews, plain links, labels and private fields');
    return cards;
  } finally { await close(); }
}

// Each part has pages of its own. NANOODLE_BRAND_PART runs one of them, so a change can be tried in parallel.
const part=process.env.NANOODLE_BRAND_PART;
const wants=name=>!part || part===name;
try {
  if (wants('seasons')) {
    await holidayLayout(480,766);
    await holidayLayout(570,945);
    await Promise.all([[1440,900],[961,800],[700,900],[416,740],[390,844],[320,568],[844,390]].map(size=>holidayOff(...size)));
    await holidays();
    await slowScene();
    await movement();
  }
  if (wants('christmas')) {
    await specialDays('Pacific/Kiritimati','+14:00');
    await specialDays('Pacific/Pago_Pago','-11:00');
  }
  if (wants('new-year')) {
    await newYear(1366,'Pacific/Kiritimati','+14:00');
    await newYear(390,'America/Los_Angeles','-08:00');
  }
  if (wants('year')) {
    await restOfYear(1366,'America/Denver','en',true);
    await restOfYear(390,'Europe/Berlin','de',false);
    await yearMoves();
  }
  if (wants('pages')) {
    const { checkPageStyles } = await import('./lib/check-page-styles.mjs');
    await checkPageStyles(browser);
  }
  if (wants('apps')) {
    const { checkAppDirectory } = await import('./smoke-app-directory.mjs');
    await checkAppDirectory(browser);
  }
  if (wants('studio')) {
    await editor(1366);
    await editor(390);
    await savedApps(1366);
    await savedApps(390);
    await previews(true,await previews(false));
    const {page,shorten,fetches,close}=await fixture(390,true);
    try {
      await page.goto(origin+'/');
      assert.equal(await shorten(urlFor(photo)),undefined);
      assert.equal(fetches.length,1);
      console.log(engine,'Shortening still works when the optional preview never loads');
    } finally { await close(); }
  }
} finally { await browser.close(); }
