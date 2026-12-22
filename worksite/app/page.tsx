"use client";

import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Brand } from "./components/brand";
import { ROLE_HOME } from "./data/sample";
import { errorText } from "./lib/api";
import { login } from "./lib/session";
import { LoginBackdrop } from "./components/login-backdrop";
import { notify } from "./components/toast";

// Màn đăng nhập nội bộ. Máy chủ kiểm tra tên đăng nhập và mật khẩu, rồi chuyển về trang của vai trò.
export default function LoginPage() {
  const router = useRouter();
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, showError] = useState("");
  const setError = (text: string) => { showError(text); if (text) notify(text); };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const account = await login(user.trim().toLowerCase(), password);
      router.push(ROLE_HOME[account.role]);
    } catch (err) {
      setError(errorText(err));
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <LoginBackdrop />
      <section className="login-card">
        <Brand />
        <div className="login-title">
          <h1>Kê khai đăng ký đất đai</h1>
          <p className="muted">Hệ thống nội bộ cho nhân viên, đội trưởng và admin.</p>
        </div>
        <form onSubmit={submit}>
          <label>
            Tên đăng nhập
            <input value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" disabled={loading} required />
          </label>
          <label>
            Mật khẩu
            <span className="password-field">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                disabled={loading}
                required
              />
              <button type="button" className="reveal" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </span>
          </label>
          <button type="submit" className="primary" disabled={loading}>
            {loading ? <><span className="spinner" aria-hidden="true" /> Đang đăng nhập</> : "Đăng nhập"}
          </button>
        </form>
        {error && <p className="login-error" role="alert">{error}</p>}
        <p className="muted small">Tài khoản do quản trị cấp. Nhập sai 5 lần sẽ bị khoá 15 phút.</p>
      </section>
    </main>
  );
}
