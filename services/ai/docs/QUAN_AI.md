# Phần Quân · Trợ lý chọn lịch

## Phạm vi đã kiểm thử

Hai POST chạy trong FastAPI qua `create_app(chat_service=...)`. Bản mặc định chưa nạp xác thực, mô hình hay cơ sở. Yêu cầu hợp lệ có Bearer khi chưa cấu hình trả 503. API không suy chủ phiên từ header tự khai hoặc trường trong JSON. Giao diện đặt thủ công vẫn hoạt động khi chưa có widget.

```mermaid
sequenceDiagram
    actor P as Bệnh nhân
    participant W as Web
    participant A as Chat API
    participant I as Identity
    participant DB as PostgreSQL
    participant C as Catalog
    participant S as Appointment
    P->>W: Tìm lịch
    W->>A: POST messages, request_id, context_version
    A->>I: Xác minh bệnh nhân qua IA-010
    A->>DB: Kiểm tra chủ, hạn phiên, tin trùng, phiên bản
    alt Gửi lại cùng nội dung
        DB-->>A: Kết quả đã ghi
    else Lượt mới
        A->>A: Kiểm tra phạm vi, nhận diện, cập nhật điều kiện
        A->>C: Khoa, bác sĩ, dịch vụ và giá
        A->>S: GET AP-004 cho ngày khám
        A->>A: Lọc điều kiện rồi xếp tối đa 3 lịch
        A->>DB: Khóa lại phiên, kiểm tra phiên bản và ghi nguyên lượt
    end
    A-->>W: Reply và context_version
    P->>W: Chọn thẻ
    W->>A: Lượt mới kèm suggestion_id
    A->>I: Xác minh lại
    A->>DB: Đọc đúng thẻ đang hiệu lực
    A->>C: Kiểm tra lại giá và các mã
    A->>S: Kiểm tra lại giờ và chỗ
    alt Còn đúng lịch đã chọn
        A->>DB: Kiểm tra lại phiên, ghi HANDOFF, vô hiệu thẻ
        A-->>W: Đúng một thẻ
        W->>W: Mở bước 2 và tải lại dữ liệu
    else Thẻ sai hoặc hết chỗ
        A-->>W: 409 STALE_SUGGESTION
    end
```

- Phiên 30 phút, thẻ tối đa 5 phút và hết hiệu lực khi giờ khám bắt đầu. Đây là lựa chọn triển khai chờ nhóm chốt. Nếu một thẻ hết hạn, bỏ cả danh sách để giữ nghĩa của số thứ tự.
- Giao dịch ngắn ở đầu và cuối lượt. Hai lần cùng kiểm tra chủ phiên và tin gửi lại trước khi so phiên bản. Không giữ khóa trong lúc gọi nguồn lịch. Cùng mã khác nội dung trả `REQUEST_ID_CONFLICT`, lượt cũ trả `STALE_CONTEXT`. Thay đổi tin, điều kiện, thẻ, phiên bản cùng thành công hoặc cùng rollback.
- Mỗi lần tìm dùng một dịch vụ đã xác định. Duyệt các trang bác sĩ đủ điều kiện, tối đa 5 truy vấn AP-004 đồng thời, hạn 4 giây mỗi yêu cầu và 10 giây cho hàm search. Kết quả thiếu nguồn phải được chú thích. Thiếu giá không lên thẻ. Nguồn lỗi trả DATA_UNAVAILABLE, đủ dữ liệu nhưng không có chỗ trả NO_MATCH.
- Sắp theo giờ rồi phí hoặc phí rồi giờ. Phá hòa bằng mã lịch. Các mức phí A–D dùng cho kiểm thử nhiều dịch vụ riêng. Cùng một dịch vụ tại một thời điểm định giá có cùng phí.
- Chat chỉ đọc Catalog và Appointment. Quy trình giữ chỗ, thanh toán và các sự kiện nghiệp vụ bắt đầu ở luồng đặt lịch hiện có. Không tạo hold khi chat hoặc khi mở trang.

## Chạy cục bộ từ services/ai

Dùng Python 3.13 và môi trường ảo. Các lệnh giả định đã kích hoạt môi trường. Tạo PostgreSQL độc lập cho kiểm thử. Chọn mật khẩu tạm bằng biến môi trường và không ghi vào Git.

```powershell
python -m pip install -r requirements-dev.txt
python -m pip check
$env:POSTGRES_PASSWORD = [guid]::NewGuid().ToString('N')
docker run --rm -d --name hqh-chat-local -p 127.0.0.1:55439:5432 -e POSTGRES_PASSWORD postgres:18-alpine
$env:AI_TEST_DATABASE_URL = "postgresql://postgres:$($env:POSTGRES_PASSWORD)@127.0.0.1:55439/postgres"
docker exec hqh-chat-local pg_isready -U postgres
python -m pytest tests -q
python -m ruff check app training tests mock_api.py alembic
python -m ruff format --check app training tests mock_api.py alembic
```

