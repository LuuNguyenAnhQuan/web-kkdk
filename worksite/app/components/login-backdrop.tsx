import { useEffect, useRef } from "react";
import { startLoginScene } from "../lib/login-scene";

// Nền 3D của trang đăng nhập. Máy không có WebGL2 thì chỉ hiện nền màu.
export function LoginBackdrop() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current!;
    try {
      const stop = startLoginScene(el);
      if (!stop) return;
      el.classList.add("ready");
      return stop;
    } catch (err) {
      console.warn("Không vẽ được nền 3D", err);
    }
  }, []);

  return (
    <div className="backdrop" aria-hidden="true">
      <canvas ref={canvas} className="backdrop-scene" />
      <div className="backdrop-shade" />
    </div>
  );
}
