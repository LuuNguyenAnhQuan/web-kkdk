// Nền trang đăng nhập: lưới địa chính mờ và vài đường ranh thửa trôi chậm. Chỉ để trang trí.
export function LoginBackdrop() {
  return (
    <div className="backdrop" aria-hidden="true">
      <div className="backdrop-grid" />
      <svg className="backdrop-parcels" viewBox="0 0 800 600" preserveAspectRatio="xMidYMid slice">
        <g fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M60 80 L260 50 L300 200 L90 230 Z" />
          <path d="M260 50 L470 70 L450 210 L300 200 Z" />
          <path d="M470 70 L700 40 L730 190 L450 210 Z" />
          <path d="M90 230 L300 200 L330 360 L110 390 Z" />
          <path d="M300 200 L450 210 L480 350 L330 360 Z" />
          <path d="M450 210 L730 190 L710 380 L480 350 Z" />
          <path d="M110 390 L330 360 L350 540 L130 560 Z" />
          <path d="M330 360 L480 350 L500 520 L350 540 Z" />
          <path d="M480 350 L710 380 L690 530 L500 520 Z" />
        </g>
        <g fill="currentColor">
          <circle cx="300" cy="200" r="4" />
          <circle cx="450" cy="210" r="4" />
          <circle cx="330" cy="360" r="4" />
          <circle cx="480" cy="350" r="4" />
        </g>
      </svg>
      <div className="backdrop-glow" />
    </div>
  );
}
