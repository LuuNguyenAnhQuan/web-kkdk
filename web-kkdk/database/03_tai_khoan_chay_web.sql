-- TÀI KHOẢN SQL CHO BACKEND (không bắt buộc, nên dùng khi chạy thật).
-- Cho tài khoản Windows chạy backend quyền đọc và ghi, không có quyền xoá bảng hay đổi cấu trúc.
-- Chạy bằng tài khoản quản trị, sau 01_tao_csdl.sql.
-- Khi cập nhật phiên bản có thêm cột mới: chạy lại 01_tao_csdl.sql bằng tài khoản quản trị.
USE [kkdk];
GO
DECLARE @TaiKhoan sysname = N'TENMAY\kkdkweb';  -- SỬA: tài khoản Windows đã có sẵn trên máy chủ

IF @TaiKhoan LIKE N'TENMAY\%' THROW 50001, N'Sửa @TaiKhoan trước khi chạy.', 1;
DECLARE @q nvarchar(300) = QUOTENAME(@TaiKhoan);
IF SUSER_ID(@TaiKhoan) IS NULL EXEC (N'CREATE LOGIN ' + @q + N' FROM WINDOWS');
IF USER_ID(@TaiKhoan) IS NULL EXEC (N'CREATE USER ' + @q + N' FOR LOGIN ' + @q);
EXEC (N'ALTER ROLE db_datareader ADD MEMBER ' + @q);
EXEC (N'ALTER ROLE db_datawriter ADD MEMBER ' + @q);
GO
