# STATUS — Project Memory & Roadmap

**Updated:** 2026-12-01  
**Stack:** TypeScript + Phaser 3 + Vite + Capacitor (Android)  
**Verification:** `tsc --noEmit` (0 errors) · `npm test` (**350 passed, 0 failed**) · `npm run build` (passed)

---

## 1. Đã hoàn thành hôm nay (2026-12-01)

### A. Gameplay, Solver & Xử lý Fail/Retry
- **Chính xác hóa trạng thái Fail khi hết lượt (`GameScene.ts`, `engine.ts`, `session.ts`):**
  - Bỏ cảnh báo ngõ cụt giữa chừng (`Soft Deadlock`), không chặn hoặc tự ý reset bàn chơi khi người chơi vẫn còn lượt đi.
  - Chỉ bật modal **LEVEL FAILED** (`showDeadlockModal('no_moves')`) khi thực sự hết nước đi (`dead === 'no_moves'`), giữ nguyên trạng thái để người chơi chủ động chọn **Retry** hoặc dùng **Undo / +Tube / Shuffle**.
  - Bổ sung `GameSession.findSolvableUndoSteps()` kiểm tra lịch sử Undo có còn đường thắng.
- **Nâng cấp Hint Engine (`src/core/solver.ts`, `src/core/session.ts`, `GameScene.ts`):**
  - Thêm `Solver.solveStateBudgeted()` và `Solver.findHint()` (`8000` nodes / `180ms`) ưu tiên tìm đường đi chắc chắn tới đích thắng kèm `stepsToWin`.
  - Nâng cấp `scoreMove()` ở nhánh fallback: ưu tiên mở khóa, lật bi `?`, dọn ống và phạt nặng (`-120`) nước đi dẫn vào `deadReason`.
  - Hiển thị trực quan khi bấm Hint: tự nhấc đoạn bi nguồn (`selectSegment`), viền sáng 2 ống, vẽ mũi tên `src → dst` và banner số bước tới đích.
- **Nút Retry nhanh & Auto-Finish (`GameScene.ts`):**
  - Phóng to nút **Auto-Finish** (`360×72`, chữ `21px`) dễ bấm trên điện thoại.
  - Thêm nút **Retry (`↺`)** xác nhận 2 chạm trên Top HUD và trong modal Settings để chơi lại bất cứ lúc nào khi đang chơi.

### B. Giao diện Tối giản, Splash Screen & Capybara Noel 2D
- **Capybara Noel 2D mới (`art/capybara_noel_bell*`, `public/assets/animals/capybara_noel_sheet.png`):**
  - Thiết kế chuẩn `art_style_guide_duolingo_chunky_cartoon.md` (nón Noel đỏ + vòng cổ chuông vàng), tách nền trong suốt và tạo sprite sheet **16 frames** (thở squash-and-stretch, chớp mắt kawaii, chuông & pom-pom đung đưa).
  - Tắt tương tác chạm vào Capybara ở popup Thắng/Thua (`interactive = false`), giữ tương tác ở Home.
- **Logo App Icon, Splash & Loading Screen (`index.html`, `BootScene.ts`):**
  - Thiết kế Logo đầu Capybara đội nón Noel (`public/assets/logo_capybara_noel.png`, `public/favicon.png`).
  - Dựng HTML Splash Screen + thanh tiến độ đồng bộ trực tiếp với `BootScene.preload()`, tự fade-out khi vào `HomeScene`.
- **Tối giản Home, Map & In-Game HUD (`HomeScene.ts`, `MapScene.ts`, `GameScene.ts`):**
  - Thu gọn Top HUD in-game (`70px`) và thanh Action Bar (`Undo / Hint / Tube / Shuffle` dạng pill `86×40`).
  - Tinh giản `HomeScene` (bỏ banner thừa, spotlight Capybara ở trung tâm, 3 pill `🎁 Shop / 🎡 Spin / 🎨 Skins`, nút `PLAY` lớn + `DAILY / LEVEL MAP`).
  - Sửa và đồng bộ 5 tab Footer ở cả `HomeScene` và `MapScene`: `🏪 Shop`, `🎉 Events` (modal Daily Challenge / Spin / Quests), `🏠 Home`, `🧭 Map`, `⚙️ Settings` (nút gạt trượt mượt ON/OFF).
  - Đảm bảo reload trang luôn về `HomeScene` (không kẹt vào level ở chế độ dev).

