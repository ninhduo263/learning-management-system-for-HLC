# Đặc tả tính năng: Phân quyền động Admin Module & Phạm vi Nhóm MTE cho mọi Module Học tập

> Tài liệu này mô tả chi tiết yêu cầu nghiệp vụ, quy tắc phân quyền, phạm vi dữ liệu và thiết kế kỹ thuật để nâng cấp cơ chế **Chỉ định Admin module** và **Ánh xạ sang Chức vụ & Quyền**, áp dụng thống nhất cho **tất cả các module đã có và mọi module được tạo mới động** trên hệ thống HLC.

---

## 1. Hiện trạng & Vấn đề cần giải quyết

### 1.1. Hiện trạng trong hệ thống hiện tại
1. **Quyền `Admin module` đang bị gom cứng (All-or-Nothing):**
   - Khi chỉ định người vào `Admin module <Tên module>` (tạo bản ghi `Position` có `moduleId` và `adminScope = LEARNING_MODULE`), người đó tự động nhận toàn bộ quyền trên module đó: xem tiến độ toàn hệ thống, chấm bài của mọi nhóm, sửa cấu hình form/tiêu chí module, sửa đối tượng tham gia, và **sửa/xóa/import toàn bộ Thư viện sách & tài liệu, link sách**.
2. **Không khóa được phạm vi theo "Nhóm MTE của mình" khi chấm bài module học tập:**
   - Một số Nhóm trưởng / Nhóm phó chỉ cần chấm bài học tập của thành viên thuộc **nhóm MTE mà mình phụ trách**, nhưng hiện tại màn hình `Duyệt & chấm bài` và `Tiến độ` trả về bài nộp của **tất cả các nhóm khác**, gây rối loạn và dễ chấm nhầm sang nhóm khác.
3. **Chức vụ `Admin module` bị khóa cứng ở màn hình `Chức vụ & quyền`:**
   - Ở tab `Tổ chức & phân quyền → Chức vụ & quyền` (`RolesPanel`), các chức vụ gắn với module đang bị vô hiệu hóa nút **Sửa** (`disabled={row.isModuleAdmin}`) và Backend chặn cập nhật (`error-role-managed-by-module`). Do đó Admin không thể bật/tắt động từng quyền con giống như các chức vụ khác.
4. **Chưa gán linh hoạt được quyền module cho Nhóm trưởng / Nhóm phó:**
   - Chức vụ `Leader nhóm MTE` và `Phó nhóm MTE` hiện mới chỉ cấu hình được 4 quyền cố định (`VIEW_PROGRESS`, `SCORE_RECAP`, `REVIEW_FUND`, `PROXY_FUND`), chưa thể cấu hình động quyền quản lý từng phần của một hoặc nhiều module học tập tùy chọn do Admin chỉ định, cũng như chưa hỗ trợ ủy quyền tạm thời quyền chấm bài module.

---

## 2. Mục tiêu & Yêu cầu nghiệp vụ mới

### 2.1. Tách nhỏ 5 quyền con động trong Module (Granular Module Permissions)
Thay vì một quyền `LEARNING_MODULE` toàn năng, quyền quản lý trên mỗi module (áp dụng cho **mọi module hiện có và mọi module tạo mới sau này**) được tách thành **5 quyền độc lập** lưu động trong CSDL:

| Mã quyền | Tên hiển thị trên giao diện | Ý nghĩa & Thao tác được phép |
| :--- | :--- | :--- |
| `VIEW_MODULE_PROGRESS` | **Xem tiến độ nộp bài** | Xem tab *Tiến độ* của module, xem thống kê ai đã nộp / chưa đủ số bài tối thiểu và xem báo cáo điểm học tập TB trong phạm vi được cấp. |
| `REVIEW_SUBMISSIONS` | **Duyệt & chấm bài nộp** | Xem danh sách bài nộp ở tab *Duyệt & chấm bài*, chấm điểm theo tiêu chí/thang điểm, duyệt bài hoặc trả bài (vẫn giữ quy tắc chặn tự chấm bài của chính mình). |
| `MANAGE_AUDIENCE` | **Gán đối tượng tham gia module** | Mở và lưu thiết lập *Đối tượng áp dụng* (chọn mọi thành viên hoặc chỉ định nhóm / cá nhân thấy và nộp bài module đó). |
| `EDIT_MODULE_CONFIG` | **Sửa cấu hình form & tiêu chí module** | Bấm nút *Sửa* module để thay đổi tên, chu kỳ, số bài tối thiểu/tối đa, các trường nhập liệu động và tiêu chí chấm điểm. |
| `MANAGE_LIBRARY` | **Quản lý thư viện sách & tài liệu, link sách** | Truy cập tab *Thư viện sách & tài liệu* quản trị để thêm/sửa/ẩn/xóa đầu sách, cập nhật link Google Drive PDF, nhập/xuất file `.xlsx`. *(Thành viên không có quyền này vẫn tra cứu sách bình thường ở trang Học tập cá nhân).* |

