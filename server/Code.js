/* 수신록 「함께」 게시판 서버 — 구글 앱스 스크립트 (susin.masters 계정에 두고 웹앱으로 배포: 실행 = 나, 접근 = 누구나)
 * 저장: 이 스크립트가 처음 부를 때 만드는 구글 시트 「수신록 게시판」(스크립트 속성 boardSheet)
 * 열쇠·관리자: 스크립트 속성 admins = 쉼표로 이은 관리자 메일 (예: susin.masters@gmail.com)
 * 글쓴이 확인: 앱이 보내는 구글 이용 열쇠(access token)를 구글 tokeninfo 로 확인 → 메일 → uid(메일의 SHA-256 앞 16자리)
 *   메일은 users 시트에만(관리·신고 처리용), 게시판에 보이는 것은 별명뿐
 * 부르기: POST text/plain {fn, args:[{…}], tok}
 */
const SHEETS_ = {
  posts:    ["pid","uid","nick","wid","kind","title","body","date","tag","created","updated","hidden"],
  reacts:   ["pid","uid","r","at"],
  comments: ["cid","pid","uid","nick","text","at","hidden"],
  users:    ["uid","email","nick","at","role"],   // role = 회원 등급(대사범·원우·… — 관리자가 setRole 로 정함, 비면 표지 없음)
  reports:  ["at","uid","pid","cid","why"]
};
const REACTS_ = ["cheer","thanks","with"];   // 힘내요 · 고마워요 · 함께해요
const MAX_BODY_ = 6000, MAX_TITLE_ = 120, MAX_COMMENT_ = 500, MAX_NICK_ = 16;

function doGet(){ return out_({ok:true,app:"수신록 게시판"}); }
function doPost(e){
  let req={}; try{ req=JSON.parse(e.postData.contents||"{}"); }catch(_){ return out_({ok:false,error:"요청을 읽지 못했습니다"}); }
  const fn=String(req.fn||""), a=(req.args||[])[0]||{};
  try{
    if(!rate_(fn,req.tok)) return out_({ok:false,error:"잠시 뒤 다시 해 주세요(요청이 너무 많아요)"});
    const PUBLIC={list:1,comments:1,gTok:1};
    const me=PUBLIC[fn]&&!req.tok?null:fn==="gTok"?null:who_(req.tok);
    const F={gTok:gTok_,setRole:setRole_,list:list_,comments:comments_,join:join_,upsert:upsert_,remove:remove_,react:react_,comment:comment_,uncomment:uncomment_,report:report_,hide:hide_};
    if(!F[fn]) return out_({ok:false,error:"모르는 요청: "+fn});
    if(!PUBLIC[fn]&&!me) return out_({ok:false,auth:false,error:"구글 연결이 필요해요"});
    return out_({ok:true,result:F[fn](a,me)});
  }catch(err){ return out_({ok:false,error:String(err&&err.message||err)}); }
}
function out_(o){ return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// ── 시트
function book_(){ const P=PropertiesService.getScriptProperties(); let id=P.getProperty("boardSheet"), ss=null;
  if(id){ try{ ss=SpreadsheetApp.openById(id); }catch(_){ ss=null; } }
  if(!ss){ ss=SpreadsheetApp.create("수신록 게시판"); P.setProperty("boardSheet",ss.getId()); }
  Object.keys(SHEETS_).forEach(n=>{ let sh=ss.getSheetByName(n); if(!sh){ sh=ss.insertSheet(n); sh.appendRow(SHEETS_[n]); sh.setFrozenRows(1); } });
  const d=ss.getSheetByName("Sheet1")||ss.getSheetByName("시트1"); if(d&&ss.getSheets().length>1) ss.deleteSheet(d);
  return ss; }
function rows_(n){ const sh=book_().getSheetByName(n), v=sh.getDataRange().getValues(), H=v.shift(); return v.map((r,i)=>{ const o={_row:i+2}; H.forEach((h,j)=>o[h]=r[j]); return o; }); }
function put_(n,o){ const sh=book_().getSheetByName(n); sh.appendRow(SHEETS_[n].map(h=>o[h]==null?"":o[h])); }
function set_(n,row,o){ const sh=book_().getSheetByName(n); SHEETS_[n].forEach((h,j)=>{ if(h in o) sh.getRange(row,j+1).setValue(o[h]); }); }

// ── 누구인가(구글 이용 열쇠 → 메일)
function who_(tok){ if(!tok) return null; const c=CacheService.getScriptCache(), k="tk:"+sha_(tok).slice(0,24); let id=c.get(k)?JSON.parse(c.get(k)):null;
  if(!id){ const r=UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?access_token="+encodeURIComponent(tok),{muteHttpExceptions:true}); if(r.getResponseCode()!==200) return null;
    const j=JSON.parse(r.getContentText()); if(!j.email||String(j.email_verified)!=="true") return null;
    const email=String(j.email).toLowerCase(); id={uid:sha_(email).slice(0,16),email}; c.put(k,JSON.stringify(id),600); }
  const u=rows_("users").find(x=>x.uid===id.uid); return {uid:id.uid,email:id.email,nick:u?String(u.nick):"",admin:admins_().includes(id.email)}; }
function admins_(){ return String(PropertiesService.getScriptProperties().getProperty("admins")||"susin.masters@gmail.com").toLowerCase().split(/[,\s]+/).filter(Boolean); }
function sha_(s){ return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(s),Utilities.Charset.UTF_8).map(b=>((b+256)%256).toString(16).padStart(2,"0")).join(""); }
function rate_(fn,tok){ const c=CacheService.getScriptCache(), k="rt:"+(tok?sha_(tok).slice(0,16):"anon")+":"+Math.floor(Date.now()/60000), n=+(c.get(k)||0); if(n>(tok?60:200)) return false; c.put(k,String(n+1),120); return true; }
const clean_=(s,n)=>String(s==null?"":s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"").slice(0,n);

