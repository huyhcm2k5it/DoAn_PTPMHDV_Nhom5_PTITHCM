# Bàn khám và điều trị — Huy

Màn 06 Bàn khám và 07 Chỉ định/kê đơn được triển khai theo bộ Web UI của nhóm. Dữ liệu và thao tác phải tuân theo API, không dựng trạng thái nghiệp vụ theo ảnh mẫu.

## Route và hợp đồng

| Màn               | Route                                                         | API                                                                            |
| ----------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Bàn khám          | `/doctor/clinical`                                            | CL-001 danh sách/poll; CL-002 nhận vé; CL-003 chi tiết; CL-004 lưu nháp        |
| Chỉ định/kê đơn   | `/doctor/treatment?visitId=UUID` hoặc Tiếp tục chỉ định       | CA-005/006; CL-005 LAB; CL-006/007/008 toa nháp; CL-010 ký khám; CL-009 ký toa |
| Bệnh án/toa đã ký | Tab Lịch sử khám; `/patient/medical-records?patientId=UUID`   | CL-011, lọc SIGNED và FINAL                                                    |
| Kết quả LAB       | Tab Kết quả xét nghiệm; `/patient/lab-results?patientId=UUID` | DI-013, lọc PUBLISHED                                                          |

`ClinicalRoute` nhận ticketId, doctorId, ticketVersion (hoặc expectedTicketVersion) từ tiếp nhận. CL-002 chỉ gửi ba trường này; không gửi patientId tự nhập. URL không cấp quyền khám. Backend kiểm tra vé, bác sĩ và grant.

Host truyền `patientApi` vào ClinicalRoute. Màn đọc PT-004 theo đúng patientId do worklist/chi tiết Clinical trả về để hiện họ tên, giới tính, ngày sinh và tuổi theo lịch Việt Nam. Chỉ gọi tối đa ba request nhân khẩu đồng thời, hủy request khi rời màn, không lưu hồ sơ vào localStorage. Làm mới tải lại quyền đọc; 403 hoặc ID trả về không khớp sẽ bỏ dữ liệu tên đã tải. Patient service phải cấu hình scoped read cho bác sĩ đúng lượt; FE không thay thế kiểm quyền này. Khi API chưa cho đọc, hiển thị rõ chưa lấy được thông tin, không bịa tên/tuổi hoặc dùng tài khoản nhân viên khác để đọc hộ.

Số 01, 02… bên trái là thứ tự dòng trên trang, không phải số gọi khám do Appointment cấp. Các mã BN/XN/TOA và sinh hiệu trong PDF không được tạo từ UUID hoặc điền cứng vào dữ liệu thật. API chưa cấp trường nào thì chưa thể hiển thị trường đó như dữ liệu đã xác nhận.

`ClinicalFeature` nhận api, session và tùy chọn selectedTicket, initialVisitId, initialView, diagnosticApi, patients. `patients` là bản đồ nhân khẩu do host lấy hợp lệ. Khi thiếu, hiện mã hồ sơ; không tự điền tên, tuổi, dị ứng hoặc sinh hiệu. Clinical API hiện chưa trả các trường này. Patient PT-004 xác nhận quyền qua API nội bộ Clinical/Diagnostic trước khi trả nhân khẩu tối thiểu. Browser chỉ gọi Patient qua gateway; không gọi route `/internal`, không dùng quyền của tài khoản khác và không tự điền tên/tuổi.

## Quy tắc nghiệp vụ