### C. Global Debug Hub & Research Tools (`src/core/debug.ts`, `src/core/debug_hub.ts`, `src/main.ts`)
- Tách Debug khỏi game chính: chỉ kích hoạt qua `/debug`, `?debug=1`, `#debug`, phím `F9` / `Shift+D`, hoặc chạm 5 lần vào `LEVEL X`.
- **Global Debug Hub** hoạt động trên **mọi scene** với kiến trúc registry (`registerDebugAction`), gồm 4 tab (`🧭 Scenes`, `🧪 Features`, `🎮 Level`, `💰 Meta`):
  - **FPS & Performance Overlay** toàn cục (`cur / min / avg FPS`, `Frame ms`, `Scene`, `JS Heap MB`).
  - **Nút chuyển đổi Linh vật (`🔄 AUTO / 🐾 CORE CHÍNH / 🎄 SỰ KIỆN Noel`)** để test song song Rigby2D gốc và Capybara Noel 2D mới.
  - **Admin Level Checker** quét hàng loạt màn lỗi qua 5 Tier, lật bi `?`, mở khóa, tự giải màn, preview modals và quản lý save/analytics.

---

## 2. Đã hoàn thành bổ sung (2026-12-01 — Roadmap)

### 1. Cân bằng lại đường cong độ khó (Difficulty Curve Smoothing) — *Đã xong*
- `ProgressionState` (`src/core/progression.ts`, `src/core/storage.ts`): thêm `consecutive_fails`; `onFail()` chỉ giảm `-1 tier` sau 2 lần thua liên tiếp và reset khi thắng.
- `Generator.paramsForLevel()` (`src/core/generator.ts`): bổ sung `levelProgress` tăng dần nền cho `locks`, `mystery`, `colors`, `capacity`, giữ floor `targets` ở các màn sau mốc `VERY_HARD` (`Lv 21+`, `Lv 40+`) và giảm dần xác suất `board = 7` ở level cao.

### 2. Bộ công cụ Nghiên cứu & Xuất dữ liệu (Research Benchmark & Export) — *Đã xong*
- Tạo `src/core/research.ts`: `runDifficultyBenchmark()` (`avgNodes`, `solveTimeMs`, `optimalMoves`, `branchingFactor`), `MoveTraceLogger` (gắn vào `GameScene.ts`), `toBenchmarkCsv()`, `toMoveTraceCsv()`, `toResearchJson()`, `downloadTextFile()`.
- Đăng ký vào Global Debug Hub (`src/core/debug_hub.ts`): `Benchmark Lv 1..100`, `Benchmark Full Lv 1..500`, `Export Research JSON`, `Export Move Trace CSV`.

### 3. Đồng bộ App Icon & Splash cho Android Build (Capacitor) — *Đã xong*
- Generate đầy đủ 26 asset PNG (`mipmap-mdpi` đến `mipmap-xxxhdpi` và `drawable*/splash.png`) từ `public/assets/logo_capybara_noel.png`.
- Cấu hình `SplashScreen` trong `capacitor.config.ts` (`#0F172A`, `androidSplashResourceName: 'splash'`).

### 4. Polish Audio & Micro-interactions — *Đã xong*
- Thêm `SoundManager.playJingle()` (`src/audio/sound.ts`) và gắn vào `CapybaraMascot` khi chạm tại `HomeScene.ts`.
- Thêm hiệu ứng tuyết rơi nhẹ (`spawnSnowfallIfThemeActive()`) tại `HomeScene.ts` khi theme `christmas` (hoặc override `event`) đang bật.

