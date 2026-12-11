Thực hiện task $ARGUMENTS của ShopPulse.

1. Đọc CLAUDE.md, docs/tasks/$ARGUMENTS.md và đúng các mục SPEC mà file task nêu.
   Đọc docs/DECISIONS.md để không làm ngược quyết định đã chốt.
2. Trình plan: danh sách file tạo/sửa, cách làm từng yêu cầu, test sẽ viết,
   điểm còn mơ hồ trong spec. Dừng lại chờ tôi duyệt.
3. Sau khi duyệt: tạo nhánh task/$ARGUMENTS-<tên-ngắn>, code trong phạm vi
   được phép, commit nhỏ theo Conventional Commits.
4. Chạy typecheck, lint, test của phần liên quan. Dán kết quả thật.
   Lệnh nào fail thì sửa code, không sửa test cho pass.
5. Tự review diff theo mục "Tiêu chí xong" trong file task, rồi báo cáo:
   - đã làm gì, file nào
   - quyết định kỹ thuật + lý do (thêm vào DECISIONS.md nếu đáng ghi)
   - 3 câu hỏi phỏng vấn có thể gặp về phần này và gợi ý trả lời
   - việc chưa làm hoặc rủi ro còn lại
6. Tạo PR với mô tả gồm nội dung báo cáo trên.