1. Bàn khám chia Chờ nhận (waitingTickets/waitingTotal) và Đã nhận (items/total). Vé chỉ thuộc bác sĩ đăng nhập, người bệnh còn active; CALLED hiển thị trước, không dùng thứ tự dòng làm số gọi khám. Ngày/trạng thái chỉ lọc lượt đã nhận, ngày theo Asia/Ho_Chi_Minh. Chọn vé để đối chiếu họ tên/ngày sinh qua PT-004 trước khi nhận. Nhận khám trả 202/PENDING. Poll CL-001 bằng operationId. Chỉ ACCEPTED có visitId mới mở lượt và cập nhật URL; REJECTED hiển thị lý do. Khám quay lại cũng cần nhận vé và xác nhận từ Appointment, không tự đổi RETURN_READY/WAITING_RETURN thành IN_PROGRESS. Khi kết nối Patient API mà chưa xác minh được họ tên, chưa mở biểu mẫu ghi khám/kê đơn. Giao diện bác sĩ dùng thanh điều hướng ngang; bố cục bệnh nhân/nhân viên giữ theo phần của chủ sở hữu.
2. Bệnh án gửi đủ bốn trường và expectedVersion. SIGNED chỉ đọc. Giữ nội dung khi poll LAB, lỗi mạng hoặc 409; chỉ bỏ bản nhập khi người dùng xác nhận. Không chuyển lượt khi thao tác lưu chưa rõ kết quả.
3. Danh mục lấy ACTIVE từ Catalog. CL-005 gửi testId/revision. Không tự tính phí hay đánh dấu đã trả tiền. Poll CL-003 khi registry PENDING hoặc CREATED để nhận kết quả về.
4. REJECTED chưa kết thúc nghĩa vụ LAB. Tạo lại dùng replacesRequestId và expectedSourceVersion do server cung cấp; không tự sửa registry cũ.
5. Ký khám chỉ khi IN_PROGRESS, có chẩn đoán đã lưu, không còn LAB chưa xử lý, chỉ định chưa gửi hoặc toa đang sửa. Chỉ PUBLISHED/CANCELLED/SUPERSEDED kết thúc nghĩa vụ LAB. Backend kiểm tra lại tất cả điều kiện.
6. CL-010 ký kết luận và CL-009 đưa toa sang FINAL là hai thao tác riêng, có xác nhận và kết quả riêng. Không ký toa thứ hai nếu lượt đã có FINAL. Toa FINAL chỉ đọc; nhà thuốc nhận qua backend/message queue.
7. Hủy LAB kiểm tra chưa từng lấy mẫu, chưa thu hoặc đã thu xong và không có settlement đang đối soát rồi gọi DI-012 kèm lý do và expectedVersion. Hủy không đồng nghĩa hoàn tiền thành công; trạng thái hoàn tiền do Billing cập nhật.

## Phiên và an toàn thao tác

Host cung cấp JWT transport và Identity lease. Feature chỉ gọi `/api/v1`, không kết nối DB/RabbitMQ/Redis từ browser. Không chứa private key, mật khẩu backend hoặc token cố định.

```tsx
const api = createClinicalApi(runtime.transport, {
  authorizationLease: (action) => runtime.session!.lease!(action),
});
<ClinicalFeature
  api={api}
  diagnosticApi={diagnosticApi}
  session={runtime.session}
/>;
```

CL-009/010/011 lấy lease mới và gắn X-Authorization-Lease. Callback chỉ được bỏ qua khi transport đã gắn lease tập trung; server vẫn yêu cầu quyền. Mất phản hồi dùng lại cùng body và Idempotency-Key, không tạo giao dịch mới. Bản poll cũ không ghi đè phiên bản vừa được server xác nhận. Lỗi và correlationId được hiển thị, không giả thành công.

LeaveGuard bảo vệ liên kết và đóng/tải lại trang. Không cam kết chặn đầy đủ nút back trong cùng lịch sử SPA. Không lưu nội dung khám vào localStorage.

## Bàn giao và kiểm tra

MedicalHistory, SignedPrescription và PublishedLabResults phục vụ 05.06–05.07. Develop đã có AppointmentRecords của Quân ghép theo lịch; giữ component đó. Hai route riêng của Huy xem theo hồ sơ, có ba tab và đường quay lại lịch giữ patientId. Trang Đơn thuốc dùng prescriptionsOnly để không lẫn nội dung bệnh án. Không có kết quả một trang không đồng nghĩa cả hồ sơ không có dữ liệu.

