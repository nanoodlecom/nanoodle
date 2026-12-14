// Reconstruct only a known scene from the simulated campaign. The handoff
// has no player file and borrows the game's existing non-saving play mode.
import {scenes} from './moments.mjs?v=25.1.1';

export function retrace(Engine,scene,tape,emit){
  const {checkpoint,steps,checks}=tape;
  let next=0,input,live=false;
  const game=Engine.create({checkpoint,emit:(type,d)=>{if(live)emit(type,d)}});
  if(!game.begin())throw Error('Cannot enter this night');
  function advance(limit) {
    for(let n=0;n<limit&&game.tick<scene.take;n++){
      if(game.tick===steps[next]?.[0])input=steps[next++][1];
      game.step(input);
      if(game.phase!=='wave')throw Error('The road has changed');
    }
    if(game.tick!==scene.take)return false;
    const actual=[game.tick,Math.round(game.player.x),Math.round(game.player.y),Math.round(game.player.hp),
      game.kills,game.enemies.length,game.ebolts.length];
    if(!actual.every((v,i)=>v===checks[scene.id][i]))throw Error('Encounter mismatch');
    live=true;
    return true;
  }
  const attempt={game,study:scene.title,watching:false,takeOver:()=>false,step:input=>game.step(input)};
  return {advance,attempt};
}

export async function enterScene(id,proposed,emit,enter,prepare) {
  const scene=scenes.find(item=>item.id===id);
  const $=id=>document.getElementById(id);
  const modal=$('crossing'), bar=$('crossing-line');
  const back=()=>location.replace('https://media.nanoodle.com/subnano/2026-12-14-grimpack-v2/play/ashglass/fights.html'+(proposed?'':'?cut=a')+'#'+scene.id);
  $('crossing-seed').textContent=scene.setting;
  $('crossing-title').textContent=scene.title;
  $('crossing-name').textContent='Returning to the nave…';
  $('crossing-close').textContent='Back to the fight study';
  $('crossing-close').onclick=back;
  modal.oncancel=e=>{e.preventDefault();back()};
  bar.max=scene.take;bar.value=0;
  modal.showModal();
  const res=await fetch('assets/ashglass/fights/takes.agz');
  if(!res.ok)throw Error('Missing campaign recording');
  const takes=await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).json();
  const tape=Object.values(takes).find(t=>Object.hasOwn(t.checks,id));
  const {attempt,advance}=retrace(GrimEngine,scene,tape,emit);
  // Yield while replaying the long nights. No sounds or effects are emitted
  // during the seek. The first user action resumes the normal game clock.
  while(!advance(64)){
    bar.value=attempt.game.tick;
    await new Promise(resolve=>requestAnimationFrame(resolve));
    if(!modal.open)return;
  }
  bar.value=scene.take;
  const ready=prepare?.(attempt.game);
  if(ready)await Promise.race([ready,new Promise(resolve=>setTimeout(resolve,3500))]);
  if(!modal.open)return;
  modal.close();
  enter(attempt,scene.take,back,true);
}