> **Mặc định an toàn:** Với Nhóm trưởng / Nhóm phó khi được giao phụ trách học tập theo nhóm, chỉ bật các quyền cần thiết (thường là `REVIEW_SUBMISSIONS` và `VIEW_MODULE_PROGRESS`), **tắt mặc định** 3 quyền cấu hình (`MANAGE_AUDIENCE`, `EDIT_MODULE_CONFIG`, `MANAGE_LIBRARY`).

---

### 2.2. Hai mức Phạm vi dữ liệu (Data Scope)
Mỗi cấu hình quyền trên module đi kèm phạm vi dữ liệu rõ ràng:

1. **`OWN_MTE_GROUPS` — Chỉ trong nhóm MTE của mình:**
   - Hệ thống tự động xác định danh sách các nhóm MTE (`GroupKind.MENTEE`) mà người dùng đang giữ chức vụ quản lý còn hiệu lực hôm nay (hoặc đang nhận ủy quyền hợp lệ).
   - **Trường hợp phụ trách nhiều nhóm MTE:** Nếu một người đồng thời phụ trách nhiều nhóm MTE (ví dụ vừa là Leader Nhóm 01, vừa phụ trách/nhận ủy quyền Nhóm 03), phạm vi dữ liệu là **hợp (union) tất cả các nhóm MTE người đó đang phụ trách**.
   - **Tác động lọc dữ liệu đồng bộ ở mọi nơi:**
     - Danh sách bài ở tab `Duyệt & chấm bài` chỉ hiện bài của thành viên thuộc các nhóm MTE đó.
     - Huy hiệu đếm số bài chờ duyệt (`pendingReviews`) trên bảng/dropdown module chỉ đếm đúng số bài chờ duyệt thuộc các nhóm MTE đó.
     - Tab `Tiến độ` chỉ liệt kê và tính tỷ lệ hoàn thành trên các thành viên thuộc các nhóm MTE đó.
     - Backend chặn tuyệt đối (`403 Forbidden`) nếu gọi API xem/chấm bài của thành viên ngoài nhóm mình phụ trách.

2. **`ALL_MEMBERS` — Toàn bộ module (Mọi nhóm):**
   - Thấy và thao tác trên toàn bộ thành viên thuộc đối tượng tham gia của module (dành cho Admin module cấp Ban Học tập, Trưởng ban Học tập, Admin toàn cục).

---

### 2.3. Kết hợp 2 kênh gán quyền & Đồng bộ 2 chiều với "Chức vụ & quyền"

Hệ thống hỗ trợ **đồng thời cả 2 cách cấu hình** để đáp ứng cả nhu cầu phân quyền hàng loạt theo chức vụ lẫn chỉ định cá biệt cho một vài Nhóm trưởng/Nhóm phó hoặc cán bộ chuyên trách:

#### Kênh 1: Cấu hình chung trên Chức vụ nhóm (`Leader nhóm MTE`, `Phó nhóm MTE`, chức vụ nhóm MTE tùy chỉnh)
- Tại `Tổ chức & phân quyền → Chức vụ & quyền` (`RolesPanel`), khi thêm/sửa một chức vụ áp dụng cho **Nhóm MTE** (hoặc vai trò cấp Ban có tích phạm vi `Mọi nhóm MTE`):
  - Bổ sung mục **"Quyền quản lý Module học tập (áp dụng cho mọi module hoặc module được chọn)"**:
    - Cho phép chọn: **Tất cả các module học tập** *(kể cả module mới tạo sau này)* hoặc **Chọn cụ thể từng module** từ danh sách các module hiện có.
    - Với các module được chọn, cho phép tích chọn các quyền con được cấp (ví dụ: tích `Duyệt & chấm bài nộp`, `Xem tiến độ nộp bài`; bỏ tích `Sửa cấu hình`, `Gán đối tượng`, `Quản lý thư viện`).
  - Phạm vi dữ liệu của chức vụ nhóm MTE tự động là **`OWN_MTE_GROUPS`** (*Trong các nhóm MTE mà người đó phụ trách*).

