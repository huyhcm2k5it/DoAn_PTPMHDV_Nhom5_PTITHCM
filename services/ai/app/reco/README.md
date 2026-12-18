# Tìm và xếp hạng lịch khám

Quân phụ trách `search.py` để tìm lịch, Huy phụ trách `filters.py` để loại lịch vi phạm điều kiện bắt buộc. Nếu bệnh nhân đặt trần phí, lịch thiếu giá không được coi là đáp ứng ngân sách.

Quân phụ trách `rank.py` và `handoff.py`. Xếp tối đa ba lịch theo ưu tiên sớm nhất hoặc rẻ nhất. Kiểm tra phiên, mã thẻ, giá và chỗ trống trước khi trả `HANDOFF`. Nếu giá thay đổi, yêu cầu chọn lại. Chat không gọi `createHold`.
