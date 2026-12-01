export function formatBirthDate(value?: string) {
  if (!value) return 'Chưa cập nhật';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}
export function sexLabel(value?: string | null) {
  return (
    (
      {
        MALE: 'Nam',
        FEMALE: 'Nữ',
        OTHER: 'Khác',
        UNKNOWN: 'Chưa xác định',
      } as Record<string, string>
    )[value ?? ''] ?? 'Chưa cập nhật'
  );
}
