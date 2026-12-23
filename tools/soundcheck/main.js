import {changeDesk,distanceGain} from "../../src/venue/world-show";
import {analyzeSong} from "../../src/venue/world-audio-map";
import {floor} from "./floor.js";
import {createWorldVenueScene} from "../../src/venue/preview-scene";
import {WORLD_ART_03_MANIFEST} from "../../src/venue/world-art-release";
const $ = id => document.getElementById(id);
const audio = document.querySelector("audio");
let spatial=false,desk;
function refreshVolume(player){
 const gain=spatial&&player?distanceGain(player.x,-player.y):1;
 const target=Number($("volume").value)*gain;
 if(audio.volume!==target)audio.volume=target;
}
refreshVolume();
$("volume").oninput=()=>refreshVolume(window.venueRenderSnapshot?.().player);
$("seek").oninput = e => {
 if (Number.isFinite(audio.duration)) audio.currentTime = audio.duration * Number(e.target.value);
};
audio.ontimeupdate = () => {
 const s = Math.floor(audio.currentTime);
 $("time").textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2,"0");
 if (Number.isFinite(audio.duration)) $("seek").value = audio.currentTime / audio.duration;
};
const noop = () => {};
let loops = 0;
let walking = false, enabled = true, local, timer;
const scene = createWorldVenueScene($("room"), {
 assetManifest: WORLD_ART_03_MANIFEST, diagnostics:true, chatLabelClassName:"name",chatBubbleClassName:"name",
 onUnavailable(){ $("signal").textContent="WebGL unavailable"; },
 onReady(){
   $("fog").disabled=$("face").disabled=$("fit").disabled=$("look").disabled=$("intro").disabled=$("play").disabled=false;
   scene.artwork("/sublevel-01-hero.webp");
   camera();
   markMove(window.venueRenderSnapshot().player?.dance);
   timer = setInterval(()=>{
     const snap=window.venueRenderSnapshot();
     const state=snap.stage;
     refreshVolume(snap.player);
     $("meters").textContent=snap.fps+" FPS / "+snap.drawCalls+" DRAWS";
     $("meters").textContent+=" · "+(state?.passage??"Standby");
     $("signal").textContent=audio.paused?"STANDBY":state?.house.blackout>0.6?"BLACKOUT":state?.house.rig<0.5?"SPOTLIGHT":state?.reactive?state.look.toUpperCase()+"  /  BASS "+Math.round(state.bass*100)+"%":"TIMELINE";
   },150);
 },
 onDanceChange(move){
   markMove(move);
   if(!walking) closeUp();
 },
 onPose:noop,onGesture:noop,onRenderResolution:noop,
 musicElement: {current:audio},
 getSharedClock:()=> audio.paused ? null : {clientMidpointMs:performance.now(),session:{serverTimeMs:(audio.currentTime+(loops*audio.duration))*1000,startedAtMs:0,track:{id:'local',durationSeconds:audio.duration}}}
});
function camera(){
 scene.changeCamera("follow");
 for(const el of document.querySelectorAll("[data-camera]"))el.setAttribute("aria-pressed",String(walking&&el.dataset.camera==="follow"));
 window.setVenueCameraPreview(walking?null:[0,1.68,0.8],[0,2.18,-9],window.innerWidth<700?76:53);
}
scene.setQuality($("quality").value);
const guests=[
 {id:"self",role:"audience",displayName:"You",sequence:1,x:0,y:-2,floor:0,heading:Math.PI,clip:"Idle"},
 {id:"dj",role:"performer",displayName:"DJ",sequence:1,x:0,y:10.91,floor:.75,heading:Math.PI,clip:"Idle"}
];
let crowd=22;
function populate(){
 scene.update({desk,serverTime:Date.now(),selfId:"self",active:true,guests:crowd?[...guests,...(crowd===22?floor.filter((_,i)=>i%2===0):floor)]:guests});
 $("crowd").textContent="Crowd: "+(crowd||"OFF");
}
populate();
$("crowd").onclick=()=>{crowd=crowd===22?floor.length:crowd?0:22;populate();};
function markMove(move){
 for(const el of document.querySelectorAll("[data-move]"))el.setAttribute("aria-pressed",String(Number(el.dataset.move)===move));
}
for(const el of document.querySelectorAll("[data-move]"))el.onclick=()=>scene.chooseDance(Number(el.dataset.move));
$("photo").onclick=()=>scene.photo();
$("film").onclick=()=>{
 if(!scene.clip()){ $("film").textContent="Unavailable";return; }
 $("film").disabled=true;
 $("film").textContent="Recording…";
 setTimeout(()=>{$("film").disabled=false;$("film").textContent="12s silent"},12100);
};
$("analyze").onclick=async()=>{
 const src=audio.src;
 $("analyze").disabled=true;
 $("analysis").textContent="Analyzing…";
 try{
 const file=$("file").files[0];
 if(file?.size>50*1024*1024||audio.duration>600)throw Error();
 const map=await analyzeSong(file??await (await fetch(src)).blob());
 if(src!==audio.src)return;
 desk={...(desk??changeDesk(undefined,"local","Auto",Date.now())),program:{bpm:map.bpm,offset:map.offset,drops:map.drops,cues:[]}};
 populate();
 $("analysis").textContent=(map.bpm?map.bpm+" BPM":"Tempo uncertain")+(map.drops.length?" · "+map.drops.join("s / ")+"s":"");
 }catch{if(src===audio.src)$("analysis").textContent="Unavailable · max 50 MiB / 10 min"}
 finally{$("analyze").disabled=false}
};
$("fog").onclick=()=>scene.fireFog();
$("face").onclick=()=>{
 const n=(window.venueRenderSnapshot().player.features.tone+1)%8;
 scene.setPreviewAppearance(n);
 $("face").textContent="Look "+(n+1);
 closeUp();
};
$("fit").onclick=()=>{
 const player=window.venueRenderSnapshot().player;
 const index=(player.outfit+1)%12;
 scene.setPreviewOutfit(index);
 $("fit").textContent="Outfit "+(index+1);
 closeUp();
};
function closeUp(){
 const player=window.venueRenderSnapshot().player;
 if(!player)return;
 walking=false;
 const x=player.x-3.35*Math.sin(player.heading);
 const z=-player.y-3.35*Math.cos(player.heading);
 window.setVenueCameraPreview([x,player.floor+1.29,z],[player.x,player.floor+0.79,-player.y],51);
 $("view").textContent="Walk / WASD";
};
$("look").onchange=e=>scene.setClubLook(e.target.value);
for(const el of document.querySelectorAll("[data-camera]"))el.onclick=()=>{
 walking=true;camera();scene.changeCamera(el.dataset.camera);
 $("view").textContent="Reset view";
 for(const item of document.querySelectorAll("[data-camera]"))item.setAttribute("aria-pressed",String(el===item));
};
for(const el of document.querySelectorAll("[data-act]"))el.onclick=()=>{
 desk=changeDesk(desk,"local",el.dataset.act,Date.now());
 populate();
 document.querySelector('[data-act=Laser]').setAttribute("aria-pressed",String(desk.lasers));
};
$("space").onclick=()=>{spatial=!spatial;scene.spatial(spatial);$("space").setAttribute("aria-pressed",String(spatial));};
$("cheer").onclick=()=>scene.cheer();
$("quality").onchange=e=>scene.setQuality(e.target.value);
$("view").onclick=()=>{walking=!walking;camera();$("view").textContent=walking?"Stage view":"Walk / WASD";};
audio.addEventListener("seeking",()=>{if(audio.currentTime<0.1 && !replaying) loops++;});
let replaying = false;
audio.onseeked=()=>{replaying=false;};
$("intro").onclick=()=>{
  replaying=true;
  loops=0;
  audio.currentTime=0;
  start();
};
$("play").onclick=()=>audio.paused?start():audio.pause();
function start(){audio.play().catch(()=>{$("track").textContent="Cannot play audio. Select another file.";});}
audio.onplaying=()=>{$("play").textContent="Pause";};
audio.onpause=()=>{$("play").textContent="Play";};
$("file").onchange=e=>{
 const file=e.target.files[0];if(!file)return;
 if(local)URL.revokeObjectURL(local);
 if(desk){delete desk.program;populate()}
 $("analysis").textContent="";
 replaying=false;
 loops=0;
 audio.src=local=URL.createObjectURL(file);
 $("track").textContent=file.name;start();
};
$("reactive").onclick=()=>{
 enabled=!enabled;
 $("reactive").textContent="Reactive: "+(enabled?"ON":"OFF");
 scene.setMusicReactive(enabled);
};
window.addEventListener("pagehide",(event)=>{if(event.persisted)return;clearInterval(timer);scene.dispose();if(local)URL.revokeObjectURL(local);});
