-- TẠO CƠ SỞ DỮ LIỆU KKDK (Kê khai đăng ký đất đai) cho SQL Server 2017 trở lên, kể cả Express.
-- Chạy bằng tài khoản quản trị SQL Server, trong SSMS hoặc: sqlcmd -S .\SQLEXPRESS -E -C -b -i 01_tao_csdl.sql
-- Tắt web trước khi chạy. Chạy lại nhiều lần được, không xoá dữ liệu.
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO
-- Backend chỉ nhận tên kkdk, kkdk_test hoặc kkdk_dev.
IF DB_ID(N'kkdk') IS NULL CREATE DATABASE [kkdk] COLLATE Vietnamese_100_CI_AS;
GO
ALTER DATABASE [kkdk] SET AUTO_CLOSE OFF;          -- Express hay bật, làm yêu cầu đầu tiên bị chậm
ALTER DATABASE [kkdk] SET AUTO_SHRINK OFF;
ALTER DATABASE [kkdk] SET PAGE_VERIFY CHECKSUM;    -- phát hiện trang dữ liệu hỏng
ALTER DATABASE [kkdk] SET RECOVERY SIMPLE;         -- sao lưu đầy đủ hằng ngày, log không phình
-- Người đọc (bảng duyệt, bản đồ) không còn chặn người đang lưu.
IF (SELECT is_read_committed_snapshot_on FROM sys.databases WHERE name = N'kkdk') = 0
    ALTER DATABASE [kkdk] SET READ_COMMITTED_SNAPSHOT ON WITH ROLLBACK IMMEDIATE;
GO
USE [kkdk];
GO
-- ===== Bảng (giống hệt schema.sql của backend) =====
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
GO
-- ===== Ràng buộc: chặn dữ liệu sai khi nhập tay hoặc chuyển từ nơi khác vào =====
IF OBJECT_ID('dbo.CK_parcels_status') IS NULL
    ALTER TABLE dbo.parcels ADD CONSTRAINT CK_parcels_status CHECK (status IN (N'chua', N'da', N'duyet', N'tuchoi'));
IF OBJECT_ID('dbo.CK_parcels_removed') IS NULL
    ALTER TABLE dbo.parcels ADD CONSTRAINT CK_parcels_removed CHECK (removed IN (0, 1, 2));
IF OBJECT_ID('dbo.CK_parcels_reg_type') IS NULL
    ALTER TABLE dbo.parcels ADD CONSTRAINT CK_parcels_reg_type CHECK (reg_type IN (N'', N'moi', N'doi'));
IF OBJECT_ID('dbo.CK_parcels_source') IS NULL
    ALTER TABLE dbo.parcels ADD CONSTRAINT CK_parcels_source CHECK (source IN (N'', N'nhan', N'sua'));
IF OBJECT_ID('dbo.CK_parcels_area') IS NULL
    ALTER TABLE dbo.parcels ADD CONSTRAINT CK_parcels_area CHECK (area IS NULL OR area >= 0);
IF OBJECT_ID('dbo.CK_users_active') IS NULL
    ALTER TABLE dbo.users ADD CONSTRAINT CK_users_active CHECK (active IN (0, 1));
IF OBJECT_ID('dbo.CK_map_files_deleted') IS NULL
    ALTER TABLE dbo.map_files ADD CONSTRAINT CK_map_files_deleted CHECK (deleted IN (0, 1));
IF OBJECT_ID('dbo.CK_parcel_changes_hidden') IS NULL
    ALTER TABLE dbo.parcel_changes ADD CONSTRAINT CK_parcel_changes_hidden CHECK (hidden IN (0, 1));
GO
-- ===== Chỉ mục thêm cho các truy vấn web dùng thường xuyên =====
-- Hàng chờ duyệt, duyệt tất cả, đếm theo trạng thái.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.parcels') AND name = 'IX_parcels_status')
    CREATE INDEX IX_parcels_status ON dbo.parcels(sheet, status) INCLUDE (removed, declared_by, parcel_no, version);
-- Tổng hợp theo người kê khai.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.parcels') AND name = 'IX_parcels_declared')
    CREATE INDEX IX_parcels_declared ON dbo.parcels(declared_by, sheet) INCLUDE (status, removed);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.parcel_history') AND name = 'IX_parcel_history_user')
    CREATE INDEX IX_parcel_history_user ON dbo.parcel_history(user_id, kind) INCLUDE (parcel_id, at);
-- Lấy bản đồ mới nhất của một tờ.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.map_files') AND name = 'IX_map_files_sheet')
    CREATE INDEX IX_map_files_sheet ON dbo.map_files(sheet, deleted, id);
-- Đăng xuất mọi thiết bị khi đổi mật khẩu, khoá tài khoản.
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.sessions') AND name = 'IX_sessions_user')
    CREATE INDEX IX_sessions_user ON dbo.sessions(user_id);
GO
-- ===== Bảng xem cho người quản trị mở trong SSMS (web không dùng) =====
CREATE OR ALTER VIEW dbo.v_thua AS
SELECT p.sheet AS ma_to, p.parcel_no AS so_thua, p.owner_name AS chu_su_dung, p.owner_id AS so_dinh_danh,
       p.phone AS dien_thoai, p.land_use AS loai_dat, p.area AS dien_tich, p.owner_address AS dia_chi,
       p.reg_type AS loai_cap, p.status AS trang_thai, p.review_note AS ly_do_tra_lai,
       k.display_name AS nguoi_ke_khai,
       CASE WHEN p.status IN (N'duyet', N'tuchoi') THEN d.display_name END AS nguoi_duyet,
       DATEADD(SECOND, CAST(p.updated_at / 1000 AS int), CAST('1970-01-01T07:00:00' AS datetime2(0))) AS sua_luc_gio_vn
FROM dbo.parcels p
LEFT JOIN dbo.users k ON k.id = p.declared_by
LEFT JOIN dbo.users d ON d.id = p.reviewed_by
WHERE p.removed = 0;
GO
CREATE OR ALTER VIEW dbo.v_tien_do AS
SELECT sheet AS ma_to, COUNT(*) AS tong_thua,
       SUM(CASE WHEN status = N'chua' THEN 1 ELSE 0 END) AS chua_ke_khai,
       SUM(CASE WHEN status = N'da' THEN 1 ELSE 0 END) AS cho_duyet,
       SUM(CASE WHEN status = N'duyet' THEN 1 ELSE 0 END) AS da_duyet,
       SUM(CASE WHEN status = N'tuchoi' THEN 1 ELSE 0 END) AS tra_lai
FROM dbo.parcels
WHERE removed = 0
GROUP BY sheet;
GO
PRINT N'Đã tạo xong cơ sở dữ liệu.';
GO
