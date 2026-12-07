/* 수신록 「함께」 게시판 서버 — 구글 앱스 스크립트 (susin.masters 계정에 두고 웹앱으로 배포: 실행 = 나, 접근 = 누구나)
 * 저장: 이 스크립트가 처음 부를 때 만드는 구글 시트 「수신록 게시판」(스크립트 속성 boardSheet)
 * 열쇠·관리자: 스크립트 속성 admins = 쉼표로 이은 관리자 메일 (예: susin.masters@gmail.com)
 * 글쓴이 확인: 앱이 보내는 구글 이용 열쇠(access token)를 구글 tokeninfo 로 확인 → 메일 → uid(메일의 SHA-256 앞 16자리)
 *   메일은 users 시트에만(관리·신고 처리용), 게시판에 보이는 것은 별명뿐
 * 부르기: POST text/plain {fn, args:[{…}], tok}
 */
const SHEETS_ = {
  posts:    ["pid","uid","nick","wid","kind","title","body","date","tag","created","updated","hidden","img"],   // img = 책 표지 주소(https만)
  reacts:   ["pid","uid","r","at"],
  comments: ["cid","pid","uid","nick","text","at","hidden"],
  users:    ["uid","email","nick","at","role"],   // role = 회원 등급(대사범·원우·… — 관리자가 setRole 로 정함, 비면 표지 없음)
  reports:  ["at","uid","pid","cid","why"]
};
const REACTS_ = ["cheer","thanks","with"];   // 힘내요 · 고마워요 · 배웠어요(키 with)
const KINDS_ = ["thanks","med","review","reading"];   // 감사일기 · 묵상 · 독후감 · 지금 읽는 책(진도) — 글방·큐티는 게시판에 오르지 않음(2026-12-07 팀장님)
const WRITE_ = {join:1,upsert:1,remove:1,react:1,comment:1,uncomment:1,report:1,hide:1,setRole:1,leave:1};
const MAX_BODY_ = 6000, MAX_TITLE_ = 120, MAX_COMMENT_ = 500, MAX_NICK_ = 16;

