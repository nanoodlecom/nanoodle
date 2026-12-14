// The screen is measured in the same 960 x 640 units at every backing
// resolution. This camera is a view of the run. It never writes to it.
// Keep pointer input registered during hit shake and paused inspection.
export function createDolly(){
  let projection;
  function reset(){projection={z:1,x:0,y:0}}
  reset();
  function remember(matrix,density){
    projection={z:matrix.a/density,x:matrix.e/density,y:matrix.f/density};
  }
  function world(x,y){
    return {x:(x-projection.x)/projection.z,y:(y-projection.y)/projection.z};
  }
  return {reset,remember,world};
}
