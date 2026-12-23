// Local fixture only. No accounts, presence messages or server participants.
export const floor=[];
let seed=245;
const random=()=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
for(let row=0;row<5;row++){
 for(let lane=-5;lane<=5;lane++){
   if(random()<0.18 || (!lane && row<3))continue;
   const x=lane*0.87+random()*0.62-0.31;
   const y=1.65+row*1.08+random()*0.68;
   floor.push({id:"extra-"+floor.length,role:"audience",displayName:"",sequence:1,x,y,floor:0,heading:Math.atan2(x,10.91-y)+random()*0.5-0.25,clip:"Idle"});
 }
}