### 5. Tinh giản cụm nút hành động trên Home (`HomeScene.ts`) — *Đã xong*
- Bỏ nút **LEVEL MAP** khỏi `buildPlaySection()` trên màn hình Home (tab `🧭 Map` đã có sẵn ở thanh Footer bar).
- Giữ lại **2 nút** cân xứng (`PLAY LEVEL` và `DAILY CHALLENGE`), căn giữa (`x = 360`) và đồng bộ chiều rộng (`560px`) hài hòa trên màn hình Home.

### 6. Chỉnh kích thước Footer lớn hơn & Căn chỉnh Header/Footer chuẩn mọi thiết bị (`src/scenes/layout.ts`, `HomeScene.ts`, `MapScene.ts`, `GameScene.ts`, `index.html`) — *Đã xong*
- Khai báo biến CSS `safe-area-inset-*` (`--sat`, `--sab`, `--sal`, `--sar`) trong `index.html` và tạo helper dùng chung `src/scenes/layout.ts` (`getSafeAreaInsets()`, `getScreenLayout()`, `buildBottomNav()`), tự động quy đổi vùng an toàn sang tọa độ ảo Phaser (trừ phần letterbox của `Scale.FIT`).
- Tăng kích thước Footer bar dùng chung lên `696×128` (`bo góc 28`), icon `36px / 33px`, nhãn tab `18px` bold, vùng chạm `134×118`, đồng bộ giữa `HomeScene.ts` và `MapScene.ts`.
- Căn chỉnh Header, Action Bar, Board, nút `Auto-Finish` và `StagePreviewBar` theo `safeTop` / `safeBottom` trên mọi tỷ lệ màn hình (`HomeScene.ts`, `MapScene.ts`, `GameScene.ts`).

### 7. Cho phép kéo/di chuyển nút DevTool quanh 4 cạnh/góc màn hình (`src/core/debug_hub.ts`) — *Đã xong*
- Hỗ trợ kéo thả mượt bằng Pointer Events (`pointerdown` / `pointermove` / `pointerup`) cho `#nozvi-debug-fab` (phân biệt chạm mở modal và kéo di chuyển > `6px`).
- Tự động hít (snap) về cạnh gần nhất (`left`, `right`, `top`, `bottom`) hoặc góc (khi cách mép ≤ `36px`), tôn trọng `safe-area-inset-*` và tự cập nhật khi resize/xoay màn hình.
- Lưu vị trí `{ edge, ratio }` vào `localStorage` (`nozvi_debug_fab_pos_v1`) để giữ nguyên qua các lần chuyển scene và reload.

### 8. Căn giữa Capybara trong vòng tròn spotlight trang Home (`HomeScene.ts`) — *Đã xong*
- Sửa lỗi `midShift` dịch `sprite.y` sau khi khởi tạo nhưng `CapybaraMascot.baseY` không được cập nhật (khi chạm `react('cheer')` làm Capybara nhảy lệch lên khỏi vòng tròn), bằng cách truyền `yOffset` (`midShift`) trực tiếp vào `buildTitle()`, `buildShowcaseCard()` và `buildPlaySection()`.
- Tinh chỉnh tọa độ và kích thước (`y = 472 + yOffset`, `heightPx = 212`) để trọng tâm hình ảnh nằm chính giữa vòng tròn spotlight (`358 + yOffset`, bán kính `134`).

### 9. Rà soát & căn chỉnh vị trí Capybara trên toàn bộ màn hình và popup (`GameScene.ts`, `MapScene.ts`, `capybara_mascot.ts`) — *Đã xong*
- Sửa lỗi hardcode tọa độ Y (`692`, `565`) ở popup **Victory** và **Level Failed** trong `GameScene.ts` (bị lệch khi tỷ lệ màn hình dài hơn `1280px` như `20:9`), chuyển sang neo theo `this.scale.height / 2 + 54` và `this.scale.height / 2 - 75` để khớp tâm vòng glow trên mọi thiết bị và cả 2 chế độ linh vật (**Capybara Noel 2D** & **Rigby2D core**).
- Tinh chỉnh vị trí `CapybaraMascot` trong `StagePreviewBar` (`MapScene.ts`, `previewTop + 86`) để cân tâm dọc trong khung preview `98px`.
- Cập nhật `openAvatarPickerModal()` (`src/rigby/capybara_mascot.ts`) dùng `scene.scale.height / 2` và `scene.scale.height` để modal và backdrop phủ kín toàn màn hình ở mọi tỷ lệ.

