-- 수신록 「함께」 게시판 — Cloudflare D1 표(2026-12-07, 구글 시트에서 옮김). 시트의 칸 이름을 그대로 씀
CREATE TABLE IF NOT EXISTS posts (pid TEXT PRIMARY KEY, uid TEXT NOT NULL, nick TEXT DEFAULT '', wid TEXT DEFAULT '', kind TEXT DEFAULT '', title TEXT DEFAULT '', body TEXT DEFAULT '', date TEXT DEFAULT '', tag TEXT DEFAULT '', created TEXT DEFAULT '', updated TEXT DEFAULT '', hidden TEXT DEFAULT '', img TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS posts_uid_wid ON posts(uid, wid);
CREATE INDEX IF NOT EXISTS posts_kind_created ON posts(kind, created);
CREATE INDEX IF NOT EXISTS posts_created ON posts(created);
CREATE TABLE IF NOT EXISTS reacts (pid TEXT NOT NULL, uid TEXT NOT NULL, r TEXT NOT NULL, at TEXT DEFAULT '', PRIMARY KEY (pid, uid, r));
CREATE INDEX IF NOT EXISTS reacts_uid ON reacts(uid);
CREATE TABLE IF NOT EXISTS comments (cid TEXT PRIMARY KEY, pid TEXT NOT NULL, uid TEXT NOT NULL, nick TEXT DEFAULT '', text TEXT DEFAULT '', at TEXT DEFAULT '', hidden TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS comments_pid ON comments(pid, at);
CREATE INDEX IF NOT EXISTS comments_uid ON comments(uid, at);
CREATE TABLE IF NOT EXISTS users (uid TEXT PRIMARY KEY, email TEXT DEFAULT '', nick TEXT DEFAULT '', at TEXT DEFAULT '', role TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT DEFAULT '', uid TEXT DEFAULT '', pid TEXT DEFAULT '', cid TEXT DEFAULT '', why TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS reports_uid ON reports(uid, at);
CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT DEFAULT '');
-- 강의록(수신제도후학회 노트, 2026-12-07): 권한이 있는 회원만 읽음(아래 uroles·lecgrant). body = 안전한 HTML 조각(앱이 허용 태그만 남겨 보임)
CREATE TABLE IF NOT EXISTS lectures (id TEXT PRIMARY KEY, grp TEXT DEFAULT '', ord INTEGER DEFAULT 0, title TEXT DEFAULT '', sub TEXT DEFAULT '', kind TEXT DEFAULT '', date TEXT DEFAULT '', icon TEXT DEFAULT '', body TEXT DEFAULT '', updated TEXT DEFAULT '', hidden TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS lectures_grp ON lectures(grp, ord);
CREATE TABLE IF NOT EXISTS lecimgs (lid TEXT NOT NULL, n INTEGER NOT NULL, mime TEXT DEFAULT 'image/png', data TEXT DEFAULT '', PRIMARY KEY (lid, n));
-- 배경 음악(2026-12-08): 소리 파일을 512KB 조각으로. 크기·판은 kv 'bgm' = {size,chunk,mime,v,n}
CREATE TABLE IF NOT EXISTS bgm (n INTEGER PRIMARY KEY, data BLOB);
-- 하루 세 번 알림(2026-12-08): 기기마다 구독 하나. m·n·e = 아침·낮·밤에 받을 시(서울 시각 0~23, 끔 = -1)
CREATE TABLE IF NOT EXISTS push (ep TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, m INTEGER DEFAULT -1, n INTEGER DEFAULT -1, e INTEGER DEFAULT -1, at TEXT DEFAULT '', fail INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS push_m ON push(m);
CREATE INDEX IF NOT EXISTS push_n ON push(n);
CREATE INDEX IF NOT EXISTS push_e ON push(e);
-- 관리자 스튜디오(2026-12-08 팀장님 「어떤 구글 계정이 몇 번 들어왔는지·날짜별로, 누가 잘 쓰는지」): 계정(구글 연결이 없으면 기기)마다 하루 한 줄
-- uid = 게시판과 같은 메일 지문(구글) 또는 'd-기기번호'. f = {기능:횟수}, h = {시:열기 횟수}. 글 내용은 받지 않음
CREATE TABLE IF NOT EXISTS uact (uid TEXT NOT NULL, day TEXT NOT NULL, opens INTEGER DEFAULT 0, secs INTEGER DEFAULT 0, f TEXT DEFAULT '{}', h TEXT DEFAULT '{}', last TEXT DEFAULT '', PRIMARY KEY (uid, day));
CREATE INDEX IF NOT EXISTS uact_day ON uact(day);
CREATE TABLE IF NOT EXISTS uacc (uid TEXT PRIMARY KEY, email TEXT DEFAULT '', first TEXT DEFAULT '', last TEXT DEFAULT '', devs TEXT DEFAULT '{}', ver TEXT DEFAULT '', mode TEXT DEFAULT '');
-- 등급·권한(2026-12-10 관장님): 해마다의 등급(대사범·정예원우·초청원우) · 참석한 모임의 강의록 권한(k = 모임 날짜) · 책 수록 동의(y·n). 일꾼 ensure()도 같은 표를 만듦
CREATE TABLE IF NOT EXISTS uroles (uid TEXT NOT NULL, y INTEGER NOT NULL, role TEXT DEFAULT '', PRIMARY KEY (uid, y));
CREATE TABLE IF NOT EXISTS lecgrant (uid TEXT NOT NULL, k TEXT NOT NULL, at TEXT DEFAULT '', PRIMARY KEY (uid, k));
CREATE TABLE IF NOT EXISTS agree (uid TEXT PRIMARY KEY, book TEXT DEFAULT '', at TEXT DEFAULT '');
-- 매거진 「월간 수신」(2027-01-02): 달마다 한 줄. head = 표지·제목(목록용 JSON), body = 글 전부(JSON). 강의록 자격이 있는 회원만 읽음. 원고는 비공개 저장소 수신록매거진/
CREATE TABLE IF NOT EXISTS mags (m TEXT PRIMARY KEY, at TEXT DEFAULT '', head TEXT DEFAULT '', body TEXT DEFAULT '', hidden TEXT DEFAULT '');
-- 매거진 그림(직접 만든 것만, 2027-01-02): k = 그림 내용에서 낸 32자, data = base64
CREATE TABLE IF NOT EXISTS magimgs (k TEXT PRIMARY KEY, mime TEXT DEFAULT 'image/webp', data TEXT DEFAULT '');