Đợi pg_isready báo sẵn sàng trước khi chạy test. Mỗi fixture tạo schema ngẫu nhiên riêng, kiểm tra search_path rồi dọn đúng schema đó. Không có AI_TEST_DATABASE_URL thì các test PostgreSQL sẽ được bỏ qua. Dừng container thử sau khi dùng bằng `docker stop hqh-chat-local`.

### Cấu hình ghép dịch vụ

Cấp `DATABASE_URL` qua pool và `DATABASE_URL_UNPOOLED` trực tiếp trong môi trường tiến trình. Kết nối từ xa yêu cầu TLS. Với database phát triển riêng đã chọn đúng đích, dùng `python -m alembic upgrade 001a`. Bản `001` tạo bốn bảng. Bản `001a` thêm `chat_session_slots.dialogue_context` để lưu lựa chọn chờ xác nhận và bị từ chối, tách khỏi các điều kiện đã chốt. Chỉ dùng `python -m alembic downgrade base` trên database thử có thể xóa dữ liệu. Để chạy cả registry của Huy trên cơ sở dữ liệu thử, nâng đến `head` theo [chuỗi migration](../alembic/versions/).

```python
from app.api.chat import ChatService
from app.db.connection import database
from app.db.sessions import Sessions
from app.dialogue.runtime import dialogue
from app.main import create_app

def assemble(model, version, catalog_http, appointment_http, facility, verify_patient, faq=None, specialty=None):
    engine = database()
    process = dialogue(model, version, catalog_http, appointment_http, facility, faq=faq, specialty=specialty)
    app = create_app(chat_service=ChatService(Sessions(engine), verify_patient, process))
    return app, engine
```

Ứng dụng chủ quản đóng hai httpx.AsyncClient và dispose engine khi dừng. Truyền tên cơ sở đã xác minh. `verify_patient(token)` bất đồng bộ trả UUID từ IA-010 hoặc ném ChatError phù hợp. `faq(text, intent, slots, correlation_id)` bất đồng bộ trả nội dung đã kiểm duyệt hoặc None. Hưng cung cấp adapter Identity, FAQ, encoder, widget và Envoy. Huy phụ trách readiness và mô hình ý định chính thức. Đường dẫn FastAPI bỏ tiền tố /api/v1 của Gateway.

Web đọc export ChatWidget từ `apps/web/src/features/chat/index.ts` khi build. Xem kiểu WidgetProps và Handoff trong [PatientChat.tsx](../../../apps/web/src/app/PatientChat.tsx). Chỉ gọi onHandoff bằng thẻ duy nhất sau HANDOFF. Widget phải bỏ phản hồi cũ và dùng lại request_id khi thử lại. Phần khung Web gỡ widget khi đổi người, phiên hoặc đăng xuất. [bookingTarget](../../../apps/web/src/app/bookingTarget.ts) đổi ngày sang giờ Việt Nam và chỉ đưa mã cần thiết vào URL. Bước 2 đối chiếu tài khoản, mã khoa, dịch vụ, bác sĩ, giờ, giá và chỗ trống với dữ liệu mới. Sao chép URL sang tab khác không mang theo trạng thái chuyển trang. Giữ chỗ cần thao tác xác nhận ở bước 3.

## Demo và đánh giá

```powershell
python -m training.prepare --demo
python -m training.split --demo
python -m training.train_intent --demo --tune
python -m training.prepare_specialty
python -m training.eval_conversations
```

Kết quả từng lượt và ca chỉ một bên đạt nằm tại `artifacts/demo/conversations.json`. Bộ 100 ca mô phỏng cố định ngày 20/05/2027, có sẵn khoa Mắt, dịch vụ, ngày khám 21/05, một mức phí 280.000 và bốn giờ. FAQ dùng dữ liệu giả. Cơ cấu 25 thường, 15 thiếu dấu, 15 mơ hồ, 20 hỏi chen, 10 ngoài phạm vi, 15 lỗi nguồn hoặc thẻ. Không dùng bộ này làm kiểm định độc lập.

| Lần đo | M0 | M2 demo | Thẻ sai | Ngoài phạm vi |
| --- | ---: | ---: | ---: | ---: |
| Trước sửa, e2225e0 | 99/100 | 98/100 | 0 | 10/10 |
| Sau sửa, aec40d2 | 100/100 | 100/100 | 0 | 10/10 |
| Hồi quy, 8de6a74 | 100/100 | 100/100 | 0 | 10/10 |

Trước khi sửa, cả hai nhầm câu nêu đồng thời hai khoa với FAQ. M2 còn nhầm câu “Bỏ hay giữ giá”. Thêm hỏi lại trước phân loại và chạy lại cùng bộ. Hai cấu hình đều đạt 100/100 trên các ca đã biết. Chưa thể kết luận M2 tốt hơn M0.

