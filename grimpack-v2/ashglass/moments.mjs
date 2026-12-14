// All timing here is in 60 Hz game ticks. Framing is in arena coordinates.
// The camera stays fixed across a switch so the contact point never jumps.
export const scenes = [
  {
    id:'knell', title:'The Knell', setting:'Night I · Cinder Gate', first:363, length:180, take:401,
    crop:[411,393,1.64], poster:409,
    line:'A single toll buys you three strikes.',
    direction:'The ring of water throws five enemies back. Watch the gold sight move from one target to the next. Hold your aim to choose where each echo lands.',
    moments:[
      [402,'The shove',400,366],
      [420,'First answer',287,312],
      [450,'Second answer',483,467],
      [480,'Third answer',506,526]
    ]
  },
  {
    id:'grasp', title:'The Grasp', setting:'Night III · Hanger’s Wood', first:239, length:210, take:336,
    crop:[610,268,1.59], poster:336,
    line:'The hand flinches before you do.',
    direction:'The eye opens in a crack in the ivory. The lane turns turquoise for the last half-second. Dash through it and the fingers close on empty water.',
    moments:[
      [270,'The lane opens',477,285],
      [330,'The last half-second',475,285],
      [337,'The cut',538,263],
      [350,'The recoil',657,288]
    ]
  },
  {
    id:'vesper', title:'The Volley', setting:'Night X · Vesper’s Belfry', first:2238, length:150, take:2286,
    crop:[433,320,1.65], poster:2338,
    line:'She breathes in through the faces in her hem.',
    direction:'Fourteen paths cross a crowded room. Give the eye one place to rest. The robe opens as the music drops. The instant it snaps shut, every shot is airborne.',
    moments:[
      [2287,'The intake',413,298],
      [2339,'Before release',413,267],
      [2340,'Release',413,293],
      [2365,'The gaps between shots',382,331]
    ]
  },
  {
    id:'fall', title:'The Fall', setting:'Night X · Vesper’s Belfry', first:2364, length:180, take:2388,
    crop:[405,302,1.93], poster:2476,
    line:'Her dress falls. Someone is still standing.',
    direction:'The killing blow gets lost behind a tower. Bring the robe forward and drop it in strips, starting at the hem. Leave the mask on the figure underneath until the last iron knock.',
    moments:[
      [2436,'The killing blow',413,292],
      [2453,'The hem comes apart',426,287],
      [2480,'The figure inside',442,231],
      [2512,'The mask drops',442,312]
    ]
  }
];