### 10. Hệ thống giữ chuỗi thắng & Đống lửa sưởi ấm Capybara (`src/core/streak.ts`, `src/ui/campfire_flame.ts`, `HomeScene.ts`, `GameScene.ts`) — *Đã xong*
- Tạo `src/core/streak.ts` với 5 cấp độ ngọn lửa theo `winStreak`: **Cấp 0 (`0`)** chưa nhóm lửa, **Cấp 1 (`1–2`)** lửa nhỏ ấm áp, **Cấp 2 (`3–4`)** lửa bùng cháy, **Cấp 3 (`5–9`)** lửa lớn rực rỡ, **Cấp 4 (`10+`)** lửa xanh lam huyền thoại.
- Tạo component `CampfireFlame` (`src/ui/campfire_flame.ts`) với đống củi, vòng đá, khói mỏng khi tắt và ngọn lửa đa lớp bập bùng + tàn lửa bay lên + quầng sáng ấm khi cháy.
- Đặt đống lửa ngay cạnh Capybara trong vòng tròn spotlight ở `HomeScene.ts` (kèm modal chi tiết 5 cấp khi chạm vào đống lửa).
- Đồng bộ màu sắc badge `🔥` trên Top HUD, hiển thị `CampfireFlame` + nhãn thăng cấp lửa trong popup **Victory**, và cảnh báo mất lửa trong popup **Level Failed** (`GameScene.ts`).

### 11. Bộ công cụ test Streak & từng cấp ngọn lửa trong Global DevTool (`src/core/debug_hub.ts`) — *Đã xong*
- Thêm vào tab `💰 Meta` các nút: `💨 Mất chuỗi` (`winStreak = 0`), `🔥 +1 Chuỗi`, 4 mẫu nhanh cho **Cấp 1 (`1`)**, **Cấp 2 (`3`)**, **Cấp 3 (`5`)**, **Cấp 4 (`10`)**, và `🎛️ Nhập số chuỗi tùy ý...` (`0–999`).
- Tự động lưu `StorageService` và `restart` scene hiện tại để xem ngay hiệu ứng đống lửa & Capybara.

### 12. Cơ chế "Cứu chuỗi 🔥" bằng Xu khi thua (`GameScene.ts`, `src/core/streak.ts`) — *Đã xong*
- Gắn `getStreakRescueCost(lostStreak)` vào `showDeadlockModal()` (`GameScene.ts`): khi `lostStreak > 0`, hiển thị nút `🔥 CỨU LỬA (-X 🪙)` ngay cạnh `↺ TRY AGAIN`.
- Khi đủ Xu và bấm cứu: trừ Xu, khôi phục `winStreak = lostStreak`, lưu `StorageService`, cập nhật HUD, phát `playFlameIgnite()`, cho Capybara phản ứng `cheer` và cập nhật trạng thái `✓ ĐÃ CỨU 🔥X`; nếu thiếu Xu sẽ hiện thông báo thiếu Xu.

### 13. Âm thanh & tương tác sưởi ấm giữa Capybara và Đống lửa (`src/audio/sound.ts`, `HomeScene.ts`, `GameScene.ts`) — *Đã xong*
- Thêm `playFlameIgnite()` và `playFlameLevelUp()` vào `SoundManager` (`src/audio/sound.ts`).
- Gắn `playFlameLevelUp()` vào `showWinModal()` (`GameScene.ts`) khi ngọn lửa thăng cấp.
- Khi chạm vào đống lửa ở `HomeScene.ts`, phát `playFlameIgnite()`, kích hoạt `homeMascot.react('cheer', false)` và hiện bong bóng thoại ấm áp theo từng cấp độ lửa (chạm lần nữa khi bong bóng đang mở để xem bảng 5 cấp).

