# Lâm Phong · Bạch Vũ 3D

Tùy chỉnh một nhân vật tiên hiệp ngay trên trình duyệt, thử võ và tải tệp GLB để đưa vào game. Bạn có thể sửa nhân vật đã xuất và dùng nhân vật đó trong trò chơi của mình.

[**Mở Geometal Games**](https://games.geometal.store/lam-phong/) · [Chỉnh mặt ngay](https://games.geometal.store/lam-phong/#chinh-mat) · [Tệp nguồn Blender · 153,3 MB](https://games.geometal.store/lam-phong/downloads/v3.3.0/LamPhong-BachVu.blend) · [GLB mẫu · 38,6 MB](https://games.geometal.store/lam-phong/downloads/v3.3.0/LamPhong-BachVu.glb)

![Trình chỉnh mặt Lâm Phong với bốn mẫu và các công cụ nắn trực tiếp](preview/editor.png)

## Tạo nhân vật của bạn

1. Vào **Chỉnh mặt**, chọn Bạch Vũ, Trường An, Hàn Uyên hoặc Dạ Phong. Kéo 31 thanh chỉnh hình dáng, chọn màu da, tóc và mắt. Bật **Nắn mặt** để kéo trực tiếp trên mô hình.
2. Bấm **Áp dụng** để về toàn thân. Vào **Trang bị** để chọn Bạch Vũ hoặc Huyền Kim, tháo từng bên giáp, chọn kiếm và pháp luân. Thử các bài võ ở thanh dưới và bật **Bộ xương** để xem các khớp chuyển động.
3. Chọn **Xuất GLB**. Chọn độ chi tiết, chuyển động và việc kèm kiếm. Nhấn **Tải GLB**. Khi xuất từ bảng chỉnh mặt, tệp dùng cả thay đổi đang thử và trang bị ở màn hình toàn thân.

**Xuất JSON** lưu thông số gương mặt để chỉnh tiếp trong trình duyệt hoặc Blender. Mẫu riêng được lưu trong trình duyệt hiện tại. Việc nhập và tạo tệp diễn ra trên máy của bạn.

## Đưa vào game

| Tùy chọn | Nội dung |
| --- | --- |
| Cho game | Lưới rút gọn, 530.556 tam giác ở bộ đồ mặc định, 548.215 khi bật đủ trang bị |
| Bản gốc | Lưới chi tiết từ Blender, tối đa 3.087.816 tam giác. Tải thêm khoảng 59 MB dữ liệu khi xuất |
| Chuyển động | Cả 6 đoạn, riêng bài đang xem hoặc chỉ nhân vật có xương ở tư thế nghỉ |
| Trang bị | Các phần được chọn là những lưới riêng dùng chung bộ xương. Tùy chọn kiếm bao gồm vỏ kiếm |

GLB 2.0 chứa lưới, ảnh da và mắt, màu, vật liệu PBR, 90 xương và trọng số. Hệ tọa độ dùng mét, trục Y hướng lên. Gương mặt được ghi vào lưới nghỉ. Biểu cảm, tóc, tà áo, lớp lót và hoa văn chuyển động theo các kênh biến dạng của từng phần. Sân tập, ánh sáng và 18 hiệu ứng chiêu thức hiển thị trong trình xem và Blender.

Sáu đoạn gồm Quyền pháp, Cước pháp, Kiếm pháp, Thường thế, Kết ấn và Tỉ lệ tĩnh. Mỗi đoạn dài 5 giây, 30 khung hình mỗi giây, với mẫu cuối dùng để nối vòng. Chọn **Kèm kiếm** nếu cần hiện kiếm trong Kiếm pháp.

- Trong Blender, dùng **File → Import → glTF 2.0** và chọn tệp GLB. Chọn bộ xương để chuyển bài trong Action Editor.
- Trong Three.js, nạp GLB bằng `GLTFLoader`, thêm `gltf.scene` vào cảnh và phát một phần tử của `gltf.animations` bằng `AnimationMixer`.
- Với nhiều nhân vật đồng thời trên điện thoại, hãy đo hiệu năng trên thiết bị đích. Có thể giảm thêm số tam giác bằng cách sửa ngân sách từng bộ phận trong [công cụ tạo lưới](tools/game-mesh.mjs).

## Chỉnh trong Blender

Mở `LamPhong-BachVu.blend` bằng Blender 5.0.1. Tệp đóng gói sẵn vật liệu, trình điều khiển và sáu Action. Trong **Scripting**, chọn `Chinh-mat.py`, đặt chuột trong Text Editor rồi nhấn **Alt P**. Về **Layout**, nhấn **N** và chọn **Lâm Phong → Nhập** để đọc mẫu JSON từ web. Bảng **Bạch Vũ** cho phép đổi cảnh và động tác. Dùng **Save As** để lưu nhân vật của bạn. [Mã tiện ích Blender](blender/Chinh-mat.py)

## Chạy trên máy

Kho đã chứa dữ liệu cần thiết cho trình xem. Từ thư mục gốc, khởi động một máy chủ HTTP tĩnh.

```sh
python3 -m http.server 8080 --bind 127.0.0.1 --directory web
```

Mở [localhost](http://127.0.0.1:8080/) trong trình duyệt hỗ trợ WebGL 2 và giải nén gzip bằng DecompressionStream. Khi triển khai, dùng nội dung của `web/` làm thư mục tĩnh. Máy chủ cần trả nguyên byte của các tệp `.bin` vì ứng dụng tự giải nén. Các đường dẫn tài nguyên đều tương đối.

- [web/js](web/js) chứa trình xem, chỉnh hình, chọn trang bị và bộ xuất GLB.
- [web/data](web/data) chứa lưới cho game, lưới gốc, chuyển động, dữ liệu hiệu ứng và ảnh. Bản xem tải hiệu ứng khi người dùng chọn bài võ.
- [web/vendor](web/vendor) chứa các thư viện và phông chữ dùng trên trình duyệt.

### Tạo lại lưới và kiểm tra

Dùng Node.js 24 và Chrome hoặc Chromium. Đặt `CHROME_PATH` nếu trình duyệt nằm ngoài các đường dẫn mặc định.

```sh
npm ci
npm run mesh
npm run check
```

Lệnh `mesh` dùng meshoptimizer để tạo lại `game.bin` từ `studio-body.bin` và `studio-gear.bin`, giữ trọng số và các đỉnh điều khiển gương mặt. Lệnh `check` chạy trình duyệt trên máy, xuất GLB ở cả hai mức chi tiết và kiểm tra bằng Khronos glTF Validator.

Nếu đã sửa lưới trong Blender, dùng lệnh sau từ gốc kho với tệp nguồn đã tải. Giữ tên các bộ sưu tập, xương, thuộc tính và khóa hình để trình xuất đọc được liên kết. [Mã xuất lưới từ Blender](blender/export_studio.py)

```sh
blender --background LamPhong-BachVu.blend --python-exit-code 1 --python blender/export_studio.py
npm run mesh
```

Trình xuất dùng ảnh da và mắt đã đóng gói trong tệp Blender. Dữ liệu hiệu ứng trong `moves.bin` được dựng sẵn theo thời điểm ra đòn của phiên bản này.

## Tài nguyên

Tranh nền Vân Đỉnh được tạo bằng ImageGen. Ảnh mẫu khuôn mặt, trang bị và bóng các tư thế được dựng từ chính mô hình Lâm Phong.

Lưới nền hm08, dữ liệu hình thể, mắt, da, khớp và trọng số dựa trên tài nguyên hệ thống MakeHuman phát hành theo CC0. [Nguồn dữ liệu MakeHuman](https://github.com/makehumancommunity/makehuman/tree/master/makehuman/data) · [Ghi chú trong lưới nền](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/3dobjs/base.obj)

Giấy phép của thư viện và phông chữ được giữ cùng bản phân phối. [Three.js](web/vendor/THREE-LICENSE.txt) · [Lucide](web/vendor/lucide-LICENSE.txt) · [Inter](web/vendor/inter-LICENSE.txt) · [Spectral](web/vendor/spectral-LICENSE.txt)