function doGet(){ return out_({ok:true,app:"수신록 게시판"}); }
function doPost(e){
  let req={}; try{ req=JSON.parse(e.postData.contents||"{}"); }catch(_){ return out_({ok:false,error:"요청을 읽지 못했습니다"}); }
  const fn=String(req.fn||""), a=(req.args||[])[0]||{};
  // 게시판은 0.32부터 Cloudflare(server/cloudflare). 이 창구엔 「구글 자동 잇기」(gTok)만 남김 — 옛 시트의 글·댓글을 누구도 받아 가지 못하게(2026-12-07 팀장님 「절대 다른 곳에서 퍼갈 수 없어야」)
  if(fn!=="gTok") return out_({ok:false,error:"게시판은 새 서버로 옮겼어요 — 앱을 새로 고쳐 주세요"});
  try{
    if(!rate_(fn,req.tok)) return out_({ok:false,error:"잠시 뒤 다시 해 주세요(요청이 너무 많아요)"});
    const PUBLIC={list:1,comments:1,gTok:1};
    const me=PUBLIC[fn]&&!req.tok?null:fn==="gTok"?null:who_(req.tok);
    const F={gTok:gTok_,setRole:setRole_,list:list_,comments:comments_,join:join_,upsert:upsert_,remove:remove_,react:react_,comment:comment_,uncomment:uncomment_,report:report_,hide:hide_,leave:leave_,members:members_,reports:reports_,mine:mine_};
    if(!F[fn]) return out_({ok:false,error:"모르는 요청: "+fn});
    if(!PUBLIC[fn]&&!me) return out_({ok:false,auth:false,error:"구글 연결이 필요해요"});
    // 쓰는 요청은 한 번에 하나씩(줄 번호가 밀려 남의 줄을 지우거나 덮지 않게 — 보안 점검 2026-12-07)
    let lock=null; if(WRITE_[fn]){ lock=LockService.getScriptLock(); if(!lock.tryLock(15000)) return out_({ok:false,error:"잠시 뒤 다시 해 주세요(바빠요)"}); PV_=null; MEMO_={}; LOCKED_=true; }   // 잠금 뒤에는 시트를 바로 읽음(기다리는 사이 바뀐 줄 번호를 쓰지 않게 — 점검 2026-12-08)
    try{ return out_({ok:true,result:F[fn](a,me)}); }finally{ try{ if(Object.keys(TOUCHED_).length){ SpreadsheetApp.flush(); bumpTouched_(); } }catch(_){} if(lock) lock.releaseLock(); }
  }catch(err){ return out_({ok:false,error:String(err&&err.message||err)}); }
}
function out_(o){ return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ── 시트
function book_(){ const P=PropertiesService.getScriptProperties(); let id=P.getProperty("boardSheet"), ss=null;
  if(id){ try{ ss=SpreadsheetApp.openById(id); }catch(_){ ss=null; } }
  if(!ss){ ss=SpreadsheetApp.create("수신록 게시판"); P.setProperty("boardSheet",ss.getId()); }
  const sig=JSON.stringify(SHEETS_); if(P.getProperty("sheetSig")===sig&&id) return ss;   // 시트 모양 점검은 모양이 바뀌었을 때만
  Object.keys(SHEETS_).forEach(n=>{ let sh=ss.getSheetByName(n); if(!sh){ sh=ss.insertSheet(n); sh.appendRow(SHEETS_[n]); sh.setFrozenRows(1); }
    const H=SHEETS_[n]; if(sh.getLastColumn()<H.length) sh.getRange(1,1,1,H.length).setValues([H]);   // 새 칸(img 등)이 생기면 머리 줄에 더함
 }); P.setProperty("sheetSig",sig);
  const d=ss.getSheetByName("Sheet1")||ss.getSheetByName("시트1"); if(d&&ss.getSheets().length>1) ss.deleteSheet(d);
  return ss; }
let BOOK_=null; function bk_(){ return BOOK_||(BOOK_=book_()); }
// ── 빠르게(2026-12-07 「게시판 불러오는 시간이 너무 느려」): 시트 내용을 캐시에 기억하고, 그 시트에 쓸 때만 판(bv:시트)을 바꿔 다시 읽음
let PV_=null, MEMO_={}, LOCKED_=false; const TOUCHED_={};
const props_=()=>PV_||(PV_=PropertiesService.getScriptProperties().getProperties());
function cget_(k){ const c=CacheService.getScriptCache(), h=c.get(k); if(!h) return null; const n=+h; if(!n) return null; const ks=[]; for(let i=0;i<n;i++) ks.push(k+":"+i); const m=c.getAll(ks); let s=""; for(const x of ks){ if(m[x]==null) return null; s+=m[x]; } return s; }
function cput_(k,s){ const c=CacheService.getScriptCache(), Z=30000, n=Math.ceil(s.length/Z)||1; if(n>24) return;   /* 캐시 한 칸은 100KB(바이트) — 한글 3바이트라 3만 자씩 */ const o={}; for(let i=0;i<n;i++) o[k+":"+i]=s.slice(i*Z,(i+1)*Z); o[k]=String(n); try{ c.putAll(o,21600); }catch(_){} }
function rowsRead_(n){ const sh=bk_().getSheetByName(n), v=sh.getDataRange().getValues(), H=v.shift(); return v.map((r,i)=>{ const o={_row:i+2}; H.forEach((h,j)=>{ if(h) o[h]=r[j] instanceof Date?(h==="date"?Utilities.formatDate(r[j],"Asia/Seoul","yyyy-MM-dd"):r[j].toISOString()):String(r[j]==null?"":r[j]); }); return o; }); }
function rows_(n){ if(MEMO_[n]) return MEMO_[n]; if(LOCKED_) return MEMO_[n]=rowsRead_(n); const k="rows2:"+n+":"+(props_()["bv:"+n]||"0");
  if(!TOUCHED_[n]){ const hit=cget_(k); if(hit){ try{ return MEMO_[n]=JSON.parse(hit); }catch(_){} } }
  const L=rowsRead_(n); if(!TOUCHED_[n]) cput_(k,JSON.stringify(L)); return MEMO_[n]=L; }
function touch_(n){ delete MEMO_[n]; TOUCHED_[n]=true; }
function bumpTouched_(){ const ks=Object.keys(TOUCHED_); if(!ks.length) return; const o={}, t=String(Date.now())+String(Math.random()).slice(2,6); ks.forEach(n=>{ o["bv:"+n]=t; delete TOUCHED_[n]; }); PropertiesService.getScriptProperties().setProperties(o); PV_=null; }
function delRow_(n,row){ bk_().getSheetByName(n).deleteRow(row); touch_(n); }
// 늘 글자로 넣음 — 「=…」 수식이 계산되어 다른 칸(회원 메일 등)이 새어 나가지 않게, 날짜·숫자로 바뀌지 않게(보안 점검 2026-12-07). getValues는 ' 없이 돌려줌
const txt_=v=>typeof v==="string"&&v!==""?"'"+v:v;
function put_(n,o){ const sh=bk_().getSheetByName(n); sh.appendRow(SHEETS_[n].map(h=>o[h]==null?"":txt_(o[h]))); touch_(n); }
function set_(n,row,o){ const sh=bk_().getSheetByName(n), H=SHEETS_[n], cols=H.map((h,j)=>h in o?j:-1).filter(j=>j>=0); if(!cols.length) return;
  const a=Math.min(...cols), b=Math.max(...cols), rg=sh.getRange(row,a+1,1,b-a+1), cur=rg.getValues()[0];
  cols.forEach(j=>cur[j-a]=txt_(o[H[j]])); for(let j=a;j<=b;j++) if(!(H[j] in o)&&typeof cur[j-a]==="string"&&cur[j-a]!=="") cur[j-a]="'"+cur[j-a]; rg.setValues([cur]); touch_(n); }

// ── 누구인가(구글 이용 열쇠 → 메일)
function who_(tok){ if(!tok||!/^[\w\-.~+\/]{20,2048}$/.test(tok)) return null; const c=CacheService.getScriptCache(), k="tk:"+sha_(tok).slice(0,24); let id=c.get(k)?JSON.parse(c.get(k)):null;
  if(!id){ const r=UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?access_token="+encodeURIComponent(tok),{muteHttpExceptions:true}); if(r.getResponseCode()!==200) return null;
    const j=JSON.parse(r.getContentText()); if(!j.email||String(j.email_verified)!=="true") return null;
    const CID=props_().gClientId||"60266983515-oulnc9kb8lf5ce8l14ogngb2l9b5palm.apps.googleusercontent.com";
    if(j.aud!==CID&&j.azp!==CID) return null;   // 이 앱에서 받은 열쇠만(다른 사이트 열쇠로 남을 흉내 내지 못하게)
    const email=String(j.email).toLowerCase(); id={uid:sha_(email).slice(0,16),email}; c.put(k,JSON.stringify(id),600); }
  const u=rows_("users").find(x=>x.uid===id.uid); return {uid:id.uid,email:id.email,nick:u?String(u.nick):"",admin:admins_().includes(id.email)}; }
const ADMINS_ = ["susin.masters@gmail.com","4gospel@gmail.com","masterlim01@gmail.com"];   // 관리자 — 팀장님(4gospel·susin.masters)·임미화 관장님(masterlim01). 스크립트 속성 admins는 여기에 더해짐
function admins_(){ return [...new Set(ADMINS_.concat(String(props_().admins||"").toLowerCase().split(/[,\s]+/).filter(Boolean)))]; }
function sha_(s){ return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(s),Utilities.Charset.UTF_8).map(b=>((b+256)%256).toString(16).padStart(2,"0")).join(""); }
function rate_(fn,tok){ const c=CacheService.getScriptCache(), m=Math.floor(Date.now()/60000), t=tok&&/^[\w\-.~+\/]{20,2048}$/.test(tok)?sha_(tok).slice(0,16):"";
  const k="rt:"+(fn==="gTok"?"g:":"")+(t||"anon")+":"+m, lim=t?90:(fn==="gTok"?400:200), n=+(c.get(k)||0); if(n>lim) return false; c.put(k,String(n+1),120);
  const g="rtall:"+m, ng=+(c.get(g)||0); if(ng>1500) return false; c.put(g,String(ng+1),120); return true; }
