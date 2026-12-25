# Nén PDF

Ứng dụng web giảm dung lượng file PDF, chạy hoàn toàn trong trình duyệt. File không được tải lên máy chủ nào.

## Kết quả đo

Sách 102 trang, mỗi trang là một ảnh, dung lượng gốc 19,95 MB:

| Mức nén | Còn lại | Giảm |
| --- | --- | --- |
| Nhỏ nhất | 3,22 MB | 83,8% |
| Nhỏ, rõ chữ (mặc định) | 5,20 MB | 73,9% |
| Sắc nét | 8,89 MB | 55,4% |
| Giữ nguyên ảnh | 19,93 MB | 0,1% |

Tỉ lệ giảm tùy từng file. File chủ yếu là chữ, ít ảnh thì giảm ít.

## Cách hoạt động

- Chỉ nén lại ảnh (bằng mozjpeg). Chữ, nét vẽ, liên kết và mục lục được giữ nguyên.
- Ảnh có độ phân giải cao hơn mức cần khi hiển thị mới bị thu nhỏ.
- Ảnh nào nén lại không nhỏ hơn thì giữ ảnh gốc.
- Nén xong, từng trang được đối chiếu với bản gốc: chữ phải trùng khớp, hình phải gần giống. Không đạt thì hủy kết quả.
- File có chữ ký số vẫn nén được nhưng chữ ký sẽ mất hiệu lực.

## Chạy trên máy

```bash
npm install
npm run dev      # mở giao diện web
npm test         # chạy kiểm thử
npm run nen -- vao.pdf ra.pdf text   # nén bằng dòng lệnh: min | text | sharp | lossless
```

## Giấy phép

AGPL-3.0-or-later, vì ứng dụng dùng [MuPDF](https://mupdf.com). Bộ mã hóa ảnh: [mozjpeg qua jSquash](https://github.com/jamsinclair/jSquash) (Apache-2.0).
