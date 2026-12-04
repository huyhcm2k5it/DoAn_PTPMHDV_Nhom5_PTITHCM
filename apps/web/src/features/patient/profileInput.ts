import { todayVN } from '../../shared/businessDate';
export { todayVN } from '../../shared/businessDate';
type Fields = {
  fullName: string;
  birthDate: string;
  sex: string;
  contactPhone: string;
  address: string;
  bhytSelfDeclared: string;
};
export function profileFields(form: Fields) {
  const date = new Date(form.birthDate + 'T00:00:00Z');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(form.birthDate) ||
    form.birthDate.startsWith('0000') ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== form.birthDate ||
    form.birthDate > todayVN()
  )
    throw new Error('Ngày sinh phải hợp lệ và không sau ngày hiện tại.');
  return {
    fullName: form.fullName.trim(),
    birthDate: form.birthDate,
    ...(form.sex ? { sex: form.sex } : {}),
    contactPhone: form.contactPhone.trim(),
    address: form.address.trim(),
    bhytSelfDeclared: form.bhytSelfDeclared.trim(),
  };
}
