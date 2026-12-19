# Trợ lý trên Web bệnh nhân

Hưng phụ trách giao diện React và TypeScript. Quân gắn `ChatWidget` vào `AppLayoutContent` trong [App.tsx](../../app/App.tsx) cho người dùng đã đăng nhập với vai trò `PATIENT`. Huy cung cấp [hợp đồng và mẫu API](../../../../../contracts/http/ai-examples/).

## Hưng · Gửi tin, nhận thẻ và phản hồi

- `api.ts` và `types.ts` dùng transport có sẵn cho ba API chat. Giữ nguyên `request_id` khi gửi lại cùng tin. Khi chọn thẻ, gửi mã thẻ và phiên bản ngữ cảnh theo hợp đồng đã thống nhất.
- `useChat.ts` và `ChatWidget.tsx` quản lý phiên, bỏ phản hồi đến muộn và xóa trạng thái khi đăng xuất hoặc đổi tài khoản.
- `SlotCard.tsx`, `Feedback.tsx` và `chat.css` hiển thị tối đa ba thẻ **Chưa giữ chỗ**, nhận phản hồi theo tin và giữ lối tìm lịch thủ công.
- `index.ts` xuất `ChatWidget` và kiểu `Handoff`. Chỉ gọi `onHandoff` sau khi AI Service kiểm tra lại phiên, thẻ, giá và chỗ rồi trả `HANDOFF`.

## Quân · Chuyển sang đặt lịch

Mở [AvailableSlots.tsx](../appointment/pages/AvailableSlots.tsx) tại `/patient/appointments/new` với `step=2`, `departmentId`, `serviceId`, `doctorId`, `date` và `slotId`. Kiểm tra cả bác sĩ nằm ở trang sau và lịch vừa hết chỗ. Khi giá thay đổi, yêu cầu chọn lại. Chat không tự gọi `createHold`.

Hưng kiểm thử widget và Quân kiểm thử chuyển trang trong [tests](../../../tests/). Đối chiếu [luồng nghiệm thu](../../../../../services/ai/tests/) khi ghép mã.
