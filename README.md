# Lâm Phong và Vân Ly · Xưởng nhân vật 3D

Tạo nhân vật tiên hiệp trên trình duyệt, thử võ và xuất GLB để đưa vào game. Bạn có thể sửa nhân vật đã xuất và dùng nhân vật đó trong trò chơi của mình.

| Nhân vật | Chỉnh trên web | Tệp Blender | GLB mẫu có kiếm |
| --- | --- | --- | --- |
| [Lâm Phong · Bạch Vũ](https://games.geometal.store/lam-phong/) | [Chỉnh mặt](https://games.geometal.store/lam-phong/#chinh-mat) | [199,1 MB](https://games.geometal.store/lam-phong/downloads/v4.0.1/LamPhong-BachVu.blend) | [43,6 MB](https://games.geometal.store/lam-phong/downloads/v4.0.1/LamPhong-BachVu.glb) |
| [Vân Ly · Thanh Liên](https://games.geometal.store/lam-phong/?nhan-vat=van-ly) | [Chỉnh mặt](https://games.geometal.store/lam-phong/?nhan-vat=van-ly#chinh-mat) | [147,2 MB](https://games.geometal.store/lam-phong/downloads/v4.0.1/VanLy-ThanhLien.blend) | [28,3 MB](https://games.geometal.store/lam-phong/downloads/v4.0.1/VanLy-ThanhLien.glb) |

![Chỉnh mặt Lâm Phong ở góc ba phần tư trong Geometal Games](preview/editor.png)

## Tạo nhân vật của bạn

1. Chọn nhân vật rồi vào **Chỉnh mặt**. Mỗi người có bốn gương mặt mẫu, 31 thanh chỉnh hình dáng và ba bảng màu cho mắt, tóc, da. Bật **Nắn mặt** để kéo trực tiếp mắt, mày, mũi, môi, má, hàm, cằm hoặc tóc mái. Chuyển sang góc **Nghiêng** để chỉnh độ nhô.
2. Nhấn **Áp dụng**, mở **Trang bị** và chọn màu áo, giáp, kiếm hoặc pháp luân. Có thể tháo giáp vai và giáp tay riêng bên trái, bên phải. Chọn **Tỉ lệ** để xem dáng đứng và **Bộ xương** để theo dõi các khớp khi ra đòn.
3. Chọn **Xuất GLB**, mức chi tiết, chuyển động và tùy chọn kèm kiếm. Bấm **Tải GLB**. Xuất trực tiếp trong bảng chỉnh mặt sẽ dùng cả các thay đổi đang thử.
4. Chọn **Xuất JSON** để lưu thông số khuôn mặt và dùng **Nhập mẫu** khi muốn chỉnh tiếp. Trình duyệt lưu các mẫu riêng theo từng nhân vật. Việc nhập và xuất tệp diễn ra trên máy của bạn.

## Đưa vào game

GLB 2.0 dùng đơn vị mét, trục Y hướng lên. Các bộ phận là lưới rời dùng chung 90 xương và trọng số. Tệp chứa ảnh da, ảnh mắt, vật liệu PBR và khuôn mặt đã chỉnh ở tư thế nghỉ. Tóc, tà áo và họa tiết chuyển động bằng các kênh biến dạng. Sân tập, ánh sáng và hiệu ứng phép thuật nằm trong trình xem web và các cảnh Blender.

| Tùy chọn | Lâm Phong | Vân Ly |
| --- | ---: | ---: |
| Chiều cao cơ thể từ gót đến đỉnh sọ | 1,91 m | 1,75 m |
| Cho game · tam giác trong GLB mẫu | 490.688 | 468.141 |
| Bản gốc · cùng trang bị và kiếm | 3.328.582 | 3.186.998 |
| Dữ liệu tải thêm khi xuất bản gốc | 77 MB | 71 MB |
| Số đoạn chuyển động và tư thế | 7 | 6 |

Cả hai có Quyền pháp, Cước pháp, Kiếm pháp, Thường thế, Kết ấn và Tỉ lệ tĩnh. Mỗi đoạn dài 5 giây ở 30 khung hình/giây, với mẫu cuối dùng để nối vòng. Lâm Phong có thêm chiêu **Nhất Chỉ Phá Không** dài 3,7 giây. [Xem Nhất Chỉ Phá Không](https://games.geometal.store/lam-phong/#nhat-chi)

- Khi xuất tất cả các bài, giữ kênh **Thu gọn** trên các lưới biến thể của Lâm Phong để chuyển đúng giáp, dây cổ tay và vạt áo khi kết chỉ.
- Để giảm số lưới, xuất riêng bài đang xem hoặc chọn **Chỉ lấy khung xương và nhân vật**. Đánh dấu **Kèm kiếm** để lấy cả kiếm Trường Phong và vỏ kiếm.
- Trong Blender, dùng **File → Import → glTF 2.0** và chọn tệp GLB. Chọn bộ xương để chuyển bài trong Action Editor.
- Trong Three.js, nạp GLB bằng `GLTFLoader`, thêm `gltf.scene` vào cảnh và phát một phần tử của `gltf.animations` bằng `AnimationMixer`.
- Với nhiều nhân vật đồng thời trên điện thoại, hãy đo hiệu năng trên thiết bị đích. Có thể giảm thêm số tam giác bằng cách sửa ngân sách từng bộ phận trong [công cụ tạo lưới](tools/game-mesh.mjs).

## Chỉnh trong Blender

Mở tệp nguồn bằng Blender 5.0.1 và nhấn **F12** để kết xuất. Trong **Scripting**, chọn `Chinh-mat.py`, đặt con trỏ vào Text Editor và nhấn **Alt + P**. Về **Layout**, nhấn **N**, chọn thẻ tên nhân vật rồi mở **Chỉnh mặt** để nhập mẫu JSON. Bảng **Bạch Vũ** hoặc **Thanh Liên** cho phép đổi cảnh và động tác. Dùng **Trang bị** để bật, tắt các phần của bộ đồ. Lưu bản chỉnh bằng **Save As**. [Mã tiện ích Blender](blender/Chinh-mat.py)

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

Dùng Node.js 24 với Chrome hoặc Chromium. Đặt `CHROME_PATH` nếu trình duyệt nằm ngoài các đường dẫn mặc định.

```sh
npm ci
npm run mesh
npm run mesh -- van-ly
npm run check
```

Mỗi lệnh `mesh` dùng meshoptimizer để tạo `game.bin` từ ba tệp `studio-body.bin`, `studio-hair.bin` và `studio-gear.bin` của nhân vật, giữ các trọng số, đường tóc và đỉnh điều khiển gương mặt. Lệnh `check` xuất tệp trong trình duyệt ở cả hai mức chi tiết, kiểm tra hình học, chuyển động và chạy Khronos glTF Validator.

Sau khi sửa tệp nguồn Blender, giữ tên bộ sưu tập, xương, thuộc tính và khóa hình để trình xuất đọc được các liên kết. Từ gốc kho, dùng các lệnh tương ứng với nhân vật đã sửa rồi tạo lại lưới cho nhân vật đó.

```sh
blender --background LamPhong-BachVu.blend --python-exit-code 1 --python blender/export_studio.py
blender --background LamPhong-BachVu.blend --python-exit-code 1 --python blender/export_cast.py
blender --background VanLy-ThanhLien.blend --python-exit-code 1 --python blender/export_studio.py -- web/data/van-ly
```

Trình xuất dùng ảnh da và mắt đã đóng gói trong tệp Blender. Dữ liệu hiệu ứng quyền, cước và kiếm trong `moves.bin` dùng chung nhịp chiêu ở cả hai nhân vật. Lệnh `export_cast.py` ghi riêng hiệu ứng Nhất Chỉ vào `nhat-chi.bin`.

## Tài nguyên

Tranh nền Vân Đỉnh được tạo bằng ImageGen. Ảnh mẫu khuôn mặt, trang bị và bóng các tư thế được dựng từ các mô hình Blender.

Lưới nền hm08, dữ liệu hình thể, mắt, da, khớp và trọng số dựa trên tài nguyên hệ thống MakeHuman phát hành theo CC0. [Nguồn dữ liệu MakeHuman](https://github.com/makehumancommunity/makehuman/tree/master/makehuman/data) · [Ghi chú trong lưới nền](https://github.com/makehumancommunity/makehuman/blob/master/makehuman/data/3dobjs/base.obj)

Giấy phép của thư viện và phông chữ được giữ cùng bản phân phối. [Three.js](web/vendor/THREE-LICENSE.txt) · [Lucide](web/vendor/lucide-LICENSE.txt) · [Inter](web/vendor/inter-LICENSE.txt) · [Spectral](web/vendor/spectral-LICENSE.txt)
