// A neutral Build 3D sculpture. No shape keys, facial animation or rig metadata.
window.sculpture = {
  build({ group, ball, box, tube, ring, pipe, mesh, extrude, lathe }) {
    const teal = "#68e1c5", deep = "#202241", ink = "#19142c", gold = "#ffb334", red = "#eb593d";
    const white = "#fffae4", plum = "#54335a", steel = "#426382", blue = "#07677b";
    const mat = (color, ext) => ({ color, rough: .58, ...ext });
    const orb = (at,r,c,o={}) => ball(r,mat(c),{at,detail:14,...o});
    const wire = (path,r,c,o={}) => pipe(path,r,mat(c),{detail:12,...o});
    const trim = (at,r,d,c,turn=0) => ring(r,d,mat(c),{at,turn,detail:36});
    const star = (x,y,z,r,c) => extrude(Array.from({length:8},(_,i)=>{
      const a=Math.PI*i/4, k=r*(i%2?.36:1);
      return [Math.cos(a)*k*.8, Math.sin(a)*k];
    }),.018,mat(c),{at:[x,y,z]});
    const base = [
      lathe([[.67,0],[.78,.045],[.79,.13],[.74,.18],[.58,.235],[0,.24]],mat(deep),{detail:40}),
      trim([0,.09,0],.777,.021,gold),
      orb([0,.37,0],[.87,.361,.53],red,{detail:28}),
      orb([0,.39,.14],[.58,.37,.47],"#ff8242",{detail:24}),
      tube(.42,.43,.28,mat(ink),{at:[0,.81,0]}),
      trim([0,.69,0],.54,.121,deep),trim([0,.636,0],.54,.068,white),
      trim([0,.764,0],.5,.071,steel),
      box([.16,.44,.064],mat(deep),{at:[0,.403,.588],round:.03}),
      box([.105,.24,.07],mat(steel),{at:[0,.39,.596],round:.02}),
      orb([0,.455,.647],.045,gold),
      star(-.358,.39,.537,.108,white),
    ];
    for(const side of [-1,1]){
      base.push(orb([side*.681,.357,.021],[.285,.27,.373],red,{turn:[0,0,-side*22]}),
        wire([[side*.59,.628,.14],[side*.654,.56,.365],[side*.696,.43,.42],[side*.715,.25,.37]],.041,white),
        orb([side*.66,.518,.39],.057,gold));
    }
    // The lips, tongue and teeth sit on the curved cheek surface. Every strip has
    // a real vertical extent even at rest so it can open without degenerate faces.
    const front = (x,y) => .819*Math.sqrt(Math.max(.01,1-(x/.946)**2-(y/.91)**2));
    const strip = (name,color,span,centre,half,offset) => {
      const pos=[], idx=[], cols=36;
      for(let i=0;i<=cols;i++){
        const u=2*i/cols-1, x=u*span, arch=.033*(x/.335)**2;
        const a=Math.sqrt(Math.max(.032,1-u*u));
        for(let j=0;j<5;j++){
          const v=(j-2)/2, y=-.343+arch+(centre+v*half)*a;
          pos.push(x,y,front(x,y)+offset+.002*(1-v*v)*a);
          const k=i*5+j;
          if(i&&j)idx.push(k-6,k-1,k,k-6,k,k-5);
        }
      }
      return mesh({pos,idx},mat(color,{both:true}),{name,crease:180});
    };
    const face = [
      orb([0,0,0],[.946,.91,.819],teal,{name:"Head",detail:48}),
      strip("Mouth", "#370f32",.335,0,.016,.016),
      strip("UpperLip", "#195164",.335,.014,.009,.019),
      strip("LowerLip", "#287b80",.335,-.014,.009,.019),
      strip("Teeth",white,.257,.004,.002,.009),
      strip("Tongue","#ff7785",.204,-.006,.003,.009),
      orb([0,-.148,.804],[.064,.04,.045],"#36bfae",{name:"Nose"}),
      orb([-.011,-.126,.839],[.022,.01,.014],"#c4ffdd",{detail:8}),
    ];
    for(const side of [-1,1]){
      const suffix=side<0?"R":"L", a=side*.352;
      const iris = [
        orb([0,0,0],[.239,.293,.112],ink,{detail:32}),
        orb([0,-.016,.043],[.231,.266,.119],white,{detail:30}),
        orb([-side*.022,-.023,.116],[.163,.215,.084],blue,{detail:24}),
        orb([-side*.023,.004,.148],[.154,.185,.069],ink,{detail:22}),
        orb([-.054,.079,.216],[.051,.055,.017],white,{detail:12}),
        orb([.068,.012,.212],[.021,.022,.01],white,{detail:10}),
        orb([.014,-.159,.178],[.061,.021,.012],"#61f6ef",{detail:10}),
      ];
      face.push(group({name:"Eye."+suffix,at:[a,.053,.737],turn:[0,side*20,0]},iris),
        wire([[side*.171,.402,.715],[side*.297,.451,.68],[side*.432,.427,.613],[side*.527,.373,.561]],
          [.025,.059,.049,.014],plum,{name:"Brow."+suffix}),
        orb([side*.59,-.235,front(.59,-.235)],[.148,.067,.023],"#ff9987",{turn:[16,side*38,0],detail:16}));
      for(let i=0;i<4;i++){
        const x=side*(.486+i*.06), y=-.237+.03*(i%2);
        face.push(orb([x,y,front(x,y)+.039],.016-(i%2)*.003,white,{detail:8}));
      }
      // Headset and locking lugs.
      const sideTurn=[0,0,90], sx=side*.905;
      for(const [d,r,h,c] of [[0,.358,.157,deep],[.093,.311,.15,gold],[.167,.251,.06,white],[.208,.178,.049,steel],[.248,.1,.054,deep]]){
        face.push(tube(r,r,h,mat(c),{at:[sx+side*d,.016,-.066],turn:sideTurn,detail:28}));
      }
      face.push(trim([sx+side*.245,.016,-.066],.116,.02,teal,sideTurn));
      for(let i=0;i<3;i++){
        const t=(i*2/3+.15)*Math.PI;
        face.push(orb([sx+side*.205,.016+.218*Math.cos(t),-.066+.218*Math.sin(t)],.025,deep,{detail:8}));
      }
    }
    // Helmet rises behind the face. Two separate curved rims frame the visor.
    face.push(orb([0,.077,-.273],[1.066,1.05,.938],deep,{detail:36}),
      lathe(Array.from({length:20},(_,j)=>{
        const a=j*Math.PI/38;
        return [1.082*Math.cos(a),1.142*Math.sin(a)];
      }),mat(gold),{at:[0,.047,-.28],scale:[1,1,.88],detail:44}),
      ring(1.069,.023,mat("#f48028"),{at:[0,.048,-.28],scale:[1,1,.88],detail:44}));
    const arc=(r,z,up)=>Array.from({length:17},(_,i)=>{
      const a=i/16*Math.PI;
      return [r*Math.cos(a),.018+up*Math.sin(a),.136+z*Math.sin(a)];
    });
    face.push(wire(arc(.955,.434,.734),.115,deep,{detail:34}),
      wire(arc(.989,.408,.802),.112,gold,{detail:34}),
      wire(arc(1,.395,.864),.045,white,{detail:34}),
      orb([0,.948,.617],[.202,.192,.062],red,{turn:[-20,0,0],detail:22}),
      star(0,.95,.698,.131,white));
    for(let i=-1;i<=1;i++){
      face.push(orb([i*.287,.618+Math.abs(i)*.036,.557],[.206,.112,.129],plum,
        {turn:[0,0,i*13+7],detail:18}));
    }
    face.push(wire([[.529,.946,-.113],[.607,1.179,-.117],[.694,1.408,-.087]],.038,deep),
      orb([.561,1.038,-.113],[.099,.095,.091],steel),
      orb([.699,1.425,-.088],.126,red,{detail:22}),
      orb([.664,1.464,.013],.037,white,{detail:10}),
      wire([[-.901,-.141,.052],[-.946,-.378,.35],[-.787,-.559,.564],[-.544,-.57,.728]],.033,deep),
      orb([-.51,-.569,.732],[.124,.081,.093],deep,{detail:18}),
      trim([-.465,-.569,.732],.077,.012,gold,[0,0,90]));
    return group({name:"Pip"},base,group({name:"Helmet",at:[0,1.618,0]},face));
  },
  clips: {
    Idle: {
      seconds: 4,
      move: { Helmet: t => ({turn:[1.5*Math.sin(4*Math.PI*t),3.8*Math.sin(2*Math.PI*t),1.5*Math.cos(2*Math.PI*t)],
        at:[0,.017*Math.sin(4*Math.PI*t),0]}) }
    }
  }
};