#### Kênh 2: Chỉ định riêng ở "Admin module" & Ánh xạ thành Chức vụ sửa được động
- Tại `Học tập → Cấu hình module → Chỉ định (Admin module)` (và ngay trong form `Tạo module mới`):
  - Khi Admin / Trưởng ban Học tập chỉ định người quản lý một module bất kỳ:
    - Chọn danh sách thành viên (có thể là Mentor, Mentee, hoặc **một số Nhóm trưởng / Nhóm phó cụ thể** được giao thêm quyền quản lý ở module đó).
    - Chọn **Phạm vi áp dụng** cho chức vụ module này (hoặc tách rõ 2 nhóm chỉ định ngay trên modal):
      1. **Quản lý toàn module (`ALL_MEMBERS`)** — kèm bộ checkbox 5 quyền con (mặc định gợi ý: `Xem tiến độ`, `Duyệt & chấm bài`, `Gán đối tượng`; có thể tích thêm `Sửa cấu hình`, `Quản lý thư viện` nếu cần).
      2. **Quản lý theo nhóm MTE phụ trách (`OWN_MTE_GROUPS`)** — dành riêng khi chỉ muốn giao cho một vài Nhóm trưởng / Nhóm phó nhất định chấm module này cho đúng nhóm MTE của họ (mặc định chỉ tích `Xem tiến độ` + `Duyệt & chấm bài`).
  - **Ánh xạ & Mở khóa ở `Chức vụ & quyền`:**
    - Mỗi chức vụ gắn với module (ví dụ `Admin module Đọc sách`, hoặc `Chấm bài module Đọc sách (theo nhóm MTE)`) xuất hiện đầy đủ trong tab `Chức vụ & quyền`.
    - **Mở khóa nút `Sửa`** ở `Chức vụ & quyền` cho các chức vụ module này: Admin có thể bấm `Sửa` để bật/tắt lại 5 quyền con, đổi phạm vi (`Toàn bộ module` ↔ `Trong nhóm MTE của mình`), sửa mô tả, bật/tắt trạng thái đang dùng — mọi thay đổi lưu động vào CSDL và phản ánh ngay lập tức sang trang `Học tập`.
    - *Lưu ý:* Giữ nguyên việc ẩn các chức vụ `Admin module` khỏi bảng `Điểm chức vụ` mặc định để không làm rối bảng tính điểm phụ cấp chức vụ nhóm/ban.

#### Quy tắc gộp quyền khi một người có nhiều nguồn quyền trên cùng 1 module
- Quyền thực tế của người dùng trên `moduleId` là **phép hợp (Union)** của mọi chức vụ và ủy quyền còn hiệu lực:
  - Về **hành động (Permissions)**: Có quyền `P` nếu ít nhất 1 nguồn cấp quyền `P` trên `moduleId`.
  - Về **phạm vi (Scope)**: Nếu có ít nhất 1 nguồn cấp `ALL_MEMBERS` cho quyền `P` trên `moduleId` thì phạm vi của quyền `P` là toàn bộ module; ngược lại, phạm vi là hợp các nhóm MTE người đó đang phụ trách (`OWN_MTE_GROUPS`).

---

