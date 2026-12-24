import type { Metadata } from "next";
import { Be_Vietnam_Pro, Manrope } from "next/font/google";
import { Toaster } from "./components/toast";
import "./globals.css";

const body = Be_Vietnam_Pro({ subsets: ["vietnamese", "latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-body", display: "swap" });
const head = Manrope({ subsets: ["vietnamese", "latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-head", display: "swap" });

export const metadata: Metadata = {
  title: "Công Ty TNHH MTV Trắc Địa Bản Đồ Chi Nhánh Miền Trung",
  description: "Công Ty TNHH MTV Trắc Địa Bản Đồ Chi Nhánh Miền Trung",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="vi" className={`${body.variable} ${head.variable}`}><body>{children}<Toaster /></body></html>;
}
