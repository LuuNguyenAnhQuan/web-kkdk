import Image from "next/image";

export function Brand() {
  return (
    <div className="brand">
      <Image src="/images/samcom-logo.webp" alt="Logo SAMCOM" width={150} height={90} priority />
      <span className="brand-text">
        <b>Công Ty TNHH MTV<br />Trắc Địa Bản Đồ</b>
        <small>Chi Nhánh Miền Trung</small>
      </span>
    </div>
  );
}
