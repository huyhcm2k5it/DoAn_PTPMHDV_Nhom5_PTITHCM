# Trợ lý trên Web bệnh nhân

Hưng phụ trách giao diện React và TypeScript. Quân gắn `ChatWidget` vào `App.tsx` cho người dùng đã đăng nhập với vai trò `PATIENT` và xử lý chuyển sang đặt lịch.

- `api.ts` và `types.ts` dùng transport có sẵn với [ba API chat](../../../../../contracts/http/ai-examples/).
- `useChat.ts` và `ChatWidget.tsx` quản lý phiên, gửi lại tin và loại phản hồi đến muộn. Xóa trạng thái khi đăng xuất hoặc đổi tài khoản.
- `SlotCard.tsx`, `Feedback.tsx` và `chat.css` hiển thị tối đa ba thẻ, nhận phản hồi theo tin và giữ lối tìm lịch thủ công.
- `index.ts` xuất `ChatWidget` và kiểu `Handoff`.

Chỉ gọi `onHandoff` sau khi [AI Service](../../../../../services/ai/) kiểm tra lại thẻ. Web mở bước 2 tại `/patient/appointments/new` với `departmentId`, `serviceId`, `doctorId`, `date` và `slotId`. Chat không giữ chỗ.
