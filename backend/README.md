# Backend LOADPOOL

Khung API Node.js/Express cho Render và MongoDB. Đây là nền tảng phát triển, **chưa sẵn sàng triển khai cho người dùng thật**. Giao diện hiện tại vẫn là bản xem thử và chưa gọi API này.

## Chạy tại máy

Yêu cầu Node.js 22 trở lên và MongoDB đang chạy hoặc MongoDB Atlas. Trong thư mục này:

1. Chạy `npm install`.
2. Sao chép `.env.example` thành `.env`, điền `MONGODB_URI`, `MONGODB_DB` và `FRONTEND_ORIGINS` (các origin đầy đủ, cách nhau bằng dấu phẩy, không có dấu `/` cuối).
3. Chạy `npm run dev`. Kiểm tra `GET http://localhost:3000/health`.
4. Chạy `npm test` để kiểm tra luồng xác thực và phân quyền với dữ liệu giả lập.

Không đưa `.env`, mật khẩu hoặc URI có thông tin xác thực vào Git. Backend chỉ khởi động sau khi kết nối và tạo chỉ mục MongoDB thành công.

## API hiện có

| Phương thức | Đường dẫn | Mục đích |
| --- | --- | --- |
| GET | `/health` | Kiểm tra API và kết nối MongoDB |
| POST | `/api/auth/register` | Tạo tài khoản `farmer`, `merchant`, hoặc `driver` với `name`, `phone`, `password`, `role` |
| POST | `/api/auth/login` | Nhận token phiên với `phone`, `password` |
| GET | `/api/auth/me` | Xem tên và vai trò của phiên |
| POST | `/api/auth/logout` | Thu hồi phiên hiện tại |
| POST | `/api/auth/password` | Đổi mật khẩu bằng mật khẩu hiện tại; vô hiệu hóa các phiên cũ |
| GET | `/api/admin/users` | Admin xem tối đa 100 tài khoản, chỉ gồm ID, tên và vai trò |
| GET | `/api/harvests` | Nông dân xem nguồn hàng của mình; thương lái xem hàng còn trống và hàng mình đã giữ; admin xem hàng còn trống |
| POST | `/api/harvests` | Nông dân đăng nguồn hàng với `crop`, `quantityKg`, `location`, `harvestDate` (YYYY-MM-DD) |
| POST | `/api/harvests/:id/reserve` | Thương lái giữ chỗ một nguồn hàng còn trống |
| POST | `/api/assist/voice` | Nông dân gửi âm thanh để nhận bản nháp; không tự tạo đơn |
| POST | `/api/assist/distance` | Nông dân hoặc tài xế tính quãng đường theo địa chỉ |

Các API bảo vệ yêu cầu `Authorization: Bearer <token>`. Mật khẩu tối thiểu 12 ký tự, được băm bằng scrypt; token ngẫu nhiên được băm trước khi lưu, có hạn 8 giờ và được kiểm tra hạn tại mỗi yêu cầu. Các số điện thoại hiện yêu cầu 10 chữ số, bắt đầu bằng 0. Chưa xác minh quyền sở hữu số điện thoại. Giữ chỗ sử dụng cập nhật điều kiện trong MongoDB để một nguồn hàng chỉ được giữ bởi một thương lái; đây chưa phải xác nhận mua bán hay thanh toán, chưa có quy trình hủy giữ chỗ hoặc liên hệ.

Danh sách nguồn hàng trả tối đa 100 mục mỗi lần và có `nextCursor`; truyền giá trị này qua tham số `cursor` để xem trang tiếp theo. Quyền xem vẫn được kiểm tra cho mỗi yêu cầu.

Khi đăng nguồn hàng, client có thể gửi header `Idempotency-Key` là UUID v4 và dùng lại mã đó khi gửi lại cùng nội dung. Trong phạm vi cùng tài khoản, hai yêu cầu cùng mã và nội dung chỉ tạo một nguồn hàng; dùng cùng mã cho nội dung khác trả lỗi 409. Giao diện hiện lưu mã yêu cầu đang chờ trong sessionStorage của tab, và xóa sau khi nhận phản hồi thành công. Bản ghi cũ hoặc client không gửi header vẫn được hỗ trợ.

