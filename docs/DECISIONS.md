# Quyết định kỹ thuật

Mỗi mục: bối cảnh → lựa chọn → lý do. Agent thêm mục mới ở cuối, đánh số tiếp.
Muốn đổi một quyết định đã có thì thêm mục mới ghi "thay thế D-xxx", không sửa mục cũ.

## D-001 – Monorepo bằng pnpm workspace + Turborepo
- Bối cảnh: 3 app và 2 package cần dùng chung type và logic.
- Lựa chọn: pnpm workspace, Turborepo chạy task song song và cache.
- Lý do: phổ biến trong team frontend, cấu hình nhẹ, CI nhanh nhờ cache.

## D-002 – Package nội bộ dạng just-in-time (export source TS)
- Bối cảnh: shared-types và realtime-client được 3 app import.
- Lựa chọn: `exports` trỏ thẳng tới `src/index.ts`; Next.js dùng `transpilePackages`;
  server bundle bằng tsup.
- Lý do: không cần bước build riêng cho package, sửa package thấy ngay ở app,
  lint/typecheck/test không phải chờ build.

## D-003 – TypeScript strict + noUncheckedIndexedAccess, cấm any
- Lý do: project dùng để chứng minh chất lượng code; bắt lỗi truy cập mảng/map sớm.

## D-004 – Tiền lưu số nguyên đồng VND
- Bối cảnh: tính doanh thu, AOV, lợi nhuận.
- Lựa chọn: `Int`, đơn vị đồng; định dạng hiển thị ở frontend bằng `Intl.NumberFormat('vi-VN')`.
- Lý do: tránh sai số dấu phẩy động; VND không có phần lẻ.

## D-005 – Schema Zod là nguồn gốc của type
- Lựa chọn: viết schema Zod, type lấy bằng `z.infer`; không viết tay type trùng lặp.
- Lý do: một nguồn duy nhất cho cả kiểm tra runtime (server) và type (client).

## D-006 – Envelope sự kiện không lặp tên sự kiện
- Lựa chọn: `{ seq, ts, payload }`; tên sự kiện là tên kênh Socket.IO.
  Riêng `sync:since` trả `{ event, envelope }` để client phát lại đúng handler.
- Lý do: tránh dữ liệu thừa và khả năng hai thông tin lệch nhau.

## D-007 – Hash mật khẩu bằng bcryptjs
- Lựa chọn: bcryptjs (thuần JS), cost 10.
- Lý do: không cần build native khi deploy lên Render/Railway; đủ an toàn cho demo.
  Production thật nên cân nhắc argon2.

## D-008 – Enum lưu dạng String trong SQLite, kiểm tra bằng Zod
- Lý do: tránh phụ thuộc vào mức hỗ trợ enum của SQLite trong Prisma;
  Zod ở shared-types đảm bảo giá trị hợp lệ ở mọi điểm đọc/ghi.

## D-009 – Refresh token ở cookie httpOnly, SameSite=None khi production
- Bối cảnh: frontend trên Vercel, server trên domain khác → request cross-site.
- Lựa chọn: cookie `sp_refresh` httpOnly, `path=/auth`, `secure` + `sameSite=none`
  ở production; access token chỉ giữ trong bộ nhớ ở frontend.
- Lý do: JavaScript không đọc được refresh token (giảm rủi ro XSS);
  xoay vòng + thu hồi theo family để phát hiện token bị đánh cắp.
