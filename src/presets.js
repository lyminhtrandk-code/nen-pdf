// q: chất lượng nét (kênh sáng), cq: chất lượng màu, sub: mức giảm mẫu màu, dpi: độ phân giải tối đa.
// Các con số được chọn bằng cách so sánh dấu tiếng Việt trên trang sách thật.
export const PRESETS = {
  min: { name: 'Nhỏ nhất', note: 'Dung lượng thấp nhất. Chữ thường vẫn đọc được, chữ rất nhỏ trong hình có thể nhòe.', q: 12, cq: 15, sub: 4, dpi: 130 },
  text: { name: 'Nhỏ, rõ chữ', note: 'Nén mạnh mà vẫn giữ rõ dấu tiếng Việt. Nên dùng.', q: 20, cq: 15, sub: 4, dpi: 150 },
  sharp: { name: 'Sắc nét', note: 'Hợp để in hoặc khi có nhiều hình.', q: 40, cq: 40, sub: 2, dpi: 220 },
  lossless: { name: 'Giữ nguyên ảnh', note: 'Chỉ dọn phần thừa trong file, không đụng tới ảnh. Giảm ít.', lossless: true },
};