const clean_=(s,n)=>String(s==null?"":s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"").slice(0,n);

// ── 별명 정하기(처음 한 번, 바꾸기도)
const ZW_=/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u3164\u115f\u1160]/g;
const nickKey_=s=>String(s).normalize("NFKC").replace(ZW_,"").replace(/\s+/g,"").toLowerCase();
function join_(a,me){ const nick=clean_(a.nick,MAX_NICK_).normalize("NFKC").replace(ZW_,"").replace(/\s+/g," ").trim(); if(nick.length<2) throw new Error("별명은 두 글자 이상으로 지어 주세요");
  if(!me.admin&&/관리자|운영자|수신록|admin|susin/.test(nickKey_(nick))) throw new Error("쓸 수 없는 별명이에요");
  const L=rows_("users"), AD=admins_(), dup=L.find(x=>nickKey_(x.nick)===nickKey_(nick)&&x.uid!==me.uid&&!(me.admin&&AD.includes(String(x.email||"").toLowerCase()))); if(dup) throw new Error("이미 쓰는 별명이에요 — 다른 별명을 골라 주세요");   // 관리자 계정끼리는 같은 별명 허락(팀장님 4gospel·susin.masters 두 계정, 2026-12-07)
  const u=L.find(x=>x.uid===me.uid), now=new Date().toISOString(); if(u) set_("users",u._row,{nick}); else put_("users",{uid:me.uid,email:me.email,nick,at:now});
  rows_("posts").filter(p=>p.uid===me.uid).forEach(p=>set_("posts",p._row,{nick})); rows_("comments").filter(c=>c.uid===me.uid).forEach(c=>set_("comments",c._row,{nick})); return {uid:me.uid,nick,admin:me.admin}; }

