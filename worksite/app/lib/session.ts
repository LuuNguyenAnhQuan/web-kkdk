"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ROLE_HOME, type Account, type Role } from "../data/sample";
import { api, ApiError } from "./api";

type Profile = { username: string; display_name: string; role: Role };
const toAccount = (p: Profile): Account => ({ username: p.username, name: p.display_name, role: p.role, active: true });

// Đăng nhập thật: máy chủ kiểm tra mật khẩu và cấp cookie phiên.
export async function login(username: string, password: string): Promise<Account> {
  return toAccount(await api<Profile>("POST", "/api/login", { username, password }));
}

export async function logout() {
  await api("POST", "/api/logout").catch(() => undefined);
}

// Danh bạ tên và vai trò để hiện người kê khai, người duyệt. Quản trị dùng thêm mã tài khoản để sửa.
type DirectoryRow = { id: number; username: string; display_name: string; role: Role; active: number | boolean };

export function useAccounts() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [ready, setReady] = useState(false);
  const reload = useCallback(async () => {
    const { users } = await api<{ users: DirectoryRow[] }>("GET", "/api/directory");
    setAccounts(users.map((u) => ({ id: u.id, username: u.username, name: u.display_name, role: u.role, active: Boolean(u.active) })));
    setReady(true);
  }, []);
  useEffect(() => { reload().catch(() => setReady(true)); }, [reload]);
  return { accounts, reload, ready };
}

// Trả về tài khoản đang đăng nhập nếu đúng vai trò của trang. Không nêu vai trò thì ai đăng nhập cũng vào được.
// Chưa đăng nhập thì về màn đăng nhập, sai vai trò thì về trang của vai trò đó.
export function useSession(required?: Role): Account | null {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null | undefined>(undefined);

  useEffect(() => {
    api<Profile>("GET", "/api/me")
      .then((p) => setAccount(toAccount(p)))
      .catch((e) => setAccount(e instanceof ApiError && e.status === 401 ? null : null));
  }, []);

  useEffect(() => {
    if (account === undefined) return;
    if (!account) router.replace("/");
    else if (required && account.role !== required) router.replace(ROLE_HOME[account.role]);
  }, [account, required, router]);

  return account && (!required || account.role === required) ? account : null;
}
