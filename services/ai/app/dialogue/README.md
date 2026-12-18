# Điều phối hội thoại

Huy phụ trách `dst.py` để cập nhật từng điều kiện. Ví dụ, “bỏ giới hạn phí” xóa cả số tiền và phép so sánh, giữ nguyên ngày, giờ và khoa.

Quân phụ trách `manager.py`, `fsm.py`, `scope.py` và `safety.py`. Máy trạng thái chọn hỏi lại, tra FAQ, tìm lịch hoặc chuyển sang Web. Sau câu hỏi chen, tiếp tục tác vụ đang làm. Khi điều kiện đổi, vô hiệu hóa các thẻ cũ.