### 2.4. Ủy quyền tạm thời quyền chấm bài Module của Leader nhóm MTE
- Tại mục `Nhóm của tôi → Ủy quyền` (và `Tổ chức & phân quyền → Ủy quyền`):
  - Khi Leader nhóm MTE đang có quyền chấm bài / xem tiến độ của module học tập trong nhóm mình, danh sách **"Quyền được ủy quyền"** sẽ hiển thị thêm các quyền chấm bài / xem tiến độ module tương ứng mà Leader đang sở hữu ở nhóm đó.
  - Người nhận ủy quyền chỉ thấy và chấm được bài của thành viên **thuộc đúng nhóm MTE của người ủy quyền** trong khoảng `Từ ngày → Đến ngày` hiệu lực (tự động thu hồi khi hết hạn).
  - Mọi thao tác duyệt / trả bài thực hiện qua quyền ủy quyền đều lưu vết rõ ràng **“làm thay cho `<Tên Leader>`”** trong nhật ký hoạt động, đồng nhất với cơ chế ủy quyền chấm Recap hiện tại.

---

### 2.5. Tự động ẩn các Tab và Nút không có quyền trên Giao diện (`/admin-modules`)
Để giao diện gọn gàng, tránh hiểu nhầm và không lộ chức năng thừa cho Nhóm trưởng / Nhóm phó hoặc Admin module bị giới hạn quyền:

1. **Thanh Menu bên trái (`MainLayout.tsx`):**
   - Hiển thị mục `Quản lý module` (`/admin-modules`) khi người dùng có ít nhất 1 quyền quản lý trên ít nhất 1 module (kể cả quyền cấp qua chức vụ Leader/Phó nhóm hoặc qua ủy quyền).
2. **Ẩn/Hiện tự động 4 Tab trong trang `/admin-modules`:**
   - **Tab `Duyệt & chấm bài`**: Chỉ hiện khi người dùng có quyền `REVIEW_SUBMISSIONS` trên ít nhất 1 module (dropdown chọn module trong tab chỉ liệt kê các module người đó có quyền `REVIEW_SUBMISSIONS`).
   - **Tab `Tiến độ`**: Chỉ hiện khi người dùng có quyền `VIEW_MODULE_PROGRESS` trên ít nhất 1 module.
   - **Tab `Cấu hình module`**: **Ẩn hoàn toàn** nếu người dùng không phải Admin toàn cục / Trưởng ban Học tập và không có quyền `EDIT_MODULE_CONFIG` hay `MANAGE_AUDIENCE` trên bất kỳ module nào.
     - Bên trong bảng *Cấu hình module* (nếu được phép xem):
       - Nút `Tạo module` & `Chỉ định` (Admin module): Chỉ hiện với Admin toàn cục và Trưởng ban Học tập (`writeScopes.includes('LEARNING')`).
       - Nút `Sửa` cấu hình module: Chỉ hiện trên dòng module mà người dùng có quyền `EDIT_MODULE_CONFIG`.
       - Nút `Gán cho người cụ thể` (Đối tượng): Chỉ bật trên dòng module mà người dùng có quyền `MANAGE_AUDIENCE`.
   - **Tab `Thư viện sách & tài liệu`**: **Ẩn hoàn toàn** nếu người dùng không có quyền `MANAGE_LIBRARY` (Admin toàn cục và Trưởng ban Học tập mặc định có quyền này; các chức vụ khác chỉ thấy khi được tích bật `MANAGE_LIBRARY`).

---

## 3. Đề xuất thiết kế kỹ thuật (Backend & Frontend)

### 3.1. Mô hình dữ liệu (Database / Sequelize Models)
Tận dụng tối đa cấu trúc bảng `Position` và `GroupDelegation` hiện có để không phá vỡ lịch sử phụ cấp và nhật ký:

