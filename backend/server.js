const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  initDB,
  isPostgresEnabled,
  loadDB,
  saveDB,
  saveAttachmentFile,
  readAttachmentFile,
  hashPassword,
  verifyPassword,
  nowVN,
  nowISO
} = require('./db');
const { recordAudit, canViewReport, projectReport, sanitizeUser } = require('./authz');
const { generateChatReply } = require('./chatbot');

const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const PORT = Number(process.env.PORT || 4173);
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// Persistent sessions stored in db.sessions (synced to PostgreSQL when DATABASE_URL is set)
// In-memory rate limiter for POST /api/reports: key -> array of timestamps (ms)
const reportRateMap = new Map();
const RATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const RATE_MAX_REPORTS = 5;

function checkReportRateLimit(key) {
  const now = Date.now();
  const list = (reportRateMap.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (list.length >= RATE_MAX_REPORTS) {
    reportRateMap.set(key, list);
    return false;
  }
  list.push(now);
  reportRateMap.set(key, list);
  return true;
}

function csvCell(val) {
  const s = String(val ?? '').replace(/"/g, '""');
  return `"${s}"`;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm'
};

function sendJSON(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  });
  res.end(body);
}

function parseBody(req, maxBytes = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (_) {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  });
  return out;
}

function getSessionToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const cookies = parseCookies(req);
  return cookies.cas_sid || null;
}

function getClientIP(req) {
  return (req.socket && req.socket.remoteAddress) || '127.0.0.1';
}

// Always re-fetches user from DB and checks active===true on EVERY request! (Test Case 9)
function resolveAuth(req, db) {
  const token = getSessionToken(req);
  const store = db.sessions || {};
  if (!token || !store[token]) return { user: null, locked: false, token: null };
  const sess = store[token];
  const user = db.users.find((u) => u.id === sess.userId);
  if (!user) return { user: null, locked: false, token };
  if (!user.active) return { user, locked: true, token };
  return { user, locked: false, token };
}

function requireActiveUser(req, res, db, action, resourceType, resourceId) {
  const { user, locked } = resolveAuth(req, db);
  if (!user) {
    recordAudit(db, { actorId: 'guest', action, resourceType, resourceId, result: 'DENY_401', ip: getClientIP(req) });
    sendJSON(res, 401, { error: 'Vui lòng đăng nhập để thực hiện thao tác này.' });
    return null;
  }
  if (locked) {
    recordAudit(db, { unitId: user.unit_id, actorId: user.id, action, resourceType, resourceId, result: 'DENY_403_LOCKED', ip: getClientIP(req) });
    sendJSON(res, 403, { error: 'Tài khoản của bạn đã bị khóa.' });
    return null;
  }
  return user;
}

function serveStatic(req, res, pathname) {
  let target;
  if (pathname === '/' || pathname === '/index.html') {
    target = path.join(PUBLIC_DIR, 'app', 'index.html');
  } else if (pathname === '/portal' || pathname === '/portal/') {
    target = path.join(PUBLIC_DIR, 'index.html');
  } else if (pathname === '/app' || pathname === '/app/') {
    target = path.join(PUBLIC_DIR, 'app', 'index.html');
  } else if (pathname === '/admin' || pathname === '/admin/') {
    target = path.join(PUBLIC_DIR, 'admin', 'index.html');
  } else {
    target = path.join(PUBLIC_DIR, pathname.replace(/^\/+/, ''));
  }

  const resolved = path.resolve(target);
  if (!resolved.startsWith(path.resolve(PUBLIC_DIR))) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(resolved, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(content);
  });
}

function buildPublicOverview(db) {
  const officers = db.users
    .filter((u) => u.role === 'officer' && u.active)
    .map((o) => ({
      id: o.id,
      full_name: o.full_name,
      rank: o.rank || '',
      title: o.title || 'Cảnh sát khu vực',
      phone: o.phone || '',
      shift: o.shift || '',
      area_ids: db.officer_areas.filter((oa) => oa.officer_id === o.id).map((oa) => oa.area_id)
    }));

  const areas = db.areas.map((a) => {
    const assigned = db.officer_areas
      .filter((oa) => oa.area_id === a.id)
      .map((oa) => officers.find((o) => o.id === oa.officer_id))
      .filter(Boolean);
    return { ...a, officers: assigned };
  });

  return {
    unit: db.unit,
    areas,
    officers,
    leaders: db.leaders,
    reception_schedule: db.reception_schedule,
    procedures: db.procedures,
    wanted_missing: db.wanted_missing
  };
}