// ── 글
function list_(a,me){ demoSeed_(); const KS=a.kind==="book"?["review","reading"]:null, kind=KINDS_.includes(a.kind)?a.kind:"", before=String(a.before||""), lim=Math.max(1,Math.min(+a.limit||20,120)), mine=!!a.mine, by=a.sort==="updated"?"updated":"created", hid=!!(a.hidden&&me&&me.admin);
  let P=rows_("posts").filter(p=>(hid?!!p.hidden:!p.hidden)&&KINDS_.includes(p.kind)&&(KS?KS.includes(p.kind):!kind||p.kind===kind)&&(!mine||(me&&p.uid===me.uid)));
  P.sort((x,y)=>String(y[by]).localeCompare(String(x[by]))); if(before) P=P.filter(p=>String(p[by])<before);
  const page=P.slice(0,lim), R=rows_("reacts"), C=rows_("comments").filter(c=>!c.hidden), RO=roles_();
  return {posts:page.map(p=>({pid:p.pid,nick:p.nick,role:RO[p.uid]||"",kind:p.kind,title:p.title,body:p.body,date:p.date,tag:p.tag,img:p.img||"",demo:String(p.uid).indexOf("demo-")===0,hidden:hid?String(p.hidden):"",created:p.created,updated:p.updated,mine:!!(me&&p.uid===me.uid),
    re:REACTS_.reduce((o,r)=>(o[r]=R.filter(x=>x.pid===p.pid&&x.r===r).length,o),{}), my:me?R.filter(x=>x.pid===p.pid&&x.uid===me.uid).map(x=>x.r):[], nc:C.filter(c=>c.pid===p.pid).length, cm:a.cm?cmView_(C.filter(c=>c.pid===p.pid),p.uid,me,RO):undefined})),
    more:P.length>lim, me:me?{nick:me.nick,admin:me.admin}:null}; }
