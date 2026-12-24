IF OBJECT_ID('dbo.settings','U') IS NULL
CREATE TABLE dbo.settings ([key] nvarchar(64) COLLATE Latin1_General_100_BIN2 PRIMARY KEY, value nvarchar(max) NOT NULL);
IF OBJECT_ID('dbo.users','U') IS NULL
CREATE TABLE dbo.users (
 id int IDENTITY PRIMARY KEY, username nvarchar(64) COLLATE Latin1_General_100_BIN2 NOT NULL UNIQUE,
 display_name nvarchar(100) NOT NULL, role nvarchar(10) COLLATE Latin1_General_100_BIN2 NOT NULL CHECK(role IN ('admin','nhap','kiem')),
 pass_hash nvarchar(100) NOT NULL, active int NOT NULL DEFAULT 1, failed_count int NOT NULL DEFAULT 0,
 locked_until bigint NOT NULL DEFAULT 0, last_login bigint NULL, created_at bigint NOT NULL);
IF OBJECT_ID('dbo.sessions','U') IS NULL
CREATE TABLE dbo.sessions (
 token_hash nvarchar(64) COLLATE Latin1_General_100_BIN2 PRIMARY KEY, user_id int NOT NULL REFERENCES dbo.users(id) ON DELETE CASCADE, expires_at bigint NOT NULL);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.sessions') AND name='IX_sessions_expires_at')
CREATE INDEX IX_sessions_expires_at ON dbo.sessions(expires_at);
IF OBJECT_ID('dbo.parcels','U') IS NULL
CREATE TABLE dbo.parcels (
 id int IDENTITY PRIMARY KEY, sheet nvarchar(40) COLLATE Latin1_General_100_BIN2 NOT NULL,
 parcel_no nvarchar(6) COLLATE Latin1_General_100_BIN2 NOT NULL, owner_name nvarchar(500) NOT NULL DEFAULT '',
 owner_id nvarchar(20) NOT NULL DEFAULT '', owner_address nvarchar(500) NOT NULL DEFAULT '',
 land_use nvarchar(60) COLLATE Latin1_General_100_BIN2 NOT NULL DEFAULT '', area float NULL,
 source nvarchar(10) NOT NULL DEFAULT '', updated_by int NULL REFERENCES dbo.users(id), updated_at bigint NULL,
 UNIQUE(sheet,parcel_no));
IF OBJECT_ID('dbo.parcel_history','U') IS NULL
CREATE TABLE dbo.parcel_history (
 id int IDENTITY PRIMARY KEY, parcel_id int NOT NULL REFERENCES dbo.parcels(id) ON DELETE CASCADE,
 field nvarchar(32) NOT NULL, old_value nvarchar(max) NULL, new_value nvarchar(max) NULL,
 user_id int NOT NULL REFERENCES dbo.users(id), at bigint NOT NULL);
IF OBJECT_ID('dbo.audit','U') IS NULL
CREATE TABLE dbo.audit (
 id int IDENTITY PRIMARY KEY, at bigint NOT NULL, user_id int NULL, action nvarchar(64) NOT NULL, detail nvarchar(500) NULL);
IF OBJECT_ID('dbo.gtp_sheets','U') IS NULL
CREATE TABLE dbo.gtp_sheets (
 id int IDENTITY PRIMARY KEY, sheet nvarchar(40) COLLATE Latin1_General_100_BIN2 NOT NULL UNIQUE,
 ma_xa nvarchar(20) NOT NULL, to_ban_do nvarchar(10) NOT NULL, ten_xa nvarchar(100) NOT NULL DEFAULT '',
 thua_count int NOT NULL, imported_by int NULL REFERENCES dbo.users(id), imported_at bigint NOT NULL);
IF OBJECT_ID('dbo.gtp_thua','U') IS NULL
CREATE TABLE dbo.gtp_thua (
 id int IDENTITY PRIMARY KEY, sheet_id int NOT NULL REFERENCES dbo.gtp_sheets(id) ON DELETE CASCADE,
 thua_dat_id nvarchar(20) COLLATE Latin1_General_100_BIN2 NOT NULL, so_thua nvarchar(10) NOT NULL,
 dien_tich float NOT NULL, dia_chi nvarchar(300) NOT NULL DEFAULT '', owners nvarchar(max) NOT NULL DEFAULT '[]',
 ring_elems nvarchar(max) NOT NULL DEFAULT '[]', label_ids nvarchar(max) NOT NULL DEFAULT '{}',
 UNIQUE(sheet_id,thua_dat_id));
