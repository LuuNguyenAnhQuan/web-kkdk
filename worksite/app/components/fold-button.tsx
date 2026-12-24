type Props = {
  name: string; // tên bảng, ví dụ "bảng duyệt"
  toward: "left" | "right" | "down"; // bảng thu về phía nào
  folded: boolean;
  onClick: () => void;
};

// Nút thu gọn, kéo ra dùng chung cho Bảng duyệt, bảng thuộc tính và bảng lớp. Mũi tên quay ngược lại khi bảng đã thu.
export function FoldButton({ name, toward, folded, onClick }: Props) {
  const label = `${folded ? "Kéo ra" : "Thu gọn"} ${name}`;
  return (
    <button type="button" className={`fold to-${toward}`} onClick={onClick} aria-expanded={!folded} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 5l7 7-7 7" /><path d="M12 5l7 7-7 7" opacity="0.55" />
      </svg>
    </button>
  );
}
