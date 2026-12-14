// Compute the next 3D steps without holding up the input loop. Each
// transferred array is detached here and can be reused by the main thread.
import {makeRenderer} from './relief.mjs?v=25.1.1';
import {carvePose} from './living.mjs?v=25.1.1';
import {order,swing} from './rig.mjs';

self.onmessage=({data:{company,anchors,k}})=>{
  const render=makeRenderer(192,1);
  for(const id of order.slice(0,7)){
    for(let frame=1;frame<=15;frame++){
      const yaw=swing(frame);
      const {model,options,marks}=carvePose(company,id,frame,anchors[id].pins,yaw,k);
      const rgba=render(model,options).slice();
      self.postMessage({id,frame,yaw,k,marks,rgba},[rgba.buffer]);
    }
  }
  self.postMessage(null);
  self.close();
};
