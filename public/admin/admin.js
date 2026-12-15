(function () {
  'use strict';

  const st = {
    view: 'dashboard',
    user: null,
    overview: null,
    reports: [],
    announcements: [],
    users: [],
    auditLogs: []
  };

  const STATUS_MAP = {
    pending_assignment: ['Chờ phân công', 'pill-amber'],
    pending_acceptance: ['Chờ tiếp nhận', 'pill-blue'],
    in_progress: ['Đang xử lý', 'pill-blue'],
    responded: ['Đã phản hồi', 'pill-green'],
    closed: ['Đã đóng', 'pill-green'],
    rejected: ['Từ chối', 'pill-red']
  };

  const VIEW_TITLES = {
    dashboard: 'Tổng quan & Thống kê',
    reports: 'Điều phối & Xử lý phản ánh',
    areas: 'Cảnh sát khu vực & Địa bàn',
    announcements: 'Quản lý Cổng thông tin số',
    reception: 'Lịch tiếp dân & Lãnh đạo đơn vị',
    users: 'Quản lý tài khoản đơn vị',
    audit: 'Nhật ký kiểm toán (Audit Log)',
    qr: 'Áp phích mã QR truy cập App Người dân'
  };

  function esc(s) {
    return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function toast(msg) {
    const box = document.getElementById('toast-box');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  async function api(url, opts = {}) {
    const res = await fetch(url, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Lỗi HTTP ${res.status}`);
    return data;
  }

  function openModal(title, html) {
    document.getElementById('ad-modal-title').textContent = title;
    document.getElementById('ad-modal-body').innerHTML = html;
    document.getElementById('admin-dialog').showModal();
  }
  function closeModal() {
    const d = document.getElementById('admin-dialog');
    if (d.open) d.close();
  }

  async function boot() {
    const me = await api('/api/auth/me').catch(() => ({ user: null }));
    if (!me.user || !['officer', 'unit_admin'].includes(me.user.role)) {
      st.user = null;
      document.getElementById('login-screen').hidden = false;
      document.getElementById('admin-shell').hidden = true;
      return;
    }
    st.user = me.user;
    document.getElementById('login-screen').hidden = true;
    document.getElementById('admin-shell').hidden = false;
    document.getElementById('admin-user-pill').textContent = `${st.user.role === 'unit_admin' ? 'Quản trị' : 'CSKV'} · ${st.user.full_name}`;
    const d = new Date();
    const days = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    const pad = (n) => String(n).padStart(2, '0');
    const dp = document.getElementById('admin-date-pill');
    if (dp) dp.textContent = `📅 ${days[d.getDay()]}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
    document.querySelectorAll('.admin-only').forEach((el) => {
      el.hidden = st.user.role !== 'unit_admin';
    });
    await refreshAll();
  }

  async function refreshAll() {
    const reqs = [
      api('/api/public/overview'),
      api('/api/reports'),
      api('/api/announcements')
    ];
    if (st.user.role === 'unit_admin') {
      reqs.push(api('/api/users'));
      reqs.push(api('/api/audit-logs'));
    }
    const [ov, reps, anns, usersRes, audRes] = await Promise.all(reqs);
    st.overview = ov;
    st.reports = reps.reports || [];
    st.announcements = anns.announcements || [];
    st.users = usersRes ? usersRes.users : [];
    st.auditLogs = audRes ? audRes.audit_logs : [];
    render();
  }

  function statusBadge(s) {
    const [lbl, cls] = STATUS_MAP[s] || [s, 'pill-blue'];
    return `<span class="pill ${cls}">● ${esc(lbl)}</span>`;
  }

  function heroStationSvg() {
    return `
      <svg viewBox="0 0 420 210" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <polygon points="210,18 395,105 210,192 25,105" fill="#2A6A52" opacity="0.55"/>
        <polygon points="210,28 378,105 210,182 42,105" fill="#1F5943"/>
        <polygon points="105,108 210,58 315,108 210,158" fill="#5D8777" opacity="0.45"/>
        <polygon points="210,48 282,82 282,130 210,164 138,130 138,82" fill="#E8EEEB"/>
        <polygon points="210,48 282,82 210,116 138,82" fill="#C9D8D1"/>
        <polygon points="210,116 282,82 282,130 210,164" fill="#B6C8C0"/>
        <polygon points="210,60 250,79 210,98 170,79" fill="#FFFFFF"/>
        <rect x="164" y="106" width="12" height="22" rx="1.5" fill="#53786A"/>
        <rect x="184" y="116" width="12" height="22" rx="1.5" fill="#53786A"/>
        <rect x="224" y="116" width="12" height="22" rx="1.5" fill="#46695C"/>
        <rect x="246" y="106" width="12" height="22" rx="1.5" fill="#46695C"/>
        <rect x="203" y="128" width="14" height="26" rx="1.5" fill="#174937"/>
        <line x1="210" y1="68" x2="210" y2="30" stroke="#F4D271" stroke-width="2.4"/>
        <rect x="210" y="31" width="24" height="15" rx="1.5" fill="#D9363E"/>
        <polygon points="222,34.5 223.4,37.6 226.8,38 224.2,40.2 225,43.4 222,41.8 219,43.4 219.8,40.2 217.2,38 220.6,37.6" fill="#F8D849"/>
        <polygon points="88,92 120,107 120,132 88,147 56,132 56,107" fill="#D5E2DC"/>
        <polygon points="88,92 120,107 88,122 56,107" fill="#9BB6AB"/>
        <polygon points="332,96 364,111 364,136 332,151 300,136 300,111" fill="#C7D7D0"/>
        <polygon points="332,96 364,111 332,126 300,111" fill="#8EA99E"/>
        <circle cx="92" cy="74" r="8" fill="#E7C25B"/><circle cx="92" cy="74" r="3" fill="#123C2D"/><path d="M92 82L92 92" stroke="#E7C25B" stroke-width="2"/>
        <circle cx="336" cy="78" r="8" fill="#E7C25B"/><circle cx="336" cy="78" r="3" fill="#123C2D"/><path d="M336 86L336 96" stroke="#E7C25B" stroke-width="2"/>
        <circle cx="136" cy="148" r="9" fill="#3B8768"/><circle cx="288" cy="148" r="9" fill="#3B8768"/><circle cx="156" cy="64" r="7" fill="#327A5D"/>
      </svg>`;
  }

  function renderDashboard() {
    const pending = st.reports.filter((r) => r.status === 'pending_assignment').length;
    const active = st.reports.filter((r) => ['pending_acceptance', 'in_progress'].includes(r.status)).length;
    const done = st.reports.filter((r) => ['responded', 'closed'].includes(r.status)).length;
    const drafts = st.announcements.filter((a) => a.status === 'draft').length;
    const rated = st.reports.filter((r) => Number(r.rating) > 0);
    const avgRating = rated.length ? (rated.reduce((s, r) => s + Number(r.rating), 0) / rated.length).toFixed(1) : '—';

    const areaCounts = st.overview.areas.map((a) => ({
      label: a.name,
      count: st.reports.filter((r) => r.area_id === a.id).length
    }));
    const maxArea = Math.max(1, ...areaCounts.map((x) => x.count));

    const statusRows = [
      { label: 'Chờ phân công', count: pending, cls: 'amber' },
      { label: 'Chờ tiếp nhận', count: st.reports.filter((r) => r.status === 'pending_acceptance').length, cls: 'blue' },
      { label: 'Đang xử lý', count: st.reports.filter((r) => r.status === 'in_progress').length, cls: 'blue' },
      { label: 'Đã phản hồi / Đóng', count: done, cls: '' },
      { label: 'Từ chối', count: st.reports.filter((r) => r.status === 'rejected').length, cls: 'red' }
    ];
    const maxStatus = Math.max(1, ...statusRows.map((x) => x.count));

    return `
      <section class="hero-banner">
        <div>
          <div class="hero-eyebrow">— CỔNG ĐIỀU HÀNH CÔNG AN CƠ SỞ</div>
          <h1 class="hero-title">Điều hành & Xử lý<br/>phản ánh tại địa bàn</h1>
          <p class="hero-desc">Tiếp nhận, phân công Cảnh sát khu vực đúng tổ dân phố, duyệt cảnh báo lừa đảo và theo dõi tiến độ theo thời gian thực.</p>
          <div class="hero-actions">
            <button type="button" class="btn-gold" data-jump-view="reports">📝 Xử lý phản ánh (${st.reports.length})</button>
            ${st.user.role === 'unit_admin' ? `<a class="btn-hero-ghost" href="/api/reports/export.csv">⬇ Xuất báo cáo (.csv)</a>` : ''}
          </div>
        </div>
        <div class="hero-art">
          ${heroStationSvg()}
          <div class="hero-ward-badge">📍 ${esc(st.overview.unit.name.toUpperCase())}</div>
        </div>
      </section>

      <h2 class="bento-title">Phân hệ quản lý của phường</h2>
      <div class="bento-top">
        <button class="bento-card" data-jump-view="areas" type="button">
          <div class="bento-top-row"><span class="bento-ico">👮</span><span style="color:#9cb0a7;">›</span></div>
          <div><div class="bento-name">Cảnh sát khu vực</div><div class="bento-sub">${st.overview.officers.length} CSKV · ${st.overview.areas.length} tổ dân phố</div></div>
        </button>
        <button class="bento-card cream" data-jump-view="reports" type="button">
          <div class="bento-top-row"><span class="bento-ico">📝</span><span style="color:#9cb0a7;">›</span></div>
          <div><div class="bento-name">Điều phối & Xử lý phản ánh</div><div class="bento-sub">${pending} chờ phân công · ${active} đang xử lý · ${done} đã xong · ★ ${avgRating}</div></div>
        </button>
        <button class="bento-card" data-jump-view="announcements" type="button">
          <div class="bento-top-row"><span class="bento-ico">📢</span><span style="color:#9cb0a7;">›</span></div>
          <div><div class="bento-name">Cổng thông tin số</div><div class="bento-sub">${drafts} bản nháp chờ duyệt</div></div>
        </button>
      </div>
      <div class="bento-bottom">
        <button class="bento-card" data-jump-view="reception" type="button">
          <div class="bento-top-row"><span class="bento-ico">📅</span><span style="color:#9cb0a7;">›</span></div>
          <div><div class="bento-name">Lịch tiếp dân</div><div class="bento-sub">Cán bộ & lãnh đạo phường</div></div>
        </button>
        ${
          st.user.role === 'unit_admin'
            ? `<button class="bento-card" data-jump-view="users" type="button">
                <div class="bento-top-row"><span class="bento-ico">🔑</span><span style="color:#9cb0a7;">›</span></div>
                <div><div class="bento-name">Tài khoản đơn vị</div><div class="bento-sub">${st.users.length} tài khoản (RBAC)</div></div>
              </button>
              <button class="bento-card" data-jump-view="audit" type="button">
                <div class="bento-top-row"><span class="bento-ico">🛡️</span><span style="color:#9cb0a7;">›</span></div>
                <div><div class="bento-name">Nhật ký kiểm toán</div><div class="bento-sub">${st.auditLogs.length} bản ghi append-only</div></div>
              </button>
              <button class="bento-card" data-jump-view="qr" type="button">
                <div class="bento-top-row"><span class="bento-ico">📱</span><span style="color:#9cb0a7;">›</span></div>
                <div><div class="bento-name">Áp phích mã QR</div><div class="bento-sub">In mã mở App Người dân</div></div>
              </button>`
            : `<a class="bento-card" href="/app" style="text-decoration:none;grid-column:span 3;">
                <div class="bento-top-row"><span class="bento-ico">📱</span><span style="color:#9cb0a7;">›</span></div>
                <div><div class="bento-name">Xem giao diện App Người dân</div><div class="bento-sub">Mở cổng tương tác di động (/app)</div></div>
              </a>`
        }
      </div>

      <div class="grid-2" style="margin-bottom:16px;">
        <div class="card" style="margin:0;">
          <h3 style="margin:0 0 14px;">Biểu đồ phản ánh theo Tổ dân phố</h3>
          ${areaCounts
            .map(
              (a) => `
            <div class="bar-row">
              <div class="bar-label">${esc(a.label)}</div>
              <div class="bar-track"><div class="bar-fill" style="width:${Math.round((a.count / maxArea) * 100)}%;"></div></div>
              <div class="bar-val">${a.count}</div>
            </div>`
            )
            .join('')}
        </div>
        <div class="card" style="margin:0;">
          <h3 style="margin:0 0 14px;">Biểu đồ phản ánh theo Trạng thái</h3>
          ${statusRows
            .map(
              (s) => `
            <div class="bar-row">
              <div class="bar-label">${esc(s.label)}</div>
              <div class="bar-track"><div class="bar-fill ${s.cls}" style="width:${Math.round((s.count / maxStatus) * 100)}%;"></div></div>
              <div class="bar-val">${s.count}</div>
            </div>`
            )
            .join('')}
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h3 style="margin:0 0 12px;">Phản ánh gần đây</h3>
          ${st.reports
            .slice(0, 4)
            .map(
              (r) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid #eef2f0;gap:10px;">
              <div>
                <strong>#${esc(r.code)}</strong> · ${esc(r.title)}
                <div class="meta">${esc(r.area_name)} · Người gửi: ${esc(r.sender_display)} ${r.is_anonymous ? '(🔒 Ẩn danh)' : ''} ${r.rating ? `· ★ ${r.rating}/5` : ''}</div>
              </div>
              <button class="btn btn-outline btn-sm" data-open-rep="${esc(r.id)}" type="button">Xử lý</button>
            </div>`
            )
            .join('')}
        </div>
        <div class="card">
          <h3 style="margin:0 0 12px;">Cổng thông tin số gần đây</h3>
          ${st.announcements
            .slice(0, 4)
            .map(
              (a) => `
            <div style="padding:10px 0;border-bottom:1px solid #eef2f0;">
              <span class="pill ${a.type === 'Cảnh báo lừa đảo' ? 'pill-red' : 'pill-green'}">${esc(a.type)}</span>
              ${a.status === 'draft' ? '<span class="pill pill-amber">Bản nháp</span>' : ''}
              <div style="font-weight:600;font-size:13.5px;margin-top:4px;">${esc(a.title)}</div>
              <div class="meta">${esc(a.author_name)} · ${esc(a.published_at || 'Chờ duyệt')}</div>
            </div>`
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function renderReports() {
    return `
      <div class="page-head">
        <div>
          <h1>${st.user.role === 'unit_admin' ? 'Điều phối & Quản lý phản ánh toàn phường' : 'Danh sách phản ánh được phân công'}</h1>
          <p>Hồ sơ ẩn danh tự động bị máy chủ lọc sạch thông tin cá nhân người gửi (DTO Projection).</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Mã hồ sơ</th>
              <th>Tiêu đề & Địa bàn</th>
              <th>Người gửi</th>
              <th>CSKV phụ trách</th>
              <th>Trạng thái</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            ${st.reports
              .map(
                (r) => `
              <tr>
                <td><strong>#${esc(r.code)}</strong><div class="meta">${esc(r.created_at)}</div></td>
                <td><strong>${esc(r.title)}</strong><div class="meta">${esc(r.area_name)} · ${r.attachments.length ? `📎 ${r.attachments.length} tệp` : 'Không tệp'}</div></td>
                <td>${r.is_anonymous ? '<span class="pill pill-amber">🔒 Người dân ẩn danh</span>' : esc(r.sender_display)}</td>
                <td>${esc(r.assigned_officer_name || 'Chưa phân công')}</td>
                <td>${statusBadge(r.status)}</td>
                <td><button class="btn btn-primary btn-sm" data-open-rep="${esc(r.id)}" type="button">Chi tiết & Xử lý</button></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderAreas() {
    return `
      <div class="page-head">
        <div>
          <h1>Cảnh sát khu vực & Phân công địa bàn</h1>
          <p>Danh sách CSKV phụ trách từng Tổ dân phố (bảng <code>officer_areas</code> trên Backend).</p>
        </div>
        ${st.user.role === 'unit_admin' ? `<button class="btn btn-primary" id="btn-area-assign" type="button">+ Gắn CSKV vào khu vực</button>` : ''}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Tổ dân phố</th><th>Tuyến đường</th><th>Số hộ</th><th>CSKV phụ trách</th></tr></thead>
          <tbody>
            ${st.overview.areas
              .map(
                (a) => `
              <tr>
                <td><strong>${esc(a.name)}</strong></td>
                <td>${esc(a.streets)}</td>
                <td>${a.households}</td>
                <td>${a.officers.map((o) => `<div><strong>${esc(o.full_name)}</strong> (${esc(o.phone)})</div>`).join('') || '—'}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderAnnouncements() {
    return `
      <div class="page-head">
        <div>
          <h1>Quản lý Cổng thông tin số</h1>
          <p>CSKV chỉ soạn và sửa/xóa bản nháp của chính mình; Quản trị đơn vị duyệt đăng công khai.</p>
        </div>
        <button class="btn btn-primary" id="btn-create-ann" type="button">+ ${st.user.role === 'unit_admin' ? 'Đăng thông báo mới' : 'Soạn bản nháp'}</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Loại</th><th>Tiêu đề</th><th>Tác giả</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>
            ${st.announcements
              .map(
                (a) => `
              <tr>
                <td><span class="pill ${a.type === 'Cảnh báo lừa đảo' ? 'pill-red' : 'pill-green'}">${esc(a.type)}</span></td>
                <td><strong>${esc(a.title)}</strong><div class="meta">${esc(a.summary)}</div></td>
                <td>${esc(a.author_name)}</td>
                <td>${a.status === 'published' ? '<span class="pill pill-green">Đã công bố</span>' : '<span class="pill pill-amber">Bản nháp</span>'}</td>
                <td style="white-space:nowrap;">
                  ${st.user.role === 'unit_admin' && a.status === 'draft' ? `<button class="btn btn-primary btn-sm" data-pub-ann="${esc(a.id)}" type="button">Duyệt đăng</button>` : ''}
                  ${
                    st.user.role === 'unit_admin' || (a.author_id === st.user.id && a.status === 'draft')
                      ? `<button class="btn btn-danger btn-sm" data-del-ann="${esc(a.id)}" type="button">Xóa</button>`
                      : '<span class="meta">Chỉ xem</span>'
                  }
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderReception() {
    return `
      <div class="page-head">
        <div>
          <h1>Lịch tiếp dân & Danh sách Lãnh đạo đơn vị</h1>
          <p>Gắn cán bộ tiếp dân lên hệ thống và quản lý thông tin chỉ huy Công an cấp cơ sở.</p>
        </div>
        ${st.user.role === 'unit_admin' ? `<button class="btn btn-primary" id="btn-add-rec" type="button">+ Gắn cán bộ tiếp dân</button>` : ''}
      </div>
      <div class="grid-2" style="margin-bottom:16px;">
        ${st.overview.leaders
          .map(
            (l) => `
          <div class="card" style="margin:0;">
            <strong>${esc(l.name)}</strong> <span class="pill pill-green">${esc(l.role)}</span>
            <div class="meta" style="margin-top:6px;">${esc(l.scope)}</div>
            <div class="meta">Lịch tiếp: <strong>${esc(l.schedule)}</strong> · ${esc(l.phone)}</div>
          </div>`
          )
          .join('')}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Ngày</th><th>Khung giờ</th><th>Cán bộ tiếp dân</th><th>Địa điểm</th><th>Nội dung</th></tr></thead>
          <tbody>
            ${st.overview.reception_schedule
              .map((s) => `<tr><td><strong>${esc(s.date)}</strong></td><td>${esc(s.time)}</td><td><strong>${esc(s.officer)}</strong><div class="meta">${esc(s.position)}</div></td><td>${esc(s.room)}</td><td>${esc(s.topic)}</td></tr>`)
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function renderUsers() {
    return `
      <div class="page-head">
        <div>
          <h1>Quản lý tài khoản đơn vị (<code>users</code>)</h1>
          <p>Tạo mới, khóa/mở khóa tài khoản có hiệu lực tức thời (Ca 9); chặn tự khóa admin duy nhất (Ca 10).</p>
        </div>
        <button class="btn btn-primary" id="btn-create-user" type="button">+ Tạo tài khoản mới</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Tài khoản</th><th>Họ tên</th><th>Vai trò</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>
            ${st.users
              .map(
                (u) => `
              <tr>
                <td><code>${esc(u.username)}</code></td>
                <td><strong>${esc(u.full_name)}</strong><div class="meta">${esc(u.phone)}</div></td>
                <td><span class="pill pill-blue">${esc(u.role)}</span></td>
                <td>${u.active ? '<span class="pill pill-green">Đang hoạt động</span>' : '<span class="pill pill-red">Đã khóa</span>'}</td>
                <td>
                  <button class="btn ${u.active ? 'btn-danger' : 'btn-primary'} btn-sm" data-toggle-user="${esc(u.id)}" data-next="${u.active ? 'false' : 'true'}" type="button">
                    ${u.active ? 'Khóa tài khoản' : 'Mở khóa'}
                  </button>
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function buildDecorativeQR(seedStr) {
    // Deterministic crisp 21x21 QR-style matrix SVG with 3 finder patterns
    const size = 21;
    let hash = 2166136261;
    for (let i = 0; i < seedStr.length; i++) {
      hash ^= seedStr.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const isFinder = (r, c) =>
      (r < 7 && c < 7) || (r < 7 && c >= size - 7) || (r >= size - 7 && c < 7);
    const finderBit = (r, c) => {
      const lr = r < 7 ? r : r - (size - 7);
      const lc = c < 7 ? c : c - (size - 7);
      return lr === 0 || lr === 6 || lc === 0 || lc === 6 || (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4);
    };
    let rects = '';
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        let on = false;
        if (isFinder(r, c)) on = finderBit(r, c);
        else {
          const v = Math.imul(hash ^ (r * 31 + c * 17), 2654435761) >>> 0;
          on = (v % 100) < 48;
        }
        if (on) rects += `<rect x="${c + 2}" y="${r + 2}" width="1" height="1" fill="#102a21"/>`;
      }
    }
    return `<svg viewBox="0 0 ${size + 4} ${size + 4}" width="165" height="165" style="display:block;margin:0 auto;">${rects}</svg>`;
  }

  function renderQRPoster() {
    const appUrl = `${window.location.origin}/app`;
    return `
      <div class="page-head no-print">
        <div>
          <h1>Áp phích mã QR truy cập App Người dân</h1>
          <p>Dùng để in dán tại trụ sở Công an phường, nhà văn hóa tổ dân phố (không cần cài đặt ứng dụng).</p>
        </div>
        <button class="btn btn-primary" id="btn-print-qr" type="button">🖨️ In áp phích QR</button>
      </div>
      <div class="qr-poster">
        <div class="qr-poster-head">
          <div style="font-size:12px;letter-spacing:0.1em;color:#e7c25b;font-weight:700;">CÔNG AN CẤP CƠ SỞ</div>
          <div style="font-size:22px;font-weight:800;margin-top:2px;">CÔNG AN ${esc(st.overview.unit.name.toUpperCase())}</div>
          <div style="font-size:12px;color:#cde0d7;font-style:italic;">Kỷ luật nhất – Trung thành nhất – Gần dân nhất</div>
          <div class="qr-poster-red">CỔNG ỨNG DỤNG “CÔNG AN SỐ” CHO NGƯỜI DÂN</div>
        </div>
        <div class="qr-poster-body">
          <ul class="qr-poster-list">
            <li>✅ <strong>Gửi phản ánh ANTT</strong> mọi lúc, mọi nơi – hỗ trợ ảnh/video & <strong>ẩn danh</strong></li>
            <li>✅ <strong>Nhận cảnh báo lừa đảo</strong> và thông báo chính thống từ Công an phường</li>
            <li>✅ <strong>Liên hệ Cảnh sát khu vực</strong> nhanh chóng, đúng tổ dân phố</li>
            <li>✅ <strong>Không cần cài đặt app</strong> – quét mã QR dùng ngay miễn phí</li>
          </ul>
          <div class="qr-box">
            ${buildDecorativeQR(appUrl)}
            <div style="font-weight:800;font-size:13px;margin-top:8px;">QUÉT MÃ QR</div>
            <div style="font-size:11px;color:#5c7067;word-break:break-all;margin-top:2px;">${esc(appUrl)}</div>
          </div>
        </div>
        <div class="qr-poster-foot">
          <strong>Hotline trực ban: ${esc(st.overview.unit.hotline)}</strong> · ${esc(st.overview.unit.address)}<br/>
          <em>Công an KHÔNG yêu cầu người dân cung cấp mã OTP, mật khẩu hay chuyển tiền qua điện thoại.</em>
        </div>
      </div>
    `;
  }

  function renderAudit() {
    return `
      <div class="page-head">
        <div>
          <h1>Nhật ký kiểm toán (<code>audit_logs</code> – Append-only)</h1>
          <p>Ghi nhận mọi hành vi đăng nhập, phân công/chuyển cán bộ, khóa tài khoản và truy cập bị từ chối (401/403). Không ai có quyền sửa/xóa.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Thời gian</th><th>Tác nhân</th><th>Hành động</th><th>Tài nguyên</th><th>Kết quả</th></tr></thead>
          <tbody>
            ${st.auditLogs
              .map(
                (l) => `
              <tr>
                <td>${esc(l.created_at)}</td>
                <td><code>${esc(l.actor_id)}</code></td>
                <td><strong>${esc(l.action)}</strong></td>
                <td>${esc(l.resource_type)} / ${esc(l.resource_id)}</td>
                <td><span class="pill ${l.result.startsWith('ALLOW') ? 'pill-green' : 'pill-red'}">${esc(l.result)}</span></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  async function openReportModal(repId) {
    try {
      const { report: r } = await api(`/api/reports/${repId}`);
      const areaObj = st.overview.areas.find((a) => a.id === r.area_id);
      const areaOfficers = (areaObj && areaObj.officers.length ? areaObj.officers : st.overview.officers);

      let actionsHtml = '';
      if (st.user.role === 'unit_admin') {
        if (['pending_assignment', 'pending_acceptance', 'in_progress'].includes(r.status)) {
          const isReassign = Boolean(r.assigned_officer_id);
          actionsHtml = `
            <div class="card" style="background:#f6faf7;margin-top:14px;">
              <strong>${isReassign ? 'Chuyển CSKV phụ trách (Reset về Chờ tiếp nhận)' : 'Phân công CSKV đúng địa bàn'}</strong>
              <div class="field" style="margin-top:8px;">
                <label>Chọn CSKV phụ trách ${esc(r.area_name)}</label>
                <select id="m-officer" class="select">
                  ${areaOfficers.map((o) => `<option value="${esc(o.id)}" ${o.id === r.assigned_officer_id ? 'selected' : ''}>${esc(o.full_name)}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label>${isReassign ? 'Lý do chuyển cán bộ (Nội bộ) *' : 'Ghi chú nội bộ / Lý do từ chối'}</label>
                <input id="m-reason" class="input" placeholder="Nhập lý do..." />
              </div>
              <div style="display:flex;gap:8px;">
                <button id="m-btn-assign" class="btn btn-primary btn-sm" type="button">${isReassign ? 'Xác nhận chuyển CSKV' : 'Phân công'}</button>
                ${r.status === 'pending_assignment' ? `<button id="m-btn-reject" class="btn btn-danger btn-sm" type="button">Từ chối phản ánh</button>` : ''}
              </div>
            </div>`;
        } else if (r.status === 'responded') {
          actionsHtml = `<div style="margin-top:14px;"><button id="m-btn-close" class="btn btn-primary" type="button">✓ Xác nhận đóng hồ sơ hoàn tất</button></div>`;
        }
      } else if (st.user.role === 'officer' && r.assigned_officer_id === st.user.id) {
        if (r.status === 'pending_acceptance') {
          actionsHtml = `<div style="margin-top:14px;"><button id="m-btn-accept" class="btn btn-primary" type="button">✓ Xác nhận tiếp nhận xử lý</button></div>`;
        } else if (r.status === 'in_progress') {
          actionsHtml = `
            <div class="card" style="background:#f6faf7;margin-top:14px;">
              <strong>Gửi kết quả phản hồi cho người dân</strong>
              <textarea id="m-response" class="textarea" rows="3" style="margin:8px 0;" placeholder="Nhập nội dung kết quả xử lý..."></textarea>
              <button id="m-btn-respond" class="btn btn-primary btn-sm" type="button">Gửi phản hồi</button>
            </div>`;
        }
      }

      openModal(
        `Hồ sơ #${r.code} · ${r.area_name}`,
        `
        <div style="margin-bottom:10px;display:flex;gap:8px;flex-wrap:wrap;">
          ${statusBadge(r.status)}
          ${r.is_anonymous ? '<span class="pill pill-amber">🔒 Ẩn danh (PII đã lọc tại Backend)</span>' : ''}
        </div>
        <h4 style="margin:4px 0 8px;">${esc(r.title)}</h4>
        <div class="meta" style="color:var(--text);line-height:1.6;margin-bottom:10px;">
          <div><strong>Người gửi:</strong> ${esc(r.sender_display)} ${r.citizen_phone ? `(${esc(r.citizen_phone)})` : ''}</div>
          <div><strong>Địa điểm:</strong> ${esc(r.location)}</div>
          <div><strong>Nội dung:</strong> ${esc(r.description)}</div>
          <div><strong>CSKV phụ trách:</strong> ${esc(r.assigned_officer_name || 'Chưa phân công')}</div>
        </div>
        ${
          r.attachments.length
            ? `<div style="margin-bottom:12px;"><strong style="font-size:13px;">Tệp đính kèm (tải qua endpoint bảo mật):</strong>
                <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px;">
                  ${r.attachments
                    .map((a) =>
                      a.mime_type.startsWith('video/')
                        ? `<video src="${esc(a.url)}" controls style="width:200px;border-radius:8px;"></video>`
                        : `<img src="${esc(a.url)}" alt="${esc(a.file_name)}" style="width:180px;border-radius:8px;border:1px solid #ddd;" />`
                    )
                    .join('')}
                </div></div>`
            : ''
        }
        ${r.response ? `<div class="card" style="background:var(--emerald-soft);padding:12px;"><strong>Kết quả phản hồi:</strong> ${esc(r.response)}</div>` : ''}
        <strong style="font-size:13px;">Lịch sử xử lý (gồm cả ghi chú nội bộ):</strong>
        <div style="margin-top:6px;display:flex;flex-direction:column;gap:6px;">
          ${r.events.map((e) => `<div style="padding:8px 10px;border:1px solid #e4eae6;border-radius:8px;font-size:12.5px;"><div class="meta">${esc(e.created_at)} ${e.is_public ? '' : '· <strong>Nội bộ</strong>'}</div>${esc(e.message)}</div>`).join('')}
        </div>
        ${actionsHtml}
        `
      );

      const bindAct = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
      bindAct('m-btn-assign', async () => {
        try {
          await api(`/api/reports/${r.id}/assign`, {
            method: 'POST',
            body: JSON.stringify({ officer_id: document.getElementById('m-officer').value, reason: document.getElementById('m-reason').value.trim() })
          });
          closeModal(); toast('Đã phân công / chuyển cán bộ thành công.'); await refreshAll();
        } catch (err) { toast(err.message); }
      });
      bindAct('m-btn-reject', async () => {
        try {
          await api(`/api/reports/${r.id}/reject`, { method: 'POST', body: JSON.stringify({ reason: document.getElementById('m-reason').value.trim() }) });
          closeModal(); toast('Đã từ chối hồ sơ.'); await refreshAll();
        } catch (err) { toast(err.message); }
      });
      bindAct('m-btn-accept', async () => {
        try {
          await api(`/api/reports/${r.id}/accept`, { method: 'POST' });
          closeModal(); toast('Đã xác nhận tiếp nhận (Đang xử lý).'); await refreshAll();
        } catch (err) { toast(err.message); }
      });
      bindAct('m-btn-respond', async () => {
        try {
          await api(`/api/reports/${r.id}/respond`, { method: 'POST', body: JSON.stringify({ response: document.getElementById('m-response').value.trim() }) });
          closeModal(); toast('Đã gửi phản hồi cho người dân.'); await refreshAll();
        } catch (err) { toast(err.message); }
      });
      bindAct('m-btn-close', async () => {
        try {
          await api(`/api/reports/${r.id}/close`, { method: 'POST' });
          closeModal(); toast('Đã đóng hồ sơ hoàn tất.'); await refreshAll();
        } catch (err) { toast(err.message); }
      });
    } catch (err) {
      toast(err.message);
    }
  }

  function render() {
    document.getElementById('crumb-title').textContent = VIEW_TITLES[st.view] || '';
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === st.view));
    const main = document.getElementById('admin-main');
    if (st.view === 'dashboard') main.innerHTML = renderDashboard();
    else if (st.view === 'reports') main.innerHTML = renderReports();
    else if (st.view === 'areas') main.innerHTML = renderAreas();
    else if (st.view === 'announcements') main.innerHTML = renderAnnouncements();
    else if (st.view === 'reception') main.innerHTML = renderReception();
    else if (st.view === 'users') main.innerHTML = renderUsers();
    else if (st.view === 'audit') main.innerHTML = renderAudit();
    else if (st.view === 'qr') main.innerHTML = renderQRPoster();
    bindViewEvents();
  }

  function bindViewEvents() {
    document.querySelectorAll('[data-jump-view]').forEach((b) => b.addEventListener('click', () => { st.view = b.dataset.jumpView; render(); }));
    document.querySelectorAll('[data-open-rep]').forEach((b) => b.addEventListener('click', () => openReportModal(b.dataset.openRep)));

    const btnAreaAssign = document.getElementById('btn-area-assign');
    if (btnAreaAssign) {
      btnAreaAssign.addEventListener('click', () => {
        openModal(
          'Gắn CSKV phụ trách địa bàn',
          `<form id="f-area">
            <div class="field"><label>Tổ dân phố</label><select id="fa-area" class="select">${st.overview.areas.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></div>
            <div class="field"><label>Cảnh sát khu vực</label><select id="fa-off" class="select">${st.overview.officers.map((o) => `<option value="${esc(o.id)}">${esc(o.full_name)}</option>`).join('')}</select></div>
            <button type="submit" class="btn btn-primary">Lưu phân công</button>
          </form>`
        );
        document.getElementById('f-area').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api(`/api/areas/${document.getElementById('fa-area').value}/assign-officer`, {
              method: 'POST',
              body: JSON.stringify({ officer_id: document.getElementById('fa-off').value })
            });
            closeModal(); toast('Đã gắn CSKV vào khu vực.'); await refreshAll();
          } catch (err) { toast(err.message); }
        });
      });
    }

    const btnCreateAnn = document.getElementById('btn-create-ann');
    if (btnCreateAnn) {
      btnCreateAnn.addEventListener('click', () => {
        openModal(
          st.user.role === 'unit_admin' ? 'Đăng thông báo mới' : 'Soạn bản nháp thông báo',
          `<form id="f-ann">
            <div class="field"><label>Loại</label><select id="fn-type" class="select"><option>Cảnh báo lừa đảo</option><option>Văn bản</option><option>Thông báo</option><option>Tin tức</option></select></div>
            <div class="field"><label>Tiêu đề *</label><input id="fn-title" class="input" required /></div>
            <div class="field"><label>Nội dung *</label><textarea id="fn-content" class="textarea" rows="4" required></textarea></div>
            <button type="submit" class="btn btn-primary">${st.user.role === 'unit_admin' ? 'Công bố ngay' : 'Lưu bản nháp'}</button>
          </form>`
        );
        document.getElementById('f-ann').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/announcements', {
              method: 'POST',
              body: JSON.stringify({
                type: document.getElementById('fn-type').value,
                title: document.getElementById('fn-title').value.trim(),
                content: document.getElementById('fn-content').value.trim()
              })
            });
            closeModal(); toast('Đã lưu bài viết.'); await refreshAll();
          } catch (err) { toast(err.message); }
        });
      });
    }

    document.querySelectorAll('[data-pub-ann]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/api/announcements/${b.dataset.pubAnn}/publish`, { method: 'POST' });
          toast('Đã duyệt và công bố lên Cổng thông tin số.');
          await refreshAll();
        } catch (err) { toast(err.message); }
      });
    });

    document.querySelectorAll('[data-del-ann]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/api/announcements/${b.dataset.delAnn}`, { method: 'DELETE' });
          toast('Đã xóa bài viết.');
          await refreshAll();
        } catch (err) { toast(err.message); }
      });
    });

    const btnAddRec = document.getElementById('btn-add-rec');
    if (btnAddRec) {
      btnAddRec.addEventListener('click', () => {
        openModal(
          'Gắn cán bộ tiếp dân',
          `<form id="f-rec">
            <div class="field"><label>Ngày tiếp dân *</label><input id="fr-date" class="input" placeholder="Thứ Sáu, 18/12/2026" required /></div>
            <div class="field"><label>Khung giờ *</label><input id="fr-time" class="input" value="08:00 – 11:30" required /></div>
            <div class="field"><label>Cán bộ tiếp dân *</label><input id="fr-off" class="input" placeholder="Thiếu tá Bùi Thị Mai Lan" required /></div>
            <div class="field"><label>Nội dung *</label><input id="fr-topic" class="input" placeholder="Tiếp công dân định kỳ..." required /></div>
            <button type="submit" class="btn btn-primary">Thêm lịch tiếp dân</button>
          </form>`
        );
        document.getElementById('f-rec').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/reception-schedule', {
              method: 'POST',
              body: JSON.stringify({
                date: document.getElementById('fr-date').value.trim(),
                time: document.getElementById('fr-time').value.trim(),
                officer: document.getElementById('fr-off').value.trim(),
                topic: document.getElementById('fr-topic').value.trim()
              })
            });
            closeModal(); toast('Đã gắn cán bộ vào lịch tiếp dân.'); await refreshAll();
          } catch (err) { toast(err.message); }
        });
      });
    }

    document.querySelectorAll('[data-toggle-user]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/api/users/${b.dataset.toggleUser}`, {
            method: 'PATCH',
            body: JSON.stringify({ active: b.dataset.next === 'true' })
          });
          toast('Đã cập nhật trạng thái tài khoản.');
          await refreshAll();
        } catch (err) { toast(err.message); }
      });
    });

    const btnCreateUser = document.getElementById('btn-create-user');
    if (btnCreateUser) {
      btnCreateUser.addEventListener('click', () => {
        openModal(
          'Tạo tài khoản mới trong đơn vị',
          `<form id="f-new-user">
            <div class="field"><label>Tên đăng nhập *</label><input id="nu-user" class="input" required placeholder="ví dụ: canbo2" /></div>
            <div class="field"><label>Họ và tên *</label><input id="nu-name" class="input" required placeholder="Trung úy Nguyễn Văn A" /></div>
            <div class="field"><label>Vai trò *</label><select id="nu-role" class="select"><option value="officer">Cán bộ xử lý (CSKV)</option><option value="citizen">Người dân</option><option value="unit_admin">Quản trị đơn vị</option></select></div>
            <div class="field"><label>Số điện thoại</label><input id="nu-phone" class="input" placeholder="0913 xxx xxx" /></div>
            <div class="field"><label>Mật khẩu khởi tạo (>= 6 ký tự) *</label><input id="nu-pass" type="password" class="input" value="123456" required minlength="6" /></div>
            <button type="submit" class="btn btn-primary">Tạo tài khoản</button>
          </form>`
        );
        document.getElementById('f-new-user').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/users', {
              method: 'POST',
              body: JSON.stringify({
                username: document.getElementById('nu-user').value.trim(),
                full_name: document.getElementById('nu-name').value.trim(),
                role: document.getElementById('nu-role').value,
                phone: document.getElementById('nu-phone').value.trim(),
                password: document.getElementById('nu-pass').value
              })
            });
            closeModal(); toast('Đã tạo tài khoản mới thành công.'); await refreshAll();
          } catch (err) { toast(err.message); }
        });
      });
    }

    const btnPrintQR = document.getElementById('btn-print-qr');
    if (btnPrintQR) btnPrintQR.addEventListener('click', () => window.print());
  }

  // Global bindings
  document.querySelectorAll('.nav-item').forEach((b) => {
    b.addEventListener('click', () => { st.view = b.dataset.view; render(); });
  });
  document.querySelectorAll('[data-fill]').forEach((b) => {
    b.addEventListener('click', () => {
      document.getElementById('ad-user').value = b.dataset.fill;
      document.getElementById('ad-pass').value = '123456';
    });
  });
  document.getElementById('admin-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: document.getElementById('ad-user').value.trim(),
          password: document.getElementById('ad-pass').value
        })
      });
      toast('Đăng nhập Cổng quản trị thành công!');
      await boot();
    } catch (err) { toast(err.message); }
  });
  document.getElementById('btn-admin-pw').addEventListener('click', () => {
    openModal(
      'Đổi mật khẩu tài khoản',
      `<form id="f-chpw">
        <div class="field"><label>Mật khẩu hiện tại *</label><input id="cp-old" type="password" class="input" required /></div>
        <div class="field"><label>Mật khẩu mới (>= 6 ký tự) *</label><input id="cp-new" type="password" class="input" required minlength="6" /></div>
        <button type="submit" class="btn btn-primary">Lưu mật khẩu mới</button>
      </form>`
    );
    document.getElementById('f-chpw').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/auth/change-password', {
          method: 'POST',
          body: JSON.stringify({
            old_password: document.getElementById('cp-old').value,
            new_password: document.getElementById('cp-new').value
          })
        });
        closeModal(); toast('Đổi mật khẩu thành công!');
      } catch (err) { toast(err.message); }
    });
  });

  document.getElementById('btn-admin-logout').addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    toast('Đã đăng xuất.');
    await boot();
  });
  document.getElementById('ad-modal-close').addEventListener('click', closeModal);
  document.getElementById('admin-dialog').addEventListener('click', (e) => {
    if (e.target.id === 'admin-dialog') closeModal();
  });

  boot();
})();
