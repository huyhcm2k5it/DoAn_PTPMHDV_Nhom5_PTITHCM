# Tìm và xếp hạng lịch khám

Quân phụ trách `search.py` để tìm lịch, Huy phụ trách `filters.py` để loại lịch vi phạm điều kiện bắt buộc. Theo mục 4.4.3 của báo cáo, không đưa lịch thiếu giá lên thẻ. Phân biệt “sau” với “từ” và “dưới” với “không quá”.

Với ưu tiên `earliest`, so giờ rồi đến giá. Với `cheapest`, so giá rồi đến giờ. Khi cả hai cùng bằng nhau, dùng mã lịch để giữ thứ tự ổn định. Nếu người dùng muốn cả hai, nêu chênh lệch để họ chọn. Công thức trọng số trong bản kiến trúc là phương án thử khi người dùng chấp nhận đánh đổi. Phạm vi demo theo báo cáo dùng hai ưu tiên trên.

Quân phụ trách `rank.py` và `handoff.py`. Xếp tối đa ba lịch theo ưu tiên sớm nhất hoặc rẻ nhất. Kiểm tra phiên, mã thẻ, giá và chỗ trống trước khi trả `HANDOFF`. Nếu giá thay đổi, yêu cầu chọn lại. Chat không gọi `createHold`.
