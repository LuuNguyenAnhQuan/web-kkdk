// Chuyển mọi yêu cầu /api sang backend KkdkServer để trình duyệt chỉ gọi một địa chỉ và cookie phiên dùng chung.
const backend = process.env.KKDK_API ?? "http://127.0.0.1:8080";

// Trình duyệt chỉ được tải mã từ chính web này; ảnh và kết nối ngoài chỉ có hai nguồn ảnh vệ tinh.
const dev = process.env.NODE_ENV !== "production";
const csp = [
  "default-src 'self'",
  // Next chèn mã khởi động ngay trong trang ('unsafe-inline'); OCR và QR chạy WebAssembly.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://mt1.google.com https://tile.googleapis.com https://wayback.maptiles.arcgis.com",
  "connect-src 'self' data: blob: https://tile.googleapis.com https://s3-us-west-2.amazonaws.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
const headers = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Next 15 cắt thân yêu cầu ở 10 MB khi chuyển tiếp; file bản đồ cần tới 2 x 64 MB.
  experimental: { middlewareClientMaxBodySize: "140mb" },
  images: { unoptimized: true }, // không mở dịch vụ xử lý ảnh của Next ra ngoài
  async headers() {
    return [{ source: "/:path*", headers }];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};

export default nextConfig;