1. **Bảng `Position` (`backend/src/modules/organization/models/position.model.ts`):**
   - Giữ nguyên `moduleId` (dành cho chức vụ gắn riêng với 1 module cụ thể).
   - Bổ sung cột JSONB `modulePermissions` (kiểu `ModuleRoleGrant[] | null`, mặc định `null`) hoặc mở rộng cấu trúc lưu quyền module động trên `Position`:
     ```ts
     export type ModulePermissionCode =
       | 'VIEW_MODULE_PROGRESS'
       | 'REVIEW_SUBMISSIONS'
       | 'MANAGE_AUDIENCE'
       | 'EDIT_MODULE_CONFIG'
       | 'MANAGE_LIBRARY';

     export interface ModuleRoleGrant {
       /** '*' = áp dụng cho TẤT CẢ module (kể cả module tạo mới sau này); hoặc UUID của 1 module cụ thể */
       moduleId: '*' | string;
       /** Các quyền con được bật trên module này */
       permissions: ModulePermissionCode[];
       /** 'OWN_MTE_GROUPS' = chỉ nhóm MTE phụ trách; 'ALL_MEMBERS' = toàn bộ module */
       scope: 'OWN_MTE_GROUPS' | 'ALL_MEMBERS';
     }
     ```
   - Với chức vụ `Admin module <Tên>` (`Position.moduleId != null`):
     - Cho phép lưu động `permissions` / `modulePermissions` và `scope` (`ALL_MEMBERS` hoặc `OWN_MTE_GROUPS`).
     - Nếu cần tách 2 nhóm người ngay trên 1 module (1 nhóm quản lý toàn cục, 1 nhóm chỉ chấm theo nhóm MTE của mình), có thể tạo tối đa 2 chức vụ gắn với `moduleId` (VD: `ADMIN_MODULE_<CODE>` cho toàn module và `GROUP_GRADER_MODULE_<CODE>` cho phạm vi nhóm MTE) hoặc lưu `scope` ngay trên cấu hình gán, đều ánh xạ sang `Chức vụ & quyền` để chỉnh sửa động.

2. **Bảng `GroupDelegation` (`backend/src/modules/organization/models/group-delegation.model.ts`):**
   - `permissions` (JSONB `string[]`) cho phép lưu thêm mã quyền ủy quyền chấm bài / xem tiến độ module (ví dụ: `MODULE_REVIEW:<moduleId>` hoặc `MODULE_REVIEW:*`, `MODULE_PROGRESS:<moduleId>`), kiểm tra chặt chỉ cho phép ủy quyền những quyền mà người ủy quyền thực sự đang có ở `groupId` đó.

---

### 3.2. Thay đổi ở Backend (`backend/src/...`)

1. **`organization/common/constant.ts` & `learning/common/constant.ts`:**
   - Định nghĩa enum `ModulePermission` gồm 5 quyền: `VIEW_MODULE_PROGRESS`, `REVIEW_SUBMISSIONS`, `MANAGE_AUDIENCE`, `EDIT_MODULE_CONFIG`, `MANAGE_LIBRARY` và nhãn tiếng Việt tương ứng.
2. **`organization/flow/group-access.service.ts` & `permission/flow/access.controller.ts`:**
   - Mở rộng hàm `capabilities(user)` để tính toán bản đồ quyền theo từng module `moduleAccess`:
     ```ts
     export interface EffectiveModuleAccess {
       moduleId: string;
       permissions: ModulePermissionCode[];
       /** null = toàn bộ thành viên module; string[] = danh sách groupId nhóm MTE được phép xem/chấm */
       allowedMteGroupIds: string[] | null;
     }
     ```
   - Hợp nhất quyền từ 4 nguồn:
     1. `SystemRole.ADMIN` và `AdminScope.LEARNING` (Trưởng ban Học tập): đủ 5 quyền, `allowedMteGroupIds = null` (toàn cục) trên mọi module + `canManageLibrary = true`.
     2. `AdminScope.MENTEE` (Trưởng ban MTE): `VIEW_MODULE_PROGRESS` + `REVIEW_SUBMISSIONS` với `allowedMteGroupIds = null` (mọi nhóm MTE), không có 3 quyền sửa cấu hình/đối tượng/thư viện (trừ khi được cấp thêm).
     3. Chức vụ đang giữ (`MemberPosition` còn hiệu lực → `Position.modulePermissions` / `Position.moduleId`): nếu `scope === 'OWN_MTE_GROUPS'`, lấy danh sách tất cả các nhóm MTE mà `memberId` đang phụ trách từ `leadershipOf(memberId)`; nếu phụ trách nhiều nhóm thì gộp toàn bộ `groupId` của các nhóm đó.
     4. Ủy quyền nhóm đang hiệu lực (`GroupDelegation`): cộng thêm `groupId` đã ủy quyền vào `allowedMteGroupIds` của quyền tương ứng và ghi nhận `delegatedFrom` để lưu vết *"làm thay cho"*.
   - Trả thêm `moduleAccess` và `canManageLibrary: boolean` trong API `GET /access/me`.