IF COL_LENGTH('dbo.parcels','phone') IS NULL ALTER TABLE dbo.parcels ADD phone nvarchar(20) NOT NULL DEFAULT '';
IF COL_LENGTH('dbo.parcels','reg_type') IS NULL ALTER TABLE dbo.parcels ADD reg_type nvarchar(5) NOT NULL DEFAULT '';
IF COL_LENGTH('dbo.parcels','declared_by') IS NULL ALTER TABLE dbo.parcels ADD declared_by int NULL REFERENCES dbo.users(id);
IF COL_LENGTH('dbo.parcels','version') IS NULL ALTER TABLE dbo.parcels ADD version int NOT NULL DEFAULT 0;
IF OBJECT_ID('dbo.map_files','U') IS NULL
CREATE TABLE dbo.map_files (
 id int IDENTITY PRIMARY KEY, sheet nvarchar(40) COLLATE Latin1_General_100_BIN2 NOT NULL,
 ma_xa nvarchar(20) NOT NULL, label_level int NOT NULL,
 dgn_name nvarchar(260) NOT NULL, gtp_name nvarchar(260) NOT NULL DEFAULT '',
 dgn_file nvarchar(80) NOT NULL, gtp_file nvarchar(80) NOT NULL DEFAULT '', sha256 nvarchar(64) NOT NULL,
 uploaded_by int NOT NULL REFERENCES dbo.users(id), uploaded_at bigint NOT NULL);
IF COL_LENGTH('dbo.map_files','ten_xa') IS NULL ALTER TABLE dbo.map_files ADD ten_xa nvarchar(100) NOT NULL DEFAULT '';
IF COL_LENGTH('dbo.map_files','tinh') IS NULL ALTER TABLE dbo.map_files ADD tinh nvarchar(100) NOT NULL DEFAULT '';
IF COL_LENGTH('dbo.map_files','deleted') IS NULL ALTER TABLE dbo.map_files ADD deleted int NOT NULL DEFAULT 0;
IF COL_LENGTH('dbo.parcel_history','kind') IS NULL ALTER TABLE dbo.parcel_history ADD kind nvarchar(5) NOT NULL DEFAULT 'sua';
IF COL_LENGTH('dbo.parcels','removed') IS NULL ALTER TABLE dbo.parcels ADD removed int NOT NULL DEFAULT 0;
IF OBJECT_ID('dbo.parcel_changes','U') IS NULL
CREATE TABLE dbo.parcel_changes (
 id int IDENTITY PRIMARY KEY, sheet nvarchar(40) COLLATE Latin1_General_100_BIN2 NOT NULL,
 kind nvarchar(4) NOT NULL CHECK(kind IN ('tach','gop')),
 status nvarchar(5) NOT NULL CHECK(status IN ('cho','duyet','huy')),
 map_sha nvarchar(64) NOT NULL, data nvarchar(max) NOT NULL CHECK(ISJSON(data)=1),
 created_by int NOT NULL REFERENCES dbo.users(id), created_at bigint NOT NULL,
 reviewed_by int NULL REFERENCES dbo.users(id), reviewed_at bigint NULL);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.parcel_changes') AND name='IX_parcel_changes_sheet')
CREATE INDEX IX_parcel_changes_sheet ON dbo.parcel_changes(sheet,id);
-- Xoá khỏi bảng lịch sử = ẩn; dòng vẫn giữ để số thửa đã huỷ còn dùng lại đúng.
IF COL_LENGTH('dbo.parcel_changes','hidden') IS NULL ALTER TABLE dbo.parcel_changes ADD hidden int NOT NULL DEFAULT 0;

-- Trạng thái duyệt: chua (chưa kê khai), da (chờ duyệt), duyet (đã duyệt), tuchoi (trả lại).
IF COL_LENGTH('dbo.parcels','status') IS NULL
BEGIN
 ALTER TABLE dbo.parcels ADD status nvarchar(6) NOT NULL DEFAULT 'chua';
 ALTER TABLE dbo.parcels ADD review_note nvarchar(200) NOT NULL DEFAULT '';
 ALTER TABLE dbo.parcels ADD reviewed_by int NULL REFERENCES dbo.users(id);
 ALTER TABLE dbo.parcels ADD reviewed_at bigint NULL;
 -- Thửa đã có người kê khai từ trước chuyển sang chờ duyệt.
 EXEC('UPDATE dbo.parcels SET status=''da'' WHERE declared_by IS NOT NULL');
