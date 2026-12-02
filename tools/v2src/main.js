/*__SPOTS__*/
const MAP = /*__MAP__*/;

/* ===== 小工具 ===== */
const $ = s=>document.querySelector(s);
const $$ = s=>document.querySelectorAll(s);
const store = {
  get(k,d){ try{ const v=localStorage.getItem(k); return v===null?d:JSON.parse(v); }catch(e){ return d; } },
  set(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} },
};
const esc = s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let toastT=0;
function toast(msg){ const t=$("#toast"); t.textContent=msg; t.classList.add("show"); clearTimeout(toastT); toastT=setTimeout(()=>t.classList.remove("show"),1900); }
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const ease=t=>t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2;

/* ===== 狀態（開機就會用到，全部宣告在最前面，避免 TDZ：還沒初始化就被讀取） ===== */
// 去過的心得（👍/👎＋一句話）、收藏 ⭐：只存在這支手機（匯出代碼會帶著走）
let notes=store.get("wd_notes",{}), favs=store.get("wd_favs",[]);
const isFav=id=>favs.includes(id), rateOf=id=>(notes[id]&&notes[id].r)||0;
// 抽中機率：去過的少一點、👎 很少、👍 和收藏多一點
const spotWeight=s=>(visitedRecently(s.id)?.25:1)*(rateOf(s.id)<0?.15:rateOf(s.id)>0?1.6:1)*(isFav(s.id)?2.5:1);
let keepTemp=false;   // 從地圖去改條件時，地圖上拖過的暫時出發點先留著
let rollTok=0, rollSkip=false;   // 抽籤動畫：rollTok 換號＝取消；rollSkip＝跳過動畫直接看結果
let rolling=false, updating=false, lastId=null, curTab="roll", listDir="all", pickedId=null;
let reachIdx = store.get("wd_reach",1);             // REACHES 的 index
let dir      = store.get("wd_dir","all");           // all / N / E / S
let far      = store.get("wd_far",false);           // 不要太近
let scene    = store.get("wd_scene","");
let cnty     = store.get("wd_cnty",[]);             // 指定縣市（可多選；有選就不看車程和方向）
cnty=[]; dir="all"; far=false;   // 舊版的「指定縣市／方向／不要太近」已拿掉，開機一律清掉
const REGIONS=[["北部",["基隆市","台北市","新北市","桃園市","新竹市","新竹縣","宜蘭縣"]],["中部",["苗栗縣","台中市","彰化縣","南投縣","雲林縣"]],
  ["南部",["嘉義市","嘉義縣","台南市","高雄市","屏東縣"]],["東部",["花蓮縣","台東縣"]]];
let cntyOpen = false;
let pickingOrigin = false;
let wxAny = [];   // 天氣題：地點至少要有其中一個標記（空的＝不限）
let view3 = "home";              // v3 首頁狀態：home（兩扇門）/ ask（幫我決定問答）/ map（地圖模式）
let mapMode = false; let mapFilt = false;   // 地圖模式預設只看距離；mapFilt＝打開「只看符合我條件的」             // 地圖模式：只看距離＋排除條件，不看玩法和講究
let nameLimit = 90;              // 畫面裡的點少於這個數才標名字（地圖模式放寬）            // 今天想怎麼玩（情境，單選）
// 情境：一次代表一種玩法，只要有其中一項就算（OR）；細的條件才是「全部都要」（AND）
const SCENES={
  run:   {name:"放電跑跳", sub:"草地・遊戲場",   rsub:"室內遊戲場",   ic:"grass",  any:["草","滑","沙"]},
  slide: {name:"溜滑梯",   sub:"特色溜滑梯",     rsub:"室內溜滑梯",   ic:"slide",  any:["滑"]},
  animal:{name:"摸摸動物", sub:"餵食・近距離",   rsub:"室內也能看",   ic:"bunny",  any:["動"]},
  water: {name:"玩水",     sub:"戲水池・海邊",   rsub:"室內玩水",     ic:"water",  any:["水"]},
  sand:  {name:"玩沙",     sub:"沙坑・沙灘",     rsub:"室內沙坑",     ic:"sand",   any:["沙"]},
  train: {name:"看火車",   sub:"火車・小火車",   rsub:"室內也能看",   ic:"train",  any:["車"]},
  plane: {name:"看飛機",   sub:"機場・觀景台",   rsub:"室內也能看",   ic:"plane",  any:["機"], more:true},
  factory:{name:"觀光工廠", sub:"看怎麼做・DIY",  rsub:"室內參觀",     ic:"factory",any:["工"]},
  hands: {name:"動手做",   sub:"採果・DIY",      rsub:"室內 DIY",     ic:"hands",  any:["手"]},
  spring:{name:"泡腳溫泉", sub:"長輩最愛",       rsub:"有屋頂的",     ic:"spring", any:["泉"], more:true},
};
let flt  = {}; { const f0=store.get("wd_flt",{}); ["easy","park","food","nurse"].forEach(k=>{ if(f0[k]) flt[k]=true; }); }
let data = Object.assign({edits:{},added:[],deleted:[]}, store.get("wd_data",{}));
let hist = store.get("wd_hist",[]);                 // [{id,t,name,min}]
let splashDoneR; const splashDone=new Promise(r=>{ splashDoneR=r; });

/* ===== 出發點、地圖投影（麥卡托：經緯度 → 地圖座標，像查表換算） ===== */
const CITY_LABELS=[["桃園",24.99,121.30],["台北",25.06,121.54],["基隆",25.12,121.72],["宜蘭",24.72,121.70],["苗栗",24.53,120.84],
  ["台中",24.18,120.68],["彰化",24.05,120.50],["南投",23.92,120.85],["花蓮",23.85,121.45],["雲林",23.70,120.40],["嘉義",23.47,120.40],
  ["台南",23.05,120.25],["高雄",22.75,120.45],["屏東",22.55,120.62],["台東",22.85,121.10],["新竹",24.78,120.96]];
/* 出發點：每個人自己設定（手機定位／地圖上點／存成「家」），只存在這支手機裡，不會上傳 */
const D2R=Math.PI/180;
const proj=(lat,lng)=>[MAP.translate[0]+MAP.scale*lng*D2R, MAP.translate[1]-MAP.scale*Math.log(Math.tan(Math.PI/4+lat*D2R/2))];
const unproj=(x,y)=>[(2*Math.atan(Math.exp((MAP.translate[1]-y)/MAP.scale))-Math.PI/2)/D2R, (x-MAP.translate[0])/MAP.scale/D2R];
const REF={lat:24.893,lng:120.993};               // 內建名單的車程是從這裡（新竹縣新豐）量的
let origin = store.get("wd_origin",null);           // {lat,lng,kind:"gps"|"home"|"map",label}
let homeSpot = store.get("wd_home",null);           // 存起來的「家」
let HP=[0,0];
/* km ↔ 分鐘（跟 RC() 同一張表反過來查） */
const KM_PTS=[[0,0],[30,24],[60,52],[90,82],[120,112],[180,170],[300,290]];
function kmToMin(km){ for(let i=1;i<KM_PTS.length;i++){ const [a,b]=[KM_PTS[i-1],KM_PTS[i]]; if(km<=b[1]) return a[0]+(b[0]-a[0])*(km-a[1])/(b[1]-a[1]); } return 300; }
const setHP=()=>{ const o=origin||{lat:24.85,lng:121.0}; HP=proj(o.lat,o.lng); };
setHP();
const KM=MAP.scale/6371/Math.cos(24*D2R);         // 地圖上 1 公里 = 幾個單位（台灣範圍內差不多）
function distKm(a,b){ const R=6371, dLa=(b.lat-a.lat)*D2R, dLo=(b.lng-a.lng)*D2R; const h=Math.sin(dLa/2)**2+Math.cos(a.lat*D2R)*Math.cos(b.lat*D2R)*Math.sin(dLo/2)**2; return 2*R*Math.asin(Math.sqrt(h)); }
/* 車程估計：直線距離 → 大約分鐘；再乘上這個地點的「路況係數」（用原本從新豐量的車程反推，山路會比較大） */
const estMin=km=>8+km*1.0;
const round5=m=>Math.max(5,Math.round(m/5)*5);
/* 中央山脈擋在中間：花東 ↔ 西部要繞北邊（蘇花）或南邊（南迴），不能用直線算 */
const isEast=p=>p.lng>121.25 && p.lat<24.55;
const GATES=[{lat:24.60,lng:121.85},{lat:22.35,lng:120.80}];
function roadKm(a,b){
  if(isEast(a)===isEast(b)) return distKm(a,b);
  return Math.min(...GATES.map(g=>distKm(a,g)+distKm(g,b)))+35;   // 山路、蘇花多算一點
}
function minFrom(s){
  if(s.manual || s.lat==null || !origin) return s.min;
  if(distKm(origin,REF)<3) return s.min;
  const ratio=Math.max(.8,Math.min(2.2, s.min/estMin(roadKm(REF,s))));
  return round5(estMin(roadKm(origin,s))*ratio);
}
function nearestCity(lat,lng){ let best=null,bd=1e9; CITY_LABELS.forEach(([n,la,lo])=>{ const d=distKm({lat,lng},{lat:la,lng:lo}); if(d<bd){bd=d;best=n;} }); return best; }
const originName=()=>!origin?"還沒設定出發點": origin.kind==="home"?"從家出發": origin.kind==="gps"?`從目前位置出發`:`從${origin.label||"地圖上的點"}出發`;

/* 開多遠：分鐘 → 大約的擴散半徑（公里，只是示意） */
const REACHES=[
  {m:30, big:"30",  sm:"分鐘", name:"30 分鐘內", km:24},
  {m:60, big:"1",   sm:"小時", name:"1 小時內",  km:52},
  {m:90, big:"1.5", sm:"小時", name:"1.5 小時內",km:82},
  {m:120,big:"2",   sm:"小時", name:"2 小時內",  km:112},
  {m:180,big:"3",   sm:"小時", name:"3 小時內",  km:170},
  {m:0,  big:"不限",sm:"全台", name:"全台都可以",km:0},
];
/* 開多遠改成連續的分鐘數（reachM，0＝全台都可以）；舊的 REACHES 只當成「幾個常用刻度」 */
let reachM = store.get("wd_reachM", null); if(reachM==null) reachM = (RC()||REACHES[1]).m;
function fmtReach(m){ if(!m) return "全台都可以"; if(m<60) return `${m} 分鐘內`; const h=Math.floor(m/60), r=m%60; return r?`${h} 小時 ${r} 分內`:`${h} 小時內`; }
function kmOfMin(m){ const pts=[[0,0],[30,24],[60,52],[90,82],[120,112],[180,170],[300,290]]; for(let i=1;i<pts.length;i++){ if(m<=pts[i][0]){ const [a,b]=[pts[i-1],pts[i]]; return a[1]+(b[1]-a[1])*(m-a[0])/(b[0]-a[0]); } } return 290; }
function RC(){
  if(!reachM) return {m:0,name:"全台都可以",km:0,big:"不限",sm:"全台"};
  const pts=[[0,0],[30,24],[60,52],[90,82],[120,112],[180,170],[300,290]];
  let km=290; for(let i=1;i<pts.length;i++){ if(reachM<=pts[i][0]){ const [a,b]=[pts[i-1],pts[i]]; km=a[1]+(b[1]-a[1])*(reachM-a[0])/(b[0]-a[0]); break; } }
  return {m:reachM,name:fmtReach(reachM),km,big:String(reachM),sm:"分鐘"};
}
/* 各縣市大約幾分鐘開得到（決定地圖哪些縣市亮起來） */

/* 方向：從家裡看出去的方位角（0°=正北，順時針） */
const DIRS={
  all:{name:"不限", sub:"都可以"},
  N:  {name:"往北", sub:"北邊",      from:330, to:85},
  E:  {name:"往東", sub:"東邊・山區", from:85,  to:160},
  S:  {name:"往南", sub:"南邊",      from:160, to:250},
  W:  {name:"往西", sub:"西邊・海邊", from:250, to:330},
};
/* 車程分組（名單、足跡、明信片的顏色） */
const BUCKETS=[{max:30,name:"30 分鐘內",c:"#3DAA6E",l:"#CDEFD9"},{max:60,name:"1 小時內",c:"#3B8EDB",l:"#CFE5FA"},
  {max:90,name:"1.5 小時內",c:"#F29A3A",l:"#FDE3C4"},{max:120,name:"2 小時內",c:"#E0607E",l:"#FAD6DF"},
  {max:180,name:"3 小時內",c:"#2AA5A0",l:"#CDEFEC"},{max:9999,name:"3 小時以上",c:"#8A6BD1",l:"#E4DAF7"}];
/* Q 版地圖每個縣市的顏色（相鄰的不同色） */
const COUNTY_COLOR={"台北市":"#FFD1DC","新北市":"#D7EDB5","基隆市":"#FFE08A","桃園市":"#FFC9B5","新竹縣":"#D9CCF5","新竹市":"#FFE08A","苗栗縣":"#BFE6D6",
  "台中市":"#FFE08A","彰化縣":"#D9CCF5","南投縣":"#FFC9B5","雲林縣":"#FFD1DC","嘉義縣":"#FFE08A","嘉義市":"#BFDDF7","台南市":"#D7EDB5","高雄市":"#D9CCF5",
  "屏東縣":"#BFDDF7","台東縣":"#FFD1DC","花蓮縣":"#BFE6D6","宜蘭縣":"#BFDDF7"};
const bucketOf=m=>BUCKETS.find(b=>m<=b.max);
const TAGS=[
  {ch:"草",key:"grass",label:"放電大草地",ic:"grass",g:"kid"},
  {ch:"動",key:"animal",label:"餵小動物",ic:"bunny",g:"kid"},
  {ch:"水",key:"water",label:"玩水",ic:"water",g:"kid"},
  {ch:"車",key:"train",label:"看火車・坐小火車",ic:"train",g:"kid"},
  {ch:"沙",key:"sand",label:"沙坑・玩沙",ic:"sand",g:"kid"},
  {ch:"滑",key:"slide",label:"特色溜滑梯",ic:"slide",g:"kid"},
  {ch:"手",key:"hands",label:"動手體驗",ic:"hands",g:"kid"},
  {ch:"機",key:"plane",label:"看飛機",ic:"plane",g:"kid"},
  {ch:"工",key:"factory",label:"觀光工廠",ic:"factory",g:"kid"},
  {ch:"雨",key:"rain",label:"雨天可去",ic:"umbrella",g:"adult"},
  {ch:"走",key:"easy",label:"推車長輩好走",ic:"stroller",g:"adult"},
  {ch:"蔭",key:"shade",label:"有樹蔭不怕曬",ic:"tree",g:"adult"},
  {ch:"停",key:"park",label:"好停車",ic:"parking",g:"adult"},
  {ch:"奶",key:"nurse",label:"哺乳室・尿布台",ic:"bottle",g:"adult"},
  {ch:"泉",key:"spring",label:"泡腳・溫泉",ic:"spring",g:"adult"},
  {ch:"免",key:"free",label:"免門票",ic:"ticket",g:"adult"},
  {ch:"吃",key:"food",label:"附近有得吃",ic:"bowl",g:"adult"},
  {ch:"約",key:"resv",label:"要先預約",ic:"calendar",g:"ex"},
];

/*__UI__*/
/*__DIE__*/
/*__SCENERY__*/

