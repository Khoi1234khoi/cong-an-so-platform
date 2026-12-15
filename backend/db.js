const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_FILE = path.join(__dirname, 'db.json');
const UPLOAD_DIR = path.join(__dirname, 'private_uploads');

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 32);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function nowISO() {
  return new Date().toISOString();
}

function nowVN() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function createSeedData() {
  const demoPw = hashPassword('123456');

  // Create a small real sample SVG attachment file in private_uploads for Test Case 6
  const sampleFileKey = 'sample_pa_0026.svg';
  const sampleSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300"><rect width="480" height="300" fill="#174937"/><text x="24" y="130" fill="#ffffff" font-family="sans-serif" font-size="20">Ảnh minh chứng hiện trường #PA-2026-0026</text><text x="24" y="168" fill="#E7C25B" font-family="sans-serif" font-size="14">Lưu tại private_uploads — Chỉ mở qua API có kiểm tra quyền</text></svg>`;
  fs.writeFileSync(path.join(UPLOAD_DIR, sampleFileKey), sampleSvg, 'utf8');

  return {
    unit: {
      id: 'ward_hoabinh',
      name: 'Công an cấp cơ sở · Toàn quốc',
      hotline: '113 / 069 234 1113',
      address: 'Hệ thống kết nối Công an xã, phường, thị trấn trên toàn quốc'
    },
    users: [
      {
        id: 'citizen_lan',
        username: 'lan',
        role: 'citizen',
        unit_id: 'ward_hoabinh',
        full_name: 'Nguyễn Thị Lan',
        phone: '0912 345 678',
        area_id: 'to-3',
        password_hash: demoPw,
        active: true,
        created_at: '2026-12-01T08:00:00Z'
      },
      {
        id: 'citizen_nam',
        username: 'nam',
        role: 'citizen',
        unit_id: 'ward_hoabinh',
        full_name: 'Trần Văn Nam',
        phone: '0987 111 222',
        area_id: 'to-3',
        password_hash: demoPw,
        active: true,
        created_at: '2026-12-01T08:05:00Z'
      },
      {
        id: 'officer_tuan',
        username: 'tuan',
        role: 'officer',
        unit_id: 'ward_hoabinh',
        full_name: 'Thiếu tá Vũ Đình Tuấn',
        rank: 'Thiếu tá',
        title: 'Cảnh sát khu vực',
        phone: '0913 550 101',
        shift: 'Thứ 2, Thứ 4 (08:00 – 11:30)',
        password_hash: demoPw,
        active: true,
        created_at: '2026-12-01T08:10:00Z'
      },
      {
        id: 'officer_minh',
        username: 'minh',
        role: 'officer',
        unit_id: 'ward_hoabinh',
        full_name: 'Đại úy Lê Quang Minh',
        rank: 'Đại úy',
        title: 'Cảnh sát khu vực',
        phone: '0913 550 103',
        shift: 'Thứ 3, Thứ 5 (14:00 – 17:00)',
        password_hash: demoPw,
        active: true,
        created_at: '2026-12-01T08:12:00Z'
      },
      {
        id: 'officer_huong',
        username: 'huong',
        role: 'officer',
        unit_id: 'ward_hoabinh',
        full_name: 'Thượng úy Phạm Thu Hương',
        rank: 'Thượng úy',
        title: 'Cảnh sát khu vực',
        phone: '0913 550 104',
        shift: 'Thứ 2, Thứ 6 (08:00 – 11:30)',
        password_hash: demoPw,
        active: true,
        created_at: '2026-12-01T08:15:00Z'
      },
      {
        id: 'officer_bao',
        username: 'bao',
        role: 'officer',
        unit_id: 'ward_hoabinh',
        full_name: 'Đại úy Đặng Quốc Bảo',
        rank: 'Đại úy',
        title: 'Cảnh sát khu vực',
        phone: '0913 550 106',
        shift: 'Thứ 4, Thứ 6 (14:00 – 17:00)',
        password_hash: demoPw,
        active: true,
        created_at: '2026-12-01T08:18:00Z'
      },
      {
        id: 'unit_admin',
        username: 'admin',
        role: 'unit_admin',
        unit_id: 'ward_hoabinh',
        full_name: 'Trung tá Nguyễn Hoàng Anh',
        rank: 'Trung tá',
        title: 'Trưởng Công an phường',
        phone: '0913 550 100',
        password_hash: demoPw,
        active: true,
        created_at: '2026-12-01T08:00:00Z'
      }
    ],
    areas: [
      { id: 'to-1', unit_id: 'ward_hoabinh', name: 'Tổ dân phố số 1', streets: 'Đường Hòa Bình, Ngõ 12 – 28', households: 245 },
      { id: 'to-2', unit_id: 'ward_hoabinh', name: 'Tổ dân phố số 2', streets: 'Phố Quang Trung, Khu tập thể A1', households: 310 },
      { id: 'to-3', unit_id: 'ward_hoabinh', name: 'Tổ dân phố số 3', streets: 'Phố Trần Phú, Chung cư Hòa Bình', households: 420 },
      { id: 'to-4', unit_id: 'ward_hoabinh', name: 'Tổ dân phố số 4', streets: 'Đường Nguyễn Trãi, Ngõ 45', households: 280 },
      { id: 'to-5', unit_id: 'ward_hoabinh', name: 'Tổ dân phố số 5', streets: 'Khu đô thị Nam Hòa Bình', households: 365 },
      { id: 'to-6', unit_id: 'ward_hoabinh', name: 'Tổ dân phố số 6', streets: 'Phố Lê Lợi, Chợ Hòa Bình', households: 295 }
    ],
    officer_areas: [
      { officer_id: 'officer_tuan', area_id: 'to-1', unit_id: 'ward_hoabinh' },
      { officer_id: 'officer_tuan', area_id: 'to-2', unit_id: 'ward_hoabinh' },
      { officer_id: 'officer_minh', area_id: 'to-3', unit_id: 'ward_hoabinh' },
      { officer_id: 'officer_huong', area_id: 'to-3', unit_id: 'ward_hoabinh' },
      { officer_id: 'officer_minh', area_id: 'to-4', unit_id: 'ward_hoabinh' },
      { officer_id: 'officer_huong', area_id: 'to-5', unit_id: 'ward_hoabinh' },
      { officer_id: 'officer_bao', area_id: 'to-6', unit_id: 'ward_hoabinh' }
    ],
    reports: [
      {
        id: 'rep-1',
        code: 'PA-2026-0026',
        citizen_id: 'citizen_lan',
        is_anonymous: false,
        unit_id: 'ward_hoabinh',
        area_id: 'to-3',
        category: 'Trật tự đô thị & giao thông',
        title: 'Xe tải thường xuyên đỗ cản lối đi đầu ngõ tại Tổ 3',
        location: 'Đầu ngõ 18 phố Trần Phú, Tổ 3',
        description: 'Khoảng 18h–21h hằng ngày có xe tải nhỏ đỗ chắn gần hết lối rẽ vào ngõ 18, gây ùn tắc và khuất tầm nhìn.',
        assigned_officer_id: 'officer_minh',
        status: 'in_progress',
        reject_reason: '',
        response: '',
        created_at: '13/12/2026 08:30'
      },
      {
        id: 'rep-2',
        code: 'PA-2026-0025',
        citizen_id: 'citizen_lan',
        is_anonymous: true,
        unit_id: 'ward_hoabinh',
        area_id: 'to-3',
        category: 'An ninh trật tự khu dân cư',
        title: 'Phản ánh ẩn danh tụ điểm mở nhạc lớn quá 23h gây mất ANTT',
        location: 'Sân sau chung cư Hòa Bình, Tổ 3',
        description: 'Quán ăn đêm tại sân sau thường xuyên mở loa kéo lớn sau 23h gây ảnh hưởng người già và trẻ nhỏ.',
        assigned_officer_id: null,
        status: 'pending_assignment',
        reject_reason: '',
        response: '',
        created_at: '13/12/2026 07:15'
      },
      {
        id: 'rep-3',
        code: 'PA-2026-0021',
        citizen_id: 'citizen_lan',
        is_anonymous: false,
        unit_id: 'ward_hoabinh',
        area_id: 'to-4',
        category: 'Hạ tầng & an toàn ban đêm',
        title: 'Đèn chiếu sáng ngõ 45 Nguyễn Trãi bị hỏng nhiều ngày',
        location: 'Ngõ 45 đường Nguyễn Trãi, Tổ 4',
        description: 'Hai bóng đèn đường đoạn giữa ngõ 45 bị tắt, buổi tối rất tối và tiềm ẩn nguy cơ mất an toàn.',
        assigned_officer_id: 'officer_minh',
        status: 'closed',
        reject_reason: '',
        response: 'CSKV Tổ 4 đã phối hợp tổ dân phố và bộ phận đô thị phường kiểm tra, thay mới 02 bóng đèn LED.',
        created_at: '08/12/2026 19:40'
      }
    ],
    report_attachments: [
      {
        id: 'att-1',
        report_id: 'rep-1',
        uploaded_by: 'citizen_lan',
        file_name: 'hien_truong_ngo18.svg',
        storage_key: sampleFileKey,
        mime_type: 'image/svg+xml',
        size_bytes: Buffer.byteLength(sampleSvg),
        is_public: true,
        created_at: '13/12/2026 08:30'
      }
    ],
    report_events: [
      {
        id: 'ev-1',
        report_id: 'rep-1',
        actor_id: 'citizen_lan',
        event_type: 'created',
        from_status: null,
        to_status: 'pending_assignment',
        message: 'Người dân gửi phản ánh mới.',
        is_public: true,
        created_at: '13/12/2026 08:30'
      },
      {
        id: 'ev-2',
        report_id: 'rep-1',
        actor_id: 'unit_admin',
        event_type: 'assigned',
        from_status: 'pending_assignment',
        to_status: 'pending_acceptance',
        message: 'Quản trị đơn vị phân công Đại úy Lê Quang Minh (CSKV Tổ 3) phụ trách.',
        is_public: true,
        created_at: '13/12/2026 09:05'
      },
      {
        id: 'ev-3',
        report_id: 'rep-1',
        actor_id: 'unit_admin',
        event_type: 'internal_note',
        from_status: 'pending_acceptance',
        to_status: 'pending_acceptance',
        message: '[Nội bộ] Kết hợp tổ tuần tra buổi tối 19h kiểm tra thực tế.',
        is_public: false,
        created_at: '13/12/2026 09:10'
      },
      {
        id: 'ev-4',
        report_id: 'rep-1',
        actor_id: 'officer_minh',
        event_type: 'accepted',
        from_status: 'pending_acceptance',
        to_status: 'in_progress',
        message: 'Đại úy Lê Quang Minh đã xác nhận tiếp nhận và chuyển sang Đang xử lý.',
        is_public: true,
        created_at: '13/12/2026 09:20'
      },
      {
        id: 'ev-5',
        report_id: 'rep-2',
        actor_id: 'citizen_lan',
        event_type: 'created',
        from_status: null,
        to_status: 'pending_assignment',
        message: 'Người dân gửi phản ánh mới (chế độ Ẩn danh).',
        is_public: true,
        created_at: '13/12/2026 07:15'
      },
      {
        id: 'ev-6',
        report_id: 'rep-3',
        actor_id: 'unit_admin',
        event_type: 'closed',
        from_status: 'responded',
        to_status: 'closed',
        message: 'Quản trị đơn vị xác nhận đóng hồ sơ hoàn tất.',
        is_public: true,
        created_at: '10/12/2026 10:00'
      }
    ],
    announcements: [
      {
        id: 'ann-1',
        unit_id: 'ward_hoabinh',
        author_id: 'unit_admin',
        approved_by: 'unit_admin',
        type: 'Văn bản',
        title: 'Quy chế tiếp nhận góp ý tại bộ phận tiếp dân Phường Hòa Bình',
        summary: 'Ban hành quy trình chuẩn tiếp nhận, phân loại và phản hồi góp ý của nhân dân trên Cổng Công an số.',
        content: 'Quy chế quy định rõ thời hạn tiếp nhận phản ánh trong vòng 04 giờ làm việc, phân công đúng Cảnh sát khu vực phụ trách địa bàn và công khai tiến độ giải quyết. Người dân có quyền bật chế độ ẩn danh theo Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15.',
        status: 'published',
        published_at: '12/12/2026'
      },
      {
        id: 'ann-2',
        unit_id: 'ward_hoabinh',
        author_id: 'officer_minh',
        approved_by: 'unit_admin',
        type: 'Cảnh báo lừa đảo',
        title: 'Cảnh báo thủ đoạn giả danh Công an yêu cầu cập nhật VNeID và cung cấp mã OTP',
        summary: 'Công an phường KHÔNG yêu cầu người dân cài ứng dụng lạ (.apk), cung cấp mã OTP hay chuyển tiền qua điện thoại.',
        content: 'Khi nhận cuộc gọi tự xưng Cảnh sát khu vực yêu cầu cài app lạ hoặc đọc mã OTP, người dân tuyệt đối không làm theo và liên hệ trực tiếp số CSKV trên ứng dụng hoặc đường dây nóng 024 3825 1113.',
        status: 'published',
        published_at: '11/12/2026'
      },
      {
        id: 'ann-3',
        unit_id: 'ward_hoabinh',
        author_id: 'unit_admin',
        approved_by: 'unit_admin',
        type: 'Thông báo',
        title: 'Lịch hỗ trợ kích hoạt VNeID mức 2 lưu động tại Tổ 3 và Tổ 5 cuối tuần',
        summary: 'Tổ công tác lưu động hỗ trợ người cao tuổi và công dân kích hoạt định danh điện tử mức 2.',
        content: 'Địa điểm: Nhà văn hóa Tổ 3 (sáng Thứ 7) và Nhà văn hóa Tổ 5 (chiều Thứ 7). Đề nghị công dân mang theo thẻ Căn cước và điện thoại thông minh.',
        status: 'published',
        published_at: '10/12/2026'
      },
      {
        id: 'ann-4',
        unit_id: 'ward_hoabinh',
        author_id: 'officer_minh',
        approved_by: null,
        type: 'Cảnh báo lừa đảo',
        title: '[Bản nháp] Cảnh báo chiêu trò lừa đảo tuyển cộng tác viên chốt đơn cuối năm',
        summary: 'Bản nháp do Đại úy Lê Quang Minh soạn thảo, chờ Quản trị đơn vị phê duyệt.',
        content: 'Nội dung bản nháp phục vụ kiểm thử Ca 4 & Ca 7: Khách/Người dân không thấy bài nháp; Cán bộ khác không được sửa/xóa bản nháp này.',
        status: 'draft',
        published_at: null
      }
    ],
    leaders: [
      { id: 'ld-1', name: 'Trung tá Nguyễn Hoàng Anh', role: 'Trưởng Công an phường', scope: 'Phụ trách chung & tiếp công dân định kỳ', schedule: 'Sáng Thứ 5 (08:00 – 11:30)', phone: '024 3825 1101' },
      { id: 'ld-2', name: 'Thiếu tá Trần Mạnh Hùng', role: 'Phó Trưởng Công an phường', scope: 'Phòng chống tội phạm, ANTT & giải quyết tin báo', schedule: 'Chiều Thứ 3 (14:00 – 17:00)', phone: '024 3825 1102' },
      { id: 'ld-3', name: 'Thiếu tá Bùi Thị Mai Lan', role: 'Phó Trưởng Công an phường', scope: 'CSKV, quản lý cư trú, Căn cước & dịch vụ công', schedule: 'Sáng Thứ 3 & Thứ 6 (08:00 – 11:30)', phone: '024 3825 1103' },
      { id: 'ld-4', name: 'Ông Đỗ Văn Thắng', role: 'Chủ tịch UBND Phường Hòa Bình', scope: 'Tiếp công dân định kỳ về hành chính – đô thị', schedule: 'Sáng Thứ 4 (08:00 – 11:30)', phone: '024 3825 1100' }
    ],
    reception_schedule: [
      { id: 'ltd-1', date: 'Thứ Hai, 14/12/2026', time: '08:00 – 11:30', officer: 'Thiếu tá Vũ Đình Tuấn', position: 'CSKV (Tổ 1, 2)', room: 'Phòng Tiếp dân số 1 – CAP Hòa Bình', topic: 'Tiếp nhận hồ sơ cư trú & phản ánh ANTT', status: 'Đã lên lịch' },
      { id: 'ltd-2', date: 'Thứ Ba, 15/12/2026', time: '14:00 – 17:00', officer: 'Thiếu tá Trần Mạnh Hùng', position: 'Phó Trưởng CAP', room: 'Phòng Tiếp công dân – Tầng 1', topic: 'Giải quyết phản ánh, kiến nghị ANTT', status: 'Đã lên lịch' },
      { id: 'ltd-3', date: 'Thứ Tư, 16/12/2026', time: '08:00 – 11:30', officer: 'Ông Đỗ Văn Thắng', position: 'Chủ tịch UBND Phường', room: 'Phòng Tiếp dân UBND Phường', topic: 'Tiếp công dân định kỳ hành chính – đô thị', status: 'Đã lên lịch' },
      { id: 'ltd-4', date: 'Thứ Năm, 17/12/2026', time: '08:00 – 11:30', officer: 'Trung tá Nguyễn Hoàng Anh', position: 'Trưởng Công an phường', room: 'Phòng Tiếp dân – CAP Hòa Bình', topic: 'Lịch tiếp công dân định kỳ Trưởng CAP', status: 'Đang diễn ra' }
    ],
    procedures: [
      { id: 'tthc-1', code: '1.004222', title: 'Đăng ký tạm trú', category: 'Cư trú', level: 'Trực tuyến toàn trình', duration: '03 ngày làm việc', fee: '7.000đ (trực tuyến) / 15.000đ (trực tiếp)', docs: ['Tờ khai thay đổi thông tin cư trú (Mẫu CT01).', 'Giấy tờ chứng minh chỗ ở hợp pháp.', 'Ý kiến đồng ý của chủ hộ/chủ sở hữu chỗ ở hợp pháp.'], portal_url: 'https://dichvucong.bocongan.gov.vn' },
      { id: 'tthc-2', code: '1.004218', title: 'Đăng ký thường trú', category: 'Cư trú', level: 'Trực tuyến toàn trình', duration: '07 ngày làm việc', fee: '10.000đ (trực tuyến) / 20.000đ (trực tiếp)', docs: ['Tờ khai CT01.', 'Giấy tờ chứng minh chỗ ở hợp pháp.', 'Giấy tờ chứng minh quan hệ nhân thân (nếu nhập hộ).'], portal_url: 'https://dichvucong.bocongan.gov.vn' },
      { id: 'tthc-3', code: '1.004230', title: 'Xác nhận thông tin về cư trú (Mẫu CT07)', category: 'Cư trú', level: 'Trực tuyến toàn trình', duration: '01 ngày làm việc', fee: 'Miễn phí', docs: ['Nộp trực tuyến trên Cổng DVC/VNeID hoặc tờ khai CT01.', 'Xuất trình Căn cước/VNeID khi nhận kết quả trực tiếp.'], portal_url: 'https://dichvucong.bocongan.gov.vn' },
      { id: 'tthc-4', code: '2.002115', title: 'Cấp, cấp đổi, cấp lại thẻ Căn cước', category: 'Căn cước & VNeID', level: 'Đặt lịch trực tuyến', duration: '07 ngày làm việc', fee: 'Miễn phí (cấp lần đầu/đổi theo độ tuổi)', docs: ['Đặt lịch hẹn trên VNeID hoặc Cổng DVC Bộ Công an.', 'Mang thẻ CCCD cũ (nếu đổi) đến điểm thu nhận sinh trắc học.'], portal_url: 'https://dichvucong.bocongan.gov.vn' },
      { id: 'tthc-5', code: '2.002190', title: 'Đăng ký tài khoản định danh điện tử VNeID mức 2', category: 'Căn cước & VNeID', level: 'Trực tiếp tại CAP', duration: '01 – 03 ngày làm việc', fee: 'Miễn phí', docs: ['Thẻ Căn cước gắn chip còn hiệu lực.', 'Số điện thoại chính chủ và giấy tờ cần tích hợp (GPLX, BHYT...).'], portal_url: 'https://vneid.gov.vn' }
    ],
    wanted_missing: [
      { id: 'TN-2026-01', type: 'Truy nã', level: 'Nguy hiểm', name: 'NGUYỄN VĂN CƯỜNG', birth_year: 1989, hometown: 'Đông Anh, Hà Nội', note: 'Tội danh: Lừa đảo chiếm đoạt tài sản (Điều 174 BLHS) · QĐ số 14/QĐTN-CSĐT', traits: 'Cao 1m72, da ngăm, vết sẹo 2cm dưới đuôi lông mày trái.', last_seen: 'Vắng mặt tại nơi cư trú từ tháng 08/2026.', contact: '024 3825 1113' },
      { id: 'TN-2026-02', type: 'Truy nã', level: 'Đặc biệt', name: 'PHẠM MINH ĐỨC', birth_year: 1993, hometown: 'TP. Hải Phòng', note: 'Tội danh: Trộm cắp tài sản có tổ chức · QĐ số 27/QĐTN-PC02', traits: 'Cao 1m68, dáng gầy, hình xăm nhỏ ở cổ tay phải.', last_seen: 'Di chuyển qua các khu vực bến xe liên tỉnh.', contact: '024 3825 1113 / 113' },
      { id: 'TT-2026-03', type: 'Người mất tích', level: 'Cần hỗ trợ tìm kiếm', name: 'BÀ LÊ THỊ HÒA', birth_year: 1948, hometown: 'Tổ dân phố số 2, Phường Hòa Bình', note: 'Người cao tuổi suy giảm trí nhớ, đi lạc sáng 11/12/2026.', traits: 'Cao 1m52, tóc bạc búi gọn, mặc áo khoác xanh tím than, quần đen.', last_seen: 'Gần Chợ Hòa Bình lúc 08:45 ngày 11/12/2026.', contact: '0913 550 101 (CSKV Tổ 2)' },
      { id: 'TT-2026-04', type: 'Người mất tích', level: 'Truy tìm nhân thân', name: 'CHÁU TRẦN GIA HUY', birth_year: 2012, hometown: 'Tổ dân phố số 5, Phường Hòa Bình', note: 'Đi học thêm chưa về gia đình từ tối 12/12/2026.', traits: 'Cao 1m55, đeo kính cận gọng đen, áo đồng phục THCS Hòa Bình, xe đạp xanh.', last_seen: 'Rời trường THCS Hòa Bình lúc 17:30 ngày 12/12/2026.', contact: '0913 550 104 (CSKV Tổ 5)' }
    ],
    audit_logs: [
      {
        id: 'aud-1',
        unit_id: 'ward_hoabinh',
        actor_id: 'unit_admin',
        action: 'SYSTEM_SEED',
        resource_type: 'system',
        resource_id: 'ward_hoabinh',
        result: 'ALLOW',
        ip_address: '127.0.0.1',
        created_at: nowVN()
      }
    ]
  };
}