END
-- published: bản mọi người đang thấy trong lúc thửa có kê khai chưa duyệt. NULL = bản hiện tại là bản công bố.
IF COL_LENGTH('dbo.parcels','published') IS NULL ALTER TABLE dbo.parcels ADD published nvarchar(max) NULL;
-- Hòm thư: báo khi có người sửa lên phần người khác đã kê khai.
IF OBJECT_ID('dbo.notifications','U') IS NULL
CREATE TABLE dbo.notifications (
 id int IDENTITY PRIMARY KEY, user_id int NOT NULL REFERENCES dbo.users(id) ON DELETE CASCADE,
 sheet nvarchar(40) NOT NULL, parcel_no nvarchar(6) NOT NULL, message nvarchar(500) NOT NULL,
 created_at bigint NOT NULL, read_at bigint NULL);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.notifications') AND name='IX_notifications_user')
CREATE INDEX IX_notifications_user ON dbo.notifications(user_id,id);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.audit') AND name='IX_audit_user')
CREATE INDEX IX_audit_user ON dbo.audit(user_id,id);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.parcel_history') AND name='IX_parcel_history_parcel')
CREATE INDEX IX_parcel_history_parcel ON dbo.parcel_history(parcel_id,id);
-- Điểm mia đi đo về: mỗi file một dòng, data là mảng điểm JSON. hidden=1 là đã gỡ.
IF OBJECT_ID('dbo.survey_points','U') IS NULL
CREATE TABLE dbo.survey_points (
 id int IDENTITY PRIMARY KEY, sheet nvarchar(40) COLLATE Latin1_General_100_BIN2 NOT NULL,
 name nvarchar(260) NOT NULL, point_count int NOT NULL, data nvarchar(max) NOT NULL CHECK(ISJSON(data)=1),
 created_by int NOT NULL REFERENCES dbo.users(id), created_at bigint NOT NULL, hidden int NOT NULL DEFAULT 0);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.survey_points') AND name='IX_survey_points_sheet')
CREATE INDEX IX_survey_points_sheet ON dbo.survey_points(sheet,id);
-- Nét vẽ nối trên web: thua (thửa mới) hoặc net (đường). data là mảng [Đông, Bắc] tính bằng mét.
IF OBJECT_ID('dbo.map_drawings','U') IS NULL
CREATE TABLE dbo.map_drawings (
 id int IDENTITY PRIMARY KEY, sheet nvarchar(40) COLLATE Latin1_General_100_BIN2 NOT NULL,
 kind nvarchar(4) NOT NULL CHECK(kind IN ('thua','net')),
 status nvarchar(5) NOT NULL CHECK(status IN ('cho','duyet','huy')),
 parcel_no nvarchar(6) COLLATE Latin1_General_100_BIN2 NOT NULL DEFAULT '',
 land_use nvarchar(60) COLLATE Latin1_General_100_BIN2 NOT NULL DEFAULT '', note nvarchar(200) NOT NULL DEFAULT '',
 area float NULL, data nvarchar(max) NOT NULL CHECK(ISJSON(data)=1),
 created_by int NOT NULL REFERENCES dbo.users(id), created_at bigint NOT NULL,
 reviewed_by int NULL REFERENCES dbo.users(id), reviewed_at bigint NULL, hidden int NOT NULL DEFAULT 0);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.map_drawings') AND name='IX_map_drawings_sheet')
CREATE INDEX IX_map_drawings_sheet ON dbo.map_drawings(sheet,id);
-- Trò chuyện. friendships: mỗi cặp một dòng, user_a < user_b; status cho (đang chờ) hoặc ban (đã là bạn).
IF OBJECT_ID('dbo.friendships','U') IS NULL
CREATE TABLE dbo.friendships (
 user_a int NOT NULL REFERENCES dbo.users(id), user_b int NOT NULL REFERENCES dbo.users(id),
 requested_by int NOT NULL REFERENCES dbo.users(id), status nvarchar(3) NOT NULL CHECK(status IN ('cho','ban')),
 created_at bigint NOT NULL, PRIMARY KEY(user_a,user_b), CHECK(user_a<user_b));