// ── 별명 정하기(처음 한 번, 바꾸기도)
function join_(a,me){ const nick=clean_(a.nick,MAX_NICK_).trim(); if(nick.length<2) throw new Error("별명은 두 글자 이상으로 지어 주세요");
  const L=rows_("users"), dup=L.find(x=>String(x.nick)===nick&&x.uid!==me.uid); if(dup) throw new Error("이미 쓰는 별명이에요 — 다른 별명을 골라 주세요");
  const u=L.find(x=>x.uid===me.uid), now=new Date().toISOString(); if(u) set_("users",u._row,{nick}); else put_("users",{uid:me.uid,email:me.email,nick,at:now});
  rows_("posts").filter(p=>p.uid===me.uid).forEach(p=>set_("posts",p._row,{nick})); return {uid:me.uid,nick,admin:me.admin}; }

// ── 글
function list_(a,me){ const kind=a.kind||"", before=a.before||"", lim=Math.min(+a.limit||20,50), mine=!!a.mine;
  let P=rows_("posts").filter(p=>!p.hidden&&(!kind||p.kind===kind)&&(!mine||(me&&p.uid===me.uid)));
  P.sort((x,y)=>String(y.created).localeCompare(String(x.created))); if(before) P=P.filter(p=>String(p.created)<before);
  const page=P.slice(0,lim), R=rows_("reacts"), C=rows_("comments").filter(c=>!c.hidden), RO=roles_();
  return {posts:page.map(p=>({pid:p.pid,nick:p.nick,role:RO[p.uid]||"",kind:p.kind,title:p.title,body:p.body,date:p.date,tag:p.tag,created:p.created,updated:p.updated,mine:!!(me&&p.uid===me.uid),
    re:REACTS_.reduce((o,r)=>(o[r]=R.filter(x=>x.pid===p.pid&&x.r===r).length,o),{}), my:me?R.filter(x=>x.pid===p.pid&&x.uid===me.uid).map(x=>x.r):[], nc:C.filter(c=>c.pid===p.pid).length})),
    more:P.length>lim, me:me?{nick:me.nick,admin:me.admin}:null}; }
function upsert_(a,me){ if(!me.nick) throw new Error("먼저 별명을 정해 주세요");
  const wid=clean_(a.wid,40), body=clean_(a.body,MAX_BODY_), title=clean_(a.title,MAX_TITLE_), now=new Date().toISOString(); if(!wid||!body.trim()) throw new Error("빈 글은 올리지 않아요");
  const o={uid:me.uid,nick:me.nick,wid,kind:clean_(a.kind,20),title,body,date:clean_(a.date,10),tag:clean_(a.tag,60),updated:now};
  const p=rows_("posts").find(x=>x.uid===me.uid&&x.wid===wid); if(p){ set_("posts",p._row,o); return {pid:p.pid}; }
  const pid=Utilities.getUuid().slice(0,12); put_("posts",Object.assign({pid,created:now,hidden:""},o)); return {pid}; }
function remove_(a,me){ const p=rows_("posts").find(x=>x.uid===me.uid&&(x.wid===a.wid||x.pid===a.pid)); if(!p) return {gone:true}; book_().getSheetByName("posts").deleteRow(p._row); return {gone:true}; }
function react_(a,me){ if(!REACTS_.includes(a.r)) throw new Error("모르는 격려");
  const R=rows_("reacts"), x=R.find(q=>q.pid===a.pid&&q.uid===me.uid&&q.r===a.r); if(x){ book_().getSheetByName("reacts").deleteRow(x._row); return {on:false}; }
  put_("reacts",{pid:a.pid,uid:me.uid,r:a.r,at:new Date().toISOString()}); return {on:true}; }