3. **`organization/flow/role.service.ts`:**
   - Bỏ chặn `if (row.moduleId) throw ApiError.BadRequest("error-role-managed-by-module")` trong `RoleService.save()` để cho phép sửa động quyền, phạm vi, mô tả và trạng thái của chức vụ module ngay tại màn hình `Chức vụ & quyền` (vẫn giữ chặn xóa hẳn nếu đang có người giữ hoặc là chức vụ hệ thống).
   - Lưu và validate trường `modulePermissions` cho cả chức vụ nhóm MTE (`LEADER`, `PHO_LEADER`, ...) và chức vụ cấp Ban / Module.
4. **`learning/flow/module-admin.service.ts`:**
   - Nâng cấp API `GET /learning/modules/:id/admins` và `PUT /learning/modules/:id/admins` (cũng như lúc `createModule`) để nhận và lưu động:
     - Danh sách người quản lý + bộ quyền con (`permissions: ModulePermissionCode[]`) + phạm vi (`scope: 'ALL_MEMBERS' | 'OWN_MTE_GROUPS'`).
   - Đồng bộ trực tiếp với bản ghi `Position` tương ứng để khi mở tab `Chức vụ & quyền` thấy đúng bộ quyền vừa chọn và ngược lại.
   - Khi tạo một module mới bất kỳ, các chức vụ có cấu hình `moduleId: '*'` tự động có hiệu lực ngay với module mới mà không cần cấu hình lại thủ công.
5. **`learning/flow/learning-flow.service.ts` & `learning-flow.controller.ts`:**
   - Thay thế kiểm tra chung `assertCanManage` / `assertCanConfigure` bằng kiểm tra chi tiết theo từng hành động:
     - `listModules(user)`: Chỉ trả về các module người dùng có ít nhất 1 quyền trong `moduleAccess`; cột `pendingReviews` lọc theo `allowedMteGroupIds` (nếu bị giới hạn theo nhóm MTE).
     - `listSubmissions(user, moduleId, query)`: Yêu cầu `REVIEW_SUBMISSIONS`; nếu `allowedMteGroupIds !== null`, bắt buộc lọc `memberId IN (thành viên thuộc allowedMteGroupIds)`.
     - `review(user, submissionId, dto)`: Yêu cầu `REVIEW_SUBMISSIONS` trên `row.moduleId`; kiểm tra `row.memberId` phải nằm trong các nhóm MTE của người chấm (nếu phạm vi là `OWN_MTE_GROUPS`); nếu chấm nhờ quyền ủy quyền thì ghi rõ *"làm thay cho..."* vào `ActivityLog`.
     - `progress(user, moduleId, cycleKey)`: Yêu cầu `VIEW_MODULE_PROGRESS`; nếu `allowedMteGroupIds !== null`, chỉ lọc danh sách `members` thuộc các nhóm MTE đó và tính `totals` theo đúng tập thành viên này.
     - `saveAudience(user, moduleId, dto)`: Yêu cầu `MANAGE_AUDIENCE`.
     - `updateModule(user, moduleId, dto)`: Yêu cầu `EDIT_MODULE_CONFIG`.
     - Toàn bộ API Thư viện quản trị (`GET /learning/library/all`, `POST /learning/library`, `PUT /learning/library/:id`, `DELETE /learning/library/:id`, `POST /learning/library/import`, `GET /learning/library/export.xlsx`): Yêu cầu `MANAGE_LIBRARY` (thay vì `@AllowAdminScope(AdminScope.LEARNING_MODULE)` chung chung như hiện tại).
6. **`dashboard/learning-average.service.ts`:**
   - Với người chỉ có quyền `VIEW_MODULE_PROGRESS` theo phạm vi `OWN_MTE_GROUPS`, lọc dữ liệu điểm học tập trung bình chỉ trong các nhóm MTE người đó phụ trách.

---

### 3.3. Thay đổi ở Frontend (`hlc-mentoring-web/src/...`)

1. **`src/services/hlcApi.ts`:**
   - Cập nhật kiểu dữ liệu `ModulePermissionCode`, `ModuleRoleGrant`, `EffectiveModuleAccess`, bổ sung `moduleAccess` và `canManageLibrary` vào `MyAccess`, cập nhật payload `moduleAdmins` / `saveModuleAdmins` và `RoleView`.