Menu bệnh nhân phân biệt Đơn thuốc (`/patient/medical-records`) và Trạng thái cấp thuốc (`/patient/medications`). Mỗi toa đã ký có liên kết sang trạng thái cấp thuốc, truyền đúng `prescriptionId` và `patientId`; không yêu cầu người dùng chép mã toa. Liên kết này chỉ hiện trong ngữ cảnh bệnh nhân. Backend tiếp tục kiểm tra quyền truy cập hồ sơ và toa.

Khi bệnh án đã SIGNED, nội dung khám hiển thị dạng văn bản chỉ đọc và nút tiếp tục chuyển thành Xem chỉ định và toa thuốc. Khi toa đã FINAL, màn điều trị hiển thị bản toa để đọc/in, ẩn các ô nhập và nút ký lại. Chỉ định LAB đã gửi vẫn được hiển thị; các thao tác tạo chỉ định mới được ẩn trên lượt đã ký. Trạng thái cấp phát được đọc từ Pharmacy, không suy ra từ thông báo ký toa thành công.

Ở lượt đã ký, tab Lịch sử khám giải thích quyền đọc hồ sơ trong lượt đang điều trị và dẫn về bệnh án hoặc toa của lượt đang xem. Tab này không gọi CL-011 từ ngữ cảnh lượt đã kết thúc. Trong lượt chưa ký, lịch sử vẫn đọc CL-011 qua lease và quyền hiện tại do backend kiểm tra.

Chạy `npm ci`, `npm run typecheck`, `npm test`, `npm run build` trong `apps/web`. Kiểm thử Huy tại `tests/huy-workspaces.test.tsx`, `tests/huy-clinical-regression.test.tsx` và `tests/huy-treatment-regression.test.tsx`. Các màn và bài kiểm tra dùng chung React và dependencies của web.

Fixture chỉ dành cho kiểm thử. Nghiệm thu online cần tài khoản thật, grant/projection, migration và dữ liệu nhóm. Build và fixture UI không chứng minh RabbitMQ/DB online đã thông suốt.

## Điều hướng và lượt khám đang chọn

`ClinicalRoute` đồng bộ chuyển Bàn khám/Chỉ định với router; `visitId` được giữ trên URL khi đã chọn lượt. Menu bên trái, vị trí ở thanh trên và tiêu đề trang phải cùng màn. Khi mở Chỉ định mà chưa chọn lượt, giao diện hiển thị hướng dẫn và nút về Bàn khám; không tự chọn người bệnh hoặc tạo lượt mới. Tab Chờ nhận hiển thị vé FIRST/RETURN từ Appointment đã đồng bộ vào Clinical. Tab Đã nhận hiển thị các lượt khám được phân công cho bác sĩ. Nhận vé RETURN tiếp tục lượt khám cũ qua cơ chế claim của Appointment.

Đổi lượt trong cùng màn giữ bộ lọc và phân trang, chỉ tải chi tiết lượt mới; không dựng lại toàn bộ worklist. Back/forward đồng bộ lựa chọn theo `visitId` trên URL. Khi chỉ xem toa FINAL của lượt SIGNED, dùng snapshot thuốc trên toa, không gọi thêm danh mục thuốc/xét nghiệm phục vụ chỉnh sửa.

Lưu/xóa/ký toa chỉ cập nhật chi tiết lượt; không tải lại hàng chờ vì các thao tác này không đổi trạng thái lượt khám. Gửi LAB hoặc ký kết luận vẫn cập nhật cả hàng chờ. Lịch sử khám lấy trang, tổng số và các nội dung đã ký trong cùng một câu SQL; kiểm tra chủ hồ sơ/quyền bác sĩ và lease vẫn chạy trước khi đọc hoặc dùng cache.

Mỗi nút ký có hướng dẫn gắn bằng `aria-describedby`: chẩn đoán chưa lưu, LAB chưa kết thúc, chưa nhận lượt quay lại, toa chưa lưu, kết luận chưa ký hoặc yêu cầu chưa được xác nhận. Luồng có thuốc: soạn thuốc/liều/số lượng → lưu toa nháp → ký kết luận → ký toa. Không mở khóa ký khi còn thiếu điều kiện backend.

## Dữ liệu và điều hướng 25/11/2026

