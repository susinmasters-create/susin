// med/YYYY-MM.json → 노션 하위 페이지 글(노션 마크다운). 쓰는 법: node 도구/노션변환.js 2027-02 > 결과.md
const fs=require("fs"), path=require("path"); const ym=process.argv[2];
const L=JSON.parse(fs.readFileSync(path.join(__dirname,"..","med",ym+".json"),"utf8")), V=JSON.parse(fs.readFileSync(path.join(__dirname,"..","virtue-months.json"),"utf8"))[ym];
const esc=s=>String(s||"").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const W="일월화수목금토", img=f=>`https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(f)}?width=480`;
let o=`<callout icon="🎋" color="green_bg">\n<b>${+ym.slice(5)}월의 인성 · ${esc(V.v)}</b> — ${esc(V.id)} ${esc(V.hj)}\n\n${esc(V.mean)} (${V.track==="극기"?"극기(克己)의 해 — 나의 가치":"홍익(弘益)의 해 — 우리·모두의 가치"})\n</callout>\n\n<table-of-contents />\n`;
for(const e of L){ const d=new Date(e.d+"T12:00");
  o+=`\n## ${d.getMonth()+1}월 ${d.getDate()}일 (${W[d.getDay()]}) · ${esc(e.who)}\n\n`;
  if(e.img) o+=`![${esc(e.imgCap||e.who)}](${img(e.img)})\n\n`;
  o+=`<quote>\n<b>${esc(e.q)}</b>${e.o?`\\\n<i>${esc(e.o)}</i>`:""}\n</quote>\n\n`;
  o+=`— ${esc(e.who)}${e.whoInfo?` (${esc(e.whoInfo)})`:""}${e.src?` · ${esc(e.src)}`:""}\n\n`;
  if(e.story) o+=`${esc(e.story)}\n\n`;
  if(e.link) o+=`<span color="gray">${esc(e.link)}</span>\n\n`;
  if((e.ask||[]).length) o+=`**오늘의 묵상**\n\n${e.ask.map(a=>`- ${esc(a)}`).join("\n")}\n\n`;
  if(e.act) o+=`**오늘 도장에서** ${esc(e.act)}\n\n`;
  if((e.ref||[]).length) o+=`<span color="gray">출처 확인: ${e.ref.map((r,i)=>`[${i+1}](${r})`).join(" · ")}</span>\n`;
}
process.stdout.write(o);
