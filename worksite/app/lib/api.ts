// Gọi backend KkdkServer qua đường /api (xem next.config.mjs). Cookie phiên do máy chủ cấp.

// Khoá tờ trên máy chủ: "<mã xã>-<số tờ>", ví dụ 22345-12.
export const sheetKey = (maXa: string, to: string) => `${maXa}-${to}`;

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function api<T = unknown>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Không kết nối được máy chủ.", 0);
  }
  const text = await res.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* phản hồi không phải JSON */ }
  if (!res.ok) {
    const message = (data as { error?: string } | null)?.error ?? (res.status >= 500 ? "Máy chủ đang lỗi." : `Lỗi ${res.status}.`);
    throw new ApiError(message, res.status);
  }
  return data as T;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Có lỗi xảy ra.");
