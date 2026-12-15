# Công an số · Phường Hòa Bình (Full-Stack Platform)

Hệ thống gồm **Backend API (Node.js thuần, không phụ thuộc thư viện ngoài)**, **App Người dân (`/app`)** và **Web Quản lý Cán bộ (`/admin`)**, áp dụng **Mô hình phân quyền chuẩn hóa V2 (RBAC + ABAC + DTO Projection)** đạt **10/10 ca kiểm thử OWASP**.

## Chạy thử trên máy cá nhân (Local)

```bash
npm start
```

Mở trình duyệt:
- Trang chọn cổng: `http://127.0.0.1:4173/`
- App Người dân: `http://127.0.0.1:4173/app`
- Web Quản lý Cán bộ: `http://127.0.0.1:4173/admin`

Chạy bộ 10 ca kiểm thử phân quyền OWASP V2:
```bash
npm test
```

## Tài khoản thử nghiệm (Mật khẩu chung: `123456`)
- **App Người dân (`/app`):** `lan` (Chị Lan – Tổ 3), `nam` (Anh Nam – Tổ 3), hoặc chế độ **Khách**.
- **Web Quản lý (`/admin`):** `admin` (Quản trị đơn vị), `minh` (CSKV Tổ 3, 4), `huong` (CSKV Tổ 3, 5).

## Đưa lên mạng để người dân truy cập online (GitHub + Render miễn phí)
> **Lưu ý:** GitHub Pages chỉ chạy trang tĩnh (không chạy được Backend Node.js). Để cả **Web Quản lý (`/admin`)**, **App Người dân (`/app`)** và **Backend API (`/api/...`)** cùng hoạt động online có HTTPS:

1. Tạo một repository mới trên [GitHub](https://github.com/new) (ví dụ `cong-an-so-platform`).
2. Tải toàn bộ thư mục `cong-an-so-platform` lên repository đó (bằng **Upload files** trên GitHub Web hoặc dùng `git push`).
3. Đăng nhập [Render.com](https://render.com) bằng tài khoản GitHub → chọn **New +** → **Blueprint** (hoặc **Web Service**) → chọn repo `cong-an-so-platform`.
4. Render sẽ tự đọc file `render.yaml` và triển khai lệnh `node backend/server.js`. Sau ~1 phút bạn sẽ nhận được đường dẫn HTTPS công khai (ví dụ `https://cong-an-so-phuong-hoa-binh.onrender.com`):
   - Đường dẫn App Người dân (dùng để in áp phích QR): `https://<ten-app>.onrender.com/app`
   - Đường dẫn Web Quản lý Cán bộ: `https://<ten-app>.onrender.com/admin`
5. *(Tùy chọn)* Thêm biến môi trường `GEMINI_API_KEY` trên Render để Trợ lý ảo dùng mô hình LLM Gemini kết hợp dữ liệu sống của phường.