- Slot F1 và JGA so khoa, ngày, mốc giờ, trần phí và ưu tiên, gồm cả toán tử giờ và phí.
- Với ca có đáp án, Hit Rate@3 kiểm tra có ít nhất một thẻ được chấm 1 hoặc 2. NDCG@3 dùng điểm tuyến tính chia cho log₂(hạng + 1) và chuẩn hóa theo thứ tự lý tưởng. Top 1 so lịch đầu với đáp án. Bộ giả lập dùng nhãn có sẵn. Khi nghiệm thu cần hai người chấm độc lập.
- Web chỉ dùng sớm nhất hoặc rẻ nhất. [Thử nghiệm ngoại tuyến](../training/balanced.py) tính trung bình hai điểm, mỗi điểm giới hạn trong [0, 1]. Điểm giờ giảm từ 1 lúc 17h xuống 0 lúc 18h30. Điểm phí giảm từ 1 ở 200.000 đồng xuống 0 ở 300.000 đồng. Tính sau lọc, xếp trước khi làm tròn. Với bộ B, C, D, thêm E vẫn cho thứ tự C, B, D.

### SVM 2

[Nháp của Quân](../data/drafts/quan/) có 320 câu ý định, 56 câu khoa, 16 FAQ kèm 32 truy vấn và 33 ca. Chờ rà soát nguồn và nhãn. Chuyên khoa dùng thêm 52 câu nháp của Huy và 52 câu mô phỏng riêng. Chia theo 40 họ thành 112/16/32. Trên 32 câu kiểm tra thuộc 8 họ, từ điển trả đúng 9, hỏi lại 23, sai 0 câu và 0 họ, Macro-F1 0,3333. Trước khi phân biệt “mặt” với “mắt”, từ điển sai 4 câu thuộc một họ. Đây là kết quả hồi quy trên bộ nháp đã xem, cần bộ độc lập trước khi phát hành.

Đối chiếu Catalog trước. Khi chưa biết khoa, chỉ xét cụm tên dịch vụ đã duyệt. Thử từ điển rồi mới đến SVM 2 nếu đã bật. Đối chiếu mã và tên khoa 04–07 với Catalog. Chỉ ghi khoa sau xác nhận, chờ chọn lại khi bị từ chối. Không suy khoa từ triệu chứng.

Khi Hưng cung cấp `app.ml.encoder.encode`, đặt `ENCODER_VERSION` theo phiên bản MiniLM chung rồi chạy hai lệnh sau. Truyền `specialty=Specialty.from_model(model, encode, version, phrases)` vào hàm ghép dịch vụ ở trên với mô hình chuyên khoa, đúng phiên bản encoder và danh sách cụm dịch vụ đã duyệt. Để mặc định nếu chưa tích hợp.

```powershell
python -m training.train_specialty --encoder-version $env:ENCODER_VERSION
python -m training.eval_specialty --encoder-version $env:ENCODER_VERSION
```

Chưa có điểm MiniLM thật. Kiểm thử vector giả chỉ kiểm tra kích thước, chuẩn hóa, huấn luyện, ngưỡng và báo cáo.

### Ca tích hợp

Trên Gateway test riêng ở 127.0.0.1:18080, dùng Catalog mẫu Nội tổng quát, dịch vụ Khám nội tổng quát giá 150.000 đồng. Tạo ca tương lai từ 09h đến 10h, mỗi 10 phút, sức chứa 2. Đặt AI_LOCAL_SLOT_DATE dạng YYYY-MM-DD và AI_LOCAL_PATIENT_TOKEN của bệnh nhân thử vào môi trường. Chạy `python -m pytest tests/test_chat_stack.py -q` với PostgreSQL thử và M2 demo đã tạo. Không cấu hình ngày thì test bỏ qua.

1. Tìm lịch khám nội tổng quát ngày đã tạo. Kiểm tra ba thẻ đầu.
2. Gửi “Sau 9h”. Giờ đầu chuyển sang 09h10. Thẻ cũ trả 409.
3. Gửi “Chọn lịch thứ hai”. HANDOFF trả một thẻ 09h20. Gửi lại cùng yêu cầu nhận biên nhận cũ, chọn lại bằng yêu cầu mới bị chặn.
4. Từ apps/web chạy `npm test -- --maxWorkers=1` và `npm run build`. Đã kiểm tra riêng bước 2 trên Chrome 1440, 390 và 320 px với dữ liệu chuyển trang mô phỏng và API thật trong Docker. Không tự giữ chỗ khi tải lại hoặc quay lại.

Khi có dữ liệu thử và token còn hiệu lực, đặt `AI_LOCAL_BENCHMARK=1` rồi chạy `python -m pytest tests/test_chat_stack.py -q -s` để đo thêm 200 lượt sau 20 lượt làm nóng. Lần thử trên máy phát triển với M2 demo cho p95 134 ms và RAM đỉnh tiến trình kiểm thử 201,2 MB. FastAPI chạy trong tiến trình, gọi dịch vụ nghiệp vụ Docker qua Gateway. Phép đo chưa gồm giao diện, MiniLM hoặc chỉ mục FAQ thật.

Đã thử PostgreSQL 18 cục bộ và đọc SELECT 1 qua hai URL Neon. Tài khoản Neon thiếu quyền CREATE SCHEMA trên ai_db nên chưa xác minh migration online. Không chạy DDL trong public thay thế. Chưa demo xuyên suốt bằng widget thật.