### 14. Bộ chẩn đoán bàn chơi & Bảng kiểm tra 500 màn (`src/core/level_case.ts`, `tools/level_table.ts`, `docs/LEVEL_CHECKS.md`, `docs/CODEMAP.md`, `docs/README.md`) — *Đã xong*
- Tạo `src/core/level_case.ts` (`checkBoard()`, `winsOnReplay()`, `describeCheck()`) phân loại trạng thái bàn chơi (`solved`, `no_moves`, `inconclusive`).
- Tạo `tools/level_table.ts` xuất bảng `docs/LEVEL_CHECKS.md` quét toàn bộ **2.456 tổ hợp** (level 1–500 × các Tier 1–5), kết quả **2.456 passed, 0 failed**.
- Cập nhật chỉ mục tài liệu trong `docs/README.md` và `docs/CODEMAP.md`.

### 15. Rà soát & ghi nhận báo cáo lỗi core gameplay (`bug.md`) — *Đã xong*
- Đối chiếu source và spec để lập `bug.md` ghi nhận **6 lỗi gameplay** (3 High: Daily ghi đè session Campaign, Undo sau Extra Tube/Shuffle đếm thiếu move, thứ tự collect/unlock khi ống mới mở đã đầy; 3 Medium: thiếu bonus lật bi `?` trong fallback hint, Map replay dùng badge của level cũ, `storage.ts` chấp nhận board state không đồng nhất) và **4 khoảng trống thiết kế/đo lường**.

### 16. Mở rộng bộ kiểm thử tự động (`tests/run_tests.ts`) — *Đã xong*
- Bổ sung test cho `checkBoard()`, soft deadlock, `findSolvableUndoSteps()`, `ProgressionState` (giảm tier sau 2 lần thua liên tiếp), `Generator` ở level cao, `MoveTraceLogger` / `runDifficultyBenchmark()`, và hệ thống `streak` 5 cấp ngọn lửa (**350 passed, 0 failed**).

### 17. Sync Capacitor & Build Android Debug APK (`android/`) — *Đã xong*
- Đồng bộ web assets và cấu hình sang `android/` (`capacitor.config.json`, `AndroidManifest.xml`, `res/xml/config.xml`) và build thành công `android/app/build/outputs/apk/debug/app-debug.apk`.

---

## 3. Chuẩn bị làm tiếp theo

### 1. Xử lý các lỗi & regression checks trong `bug.md`
- Ưu tiên xử lý 3 lỗi **High**: tách storage key cho Daily/Campaign, giữ đúng move count khi Undo sau Extra Tube/Shuffle, và xử lý collect ống mới mở khóa đã đầy trước khi kiểm tra deadlock `no_moves`.
- Tiếp tục xử lý 3 lỗi **Medium** và bổ sung regression tests tương ứng vào `tests/run_tests.ts`.

### 2. Visual QA thực tế trên trình duyệt & nhiều tỷ lệ màn hình
- Dùng bộ nút test Streak mới trong Global DevTool (`💰 Meta`) để kiểm tra trực quan cả 5 cấp độ đống lửa (`0`, `1–2`, `3–4`, `5–9`, `10+`) cạnh Capybara trên `HomeScene`, `GameScene` (popup Victory / Level Failed) và `MapScene` (`StagePreviewBar`).
- Kiểm tra chéo cả 2 chế độ linh vật (**Capybara Noel 2D** & **Rigby2D core**) ở tỷ lệ `16:9` và `20:9` (điện thoại dài).

### 3. QA thực tế bản Android APK (`app-debug.apk`) trên điện thoại thật
- Cài đặt `android/app/build/outputs/apk/debug/app-debug.apk` lên thiết bị thật để kiểm tra Splash Screen & App Icon Capybara Noel, `safe-area-inset` (tai thỏ/thanh điều hướng), FPS, âm thanh và thao tác kéo nút DevTool trên màn hình cảm ứng.