-- Phòng rieng (hai người, pair_key là "a-b") hoặc nhom (có tên và trưởng nhóm).
IF OBJECT_ID('dbo.chat_rooms','U') IS NULL
CREATE TABLE dbo.chat_rooms (
 id int IDENTITY PRIMARY KEY, kind nvarchar(5) NOT NULL CHECK(kind IN ('rieng','nhom')),
 name nvarchar(100) NOT NULL DEFAULT '', pair_key varchar(24) NULL,
 owner_id int NULL REFERENCES dbo.users(id), created_at bigint NOT NULL);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.chat_rooms') AND name='UX_chat_rooms_pair')
CREATE UNIQUE INDEX UX_chat_rooms_pair ON dbo.chat_rooms(pair_key) WHERE pair_key IS NOT NULL;
-- from_id: người vào nhóm sau chỉ thấy tin sau tin này. last_read: đã đọc tới tin này.
IF OBJECT_ID('dbo.chat_members','U') IS NULL
CREATE TABLE dbo.chat_members (
 room_id int NOT NULL REFERENCES dbo.chat_rooms(id), user_id int NOT NULL REFERENCES dbo.users(id),
 joined_at bigint NOT NULL, from_id int NOT NULL DEFAULT 0, last_read int NOT NULL DEFAULT 0, PRIMARY KEY(room_id,user_id));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.chat_members') AND name='IX_chat_members_user')
CREATE INDEX IX_chat_members_user ON dbo.chat_members(user_id,room_id);
IF OBJECT_ID('dbo.chat_messages','U') IS NULL
CREATE TABLE dbo.chat_messages (
 id int IDENTITY PRIMARY KEY, room_id int NOT NULL REFERENCES dbo.chat_rooms(id), user_id int NOT NULL REFERENCES dbo.users(id),
 kind nvarchar(3) NOT NULL CHECK(kind IN ('tin','he')), body nvarchar(2000) NOT NULL,
 created_at bigint NOT NULL, recalled int NOT NULL DEFAULT 0);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.chat_messages') AND name='IX_chat_messages_room')
CREATE INDEX IX_chat_messages_room ON dbo.chat_messages(room_id,id);
-- Nối vẽ bản đồ: mỗi bộ CSV + HTML đi đo về là một bản đo. drawing là mảng nét, chữ, nhãn, toạ độ [Đông, Bắc] tính bằng mét.
IF OBJECT_ID('dbo.field_jobs','U') IS NULL
CREATE TABLE dbo.field_jobs (
 id int IDENTITY PRIMARY KEY, user_id int NOT NULL REFERENCES dbo.users(id),
 tinh nvarchar(100) COLLATE Latin1_General_100_BIN2 NOT NULL, xa nvarchar(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
 day nvarchar(8) NOT NULL, seq int NOT NULL, serial nvarchar(30) NOT NULL,
 csv_file nvarchar(80) NOT NULL, html_file nvarchar(80) NOT NULL, bytes bigint NOT NULL,
 drawing nvarchar(max) NOT NULL DEFAULT '[]' CHECK(ISJSON(drawing)=1), version int NOT NULL DEFAULT 0,
 parcel_count int NOT NULL DEFAULT 0, area float NOT NULL DEFAULT 0,
 created_at bigint NOT NULL, updated_at bigint NOT NULL, deleted int NOT NULL DEFAULT 0, UNIQUE(user_id,day,seq));
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.field_jobs') AND name='IX_field_jobs_commune')
CREATE INDEX IX_field_jobs_commune ON dbo.field_jobs(tinh,xa,deleted) INCLUDE(bytes);
-- Xã nào do đội trưởng nào quản lý.
IF OBJECT_ID('dbo.field_leaders','U') IS NULL
CREATE TABLE dbo.field_leaders (
 user_id int NOT NULL REFERENCES dbo.users(id), tinh nvarchar(100) COLLATE Latin1_General_100_BIN2 NOT NULL,
 xa nvarchar(100) COLLATE Latin1_General_100_BIN2 NOT NULL, PRIMARY KEY(user_id,tinh,xa));
