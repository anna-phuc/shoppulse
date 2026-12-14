# ShopPulse – hướng dẫn cho agent

## Bối cảnh
Monorepo portfolio: apps/admin (Next.js, Ant Design, Redux Toolkit),
apps/customer (Next.js, Material UI, Context API), apps/server (Express,
Socket.IO, Prisma + SQLite), packages/shared-types, packages/realtime-client,
packages/config.
Spec đầy đủ: docs/SPEC.md. Quyết định đã chốt: docs/DECISIONS.md.
Task hiện tại: docs/tasks/<ID>.md.

## Lệnh
- pnpm dev | pnpm build | pnpm lint | pnpm typecheck
- pnpm test (Vitest) | pnpm test:e2e (Playwright, từ T20)
- pnpm -F <tên package> <script> để chạy riêng một app/package
- pnpm db:reset để tạo lại database + seed (từ T03)

## Luật code
- TypeScript strict, không dùng any, không @ts-ignore.
- Type và schema dùng chung chỉ đặt trong packages/shared-types.
- Admin KHÔNG dùng Context cho dữ liệu server; Customer KHÔNG dùng Redux.
- Admin chỉ dùng Ant Design, Customer chỉ dùng MUI. Không trộn.
- Không thêm thư viện mới nếu task không nêu; cần thì hỏi trước.
- Feature-based folder như SPEC mục "Cấu trúc thư mục".
- Khi không chắc API của thư viện ở phiên bản đang cài, đọc docs chính thức
  hoặc type trong node_modules; không đoán theo phiên bản cũ.
- Test tích hợp realtime chờ sự kiện phía server (hoặc ack), không dựa vào
  thời gian phía client; chỉ dùng thời gian cố định khi đó là một phần của
  kịch bản và ghi comment giải thích.

## Quy trình mỗi task
1. Đọc docs/tasks/<ID>.md và các mục SPEC được nêu.
2. Trình plan: file sẽ tạo/sửa, cách làm, rủi ro. Chờ duyệt.
3. Code trên nhánh task/<ID>-<tên-ngắn>, commit nhỏ, Conventional Commits.
4. Viết test cho logic mới. Chạy typecheck, lint, test và dán kết quả.
5. Không sửa test để cho pass; test sai thì báo lại.
6. Kết thúc: tóm tắt thay đổi, quyết định + lý do (ghi thêm vào
   DECISIONS.md nếu quan trọng), việc còn lại.

## Không được
- Đọc hoặc commit file .env, secret, file .db.
- Sửa file ngoài phạm vi task khi chưa hỏi.
- Đánh dấu xong khi còn lệnh kiểm chứng thất bại.
