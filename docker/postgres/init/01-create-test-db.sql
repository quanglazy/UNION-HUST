-- Chạy tự động MỘT LẦN khi volume PostgreSQL được khởi tạo lần đầu (docker-entrypoint-initdb.d).
-- Tạo database riêng cho kiểm thử tự động, tách biệt hoàn toàn khỏi database phát triển.
-- Quy ước an toàn: mọi database dùng cho test phải có hậu tố "_test".
CREATE DATABASE union_hust_test;
