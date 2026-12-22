-- CHUYỂN DỮ LIỆU từ một CSDL cũ (cùng máy chủ SQL) sang kkdk vừa tạo bằng 01_tao_csdl.sql.
-- Chạy TRƯỚC khi bật web lần đầu trên kkdk. Lỗi giữa chừng thì không có gì được ghi.
-- Không chuyển phiên đăng nhập: mọi người đăng nhập lại, mật khẩu giữ nguyên.
-- Sau đó chép thêm thư mục dữ liệu KKDK_DATA (maps, avatars), xem README.md.
SET XACT_ABORT ON;
SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO
USE [kkdk];
GO
DECLARE @Nguon sysname = N'kkdk_test';  -- SỬA: tên CSDL đang chứa dữ liệu

IF DB_ID(@Nguon) IS NULL OR DB_ID(@Nguon) = DB_ID() THROW 50001, N'CSDL nguồn không đúng.', 1;

-- Thứ tự theo khoá ngoại: bảng được tham chiếu chép trước.
DECLARE @bang TABLE (thu int PRIMARY KEY, ten sysname);
INSERT @bang VALUES (1, N'users'), (2, N'settings'), (3, N'gtp_sheets'), (4, N'gtp_thua'), (5, N'parcels'),
                    (6, N'parcel_history'), (7, N'parcel_changes'), (8, N'map_files'), (9, N'audit'),
                    (10, N'survey_points'), (11, N'map_drawings');

IF EXISTS (SELECT 1 FROM sys.partitions p JOIN @bang b ON p.object_id = OBJECT_ID(N'dbo.' + b.ten)
           WHERE p.index_id IN (0, 1) AND p.rows > 0)
    THROW 50002, N'CSDL kkdk đã có dữ liệu. Chỉ chuyển vào CSDL mới tạo, chưa bật web lần nào.', 1;

DECLARE @ten sysname, @cot nvarchar(max), @sql nvarchar(max), @i int = 1;
BEGIN TRANSACTION;
WHILE @i <= (SELECT MAX(thu) FROM @bang)
BEGIN
    SELECT @ten = ten FROM @bang WHERE thu = @i;
    SELECT @cot = STRING_AGG(CAST(QUOTENAME(name) AS nvarchar(max)), N',')
    FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.' + @ten);
    SET @sql = N'INSERT INTO dbo.' + @ten + N' (' + @cot + N') SELECT ' + @cot
             + N' FROM ' + QUOTENAME(@Nguon) + N'.dbo.' + @ten + N';';
    IF OBJECTPROPERTY(OBJECT_ID(N'dbo.' + @ten), 'TableHasIdentity') = 1  -- giữ nguyên id cũ
        SET @sql = N'SET IDENTITY_INSERT dbo.' + @ten + N' ON; ' + @sql + N' SET IDENTITY_INSERT dbo.' + @ten + N' OFF;';
    EXEC (@sql);
    SET @i += 1;
END;
COMMIT TRANSACTION;

-- Đối chiếu số dòng nguồn và đích.
SET @sql = N'';
SELECT @sql += CASE WHEN @sql = N'' THEN N'' ELSE N' UNION ALL ' END
    + N'SELECT ''' + ten + N''' AS bang, (SELECT COUNT(*) FROM ' + QUOTENAME(@Nguon) + N'.dbo.' + ten
    + N') AS nguon, (SELECT COUNT(*) FROM dbo.' + ten + N') AS dich'
FROM @bang ORDER BY thu;
EXEC (@sql);
GO
