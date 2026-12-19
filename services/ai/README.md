# HQH Care AI · Trợ lý tìm lịch khám

Đồ án môn Phát triển các hệ thống thông minh. Nhóm xây dựng trợ lý tiếng Việt cho bệnh nhân đã đăng nhập trên Web HQH Care. Thư mục này mô tả thiết kế và kế hoạch thực nghiệm. Các ngưỡng đánh giá là mục tiêu dự kiến.

**Tài liệu cuối kỳ** · [Kiến trúc và phân công](docs/) · [Chia dữ liệu](data/) · [Thực nghiệm](training/) · [Kiểm thử](tests/) · [Checklist bảo vệ](docs/NGHIEM_THU.md)

**Bắt đầu** · [Phiên, tìm lịch và demo của Quân](docs/QUAN_AI.md) · [Lộ trình 5 PR của Huy](#lo-trinh-huy) · [Chạy FastAPI trên máy cá nhân](#chay-fastapi)

## Phân công

| Thành viên         | Phần AI và kết quả bàn giao                                                                                                      | Tích hợp                                                                |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Hoàng Phú Huy      | SVM 1 nhận diện 8 ý định, trích điều kiện, cập nhật trạng thái (DST), lọc lịch. So sánh M1–M3 với bộ luật M0.                    | FastAPI, OpenAPI, Catalog, quản lý mô hình, Docker Compose              |
| Nguyễn Gia Quân    | SVM 2 gợi ý chuyên khoa, điều phối hội thoại (FSM), tìm và xếp hạng lịch. So sánh với từ điển và tổng hợp kết quả 100 hội thoại. | Phiên trên Neon, Appointment, gắn widget và chuyển sang bước 2 đặt lịch |
| Võ Nguyễn Bảo Hưng | Bộ mã hóa MiniLM dùng chung, truy xuất FAQ, giải thích gợi ý. So sánh BM25 với MiniLM và tổ chức thử nghiệm người dùng.          | Identity, Envoy, giao diện chat, phản hồi và quyền sử dụng mẫu          |

Cả ba cùng viết dữ liệu. Mỗi người soạn **320 câu ý định**, 16 FAQ có nguồn và 32 câu hỏi đánh giá FAQ. Xem [bảng phân bổ](data/) cho dữ liệu chuyên khoa, hội thoại và quy trình rà soát chéo.

## Luồng tìm lịch

1. [Web](../../apps/web/src/features/chat/) gửi tin qua Envoy. [AI Service](app/) xác minh tài khoản với Identity và kiểm tra chủ phiên.
2. Trợ lý nhận diện ý định, cập nhật điều kiện và hỏi lại khi còn thiếu thông tin. Nếu người dùng hỏi chen về thủ tục, trợ lý trả lời từ FAQ đã duyệt rồi tiếp tục tác vụ đang dở.
3. Catalog cung cấp danh mục và giá. Appointment cung cấp giờ trống. Trợ lý lọc điều kiện bắt buộc trước khi xếp hạng, rồi trả tối đa ba thẻ **Chưa giữ chỗ** kèm lý do.
4. Khi người dùng chọn thẻ, dịch vụ kiểm tra lại phiên, giá và chỗ trống. Web mở bước 2 để người dùng tiếp tục đặt lịch. Nếu trợ lý gián đoạn, người dùng vẫn có thể tìm lịch thủ công.

Ví dụ, “sau 17 giờ, dưới 300 nghìn” loại cả lịch lúc 17:00 và lịch giá 300.000 đồng. “Bỏ giới hạn phí” chỉ xóa ràng buộc về phí. Các thẻ cũ hết hiệu lực.

## Giới hạn

SVM 2 mặc định tắt. Khi được bật, mô hình chỉ gợi ý khoa từ tên dịch vụ và chờ người dùng xác nhận. Trợ lý không suy khoa từ triệu chứng, chẩn đoán, kê đơn, giữ chỗ hay tự tạo, đổi hoặc hủy lịch.

Xem thêm [các mô-đun FastAPI](app/), [lược đồ PostgreSQL trên Neon](alembic/versions/) và [giao tiếp giữa Web và AI Service](../../contracts/http/ai-examples/).

<a id="lo-trinh-huy"></a>

## Lộ trình 5 PR của Huy

24 commit dưới đây dành cho phần lập trình của Huy, sau [PR tài liệu #73](https://github.com/huyhcm2k5it/DoAn_PTPMHDV_Nhom5_PTITHCM/pull/73). Các số PR 1–5 là thứ tự trong kế hoạch cá nhân. Mỗi PR đi từ `huy_ai` vào `develop`. Xem [kế hoạch chung](docs/) để phối hợp thứ tự ghép mã với Quân và Hưng.

Mỗi ô đã đánh dấu biểu thị phần việc được triển khai và kiểm tra trên nhánh. Khi mở PR, ghi rõ lệnh đã chạy, kết quả, phần còn mô phỏng và thay đổi mà thành viên khác cần biết.

### PR 1 · Tuần 1 · Khung FastAPI và hợp đồng dùng chung

- [x] 01 · Khởi tạo FastAPI, cấu hình và môi trường Python riêng.
- [x] 02 · Đặc tả OpenAPI cho 3 API của bệnh nhân và 2 API nội bộ.
- [x] 03 · Chốt schema Pydantic cho 8 ý định, điều kiện, thẻ, lỗi và phản hồi.
- [x] 04 · Kiểm tra trạng thái phục vụ và cung cấp mẫu tích hợp cho Web.
- [x] 05 · Kiểm thử hợp đồng, dữ liệu mẫu, ca sai và trạng thái thiếu mô hình.

**Bàn giao** — Quân thử phiên, gửi lại tin và chọn thẻ. Hưng thử giao diện, lỗi và quyền dùng phản hồi. Phân biệt API đã đặc tả với API đã chạy được.

### PR 2 · Tuần 2 · Dataset và mô hình đối chứng

**Trạng thái dữ liệu** — [Chạy thử M0–M2](training/) bằng 320 câu nháp cho Huy và 640 câu bổ sung do AI soạn. Các mục dưới đây theo dõi mã và lần chạy mô phỏng. Nhóm vẫn cần [rà soát chéo và gộp phần đóng góp thật](data/) trước khi báo cáo điểm.

- [x] 06 · Chốt hướng dẫn gán nhãn, chuẩn bị phần dữ liệu Huy theo [bảng phân bổ](data/).
- [x] 07 · Gộp và kiểm tra 960 câu ý định ở chế độ mô phỏng. Bộ chính thức chờ đủ dữ liệu của nhóm đã rà soát.
- [x] 08 · Tách theo họ câu, lưu mã chia tập để chạy lại. Mục tiêu 672 / 144 / 144.
- [x] 09 · Xây M0 bằng bộ luật từ khóa, ghi riêng trường hợp không khớp.
- [x] 10 · Huấn luyện M1 với TF-IDF từ và MultinomialNB.
- [x] 11 · Huấn luyện M2 với TF-IDF từ, ký tự và LinearSVC.

**Bàn giao** — Chứng minh các họ câu không giao nhau, chỉ học TF-IDF trên tập huấn luyện và lưu kết quả hiệu chỉnh. Giữ kín tập kiểm tra.

### PR 3 · Tuần 3 · M3, đánh giá và suy luận

- [x] 12 · Nối M3 với `encode(texts)`, kiểm tra vector 384 chiều và chỉ huấn luyện LinearSVC. Đã thử giao diện bằng vector giả trong kiểm thử. Chờ encoder của Hưng để đo M3 thật.
- [x] 13 · Tính Accuracy, Precision, Recall, Macro-F1 và ma trận nhầm lẫn.
- [x] 14 · Tạo biểu đồ, ma trận, đo thời gian và RAM trên cùng CPU cho các mô hình đã chạy. Còn thiếu số đo M3.
- [x] 15 · Thử tham số, ngưỡng hỏi lại và viết bước khóa cấu hình. Chưa khóa mô hình chính thức khi thiếu M3, dữ liệu nhóm và kiểm thử toàn dịch vụ.
- [x] 16 · Bàn giao [`predict_intent` và cờ hỏi lại](app/nlu/) để Quân ghép vào FSM.

**Còn chờ tích hợp** — [Kết quả PR 3](training/#pr-3) mới đo M0–M2 trên tập hiệu chỉnh mô phỏng. Cần chạy M3 với encoder thật của Hưng, thử trên dữ liệu đã duyệt và đo toàn dịch vụ trước khi khóa lựa chọn. Tập kiểm tra 144 câu vẫn được giữ riêng.

**Bàn giao** — Giải thích lựa chọn bằng [kết quả đo](training/), phân tích lỗi gõ và câu mới. Điểm quyết định của LinearSVC không phải xác suất.

### PR 4 · Tuần 3–4 · Hội thoại và nghiệp vụ

- [x] 17 · Trích khoa, ngày, giờ, mức phí và ưu tiên từ câu tiếng Việt.
- [x] 18 · Cập nhật DST, giữ điều kiện khi hỏi chen và xóa đúng trường khi đổi ý.
- [x] 19 · Kết nối Catalog CA-001–003, xử lý phân trang, thiếu giá và lỗi nguồn.
- [x] 20 · Lọc lịch theo điều kiện bắt buộc trước khi chuyển Quân xếp hạng.

**Bàn giao cho Quân** — Xem [cách ghép từng lượt](app/dialogue/), [đọc Catalog](app/clients/), [lọc trước xếp hạng](app/reco/) và [phát lại 9 lượt mô phỏng](tests/#pr-4). PR 4 dùng ý định đã gán sẵn và phản hồi HTTP mô phỏng đối chiếu OpenAPI. Cần ghép FSM, AP-004, xếp hạng và kiểm tra thẻ trên hệ thống thật.

### PR 5 · Tuần 4–5 · Triển khai và nghiệm thu

- [x] 21 · Viết [migration 003](alembic/versions/) cho 5 bảng và thử nâng cấp, hoàn tác độc lập. Bản 003_models nối sau 001a. Chờ kiểm tra quyền và tích hợp nội dung trước khi áp dụng lên Neon.
- [x] 22 · Đăng ký và khôi phục [phiên bản mô hình](app/ml/), kiểm tra quyền [API quản trị](app/api/). Chờ bộ xác thực Identity thật.
- [x] 23 · Đóng gói Docker, ghép [profile Compose](#docker-ai) và kiểm tra trang đặt lịch thủ công riêng. Còn chờ kiểm tra Neon sau migration và lối chuyển từ widget khi mất kết nối.
- [ ] 24 · Đã chuẩn bị [công cụ so sánh V1/V2](docs/NGHIEM_THU.md#so-sanh-v1-v2). Còn chờ nhóm chạy 100 hội thoại độc lập, đối chiếu số liệu và hoàn thiện báo cáo.

**Bàn giao** — Đối chiếu [checklist bảo vệ](docs/NGHIEM_THU.md), tách kết quả kiểm thử hồi quy khỏi bằng chứng cải thiện trên bộ độc lập. Công bố cả ca chưa đạt.

| Việc cần ghép tiếp                                                                             | Người phụ trách |
| ---------------------------------------------------------------------------------------------- | --------------- |
| Ghép migration nội dung sau đầu cuối Alembic hiện hành                             | Quân và Hưng    |
| Cấp đầu vào cho M3, xác minh quyền quản trị và khôi phục phiên bản FAQ                         | Hưng            |
| Ghép FSM, tìm lịch, xếp hạng và ghi đáp án 100 hội thoại                                       | Quân            |
| Chạy đủ M0–M3 trên dữ liệu đã duyệt, đo API và RAM, khóa lựa chọn, thử phát hành rồi khôi phục | Huy và nhóm     |

Chưa áp dụng migration vào Neon, phát hành mô hình thực tế hoặc công bố kết quả nghiệm thu. Giữ nguyên đường đặt lịch thủ công cho đến khi xác minh được cả luồng tích hợp.

<a id="docker-ai"></a>

## Chạy riêng AI bằng Docker Compose

Từ gốc kho mã, dùng cấu hình riêng để thử container mà không cần biến môi trường của ba thành viên. Profile `ai` cũng được ghép vào [Compose chung](../../infra/compose/compose.yaml). Không dịch vụ nào phụ thuộc vào readiness của AI.

```powershell
docker compose -f infra/compose/compose.ai.yaml --profile ai up -d --build ai
curl.exe -i http://127.0.0.1:8010/ai/health
curl.exe -i http://127.0.0.1:8010/admin/models
docker compose -f infra/compose/compose.ai.yaml --profile ai down
```

Trong lần thử chưa ghép, mong đợi `503 AI_NOT_READY` cho health và 401 cho yêu cầu quản trị thiếu token. Docker sẽ đánh dấu container chưa sẵn sàng. Kiểm tra chức năng tìm lịch trên Web ở `/patient/appointments/new`. Dừng riêng AI không làm dừng Web.

Khi đã có bản phát hành của nhóm, thêm `--env-file services/ai/.env` sau `docker compose`. Dùng `DATABASE_URL` của `ai_db` cho ứng dụng và các mã [luật, FAQ, encoder](app/ml/) khớp với gói đã chọn. Compose chỉ gắn thư mục `services/ai/artifacts/releases` để đọc. Không truyền `DATABASE_URL_UNPOOLED` cho tiến trình Web hoặc FastAPI. Biến này dành cho Alembic ngoài container. Không tự chạy migration khi khởi động.

<a id="chay-fastapi"></a>

## Chạy FastAPI trên máy cá nhân

Chạy từ `services/ai/` với Python 3.13. Ví dụ trên PowerShell dùng trực tiếp Python của môi trường ảo.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8010
```

Trên Linux hoặc macOS dùng `.venv/bin/python`. Mở [Swagger UI](http://127.0.0.1:8010/docs) để xem các tuyến đã đăng ký. Đặt `AI_DOCS_ENABLED=false` để tắt trang tài liệu và OpenAPI do FastAPI sinh.

Ứng dụng có hai tuyến nội bộ `GET /ai/health` và `GET /admin/models`. Mặc định kiểm tra sẵn sàng trả `503 AI_NOT_READY` khi chưa có đủ mô hình và dịch vụ phụ thuộc. Có thể [phát lại các mẫu POST](../../contracts/http/ai-examples/) ở cổng 8011 để thử giao diện. Máy chủ mẫu chạy riêng, không cần token, MiniLM hoặc Neon.

### Kiểm tra trước khi mở PR

Từ `services/ai/`, chạy các lệnh tương ứng với [workflow AI](../../.github/workflows/ai-contracts.yml).

```powershell
.\.venv\Scripts\python.exe -m ruff check app training tests alembic/versions mock_api.py
.\.venv\Scripts\python.exe -m ruff format --check app training tests alembic/versions mock_api.py
.\.venv\Scripts\python.exe -m pytest tests -q
```

Các bài kiểm tra ở giai đoạn 1 đối chiếu OpenAPI và Pydantic với các mẫu hợp lệ, mẫu sai, kiểm tra trạng thái phục vụ và phát lại mẫu. Kết quả này chưa đo độ chính xác của mô hình hoặc xác nhận việc lưu dữ liệu trên Neon.