/* ===== 地點資料：內建名單＋使用者改的（像 FW 的 default table + NVM 覆寫） ===== */
const BASE = BASE_RAW.map(([name,area,min,tg,note,lat,lng])=>({id:"b:"+name,name,area,min,tags:[...tg],note,off:false,lat,lng}));
function spots(){
  const del=new Set(data.deleted);
  return BASE.filter(s=>!del.has(s.id)).map(s=>data.edits[s.id]?Object.assign({},s,data.edits[s.id]):s).concat(data.added.map(s=>({...s,manual:true})))
    .map(s=>{ const m=minFrom(s); return m===s.min ? s : {...s, min:m, baseMin:s.min}; });
}
const saveData=()=>store.set("wd_data",data);
const visitedRecently = id=>hist.some(h=>h.id===id && Date.now()-h.t < 30*864e5);
const lastVisit = id=>hist.filter(h=>h.id===id).reduce((a,h)=>Math.max(a,h.t),0);
function bearingOf(lat,lng){
  const o=origin||REF, dx=(lng-o.lng)*Math.cos(o.lat*D2R), dy=lat-o.lat;
  return (Math.atan2(dx,dy)/D2R+360)%360;
}
function dirOf(s){
  if(s.dir) return s.dir;
  if(s.lat==null) return "near";
  const b=bearingOf(s.lat,s.lng);
  for(const k of ["N","E","S","W"]){ const d=DIRS[k]; if(d.from<d.to ? (b>=d.from&&b<d.to) : (b>=d.from||b<d.to)) return k; }
  return "N";
}
const dirName=d=>d==="near"?"附近":DIRS[d].name;
function reachRange(){
  const R=RC(), max=R.m||9999;
  return {min:reachLo,max};
}
/* 開多遠「分段複選」：30 分內／30～60／1～1.5 小時／1.5～2 小時／更遠，可以同時勾好幾段
   嫌近的少 → 加勾下一段；想跳過近的 → 取消「30 分內」。勾的段如果中間有空，就只看勾到的段 */
const BANDS=[[0,30,"30 分內"],[30,60,"30～60 分"],[60,90,"1～1.5 小時"],[90,120,"1.5～2 小時"],[120,0,"更遠"]];
let reachLo=0, reachSet=null;   // reachLo：最近的下限（地圖畫內圈）；reachSet：勾到的段（null＝只看上限）
function bandsFromMins(m){ if(!m) return [0,1,2,3,4]; const k=BANDS.findIndex(b=>b[1]&&m<=b[1]); return Array.from({length:(k<0?5:k+1)},(_,i)=>i); }
function bandsRange(bs){ bs=[...bs].sort((a,b)=>a-b); const lo=BANDS[bs[0]][0], top=BANDS[bs[bs.length-1]], hi=top[1]; return {lo,hi}; }
function bandsLabel(bs){ bs=[...bs].sort((a,b)=>a-b); if(!bs.length) return "還沒選距離";
  const cont=bs.every((b,i)=>!i||b===bs[i-1]+1), {lo,hi}=bandsRange(bs), f=m=>m%60?(m<60?`${m} 分`:`${m/60} 小時`):`${m/60} 小時`;
  if(bs.length===5) return "多遠都可以";
  if(cont) return lo===0?(hi?`${f(hi)}內`.replace("0.5 小時內","30 分內"):"多遠都可以"):(hi?`${f(lo)}～${f(hi)}`.replace("0.5 小時","30 分"):`${f(lo)}以上`.replace("0.5 小時","30 分"));
  return bs.map(i=>BANDS[i][2]).join("＋"); }
function applyBands(bs){ const {lo,hi}=bandsRange(bs), cont=[...bs].sort((a,b)=>a-b).every((b,i,a)=>!i||b===a[i-1]+1);
  reachM=hi; reachLo=lo; reachSet=cont?null:[...bs]; }
function inBands(m,bs){ return bs.some(i=>m>=BANDS[i][0] && (!BANDS[i][1]||m<=BANDS[i][1]) && (i===0||m>BANDS[i][0])); }
function passesTags(s){
  if(s.off) return false;
  if(mapMode && !mapFilt) return true;
  for(const t of TAGS) if(t.g!=="ex" && flt[t.key] && !s.tags.includes(t.ch)) return false;
  if(scene && SCENES[scene] && !SCENES[scene].any.some(ch=>s.tags.includes(ch))) return false;
  return true;
}
// 地點在哪個縣市：用 SVG 的 isPointInFill 判斷點在不在縣市形狀裡（結果記起來）
const cCache={};
function countyOf(s){
  if(s.lat==null) return null;
  if(s.id in cCache) return cCache[s.id];
  const paths=$$("#counties .county"); if(!paths.length) return null;
  const [x,y]=proj(s.lat,s.lng); let hit=null;
  for(const p of paths){ try{ if(p.isPointInFill(new DOMPoint(x,y))){ hit=p.dataset.n; break; } }catch(e){} }
  if(!hit){ let best=1e9; for(const p of paths){ const b=p.getBBox(), dx=b.x+b.width/2-x, dy=b.y+b.height/2-y, d=dx*dx+dy*dy; if(d<best){ best=d; hit=p.dataset.n; } } }
  return cCache[s.id]=hit;
}
function isCandidate(s){
  if(!passesTags(s)) return false;
  if((!mapMode||mapFilt) && wxAny.length && !wxAny.some(c=>s.tags.includes(c))) return false;
  if(cnty.length) return cnty.includes(countyOf(s));   // 指定縣市模式：只看縣市
  const {min,max}=reachRange();
  if(s.min>max || (min && s.min<=min)) return false;
  if(reachSet && !inBands(s.min,reachSet)) return false;
  if(dir!=="all" && s.min>20 && dirOf(s)!==dir) return false;
  if(!origin) return true;   // 20 分鐘內的附近地點不分方向
  return true;
}
const candidates=()=>spots().filter(isCandidate);

/*__SND__*/

/*__CARSVG__*/
/* ===== 吉祥物「叭叭車」：小露營車。戳一下會叭叭叫、講話；2.5 秒內戳 5 下 → 引擎過熱冒煙（冷卻 2 秒） ===== */
const Van=(()=>{
  const btn=$("#vanBtn"), g=$("#van"), bub=$("#bubble");
  const LINES=["叭叭！今天去哪？","油加滿了，出發吧！","往南走走好不好？","帶阿公阿嬤一起去！","下雨也有地方去喔","記得帶水壺～","行李綁好了！","找個大草地放電吧"];
  let taps=[], bubT=0, busy=false;
  const draw=(f="normal")=>{ g.innerHTML=carSvg(f); };
  function say(t,ms=1600){ bub.textContent=t; bub.classList.add("show"); clearTimeout(bubT); bubT=setTimeout(()=>bub.classList.remove("show"),ms); }
  function poke(){
    if(busy) return;
    const now=Date.now(); taps=taps.filter(x=>now-x<2500); taps.push(now);
    if(taps.length>=5){
      busy=true; taps=[]; draw("hot"); btn.classList.remove("honk"); btn.classList.add("hot"); Snd.play("steam"); say("引擎過熱了啦～",1900);
      setTimeout(()=>{ btn.classList.remove("hot"); draw(); busy=false; },2000); return;
    }
    btn.classList.remove("honk"); void btn.offsetWidth; btn.classList.add("honk");
    Snd.play("honk"); draw("happy"); say(LINES[Math.floor(Math.random()*LINES.length)]);
    setTimeout(()=>{ if(!busy) draw(); },900);
  }
  draw(); btn.onclick=poke;
  return {say,draw};
})();

