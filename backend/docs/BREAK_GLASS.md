# Super Admin khẩn cấp và break-glass

- **Admin vận hành** (`systemRole = Admin`): công việc hằng ngày. Không đổi được cấu hình bảo mật, không đặt lại mật khẩu Admin khác.
- **Super Admin khẩn cấp** (`isSuperAdmin = true`): chỉ để khôi phục truy cập. Mỗi lần đăng nhập phải nhập lý do, có nhật ký mà mọi Admin xem được ở **Tài khoản & bảo mật**.
- Không API nào tạo, đặt lại hay cấp quyền Super Admin. Chỉ người phụ trách hạ tầng có quyền vào máy chủ làm được, bằng lệnh dưới đây.

## Lệnh (chạy ở thư mục dự án trên máy chủ)

```bash
docker compose exec backend node dist/cli/break-glass.js create --username sa.nguyenvana --email a@example.com --operator "Họ tên người chạy" --reason "Khởi tạo"
docker compose exec backend node dist/cli/break-glass.js reset   --username sa.nguyenvana --operator "..." --reason "..."
docker compose exec backend node dist/cli/break-glass.js disable --username sa.nguyenvana --operator "..." --reason "..."
```

Mật khẩu tạm chỉ in ra một lần và phải đổi ở lần đăng nhập đầu.

## Quy trình

1. Xác minh danh tính người yêu cầu qua kênh khác với kênh gửi yêu cầu. Người giữ tài khoản không tự duyệt cho mình.
2. Chạy lệnh, chuyển mật khẩu tạm qua kho bí mật, không gửi qua chat hay email.
3. Đăng nhập, đổi mật khẩu, lưu lại vào kho bí mật.
4. Một người khác rà soát nhật ký, xác nhận tài khoản đã về trạng thái bảo vệ.

## Trước khi vận hành chính thức

- **MFA chưa có**, cần bổ sung (TOTP cho tài khoản Admin và Super Admin).
- Thông báo ra ngoài (email / chat) chưa có; hiện rà soát qua nhật ký trong giao diện.
