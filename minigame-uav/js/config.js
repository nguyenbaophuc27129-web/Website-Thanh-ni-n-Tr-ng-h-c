/* ============================================================
   CẤU HÌNH WEBSITE MINIGAME - WORKSHOP UAV 2026
   Câu hỏi, luật chơi (giây/câu, điểm) và việc chấm điểm do máy chủ
   TNTH quản lý — trang này chỉ gọi API cùng tên miền.
   ============================================================ */

const CONFIG = {
  GAME_CODE: 'uav-2026',        // mã minigame trên máy chủ
  API_BASE: '/api/minigame',    // API cùng tên miền
  REFRESH_LEADERBOARD_SEC: 20,  // tự động cập nhật bảng vàng (giây)
  GATE_RECHECK_SEC: 30,         // kiểm tra lại cổng mở/đóng khi đang hiện màn chờ (giây)
  TIMEZONE: 'Asia/Ho_Chi_Minh', // giờ hiển thị lịch mở cổng

  // ----- Thông tin chương trình -----
  EVENT: {
    FULL_NAME: 'Workshop "Sinh viên kiến tạo tương lai công nghệ bay không người lái" năm 2026',
    SHORT_NAME: 'Workshop UAV 2026',
    MINIGAME_NAME: 'Thử thách Sáng tạo UAV',
    PANEL_NAME: 'Tọa đàm, giao lưu "Từ ý tưởng đến bầu trời"',
    TIME: '07h30 - 10h30, thứ Hai, ngày 30/11/2026',
    LOCATION: 'Đại học Phenikaa, Hà Nội',
    ORGANIZER: 'Trung tâm Hỗ trợ và Phát triển Sinh viên Việt Nam',
    SUPPORT: 'Ban Tổ chức: Nguyễn Ngọc Anh - 0914.971.970',
  },
};