/* ===== 台灣地圖：縣市亮起來、從家裡擴散的圓、方向扇形、地點小點 ===== */
const Map2=(()=>{
  const svg=$("#map"), cam=$("#cam"), card=$("#mapCard");
  let cw=360, ch=420, view={x:HP[0],y:HP[1]+40,k:1}, ringR=0, raf=0;
  // 元素清單先記起來（畫點時更新），不要每一格都重新查 DOM
  let DG=[], NM=[], LB=[];
  function cacheEls(){ DG=[...$$("#dots .dg")]; NM=[...$$("#names .nm")]; LB=[...$$("#labels .lbl")]; }
  const $home=$("#home"), $pin=$("#pin"), $van=$("#mapVan"), $ring=$("#rippleRing"), $mask=$("#maskCirc"), $maskIn=$("#maskIn"), $inRing=$("#innerRing"), $shadow=$("#landShadow"), $names=$("#names"), $labels=$("#labels"), $counties=$("#counties"), $landStroke=$("#landStroke");
  // 縣市底圖
  $("#counties").innerHTML=MAP.counties.map(c=>`<path class="county" data-n="${c.n}" d="${c.d}" fill="${COUNTY_COLOR[c.n]||"#DDEFD6"}" stroke="#fff" stroke-linejoin="round"/>`).join("");
  $("#landClipPath").setAttribute("d",MAP.outline);
  ["#landShadow","#dimmer","#landStroke"].forEach(q=>$(q).setAttribute("d",MAP.outline));
  $("#twBase").innerHTML=MAP.counties.map(c=>`<path d="${c.d}" fill="${COUNTY_COLOR[c.n]||"#DDEFD6"}" stroke="#fff" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`).join("")+`<path d="${MAP.outline}" fill="none" stroke="${INK}" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`;
  $("#labels").innerHTML=CITY_LABELS.map(([n,la,lo])=>{ const [x,y]=proj(la,lo); return `<g class="lbl" data-x="${x}" data-y="${y}"><text text-anchor="middle" font-size="12.5" fill="${INK}" stroke="#fff" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke">${n}</text></g>`; }).join("");
  $("#home").innerHTML=`<g transform="translate(-13,-24)"><path d="M3 12 L13 3 L23 12" fill="#FF8FA3" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/><path d="M6 11v12h14V11" fill="#FFF6E2" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/><rect x="11" y="16" width="5" height="7" rx="1.5" fill="#FFD54A" stroke="${INK}" stroke-width="2"/></g><circle r="4" fill="${INK}"/>`;
  $("#pin").innerHTML=`<g class="pinIn"><path d="M0 0 C-3 -8 -12 -14 -12 -24 A12 12 0 0 1 12 -24 C12 -14 3 -8 0 0Z" fill="#FF7A59" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/><circle cy="-24" r="4.5" fill="#fff" stroke="${INK}" stroke-width="2"/></g>`;
  $("#mapVan").innerHTML=`<g transform="translate(-27,-38) scale(.5)">${carSvg("happy")}</g>`;
  // 地圖模式：圓心的小房子可以拖（模擬人在別的地方）；圈的大小只用下面的拉桿調
  const handlesOn=()=>view3==="map" && origin && RC().km>0;
  function placeOrigin(){ ["#maskCirc","#rippleRing","#maskIn","#innerRing"].forEach(q=>{ $(q).setAttribute("cx",HP[0]); $(q).setAttribute("cy",HP[1]); }); $("#home").style.display=origin?"":"none"; }
  placeOrigin();

  function size(){ const r=card.getBoundingClientRect(); cw=r.width||360; ch=r.height||420; svg.setAttribute("viewBox",`0 0 ${cw} ${ch}`); }
  // 讓「不受縮放影響」的東西（小點、標籤、家、圖釘、小車）維持固定大小
  const tf=(el,x,y,s,extra="")=>el.setAttribute("transform",`translate(${x},${y}) scale(${s})${extra}`);
  function applyView(){
    const {x,y,k}=view;
    cam.setAttribute("transform",`translate(${cw/2-k*x},${ch/2-k*y}) scale(${k})`);
    const inv=1/k, big=card.classList.contains("big"), chosen=card.classList.contains("chosen"), picking=card.classList.contains("picking");
    LB.forEach(l=>tf(l,l.dataset.x,l.dataset.y,inv));
    // 點的大小：小地圖、點很多時都縮小，避免全部疊成一團
    const many=DG.length>150?.75:DG.length>60?.88:1, ds=(big?.78:.6)*many;
    if(chosen){
      // 挑中之後只剩一個點：只更新那一個，鏡頭拉近時才不會卡
      const d=DG.find(d=>d.classList.contains("pick")); if(d) tf(d,d.dataset.x,d.dataset.y,inv*ds);
      const n=NM.find(n=>n.classList.contains("pick")); if(n) tf(n,n.dataset.x,n.dataset.y,inv, false?"":"");   // 小車從下面來，名字放到圖釘上方
    } else {
      DG.forEach(d=>tf(d,d.dataset.x,d.dataset.y,inv*ds));
      // 名字標籤：放大地圖、畫面裡的點不太多時才標；彼此會撞到的就跳過（先到先放，像簡單的碰撞檢查）
      let show=false;
      if(big && !picking){
        const scr=n=>[(+n.dataset.x-x)*k+cw/2, (+n.dataset.y-y)*k+ch/2];
        let vis=0; NM.forEach(n=>{ const [sx,sy]=scr(n); if(sx>-20&&sx<cw+20&&sy>-20&&sy<ch+20) vis++; });
        show=vis>0 && vis<=nameLimit;
        if(show){ const placed=[]; NM.forEach(n=>{
          const [sx,sy]=scr(n), w=(n.textContent.length*11+6), r=[sx-w/2, sy+5, sx+w/2, sy+19];
          const ok = r[0]>2 && r[2]<cw-2 && sy>0 && sy<ch-12 && !placed.some(p=>r[0]<p[2]&&r[2]>p[0]&&r[1]<p[3]&&r[3]>p[1]);
          n.style.display=ok?"":"none"; if(ok){ placed.push(r); tf(n,n.dataset.x,n.dataset.y,inv); } }); }
      }
      $names.style.display=show?"":"none";
      $labels.style.opacity=show?"0":"";
    }
    tf($home,HP[0],HP[1],inv);
    if($pin.dataset.x) tf($pin,$pin.dataset.x,$pin.dataset.y,inv);
    if($van.dataset.x) $van.setAttribute("transform",`translate(${$van.dataset.x},${$van.dataset.y}) scale(${inv*(+$van.dataset.flip||1)},${inv})`);
    $ring.setAttribute("stroke-width",2.5*inv); $ring.setAttribute("stroke-dasharray",`${7*inv} ${5*inv}`);
    $mask.setAttribute("r",ringR); $ring.setAttribute("r",ringR);
    const inR=reachLo?kmOfMin(reachLo)*KM:0; $maskIn.setAttribute("r",inR); $inRing.setAttribute("r",inR); $inRing.setAttribute("stroke-width",2*inv); $inRing.setAttribute("stroke-dasharray",`${5*inv} ${5*inv}`);
    $shadow.setAttribute("transform",`translate(${4*inv},${6*inv})`);
    // 線寬自己跟著縮放算（不用 vector-effect:non-scaling-stroke，iPhone 上那個每一格都很耗）
    $counties.setAttribute("stroke-width",2*inv); $landStroke.setAttribute("stroke-width",3.2*inv);
  }

  // 依「開多遠＋方向」算鏡頭：看得到整個擴散範圍
  let landBox=null;
  function targetView(){
    if(cnty.length){
      let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
      $$("#counties .county").forEach(p=>{ if(!cnty.includes(p.dataset.n)) return; const b=p.getBBox(); x0=Math.min(x0,b.x); y0=Math.min(y0,b.y); x1=Math.max(x1,b.x+b.width); y1=Math.max(y1,b.y+b.height); });
      if(x1>x0){ const pad=26, k=Math.min(cw/(x1-x0+pad*2), ch/(y1-y0+pad*2), 6); return {x:(x0+x1)/2,y:(y0+y1)/2,k,r:0}; }
    }
    const R=RC();
    if(!R.km || !origin){ const k=Math.min(cw/400,ch/720)*0.98; return {x:200,y:360,k,r:0}; }
    const r=R.km*KM; let x=HP[0], y=HP[1];
    if(dir!=="all"){ const d=DIRS[dir], mid=(d.from<d.to? (d.from+d.to)/2 : ((d.from+d.to+360)/2)%360)*D2R; x+=Math.sin(mid)*r*.42; y-=Math.cos(mid)*r*.42; }
    const half=r*1.12+18;
    if(view3==="map"){
      // 全螢幕地圖：只框「圈圈裡有陸地的部分」，上面留返回鈕、下面留控制列
      // 框「圈內的紅點＋出發點」，紅點太少就框整個圈和陸地的交集
      let x0=HP[0]-30,x1=HP[0]+30,y0=HP[1]-30,y1=HP[1]+30, n=0;
      candidates().forEach(c=>{ if(c.lat==null) return; const [px,py]=proj(c.lat,c.lng); x0=Math.min(x0,px); x1=Math.max(x1,px); y0=Math.min(y0,py); y1=Math.max(y1,py); n++; });
      if(n<3){ const L=landBox||(landBox=$("#landStroke").getBBox()); x0=Math.max(x-half,L.x-14); x1=Math.min(x+half,L.x+L.width+14); y0=Math.max(y-half,L.y-14); y1=Math.min(y+half,L.y+L.height+14); }
      else { const p=Math.max(12,(x1-x0+y1-y0)*.06); x0-=p; x1+=p; y0-=p; y1+=p; }
      const top=70, bot=205, vh=Math.max(200,ch-top-bot);
      const k=Math.min(cw/Math.max(40,x1-x0), vh/Math.max(40,y1-y0), 6);
      return {x:(x0+x1)/2, y:(y0+y1)/2+((bot-top)/2)/k, k, r};
    }
    const k=Math.min(cw/(2*half), ch/(2*half), 6);
    return {x,y,k,r};
  }
  function animateTo(ms=850){
    cancelAnimationFrame(raf);
    const a={...view,r:ringR}, b=targetView(), t0=performance.now();
    const step=now=>{
      const t=Math.min(1,(now-t0)/ms), e=ease(t);
      view={x:a.x+(b.x-a.x)*e, y:a.y+(b.y-a.y)*e, k:a.k*Math.pow(b.k/a.k,e)};
      ringR=a.r+(b.r-a.r)*e;
      applyView();
      if(t<1) raf=requestAnimationFrame(step);
    };
    raf=requestAnimationFrame(step);
  }
  // 擴散範圍以外蓋一層淡白；選了方向，只有那個扇形是亮的
  function paintCounties(){
    $$("#counties .county").forEach(p=>p.classList.toggle("off",!!cnty.length && !cnty.includes(p.dataset.n)));
    const all=!RC().km || !origin || !!cnty.length;
    $("#dimmer").style.display=$("#rippleRing").style.display = all?"none":"";
  }
  function paintWedge(){
    if(dir==="all"){ $("#wedgeClipPath").setAttribute("d",""); $("#maskG").removeAttribute("clip-path"); return; }
    const d=DIRS[dir], R=1500, a1=d.from*D2R, a2=(d.to<d.from?d.to+360:d.to)*D2R;
    const p=a=>`${HP[0]+Math.sin(a)*R} ${HP[1]-Math.cos(a)*R}`;
    $("#wedgeClipPath").setAttribute("d",`M${HP[0]} ${HP[1]} L${p(a1)} A${R} ${R} 0 ${(a2-a1)>Math.PI?1:0} 1 ${p(a2)} Z`);
    $("#maskG").setAttribute("clip-path","url(#wedgeClip)");
  }
  function paintDots(){
    // 只畫符合條件的點（不符合的灰點拿掉，地圖比較乾淨）
    const all=spots().filter(s=>s.lat!=null && isCandidate(s));
    $("#dots").innerHTML=all.map(s=>{ const [x,y]=proj(s.lat,s.lng);
      return `<g class="dg" data-id="${esc(s.id)}" data-x="${x}" data-y="${y}"><circle class="dot on${visitedRecently(s.id)?" seen":""}" r="5.5" fill="#FF7A59" stroke="#fff" stroke-width="2"/></g>`; }).join("");
    // 地點名稱（放大到點夠少時才顯示）
    $("#names").innerHTML=all.map(s=>{ const [x,y]=proj(s.lat,s.lng), nm=s.name.replace(/（.*?）/g,"").replace(/＋.*/,"");
      return `<g class="nm" data-id="${esc(s.id)}" data-x="${x}" data-y="${y}"><text y="15" text-anchor="middle">${esc(nm.length>9?nm.slice(0,8)+"…":nm)}</text></g>`; }).join("");
    cacheEls(); hideInfo();
    applyView();
  }
  function litCounty(n){ $$("#counties .county").forEach(p=>p.classList.toggle("lit",p.dataset.n===n)); }
  function countyCenter(n){ const p=$(`#counties .county[data-n="${n}"]`); if(!p) return [0,0]; const b=p.getBBox(); return [b.x+b.width/2,b.y+b.height/2]; }
  // 挑中之後：只留挑中的那個點（和名字），其他點都藏起來
  function choose(id){ card.classList.add("chosen");
    $$("#dots .dg").forEach(d=>d.classList.toggle("pick",d.dataset.id===id));
    $$("#names .nm").forEach(n=>n.classList.toggle("pick",n.dataset.id===id)); }
  function hidePick(){ card.classList.remove("chosen"); $$("#dots .dg.pick,#names .nm.pick").forEach(d=>d.classList.remove("pick")); litCounty(null); $("#pin").style.display="none"; $("#mapVan").style.display="none"; delete $("#pin").dataset.x; delete $("#mapVan").dataset.x; }
  function flash(id,on){ const g=$(`#dots .dg[data-id="${CSS.escape(id)}"] circle`); if(g) g.classList.toggle("flash",on); }
  // 小動畫：數值補間（給圖釘落下、小車開過去用）
  function tween(ms,fn){ return new Promise(res=>{ if(rollSkip){ fn(1); res(); return; } const t0=performance.now(); const st=now=>{ const t=rollSkip?1:Math.min(1,(now-t0)/ms); fn(t); if(t<1) requestAnimationFrame(st); else res(); }; requestAnimationFrame(st); }); }
  async function dropPin(s){
    const [x,y]=proj(s.lat,s.lng), pin=$("#pin"), inn=pin.querySelector(".pinIn");
    pin.dataset.x=x; pin.dataset.y=y; pin.style.display=""; applyView();
    await tween(380,t=>{ const b=t<.6? -60*(1-t/.6)*(1-t/.6) : -10*Math.sin((t-.6)/.4*Math.PI); inn.setAttribute("transform",`translate(0,${b})`); });
    inn.removeAttribute("transform");
  }
  // 小車開過去：鏡頭同時跟著小車拉近，最後停在目的地附近（約 12 公里見方）
  // 挑中之後：鏡頭直接拉近到目的地（不再有小車）
  async function drive(s){
    const [x,y]=proj(s.lat,s.lng);
    const [, y2]=proj(s.lat+0.06,s.lng), unit=Math.abs(y-y2)||1;
    const a={...view}, kEnd=Math.max(a.k, Math.min(40, Math.min(cw,ch)/(unit*7)));
    await tween(1100,t=>{ const c=ease(t);
      view={ x:a.x+(x-a.x)*c, y:a.y+(y-a.y)*c, k:Math.exp(Math.log(a.k)+(Math.log(kEnd)-Math.log(a.k))*c) };
      applyView(); });
  }

  function refresh(anim=true){ userCam=false; size(); placeOrigin(); paintCounties(); paintWedge(); paintDots(); anim?animateTo():(()=>{ const b=targetView(); view={x:b.x,y:b.y,k:b.k}; ringR=b.r; applyView(); })(); }
  window.addEventListener("resize",()=>{ size(); const b=targetView(); view={x:b.x,y:b.y,k:b.k}; ringR=b.r; applyView(); });
  /* ===== 手指縮放、拖曳地圖；點一下地點看名字 =====
     兩指：以兩指中點為中心縮放；一指：拖曳。像處理觸控 IC 的多點座標，自己算位移和距離變化 */
  const pts=new Map(); let g0=null, moved=false, userCam=false;
  const local=e=>{ const r=card.getBoundingClientRect(); return [e.clientX-r.left, e.clientY-r.top]; };
  // 手勢期間：不重算上百個點和名字，只把「手勢開始那一刻的畫面」當成一張圖用 GPU 平移縮放（像 LCD 硬體捲動，不重畫 framebuffer）
  // 放開手指才把新位置真正畫一次。這樣越放大也不會越鈍。
  let base=null, gRaf=0;
  function gpuView(){
    gRaf=0; if(!base) return;
    const s=view.k/base.k, tx=(base.x-view.x)*view.k, ty=(base.y-view.y)*view.k;
    svg.style.transform=`translate3d(${tx}px,${ty}px,0) scale(${s})`;
  }
  function gpuBegin(){ if(base) return; base={...view}; svg.style.transformOrigin=`${cw/2}px ${ch/2}px`; svg.style.willChange="transform"; card.classList.add("gesturing"); }
  function gpuCommit(){ if(!base) return; cancelAnimationFrame(gRaf); gRaf=0; base=null; svg.style.transform=""; svg.style.willChange=""; card.classList.remove("gesturing"); applyView(); }
  const toMap=([sx,sy])=>[(sx-(cw/2-view.k*view.x))/view.k, (sy-(ch/2-view.k*view.y))/view.k];
  const clampK=k=>Math.max(.35, Math.min(40, k));
  function gestureStart(){
    const ps=[...pts.values()];
    if(ps.length===1) g0={mode:"pan", p:ps[0], v:{...view}};
    else { const [a,b]=ps, mid=[(a[0]+b[0])/2,(a[1]+b[1])/2]; g0={mode:"pinch", d:Math.hypot(a[0]-b[0],a[1]-b[1])||1, mid, anchor:toMap(mid), v:{...view}}; }
  }
  svg.addEventListener("pointerdown",e=>{
    if(rolling || tapCb) return;
    pts.set(e.pointerId,local(e)); moved=false;
    if(pts.size===1 && handlesOn()){
      const p=local(e), sx=(HP[0]-view.x)*view.k+cw/2, sy=(HP[1]-view.y)*view.k+ch/2;
      const mode = Math.hypot(p[0]-sx,p[1]-sy)<34 ? "center" : null;
      if(mode){ cancelAnimationFrame(raf); g0={mode}; moved=true; try{ svg.setPointerCapture(e.pointerId); }catch(_){} Snd.play("tick"); return; }
    }
    if(pts.size===2 && !card.classList.contains("big")){ setBig(true); showHint(); }   // 小地圖上兩指一張開 → 直接變大地圖
    if(pts.size<=2){ cancelAnimationFrame(raf); gestureStart(); }
    if(card.classList.contains("big")) gpuBegin();
    if(card.classList.contains("big") || pts.size===2) try{ svg.setPointerCapture(e.pointerId); }catch(_){}
  });
  svg.addEventListener("pointermove",e=>{
    if(!pts.has(e.pointerId) || !g0) return;
    pts.set(e.pointerId,local(e));
    const big=card.classList.contains("big");
    if(g0.mode==="center"||g0.mode==="radius"){
      const mp=toMap(pts.get(e.pointerId));
      if(g0.mode==="center"){
        const [lat,lng]=unproj(mp[0],mp[1]);
        origin={lat,lng,kind:"map",label:"拉的圈圈",temp:true,dragged:true}; setHP(); placeOrigin(); showTmpO();
      } else {
        const km=Math.max(8,Math.hypot(mp[0]-HP[0],mp[1]-HP[1])/KM);
        reachM=Math.max(15,Math.min(240,Math.round(kmToMin(km)/5)*5)); ringR=RC().km*KM;
        $("#mbReachTxt").textContent=RC().name; $("#mbReach").value=reachM;
      }
      applyView(); e.preventDefault(); return;
    }
    if(g0.mode==="pan"){
      const p=pts.get(e.pointerId), dx=p[0]-g0.p[0], dy=p[1]-g0.p[1];
      if(Math.hypot(dx,dy)>6) moved=true;
      if(!big || !moved) return;                    // 小地圖一指滑動留給捲動頁面
      view={x:g0.v.x-dx/view.k, y:g0.v.y-dy/view.k, k:view.k};
    } else {
      const [a,b]=[...pts.values()], d=Math.hypot(a[0]-b[0],a[1]-b[1]), mid=[(a[0]+b[0])/2,(a[1]+b[1])/2];
      const k=clampK(g0.v.k*d/g0.d); moved=true;
      view={k, x:g0.anchor[0]-(mid[0]-cw/2)/k, y:g0.anchor[1]-(mid[1]-ch/2)/k};
    }
    userCam=true; if(base){ if(!gRaf) gRaf=requestAnimationFrame(gpuView); } else applyView(); e.preventDefault();
  });
  const end=e=>{
    if(!pts.has(e.pointerId)) return;
    const wasPinch=g0&&g0.mode==="pinch";
    pts.delete(e.pointerId);
    if(pts.size>0){ gestureStart(); return; }
    if(g0&&(g0.mode==="center"||g0.mode==="radius")){ g0=null; store.set("wd_reachM",reachM); paintDots(); renderMapBar(); Snd.play("pop"); userCam=false; animateTo(); return; }
    g0=null; gpuCommit();
    if(e.type==="pointerup" && !moved && !wasPinch && !rolling) onTap(local(e));
  };
  svg.addEventListener("pointerup",end); svg.addEventListener("pointercancel",end);
  svg.addEventListener("wheel",e=>{ if(rolling) return; e.preventDefault(); cancelAnimationFrame(raf);
    const p=local(e), an=toMap(p), k=clampK(view.k*Math.pow(1.0018,-e.deltaY));
    view={k, x:an[0]-(p[0]-cw/2)/k, y:an[1]-(p[1]-ch/2)/k}; userCam=true; gpuBegin(); if(!gRaf) gRaf=requestAnimationFrame(gpuView); clearTimeout(wT); wT=setTimeout(gpuCommit,160); },{passive:false});
  let wT=0;
  // ＋／－ 按鈕：以畫面中心為基準放大縮小（不用兩指也能縮放）
  function zoomBy(f){
    if(rolling) return; cancelAnimationFrame(raf); gpuCommit();
    const a={...view}, k1=clampK(a.k*f); if(Math.abs(k1-a.k)<1e-6) return;
    userCam=true; Snd.play("tick");
    tween(280,t=>{ const e=ease(t); view={x:a.x,y:a.y,k:a.k*Math.pow(k1/a.k,e)}; applyView(); });
  }
  // 第一次放大地圖時提示：可以自己點地點來選（前 3 次）
  function showHint(){
    const n=store.get("wd_hint",0); if(n>=3) return; store.set("wd_hint",n+1);
    const h=$("#mapHint"); h.hidden=false; h.classList.remove("out"); clearTimeout(h._t);
    h._t=setTimeout(()=>{ h.classList.add("out"); setTimeout(()=>h.hidden=true,400); },3800);
  }
  // 點一下：小地圖 → 放大；大地圖 → 找最近的點（手指 24px 內）顯示名字
  function onTap(p){
    if(tapCb) return;
    if(!card.classList.contains("big")){ Snd.play("pop"); setBig(true); showHint(); return; }
    let best=null, bd=28*28;
    $$("#dots .dg").forEach(d=>{ const sx=(+d.dataset.x-view.x)*view.k+cw/2, sy=(+d.dataset.y-view.y)*view.k+ch/2, dd=(sx-p[0])**2+(sy-p[1])**2; if(dd<bd){ bd=dd; best=d.dataset.id; } });
    if(best) showInfo(best); else { hideInfo(); zoomCounty(p); }
  }
  function showInfo(id){
    const s=spots().find(x=>x.id===id); if(!s) return;
    $$("#dots .dg").forEach(d=>d.classList.toggle("sel",d.dataset.id===id));
    const b=bucketOf(s.min);
    $("#dotInfo").innerHTML=`<span class="m" style="background:${b.c}">${s.min}<small>分</small></span><span class="tx"><b>${esc(s.name)}</b><small>${esc(s.area)}・${esc(s.note||"")}</small></span><span class="go">${ui("flag",16)}選這個</span>`;
    $("#dotInfo").hidden=false; $("#dotInfo").onclick=()=>{ pickManual(s); };
    Snd.play("tick");
  }
  // 點地圖空白處：拉近到那個縣市（已經夠近就不動）
  function zoomCounty(p){
    const [mx,my]=toMap(p); let hit=null;
    for(const c of $$("#counties .county")){ try{ if(c.isPointInFill(new DOMPoint(mx,my))){ hit=c; break; } }catch(e){} }
    if(!hit) return;
    const b=hit.getBBox(), k=Math.min(40, Math.min(cw/(b.width+30), ch/(b.height+30)));
    if(view.k>=k*.85) return;
    cancelAnimationFrame(raf); Snd.play("pop");
    const a={...view}, tx=b.x+b.width/2, ty=b.y+b.height/2;
    tween(600,t=>{ const e=ease(t); view={x:a.x+(tx-a.x)*e, y:a.y+(ty-a.y)*e, k:a.k*Math.pow(k/a.k,e)}; applyView(); });
  }
  function hideInfo(){ $("#dotInfo").hidden=true; $$("#dots .dg.sel").forEach(d=>d.classList.remove("sel")); }
  let tapCb=null;
  svg.addEventListener("click",e=>{
    if(!tapCb) return;
    const r=svg.getBoundingClientRect(), sx=e.clientX-r.left, sy=e.clientY-r.top;
    const mx=(sx-(cw/2-view.k*view.x))/view.k, my=(sy-(ch/2-view.k*view.y))/view.k;
    const [lat,lng]=unproj(mx,my); const cb=tapCb; tapCb=null; card.classList.remove("tapping"); cb(lat,lng);
  });
  const waitTap=cb=>{ tapCb=cb; card.classList.add("tapping"); };
  const cancelTap=()=>{ tapCb=null; card.classList.remove("tapping"); };
  function snap(){ size(); const b=targetView(); view={x:b.x,y:b.y,k:b.k}; ringR=b.r; applyView(); }
  // 地圖放大／縮小：卡片高度用 CSS 動畫，動畫期間每一格重新對焦
  function setBig(on){
    if(card.classList.contains("big")===!!on) return Promise.resolve();
    card.classList.toggle("big",!!on); if(!on) hideInfo();
    $("#zoomBtn").innerHTML=ui(on?"shrink":"expand",18);
    $("#zoomBtn").setAttribute("aria-label",on?"縮小地圖":"放大地圖");
    return new Promise(res=>{ const t0=performance.now(); const f=now=>{ if(pts.size){ size(); applyView(); } else snap(); if(now-t0<520) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  }
  return {zoomBy,showHint,choose,refresh,animateTo,paintDots,hidePick,flash,dropPin,drive,size,waitTap,cancelTap,setBig,snap,litCounty,countyCenter,hideInfo};
})();

/* 名單、地圖小卡共用：地點的標記小圖示 */
function tagIcons(s,sz,max=4){ const t=TAGS.filter(x=>s.tags.includes(x.ch)); return t.slice(0,max).map(x=>ui(x.ic,sz)).join("")+(t.length>max?`<b class="more">+${t.length-max}</b>`:""); }
function renderHome(moveCam=true){ if(view3==="map") renderMapBar(); moveCam?Map2.refresh(true):Map2.paintDots(); }
function renderAll(){ renderHome(false); if(view3==="home") renderHome3(); if(curTab==="list") renderList(); }

/* ===== 設定出發點 ===== */
function setOrigin(o,msg){
  origin=o; store.set("wd_origin",o); setHP(); Map2.hidePick(); renderHome(); renderOriginTag();
  if(msg){ toast(msg); Snd.play("tada"); }
}
function renderOriginTag(){ if(typeof renderHome3==="function" && view3==="home") renderHome3(); $("#mapCard").classList.toggle("noOrigin",!origin); }
function locate(){
  if(!navigator.geolocation){ toast("這支手機不能定位"); return; }
  toast("定位中…");
  navigator.geolocation.getCurrentPosition(p=>{
    const lat=p.coords.latitude, lng=p.coords.longitude;
    if(lat<21.8||lat>25.4||lng<119.9||lng>122.1){ toast("你好像不在台灣本島"); return; }
    setOrigin({lat,lng,kind:"gps",label:nearestCity(lat,lng)+"附近"},`出發點：目前位置（${nearestCity(lat,lng)}附近）`);
  },err=>{ toast(err.code===1?"沒有定位權限，可以到手機的設定打開":"定位失敗，等一下再試試"); },{enableHighAccuracy:false,timeout:12000,maximumAge:300000});
}
function showOrigin(){
  const near=origin?`${nearestCity(origin.lat,origin.lng)}附近`:"";
  openSheet(`<div class="sheetBody form">
    <h2>從哪裡出發？</h2>
    <div class="note2" style="font-size:14px;line-height:1.6">${origin?`現在：${originName()}（${near}）`:"還沒設定，先用新豐當出發點。"}<br>位置只存在這支手機裡，不會傳到任何地方。</div>
    <div style="display:grid;gap:10px;margin-top:12px">
      <button class="btn yellow" id="oGps">${ui("pin",20)}用我現在的位置</button>
      ${homeSpot?`<button class="btn" id="oHome">${ui("home",20)}從家出發（${nearestCity(homeSpot.lat,homeSpot.lng)}附近）</button>`:""}
      ${origin && origin.kind!=="home"?`<button class="btn" id="oSave">${ui("home",20)}把現在的出發點存成「家」</button>`:""}
    </div>
    <div class="note2" style="margin-top:12px">想看別的地方出發？在「看地圖自己挑」拖圓心的小房子就可以。</div>
  </div>`);
  $("#oGps").onclick=()=>{ closeSheet(); locate(); };
  if($("#oHome")) $("#oHome").onclick=()=>{ closeSheet(); setOrigin({...homeSpot,kind:"home"},"從家出發！"); };
  if($("#oSave")) $("#oSave").onclick=()=>{ homeSpot={lat:origin.lat,lng:origin.lng}; store.set("wd_home",homeSpot); origin={...origin,kind:"home"}; store.set("wd_origin",origin); renderOriginTag(); closeSheet(); toast("存好了，之後可以直接「從家出發」"); Snd.play("tada"); };
}

/* 幫我挑一個：候選地點輪流閃 → 停在一個 → 圖釘落下 → 小車開過去 → 明信片 */
const reduceMotion=()=>{ try{ return matchMedia("(prefers-reduced-motion: reduce)").matches; }catch(e){ return false; } };
// 抽籤中：「抽一個」變「跳過」；按返回＝取消
function setRolling(on){ rolling=on; document.body.classList.toggle("rolling",on); if(typeof renderMapBar==="function" && view3==="map") renderMapBar(); }
function cancelRoll(){ if(!rolling) return; rollTok++; rollSkip=false; setRolling(false);
  $$("#dots circle.flash").forEach(c=>c.classList.remove("flash")); $("#mapCard").classList.remove("picking"); Map2.hidePick(); }
async function pick(){
  if(rolling) return;
  if(!origin && !cnty.length){ Snd.play("pop"); showOrigin(); return; }
  const pool=candidates();
  if(!pool.length){ Snd.play("oops"); toast("沒有符合條件的地點，開遠一點或拿掉一些條件試試"); return; }
  let p2=pool.length>1?pool.filter(s=>s.id!==lastId):pool;
  // 先決定抽中哪個（動畫只是演出來的）；30 天內去過的比較少抽到
  const wts=p2.map(spotWeight), tot=wts.reduce((a,b)=>a+b,0);
  let r=Math.random()*tot, wi=0; while(wi<p2.length-1 && (r-=wts[wi])>0) wi++;
  const spot=p2[wi]; lastId=spot.id;
  const tok=++rollTok; rollSkip=reduceMotion();
  setRolling(true); Map2.hidePick();
  window.scrollTo({top:0,behavior:"smooth"});
  Map2.hideInfo(); await Map2.setBig(true); Map2.animateTo(400);
  if(tok!==rollTok) return;
  Van.say("我找找看…",1400);
  const onMap=pool.filter(s=>s.lat!=null);
  $("#mapCard").classList.add("picking");
  // 抽籤動畫：以「點」為單位 —— 紅點隨機一顆顆閃，越來越慢、越來越少，最後停在抽中的那顆；隨時可以跳過或返回
  if(onMap.length>1 && spot.lat!=null){
    const steps=Math.min(28,Math.max(12,onMap.length)); let prev=[];
    for(let k=0;k<=steps;k++){
      if(tok!==rollTok){ prev.forEach(id=>Map2.flash(id,false)); return; }
      if(rollSkip) break;
      prev.forEach(id=>Map2.flash(id,false));
      const last=k===steps, n=last?1:Math.max(1,Math.round(5*(1-k/steps)));
      const pk=last?[spot]:Array.from({length:n},()=>onMap[Math.floor(Math.random()*onMap.length)]);
      pk.forEach(s=>Map2.flash(s.id,true)); prev=pk.map(s=>s.id);
      Snd.play("blip",k);
      await sleep(last?260:55+Math.pow(k/steps,2.3)*260);
    }
    prev.forEach(id=>Map2.flash(id,false));
    if(!rollSkip) await sleep(80);
  }
  $("#mapCard").classList.remove("picking");
  if(tok!==rollTok) return;
  await goTo(spot,tok);
}
// 挑中（不管是抽的還是自己在地圖上點的）之後：只留那個點 → 圖釘 → 鏡頭拉近 → 明信片
async function goTo(spot,tok){
  if(tok==null){ tok=++rollTok; rollSkip=reduceMotion(); }
  setRolling(true); lastId=spot.id;
  if(spot.lat!=null){ Map2.choose(spot.id); if(!rollSkip) Snd.play("pop"); await Map2.dropPin(spot); if(tok!==rollTok) return; if(!rollSkip) Snd.play("beep"); await Map2.drive(spot); if(tok!==rollTok) return; }
  Snd.play("tada"); Van.say(`去${spot.name.replace(/（.*?）/,"").slice(0,8)}！`,1800);
  if(!rollSkip) await sleep(150);
  if(tok!==rollTok) return;
  rollSkip=false; setRolling(false);
  if(sheetOpen()) toast(`挑到：${spot.name}`); else showResult(spot);
}
// 自己在地圖上點選
async function pickManual(s){
  if(rolling) return;
  Map2.hideInfo(); Map2.hidePick(); Van.say("就決定是你了！",1400);
  await goTo(s);
}


/*__SHEET__*/

/* 明信片上的小地圖：從家裡到目的地的虛線 */
function viewSvg(s,b){
  if(s.lat==null) return `<svg viewBox="0 0 400 132" preserveAspectRatio="xMidYMid slice"><rect width="400" height="132" fill="${b.l}"/><circle cx="60" cy="40" r="18" fill="#FFD54A" stroke="${INK}" stroke-width="3"/><path d="M0 112 Q120 84 230 108 T400 100 V132 H0Z" fill="#8FCF6B" stroke="${INK}" stroke-width="3"/></svg>`;
  const [x,y]=proj(s.lat,s.lng), [hx,hy]=HP;
  let x0=Math.min(x,hx), x1=Math.max(x,hx), y0=Math.min(y,hy), y1=Math.max(y,hy);
  const pad=Math.max(14,(x1-x0+y1-y0)*.25); x0-=pad; x1+=pad; y0-=pad; y1+=pad;
  let w=x1-x0, h=y1-y0; const A=400/132;
  if(w/h<A){ const nw=h*A; x0-=(nw-w)/2; w=nw; } else { const nh=w/A; y0-=(nh-h)/2; h=nh; }
  const u=w/400;
  return `<svg viewBox="${x0} ${y0} ${w} ${h}" preserveAspectRatio="xMidYMid slice"><rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#CDEAF9"/><use href="#twBase"/>
    <path d="M${hx} ${hy} Q${(hx+x)/2+ (y-hy)*.15} ${(hy+y)/2-(x-hx)*.15} ${x} ${y}" fill="none" stroke="${b.c}" stroke-width="${3.5*u}" stroke-dasharray="${8*u} ${6*u}" stroke-linecap="round"/>
    <circle cx="${hx}" cy="${hy}" r="${6*u}" fill="#FFD54A" stroke="${INK}" stroke-width="${2.2*u}"/>
    <g transform="translate(${x} ${y}) scale(${u})"><path d="M0 0 C-3 -8 -12 -14 -12 -24 A12 12 0 0 1 12 -24 C12 -14 3 -8 0 0Z" fill="#FF7A59" stroke="${INK}" stroke-width="2.6"/><circle cy="-24" r="4.5" fill="#fff" stroke="${INK}" stroke-width="2"/></g></svg>`;
}
/*__POSTMARK__*/
function detailHtml(s){
  const d=(typeof DETAIL!=="undefined"&&DETAIL[s.name])||null, q=encodeURIComponent;
  const lk=(u,t)=>`<a class="dLink" href="${esc(u)}" target="_blank" rel="noopener">${ui("nav",14)}${esc(t)}</a>`;
  let h=`<div class="detail">`;
  if(d){
    h+=`<div class="dRow"><b>去那裡做什麼</b><p>${esc(d.do)}</p></div>`;
    if(d.tip) h+=`<div class="dRow"><b>出發前知道</b><p>${esc(d.tip)}</p></div>`;
  } else h+=`<div class="dRow"><b>去那裡做什麼</b><p>這個地點的詳細介紹還沒補上（會一區一區陸續補齊），可以先看下面 Google 找到的近三年網路分享。</p></div>`;
  h+=`<div class="dRow"><b>看更多</b><div class="dLinks">`;
  if(d&&d.site) h+=lk(d.site,"官網");
  // 文章年份：三年內正常顯示；超過三年標「較舊」；看不出年份標「年份不明」
  const cut=new Date().getFullYear()-3;
  if(d&&d.posts) d.posts.forEach(p=>{
    const ys=(p[0].match(/20\d\d/g)||[]).map(Number), y=ys.length?Math.max(...ys):0;
    const tag= !y ? `<span class="dAge">年份不明</span>` : y<cut ? `<span class="dAge old">${y} 年較舊</span>` : "";
    h+=lk(p[1],p[0]).replace("</a>",tag+"</a>");
  });
  h+=lk("https://www.google.com/search?q="+q(s.name+" 親子")+"&tbs=qdr:y3","Google：近三年的網路分享");
  h+=`</div></div><div class="dNote">資料整理自網路文章，價格和時間可能變動，出發前請看官方公告</div></div>`;
  return h;
}
function showResult(s,opt={}){
  const b=bucketOf(s.min), lv=lastVisit(s.id), d=dirOf(s);
  openSheet(`<div class="pc">
    <div class="view">${viewSvg(s,b)}
      <div class="stamp"><div class="si" style="background:${b.c}"><span style="font-size:20px;line-height:1">${s.min}</span><span>分</span></div></div>
      ${postmark()}
    </div>
    <div class="sheetBody">
      <div class="to">TO：</div>
      <h2>${esc(s.name)}<button class="favBtn ${isFav(s.id)?"on":""}" id="favBtn" aria-label="收藏">${ui(isFav(s.id)?"starOn":"starOff",26)}</button></h2>
      ${notes[s.id]&&(notes[s.id].t||notes[s.id].r)?`<div class="myNote">${ui(rateOf(s.id)>0?"thumbUp":rateOf(s.id)<0?"thumbDown":"pen",16)}<span>${notes[s.id].t?esc(notes[s.id].t):rateOf(s.id)>0?"上次覺得不錯":"上次覺得不太好"}</span></div>`:""}
      <div class="addr">${ui("pin",18)}${esc(s.area||"—")}・${s.min<=20?"出發點附近":dirName(d)}</div>
      <div class="addr">${ui("clock",18)}從出發點開車約 ${s.min} 分鐘${s.baseMin?"（估計）":""}</div>
      <div class="stk">${stickers(s)||`<span class="stkr">${ui("spark",18)}出發就對了</span>`}</div>
      ${s.note?`<div class="msg">${esc(s.note)}</div>`:""}
      ${detailHtml(s)}
      ${lv?`<div class="last">${ui("clock",14)} 上次去：${fmtDate(lv)}</div>`:""}
      <a class="hoursLink" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.name+" "+(s.area||""))}" target="_blank" rel="noopener">${ui("clock",16)}查今天有沒有開（Google 地圖）</a>
      <div class="acts">
        <a class="btn yellow wide big3" id="goNav" href="${mapUrl(s)}" target="_blank" rel="noopener">${ui("nav",26)}導航出發</a>
        <button class="btn wide big3" id="planBtn">${ui("clock",24)}排成行程・傳給家人</button>
        ${opt.fromList||opt.fromMood?"":`<button class="btn wide" id="againBtn">${ui("again",20)}換一個</button>`}
      </div>
      <div class="noteBox">
        <b>我們的心得</b><small>只存在這支手機，下次抽到會看到</small>
        <div class="rateRow"><button class="rateBtn ${rateOf(s.id)>0?"on":""}" data-r="1">${ui("thumbUp",22)}好玩</button><button class="rateBtn ${rateOf(s.id)<0?"on":""}" data-r="-1">${ui("thumbDown",22)}不太推</button></div>
        <input class="noteIn" id="noteIn" maxlength="40" placeholder="一句話，例如：停車很難、她超愛" value="${esc((notes[s.id]&&notes[s.id].t)||"")}">
      </div>
      <div class="est">車程是估計值，出發前看一下導航喔<button class="moreBtn" id="moreRes" aria-label="更多">⋯</button></div>
      <div class="moreMenu" id="moreMenu" hidden>
        <button id="editFromRes">${ui("pen",16)}編輯這個地點</button>
        ${opt.fromList||opt.fromMood?"":`<button id="condFromRes">${ui("check",16)}改條件再抽</button>`}
      </div>
    </div></div>`);
  // 按「導航出發」＝決定去了：自動記到足跡，同時打開 Google 地圖
  $("#goNav").onclick=()=>{
    hist.push({id:s.id,t:Date.now(),name:s.name,min:s.min}); if(hist.length>500) hist=hist.slice(-500); store.set("wd_hist",hist);
    Snd.play("cheer"); confetti(); toast("出發囉！足跡記下來了");
    setTimeout(()=>{ closeSheet(); renderAll(); },900);
  };
  $("#planBtn").onclick=()=>{ Snd.play("pop"); showPlan(s); };
  const saveNote=patch=>{ const n={...(notes[s.id]||{}),...patch,d:Date.now()}; if(!n.r&&!n.t) delete notes[s.id]; else notes[s.id]=n; store.set("wd_notes",notes); };
  $("#favBtn").onclick=()=>{ const on=!isFav(s.id); favs=on?[...favs,s.id]:favs.filter(x=>x!==s.id); store.set("wd_favs",favs);
    Snd.play(on?"tada":"pop"); $("#favBtn").classList.toggle("on",on); $("#favBtn").innerHTML=ui(on?"starOn":"starOff",26); toast(on?"收藏了，會比較常出現":"取消收藏"); };
  $$(".rateBtn").forEach(b=>b.onclick=()=>{ const r=+b.dataset.r, nr=rateOf(s.id)===r?0:r; saveNote({r:nr}); Snd.play(nr>0?"tada":"pop");
    $$(".rateBtn").forEach(x=>x.classList.toggle("on",+x.dataset.r===nr)); toast(nr>0?"記下來了：好玩！":nr<0?"記下來了，之後比較少抽到":"清掉了"); });
  $("#noteIn").onchange=e=>{ saveNote({t:e.target.value.trim()}); toast("心得記下來了"); };
  if($("#againBtn")) $("#againBtn").onclick=()=>{ closeSheet(); setTimeout(pick,250); };
  $("#moreRes").onclick=()=>{ Snd.play("pop"); const m=$("#moreMenu"); m.hidden=!m.hidden; if(!m.hidden) setTimeout(()=>m.scrollIntoView({behavior:"smooth",block:"nearest"}),30); };
  $("#editFromRes").onclick=()=>{ Snd.play("pop"); editSpot(s.id); };
  if($("#condFromRes")) $("#condFromRes").onclick=()=>{ Snd.play("pop"); closeSheet(); setTimeout(openAsk,200); };
}

/*__CONFETTI__*/
/*__EXPORT__*/

/* ===== 名單頁（票根） ===== */
function renderDirTabs(){
  const all=spots(), cnt=k=>k==="all"?all.length: k==="fav"?all.filter(s=>isFav(s.id)).length: all.filter(s=> k==="near"? s.min<=20 : (s.min>20 && dirOf(s)===k)).length;
  const opts=[["all","全部"],["fav","收藏"],["near","附近"],["N","往北"],["E","往東"],["S","往南"],["W","往西"]];
  $("#tierTabs").innerHTML=opts.map(([k,n])=>`<button data-k="${k}" class="${listDir===k?"on":""}" style="${listDir===k?`background:${INK}`:""}">${n} ${cnt(k)}</button>`).join("");
  $$("#tierTabs button").forEach(b=>b.onclick=()=>{ listDir=b.dataset.k; Snd.play("pop"); renderList(); });
}
function renderList(){
  $("#listTitle").innerHTML=`${ui("ticketL",28)}口袋名單<small>${spots().length} 個地點</small>`;
  renderDirTabs();
  const q=$("#q").value.trim().toLowerCase();
  const all=spots().filter(s=>(!q || (s.name+s.area+(s.note||"")).toLowerCase().includes(q))
    && (listDir==="all" || (listDir==="fav"? isFav(s.id) : listDir==="near"? s.min<=20 : (s.min>20 && dirOf(s)===listDir))));
  let h="";
  for(const b of BUCKETS){
    const lo=BUCKETS[BUCKETS.indexOf(b)-1]; const arr=all.filter(s=>s.min<=b.max && (!lo || s.min>lo.max)).sort((a,c)=>a.min-c.min||a.name.localeCompare(c.name,"zh-Hant"));
    if(!arr.length) continue;
    h+=`<div class="grpH"><i style="background:${b.c}">${b.name}</i><small>${arr.length} 個</small></div>`+
      arr.map(s=>`<button class="tk ${s.off?"off":""}" data-id="${esc(s.id)}">
        <span class="stub" style="background:${b.c}">${s.min}<small>分鐘</small></span>
        <span class="tx"><div class="nm">${esc(s.name)}${s.off?`<span class="badge gray">不挑</span>`:""}${visitedRecently(s.id)?`<span class="badge">最近去過</span>`:""}</div><div class="ar">${esc(s.area)}・${s.min<=20?"附近":dirName(dirOf(s))}${s.note?"・"+esc(s.note):""}</div></span>
        <span class="tg">${tagIcons(s,17)}</span></button>`).join("");
  }
  $("#list").innerHTML = h || `<div class="empty">找不到地點<br>按右下角的 ＋ 加一個吧！</div>`;
  $$("#list .tk").forEach(r=>r.onclick=()=>{ Snd.play("pop"); const s=spots().find(x=>x.id===r.dataset.id); if(s) showResult(s,{fromList:true}); });
}
$("#q").addEventListener("input",()=>renderList());

/* ===== 設定（原本足跡頁的設定，收成一個彈出視窗；去過的紀錄照樣保留給「最近沒去過」用） ===== */
function armBtn(el,label,fn){ let armed=false,t=0; const r=el.querySelector(".r"), r0=r.textContent; el.onclick=()=>{ if(!armed){ armed=true; Snd.play("oops"); r.textContent=label; clearTimeout(t); t=setTimeout(()=>{ armed=false; r.textContent=r0; },3500); return; } fn(); }; }
function showSettings(){
  const on=v=>v?"開":"關";
  openSheet(`<div class="sheetBody form"><h2>設定</h2>
    <div class="settings">
    <button class="set" id="sBgm">${ui("note",20)}背景音樂<span class="r">${on(Snd.bgmOn)}</span></button>
    <button class="set" id="sSfx">${ui("speaker",20)}音效<span class="r">${on(Snd.sfxOn)}</span></button>
    <button class="set" id="sLog">${ui("spark",20)}改版紀錄<span class="r">v${APP_VERSION}</span></button>
    <button class="set" id="sExport">${ui("box",20)}匯出資料<span class="r">換手機、換網址用</span></button>
    <button class="set" id="sImport">${ui("boxIn",20)}匯入資料<span class="r">貼上匯出的代碼</span></button>
    <button class="set" id="sReset">${ui("reset",20)}還原內建名單<span class="r">自己新增的會保留</span></button>
    <button class="set danger" id="sClear">${ui("trash",20)}清除去過的紀錄<span class="r">${hist.length} 筆</span></button>
    </div></div>`);
  $("#sBgm").onclick=()=>{ setBgm(!Snd.bgmOn); $("#sBgm .r").textContent=on(Snd.bgmOn); };
  $("#sSfx").onclick=()=>{ setSfx(!Snd.sfxOn); $("#sSfx .r").textContent=on(Snd.sfxOn); };
  $("#sLog").onclick=()=>{ Snd.play("pop"); showLog(); };
  $("#sExport").onclick=()=>{ Snd.play("pop"); showExport(); };
  $("#sImport").onclick=()=>{ Snd.play("pop"); showImport(); };
  armBtn($("#sReset"),"再按一次確認還原",()=>{ data.edits={}; data.deleted=[]; saveData(); toast("內建名單已還原"); Snd.play("tada"); closeSheet(); renderAll(); });
  armBtn($("#sClear"),"再按一次確認清除",()=>{ hist=[]; store.set("wd_hist",hist); toast("去過的紀錄清掉了"); closeSheet(); renderAll(); });
}

/* ===== 新增／編輯地點 ===== */
function editSpot(id){
  const s = id ? spots().find(x=>x.id===id) : {id:null,name:"",area:"",min:30,tags:[],note:"",off:false};
  if(!s) return;
  const f={...s,tags:[...s.tags]}; f.d = s.min<=20 && !s.dir ? "near" : dirOf(s);
  const isBase = !!f.id && f.id.startsWith("b:");
  openSheet(`<div class="sheetBody form">
    <h2>${id?"編輯地點":"新增地點"}</h2>
    <label>名稱</label><input type="text" id="fName" maxlength="40" value="${esc(f.name)}" placeholder="例如：南寮漁港">
    <label>地區</label><input type="text" id="fArea" maxlength="20" value="${esc(f.area)}" placeholder="例如：新竹市">
    <label>從出發點開車大約幾分鐘${s.baseMin?"（目前是估計的，改了就照你的）":""}</label>
    <div class="minRow"><button id="mMinus">−</button><output id="fMin"></output><button id="mPlus">＋</button><span class="tl" id="fTier"></span></div>
    <label>在哪個方向</label><div class="seg dirSeg" id="fDir" style="grid-template-columns:repeat(5,1fr)"></div>
    <label>貼上標籤</label><div class="tags" id="fTags"></div>
    <label>一句話備註</label><textarea id="fNote" maxlength="80" placeholder="例如：有大草皮、記得帶防曬">${esc(f.note||"")}</textarea>
    <div class="sw"><span class="t">${ui("eyeoff",20)}先不要挑到這裡</span><button id="fOff" class="${f.off?"on":""}" aria-label="不要挑到"></button></div>
    <div class="formActs">
      ${id?`<button class="btn danger" id="fDel">刪除</button>`:""}
      <button class="btn green" id="fSave">${ui("check",20)}儲存</button>
    </div>
  </div>`);
  const paintMin=()=>{ const b=bucketOf(f.min); $("#fMin").textContent=f.min+" 分"; $("#fTier").textContent=b.name; $("#fTier").style.background=b.c; };
  const paintDir=()=>{ $("#fDir").innerHTML=[["near","附近"],["N","往北"],["E","往東"],["S","往南"],["W","往西"]].map(([k,n])=>`<button data-d="${k}" class="${f.d===k?"on":""}">${n}</button>`).join("");
    $$("#fDir button").forEach(b=>b.onclick=()=>{ f.d=b.dataset.d; Snd.play("pop"); paintDir(); }); };
  const ck=on=>`<span class="ck">${on?`<svg width="12" height="12" viewBox="0 0 12 12"><path d="M2 6.3l2.6 2.6L10 3.4" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`:""}</span>`;
  const paintTags=()=>{ $("#fTags").innerHTML=TAGS.map(t=>`<button class="ltag ${f.tags.includes(t.ch)?"on":""}" data-ch="${t.ch}">${ck(f.tags.includes(t.ch))}${ui(t.ic,19)}${t.label}</button>`).join("");
    $$("#fTags .ltag").forEach(b=>b.onclick=()=>{ const c=b.dataset.ch; f.tags=f.tags.includes(c)?f.tags.filter(x=>x!==c):f.tags.concat(c); Snd.play("toggle",f.tags.includes(c)); paintTags(); }); };
  paintMin(); paintDir(); paintTags();
  const step=d=>{ f.min=Math.max(5,Math.min(300,f.min+d)); Snd.play("pop"); paintMin(); };
  $("#mMinus").onclick=()=>step(-5); $("#mPlus").onclick=()=>step(5);
  $("#fOff").onclick=e=>{ f.off=!f.off; e.currentTarget.classList.toggle("on",f.off); Snd.play("toggle",!f.off); };
  $("#fSave").onclick=()=>{
    f.name=$("#fName").value.trim(); f.area=$("#fArea").value.trim(); f.note=$("#fNote").value.trim();
    if(!f.name){ toast("名稱要填喔"); $("#fName").focus(); return; }
    const out={name:f.name,area:f.area,min:f.min,tags:f.tags,note:f.note,off:f.off};
    if(isBase && f.min!==s.min) out.manual=true;                 // 自己改過車程 → 之後都照這個
    if(isBase && f.min===s.min && s.baseMin){ out.min=s.baseMin; }  // 沒改 → 維持估計
    // 方向：跟地圖算出來的一樣就不另外存（內建地點有座標）
    const auto = s.lat!=null ? dirOf({...s,dir:undefined}) : null;
    if(f.d!=="near" && f.d!==auto) out.dir=f.d; else if(f.d==="near" && s.lat==null) out.dir=undefined;
    if(s.lat!=null){ out.lat=s.lat; out.lng=s.lng; }
    if(!id){ data.added.push(Object.assign({id:"u:"+Date.now().toString(36)+Math.random().toString(36).slice(2,6)},out)); toast("新增好了！"); }
    else if(isBase){ data.edits[id]=out; toast("改好了！"); }
    else { const i=data.added.findIndex(x=>x.id===id); if(i>=0) data.added[i]=Object.assign({id},out); toast("改好了！"); }
    saveData(); Snd.play("tada"); closeSheet(); renderAll();
  };
  if(id){
    let armed=false;
    $("#fDel").onclick=e=>{
      if(!armed){ armed=true; e.currentTarget.classList.add("armed"); e.currentTarget.textContent="再按一次刪除"; Snd.play("oops"); return; }
      if(isBase){ data.deleted.push(id); delete data.edits[id]; } else data.added=data.added.filter(x=>x.id!==id);
      saveData(); toast("刪掉了"); closeSheet(); renderAll();
    };
  }
}
$("#addBtn").onclick=()=>{ Snd.play("pop"); editSpot(null); };

/* ===== 換頁：首頁 ↔ 地點名單 ===== */
function setTab(t){
  curTab=t;
  $("#tabRoll").hidden=t!=="roll"; $("#tabList").hidden=t!=="list";
  if(t==="list") renderList(); if(t==="roll") Map2.refresh(false);
  window.scrollTo(0,0);
}
$("#hList").onclick=()=>{ Snd.play("pop"); setTab("list"); };
$$(".pgBack").forEach(b=>b.onclick=()=>{ Snd.play("pop"); setTab("roll"); setView("home"); });

/*__VERSION__*/
/*__UPDATE__*/

/* ===== v3 大按鈕介面：首頁兩扇門 → 地圖模式／幫我決定（一頁一題） ===== */
/* 天氣題：取代原本的「誰去」。選了就照做（硬條件），不是加權 */
const WX={
  sun: {name:"天氣好，出去跑", sub:"戶外、室內都可以",       ic:"spark",     any:[]},
  hot: {name:"很熱，怕曬",     sub:"只挑室內、有樹蔭或能玩水", ic:"tree", any:["雨","蔭","水"]},
  rain:{name:"下雨，找室內",   sub:"只挑下雨也能去的",         ic:"umbrella", any:["雨"]},
};
/* 開多遠：分細一點（分鐘，0＝全台） */
const DIST=[
  {m:30, name:"30 分鐘內", sub:"附近走走"},
  {m:45, name:"45 分鐘內", sub:"小小出門"},
  {m:60, name:"1 小時內",  sub:"半日遊剛好"},
  {m:90, name:"1.5 小時內",sub:"一日遊"},
  {m:120,name:"2 小時內",  sub:"出遠門"},
  {m:180,name:"3 小時內",  sub:"走很遠"},
  {m:0,  name:"多遠都可以",sub:"全台"},
];
let ask={step:0, wx:"sun", scene:"", fl:[], bands:[0,1]};
/* 第三頁「講究一下」：可複選，選了就是硬條件 */
// 三方討論後精簡：「不用預約」（要預約的只有 12 個）、「免門票」（一半都免費）改成明信片上的小標；
// 「有樹蔭」併進天氣「很熱」；「最近沒去過」不當條件，去過的點自動變淡、比較少抽到
const PICKY=[
  {k:"easy",  name:"推車長輩好走", ic:"stroller"},
  {k:"park",  name:"好停車",       ic:"parking"},
  {k:"food",  name:"附近有得吃",   ic:"bowl"},
  {k:"nurse", name:"換尿布・哺乳室",ic:"bottle"},
];
const PICKY_K=PICKY.map(p=>p.k);
const flOf=fl=>Object.fromEntries((fl||[]).map(k=>[k,true]));
let last3=store.get("wd_last3",null);
if(last3 && last3.fl) last3.fl=last3.fl.filter(k=>PICKY_K.includes(k));
if(last3 && ((last3.mins==null && !last3.bands) || !last3.wx)) last3=null;
if(last3 && !last3.bands){ last3.bands=bandsFromMins(last3.mins); }   // 舊資料：上限分鐘 → 分段
if(last3 && last3.scene && !SCENES[last3.scene]) last3.scene="";   // 舊版（誰去／刻度）紀錄不相容，直接忽略

function setView(v){
  // 地圖模式可以把圈圈拖到別的地方（暫時的中心，不存）；離開地圖就換回真正的出發點
  if(v!=="map" && origin && origin.temp && !(v==="ask" && keepTemp)){ origin=store.get("wd_origin",null); setHP(); }
  if(v!=="ask") keepTemp=false;
  if(v==="map"){ if(!origin){ origin={lat:REF.lat,lng:REF.lng,kind:"map",label:"拉的圈圈",temp:true}; setHP(); } if(!reachM){ reachM=90; store.set("wd_reachM",reachM); } }
  view3=v;
  $("#tabRoll").dataset.view=v;
  $("#homeView").hidden=v!=="home"; $("#askView").hidden=v!=="ask"; $("#moodView").hidden=v!=="mood"; $("#mapBar").hidden=v!=="map";
  $("#mapCard").hidden=v!=="map"; $("#mapBackF").hidden=v!=="map"; $("#zoomPM").hidden=v!=="map";
  document.body.classList.toggle("mapFull", v==="map");   // 地圖模式：整個畫面都是地圖（另一個頁面，不是彈出視窗）
  requestAnimationFrame(()=>window.dispatchEvent(new Event("resize")));
  nameLimit = v==="map" ? 36 : 90;   // 地圖上點太多時只留紅點，放大到附近才標名字
  window.scrollTo(0,0);
  if(v==="home") renderHome3();
  if(v==="map"){ Map2.hidePick(); Map2.setBig(true); requestAnimationFrame(()=>{ renderHome(true); renderMapBar(); }); }
}
function lastLabel(l){ return `${(WX[l.wx]||WX.sun).name.split("，")[0]}・${l.scene&&SCENES[l.scene]?SCENES[l.scene].name:"都可以"}${l.fl&&l.fl.length?`＋${l.fl.length} 個講究`:""}・${bandsLabel(l.bands||bandsFromMins(l.mins))}`; }
// 「幫我決定」的插圖：一顆會輕輕擺動的指南針（取代骰子）
function compassDoorSvg(){
  const t=[0,45,90,135,180,225,270,315].map(a=>`<line x1="60" y1="${a%90?17:13}" x2="60" y2="${a%90?22:22}" stroke="${INK}" stroke-width="${a%90?2:3}" stroke-linecap="round" transform="rotate(${a} 60 60)"/>`).join("");
  return `<svg viewBox="0 0 120 120" width="120" height="120"><circle cx="60" cy="63" r="50" fill="${INK}" opacity=".15"/><circle cx="60" cy="60" r="50" fill="#FFF9F0" stroke="${INK}" stroke-width="3.5"/><circle cx="60" cy="60" r="40" fill="none" stroke="#F4A582" stroke-width="2" stroke-dasharray="2 5"/>${t}
  <text x="60" y="36" text-anchor="middle" font-family="Fraunces,Georgia,serif" font-weight="600" font-size="12" fill="${INK}">N</text>
  <g class="cNeedle"><path d="M60 40 L68 60 L60 64 L52 60 Z" fill="#F2735A" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/><path d="M60 86 L68 60 L60 56 L52 60 Z" fill="#fff" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/></g>
  <circle cx="60" cy="60" r="5" fill="#FFD54A" stroke="${INK}" stroke-width="2.5"/></svg>`;
}
function renderHome3(){
  $("#dMapIl").innerHTML=mapDoorSvg(); $("#dDiceIl").innerHTML=compassDoorSvg();
  const on=!origin?"新豐（還沒設定）":originName().replace(/出發$/,"").replace(/^從/,"");
  $("#oChip").innerHTML=`${ui("pin",18)}<span>從 <b>${esc(on)}</b> 出發</span><i>▾</i>`;
  $("#hList").innerHTML=`${ui("ticketL",24)}<b>地點名單</b><small>${spots().length} 個地方</small><i>›</i>`;
}
function mapDoorSvg(){
  return `<svg width="96" height="96" viewBox="0 0 96 96"><circle cx="48" cy="48" r="44" fill="#fff" stroke="${INK}" stroke-width="3"/>
    <path d="M44 14c6 2 12 10 14 20 3 12 2 26-4 38-3 6-8 10-11 10-2-6-6-10-10-14-4-6-5-14-3-22 2-10 6-22 14-32z" fill="#BFE6D6" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
    <circle cx="40" cy="36" r="5" fill="#FF7A59" stroke="#fff" stroke-width="2"/><circle cx="50" cy="52" r="5" fill="#FF7A59" stroke="#fff" stroke-width="2"/><circle cx="38" cy="62" r="5" fill="#FF7A59" stroke="#fff" stroke-width="2"/>
    <circle cx="66" cy="66" r="12" fill="none" stroke="${INK}" stroke-width="4"/><path d="M75 75l9 9" stroke="${INK}" stroke-width="5" stroke-linecap="round"/></svg>`;
}

/* 地圖模式 */
function renderMapBar(){
  const n=candidates().length;
  $("#mbCount").innerHTML=`圈內 <b>${n}</b> 個地點`;
  $("#mbReach").value=reachM||255; $("#mbReachTxt").textContent=(reachLo||reachSet)?bandsLabel(reachSet||curConds().bands):RC().name;
  $("#mbBack").innerHTML=`‹ 回首頁`;
  $("#mbRand").innerHTML=rolling?`跳過 ›`:`${ui("again",18,"#fff")}抽一個`;
  $("#mbRand").classList.toggle("skip",rolling);
  renderMapFilt();
}
$("#doorMap").onclick=()=>{ Snd.play("pop"); mapBackTo="home"; reachLo=0; reachSet=null; mapMode=true; mapFilt=false; flt={}; wxAny=[]; scene=""; dir="all"; cnty=[]; far=false; setView("map");
  const h=$("#mapHint"); h.textContent="拖小房子＝換出發的地方・下面拉桿＝開多遠"; h.hidden=false; h.classList.remove("out"); clearTimeout(h._t);
  h._t=setTimeout(()=>{ h.classList.add("out"); setTimeout(()=>h.hidden=true,400); },4500); };
$("#zIn").onclick=e=>{ e.stopPropagation(); Map2.zoomBy(1.8); };
$("#zOut").onclick=e=>{ e.stopPropagation(); Map2.zoomBy(1/1.8); };
$("#mapBackF").onclick=()=>$("#mbBack").onclick();
$("#mbBack").onclick=()=>{ cancelRoll(); Snd.play("pop"); closeSheet&&sheetOpen()&&closeSheet(); if(pickingOrigin){ pickingOrigin=false; document.body.classList.remove("tapOrigin"); Map2.cancelTap&&Map2.cancelTap(); } const to=mapBackTo; setView(to); if(to==="mood") renderMood(); };
/* 地圖的「只看符合我條件的」：預設關（只看距離）；打開才套「幫我決定」的條件，而且一條條列出來、可以單獨 ✕ 掉 */
/* 地圖的「只看符合我條件的」：跟「幫我決定」用同一份條件（last3），兩邊連動；
   打開才套用、一條條列出來；✕ 掉或按「改條件」改的都會存回去，下次幫我決定也是這組 */
function applyConds(c){ scene=c.scene; wxAny=(WX[c.wx]||WX.sun).any; flt=flOf(c.fl); }
function saveConds(patch){ last3={...(last3||DEF3),...patch}; store.set("wd_last3",last3); }
// 地圖面板只留一行：開關＋「N 項 ✎」（點了去改條件頁）；不在地圖上逐項 ✕，免得以為只改這張地圖
function condCount(c){ return (c.wx!=="sun"?1:0)+(c.scene&&SCENES[c.scene]?1:0)+c.fl.length; }
// 地圖上拖過小房子：只是「暫時從這裡看」，不改首頁的出發點；給一顆「恢復」
function showTmpO(){ const el=$("#tmpO"); if(!el) return; const on=view3==="map"&&origin&&origin.dragged;
  el.hidden=!on; if(!on) return;
  el.innerHTML=`${ui("pin",16)}暫時從${esc(nearestCity(origin.lat,origin.lng))}附近看<b>恢復原本出發點</b>`; }
function renderMapFilt(){
  showTmpO();
  const el=$("#mbFilt"); if(!el) return;
  const c=curConds(), n=condCount(c), on=!mapMode||mapFilt;
  const pill=`<button class="mfEdit" id="mfEdit">${n?`${n} 項條件`:"沒有特別條件"}${ui("pen",15)}</button>`;
  el.innerHTML=`<div class="mfHead">${mapMode?`<button class="mfSw ${mapFilt?"on":""}" id="mfSw"><i class="sw3"></i><span>只看符合我條件的</span></button>`:`<span class="mfNote">照條件抽</span>`}${on?pill:""}</div>`;
  if($("#mfSw")) $("#mfSw").onclick=()=>{ if(rolling) return; mapFilt=!mapFilt; Snd.play("toggle",mapFilt);
    if(mapFilt) applyConds(curConds()); else { scene=""; wxAny=[]; flt={}; }
    Map2.hidePick(); renderHome(true); };
  if($("#mfEdit")) $("#mfEdit").onclick=()=>{ if(rolling) return; Snd.play("pop"); openAsk(); };
}
const REACH_MAX=255;   // 拉到最右邊＝全台都可以
let reachSndAt=0, reachDraw=0;
$("#mbReach").oninput=e=>{ if(rolling) return;
  const v=+e.target.value; reachM = v>=REACH_MAX ? 0 : v; store.set("wd_reachM",reachM);
  reachLo=0; reachSet=null;
  if(!mapMode||mapFilt){ last3={...(last3||DEF3),bands:bandsFromMins(reachM)}; store.set("wd_last3",last3); }
  $("#mbReachTxt").textContent=RC().name;
  const now=performance.now(); if(now-reachSndAt>90){ reachSndAt=now; Snd.play("blip",Math.min(5,Math.floor(v/50))); }
  // 拉桿一直動時，地圖每一格最多更新一次
  if(!reachDraw) reachDraw=requestAnimationFrame(()=>{ reachDraw=0; Map2.hidePick(); renderHome(true); });
};
$("#mbRand").onclick=()=>{ if(rolling){ rollSkip=true; return; } pick(); };

/* 幫我決定：今天誰去 → 怎麼玩 → 開多遠 */
// 暫時換成某組條件算候選地點，算完還原（像 FW 先存暫存器、呼叫完再還原）
function withConds(o,fn){ const s0={scene,flt,reachIdx,reachM,reachLo,reachSet,dir,cnty,far,mapMode,mapFilt,wxAny};
  scene=o.scene??""; wxAny=o.wx?(WX[o.wx]||WX.sun).any:[]; flt=flOf(o.fl||[]); dir="all"; cnty=[]; far=false; mapMode=false; mapFilt=false;
  if(o.bands&&o.bands.length) applyBands(o.bands); else { reachM=0; reachLo=0; reachSet=null; }
  try{ return fn(); } finally { ({scene,flt,reachIdx,reachM,reachLo,reachSet,dir,cnty,far,mapMode,mapFilt,wxAny}=s0); } }
// bands 傳 null＝不限距離
function askCount(o){ return withConds({wx:o.wx??ask.wx, scene:o.scene??ask.scene, fl:o.fl??ask.fl, bands:o.bands===undefined?ask.bands:o.bands},()=>candidates().length); }
/* 天氣預報（Open-Meteo，免金鑰）：平日看這週六、週末看今天；一天只抓一次 */
let wxCast=null;
// 要看哪一天：今天起 8 天都可以選（特休也能用）；預設平日看這週六、週末看今天
const WK="日一二三四五六";
function wxDays(){ const d=new Date(), w=d.getDay(), toSun=(7-w)%7;
  return Array.from({length:8},(_,i)=>{ const x=new Date(d); x.setDate(d.getDate()+i);
    const label=i===0?"今天":i===1?"明天":(i<=toSun?"這週":"下週")+WK[x.getDay()];
    return {d:x,label,md:`${x.getMonth()+1}/${x.getDate()}（${WK[x.getDay()]}）`}; }); }
const wxDefault=()=>{ const w=new Date().getDay(); return (w===0||w===6)?0:6-w; };
let wxSel=wxDefault(), wxAll=null, dayMore=false;
function wxTarget(){ const a=wxDays(); return a[wxSel]||a[0]; }
function setWxSel(i){ wxSel=i; wxCast=wxAll?wxAll.days[i]||null:null; }
const ymd=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
async function loadWx(){
  const ds=wxDays(), key=ymd(new Date())+"#8";
  const c=store.get("wd_wx2",null); if(c&&c.key===key){ wxAll=c; setWxSel(wxSel); return wxCast; }
  const la=origin?origin.lat:24.88, lo=origin?origin.lng:120.99;
  try{
    const ctl=new AbortController(); setTimeout(()=>ctl.abort(),5000);
    const r=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la.toFixed(2)}&longitude=${lo.toFixed(2)}&daily=precipitation_probability_max,temperature_2m_max&timezone=Asia%2FTaipei&forecast_days=8`,{signal:ctl.signal});
    const j=await r.json();
    wxAll={key,days:ds.map(t=>{ const i=j.daily.time.indexOf(ymd(t.d)); return i<0?null:{label:t.label,rain:j.daily.precipitation_probability_max[i],tmax:Math.round(j.daily.temperature_2m_max[i])}; })};
    store.set("wd_wx2",wxAll); setWxSel(wxSel); return wxCast;
  }catch(e){ return null; }
}
const wxSuggest=c=>!c?null: c.rain>=60?"rain": c.tmax>=31?"hot":"sun";
/* 幫我決定：沿用上次條件一鍵抽；要改才進「改條件」這一頁（天氣、玩法、講究、開多遠全在同一頁） */
const DEF3={wx:"sun",scene:"",fl:[],bands:[0,1]};
// 天氣：今天自己選過就照選的；不然有預報就照預報
function curConds(){ const l=last3||DEF3, sg=wxSuggest(wxCast), mine=l.wxDay===ymd(new Date());
  return {wx:mine?l.wx:(sg||l.wx), wxAuto:!mine&&!!sg, scene:l.scene||"", fl:l.fl||[], bands:l.bands||bandsFromMins(l.mins??60)}; }
function condLabel(c){
  const w=(WX[c.wx]||WX.sun).name.split("，")[0]+(c.wxAuto?"（預報）":"");
  const sc=c.scene&&SCENES[c.scene]?SCENES[c.scene].name:"玩什麼都可以";
  const pk=c.fl.length?"・"+PICKY.filter(p=>c.fl.includes(p.k)).map(p=>p.name).slice(0,2).join("、")+(c.fl.length>2?` 等 ${c.fl.length} 項`:""):"";
  return `${w}・${sc}${pk}・${bandsLabel(c.bands)}`;
}
function renderAsk(){
  $("#askBack").innerHTML="‹ 返回";
  $("#askQ").textContent="這次想怎麼玩？";
  const c=wxCast, sg=wxSuggest(c), sec=(t,sub,h)=>`<section class="aSec"><h3>${t}${sub?`<small>${sub}</small>`:""}</h3>${h}</section>`;
  // 跟天氣對不上的玩法（0 個地點）不顯示；選了的被藏起來就改回「都可以」
  const scnAll=Object.entries(SCENES).filter(([k])=>askCount({scene:k,fl:[],bands:null}));
  if(ask.scene && !scnAll.some(([k])=>k===ask.scene)) ask.scene="";
  if(ask.scene && SCENES[ask.scene].more) ask.more=true;
  const hasMore=scnAll.some(([,o])=>o.more), scn=scnAll.filter(([,o])=>ask.more||!o.more);
  const pk=PICKY.filter(p=>!(p.noRain&&ask.wx==="rain"));
  ask.fl=ask.fl.filter(k=>pk.some(p=>p.k===k));
  const n=askCount({fl:ask.fl});
  let h=sec("天氣", c?`${c.label}預報：降雨 ${c.rain}%・最高 ${c.tmax}°C`:"",
      `<div class="aRow3">${Object.entries(WX).map(([k,w])=>`<button class="aOpt wx ${ask.wx===k?"on":""}" data-g="wx" data-v="${k}">${ui(w.ic,30)}<b>${w.name.split("，")[0]}</b>${sg===k?`<em>預報</em>`:""}</button>`).join("")}</div>`)
    +sec("想怎麼玩","",`<div class="aGrid">${scn.map(([k,o])=>`<button class="aOpt sc ${ask.scene===k?"on":""}" data-g="sc" data-v="${k}">${ui(o.ic,34)}<b>${o.name}</b></button>`).join("")}<button class="aOpt sc ${!ask.scene?"on":""}" data-g="sc" data-v="">${ui("spark",34)}<b>都可以</b></button>${hasMore&&!ask.more?`<button class="aOpt sc moreT" data-g="more" data-v="">${ui("plusc",30)}<b>更多</b></button>`:""}</div>`)
    +sec("還要講究什麼","可以複選，不選也可以",`<div class="aGrid2">${pk.map(p=>{ const on=ask.fl.includes(p.k), z=!on&&!askCount({fl:[...ask.fl,p.k]});
        return `<button class="aOpt pk ${on?"on":""} ${z?"zero":""}" data-g="pk" data-v="${p.k}">${ui(p.ic,24)}<b>${p.name}</b></button>`; }).join("")}</div>`)
    +(askBackTo==="map"?"":sec("開多遠","可以複選：嫌近的少就多勾一段，想跳過近的就取消",bandChips(ask.bands,"ds")));
  h+=`<div class="askGoWrap"><button class="askGo ${n?"":"zero"}" id="askGo">${n?(askBackTo==="mood"?`${ui("check",22,"#fff")}好了，看三種玩法`:askBackTo==="map"?`${ui("check",22,"#fff")}好了，回地圖看`:`${ui("again",22,"#fff")}抽一個`):"沒有符合的地點，放寬一點條件"}</button></div>`;
  $("#askGrid").className="askGrid one";
  $("#askGrid").innerHTML=h;
  $$("#askGrid .aOpt").forEach(b=>b.onclick=()=>{
    const g=b.dataset.g, v=b.dataset.v;
    if(b.classList.contains("zero")){ Snd.play("oops"); toast("加了這個就沒有地點了"); return; }
    Snd.play("toggle",true);
    if(g==="more"){ ask.more=true; }
    else if(g==="wx"){ ask.wx=v; ask.wxDay=ymd(new Date()); }
    else if(g==="sc") ask.scene=v;
    else if(g==="pk") ask.fl=ask.fl.includes(v)?ask.fl.filter(x=>x!==v):[...ask.fl,v];
    else { const i=+v; if(ask.bands.includes(i)){ if(ask.bands.length===1){ Snd.play("oops"); toast("至少要留一段距離"); return; } ask.bands=ask.bands.filter(x=>x!==i); } else ask.bands=[...ask.bands,i].sort((a,b)=>a-b); }
    const y=window.scrollY; renderAsk(); window.scrollTo(0,y);
  });
  $("#askGo").onclick=()=>{
    if(!askCount({fl:ask.fl})){ Snd.play("oops"); toast("沒有符合的地點，開遠一點或少講究一點"); return; }
    Snd.play("pop");
    last3={wx:ask.wx,scene:ask.scene,fl:ask.fl,bands:ask.bands}; if(ask.wxDay) last3.wxDay=ask.wxDay; store.set("wd_last3",last3);
    if(askBackTo==="mood"){ moodPick={}; setView("mood"); renderMood(); return; }
    if(askBackTo==="map"){ if(mapMode) mapFilt=true; applyConds(curConds()); setView("map"); return; }
    runDecide(last3);
  };
}
function openAsk(){ askBackTo=view3==="mood"?"mood":view3==="map"?"map":"home"; if(askBackTo==="map") keepTemp=true; const c=curConds(); ask={step:0,wx:c.wx,scene:c.scene,fl:[...c.fl],bands:askBackTo==="map"?bandsFromMins(reachM):[...c.bands]}; if(last3&&last3.wxDay===ymd(new Date())) ask.wxDay=last3.wxDay; setView("ask"); renderAsk();
  if(!wxAll) loadWx().then(r=>{ if(r && view3==="ask"){ if(!ask.wxDay) ask.wx=wxSuggest(r)||ask.wx; renderAsk(); } }); }
$("#askBack").onclick=()=>{ Snd.play("pop"); setView(askBackTo||"home"); };

let askBackTo="home", mapBackTo="home";
async function runDecide(a){
  mapBackTo=(view3==="mood"||view3==="ask")?"mood":"home";
  mapMode=false; mapFilt=false; scene=a.scene; wxAny=(WX[a.wx]||WX.sun).any; flt=flOf(a.fl); applyBands(a.bands); dir="all"; cnty=[]; far=false;
  store.set("wd_scene",scene); store.set("wd_reachM",reachM); store.set("wd_flt",flt);
  setView("map"); renderMapFilt();
  const t=++rollTok; await sleep(450);
  if(t!==rollTok || view3!=="map") return;
  pick();
}
$("#oChip").onclick=()=>{ Snd.play("pop"); showOrigin(); };
$("#hSettings").onclick=()=>{ Snd.play("pop"); showSettings(); };
// 聲音：一顆鈕同時管背景音樂和音效（要分開關到「設定」）
function paintSndBtns(){ const b=$("#sndBtn"); if(!b) return; const on=Snd.sfxOn||Snd.bgmOn; b.innerHTML=ui("speaker",20); b.classList.toggle("off",!on); b.setAttribute("aria-label",on?"關掉聲音":"打開聲音"); }
$("#sndBtn").onclick=()=>{ const on=Snd.sfxOn||Snd.bgmOn;
  if(on){ Snd.play("toggle",false); Snd.setBgm(false); Snd.setSfx(false); toast("聲音 關"); }
  else { Snd.setSfx(true); Snd.play("toggle",true); toast("音效 開（背景音樂在「設定」裡）"); }
  paintSndBtns(); };

/* ===== 幫我決定：三張「氣氛卡」——前一晚沒有明確條件，先看三種週末怎麼過，各給 3 個地點比較 =====
   卡片依天氣換；距離、講究沿用條件；去過的排後面、比較少出現 */
const MOODS={
  sun:[
    {k:"run", name:"放電草地",   line:"讓她跑到累，大人在旁邊坐著看", ic:"grass",    bg:"#E3F3EA", any:["草","滑","沙"]},
    {k:"slow",name:"慢慢走走",   line:"推車、阿公阿嬤都好走，累了有得吃", ic:"stroller", bg:"#FFF0DC", all:["走"], pref:["吃","蔭"]},
    {k:"see", name:"看看新東西", line:"摸動物、看火車、逛工廠，有東西可以看", ic:"bunny", bg:"#E7EDFA", any:["動","車","工","手","機"]},
  ],
  hot:[
    {k:"water",name:"玩水消暑",   line:"戲水池、溪邊，玩完就回家", ic:"water",   bg:"#E2F1FA", any:["水"]},
    {k:"shade",name:"樹蔭慢慢走", line:"大樹下散步，不怕曬",       ic:"tree",    bg:"#E3F3EA", any:["蔭"]},
    {k:"cool", name:"室內吹冷氣", line:"館內玩一整天，不用曬太陽", ic:"factory", bg:"#FFF0DC", all:["雨"]},
  ],
  rain:[
    {k:"irun", name:"室內放電",   line:"下雨也能跑、能溜滑梯",     ic:"slide", bg:"#E3F3EA", all:["雨"], any:["草","滑","沙","水"]},
    {k:"isee", name:"室內看東西", line:"動物、火車、工廠，都有屋頂", ic:"train", bg:"#E7EDFA", all:["雨"], any:["動","車","工","手","機"]},
    {k:"islow",name:"室內慢慢逛", line:"推車好走，逛累了有得吃",     ic:"bowl",  bg:"#FFF0DC", all:["雨","走"]},
  ],
};
// 距離分段籤：可以複選；下面一行寫出現在看的是哪一段
function bandChips(bs,g){ return `<div class="bandRow">${BANDS.map((b,i)=>`<button class="${g==="ds"?"aOpt ds":"mChip band"} ${bs.includes(i)?"on":""}" ${g==="ds"?`data-g="ds" data-v="${i}"`:`data-band="${i}"`}><b>${b[2]}</b></button>`).join("")}</div><div class="bandNow">${ui("car",16)}現在看：<b>${bandsLabel(bs)}</b></div>`; }
const MOOD_DIST=[[30,"30分"],[60,"1小時"],[90,"1.5小時"],[120,"2小時"],[0,"全台"]];
let moodPick={}, moodKey="";
const hasTags=(s,m)=>(!m.all||m.all.every(c=>s.tags.includes(c))) && (!m.any||m.any.some(c=>s.tags.includes(c)));
function moodPool(m,c){ return withConds({fl:c.fl,bands:c.bands},()=>candidates()).filter(s=>hasTags(s,m)); }
// 抽 3 個：沒去過的、有介紹的、符合加分標籤的比較容易出現
function sample3(pool,m,avoid=[]){
  let p=pool.filter(s=>!avoid.includes(s.id)); if(p.length<3) p=pool.slice();
  const w=s=>spotWeight(s)*((typeof DETAIL!=="undefined"&&DETAIL[s.name])?1.5:1)*(1+(m.pref||[]).filter(c=>s.tags.includes(c)).length*.5);
  const out=[]; while(out.length<3 && p.length){ const ws=p.map(w), t=ws.reduce((a,b)=>a+b,0); let r=Math.random()*t, i=0; while(i<p.length-1 && (r-=ws[i])>0) i++; out.push(p[i]); p.splice(i,1); }
  return out.sort((a,b)=>a.min-b.min).map(s=>s.id);
}
function openMood(){ moodPick={}; setView("mood"); renderMood();
  if(!wxAll) loadWx().then(r=>{ if(r && view3==="mood"){ moodPick={}; renderMood(); } }); }
function renderMood(){
  const c=curConds(), key=c.wx+"|"+c.bands.join("")+"|"+c.fl.join(","), list=MOODS[c.wx]||MOODS.sun, byId=Object.fromEntries(spots().map(s=>[s.id,s]));
  if(key!==moodKey){ moodPick={}; moodKey=key; }
  const w=wxCast, sg=wxSuggest(w);
  $("#moodHead").innerHTML=`<button class="askBack" id="moodBack">‹ 返回</button>`;
  $("#moodQ").textContent=`${wxTarget().label}想怎麼過？`;
  const days=wxDays(), w0=new Date().getDay(), quick=[...new Set([0,1,(6-w0+7)%7,(7-w0)%7,wxSel])].filter(i=>i<days.length).sort((a,b)=>a-b);
  const dayBtn=i=>`<button class="mChip day ${wxSel===i?"on":""}" data-day="${i}">${days[i].label}</button>`;
  $("#moodBar").innerHTML=`<div class="mRow">${quick.map(dayBtn).join("")}<button class="mChip day more ${dayMore?"on2":""}" id="dayMore">其他 ${dayMore?"▴":"▾"}</button></div>
    ${dayMore?`<div class="mRow dayAll">${days.map((t,i)=>`<button class="mChip day ${wxSel===i?"on":""}" data-day="${i}">${t.md}</button>`).join("")}</div>`:""}
    ${w?`<div class="mCast">${esc(days[wxSel].label)}・${days[wxSel].md} 預報：降雨 ${w.rain}%・最高 ${w.tmax}°C</div>`:`<div class="mCast">${days[wxSel].md}</div>`}
    <div class="mRow">${Object.entries(WX).map(([k,x])=>`<button class="mChip ${c.wx===k?"on":""}" data-wx="${k}">${ui(x.ic,18)}${x.name.split("，")[0]}${sg===k?`<em>預報</em>`:""}</button>`).join("")}</div>
    ${bandChips(c.bands,"m")}
`;
  $("#moodCards").innerHTML=list.map(m=>{
    const pool=moodPool(m,c);
    if(!moodPick[m.k] || moodPick[m.k].some(id=>!byId[id])) moodPick[m.k]=sample3(pool,m);
    const ss=moodPick[m.k].map(id=>byId[id]).filter(Boolean);
    return `<article class="mCard" style="--mbg:${m.bg}">
      <div class="mTop"><span class="mIc">${ui(m.ic,44)}</span><div><b>${m.name}</b><small>${m.line}</small></div></div>
      <div class="mList">${ss.length?ss.map(s=>`<button class="mSpot ${visitedRecently(s.id)?"seen":""}" data-id="${esc(s.id)}">
          <span class="mMin">${s.min}<small>分</small></span><span class="mTx"><b>${esc(s.name)}</b><small>${isFav(s.id)?ui("starOn",13)+" ":""}${rateOf(s.id)>0?ui("thumbUp",13)+" ":rateOf(s.id)<0?ui("thumbDown",13)+" ":""}${esc(s.area)}${s.tags.includes("約")?"・要預約":""}${visitedRecently(s.id)?"・最近去過":""}${notes[s.id]&&notes[s.id].t?"・"+esc(notes[s.id].t):""}</small></span><i>›</i></button>`).join("")
        :`<div class="mEmpty">這個距離內沒有，開遠一點試試</div>`}</div>
      ${pool.length>3?`<button class="mAgain" data-k="${m.k}">${ui("again",16)}換一組<small>共 ${pool.length} 個</small></button>`:""}
    </article>`; }).join("");
  $("#moodDots").innerHTML=list.map((_,i)=>`<i class="${i?"":"on"}"></i>`).join("");
  $("#moodFoot").innerHTML=`<button class="mQuick" id="mQuick">${ui("compass",20)}直接抽一個</button>
    <button class="condBtn" id="condBtn"><span class="cl">${condLabel(c)}</span><span class="ce">${ui("pen",16)}改條件</span></button>`;
  $("#moodBack").onclick=()=>{ Snd.play("pop"); setView("home"); };
  $("#dayMore").onclick=()=>{ Snd.play("pop"); dayMore=!dayMore; renderMood(); };
  $$("#moodBar [data-day]").forEach(b=>b.onclick=()=>{ Snd.play("toggle",true); setWxSel(+b.dataset.day); dayMore=false; if(last3&&last3.wxDay){ delete last3.wxDay; store.set("wd_last3",last3); } moodPick={}; renderMood(); });
  $$("#moodBar [data-wx]").forEach(b=>b.onclick=()=>{ Snd.play("toggle",true); last3={...(last3||DEF3),wx:b.dataset.wx,wxDay:ymd(new Date())}; store.set("wd_last3",last3); renderMood(); });
  $$("#moodBar [data-band]").forEach(b=>b.onclick=()=>{ const i=+b.dataset.band, cur=curConds().bands;
    if(cur.includes(i) && cur.length===1){ Snd.play("oops"); toast("至少要留一段距離"); return; }
    Snd.play("toggle",true); saveConds({bands:cur.includes(i)?cur.filter(x=>x!==i):[...cur,i].sort((a,b)=>a-b)}); renderMood(); });
  $$("#moodCards .mSpot").forEach(b=>b.onclick=()=>{ Snd.play("pop"); const s=byId[b.dataset.id]; if(s) showResult(s,{fromMood:true}); });
  $$("#moodCards .mAgain").forEach(b=>b.onclick=()=>{ Snd.play("blip",2); const m=list.find(x=>x.k===b.dataset.k); moodPick[m.k]=sample3(moodPool(m,c),m,moodPick[m.k]); const x=$("#moodCards").scrollLeft; renderMood(); $("#moodCards").scrollLeft=x; });
  $("#mQuick").onclick=()=>{ Snd.play("pop"); runDecide(curConds()); };
  $("#condBtn").onclick=()=>{ Snd.play("pop"); openAsk(); };
  const sc=$("#moodCards"); sc.onscroll=()=>{ const i=Math.round(sc.scrollLeft/Math.max(1,sc.firstElementChild.offsetWidth+12)); $$("#moodDots i").forEach((d,j)=>d.classList.toggle("on",i===j)); };
}
$("#doorDice").onclick=()=>{ Snd.play("pop"); openMood(); };
$("#tmpO").onclick=()=>{ if(rolling) return; Snd.play("pop"); const o=store.get("wd_origin",null);
  origin=o||{lat:REF.lat,lng:REF.lng,kind:"map",label:"拉的圈圈",temp:true}; setHP(); Map2.hidePick(); renderHome(true); showTmpO(); toast(`回到${o?originName():"新豐"}出發`); };

/* ===== 排成行程：幾點出門、幾點到、做什麼、吃什麼、要不要預約，可以直接傳給家人 ===== */
let planStart=store.get("wd_planStart","09:00"), planStay=store.get("wd_planStay",150);
const STAYS=[[90,"1.5 小時"],[150,"2.5 小時"],[240,"4 小時"]];
function addMin(hm,m){ const [h,mi]=hm.split(":").map(Number), t=h*60+mi+m; return `${String(Math.floor(t/60)%24).padStart(2,"0")}:${String(t%60).padStart(2,"0")}`; }
const firstSent=(t,n=48)=>{ if(!t) return ""; const x=t.split(/[。！]/)[0]; return x.length>n?x.slice(0,n)+"…":x; };
function planInfo(s){
  const d=(typeof DETAIL!=="undefined"&&DETAIL[s.name])||null, w=wxCast;
  const day=wxTarget().label, md=wxTarget().md, from=!origin?"新豐":originName().replace(/^從/,"").replace(/出發$/,"");
  return {day,md,from,
    eat: s.tags.includes("吃")?"附近有得吃":"附近吃的比較少，記得帶點心和水",
    resv: s.tags.includes("約")?"要先預約（出發前記得訂）":"",
    todo: d?firstSent(d.do,60):(s.note||""), tip: d&&d.tip?firstSent(d.tip,60):"",
    wx: w?`降雨 ${w.rain}%・最高 ${w.tmax}°C`:"",
    link: d&&d.posts&&d.posts[0]?d.posts[0][1]:(d&&d.site)||""};
}
function planText(s){ const p=planInfo(s), arr=addMin(planStart,s.min), back=addMin(arr,planStay), home=addMin(back,s.min);
  return [`【${p.day} ${p.md}出遊】${s.name}（${s.area}）`,
    `🚗 ${planStart} 從${p.from}出發，約 ${arr} 到（車程約 ${s.min} 分）`,
    p.todo&&`🎈 可以做：${p.todo}`, `🍱 ${p.eat}`, p.resv&&`📌 ${p.resv}`, p.tip&&`💡 ${p.tip}`, p.wx&&`☀️ 預報：${p.wx}`,
    `🏠 玩 ${planStay/60} 小時左右，${back} 回程，約 ${home} 到家`,
    `🗺️ 導航：${mapUrl(s)}`, p.link&&`📖 介紹：${p.link}`].filter(Boolean).join("\n"); }
function showPlan(s){
  const paint=()=>{ const p=planInfo(s), arr=addMin(planStart,s.min), back=addMin(arr,planStay), home=addMin(back,s.min);
    $("#planBody").innerHTML=`<div class="plStart">${["08:00","08:30","09:00","09:30","10:00","13:30"].map(t=>`<button class="mChip ${t===planStart?"on":""}" data-t="${t}">${t}</button>`).join("")}</div>
      <ol class="plLine">
        <li><time>${planStart}</time><div><b>從${esc(p.from)}出發</b><small>車程約 ${s.min} 分鐘（估計）</small></div></li>
        <li><time>${arr}</time><div><b>到 ${esc(s.name)}</b>${p.todo?`<small>${esc(p.todo)}</small>`:""}</div></li>
        <li class="info"><time>${ui("bowl",18)}</time><div><small>${p.eat}</small></div></li>
        ${p.resv?`<li class="info warn"><time>${ui("calendar",18)}</time><div><small>${p.resv}</small></div></li>`:""}
        ${p.tip?`<li class="info"><time>${ui("spark",18)}</time><div><small>${esc(p.tip)}</small></div></li>`:""}
        ${p.wx?`<li class="info"><time>${ui("umbrella",18)}</time><div><small>${p.day}預報：${p.wx}</small></div></li>`:""}
        <li><time>${back}</time><div><b>回程</b><small>玩多久？</small><div class="plStay">${STAYS.map(([m,n])=>`<button class="mChip ${planStay===m?"on":""}" data-stay="${m}">${n}</button>`).join("")}</div></div></li>
        <li><time>${home}</time><div><b>到家</b></div></li>
      </ol>`;
    $$("#planBody [data-stay]").forEach(b=>b.onclick=()=>{ planStay=+b.dataset.stay; store.set("wd_planStay",planStay); Snd.play("toggle",true); paint(); });
    $$("#planBody [data-t]").forEach(b=>b.onclick=()=>{ planStart=b.dataset.t; store.set("wd_planStart",planStart); Snd.play("toggle",true); paint(); });
  };
  openSheet(`<div class="sheetBody form"><h2>${esc(planInfo(s).day)}的行程</h2><div class="note2">幾點出門？</div><div id="planBody"></div>
    <div class="plActs"><button class="btn yellow wide big3" id="plShare">${ui("nav",22,"#fff")}傳給家人</button>
    <button class="btn wide" id="plBack">‹ 回到介紹</button></div></div>`);
  paint();
  $("#plShare").onclick=async()=>{ const t=planText(s);
    try{ if(navigator.share){ await navigator.share({text:t}); return; } }catch(e){ if(e&&e.name==="AbortError") return; }
    try{ await navigator.clipboard.writeText(t); toast("行程複製好了，貼到 LINE 就可以"); Snd.play("tada"); }
    catch(e){ toast("這支手機不能複製，請長按文字自己複製"); } };
  $("#plBack").onclick=()=>{ Snd.play("pop"); showResult(s,{fromMood:true}); };
}

/* ===== 首次繪製 ===== */
(function(){
  const d=new Date(), wd=d.getDay(), h=d.getHours();
  $("#greet").textContent = (wd===0||wd===6) ? (h<12?"週末早安！今天開多遠？":"週末午後，出門走走吧") : (h<17?"先挑好，假日直接出發":"下班了～找個近的走走");
})();
$("#cl1").innerHTML=cloudSvg(90); $("#cl2").innerHTML=cloudSvg(60);
renderOriginTag();
$("#searchIc").innerHTML=ui("search",20);
$("#addBtn").innerHTML=ui("plus",28);
paintSndBtns(); Map2.refresh(false);
setView("home");

/* ===== 開機畫面：天空 → 台灣浮出來 → 從家裡一圈圈擴散 → 字一個個跳出 → 標題飛到首頁（FLIP） ===== */
(function(){
  const sp=$("#splash"); if(!sp){ splashDoneR(); return; }
  // 開機插畫：暖色太陽從山後升起、一條小路延伸到遠方、兩隻小鳥
  $("#spScene").innerHTML=`<svg viewBox="-40 -40 380 380"><defs><path id="spArc" d="M-6 150 A156 156 0 0 1 306 150"/><clipPath id="spClip"><circle cx="150" cy="150" r="140"/></clipPath></defs><circle cx="150" cy="150" r="140" fill="#FBF1E4"/><g clip-path="url(#spClip)">
    <g class="sp-sun"><circle cx="150" cy="150" r="58" fill="#F4A582"/><circle cx="150" cy="150" r="78" fill="none" stroke="#F4A582" stroke-width="2" stroke-dasharray="3 9" opacity=".7"/></g>
    <path class="sp-hill h1" d="M-10 196 C40 160 90 168 130 186 C170 204 210 170 310 176 V310 H-10Z" fill="#CFE4D6" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
    <path class="sp-hill h2" d="M-10 232 C60 206 120 214 170 228 C220 242 260 222 310 214 V310 H-10Z" fill="#A9D3C0" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
    <path class="sp-road" d="M150 300 C130 270 190 256 160 236 C140 222 172 210 156 194" fill="none" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>
    <g class="sp-bird" fill="none" stroke="${INK}" stroke-width="2.5" stroke-linecap="round"><path d="M196 92 q7 -7 14 0 q7 -7 14 0"/><path d="M218 116 q5 -5 10 0 q5 -5 10 0"/></g></g><circle cx="150" cy="150" r="140" fill="none" stroke="${INK}" stroke-width="3"/><g class="sp-arc"><text font-family="Fraunces,Georgia,serif" font-weight="500" font-size="16" letter-spacing="9" fill="${INK}"><textPath href="#spArc" startOffset="50%" text-anchor="middle">ELSEWHERE</textPath></text><circle cx="${150-161*Math.sin(.68)}" cy="${150-161*Math.cos(.68)}" r="2.6" fill="#F4A582"/><circle cx="${150+161*Math.sin(.68)}" cy="${150-161*Math.cos(.68)}" r="2.6" fill="#F4A582"/></g></svg>`;
  setTimeout(()=>sp.classList.add("sp-live"),150);   // 前 0.15 秒跟 iPhone 啟動圖一樣：只有底色
  let out=false;
  function exit(){
    if(out) return; out=true;
    const finish=()=>{ sp.remove(); setTimeout(()=>document.body.classList.remove("enter"),1100); splashDoneR(); };
    document.body.classList.remove("booting");
    window.scrollTo(0,0);
    document.body.classList.add("enter"); Map2.refresh(false);
    sp.classList.add("sp-fade"); setTimeout(finish,560);
  }
  const t0=performance.now();
  const fontsOk=Promise.race([document.fonts?document.fonts.ready:Promise.resolve(), new Promise(r=>setTimeout(r,1200))]);
  fontsOk.then(()=>{ const wait=Math.max(0,2200-(performance.now()-t0)); setTimeout(exit,wait); });
  setTimeout(exit,3500);   // 保險：最多 3.5 秒
})();
splashDone.then(()=>setTimeout(()=>{ loadWx().then(r=>{ if(r && view3==="home") renderHome3(); }); if(!origin){ Van.say("我先找找你在哪～",2400); locate(); } else Van.say("今天想開多遠？",1800); },900));
