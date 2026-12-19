# Bản nháp để rà soát chéo

Các tệp này do AI soạn cho phần việc của Huy, chưa được thành viên duyệt. Không có dữ liệu bệnh nhân. Không dùng các mẫu này làm bằng chứng độc lập về chất lượng mô hình.

| Tệp                                | Quy mô                        | Việc cần rà soát                                                                                                                                                                                   |
| ---------------------------------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [huy.csv](huy.csv)                 | 320 câu ý định, 40 mỗi nhãn   | Quân rà nhãn, trùng họ và độ tự nhiên theo [hướng dẫn](../README.md).                                                                                                                              |
| [specialties.csv](specialties.csv) | 13 họ × 4 cách gọi            | Mã khoa tham khảo [bộ mô phỏng](../../../../tools/quan/demo-dataset.js). Quân đối chiếu Catalog và thống nhất bốn khoa trước khi gộp. Các tên dịch vụ chỉ là ví dụ ngôn ngữ.                       |
| [faq.csv](faq.csv)                 | 16 FAQ, mỗi mục có 2 truy vấn | Nguồn là tài liệu thiết kế tính từ `services/ai/`. Hưng kiểm tra chức năng đã triển khai, cơ sở áp dụng, nguồn và hiệu lực trước khi duyệt. Chỉ lập chỉ mục nội dung đã duyệt, giữ truy vấn riêng. |
| [dialogues.csv](dialogues.csv)     | 34 kịch bản gợi ý             | Quân đối chiếu luồng và chỉnh lại từng lượt. Các ca mô phỏng đã công khai chỉ dùng để phát triển hoặc hồi quy. Dành bộ câu độc lập chưa dùng để sửa cho lần chấm cuối.                             |

Với hội thoại, dùng [lịch giả lập A–D](../../tests/) của dịch vụ mắt vào 21/05/2027. Giả định đang ở ngày 20/05/2027 theo giờ Việt Nam, đã chọn dịch vụ khi câu chỉ nêu bộ lọc. Ca hỏi thiếu dịch vụ bắt đầu từ phiên rỗng. Ký hiệu `>` giữa các tin trong cột `turns` phân tách các lượt. Kết quả lọc trước xếp hạng có thể gồm bốn lịch, Web chỉ nhận tối đa ba thẻ.

Không gộp các tệp chuyên khoa, FAQ hoặc hội thoại vào dữ liệu huấn luyện nhận diện ý định.