function comments_(a,me){ const RO=roles_(); return rows_("comments").filter(c=>c.pid===a.pid&&!c.hidden).sort((x,y)=>String(x.at).localeCompare(String(y.at))).map(c=>({cid:c.cid,nick:c.nick,role:RO[c.uid]||"",text:c.text,at:c.at,mine:!!(me&&c.uid===me.uid)})); }
function comment_(a,me){ if(!me.nick) throw new Error("먼저 별명을 정해 주세요"); const text=clean_(a.text,MAX_COMMENT_).trim(); if(!text) throw new Error("빈 댓글이에요");
  const cid=Utilities.getUuid().slice(0,12); put_("comments",{cid,pid:clean_(a.pid,20),uid:me.uid,nick:me.nick,text,at:new Date().toISOString(),hidden:""}); return {cid}; }
function uncomment_(a,me){ const c=rows_("comments").find(x=>x.cid===a.cid&&(x.uid===me.uid||me.admin)); if(c) book_().getSheetByName("comments").deleteRow(c._row); return {gone:true}; }
function report_(a,me){ put_("reports",{at:new Date().toISOString(),uid:me.uid,pid:clean_(a.pid,20),cid:clean_(a.cid,20),why:clean_(a.why,300)});
  admins_().forEach(m=>{ try{ MailApp.sendEmail(m,"[수신록 게시판] 신고가 들어왔어요",`글 ${a.pid||""} 댓글 ${a.cid||""}\n까닭: ${clean_(a.why,300)}\n시트: ${book_().getUrl()}`); }catch(_){} }); return {ok:true}; }
function hide_(a,me){ if(!me.admin) throw new Error("관리자만 할 수 있어요"); const p=rows_("posts").find(x=>x.pid===a.pid); if(p) set_("posts",p._row,{hidden:a.on===false?"":"관리자"}); return {ok:true}; }

function roles_(){ const o={}; rows_("users").forEach(u=>{ if(u.role) o[u.uid]=String(u.role); }); return o; }
function setRole_(a,me){ if(!me.admin) throw new Error("관리자만 할 수 있어요"); const u=rows_("users").find(x=>String(x.nick)===String(a.nick)); if(!u) throw new Error("그 별명을 찾지 못했어요"); set_("users",u._row,{role:clean_(a.role,12)}); return {ok:true}; }
// ── 구글 자동 잇기(앱이 한 번 로그인하면 다음부터 다시 누르지 않게): 로그인 코드·다시 받기 열쇠 → 이용 열쇠. 열쇠는 저장하지 않고 바로 돌려줌
//    스크립트 속성 gClientId(앱의 OAuth 클라이언트 ID)·gClientSecret(그 클라이언트의 비밀번호)이 있어야 켜짐
function gTok_(o){ o=o||{}; const P=PropertiesService.getScriptProperties(), id=P.getProperty("gClientId"), sec=P.getProperty("gClientSecret");
  if(o.op==="ready") return {ready:!!(id&&sec)}; if(!id||!sec) throw new Error("구글 자동 잇기가 아직 준비되지 않았어요");
  let payload; if(o.op==="code"){ const code=String(o.code||""); if(!/^[\w\/.\-]{10,400}$/.test(code)) throw new Error("구글 로그인 코드 모양이 아닙니다"); payload={code,client_id:id,client_secret:sec,redirect_uri:"postmessage",grant_type:"authorization_code"}; }
  else if(o.op==="refresh"){ const rt=String(o.rt||""); if(!/^[\w\/.\-]{10,600}$/.test(rt)) throw new Error("다시 받기 열쇠 모양이 아닙니다"); payload={refresh_token:rt,client_id:id,client_secret:sec,grant_type:"refresh_token"}; }
  else throw new Error("없는 요청입니다");
  const r=UrlFetchApp.fetch("https://oauth2.googleapis.com/token",{method:"post",payload,muteHttpExceptions:true}); let j={}; try{ j=JSON.parse(r.getContentText()||"{}"); }catch(_){}
  if(r.getResponseCode()!==200||!j.access_token) throw new Error(j.error==="invalid_grant"?"구글 잇기가 끝났어요 (invalid_grant) — 「구글 드라이브에 잇기」를 한 번 눌러 주세요":"구글 열쇠를 받지 못했어요 ("+(j.error||r.getResponseCode())+")");
  return {access_token:j.access_token,expires_in:j.expires_in||3600,refresh_token:j.refresh_token||"",scope:j.scope||""}; }

/* 처음 한 번 편집기에서 실행: 시트를 만들고 권한(시트·외부 요청·메일)을 허락받음 */
function setup(){ book_(); Logger.log(book_().getUrl()); }