function answerChatbot(db, question) {
  const q = String(question || '').toLowerCase();
  if (q.includes('tổ 3') || q.includes('cảnh sát khu vực') || q.includes('cskv')) {
    const oas = db.officer_areas.filter((oa) => oa.area_id === 'to-3');
    const names = oas
      .map((oa) => db.users.find((u) => u.id === oa.officer_id))
      .filter(Boolean)
      .map((o) => `${o.full_name} (${o.phone})`);
    return `Cảnh sát khu vực phụ trách Tổ dân phố số 3 hiện gồm: ${names.join(', ')}.\nBạn có thể xem danh sách đầy đủ tất cả 6 tổ dân phố tại mục "Cảnh sát khu vực".`;
  }
  if (q.includes('tạm trú') || q.includes('thường trú') || q.includes('cư trú') || q.includes('ct07')) {
    return 'Thủ tục Cư trú (Tạm trú / Thường trú / CT07):\n• Hồ sơ: Tờ khai CT01 + giấy tờ chứng minh chỗ ở hợp pháp.\n• Thời hạn: Tạm trú 03 ngày làm việc, Thường trú 07 ngày, Xác nhận CT07 01 ngày.\n• Có thể nộp trực tuyến toàn trình trên Cổng DVC Bộ Công an.';
  }
  if (q.includes('căn cước') || q.includes('vneid') || q.includes('cccd')) {
    return 'Thủ tục Căn cước & VNeID mức 2:\n• Đặt lịch trên VNeID và mang CCCD gắn chip + SĐT chính chủ tới Bộ phận Một cửa Công an Phường Hòa Bình.\n• Lệ phí: Miễn phí kích hoạt VNeID mức 2 và cấp Căn cước theo quy định.';
  }
  if (q.includes('lịch tiếp dân') || q.includes('lãnh đạo')) {
    return 'Lịch tiếp dân định kỳ:\n• Trưởng Công an phường (Trung tá Nguyễn Hoàng Anh): Sáng Thứ 5 (08:00 – 11:30).\n• Chủ tịch UBND Phường (Ông Đỗ Văn Thắng): Sáng Thứ 4 (08:00 – 11:30).\nXem bảng chi tiết trong mục "Lịch tiếp dân".';
  }
  if (q.includes('lừa đảo') || q.includes('otp') || q.includes('giả danh')) {
    return `Cảnh báo: Công an phường KHÔNG bao giờ yêu cầu cài app lạ (.apk), cung cấp mã OTP hay chuyển tiền qua điện thoại. Khi nghi ngờ, gọi ngay trực ban ${db.unit.hotline}.`;
  }
  if (q.includes('ẩn danh') || q.includes('phản ánh') || q.includes('video')) {
    return 'Hướng dẫn gửi phản ánh:\n1. Đăng nhập tài khoản Người dân → chọn "Gửi phản ánh".\n2. Chọn Tổ dân phố, đính kèm ảnh/video minh chứng và bật "Ẩn danh" nếu muốn ẩn hoàn toàn họ tên/SĐT trước cán bộ xử lý.';
  }
  if (q.includes('truy nã') || q.includes('mất tích') || q.includes('truy tìm')) {
    return `Hiện có ${db.wanted_missing.length} thông báo Truy nã & Tìm người mất tích được công bố công khai. Mở mục "Truy nã, truy tìm" để tra cứu và báo tin ẩn danh ngay.`;
  }
  return 'Xin chào! Bạn có thể hỏi về: CSKV Tổ 3, thủ tục tạm trú/thường trú/Căn cước/VNeID, lịch tiếp dân lãnh đạo phường, cảnh báo lừa đảo hoặc cách gửi phản ánh ẩn danh.';
}