2. **`src/components/ModuleAdminsModal.tsx` & `src/app/admin-modules/page.tsx` (Form Tạo module):**
   - Nâng cấp popup **Chỉ định Admin module** từ ô chọn thành viên đơn thuần thành giao diện cấu hình động trực quan:
     - Cho phép chọn **Phạm vi dữ liệu** (`Toàn bộ module` hoặc `Chỉ các nhóm MTE người đó phụ trách`) và tích chọn **5 quyền con** (`Xem tiến độ`, `Duyệt & chấm bài`, `Gán đối tượng`, `Sửa cấu hình module`, `Quản lý thư viện sách`).
     - Hỗ trợ cấu hình riêng danh sách *Admin toàn module* và danh sách *Người chấm theo nhóm MTE phụ trách* ngay trong cùng modal để Admin thao tác cực nhanh.
3. **`src/components/RolesPanel.tsx` (Tab `Chức vụ & quyền`):**
   - Bỏ `disabled={row.isModuleAdmin}` trên nút **Sửa** để mọi chức vụ gắn với module đều mở Drawer chỉnh sửa quyền con và phạm vi giống hệt các chức vụ khác.
   - Trong Drawer thêm/sửa chức vụ (đặc biệt với `Leader nhóm MTE`, `Phó nhóm MTE` và các chức vụ nhóm MTE): thêm khối **"Quyền quản lý Module học tập"** cho phép chọn *Mọi module* hoặc *Từng module cụ thể* + tích chọn các quyền con cần cấp.
   - Hiển thị rõ các Tag quyền module và phạm vi (`Trong nhóm MTE của mình` / `Toàn module`) trên cột `Quyền` của bảng chức vụ.
4. **`src/app/admin-modules/page.tsx`:**
   - Tự động ẩn/hiện 4 tab (`Duyệt & chấm bài`, `Tiến độ`, `Cấu hình module`, `Thư viện sách & tài liệu`) dựa trên quyền thực tế trong `access.moduleAccess` và `access.canManageLibrary`.
   - Trong từng tab, lọc dropdown chọn module chỉ hiển thị những module mà người dùng có quyền tương ứng với tab đó; ẩn nút `Sửa` nếu không có `EDIT_MODULE_CONFIG` và khóa nút `Gán đối tượng` nếu không có `MANAGE_AUDIENCE`.
5. **`src/components/DelegationPanel.tsx`:**
   - Bổ sung các quyền chấm bài / xem tiến độ module học tập vào danh sách checkbox khi Leader nhóm MTE tạo ủy quyền tạm thời.

---

## 4. Danh sách các file dự kiến sẽ chỉnh sửa khi triển khai

### Backend (`backend/src/`)
1. `modules/organization/common/constant.ts` — Bổ sung hằng số & nhãn cho 5 quyền module động.
2. `modules/organization/models/position.model.ts` & `entities/position.entity.ts` — Bổ sung trường lưu cấu hình quyền module động (`modulePermissions`) và migration/sync cột.
3. `modules/organization/flow/dto/role.dto.ts` & `role.service.ts` — Mở khóa sửa chức vụ module và lưu cấu hình quyền module động cho chức vụ.
4. `modules/organization/flow/group-access.service.ts` — Tính toán `moduleAccess` (quyền + danh sách nhóm MTE phụ trách, gộp đa nhóm + ủy quyền) và `canManageLibrary`.
5. `modules/organization/flow/delegation.service.ts` (hoặc controller/service ủy quyền nhóm) — Cho phép ủy quyền quyền chấm bài / xem tiến độ module trong phạm vi nhóm MTE.
6. `modules/permission/flow/access.controller.ts` — Trả `moduleAccess` và `canManageLibrary` qua `GET /access/me`.
7. `modules/learning/flow/dto/module-admins.dto.ts` & `dto/module-config.dto.ts` — Cập nhật DTO nhận cấu hình quyền con & phạm vi khi chỉ định Admin module / tạo module.
8. `modules/learning/flow/module-admin.service.ts` — Lưu động quyền con & phạm vi vào `Position`, đồng bộ 2 chiều với `Chức vụ & quyền`.
9. `modules/learning/flow/learning-flow.controller.ts` & `learning-flow.service.ts` — Áp dụng kiểm tra 5 quyền con, lọc bài nộp/tiến độ/pendingReviews theo các nhóm MTE phụ trách, bảo vệ các API Thư viện bằng `MANAGE_LIBRARY`, ghi log *"làm thay cho"* khi chấm qua ủy quyền.
10. `modules/dashboard/learning-average.service.ts` — Đồng bộ phạm vi nhóm MTE khi xem điểm học tập trung bình.