function upsert_(a,me){ if(!me.nick) throw new Error("먼저 별명을 정해 주세요");
  const wid=clean_(a.wid,40), body=clean_(a.body,MAX_BODY_), title=clean_(a.title,MAX_TITLE_), now=new Date().toISOString(); if(!wid||!body.trim()) throw new Error("빈 글은 올리지 않아요");
  if(!KINDS_.includes(a.kind)) throw new Error("이 갈래는 게시판에 올리지 않아요");
  const date=/^\d{4}-\d{2}-\d{2}$/.test(String(a.date||""))?String(a.date):"", img=/^https:\/\/[^\s"'<>]{4,400}$/.test(String(a.img||""))?String(a.img):"";
  const o={uid:me.uid,nick:me.nick,wid,kind:a.kind,title,body,date,tag:clean_(a.tag,60),img,updated:now};
  const L=rows_("posts"), p=L.find(x=>x.uid===me.uid&&x.wid===wid); if(p){ set_("posts",p._row,o); return {pid:p.pid}; }
  if(L.filter(x=>x.uid===me.uid&&String(x.created).slice(0,10)===now.slice(0,10)).length>=60) throw new Error("오늘은 더 올릴 수 없어요");
  const pid=Utilities.getUuid().slice(0,12); put_("posts",Object.assign({pid,created:now,hidden:""},o)); return {pid}; }
function remove_(a,me){ const p=rows_("posts").find(x=>x.uid===me.uid&&(x.wid===a.wid||x.pid===a.pid)); if(!p) return {gone:true};
  if(p.hidden){ set_("posts",p._row,{body:" ",title:""}); return {gone:true}; }   /* 관리자가 가린 글은 줄을 남겨 가림을 이어 감(다시 올려도 풀리지 않게) */
  delRow_("posts",p._row); return {gone:true}; }
function live_(pid){ return rows_("posts").some(p=>p.pid===pid&&!p.hidden); }
function react_(a,me){ if(!REACTS_.includes(a.r)) throw new Error("모르는 격려"); const pid=clean_(a.pid,20); if(!live_(pid)) throw new Error("없는 글이에요");
  const R=rows_("reacts"), x=R.find(q=>q.pid===pid&&q.uid===me.uid&&q.r===a.r); if(x){ delRow_("reacts",x._row); return {on:false}; }
  put_("reacts",{pid,uid:me.uid,r:a.r,at:new Date().toISOString()}); return {on:true}; }
function cmView_(L,au,me,RO){ return L.slice().sort((x,y)=>String(x.at).localeCompare(String(y.at))).slice(-60).map(c=>({cid:c.cid,nick:c.nick,role:RO[c.uid]||"",text:c.text,at:c.at,author:!!(au&&c.uid===au),demo:String(c.uid).indexOf("demo-")===0,mine:!!(me&&c.uid===me.uid)})); }
function comments_(a,me){ const RO=roles_(), post=rows_("posts").find(p=>p.pid===a.pid), au=post?post.uid:""; if(!post||(post.hidden&&!(me&&me.admin))) return []; return cmView_(rows_("comments").filter(c=>c.pid===a.pid&&!c.hidden),au,me,RO); }
function comment_(a,me){ if(!me.nick) throw new Error("먼저 별명을 정해 주세요"); const text=clean_(a.text,MAX_COMMENT_).trim(); if(!text) throw new Error("빈 댓글이에요");
  const pid=clean_(a.pid,20); if(!live_(pid)) throw new Error("없는 글이에요");
  if(rows_("comments").filter(c=>c.uid===me.uid&&String(c.at).slice(0,10)===new Date().toISOString().slice(0,10)).length>=150) throw new Error("오늘은 댓글을 더 달 수 없어요");
  const cid=Utilities.getUuid().slice(0,12); put_("comments",{cid,pid,uid:me.uid,nick:me.nick,text,at:new Date().toISOString(),hidden:""}); return {cid}; }
function uncomment_(a,me){ const c=rows_("comments").find(x=>x.cid===a.cid&&(x.uid===me.uid||me.admin)); if(c) delRow_("comments",c._row); return {gone:true}; }
function report_(a,me){ const c=CacheService.getScriptCache(), dk="rp:"+me.uid+":"+new Date().toISOString().slice(0,10), n=+(c.get(dk)||0); if(n>=10) throw new Error("오늘은 더 알릴 수 없어요"); c.put(dk,String(n+1),86400);
  const once="rpm:"+clean_(a.pid,20)+":"+clean_(a.cid,20), mail=!c.get(once); c.put(once,"1",21600);
  put_("reports",{at:new Date().toISOString(),uid:me.uid,pid:clean_(a.pid,20),cid:clean_(a.cid,20),why:clean_(a.why,300)});
  if(mail) admins_().forEach(m=>{ try{ MailApp.sendEmail(m,"[수신록 게시판] 신고가 들어왔어요",`글 ${a.pid||""} 댓글 ${a.cid||""}\n까닭: ${clean_(a.why,300)}\n시트: ${book_().getUrl()}`); }catch(_){} }); return {ok:true}; }
function hide_(a,me){ if(!me.admin) throw new Error("관리자만 할 수 있어요"); const p=rows_("posts").find(x=>x.pid===a.pid); if(p) set_("posts",p._row,{hidden:a.on===false?"":"관리자"}); return {ok:true}; }

// 내가 올린 글 번호 목록(앱이 기기마다 다른 「올린 글」 기억과 맞추려고 — 다른 기기에서 비밀·지움으로 바꾼 글도 내리게, 보안 점검 2026-12-07)
function mine_(a,me){ return rows_("posts").filter(p=>p.uid===me.uid).map(p=>({wid:p.wid,pid:p.pid})); }
// 함께하기 그만두기: 내 글·댓글·격려(·회원 줄)를 모두 지움 — 줄 번호 큰 것부터
function leave_(a,me){ const del=(n,f)=>{ const sh=bk_().getSheetByName(n); rows_(n).filter(f).map(r=>r._row).sort((x,y)=>y-x).forEach(r=>sh.deleteRow(r)); touch_(n); };
  del("posts",p=>p.uid===me.uid); del("comments",c=>c.uid===me.uid); del("reacts",x=>x.uid===me.uid); if(a.forget) del("users",u=>u.uid===me.uid); return {gone:true}; }

// ── 베타 본보기: 가상 원우 「모소」·「대나무」·「수신」 셋이 기록했다는 가정의 글·댓글·격려(쓰는 법을 보여 줌, 2026-12-07 팀장님)
//    처음 목록을 볼 때 한 번 넣음 — 정식 1.0 때 시트를 비우고 스크립트 속성 demo=off (uid는 demo-로 시작)
const DEMO_ = {"users": [["moso", "모소"], ["daenamu", "대나무"], ["susin", "수신"]], "posts": [{"u": "moso", "ago": 0, "h": 6, "kind": "med", "tag": "12월의 인성 · 협동", "body": "■ 오늘의 말\n열 사람이 한 숟가락씩 보태면 한 사람의 밥이 된다. (십시일반)\n\n■ 비추어 보기\n저녁반 겨루기 시간에 늘 혼자 남던 준호가 오늘은 짝을 먼저 찾았다. 형들이 한마디씩 건넨 덕분이다. 내가 다 가르치려 하기보다 아이들끼리 보태게 두는 것도 지도라는 걸 배웠다.\n\n■ 수련생에게\n「오늘 짝을 먼저 불러 준 사람, 그게 협동이야.」\n\n■ 다짐\n수련 끝 인사 때 오늘 도와준 친구 이름을 한 명씩 말하게 하기."}, {"u": "moso", "ago": 0, "h": 7, "kind": "thanks", "body": "새벽 수련에 빠지지 않고 나온 초등부 세 친구\n차에서 내리며 「관장님 고맙습니다」 하고 인사한 아이\n오늘도 아프지 않은 무릎"}, {"u": "moso", "ago": 1, "h": 6, "kind": "med", "tag": "12월의 인성 · 협동", "body": "■ 오늘의 말\n작은 힘도 모으면 큰 도움이 된다.\n\n■ 비추어 보기\n승급 심사 준비로 사범님들끼리 예민했던 한 주. 내가 먼저 도장 청소를 맡겠다고 하자 분위기가 풀렸다. 협동은 말보다 먼저 손을 보태는 데서 시작된다.\n\n■ 다짐\n오늘은 동료 사범님께 고맙다는 말을 먼저 건네기."}, {"u": "moso", "ago": 1, "h": 22, "kind": "thanks", "body": "학부모님이 보내 주신 귤 한 상자\n심사 준비를 함께해 준 김 사범님\n저녁 식탁에서 웃어 준 가족"}, {"u": "moso", "ago": 2, "h": 21, "kind": "review", "title": "어린 왕자", "tag": "앙투안 드 생텍쥐페리", "body": "중요한 건 눈에 보이지 않아.\n\n띠 색깔보다 아이 마음을 먼저 보라는 말로 읽혔다. 수련생 한 명 한 명을 「길들인다」는 건 결국 시간을 들이는 일이다. 이번 주에는 늘 뒤에 서는 아이에게 먼저 이름을 불러 주려 한다."}, {"u": "moso", "ago": 0, "h": 5, "kind": "reading", "title": "논어", "tag": "45|120 / 268쪽", "body": "공자"}, {"u": "daenamu", "ago": 0, "h": 5, "kind": "med", "tag": "12월의 인성 · 협동", "body": "■ 오늘의 말\n작은 힘도 모으면 큰 도움이 된다.\n\n■ 비추어 보기\n품새 단체 연습에서 박자가 자꾸 어긋났다. 잘하는 아이를 앞세우기보다 가장 느린 아이의 박자에 다 같이 맞추자 처음으로 기합 소리가 하나가 됐다.\n\n■ 수련생에게\n「빨리 하는 것보다 같이 하는 게 더 어려워. 오늘 우리는 그걸 해냈어.」\n\n■ 다짐\n내일 단체 품새는 아이들이 직접 박자를 세게 해 보기."}, {"u": "daenamu", "ago": 0, "h": 21, "kind": "thanks", "body": "아침 운동을 함께해 준 아내\n겨루기에서 진 뒤에도 웃으며 인사한 성민이\n따뜻한 도장 바닥"}, {"u": "daenamu", "ago": 2, "h": 6, "kind": "med", "tag": "12월의 인성 · 협동", "body": "■ 오늘의 말\n열 사람이 한 숟가락씩 보태면 한 사람의 밥이 된다.\n\n■ 비추어 보기\n연말 이웃 돕기 저금통을 도장에 두었다. 아이들이 간식비를 아껴 동전을 넣는 모습을 보며, 십시일반이 책 속 사자성어가 아니라 오늘 우리 도장의 모습이 되었다.\n\n■ 다짐\n모인 저금통을 아이들과 함께 전하러 가기."}, {"u": "daenamu", "ago": 1, "h": 21, "kind": "review", "title": "그릿", "tag": "앤절라 더크워스", "body": "끝까지 하는 힘은 타고나는 것이 아니라 기를 수 있다.\n\n검은띠를 앞두고 그만두려던 아이들이 떠올랐다. 재능을 칭찬하기보다 버틴 시간을 알아봐 주는 말이 아이를 다시 도장으로 부른다. 이번 달에는 「끝까지 했구나」를 하루 세 번 말해 보려 한다."}, {"u": "daenamu", "ago": 0, "h": 4, "kind": "reading", "title": "논어", "tag": "78|209 / 268쪽", "body": "공자"}, {"u": "susin", "ago": 1, "h": 7, "kind": "med", "tag": "12월의 인성 · 협동", "body": "■ 오늘의 말\n작은 힘도 모으면 큰 도움이 된다.\n\n■ 비추어 보기\n이웃 도장 관장님이 다치셔서 연합 수련을 우리 도장에서 맡게 됐다. 세 도장 사범님들이 반을 나눠 맡으니 오히려 아이들이 더 신나 했다. 혼자 다 하려는 마음을 내려놓는 것도 협동이다.\n\n■ 수련생에게\n「다른 도장 친구에게 오늘 배운 동작 하나를 가르쳐 줘 볼까?」\n\n■ 다짐\n도움을 받으면 그날 바로 고맙다고 전하기."}, {"u": "susin", "ago": 0, "h": 22, "kind": "thanks", "body": "수련 전 먼저 매트를 깔아 준 중등부 친구들\n오랜만에 연락 온 옛 제자\n하루를 무사히 마친 것"}, {"u": "susin", "ago": 2, "h": 22, "kind": "thanks", "body": "첫 승급에 성공해 눈물 흘린 유치부 하윤이\n함께 기뻐해 준 학부모님들\n이 일을 할 수 있다는 것"}, {"u": "susin", "ago": 0, "h": 3, "kind": "reading", "title": "그릿", "tag": "30|120 / 400쪽", "body": "앤절라 더크워스"}, {"u": "susin", "ago": 0, "h": 2, "kind": "reading", "title": "논어", "tag": "12|32 / 268쪽", "body": "공자"}], "comments": [{"p": 0, "u": "daenamu", "ago": 0, "h": 8, "text": "준호 이야기에 마음이 따뜻해져요. 저희 도장도 끝 인사 때 해 볼게요."}, {"p": 0, "u": "moso", "ago": 0, "h": 9, "text": "고마워요! 이름이 불린 아이 표정이 정말 달라져요."}, {"p": 0, "u": "susin", "ago": 0, "h": 12, "text": "아이들끼리 보태게 둔다는 말, 오래 남을 것 같아요."}, {"p": 9, "u": "susin", "ago": 0, "h": 10, "text": "저도 지금 읽는 중이에요. 「끝까지 했구나」 저도 따라 해 볼게요."}, {"p": 9, "u": "daenamu", "ago": 0, "h": 11, "text": "같이 읽으니 더 힘이 나네요!"}, {"p": 13, "u": "moso", "ago": 1, "h": 8, "text": "하윤이 첫 승급 축하해요! 그 눈물 오래 기억날 거예요."}, {"p": 6, "u": "moso", "ago": 0, "h": 13, "text": "가장 느린 아이의 박자에 맞춘다 — 오늘 저도 배워 갑니다."}], "reacts": [[0, "daenamu", "cheer"], [0, "susin", "with"], [6, "moso", "with"], [6, "susin", "cheer"], [9, "moso", "thanks"], [9, "susin", "with"], [11, "moso", "cheer"], [13, "moso", "thanks"], [13, "daenamu", "cheer"], [1, "susin", "thanks"], [4, "daenamu", "with"]]};
function demoSeed_(){ if(props_().demo) return; const P=PropertiesService.getScriptProperties(); if(P.getProperty("demo")) return; const L=LockService.getScriptLock(); if(!L.tryLock(10000)) return;
  try{ if(P.getProperty("demo")) return; const now=Date.now(), tz="Asia/Seoul", U=k=>"demo-"+k, NK={}; DEMO_.users.forEach(([k,n])=>NK[k]=n);
    const at=(ago,h)=>{ const d=Utilities.formatDate(new Date(now-ago*864e5),tz,"yyyy-MM-dd"); return {d,iso:new Date(d+"T"+String(h).padStart(2,"0")+":00:00+09:00").toISOString()}; };
    const have=new Set(rows_("users").map(u=>u.uid)); DEMO_.users.forEach(([k,n])=>{ if(!have.has(U(k))) put_("users",{uid:U(k),email:"",nick:n,at:new Date(now).toISOString(),role:""}); });
    DEMO_.posts.forEach((o,i)=>{ const t=at(o.ago,o.h); put_("posts",{pid:"demop"+i,uid:U(o.u),nick:NK[o.u],wid:"demo"+i,kind:o.kind,title:o.title||"",body:o.body,date:t.d,tag:o.tag||"",created:t.iso,updated:t.iso,hidden:"",img:""}); });
    DEMO_.comments.forEach((c,i)=>{ const t=at(c.ago,c.h); put_("comments",{cid:"democ"+i,pid:"demop"+c.p,uid:U(c.u),nick:NK[c.u],text:c.text,at:t.iso,hidden:""}); });
    DEMO_.reacts.forEach(([pi,u,r])=>put_("reacts",{pid:"demop"+pi,uid:U(u),r,at:new Date(now).toISOString()}));
    SpreadsheetApp.flush(); bumpTouched_(); P.setProperty("demo","seeded"); PV_=null; }finally{ L.releaseLock(); } }
// ── 관리자: 회원 목록(등급 정하기용) · 신고 목록 — 관리자만(스크립트 속성 admins, 기본 susin.masters·4gospel·masterlim01)
function members_(a,me){ if(!me.admin) throw new Error("관리자만 볼 수 있어요"); const P=rows_("posts"), A=admins_();
  return rows_("users").map(u=>({nick:String(u.nick),role:String(u.uid).indexOf("demo-")===0?"":String(u.role||""),email:String(u.email||""),admin:A.includes(String(u.email).toLowerCase()),demo:String(u.uid).indexOf("demo-")===0,at:String(u.at),posts:P.filter(p=>p.uid===u.uid).length}))
    .sort((x,y)=>(y.admin-x.admin)||String(x.nick).localeCompare(String(y.nick),"ko")); }
function reports_(a,me){ if(!me.admin) throw new Error("관리자만 볼 수 있어요"); const P=rows_("posts"), C=rows_("comments");
  return rows_("reports").slice(-100).reverse().map(r=>{ const p=P.find(x=>x.pid===r.pid), c=r.cid?C.find(x=>x.cid===r.cid):null;
    return {at:String(r.at),why:String(r.why),pid:String(r.pid),cid:String(r.cid),nick:c?String(c.nick):p?String(p.nick):"",text:String(c?c.text:p?(p.title?p.title+" — ":"")+p.body:"(지워진 글)").slice(0,200),hidden:p?String(p.hidden):"",gone:!p}; }); }
function roles_(){ const o={}; rows_("users").forEach(u=>{ if(u.role&&String(u.uid).indexOf("demo-")!==0) o[u.uid]=String(u.role); }); return o; }   // 가상 원우(베타 본보기)는 등급 표지를 달지 않음
function setRole_(a,me){ if(!me.admin) throw new Error("관리자만 할 수 있어요"); const u=rows_("users").find(x=>String(x.nick)===String(a.nick)); if(!u) throw new Error("그 별명을 찾지 못했어요"); const role=clean_(a.role,12).trim(); set_("users",u._row,{role}); return {ok:true,role}; }
// ── 구글 자동 잇기(앱이 한 번 로그인하면 다음부터 다시 누르지 않게): 로그인 코드·다시 받기 열쇠 → 이용 열쇠. 열쇠는 저장하지 않고 바로 돌려줌
//    스크립트 속성 gClientId(앱의 OAuth 클라이언트 ID)·gClientSecret(그 클라이언트의 비밀번호)이 있어야 켜짐
const G_CID_="60266983515-oulnc9kb8lf5ce8l14ogngb2l9b5palm.apps.googleusercontent.com";   // 앱의 구글 OAuth 클라이언트 ID(공개 값 — 앱 파일에도 있음). 비밀(gClientSecret)만 스크립트 속성에
function gTok_(o){ o=o||{}; const P=PropertiesService.getScriptProperties(), id=P.getProperty("gClientId")||G_CID_, sec=P.getProperty("gClientSecret");
  if(o.op==="ready") return {ready:!!(id&&sec)}; if(!id||!sec) throw new Error("구글 자동 잇기가 아직 준비되지 않았어요");
  let payload; if(o.op==="code"){ const code=String(o.code||""); if(!/^[\w\/.\-]{10,400}$/.test(code)) throw new Error("구글 로그인 코드 모양이 아닙니다"); payload={code,client_id:id,client_secret:sec,redirect_uri:"postmessage",grant_type:"authorization_code"}; }
  else if(o.op==="refresh"){ const rt=String(o.rt||""); if(!/^[\w\/.\-]{10,600}$/.test(rt)) throw new Error("다시 받기 열쇠 모양이 아닙니다"); payload={refresh_token:rt,client_id:id,client_secret:sec,grant_type:"refresh_token"}; }
  else throw new Error("없는 요청입니다");
  const r=UrlFetchApp.fetch("https://oauth2.googleapis.com/token",{method:"post",payload,muteHttpExceptions:true}); let j={}; try{ j=JSON.parse(r.getContentText()||"{}"); }catch(_){}
  if(r.getResponseCode()!==200||!j.access_token) throw new Error(j.error==="invalid_grant"?"구글 잇기가 끝났어요 (invalid_grant) — 「구글 드라이브에 잇기」를 한 번 눌러 주세요":"구글 열쇠를 받지 못했어요 ("+(j.error||r.getResponseCode())+")");
  return {access_token:j.access_token,expires_in:j.expires_in||3600,refresh_token:j.refresh_token||"",scope:j.scope||""}; }

/* 처음 한 번 편집기에서 실행: 시트를 만들고 권한(시트·외부 요청·메일)을 허락받음 */
function setup(){ book_(); Logger.log(book_().getUrl()); }
