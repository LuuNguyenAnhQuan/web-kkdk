import type { Metadata } from "next";
import { NoiVeApp } from "../components/noi-ve/app";
import "../workspace.css"; // dùng chung kiểu dáng với màn kê khai
import "./noi-ve.css";

export const metadata: Metadata = { title: "Nối vẽ bản đồ" };

// Trang nối vẽ, tách riêng khỏi trang kê khai. Cả ba vai trò dùng chung, dùng chung phiên đăng nhập.
export default function NoiVePage() {
  return <NoiVeApp />;
}