Clinical/Diagnostic chỉ hiển thị thông tin API cung cấp. Không tự điền dị ứng/sinh hiệu hay tên bác sĩ mẫu. Chọn SELF/OTHER giữ trên URL, hồ sơ không thuộc danh sách owner không tự đổi sang người khác. Parent AppointmentRecords của Quân cung cấp view theo lịch; các trang riêng đọc tất cả dữ liệu đã ký/công bố theo hồ sơ. Migration Clinical không còn cờ seed-demo; importer chỉ nhận export có căn cứ từ owner.

## Tải thông tin người bệnh và nhận khám lại

Hồ sơ đang chọn được tải trước các dòng còn lại, tối đa ba yêu cầu Patient cùng lúc. Các ID còn trong danh sách giữ nguyên yêu cầu đang chạy khi đổi thứ tự hoặc bổ sung dòng. Phản hồi sai ID hoặc đã hủy không được hiển thị. Thông tin đã đọc được dùng lại trong component của cùng tài khoản, tối đa 100 hồ sơ; khi lên lịch tải tiếp sẽ loại bản nhớ quá 60 giây. Nút làm mới xóa phần nhớ này và đọc lại quyền/dữ liệu từ API. Đổi tài khoản hủy các yêu cầu cũ và tạo lại workspace. Danh sách hiện dùng API Patient riêng từng ID; API lấy thông tin theo lô cần thống nhất thêm với owner Patient.

Theo dõi nhận lượt và LAB chạy tuần tự, tạm dừng khi tab ẩn và đọc lại khi tab hiện. Chỉ định đang tạo (PENDING) được kiểm tra sau mỗi 2 giây; khi đã tạo và chờ xử lý (CREATED), nhịp đọc là 5 giây sau khi request trước hoàn tất. Lỗi tạm thời làm giãn nhịp tối đa 30 giây; lỗi quyền/kết thúc nghiệp vụ dừng theo dõi tương ứng. Nội dung bệnh án đang nhập tiếp tục được giữ khi nhận trạng thái LAB mới. Chuyển tab Chờ nhận/Đã nhận dùng hai danh sách của cùng phản hồi worklist; đổi bộ lọc, trang hoặc làm mới mới yêu cầu worklist tiếp.

Danh mục thuốc và xét nghiệm tải độc lập, mỗi phần dùng được ngay khi API tương ứng hoàn tất. Khi kết luận đã ký, chỉ dùng snapshot toa và kết quả đã có, không gọi danh mục phục vụ chỉnh sửa. Hàng chờ có vùng cuộn riêng; biểu mẫu khám chia hai cột khi web đủ rộng, giữ thứ tự đọc và một cột khi hẹp. Trong shell bác sĩ đã có menu Bàn khám/Chỉ định, công tắc điều hướng trùng trong nội dung được ẩn; feature dùng độc lập vẫn có công tắc riêng. Các thay đổi giao diện không thêm dữ liệu giả hoặc đổi điều kiện ký.

Sau LAB công bố hoặc hủy, lượt có thể ở RETURN_READY/WAITING_RETURN. Bác sĩ chọn vé RETURN trong Chờ nhận rồi nhận khám để tiếp tục đúng visitId cũ. Khi chưa nhận lại, API chặn chỉ định tiếp bằng VISIT_NOT_ACTIVE. Hủy LAB đã thu tiền trả PENDING_SYNC, sau đó Billing tạo yêu cầu hoàn REQUESTED. Thu ngân thực hiện hoàn mô phỏng tại BI-008, Diagnostic nhận kết quả SUCCEEDED/FAILED qua sự kiện Billing.

Tên người bệnh trên màn điều trị bắt đầu tải cùng chi tiết lượt khám khi worklist đã có patientId, tránh chờ tuần tự hai API. Loading dùng vùng skeleton có `role=status`/`aria-busy`, giữ nhãn trạng thái bằng chữ và tôn trọng reduced motion. Các bảng, nút và thông tin người bệnh dùng cùng hệ màu; không thêm ảnh hồ sơ giả hoặc sinh hiệu khi API chưa cung cấp.
