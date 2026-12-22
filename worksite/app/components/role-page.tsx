"use client";

import type { Role } from "../data/sample";
import { useSession } from "../lib/session";
import { useWorkData } from "../lib/work-data";
import { KkdkApp } from "./kkdk-app";

// Hiện khi đang kiểm tra phiên đăng nhập.
export function PageLoading() {
  return <p className="page-loading muted" role="status">Đang tải...</p>;
}

// Trang của một vai trò: kiểm tra phiên rồi mở ứng dụng làm việc.
// Menu và nút trong ứng dụng tự đổi theo vai trò.
export function RolePage({ role }: { role: Role }) {
  const account = useSession(role);
  const data = useWorkData(account?.username ?? null);
  if (!account || !data.ready) return <PageLoading />;
  return <KkdkApp account={account} data={data} />;
}