let dbCache = null;
let pgPool = null;
let pgReady = false;
let pgWriteChain = Promise.resolve();

function getPgPool() {
  if (pgPool) return pgPool;
  const connStr = (process.env.DATABASE_URL || '').trim();
  if (!connStr) return null;
  let Pool;
  try {
    ({ Pool } = require('pg'));
  } catch (_) {
    console.warn('[DB] pg package not installed; falling back to local db.json');
    return null;
  }
  const isLocal = /localhost|127\.0\.0\.1/i.test(connStr);
  pgPool = new Pool({
    connectionString: connStr,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: 5,
    idleTimeoutMillis: 30000
  });
  pgPool.on('error', (err) => {
    console.error('[DB] PostgreSQL pool error:', err.message);
  });
  return pgPool;
}

function isPostgresEnabled() {
  return pgReady;
}

async function initDB() {
  const pool = getPgPool();
  if (!pool) {
    loadDB();
    return dbCache;
  }
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS app_state (
        key TEXT PRIMARY KEY,
        data JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS app_files (
        storage_key TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL,
        data_base64 TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const res = await pool.query('SELECT data FROM app_state WHERE key = $1', ['main']);
    if (res.rows.length > 0 && res.rows[0].data) {
      dbCache = res.rows[0].data;
      if (!dbCache.sessions) dbCache.sessions = {};
      fs.writeFileSync(DB_FILE, JSON.stringify(dbCache, null, 2), 'utf8');
      console.log(`[DB] Loaded persistent state from PostgreSQL (${(dbCache.users || []).length} users, ${(dbCache.reports || []).length} reports).`);
    } else {
      dbCache = createSeedData();
      dbCache.sessions = {};
      fs.writeFileSync(DB_FILE, JSON.stringify(dbCache, null, 2), 'utf8');
      await pool.query(
        'INSERT INTO app_state (key, data, updated_at) VALUES ($1, $2::jsonb, NOW()) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()',
        ['main', JSON.stringify(dbCache)]
      );
      const samplePath = path.join(UPLOAD_DIR, 'sample_pa_0026.svg');
      if (fs.existsSync(samplePath)) {
        const sampleBuf = fs.readFileSync(samplePath);
        await pool.query(
          'INSERT INTO app_files (storage_key, mime_type, data_base64) VALUES ($1, $2, $3) ON CONFLICT (storage_key) DO NOTHING',
          ['sample_pa_0026.svg', 'image/svg+xml', sampleBuf.toString('base64')]
        );
      }
      console.log('[DB] Seeded initial state into PostgreSQL.');
    }
    pgReady = true;
    return dbCache;
  } catch (err) {
    console.error('[DB] Failed to connect PostgreSQL, falling back to local db.json:', err.message);
    pgReady = false;
    loadDB();
    return dbCache;
  }
}

function loadDB() {
  if (dbCache) return dbCache;
  if (!fs.existsSync(DB_FILE)) {
    dbCache = createSeedData();
    dbCache.sessions = {};
    saveDB(dbCache);
    return dbCache;
  }
  dbCache = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  if (!dbCache.sessions) dbCache.sessions = {};
  return dbCache;
}

function saveDB(data) {
  dbCache = data;
  if (!dbCache.sessions) dbCache.sessions = {};
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
  if (pgReady && pgPool) {
    const payload = JSON.stringify(data);
    pgWriteChain = pgWriteChain
      .then(() =>
        pgPool.query(
          'INSERT INTO app_state (key, data, updated_at) VALUES ($1, $2::jsonb, NOW()) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()',
          ['main', payload]
        )
      )
      .catch((err) => {
        console.error('[DB] PostgreSQL save error:', err.message);
      });
  }
}

function saveAttachmentFile(storageKey, mimeType, buffer) {
  fs.writeFileSync(path.join(UPLOAD_DIR, storageKey), buffer);
  if (pgReady && pgPool) {
    const b64 = buffer.toString('base64');
    pgWriteChain = pgWriteChain
      .then(() =>
        pgPool.query(
          'INSERT INTO app_files (storage_key, mime_type, data_base64) VALUES ($1, $2, $3) ON CONFLICT (storage_key) DO UPDATE SET mime_type = EXCLUDED.mime_type, data_base64 = EXCLUDED.data_base64',
          [storageKey, mimeType, b64]
        )
      )
      .catch((err) => {
        console.error('[DB] PostgreSQL file save error:', err.message);
      });
  }
}

async function readAttachmentFile(storageKey) {
  const filePath = path.join(UPLOAD_DIR, storageKey);
  if (fs.existsSync(filePath)) {
    return fs.readFileSync(filePath);
  }
  if (pgReady && pgPool) {
    try {
      const res = await pgPool.query('SELECT data_base64 FROM app_files WHERE storage_key = $1', [storageKey]);
      if (res.rows.length > 0 && res.rows[0].data_base64) {
        const buf = Buffer.from(res.rows[0].data_base64, 'base64');
        fs.writeFileSync(filePath, buf);
        return buf;
      }
    } catch (err) {
      console.error('[DB] PostgreSQL file read error:', err.message);
    }
  }
  return null;
}

function resetDB() {
  dbCache = createSeedData();
  dbCache.sessions = {};
  saveDB(dbCache);
  return dbCache;
}

module.exports = {
  UPLOAD_DIR,
  initDB,
  isPostgresEnabled,
  loadDB,
  saveDB,
  saveAttachmentFile,
  readAttachmentFile,
  resetDB,
  hashPassword,
  verifyPassword,
  nowISO,
  nowVN
};
