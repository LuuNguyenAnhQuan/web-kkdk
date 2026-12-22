import Image from "next/image";

export function Brand() {
  return (
    <div className="brand">
      <Image src="/images/samcom-logo.webp" alt="Logo SAMCOM" width={150} height={90} priority />
      <span className="brand-text">
        <b>Chi nhánh miền Trung</b>
        <small>Trắc địa bản đồ</small>
      </span>
    </div>
  );
}
