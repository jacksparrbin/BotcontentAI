# Tổng Hợp Logic & Kiến Trúc Content Bot (X & Telegram)

Tài liệu này tóm tắt toàn bộ logic xử lý, các cải tiến quan trọng và cách vận hành của hệ thống bot mà chúng ta đã xây dựng.

## 1. Luồng Dữ Liệu (Content Pipeline)
Hệ thống hoạt động theo quy trình khép kín:
1.  **Crawl (Cào tin)**: 
    - `Telegram Crawler`: Nghe tin nhắn real-time từ các channel Telegram (GramJS).
    - `Twitter Crawler`: Quét định kỳ các profile X (Puppeteer).
    - `Manual`: Bài đăng được thêm thủ công qua lệnh `/add`.
2.  **Process (Xử lý AI)**: 
    - `DeepSeek API`: Tóm tắt, dịch sang 3 ngôn ngữ (Việt, Anh, Nhật) và thêm Hashtag phù hợp.
    - `Media Downloader`: Sử dụng `yt-dlp` để tải video/ảnh từ link gốc về máy (lưu vào `data/downloads`).
3.  **Approve (Duyệt tin)**: 
    - Admin duyệt bài qua bot Telegram. Bài nào được `Approve` mới đi tiếp.
4.  **Publish (Đăng bài)**:
    - `Telegram Publisher`: Đăng bài lên kênh Telegram đích trước.
    - `Twitter Publisher`: Đăng bài lên X sau đó 5 phút (để tránh bị coi là spam).

---

## 2. Các Cải Tiến Quan Trọng (Vừa hoàn thành)

### A. Cô lập trình duyệt (Browser Isolation)
- **Vấn đề cũ**: Crawler và Publisher chung 1 tab, dẫn đến việc đang soạn tweet thì bị Crawler nhảy sang trang khác làm lỗi.
- **Giải pháp**: Tách riêng 2 Tab (`crawler` và `publisher`). Mỗi thằng chạy độc lập nhưng dùng chung 1 session (Cookie/Login) để tiết kiệm tài nguyên và an toàn hơn.

### B. Cơ chế Đăng nhập Dự phòng (Login Fallback)
- **Cấp độ 1**: Dùng `auth_token` (Cookie) để vào thẳng X.com mà không bị xác minh.
- **Cấp độ 2**: Nếu Cookie hết hạn, bot tự động dùng `Username` + `Password` để login lại và lưu Cookie mới.
- **Cấp độ 3**: Hỗ trợ xác minh qua `Email` nếu X yêu cầu.

### C. Ưu tiên Nội dung (Priority Logic)
- **Media First**: Hệ thống tự động đẩy các bài có ảnh/video lên đầu hàng đợi để đăng trước, giúp kênh có tương tác tốt hơn.
- **Fair Scheduling**: Các bài đăng cũ vẫn được giữ thứ tự nếu không có bài media mới chèn vào.

### D. Hệ thống Chống treo (Anti-Freeze)
- Tự động nhận diện màn hình "Logo X" (Splash Screen) bị kẹt do mạng chậm.
- Thực hiện **Hard Reload** hoặc **Restart Browser** hoàn toàn nếu phát hiện trang không tải được UI sau một khoảng thời gian nhất định.

---

## 3. Quản lý Tài nguyên & Lỗi
- **Media Cleanup**: File video/ảnh sau khi đăng xong 100% (cả trên Tele và X) sẽ được tự động xóa khỏi ổ cứng để không làm đầy VPS.
- **Error Logs**: Mỗi khi lỗi, bot tự chụp ảnh màn hình (`data/error-*.png`) và gửi thông báo ALERT chi tiết qua Telegram.
- **Telegram Alert Fallback**: Nếu tin nhắn báo lỗi có ký tự đặc biệt gây lỗi Markdown, bot tự chuyển sang dạng văn bản thuần để chắc chắn Admin nhận được tin.

---

## 4. Hướng dẫn Vận hành
- **Khởi động/Dừng**: Dùng lệnh PM2 (`pm2 start content-bot`, `pm2 stop`, `pm2 restart`).
- **Xem Log**: `pm2 logs content-bot` (Xem các bước bot đang thực hiện).
- **Cập nhật Cookie**: Nếu login tự động thất bại nhiều lần, cập nhật mã `auth_token` mới nhất vào file `.env`.

---
*Tài liệu này được tổng hợp để hỗ trợ việc kiểm tra và bảo trì định kỳ.*
