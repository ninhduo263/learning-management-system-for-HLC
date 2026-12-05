# Email thông báo

Đặt các biến dưới đây trong `.env` (cùng thư mục `docker-compose.yml`) rồi chạy `docker compose up -d backend`. Để trống `SMTP_HOST` thì hệ thống không gửi email nào.

| Biến | Ý nghĩa |
|---|---|
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | Máy chủ SMTP. Cổng 465 thì tự dùng SSL |
| `SMTP_USER`, `SMTP_PASSWORD` | Tài khoản gửi. Với Gmail dùng App Password, không dùng mật khẩu đăng nhập |
| `MAIL_FROM` | Tên và địa chỉ người gửi, ví dụ `HLC System <no-reply@hlcvn.com.vn>` |
| `SECURITY_ALERT_EMAILS` | Người phụ trách an ninh / kiểm toán, cách nhau bởi dấu phẩy |

## Khi nào gửi

| Sự kiện | Gửi tới |
|---|---|
| Super Admin đăng nhập (kèm lý do, IP) | Người phụ trách an ninh, chủ tài khoản |
| Tạo / đặt lại mật khẩu / vô hiệu hóa / mở lại Admin vận hành | Người phụ trách an ninh, chủ tài khoản |
| Chạy break-glass | Người phụ trách an ninh |
| Tự đổi mật khẩu | Chủ tài khoản |
| Admin đặt lại mật khẩu thành viên | Thành viên |

- Email không bao giờ chứa mật khẩu, mật khẩu tạm hay mã xác thực.
- Địa chỉ giữ chỗ (`@hlc.local`, `@administrator.com`, `@example.com`...) bị bỏ qua.
- Thư gửi ở nền. SMTP lỗi thì thao tác vẫn thành công, lỗi ghi trong log backend (`docker compose logs backend | grep MailService`).