Đổi mật khẩu yêu cầu phiên đăng nhập hợp lệ, `currentPassword` và `newPassword`. Sau khi thay đổi thành công, mọi phiên trước đó không còn hợp lệ. Chức năng này không thay thế quy trình khôi phục mật khẩu khi người dùng quên mật khẩu cũ.

Khi chạy frontend qua HTTP trên localhost, trang tài khoản có thể đăng ký và đăng nhập thử nghiệm để dùng chức năng nguồn hàng. Khi triển khai, cấu hình URL công khai của API Render trong `js/api-config.js` và origin frontend trong `FRONTEND_ORIGINS`. Phiên hiện lưu token ở sessionStorage cho bản thử nghiệm; cần hoàn thiện bảo vệ XSS và lựa chọn cơ chế phiên trước khi dùng thật. Các trang còn lại vẫn sử dụng dữ liệu mô phỏng.

Đăng ký công khai không thể chọn vai trò admin. Để tạo admin đầu tiên, chạy `npm run create-admin` trong môi trường tin cậy với `ADMIN_NAME`, `ADMIN_PHONE`, `ADMIN_PASSWORD` và các biến MongoDB đã được thiết lập. Không ghi mật khẩu vào mã nguồn, lịch sử shell hoặc log; xóa các biến admin sau khi sử dụng. Script chỉ tạo tài khoản mới, không nâng quyền tài khoản đã tồn tại.

## Cấu hình Render

Tạo Web Service với root directory `backend`, build command `npm ci`, start command `npm start`, health check path `/health`. Đặt `NODE_ENV=production`, `MONGODB_URI`, `MONGODB_DB` và `FRONTEND_ORIGINS` trong môi trường Render. Danh sách origin phải là HTTPS và chỉ chứa origin Vercel đáng tin cậy; thiết lập MongoDB Atlas network access phù hợp. Render cung cấp `PORT` và API lắng nghe trên `0.0.0.0`.

Frontend Vercel dùng `vercel.json` và `scripts/build-frontend.cjs` để chỉ xuất các trang, CSS, JavaScript và ảnh vào `dist`; không xuất backend hoặc tệp môi trường. Đặt biến môi trường build `PUBLIC_API_BASE_URL` trên Vercel bằng origin HTTPS công khai của API Render (không có dấu / cuối), sau đó redeploy. Biến này là địa chỉ công khai, không được chứa bí mật. Đặt chính xác origin Vercel vào `FRONTEND_ORIGINS` ở Render. File `render.yaml` là cấu hình Blueprint tùy chọn; cần cung cấp biến bí mật trực tiếp trong Render, không commit. Đây là cấu hình chuẩn bị, chưa phải triển khai đã kiểm thử.

Để dùng giọng nói, cấu hình `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` và `ANTHROPIC_MODEL` ở backend. Âm thanh được gửi tới OpenAI, văn bản được gửi tới Anthropic; kết quả là gợi ý cần người dùng kiểm tra. Để tính đường, bật Google Routes API và cấu hình `GOOGLE_MAPS_API_KEY` ở backend. Khi thiếu khóa, API trả thông báo chưa cấu hình. Giới hạn giọng nói 4 MB, trình duyệt cần cấp quyền micro và môi trường bảo mật (HTTPS hoặc localhost). Các dịch vụ có thể phát sinh phí theo nhà cung cấp.

## Trước khi vận hành

- Kết nối các chức năng còn lại với API; giao diện lựa chọn vai trò xem thử vẫn chỉ dùng sessionStorage và không bảo vệ quyền.
- Thống nhất quy trình tạo/thu hồi admin, xác minh số điện thoại, khôi phục mật khẩu, khóa tài khoản và kiểm tra bảo mật.
- Chọn cách quản lý token phía frontend, chống XSS, quản lý hết phiên và lưu trữ phù hợp; không đưa token vào URL.
- Thay bộ giới hạn yêu cầu lưu trong bộ nhớ bằng giải pháp chia sẻ giữa các instance, có chính sách bảo vệ đăng nhập phù hợp.
- Xây dựng API nghiệp vụ đơn, chuyến, ghép hàng; kiểm tra quyền và quyền sở hữu trên từng bản ghi ở máy chủ.
- Thiết lập backup/khôi phục, logging không chứa bí mật, giám sát, kiểm thử MongoDB thực, kiểm thử bảo mật và quy trình triển khai.