### Frontend (`hlc-mentoring-web/src/`)
1. `services/hlcApi.ts` — Cập nhật interface & API client cho quyền module động.
2. `components/ModuleAdminsModal.tsx` — Giao diện chọn người + tích quyền con + chọn phạm vi (`Toàn module` / `Nhóm MTE phụ trách`).
3. `components/RolesPanel.tsx` — Mở khóa nút `Sửa` cho chức vụ module; thêm cấu hình chọn module & quyền con cho chức vụ nhóm MTE / Ban.
4. `app/admin-modules/page.tsx` — Tự động ẩn tab `Cấu hình module`, tab `Thư viện` và các nút thao tác khi không có quyền; lọc module theo từng tab.
5. `components/DelegationPanel.tsx` — Hỗ trợ chọn quyền chấm bài / xem tiến độ module khi Leader nhóm MTE ủy quyền tạm thời.
6. `components/MainLayout.tsx` — Đồng bộ điều kiện hiển thị menu `Quản lý module` và `Điểm học tập TB` theo `moduleAccess`.

---

## 5. Tiêu chí nghiệm thu (Acceptance Criteria)

- [ ] **AC1 — Lưu động & Đồng bộ 2 chiều:** Khi chỉ định Admin module (ở bất kỳ module cũ hay module mới tạo) và chọn chỉ bật `Duyệt & chấm bài` + `Xem tiến độ`, cấu hình này được lưu vào CSDL; mở sang `Tổ chức & phân quyền → Chức vụ & quyền` bấm **Sửa** được ngay chức vụ đó và khi đổi quyền ở một bên thì bên kia cập nhật đúng.
- [ ] **AC2 — Đúng phạm vi Nhóm MTE phụ trách (1 nhóm & nhiều nhóm):** Nhóm trưởng phụ trách Nhóm 01 chỉ thấy bài nộp và tiến độ của thành viên Nhóm 01 (không thấy Nhóm 02..08). Nếu một người phụ trách đồng thời Nhóm 01 và Nhóm 04 thì thấy và chấm được bài của cả Nhóm 01 lẫn Nhóm 04.
- [ ] **AC3 — Ẩn triệt để quyền thừa (Cấu hình & Thư viện):** Nhóm trưởng / Nhóm phó hoặc Admin module không được bật `EDIT_MODULE_CONFIG` và `MANAGE_LIBRARY` khi vào `/admin-modules` sẽ **không thấy** tab `Cấu hình module` và tab `Thư viện sách & tài liệu`, đồng thời gọi trực tiếp API sửa module hoặc sửa/xóa/nhập sách đều bị từ chối `403 Forbidden`.
- [ ] **AC4 — Gán linh hoạt cả theo Chức vụ lẫn Cá nhân:** Admin vừa có thể bật quyền chấm một số module cho toàn bộ chức vụ `Leader nhóm MTE`, vừa có thể chỉ định riêng 1–2 Nhóm trưởng/Nhóm phó cụ thể vào một module chuyên biệt mà các Nhóm trưởng khác không bị hiện module đó.
- [ ] **AC5 — Áp dụng cho mọi Module tạo mới:** Khi Admin / Trưởng ban Học tập bấm `Tạo module` mới, cơ chế chỉ định quyền con động, phạm vi nhóm MTE và ánh xạ sang `Chức vụ & quyền` hoạt động ngay lập tức cho module mới đó.
- [ ] **AC6 — Ủy quyền tạm thời:** Leader nhóm MTE ủy quyền quyền chấm bài module cho Phó nhóm trong 7 ngày -> Phó nhóm vào chấm được bài của đúng nhóm đó và hệ thống ghi nhận *"làm thay cho Leader"*; hết 7 ngày quyền tự động hết hiệu lực.