async function handleAPI(req, res, urlObj) {
  const db = loadDB();
  const method = req.method.toUpperCase();
  const pathname = urlObj.pathname;
  const ip = getClientIP(req);

  // 0. HEALTH CHECK
  if (method === 'GET' && pathname === '/api/health') {
    return sendJSON(res, 200, {
      ok: true,
      storage: isPostgresEnabled() ? 'postgresql' : 'local-json',
      users: (db.users || []).length,
      reports: (db.reports || []).length
    });
  }

  // 1. AUTH ROUTES
  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await parseBody(req);
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const user = db.users.find((u) => u.username.toLowerCase() === username);

    if (!user || !verifyPassword(password, user.password_hash)) {
      recordAudit(db, { actorId: username || 'guest', action: 'LOGIN_FAILED', resourceType: 'auth', resourceId: username, result: 'DENY_401', ip });
      return sendJSON(res, 401, { error: 'Sai tên đăng nhập hoặc mật khẩu.' });
    }
    if (!user.active) {
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'LOGIN_LOCKED', resourceType: 'auth', resourceId: user.id, result: 'DENY_403', ip });
      return sendJSON(res, 403, { error: 'Tài khoản đã bị khóa. Liên hệ Quản trị đơn vị.' });
    }

    const token = crypto.randomBytes(24).toString('hex');
    if (!db.sessions) db.sessions = {};
    db.sessions[token] = { userId: user.id, createdAt: nowISO() };
    saveDB(db);
    recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'LOGIN_SUCCESS', resourceType: 'auth', resourceId: user.id, result: 'ALLOW', ip });

    return sendJSON(
      res,
      200,
      { user: sanitizeUser(user), token },
      { 'Set-Cookie': `cas_sid=${token}; Path=/; HttpOnly; SameSite=Lax` }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/register') {
    const body = await parseBody(req);
    const username = String(body.username || '').trim().toLowerCase();
    const fullName = String(body.full_name || '').trim();
    const password = String(body.password || '');
    const phone = String(body.phone || '').trim();
    const locality = String(body.locality || '').trim();
    const areaId = String(body.area_id || 'other').trim() || 'other';

    if (!username || username.length < 3 || !/^[a-z0-9._-]+$/.test(username)) {
      return sendJSON(res, 400, { error: 'Tên đăng nhập tối thiểu 3 ký tự (chữ không dấu, số, ., _, -).' });
    }
    if (!fullName || fullName.length < 2) {
      return sendJSON(res, 400, { error: 'Vui lòng nhập họ và tên đầy đủ.' });
    }
    if (password.length < 6) {
      return sendJSON(res, 400, { error: 'Mật khẩu phải có ít nhất 6 ký tự.' });
    }
    if (db.users.some((u) => u.username.toLowerCase() === username)) {
      return sendJSON(res, 409, { error: 'Tên đăng nhập hoặc số điện thoại này đã được đăng ký.' });
    }

    const newUser = {
      id: 'citizen_' + crypto.randomBytes(4).toString('hex'),
      username,
      role: 'citizen', // ALWAYS citizen on public registration!
      unit_id: db.unit.id,
      full_name: fullName,
      phone,
      area_id: areaId,
      locality,
      password_hash: hashPassword(password),
      active: true,
      created_at: nowISO()
    };
    db.users.push(newUser);
    saveDB(db);

    const token = crypto.randomBytes(24).toString('hex');
    if (!db.sessions) db.sessions = {};
    db.sessions[token] = { userId: newUser.id, createdAt: nowISO() };
    saveDB(db);
    recordAudit(db, { unitId: newUser.unit_id, actorId: newUser.id, action: 'REGISTER_CITIZEN', resourceType: 'user', resourceId: newUser.id, result: 'ALLOW', ip });

    return sendJSON(
      res,
      201,
      { user: sanitizeUser(newUser), token },
      { 'Set-Cookie': `cas_sid=${token}; Path=/; HttpOnly; SameSite=Lax` }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    const token = getSessionToken(req);
    if (token && db.sessions && db.sessions[token]) {
      delete db.sessions[token];
      saveDB(db);
    }
    return sendJSON(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': 'cas_sid=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax' }
    );
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    const { user, locked } = resolveAuth(req, db);
    if (!user) return sendJSON(res, 200, { user: null });
    if (locked) return sendJSON(res, 403, { error: 'Tài khoản đã bị khóa.', user: null });
    return sendJSON(res, 200, { user: sanitizeUser(user) });
  }

  if (method === 'POST' && pathname === '/api/auth/change-password') {
    const user = requireActiveUser(req, res, db, 'CHANGE_PASSWORD', 'auth', 'self');
    if (!user) return;
    const body = await parseBody(req);
    const oldPw = String(body.old_password || '');
    const newPw = String(body.new_password || '');
    if (!verifyPassword(oldPw, user.password_hash)) {
      return sendJSON(res, 400, { error: 'Mật khẩu hiện tại không chính xác.' });
    }
    if (newPw.length < 6) {
      return sendJSON(res, 400, { error: 'Mật khẩu mới phải có ít nhất 6 ký tự.' });
    }
    user.password_hash = hashPassword(newPw);
    saveDB(db);
    recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'CHANGE_PASSWORD', resourceType: 'user', resourceId: user.id, result: 'ALLOW', ip });
    return sendJSON(res, 200, { ok: true });
  }

  // 2. PUBLIC OVERVIEW & CHATBOT
  if (method === 'GET' && pathname === '/api/public/overview') {
    return sendJSON(res, 200, buildPublicOverview(db));
  }

  if (method === 'POST' && pathname === '/api/chatbot') {
    const body = await parseBody(req);
    const { user, locked } = resolveAuth(req, db);
    const activeUser = user && !locked ? user : null;
    const result = await generateChatReply(db, activeUser, body.question || '', body.history || []);
    return sendJSON(res, 200, result);
  }

  // 3. ANNOUNCEMENTS (Draft protection: Test Cases 4 & 7)
  if (method === 'GET' && pathname === '/api/announcements') {
    const { user, locked } = resolveAuth(req, db);
    if (locked) return sendJSON(res, 403, { error: 'Tài khoản đã bị khóa.' });
    let list = db.announcements;
    if (!user || user.role === 'citizen') {
      list = list.filter((a) => a.status === 'published');
    } else if (user.role === 'officer') {
      list = list.filter((a) => a.unit_id === user.unit_id && (a.status === 'published' || a.author_id === user.id));
    } else if (user.role === 'unit_admin') {
      list = list.filter((a) => a.unit_id === user.unit_id);
    }
    const enriched = list.map((a) => {
      const author = db.users.find((u) => u.id === a.author_id);
      return { ...a, author_name: author ? author.full_name : 'Công an phường' };
    });
    return sendJSON(res, 200, { announcements: enriched });
  }

  const annDetailMatch = pathname.match(/^\/api\/announcements\/([^/]+)$/);
  if (annDetailMatch && method === 'GET') {
    const annId = annDetailMatch[1];
    const ann = db.announcements.find((a) => a.id === annId);
    if (!ann) return sendJSON(res, 404, { error: 'Không tìm thấy thông báo.' });
    const { user, locked } = resolveAuth(req, db);
    if (locked) return sendJSON(res, 403, { error: 'Tài khoản đã bị khóa.' });
    if (ann.status !== 'published') {
      const canSeeDraft =
        user &&
        user.unit_id === ann.unit_id &&
        (user.role === 'unit_admin' || (user.role === 'officer' && ann.author_id === user.id));
      if (!canSeeDraft) {
        recordAudit(db, { actorId: user ? user.id : 'guest', action: 'READ_DRAFT_ANNOUNCEMENT', resourceType: 'announcement', resourceId: annId, result: 'DENY_403', ip });
        return sendJSON(res, 403, { error: 'Bạn không có quyền xem bản nháp chưa công bố.' });
      }
    }
    return sendJSON(res, 200, { announcement: ann });
  }

  if (method === 'POST' && pathname === '/api/announcements') {
    const user = requireActiveUser(req, res, db, 'CREATE_ANNOUNCEMENT', 'announcement', 'new');
    if (!user) return;
    if (!['officer', 'unit_admin'].includes(user.role)) {
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'CREATE_ANNOUNCEMENT', resourceType: 'announcement', resourceId: 'new', result: 'DENY_403', ip });
      return sendJSON(res, 403, { error: 'Chỉ cán bộ hoặc quản trị đơn vị mới được soạn thông báo.' });
    }
    const body = await parseBody(req);
    if (!body.title || !body.content) return sendJSON(res, 400, { error: 'Thiếu tiêu đề hoặc nội dung.' });
    const isPublished = user.role === 'unit_admin' && body.publish !== false;
    const item = {
      id: 'ann-' + crypto.randomBytes(4).toString('hex'),
      unit_id: user.unit_id,
      author_id: user.id,
      approved_by: isPublished ? user.id : null,
      type: body.type || 'Thông báo',
      title: String(body.title).trim(),
      summary: String(body.summary || body.content).trim().slice(0, 180),
      content: String(body.content).trim(),
      status: isPublished ? 'published' : 'draft',
      published_at: isPublished ? nowVN().split(' ')[0] : null
    };
    db.announcements.unshift(item);
    saveDB(db);
    recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: isPublished ? 'PUBLISH_ANNOUNCEMENT' : 'CREATE_DRAFT', resourceType: 'announcement', resourceId: item.id, result: 'ALLOW', ip });
    return sendJSON(res, 201, { announcement: item });
  }

  if (annDetailMatch && (method === 'PUT' || method === 'DELETE')) {
    const annId = annDetailMatch[1];
    const user = requireActiveUser(req, res, db, `${method}_ANNOUNCEMENT`, 'announcement', annId);
    if (!user) return;
    const idx = db.announcements.findIndex((a) => a.id === annId);
    if (idx === -1) return sendJSON(res, 404, { error: 'Không tìm thấy bài viết.' });
    const ann = db.announcements[idx];

    const allowed =
      (user.role === 'unit_admin' && ann.unit_id === user.unit_id) ||
      (user.role === 'officer' && ann.unit_id === user.unit_id && ann.author_id === user.id && ann.status === 'draft');

    if (!allowed) {
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: `${method}_ANNOUNCEMENT`, resourceType: 'announcement', resourceId: annId, result: 'DENY_403', ip });
      return sendJSON(res, 403, { error: 'Cán bộ chỉ được sửa/xóa bản nháp do chính mình tạo khi chưa công bố.' });
    }

    if (method === 'DELETE') {
      db.announcements.splice(idx, 1);
      saveDB(db);
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'DELETE_ANNOUNCEMENT', resourceType: 'announcement', resourceId: annId, result: 'ALLOW', ip });
      return sendJSON(res, 200, { ok: true });
    }

    const body = await parseBody(req);
    if (body.title) ann.title = String(body.title).trim();
    if (body.summary) ann.summary = String(body.summary).trim();
    if (body.content) ann.content = String(body.content).trim();
    if (body.type) ann.type = String(body.type).trim();
    saveDB(db);
    return sendJSON(res, 200, { announcement: ann });
  }

  const annPubMatch = pathname.match(/^\/api\/announcements\/([^/]+)\/publish$/);
  if (annPubMatch && method === 'POST') {
    const annId = annPubMatch[1];
    const user = requireActiveUser(req, res, db, 'PUBLISH_ANNOUNCEMENT', 'announcement', annId);
    if (!user) return;
    if (user.role !== 'unit_admin') {
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'PUBLISH_ANNOUNCEMENT', resourceType: 'announcement', resourceId: annId, result: 'DENY_403', ip });
      return sendJSON(res, 403, { error: 'Chỉ Quản trị đơn vị được duyệt và công bố cảnh báo.' });
    }
    const ann = db.announcements.find((a) => a.id === annId && a.unit_id === user.unit_id);
    if (!ann) return sendJSON(res, 404, { error: 'Không tìm thấy bài viết.' });
    ann.status = 'published';
    ann.approved_by = user.id;
    ann.title = ann.title.replace(/^\[Bản nháp\]\s*/i, '');
    ann.published_at = nowVN().split(' ')[0];
    saveDB(db);
    recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'PUBLISH_ANNOUNCEMENT', resourceType: 'announcement', resourceId: annId, result: 'ALLOW', ip });
    return sendJSON(res, 200, { announcement: ann });
  }

  // 4. REPORTS & PRIVATE ATTACHMENTS (Test Cases 1, 2, 3, 5, 6, 8)
  if (method === 'GET' && pathname === '/api/reports/export.csv') {
    const user = requireActiveUser(req, res, db, 'EXPORT_REPORTS_CSV', 'report', 'export');
    if (!user) return;
    if (user.role !== 'unit_admin') {
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'EXPORT_REPORTS_CSV', resourceType: 'report', resourceId: 'export', result: 'DENY_403', ip });
      return sendJSON(res, 403, { error: 'Chỉ Quản trị đơn vị được xuất báo cáo tổng hợp.' });
    }
    const unitReports = db.reports.filter((r) => r.unit_id === user.unit_id).map((r) => projectReport(db, user, r));
    const header = ['Mã hồ sơ', 'Thời gian gửi', 'Tổ dân phố', 'Lĩnh vực', 'Tiêu đề', 'Người gửi', 'Ẩn danh', 'CSKV phụ trách', 'Trạng thái', 'Đánh giá (sao)', 'Kết quả phản hồi'];
    const lines = [header.map(csvCell).join(',')];
    for (const r of unitReports) {
      lines.push([
        r.code, r.created_at, r.area_name, r.category, r.title,
        r.sender_display, r.is_anonymous ? 'Có' : 'Không',
        r.assigned_officer_name || 'Chưa phân công', r.status,
        r.rating || '', r.response || ''
      ].map(csvCell).join(','));
    }
    recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'EXPORT_REPORTS_CSV', resourceType: 'report', resourceId: `rows:${unitReports.length}`, result: 'ALLOW', ip });
    const bom = '\uFEFF';
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="bao_cao_phan_anh_phuong_hoa_binh.csv"',
      'Cache-Control': 'no-store'
    });
    return res.end(bom + lines.join('\r\n'));
  }

  if (method === 'GET' && pathname === '/api/reports') {
    const user = requireActiveUser(req, res, db, 'LIST_REPORTS', 'report', 'list');
    if (!user) return;
    const visible = db.reports.filter((r) => canViewReport(user, r)).map((r) => projectReport(db, user, r));
    return sendJSON(res, 200, { reports: visible });
  }

  if (method === 'POST' && pathname === '/api/reports') {
    const user = requireActiveUser(req, res, db, 'CREATE_REPORT', 'report', 'new');
    if (!user) return;
    if (user.role !== 'citizen') {
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'CREATE_REPORT', resourceType: 'report', resourceId: 'new', result: 'DENY_403', ip });
      return sendJSON(res, 403, { error: 'Chỉ tài khoản Người dân mới được gửi phản ánh.' });
    }
    if (!checkReportRateLimit(`${user.id}:${ip}`)) {
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'CREATE_REPORT', resourceType: 'report', resourceId: 'rate_limit', result: 'DENY_429', ip });
      return sendJSON(res, 429, { error: 'Bạn gửi phản ánh quá nhanh (tối đa 5 phản ánh / 10 phút). Vui lòng thử lại sau.' });
    }
    const body = await parseBody(req);
    const areaId = String(body.area_id || 'other').trim();
    const locality = String(body.locality || '').trim();
    if (!body.title || !body.description || (!areaId && !locality)) {
      return sendJSON(res, 400, { error: 'Vui lòng nhập đầy đủ tiêu đề, địa bàn và nội dung.' });
    }
    if (areaId === 'other' && !locality) {
      return sendJSON(res, 400, { error: 'Vui lòng nhập Tỉnh/TP, Xã/Phường nơi xảy ra sự việc.' });
    }
    const repId = 'rep-' + crypto.randomBytes(4).toString('hex');
    const code = `PA-2026-${String(27 + db.reports.length).padStart(4, '0')}`;
    const isAnon = Boolean(body.is_anonymous);
    const report = {
      id: repId,
      code,
      citizen_id: user.id, // ALWAYS from session, NEVER from body!
      is_anonymous: isAnon,
      unit_id: user.unit_id,
      area_id: areaId,
      locality: areaId === 'other' ? locality : '',
      category: String(body.category || 'An ninh trật tự khu dân cư'),
      title: String(body.title).trim(),
      location: String(body.location || '').trim(),
      description: String(body.description).trim(),
      assigned_officer_id: null,
      status: 'pending_assignment',
      reject_reason: '',
      response: '',
      created_at: nowVN()
    };
    db.reports.unshift(report);

    // Save uploaded attachments into backend/private_uploads (OUTSIDE public/)
    const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 4) : [];
    for (const att of attachments) {
      if (!att || !att.data_base64 || !att.mime_type) continue;
      const mime = String(att.mime_type);
      if (!mime.startsWith('image/') && !mime.startsWith('video/')) continue;
      const buf = Buffer.from(att.data_base64, 'base64');
      if (buf.length > 8 * 1024 * 1024) continue;
      const ext = path.extname(att.file_name || '').replace(/[^a-z0-9.]/gi, '') || '.bin';
      const attId = 'att-' + crypto.randomBytes(4).toString('hex');
      const storageKey = `${attId}${ext}`;
      saveAttachmentFile(storageKey, mime, buf);
      db.report_attachments.push({
        id: attId,
        report_id: repId,
        uploaded_by: user.id,
        file_name: String(att.file_name || storageKey),
        storage_key: storageKey,
        mime_type: mime,
        size_bytes: buf.length,
        is_public: true,
        created_at: nowVN()
      });
    }

    db.report_events.push({
      id: 'ev-' + crypto.randomBytes(4).toString('hex'),
      report_id: repId,
      actor_id: user.id,
      event_type: 'created',
      from_status: null,
      to_status: 'pending_assignment',
      message: `Người dân gửi phản ánh mới${isAnon ? ' (chế độ Ẩn danh)' : ''}.`,
      is_public: true,
      created_at: nowVN()
    });
    saveDB(db);
    return sendJSON(res, 201, { report: projectReport(db, user, report) });
  }

  // Private attachment download with V2 ownership/assignment check (Test Case 6)
  const attMatch = pathname.match(/^\/api\/reports\/([^/]+)\/attachments\/([^/]+)$/);
  if (attMatch && method === 'GET') {
    const [, repId, attId] = attMatch;
    const user = requireActiveUser(req, res, db, 'DOWNLOAD_ATTACHMENT', 'attachment', attId);
    if (!user) return;
    const report = db.reports.find((r) => r.id === repId);
    const att = db.report_attachments.find((a) => a.id === attId && a.report_id === repId);
    if (!report || !att) return sendJSON(res, 404, { error: 'Không tìm thấy tệp đính kèm.' });

    if (!canViewReport(user, report) || (user.role === 'citizen' && !att.is_public)) {
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'DOWNLOAD_ATTACHMENT', resourceType: 'attachment', resourceId: attId, result: 'DENY_403', ip });
      return sendJSON(res, 403, { error: 'Bạn không có quyền truy cập tệp đính kèm này.' });
    }
    const fileBuf = await readAttachmentFile(att.storage_key);
    if (!fileBuf) return sendJSON(res, 404, { error: 'Tệp không tồn tại trên máy chủ.' });
    res.writeHead(200, {
      'Content-Type': att.mime_type,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    return res.end(fileBuf);
  }

  // Single report detail (Test Cases 1, 5, 8)
  const repMatch = pathname.match(/^\/api\/reports\/([^/]+)$/);
  if (repMatch && method === 'GET') {
    const repId = repMatch[1];
    const user = requireActiveUser(req, res, db, 'READ_REPORT', 'report', repId);
    if (!user) return;
    const report = db.reports.find((r) => r.id === repId || r.code === repId);
    if (!report) return sendJSON(res, 404, { error: 'Không tìm thấy hồ sơ phản ánh.' });
    if (!canViewReport(user, report)) {
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'READ_REPORT', resourceType: 'report', resourceId: report.id, result: 'DENY_403', ip });
      return sendJSON(res, 403, { error: 'Bạn không có quyền xem hồ sơ phản ánh này.' });
    }
    return sendJSON(res, 200, { report: projectReport(db, user, report) });
  }

  // Report workflow actions: assign, reject, accept, respond, close, rate
  const repActionMatch = pathname.match(/^\/api\/reports\/([^/]+)\/(assign|reject|accept|respond|close|rate)$/);
  if (repActionMatch && method === 'POST') {
    const [, repId, action] = repActionMatch;
    const user = requireActiveUser(req, res, db, `REPORT_${action.toUpperCase()}`, 'report', repId);
    if (!user) return;
    const report = db.reports.find((r) => r.id === repId);
    if (!report) return sendJSON(res, 404, { error: 'Không tìm thấy hồ sơ.' });
    const body = await parseBody(req);

    if (action === 'assign') {
      if (user.role !== 'unit_admin' || report.unit_id !== user.unit_id) {
        recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'ASSIGN_REPORT', resourceType: 'report', resourceId: repId, result: 'DENY_403', ip });
        return sendJSON(res, 403, { error: 'Chỉ Quản trị đơn vị được phân công hoặc chuyển cán bộ.' });
      }
      if (!['pending_assignment', 'pending_acceptance', 'in_progress'].includes(report.status)) {
        return sendJSON(res, 409, { error: 'Trạng thái hồ sơ hiện tại không cho phép phân công.' });
      }
      const targetId = String(body.officer_id || '');
      const target = db.users.find((u) => u.id === targetId && u.role === 'officer' && u.active && u.unit_id === user.unit_id);
      const handlesArea = report.area_id === 'other' || db.officer_areas.some((oa) => oa.officer_id === targetId && oa.area_id === report.area_id);
      if (!target || !handlesArea) {
        return sendJSON(res, 400, { error: 'Cán bộ được chọn không hoạt động hoặc không phụ trách địa bàn này.' });
      }
      const isReassign = Boolean(report.assigned_officer_id);
      const reason = String(body.reason || '').trim();
      if (isReassign && !reason) {
        return sendJSON(res, 400, { error: 'Bắt buộc nhập lý do khi chuyển cán bộ phụ trách.' });
      }
      const prevStatus = report.status;
      report.assigned_officer_id = target.id;
      report.status = 'pending_acceptance'; // ALWAYS resets to pending_acceptance on assign/reassign!
      db.report_events.push({
        id: 'ev-' + crypto.randomBytes(4).toString('hex'),
        report_id: report.id,
        actor_id: user.id,
        event_type: isReassign ? 'reassigned' : 'assigned',
        from_status: prevStatus,
        to_status: 'pending_acceptance',
        message: isReassign
          ? `Quản trị đơn vị chuyển hồ sơ sang ${target.full_name} (đặt lại Chờ tiếp nhận).`
          : `Quản trị đơn vị phân công ${target.full_name} phụ trách xử lý.`,
        is_public: true,
        created_at: nowVN()
      });
      if (reason) {
        db.report_events.push({
          id: 'ev-' + crypto.randomBytes(4).toString('hex'),
          report_id: report.id,
          actor_id: user.id,
          event_type: 'internal_note',
          from_status: prevStatus,
          to_status: 'pending_acceptance',
          message: `[Nội bộ] Lý do điều phối: ${reason}`,
          is_public: false,
          created_at: nowVN()
        });
      }
      saveDB(db);
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: isReassign ? 'REASSIGN_REPORT' : 'ASSIGN_REPORT', resourceType: 'report', resourceId: report.id, result: 'ALLOW', ip });
      return sendJSON(res, 200, { report: projectReport(db, user, report) });
    }

    if (action === 'reject') {
      if (user.role !== 'unit_admin' || report.unit_id !== user.unit_id) {
        return sendJSON(res, 403, { error: 'Chỉ Quản trị đơn vị được từ chối phản ánh.' });
      }
      if (report.status !== 'pending_assignment') {
        return sendJSON(res, 409, { error: 'Chỉ được từ chối hồ sơ ở trạng thái Chờ phân công.' });
      }
      const reason = String(body.reason || '').trim();
      if (!reason) return sendJSON(res, 400, { error: 'Bắt buộc nhập lý do từ chối.' });
      report.status = 'rejected';
      report.reject_reason = reason;
      report.response = `Từ chối tiếp nhận: ${reason}`;
      db.report_events.push({
        id: 'ev-' + crypto.randomBytes(4).toString('hex'),
        report_id: report.id,
        actor_id: user.id,
        event_type: 'rejected',
        from_status: 'pending_assignment',
        to_status: 'rejected',
        message: `Quản trị đơn vị từ chối phản ánh. Lý do: ${reason}`,
        is_public: true,
        created_at: nowVN()
      });
      saveDB(db);
      return sendJSON(res, 200, { report: projectReport(db, user, report) });
    }

    if (action === 'accept') {
      if (user.role !== 'officer' || report.unit_id !== user.unit_id || report.assigned_officer_id !== user.id) {
        recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'ACCEPT_REPORT', resourceType: 'report', resourceId: repId, result: 'DENY_403', ip });
        return sendJSON(res, 403, { error: 'Chỉ cán bộ đang được giao hồ sơ mới được xác nhận tiếp nhận.' });
      }
      if (report.status !== 'pending_acceptance') {
        return sendJSON(res, 409, { error: 'Hồ sơ không ở trạng thái Chờ tiếp nhận.' });
      }
      report.status = 'in_progress';
      db.report_events.push({
        id: 'ev-' + crypto.randomBytes(4).toString('hex'),
        report_id: report.id,
        actor_id: user.id,
        event_type: 'accepted',
        from_status: 'pending_acceptance',
        to_status: 'in_progress',
        message: `${user.full_name} đã xác nhận tiếp nhận và chuyển sang Đang xử lý.`,
        is_public: true,
        created_at: nowVN()
      });
      saveDB(db);
      return sendJSON(res, 200, { report: projectReport(db, user, report) });
    }

    if (action === 'respond') {
      if (user.role !== 'officer' || report.unit_id !== user.unit_id || report.assigned_officer_id !== user.id) {
        recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'RESPOND_REPORT', resourceType: 'report', resourceId: repId, result: 'DENY_403', ip });
        return sendJSON(res, 403, { error: 'Hồ sơ không thuộc quyền phụ trách hiện tại của bạn (hoặc đã được chuyển cho cán bộ khác).' });
      }
      if (report.status !== 'in_progress') {
        return sendJSON(res, 409, { error: 'Chỉ được gửi phản hồi khi hồ sơ ở trạng thái Đang xử lý.' });
      }
      const message = String(body.response || '').trim();
      if (!message) return sendJSON(res, 400, { error: 'Vui lòng nhập nội dung trả lời cho người dân.' });
      report.status = 'responded';
      report.response = message;
      db.report_events.push({
        id: 'ev-' + crypto.randomBytes(4).toString('hex'),
        report_id: report.id,
        actor_id: user.id,
        event_type: 'responded',
        from_status: 'in_progress',
        to_status: 'responded',
        message: `${user.full_name} đã gửi kết quả phản hồi cho người dân.`,
        is_public: true,
        created_at: nowVN()
      });
      saveDB(db);
      return sendJSON(res, 200, { report: projectReport(db, user, report) });
    }

    if (action === 'close') {
      if (user.role !== 'unit_admin' || report.unit_id !== user.unit_id) {
        return sendJSON(res, 403, { error: 'Chỉ Quản trị đơn vị được đóng hồ sơ.' });
      }
      if (report.status !== 'responded') {
        return sendJSON(res, 409, { error: 'Chỉ được đóng hồ sơ sau khi đã ở trạng thái Đã phản hồi.' });
      }
      report.status = 'closed';
      db.report_events.push({
        id: 'ev-' + crypto.randomBytes(4).toString('hex'),
        report_id: report.id,
        actor_id: user.id,
        event_type: 'closed',
        from_status: 'responded',
        to_status: 'closed',
        message: 'Quản trị đơn vị xác nhận đóng hồ sơ hoàn tất.',
        is_public: true,
        created_at: nowVN()
      });
      saveDB(db);
      return sendJSON(res, 200, { report: projectReport(db, user, report) });
    }

    if (action === 'rate') {
      if (user.role !== 'citizen' || report.citizen_id !== user.id) {
        recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'RATE_REPORT', resourceType: 'report', resourceId: repId, result: 'DENY_403', ip });
        return sendJSON(res, 403, { error: 'Chỉ người dân gửi hồ sơ này mới được đánh giá mức độ hài lòng.' });
      }
      if (!['responded', 'closed'].includes(report.status)) {
        return sendJSON(res, 409, { error: 'Chỉ được đánh giá sau khi hồ sơ đã có kết quả phản hồi.' });
      }
      const stars = Number(body.rating);
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
        return sendJSON(res, 400, { error: 'Số sao đánh giá phải từ 1 đến 5.' });
      }
      report.rating = stars;
      report.rating_comment = String(body.comment || '').trim().slice(0, 300);
      db.report_events.push({
        id: 'ev-' + crypto.randomBytes(4).toString('hex'),
        report_id: report.id,
        actor_id: user.id,
        event_type: 'rated',
        from_status: report.status,
        to_status: report.status,
        message: `Người dân đã gửi đánh giá mức độ hài lòng: ${stars}/5 sao${report.rating_comment ? ` ("${report.rating_comment}")` : ''}.`,
        is_public: true,
        created_at: nowVN()
      });
      saveDB(db);
      return sendJSON(res, 200, { report: projectReport(db, user, report) });
    }
  }

  // 5. ADMIN: AREAS / CSKV ASSIGNMENT & RECEPTION SCHEDULE
  const areaAssignMatch = pathname.match(/^\/api\/areas\/([^/]+)\/assign-officer$/);
  if (areaAssignMatch && method === 'POST') {
    const areaId = areaAssignMatch[1];
    const user = requireActiveUser(req, res, db, 'ASSIGN_AREA_OFFICER', 'area', areaId);
    if (!user) return;
    if (user.role !== 'unit_admin') return sendJSON(res, 403, { error: 'Chỉ Quản trị đơn vị được gắn CSKV phụ trách địa bàn.' });
    const body = await parseBody(req);
    const officerId = String(body.officer_id || '');
    const area = db.areas.find((a) => a.id === areaId && a.unit_id === user.unit_id);
    const off = db.users.find((u) => u.id === officerId && u.role === 'officer' && u.unit_id === user.unit_id);
    if (!area || !off) return sendJSON(res, 400, { error: 'Tổ dân phố hoặc CSKV không hợp lệ.' });
    if (!db.officer_areas.some((oa) => oa.officer_id === officerId && oa.area_id === areaId)) {
      db.officer_areas.push({ officer_id: officerId, area_id: areaId, unit_id: user.unit_id });
      saveDB(db);
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'ASSIGN_AREA_OFFICER', resourceType: 'area', resourceId: `${areaId}:${officerId}`, result: 'ALLOW', ip });
    }
    return sendJSON(res, 200, { ok: true, overview: buildPublicOverview(db) });
  }

  if (method === 'POST' && pathname === '/api/reception-schedule') {
    const user = requireActiveUser(req, res, db, 'CREATE_RECEPTION', 'reception', 'new');
    if (!user) return;
    if (user.role !== 'unit_admin') return sendJSON(res, 403, { error: 'Chỉ Quản trị đơn vị được cập nhật lịch tiếp dân.' });
    const body = await parseBody(req);
    if (!body.date || !body.officer || !body.topic) return sendJSON(res, 400, { error: 'Thiếu thông tin lịch tiếp dân.' });
    const entry = {
      id: 'ltd-' + crypto.randomBytes(4).toString('hex'),
      date: String(body.date).trim(),
      time: String(body.time || '08:00 – 11:30').trim(),
      officer: String(body.officer).trim(),
      position: String(body.position || 'Cán bộ tiếp dân').trim(),
      room: String(body.room || 'Phòng Tiếp công dân – Công an cấp cơ sở').trim(),
      topic: String(body.topic).trim(),
      status: 'Đã lên lịch'
    };
    db.reception_schedule.push(entry);
    saveDB(db);
    return sendJSON(res, 201, { schedule: entry });
  }

  // 6. ADMIN: USERS MANAGEMENT (Test Cases 9 & 10)
  if (method === 'GET' && pathname === '/api/users') {
    const user = requireActiveUser(req, res, db, 'LIST_USERS', 'user', 'list');
    if (!user) return;
    if (user.role !== 'unit_admin') {
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'LIST_USERS', resourceType: 'user', resourceId: 'list', result: 'DENY_403', ip });
      return sendJSON(res, 403, { error: 'Chỉ Quản trị đơn vị được xem danh sách tài khoản.' });
    }
    const list = db.users.filter((u) => u.unit_id === user.unit_id).map(sanitizeUser);
    return sendJSON(res, 200, { users: list });
  }

  if (method === 'POST' && pathname === '/api/users') {
    const user = requireActiveUser(req, res, db, 'CREATE_USER', 'user', 'new');
    if (!user) return;
    if (user.role !== 'unit_admin') {
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'CREATE_USER', resourceType: 'user', resourceId: 'new', result: 'DENY_403', ip });
      return sendJSON(res, 403, { error: 'Chỉ Quản trị đơn vị được tạo tài khoản mới.' });
    }
    const body = await parseBody(req);
    const username = String(body.username || '').trim().toLowerCase();
    const fullName = String(body.full_name || '').trim();
    const role = String(body.role || 'officer');
    const password = String(body.password || '123456');
    if (!username || !fullName || !['citizen', 'officer', 'unit_admin'].includes(role)) {
      return sendJSON(res, 400, { error: 'Thông tin tài khoản, họ tên hoặc vai trò không hợp lệ.' });
    }
    if (password.length < 6) {
      return sendJSON(res, 400, { error: 'Mật khẩu phải từ 6 ký tự trở lên.' });
    }
    if (db.users.some((u) => u.username.toLowerCase() === username)) {
      return sendJSON(res, 409, { error: 'Tên đăng nhập đã tồn tại.' });
    }
    const newUser = {
      id: `${role}_${crypto.randomBytes(3).toString('hex')}`,
      username,
      role,
      unit_id: user.unit_id,
      full_name: fullName,
      rank: String(body.rank || '').trim(),
      title: String(body.title || (role === 'officer' ? 'Cảnh sát khu vực' : '')).trim(),
      phone: String(body.phone || '').trim(),
      area_id: String(body.area_id || 'to-3'),
      shift: String(body.shift || 'Thứ 2, Thứ 4 (08:00 – 11:30)').trim(),
      password_hash: hashPassword(password),
      active: true,
      created_at: nowISO()
    };
    db.users.push(newUser);
    saveDB(db);
    recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: `CREATE_USER_${role.toUpperCase()}`, resourceType: 'user', resourceId: newUser.id, result: 'ALLOW', ip });
    return sendJSON(res, 201, { user: sanitizeUser(newUser) });
  }

  const userPatchMatch = pathname.match(/^\/api\/users\/([^/]+)$/);
  if (userPatchMatch && method === 'PATCH') {
    const targetId = userPatchMatch[1];
    const user = requireActiveUser(req, res, db, 'UPDATE_USER', 'user', targetId);
    if (!user) return;
    if (user.role !== 'unit_admin') return sendJSON(res, 403, { error: 'Chỉ Quản trị đơn vị được quản lý tài khoản.' });
    const target = db.users.find((u) => u.id === targetId && u.unit_id === user.unit_id);
    if (!target) return sendJSON(res, 404, { error: 'Không tìm thấy tài khoản trong đơn vị.' });

    const body = await parseBody(req);
    // Test Case 10: Block self-locking sole active unit_admin!
    if (typeof body.active === 'boolean' && body.active === false && target.id === user.id) {
      const activeAdmins = db.users.filter((u) => u.unit_id === user.unit_id && u.role === 'unit_admin' && u.active);
      if (activeAdmins.length <= 1) {
        recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'SELF_LOCK_SOLE_ADMIN', resourceType: 'user', resourceId: targetId, result: 'DENY_400', ip });
        return sendJSON(res, 400, { error: 'Không thể tự khóa tài khoản Quản trị đơn vị duy nhất đang hoạt động.' });
      }
    }

    if (typeof body.active === 'boolean') target.active = body.active;
    if (body.full_name) target.full_name = String(body.full_name).trim();
    if (body.phone) target.phone = String(body.phone).trim();
    saveDB(db);
    recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: `UPDATE_USER_ACTIVE_${target.active}`, resourceType: 'user', resourceId: targetId, result: 'ALLOW', ip });
    return sendJSON(res, 200, { user: sanitizeUser(target) });
  }

  // 7. AUDIT LOGS (Append-only! Test Case 10)
  if (pathname.startsWith('/api/audit-logs')) {
    if (method !== 'GET') {
      return sendJSON(res, 405, { error: 'Nhật ký kiểm toán (audit_logs) chỉ ghi thêm (append-only), không cho phép sửa hoặc xóa.' });
    }
    const user = requireActiveUser(req, res, db, 'READ_AUDIT_LOGS', 'audit_logs', 'list');
    if (!user) return;
    if (user.role !== 'unit_admin') {
      recordAudit(db, { unitId: user.unit_id, actorId: user.id, action: 'READ_AUDIT_LOGS', resourceType: 'audit_logs', resourceId: 'list', result: 'DENY_403', ip });
      return sendJSON(res, 403, { error: 'Chỉ Quản trị đơn vị được xem nhật ký kiểm toán.' });
    }
    const logs = db.audit_logs.filter((l) => l.unit_id === user.unit_id).slice(0, 100);
    return sendJSON(res, 200, { audit_logs: logs });
  }

  return sendJSON(res, 404, { error: 'API endpoint không tồn tại.' });
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    if (urlObj.pathname.startsWith('/api/')) {
      return await handleAPI(req, res, urlObj);
    }
    return serveStatic(req, res, urlObj.pathname);
  } catch (err) {
    if (err.message === 'PAYLOAD_TOO_LARGE') return sendJSON(res, 413, { error: 'Tệp tải lên vượt quá dung lượng cho phép.' });
    if (err.message === 'INVALID_JSON') return sendJSON(res, 400, { error: 'Dữ liệu JSON không hợp lệ.' });
    console.error(err);
    return sendJSON(res, 500, { error: 'Lỗi máy chủ nội bộ.' });
  }
});

if (require.main === module) {
  initDB().then(() => {
    server.listen(PORT, HOST, () => {
      console.log(`Cong an so Full-Stack Platform running at http://${HOST}:${PORT}/ (storage: ${isPostgresEnabled() ? 'postgresql' : 'local-json'})`);
      console.log(`  - Unified App: http://${HOST}:${PORT}/`);
      console.log(`  - Desktop Admin: http://${HOST}:${PORT}/admin`);
    });
  });
}

module.exports = { server };
