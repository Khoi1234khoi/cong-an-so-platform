(function () {
  'use strict';

  const appState = {
    tab: 'home',
    subView: null,
    user: null,
    overview: null,
    announcements: [],
    reports: [],
    users: [],
    auditLogs: [],
    repFilter: 'all',
    mgrAreaTab: 'areas',
    chat: [
      { sender: 'bot', text: 'Xin chào! Tôi là Trợ lý ảo Công an số. Bạn cứ hỏi tự nhiên về thủ tục tạm trú/thường trú, Căn cước/VNeID, cách gửi phản ánh ANTT trên toàn quốc, tra cứu CSKV hoặc kiểm tra tiến độ hồ sơ của bạn nhé!' }
    ],
    chatSuggestions: [
      'Nhà ở phố Trần Phú ai là CSKV?',
      'Hàng xóm hát karaoke ồn sau 23h xử lý sao?',
      'Làm tạm trú mất bao lâu và bao nhiêu tiền?',
      'Kiểm tra phản ánh của tôi'
    ]
  };

  const STATUS_MAP = {
    pending_assignment: ['Chờ phân công', 'pill-amber'],
    pending_acceptance: ['Chờ tiếp nhận', 'pill-blue'],
    in_progress: ['Đang xử lý', 'pill-blue'],
    responded: ['Đã phản hồi', 'pill-green'],
    closed: ['Đã đóng', 'pill-green'],
    rejected: ['Từ chối', 'pill-red']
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
    setTimeout(() => el.remove(), 3000);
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
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').innerHTML = html;
    document.getElementById('app-modal').showModal();
  }
  function closeModal() {
    const d = document.getElementById('app-modal');
    if (d.open) d.close();
  }

  function isManager() {
    return Boolean(appState.user && ['officer', 'unit_admin'].includes(appState.user.role));
  }

  function roleLabel(role) {
    if (role === 'unit_admin') return 'Quản trị đơn vị';
    if (role === 'officer') return 'Cán bộ CSKV';
    if (role === 'citizen') return 'Người dân';
    return 'Khách';
  }

  async function refreshData() {
    const [meRes, ovRes, annRes] = await Promise.all([
      api('/api/auth/me').catch(() => ({ user: null })),
      api('/api/public/overview'),
      api('/api/announcements')
    ]);
    appState.user = meRes.user;
    appState.overview = ovRes;
    appState.announcements = annRes.announcements || [];
    if (appState.user) {
      const repRes = await api('/api/reports').catch(() => ({ reports: [] }));
      appState.reports = repRes.reports || [];
      if (appState.user.role === 'unit_admin') {
        const [uRes, aRes] = await Promise.all([
          api('/api/users').catch(() => ({ users: [] })),
          api('/api/audit-logs').catch(() => ({ audit_logs: [] }))
        ]);
        appState.users = uRes.users || [];
        appState.auditLogs = aRes.audit_logs || [];
      } else {
        appState.users = [];
        appState.auditLogs = [];
      }
    } else {
      appState.reports = [];
      appState.users = [];
      appState.auditLogs = [];
    }

    const mgrTabs = ['mgr_dashboard', 'mgr_reports', 'mgr_announcements', 'mgr_areas', 'profile'];
    const citTabs = ['home', 'reports', 'chat', 'portal', 'profile'];
    if (isManager()) {
      if (!mgrTabs.includes(appState.tab)) {
        appState.tab = 'mgr_dashboard';
        appState.subView = null;
      }
    } else {
      if (!citTabs.includes(appState.tab)) {
        appState.tab = 'home';
        appState.subView = null;
      }
    }

    updateHeader();
    renderBottomNav();
    render();
  }

  function updateHeader() {
    const u = appState.user;
    document.getElementById('app-greet').textContent = u
      ? `${roleLabel(u.role)} · ${u.full_name}`
      : 'Chế độ Khách (Chưa đăng nhập)';
    document.getElementById('btn-auth-action').textContent = u ? 'Đổi / Thoát' : 'Đăng nhập';

    const banner = document.getElementById('header-banner');
    if (!banner) return;
    if (isManager()) {
      const openCount = appState.reports.filter((r) => !['closed', 'rejected'].includes(r.status)).length;
      banner.innerHTML = `
        <div class="role-banner">
          <div>
            <strong>🛡️ CHẾ ĐỘ ${u.role === 'unit_admin' ? 'QUẢN TRỊ ĐƠN VỊ' : 'CÁN BỘ CSKV'}</strong>
            <span>${openCount} hồ sơ phản ánh đang cần theo dõi/xử lý</span>
          </div>
          <button type="button" class="btn btn-gold btn-sm" id="btn-banner-reports">Xử lý ngay</button>
        </div>
      `;
      const btn = document.getElementById('btn-banner-reports');
      if (btn) {
        btn.addEventListener('click', () => {
          appState.subView = null;
          appState.tab = 'mgr_reports';
          render();
        });
      }
    } else {
      banner.innerHTML = `
        <a href="tel:02438251113" class="sos-bar">
          <span class="sos-icon">📞</span>
          <div class="sos-text">
            <strong>Gọi khẩn cấp ca trực · 024 3825 1113</strong>
            <span>Nguy hiểm đến tính mạng? Gọi ngay 113</span>
          </div>
        </a>
      `;
    }
  }

  function renderBottomNav() {
    const nav = document.getElementById('app-bottom-nav');
    if (!nav) return;
    const items = isManager()
      ? [
          { tab: 'mgr_dashboard', ico: '📊', lbl: 'Tổng quan' },
          { tab: 'mgr_reports', ico: '📝', lbl: 'Xử lý' },
          { tab: 'mgr_announcements', ico: '📢', lbl: 'Cổng tin' },
          { tab: 'mgr_areas', ico: '👮', lbl: appState.user.role === 'unit_admin' ? 'Quản trị' : 'Địa bàn' },
          { tab: 'profile', ico: '👤', lbl: 'Cá nhân' }
        ]
      : [
          { tab: 'home', ico: '🏠', lbl: 'Trang chủ' },
          { tab: 'reports', ico: '📝', lbl: 'Phản ánh' },
          { tab: 'chat', ico: '🤖', lbl: 'Trợ lý ảo' },
          { tab: 'portal', ico: '📢', lbl: 'Tin tức' },
          { tab: 'profile', ico: '👤', lbl: 'Cá nhân' }
        ];
    nav.innerHTML = items
      .map(
        (it) => `<button class="bnav-item ${appState.tab === it.tab ? 'active' : ''}" data-tab="${it.tab}" type="button"><span>${it.ico}</span><small>${it.lbl}</small></button>`
      )
      .join('');
    nav.querySelectorAll('.bnav-item').forEach((b) => {
      b.addEventListener('click', () => {
        appState.subView = null;
        appState.tab = b.dataset.tab;
        render();
      });
    });
  }

  function openLoginModal(initialMode = 'login') {
    let mode = initialMode;
    const renderAuthModal = () => {
      openModal(
        mode === 'register' ? 'Đăng ký tài khoản Người dân' : 'Đăng nhập Công an số',
        `
        <div style="display:flex;gap:6px;margin-bottom:12px;">
          <button type="button" id="tab-auth-login" class="btn ${mode === 'login' ? 'btn-primary' : 'btn-outline'} btn-sm" style="flex:1;">Đăng nhập</button>
          <button type="button" id="tab-auth-reg" class="btn ${mode === 'register' ? 'btn-primary' : 'btn-outline'} btn-sm" style="flex:1;">Đăng ký Người dân</button>
        </div>
        ${
          mode === 'register'
            ? `
          <form id="register-form">
            <div class="field">
              <label>Họ và tên *</label>
              <input id="rg-name" class="input" required placeholder="Nguyễn Văn A" />
            </div>
            <div class="field">
              <label>Tên đăng nhập hoặc Số điện thoại *</label>
              <input id="rg-user" class="input" required placeholder="ví dụ: 0912345678 hoặc nguyenvana" />
            </div>
            <div class="field">
              <label>Số điện thoại liên hệ</label>
              <input id="rg-phone" class="input" placeholder="09xx xxx xxx" />
            </div>
            <div class="field">
              <label>Địa bàn cư trú (Tỉnh/TP – Xã/Phường/Thị trấn) *</label>
              <input id="rg-locality" class="input" required placeholder="Ví dụ: Phường Bến Nghé, TP.HCM hoặc Xã Ea Kao, Đắk Lắk" />
            </div>
            <div class="field">
              <label>Mật khẩu (>= 6 ký tự) *</label>
              <input id="rg-pass" type="password" class="input" required minlength="6" placeholder="Nhập mật khẩu..." />
            </div>
            <button type="submit" class="btn btn-primary btn-full">Tạo tài khoản &amp; Đăng nhập ngay</button>
          </form>
          `
            : `
          <form id="login-form">
            <div class="field">
              <label>Tên đăng nhập</label>
              <input id="lg-user" class="input" value="lan" required />
            </div>
            <div class="field">
              <label>Mật khẩu</label>
              <input id="lg-pass" type="password" class="input" value="123456" required />
            </div>
            <div class="quick-acc-group">
              <div class="quick-acc-label">Chọn nhanh tài khoản mẫu (MK: 123456):</div>
              <div class="quick-acc-row">
                <button type="button" class="btn btn-outline btn-sm" data-fill-acc="lan">👤 Người dân (lan)</button>
                <button type="button" class="btn btn-outline btn-sm" data-fill-acc="nam">👤 Người dân (nam)</button>
                <button type="button" class="btn btn-outline btn-sm" data-fill-acc="minh">👮 CSKV (minh)</button>
                <button type="button" class="btn btn-outline btn-sm" data-fill-acc="huong">👮 CSKV (huong)</button>
                <button type="button" class="btn btn-gold btn-sm" data-fill-acc="admin">🛡️ Quản trị (admin)</button>
              </div>
            </div>
            <button type="submit" class="btn btn-primary btn-full">Đăng nhập</button>
            ${appState.user ? `<button type="button" id="btn-modal-logout" class="btn btn-outline btn-full" style="margin-top:8px;">Đăng xuất (Về chế độ Khách)</button>` : ''}
          </form>
          `
        }
        `
      );
      document.getElementById('tab-auth-login').addEventListener('click', () => { mode = 'login'; renderAuthModal(); });
      document.getElementById('tab-auth-reg').addEventListener('click', () => { mode = 'register'; renderAuthModal(); });

      const btnModalLogout = document.getElementById('btn-modal-logout');
      if (btnModalLogout) {
        btnModalLogout.addEventListener('click', async () => {
          await api('/api/auth/logout', { method: 'POST' });
          closeModal();
          toast('Đã đăng xuất');
          await refreshData();
        });
      }
      document.querySelectorAll('[data-fill-acc]').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.getElementById('lg-user').value = btn.dataset.fillAcc;
          document.getElementById('lg-pass').value = '123456';
        });
      });
      const lgForm = document.getElementById('login-form');
      if (lgForm) {
        lgForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/auth/login', {
              method: 'POST',
              body: JSON.stringify({
                username: document.getElementById('lg-user').value.trim(),
                password: document.getElementById('lg-pass').value
              })
            });
            closeModal();
            toast('Đăng nhập thành công!');
            await refreshData();
          } catch (err) {
            toast(err.message);
          }
        });
      }
      const rgForm = document.getElementById('register-form');
      if (rgForm) {
        rgForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api('/api/auth/register', {
              method: 'POST',
              body: JSON.stringify({
                full_name: document.getElementById('rg-name').value.trim(),
                username: document.getElementById('rg-user').value.trim(),
                phone: document.getElementById('rg-phone').value.trim(),
                locality: document.getElementById('rg-locality').value.trim(),
                area_id: 'other',
                password: document.getElementById('rg-pass').value
              })
            });
            closeModal();
            toast('Đăng ký tài khoản thành công!');
            await refreshData();
          } catch (err) {
            toast(err.message);
          }
        });
      }
    };
    renderAuthModal();
  }

  function openNewReportModal(prefill = {}) {
    if (!appState.user || appState.user.role !== 'citizen') {
      toast('Vui lòng đăng nhập hoặc đăng ký tài khoản Người dân để gửi phản ánh.');
      openLoginModal('register');
      return;
    }
    const areas = (appState.overview && appState.overview.areas) || [];
    const defaultArea = appState.user.area_id || 'other';
    openModal(
      'Gửi phản ánh, góp ý mới',
      `
      <form id="rep-form">
        <div class="field">
          <label>Tiêu đề *</label>
          <input id="rf-title" class="input" required value="${esc(prefill.title || '')}" placeholder="Ví dụ: Đỗ xe cản lối đi, mất ANTT..." />
        </div>
        <div class="field">
          <label>Địa bàn tiếp nhận *</label>
          <select id="rf-area" class="select">
            <option value="other" ${defaultArea === 'other' ? 'selected' : ''}>🌍 Địa bàn khác (Tự nhập Tỉnh/TP, Xã/Phường)</option>
            ${areas.map((a) => `<option value="${esc(a.id)}" ${a.id === defaultArea ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field" id="rf-locality-wrap" ${defaultArea === 'other' ? '' : 'hidden'}>
          <label>Tỉnh/TP – Xã/Phường/Thị trấn *</label>
          <input id="rf-locality" class="input" value="${esc(appState.user.locality || '')}" placeholder="Ví dụ: Phường Tân Lập, TP. Buôn Ma Thuột, Đắk Lắk" />
        </div>
        <div class="field">
          <label>Địa điểm cụ thể</label>
          <input id="rf-loc" class="input" placeholder="Số nhà, đường, thôn/tổ dân phố..." />
        </div>
        <div class="field">
          <label>Nội dung chi tiết *</label>
          <textarea id="rf-desc" class="textarea" rows="3" required>${esc(prefill.desc || '')}</textarea>
        </div>
        <div class="field">
          <label>Ảnh / Video minh chứng (lưu private trên Backend)</label>
          <input id="rf-files" type="file" class="input" accept="image/*,video/*" multiple />
        </div>
        <label class="card" style="display:flex;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;">
          <div>
            <strong style="font-size:13px;">🔒 Gửi ẩn danh (V2)</strong>
            <div class="meta">Ẩn hoàn toàn họ tên & SĐT trước cán bộ xử lý</div>
          </div>
          <input id="rf-anon" type="checkbox" ${prefill.anon ? 'checked' : ''} style="width:18px;height:18px;" />
        </label>
        <button type="submit" class="btn btn-primary btn-full">Gửi phản ánh lên máy chủ</button>
      </form>
      `
    );

    const areaSel = document.getElementById('rf-area');
    const locWrap = document.getElementById('rf-locality-wrap');
    areaSel.addEventListener('change', () => {
      locWrap.hidden = areaSel.value !== 'other';
    });

    document.getElementById('rep-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const files = Array.from(document.getElementById('rf-files').files || []).slice(0, 3);
        const attachments = [];
        for (const f of files) {
          const b64 = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
            reader.readAsDataURL(f);
          });
          attachments.push({ file_name: f.name, mime_type: f.type, data_base64: b64 });
        }
        const res = await api('/api/reports', {
          method: 'POST',
          body: JSON.stringify({
            title: document.getElementById('rf-title').value.trim(),
            area_id: areaSel.value,
            locality: document.getElementById('rf-locality').value.trim(),
            location: document.getElementById('rf-loc').value.trim(),
            description: document.getElementById('rf-desc').value.trim(),
            is_anonymous: document.getElementById('rf-anon').checked,
            attachments
          })
        });
        closeModal();
        toast(`Đã gửi thành công! Mã hồ sơ: ${res.report.code}`);
        appState.tab = 'reports';
        appState.subView = null;
        await refreshData();
      } catch (err) {
        toast(err.message);
      }
    });
  }

  async function openReportDetail(repId) {
    try {
      const { report: r } = await api(`/api/reports/${repId}`);
      const [stLabel, stCls] = STATUS_MAP[r.status] || [r.status, 'pill-blue'];
      openModal(
        `Hồ sơ #${r.code}`,
        `
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
          <span class="pill ${stCls}">● ${esc(stLabel)}</span>
          <span class="pill pill-green">${esc(r.area_name)}</span>
          ${r.is_anonymous ? '<span class="pill pill-amber">🔒 Ẩn danh</span>' : ''}
        </div>
        <h4 style="margin:6px 0;">${esc(r.title)}</h4>
        <p style="font-size:13px;margin:6px 0;">${esc(r.description)}</p>
        <div class="meta" style="margin-bottom:10px;">CSKV phụ trách: <strong>${esc(r.assigned_officer_name || 'Chờ phân công')}</strong></div>
        ${
          r.attachments && r.attachments.length
            ? `<div style="margin-bottom:10px;"><strong style="font-size:12.5px;">Tệp đính kèm (tải qua API bảo mật):</strong>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
                  ${r.attachments
                    .map((a) =>
                      a.mime_type.startsWith('video/')
                        ? `<video src="${esc(a.url)}" controls style="width:160px;border-radius:8px;"></video>`
                        : `<img src="${esc(a.url)}" alt="${esc(a.file_name)}" style="width:140px;border-radius:8px;border:1px solid #ddd;" />`
                    )
                    .join('')}
                </div></div>`
            : ''
        }
        ${
          r.response
            ? `<div class="card" style="background:var(--emerald-soft);border-color:#b7dccb;">
                <strong style="font-size:12.5px;color:var(--emerald);">Phản hồi từ Công an phường:</strong>
                <div style="font-size:13px;margin-top:4px;">${esc(r.response)}</div>
              </div>`
            : ''
        }
        <strong style="font-size:12.5px;">Tiến độ xử lý (mốc công khai):</strong>
        <div style="margin-top:6px;display:flex;flex-direction:column;gap:6px;">
          ${r.events.map((e) => `<div class="card" style="padding:8px 10px;margin:0;"><div class="meta">${esc(e.created_at)}</div><div style="font-size:12.5px;">${esc(e.message)}</div></div>`).join('')}
        </div>
        ${
          ['responded', 'closed'].includes(r.status)
            ? `<div class="card" style="margin-top:12px;background:#fbf7ec;border-color:#ebe0c4;">
                <strong style="font-size:13px;">⭐ Đánh giá mức độ hài lòng</strong>
                ${
                  r.rating
                    ? `<div style="margin-top:6px;font-size:13px;">Bạn đã đánh giá: <strong>${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)} (${r.rating}/5)</strong>${r.rating_comment ? ` — "${esc(r.rating_comment)}"` : ''}</div>`
                    : `<form id="rate-form" style="margin-top:8px;">
                        <div class="field">
                          <select id="rate-stars" class="select">
                            <option value="5">★★★★★ — Rất hài lòng (5 sao)</option>
                            <option value="4">★★★★☆ — Hài lòng (4 sao)</option>
                            <option value="3">★★★☆☆ — Bình thường (3 sao)</option>
                            <option value="2">★★☆☆☆ — Chưa hài lòng (2 sao)</option>
                            <option value="1">★☆☆☆☆ — Không hài lòng (1 sao)</option>
                          </select>
                        </div>
                        <div class="field"><input id="rate-comment" class="input" placeholder="Nhận xét thêm (không bắt buộc)..." /></div>
                        <button type="submit" class="btn btn-primary btn-full">Gửi đánh giá</button>
                      </form>`
                }
              </div>`
            : ''
        }
        `
      );
      const rateForm = document.getElementById('rate-form');
      if (rateForm) {
        rateForm.addEventListener('submit', async (ev) => {
          ev.preventDefault();
          try {
            await api(`/api/reports/${r.id}/rate`, {
              method: 'POST',
              body: JSON.stringify({
                rating: Number(document.getElementById('rate-stars').value),
                comment: document.getElementById('rate-comment').value.trim()
              })
            });
            closeModal();
            toast('Cảm ơn bạn đã gửi đánh giá mức độ hài lòng!');
            await refreshData();
          } catch (err) {
            toast(err.message);
          }
        });
      }
    } catch (err) {
      toast(err.message);
    }
  }

  function renderHome() {
    const ov = appState.overview;
    const myArea = ov.areas.find((a) => a.id === (appState.user && appState.user.area_id)) || ov.areas[2];
    const primaryOff = myArea && myArea.officers[0];
    const alerts = appState.announcements.slice(0, 2);

    return `
      <div class="sec-title">Dịch vụ cho người dân</div>
      <div class="service-grid">
        <button class="svc-tile" data-open-sub="report-new" type="button"><div class="svc-ico">📝</div><span>Phản ánh, góp ý</span></button>
        <button class="svc-tile" data-open-sub="cskv" type="button"><div class="svc-ico">👮</div><span>Cảnh sát khu vực</span></button>
        <button class="svc-tile highlight" data-go-tab="chat" type="button"><div class="svc-ico">🤖</div><span>Trợ lý ảo</span></button>
        <button class="svc-tile" data-open-sub="procedures" type="button"><div class="svc-ico">🏛️</div><span>Dịch vụ hành chính</span></button>
        <button class="svc-tile" data-open-sub="reception" type="button"><div class="svc-ico">📅</div><span>Lịch tiếp dân</span></button>
        <button class="svc-tile" data-open-sub="wanted" type="button"><div class="svc-ico">🔍</div><span>Truy nã, truy tìm</span></button>
      </div>

      <div class="sec-title">Cảnh sát khu vực phụ trách (${esc(myArea ? myArea.name : '')})</div>
      ${
        primaryOff
          ? `<div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <div>
                <strong style="font-size:14px;">${esc(primaryOff.full_name)}</strong>
                <div class="meta">${esc(primaryOff.phone)} · ${esc(primaryOff.shift)}</div>
              </div>
              <a class="btn btn-primary" style="text-decoration:none;padding:7px 12px;" href="tel:${esc(primaryOff.phone.replace(/\s+/g, ''))}">📞 Gọi</a>
            </div>`
          : ''
      }

      <div class="sec-title">Tin khu vực & Cảnh báo <button class="btn btn-outline" style="padding:3px 9px;font-size:11.5px;" data-go-tab="portal" type="button">Xem tất cả</button></div>
      ${alerts
        .map(
          (a) => `
        <div class="card" data-open-ann="${esc(a.id)}" style="cursor:pointer;">
          <span class="pill ${a.type === 'Cảnh báo lừa đảo' ? 'pill-red' : 'pill-green'}">${esc(a.type)}</span>
          <div style="font-weight:700;font-size:13.5px;margin:6px 0 3px;">${esc(a.title)}</div>
          <div class="meta">${esc(a.summary)}</div>
        </div>`
        )
        .join('')}
    `;
  }

  function renderSubView() {
    const ov = appState.overview;
    const back = `<button class="btn btn-outline" style="margin-bottom:10px;padding:6px 10px;font-size:12px;" id="btn-sub-back" type="button">← Quay lại Trang chủ</button>`;

    if (appState.subView === 'cskv') {
      return back + `<div class="sec-title">Danh sách CSKV theo Tổ dân phố</div>` +
        ov.areas
          .map(
            (a) => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;"><span class="pill pill-green">${esc(a.name)}</span><span class="meta">${a.households} hộ</span></div>
            <div class="meta" style="margin:5px 0;">${esc(a.streets)}</div>
            ${a.officers
              .map(
                (o) => `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px;padding-top:6px;border-top:1px solid #eef2f0;">
                  <div><strong style="font-size:13px;">${esc(o.full_name)}</strong><div class="meta">${esc(o.phone)}</div></div>
                  <a class="btn btn-outline" style="padding:4px 9px;font-size:12px;text-decoration:none;" href="tel:${esc(o.phone.replace(/\s+/g, ''))}">📞 Gọi</a>
                </div>`
              )
              .join('')}
          </div>`
          )
          .join('');
    }

    if (appState.subView === 'procedures') {
      return back + `<div class="sec-title">Dịch vụ hành chính công</div>` +
        ov.procedures
          .map(
            (p) => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;"><span class="pill pill-blue">${esc(p.category)}</span><span class="meta">${esc(p.code)}</span></div>
            <strong style="display:block;font-size:14px;margin:6px 0 4px;">${esc(p.title)}</strong>
            <div class="meta">Thời hạn: ${esc(p.duration)} · Lệ phí: ${esc(p.fee)}</div>
            <ul style="margin:6px 0 10px;padding-left:18px;font-size:12.5px;">${p.docs.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
            <a class="btn btn-primary btn-full" style="text-decoration:none;" href="${esc(p.portal_url)}" target="_blank" rel="noopener noreferrer">Nộp trực tuyến ↗</a>
          </div>`
          )
          .join('');
    }

    if (appState.subView === 'reception') {
      return back +
        `<div class="sec-title">Lãnh đạo Phường & Chỉ huy CAP</div>` +
        ov.leaders
          .map(
            (l) => `
          <div class="card">
            <strong style="font-size:14px;">${esc(l.name)}</strong>
            <div style="margin:3px 0;"><span class="pill pill-green">${esc(l.role)}</span></div>
            <div class="meta">${esc(l.scope)}</div>
            <div class="meta"><strong>Lịch tiếp:</strong> ${esc(l.schedule)} · ${esc(l.phone)}</div>
          </div>`
          )
          .join('') +
        `<div class="sec-title">Lịch tiếp dân trong tuần</div>` +
        ov.reception_schedule
          .map(
            (s) => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;"><strong>${esc(s.date)}</strong><span class="pill pill-blue">${esc(s.time)}</span></div>
            <div style="font-size:13px;margin:4px 0;"><strong>${esc(s.officer)}</strong> (${esc(s.position)})</div>
            <div class="meta">${esc(s.room)} · ${esc(s.topic)}</div>
          </div>`
          )
          .join('');
    }

    if (appState.subView === 'wanted') {
      return back +
        `<div class="sec-title">Truy nã, truy tìm & Người mất tích</div>
         <input id="wanted-q" class="input" style="margin-bottom:10px;" placeholder="Tìm tên, năm sinh, đặc điểm nhận dạng..." />
         <div id="wanted-list">${renderWantedCards('')}</div>`;
    }

    return renderHome();
  }

  function renderWantedCards(q) {
    const query = q.trim().toLowerCase();
    return appState.overview.wanted_missing
      .filter((w) => !query || `${w.name} ${w.birth_year} ${w.hometown} ${w.traits} ${w.type}`.toLowerCase().includes(query))
      .map(
        (w) => `
      <div class="card">
        <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
          <span class="pill ${w.type === 'Truy nã' ? 'pill-red' : 'pill-amber'}">${esc(w.type)} · ${esc(w.level)}</span>
          <span class="meta">${esc(w.id)}</span>
        </div>
        <strong style="font-size:14.5px;">${esc(w.name)} (${w.birth_year})</strong>
        <div class="meta" style="margin:4px 0;">${esc(w.note)}</div>
        <div class="meta"><strong>Đặc điểm:</strong> ${esc(w.traits)}</div>
        <div class="meta" style="margin-bottom:8px;"><strong>Liên hệ:</strong> ${esc(w.contact)}</div>
        <button class="btn btn-primary btn-full" data-tip-id="${esc(w.id)}" type="button">🔒 Báo tin ẩn danh ngay</button>
      </div>`
      )
      .join('');
  }

  function renderReportsTab() {
    if (!appState.user || appState.user.role !== 'citizen') {
      return `
        <div class="card" style="text-align:center;padding:24px 16px;">
          <div style="font-size:28px;margin-bottom:8px;">🔒</div>
          <strong>Đăng nhập để gửi & theo dõi phản ánh</strong>
          <p class="meta">Theo Mô hình phân quyền V2, chỉ chủ tài khoản mới xem được danh sách "Phản ánh của tôi".</p>
          <button class="btn btn-primary" id="btn-prompt-login" type="button">Đăng nhập Người dân</button>
        </div>`;
    }
    return `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
        <strong>Phản ánh của tôi (${appState.reports.length})</strong>
        <button class="btn btn-primary" style="padding:7px 11px;font-size:12.5px;" id="btn-new-rep" type="button">+ Gửi phản ánh</button>
      </div>
      ${
        appState.reports.length === 0
          ? `<div class="card"><div class="meta">Bạn chưa gửi phản ánh nào. (Lưu ý kiểm thử Ca 1: Anh Nam không xem được hồ sơ của Chị Lan).</div></div>`
          : appState.reports
              .map((r) => {
                const [lbl, cls] = STATUS_MAP[r.status] || [r.status, 'pill-blue'];
                return `
                <div class="card" data-open-rep="${esc(r.id)}" style="cursor:pointer;">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <span class="meta"><strong>#${esc(r.code)}</strong> · ${esc(r.area_name)}</span>
                    <span class="pill ${cls}">● ${esc(lbl)}</span>
                  </div>
                  <div style="font-weight:700;font-size:14px;margin:6px 0 3px;">${esc(r.title)}</div>
                  <div class="meta">${esc(r.created_at)} ${r.is_anonymous ? '· 🔒 Ẩn danh' : ''} ${r.attachments.length ? `· 📎 ${r.attachments.length} tệp` : ''}</div>
                </div>`;
              })
              .join('')
      }
    `;
  }

  function renderChatTab() {
    const chips = appState.chatSuggestions && appState.chatSuggestions.length
      ? appState.chatSuggestions
      : ['Nhà ở phố Trần Phú ai là CSKV?', 'Làm tạm trú mất bao lâu?', 'Kiểm tra phản ánh của tôi'];
    return `
      <div class="chat-list" id="chat-list">
        ${appState.chat.map((m) => `<div class="bubble ${m.sender}">${esc(m.text)}</div>`).join('')}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
        ${chips.map((c) => `<button class="pill pill-green" style="border:none;cursor:pointer;padding:5px 10px;" data-quick-q="${esc(c)}">${esc(c)}</button>`).join('')}
      </div>
      <form id="app-chat-form" style="display:flex;gap:6px;">
        <input id="app-chat-in" class="input" placeholder="Hỏi tự nhiên (có dấu hoặc không dấu)..." required />
        <button type="submit" class="btn btn-primary">Gửi</button>
      </form>
    `;
  }

  function renderPortalTab() {
    return `
      <div class="sec-title">Cổng thông tin số (Bản đã duyệt công bố)</div>
      ${appState.announcements
        .map(
          (a) => `
        <div class="card" data-open-ann="${esc(a.id)}" style="cursor:pointer;">
          <div style="display:flex;justify-content:space-between;margin-bottom:5px;">
            <span class="pill ${a.type === 'Cảnh báo lừa đảo' ? 'pill-red' : 'pill-green'}">${esc(a.type)}</span>
            <span class="meta">${esc(a.published_at || '')}</span>
          </div>
          <strong style="font-size:14px;display:block;margin-bottom:4px;">${esc(a.title)}</strong>
          <div class="meta">${esc(a.summary)}</div>
        </div>`
        )
        .join('')}
    `;
  }

  function statusBadge(s) {
    const [lbl, cls] = STATUS_MAP[s] || [s, 'pill-blue'];
    return `<span class="pill ${cls}">● ${esc(lbl)}</span>`;
  }

  function buildDecorativeQR(seedStr) {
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
    return `<svg viewBox="0 0 ${size + 4} ${size + 4}" width="160" height="160" style="display:block;margin:0 auto;">${rects}</svg>`;
  }

  function renderMgrDashboard() {
    const u = appState.user;
    const total = appState.reports.length;
    const waiting = appState.reports.filter((r) => ['pending_assignment', 'pending_acceptance'].includes(r.status)).length;
    const active = appState.reports.filter((r) => r.status === 'in_progress').length;
    const done = appState.reports.filter((r) => ['responded', 'closed'].includes(r.status)).length;
    const priority = appState.reports.filter((r) => !['closed', 'rejected'].includes(r.status)).slice(0, 5);

    return `
      <div class="sec-title">Tổng quan nghiệp vụ · ${u.role === 'unit_admin' ? 'Toàn hệ thống' : 'Địa bàn phụ trách'}</div>
      <div class="kpi-grid">
        <div class="kpi-card"><div class="kpi-num">${total}</div><div class="kpi-lbl">Tổng phản ánh</div></div>
        <div class="kpi-card"><div class="kpi-num" style="color:#94620a;">${waiting}</div><div class="kpi-lbl">Chờ phân công / nhận</div></div>
        <div class="kpi-card"><div class="kpi-num" style="color:#22549c;">${active}</div><div class="kpi-lbl">Đang xử lý</div></div>
        <div class="kpi-card"><div class="kpi-num" style="color:#17694c;">${done}</div><div class="kpi-lbl">Đã phản hồi / đóng</div></div>
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
        <button class="btn btn-primary btn-sm" data-go-tab="mgr_reports" type="button">📝 Xử lý hồ sơ</button>
        <button class="btn btn-outline btn-sm" id="btn-mgr-new-ann" type="button">+ ${u.role === 'unit_admin' ? 'Đăng thông báo' : 'Soạn bản nháp'}</button>
        ${u.role === 'unit_admin' ? `<a class="btn btn-outline btn-sm" style="text-decoration:none;" href="/api/reports/export.csv">⬇ Xuất CSV</a>` : ''}
      </div>

      <div class="sec-title">
        <span>Hồ sơ cần xử lý</span>
        <button class="btn btn-outline btn-sm" data-go-tab="mgr_reports" type="button">Xem tất cả</button>
      </div>
      ${
        priority.length === 0
          ? '<div class="card"><div class="meta">Hiện không có hồ sơ tồn đọng.</div></div>'
          : priority
              .map(
                (r) => `
            <div class="card" data-open-mgr-rep="${esc(r.id)}" style="cursor:pointer;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px;">
                <strong style="font-size:12.5px;color:var(--emerald);">#${esc(r.code)} · ${esc(r.area_name)}</strong>
                ${statusBadge(r.status)}
              </div>
              <strong style="font-size:13.5px;display:block;margin-bottom:4px;">${esc(r.title)}</strong>
              <div class="meta">👤 ${esc(r.sender_display)} · 👮 ${esc(r.assigned_officer_name || 'Chưa phân công')}</div>
            </div>`
              )
              .join('')
      }
    `;
  }

  function renderMgrReports() {
    const filters = [
      ['all', 'Tất cả'],
      ['pending_assignment', 'Chờ phân công'],
      ['pending_acceptance', 'Chờ tiếp nhận'],
      ['in_progress', 'Đang xử lý'],
      ['responded', 'Đã phản hồi'],
      ['closed', 'Đã đóng']
    ];
    const list = appState.repFilter === 'all'
      ? appState.reports
      : appState.reports.filter((r) => r.status === appState.repFilter);

    return `
      <div class="sec-title">
        <span>Hồ sơ phản ánh (${list.length})</span>
        ${appState.user.role === 'unit_admin' ? `<a class="btn btn-outline btn-sm" style="text-decoration:none;" href="/api/reports/export.csv">⬇ CSV</a>` : ''}
      </div>
      <div class="filter-row">
        ${filters
          .map(
            ([k, lbl]) => `<button type="button" class="filter-chip ${appState.repFilter === k ? 'active' : ''}" data-rep-filter="${k}">${lbl}</button>`
          )
          .join('')}
      </div>
      ${
        list.length === 0
          ? '<div class="card"><div class="meta">Không có hồ sơ nào trong mục này.</div></div>'
          : list
              .map(
                (r) => `
            <div class="card" data-open-mgr-rep="${esc(r.id)}" style="cursor:pointer;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px;">
                <strong style="font-size:12.5px;color:var(--emerald);">#${esc(r.code)} · ${esc(r.area_name)}</strong>
                ${statusBadge(r.status)}
              </div>
              <strong style="font-size:13.5px;display:block;margin-bottom:4px;">${esc(r.title)}</strong>
              <div class="meta" style="margin-bottom:4px;">📍 ${esc(r.location)}</div>
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:4px;">
                <span class="meta">👤 ${esc(r.sender_display)} ${r.is_anonymous ? '🔒' : ''}</span>
                <span class="meta">👮 ${esc(r.assigned_officer_name || 'Chưa phân công')}</span>
              </div>
            </div>`
              )
              .join('')
      }
    `;
  }

  async function openMgrReportModal(reportId) {
    try {
      const { report: r } = await api(`/api/reports/${reportId}`);
      const u = appState.user;
      const areaOfficers = appState.overview.officers.filter(
        (o) => !o.area_ids || o.area_ids.includes(r.area_id) || o.id === r.assigned_officer_id
      );
      const officerChoices = areaOfficers.length ? areaOfficers : appState.overview.officers;

      let actionsHtml = '';
      if (u.role === 'unit_admin') {
        if (['pending_assignment', 'pending_acceptance', 'in_progress'].includes(r.status)) {
          const isReassign = Boolean(r.assigned_officer_id);
          actionsHtml = `
            <div class="card" style="background:#f6faf7;margin-top:12px;">
              <strong style="font-size:13px;display:block;margin-bottom:8px;">${isReassign ? 'Chuyển CSKV xử lý (reset về Chờ tiếp nhận)' : 'Phân công CSKV phụ trách'}</strong>
              <div class="field">
                <label>Chọn Cảnh sát khu vực</label>
                <select id="m-officer" class="select">
                  ${officerChoices.map((o) => `<option value="${esc(o.id)}" ${o.id === r.assigned_officer_id ? 'selected' : ''}>${esc(o.full_name)}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label>${isReassign ? 'Lý do chuyển cán bộ (Nội bộ) *' : 'Ghi chú nội bộ / Lý do từ chối'}</label>
                <input id="m-reason" class="input" placeholder="Nhập lý do..." />
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button id="m-btn-assign" class="btn btn-primary btn-sm" type="button">${isReassign ? 'Xác nhận chuyển CSKV' : 'Phân công'}</button>
                ${r.status === 'pending_assignment' ? `<button id="m-btn-reject" class="btn btn-danger btn-sm" type="button">Từ chối</button>` : ''}
              </div>
            </div>`;
        } else if (r.status === 'responded') {
          actionsHtml = `<div style="margin-top:12px;"><button id="m-btn-close" class="btn btn-primary btn-full" type="button">✓ Xác nhận đóng hồ sơ hoàn tất</button></div>`;
        }
      } else if (u.role === 'officer' && r.assigned_officer_id === u.id) {
        if (r.status === 'pending_acceptance') {
          actionsHtml = `<div style="margin-top:12px;"><button id="m-btn-accept" class="btn btn-primary btn-full" type="button">✓ Xác nhận tiếp nhận xử lý</button></div>`;
        } else if (r.status === 'in_progress') {
          actionsHtml = `
            <div class="card" style="background:#f6faf7;margin-top:12px;">
              <strong style="font-size:13px;display:block;margin-bottom:6px;">Gửi kết quả phản hồi cho người dân</strong>
              <textarea id="m-response" class="textarea" rows="3" style="margin-bottom:8px;" placeholder="Nhập nội dung kết quả xử lý..."></textarea>
              <button id="m-btn-respond" class="btn btn-primary btn-full" type="button">Gửi phản hồi</button>
            </div>`;
        }
      }

      openModal(
        `Hồ sơ #${r.code}`,
        `
        <div style="margin-bottom:8px;display:flex;gap:6px;flex-wrap:wrap;">
          ${statusBadge(r.status)}
          <span class="pill pill-green">${esc(r.area_name)}</span>
          ${r.is_anonymous ? '<span class="pill pill-amber">🔒 Ẩn danh</span>' : ''}
        </div>
        <strong style="font-size:14.5px;display:block;margin-bottom:6px;">${esc(r.title)}</strong>
        <div class="meta" style="color:var(--text);line-height:1.55;margin-bottom:10px;">
          <div><strong>Người gửi:</strong> ${esc(r.sender_display)} ${r.citizen_phone ? `(${esc(r.citizen_phone)})` : ''}</div>
          <div><strong>Địa điểm:</strong> ${esc(r.location)}</div>
          <div><strong>Nội dung:</strong> ${esc(r.description)}</div>
          <div><strong>CSKV:</strong> ${esc(r.assigned_officer_name || 'Chưa phân công')}</div>
        </div>
        ${
          r.attachments && r.attachments.length
            ? `<div style="margin-bottom:10px;"><strong style="font-size:12.5px;">Tệp đính kèm:</strong>
                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px;">
                  ${r.attachments
                    .map((a) =>
                      a.mime_type.startsWith('video/')
                        ? `<video src="${esc(a.url)}" controls style="width:100%;max-height:180px;border-radius:8px;"></video>`
                        : `<img src="${esc(a.url)}" alt="${esc(a.file_name)}" style="width:100%;max-width:240px;border-radius:8px;border:1px solid #ddd;" />`
                    )
                    .join('')}
                </div></div>`
            : ''
        }
        ${r.response ? `<div class="card" style="background:var(--emerald-soft);padding:10px;font-size:12.5px;"><strong>Kết quả phản hồi:</strong> ${esc(r.response)}</div>` : ''}
        <strong style="font-size:12.5px;">Lịch sử xử lý (gồm nội bộ):</strong>
        <div style="margin-top:6px;display:flex;flex-direction:column;gap:6px;">
          ${(r.events || []).map((e) => `<div style="padding:7px 9px;border:1px solid #e4eae6;border-radius:8px;font-size:12px;"><div class="meta">${esc(e.created_at)} ${e.is_public ? '' : '· <strong>Nội bộ</strong>'}</div>${esc(e.message)}</div>`).join('')}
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
          closeModal(); toast('Đã phân công / chuyển CSKV thành công.'); await refreshData();
        } catch (err) { toast(err.message); }
      });
      bindAct('m-btn-reject', async () => {
        try {
          await api(`/api/reports/${r.id}/reject`, { method: 'POST', body: JSON.stringify({ reason: document.getElementById('m-reason').value.trim() }) });
          closeModal(); toast('Đã từ chối hồ sơ.'); await refreshData();
        } catch (err) { toast(err.message); }
      });
      bindAct('m-btn-accept', async () => {
        try {
          await api(`/api/reports/${r.id}/accept`, { method: 'POST' });
          closeModal(); toast('Đã xác nhận tiếp nhận (Đang xử lý).'); await refreshData();
        } catch (err) { toast(err.message); }
      });
      bindAct('m-btn-respond', async () => {
        try {
          await api(`/api/reports/${r.id}/respond`, { method: 'POST', body: JSON.stringify({ response: document.getElementById('m-response').value.trim() }) });
          closeModal(); toast('Đã gửi phản hồi cho người dân.'); await refreshData();
        } catch (err) { toast(err.message); }
      });
      bindAct('m-btn-close', async () => {
        try {
          await api(`/api/reports/${r.id}/close`, { method: 'POST' });
          closeModal(); toast('Đã đóng hồ sơ hoàn tất.'); await refreshData();
        } catch (err) { toast(err.message); }
      });
    } catch (err) {
      toast(err.message);
    }
  }

  function openCreateAnnModal() {
    const isAdmin = appState.user.role === 'unit_admin';
    openModal(
      isAdmin ? 'Đăng thông báo mới' : 'Soạn bản nháp thông báo',
      `<form id="f-ann">
        <div class="field"><label>Loại</label><select id="fn-type" class="select"><option>Cảnh báo lừa đảo</option><option>Văn bản</option><option>Thông báo</option><option>Tin tức</option></select></div>
        <div class="field"><label>Tiêu đề *</label><input id="fn-title" class="input" required /></div>
        <div class="field"><label>Nội dung *</label><textarea id="fn-content" class="textarea" rows="4" required></textarea></div>
        <button type="submit" class="btn btn-primary btn-full">${isAdmin ? 'Công bố ngay' : 'Lưu bản nháp'}</button>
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
        closeModal(); toast('Đã lưu bài viết.'); await refreshData();
      } catch (err) { toast(err.message); }
    });
  }

  function renderMgrAnnouncements() {
    const u = appState.user;
    return `
      <div class="sec-title">
        <span>Cổng thông tin số (${appState.announcements.length})</span>
        <button class="btn btn-primary btn-sm" id="btn-mgr-new-ann" type="button">+ ${u.role === 'unit_admin' ? 'Đăng bài' : 'Bản nháp'}</button>
      </div>
      ${appState.announcements
        .map(
          (a) => `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:5px;">
            <span class="pill ${a.type === 'Cảnh báo lừa đảo' ? 'pill-red' : 'pill-green'}">${esc(a.type)}</span>
            ${a.status === 'published' ? '<span class="pill pill-green">Đã công bố</span>' : '<span class="pill pill-amber">Bản nháp</span>'}
          </div>
          <strong style="font-size:13.5px;display:block;margin-bottom:4px;">${esc(a.title)}</strong>
          <div class="meta" style="margin-bottom:6px;">${esc(a.summary)}</div>
          <div class="meta" style="margin-bottom:8px;">Tác giả: ${esc(a.author_name)}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-outline btn-sm" data-open-ann="${esc(a.id)}" type="button">Xem</button>
            ${u.role === 'unit_admin' && a.status === 'draft' ? `<button class="btn btn-primary btn-sm" data-pub-ann="${esc(a.id)}" type="button">Duyệt đăng</button>` : ''}
            ${u.role === 'unit_admin' || (a.author_id === u.id && a.status === 'draft') ? `<button class="btn btn-danger btn-sm" data-del-ann="${esc(a.id)}" type="button">Xóa</button>` : ''}
          </div>
        </div>`
        )
        .join('')}
    `;
  }

  function renderMgrAreas() {
    const u = appState.user;
    const isAdmin = u.role === 'unit_admin';
    const tabs = [
      ['areas', '👮 CSKV & Tổ'],
      ['reception', '📅 Tiếp dân']
    ];
    if (isAdmin) {
      tabs.push(['users', '🔑 Tài khoản'], ['audit', '🛡️ Audit Log'], ['qr', '📱 Mã QR']);
    } else if (!['areas', 'reception'].includes(appState.mgrAreaTab)) {
      appState.mgrAreaTab = 'areas';
    }

    let bodyHtml = '';
    if (appState.mgrAreaTab === 'areas') {
      bodyHtml = `
        <div class="sec-title">
          <span>CSKV & Địa bàn</span>
          ${isAdmin ? `<button class="btn btn-primary btn-sm" id="btn-mgr-area-assign" type="button">+ Gắn CSKV</button>` : ''}
        </div>
        ${appState.overview.areas
          .map((ar) => {
            const offs = appState.overview.officers.filter((o) => (o.area_ids || []).includes(ar.id));
            return `
              <div class="card">
                <strong style="font-size:13.5px;">${esc(ar.name)}</strong>
                <div class="meta" style="margin:3px 0 6px;">${esc(ar.streets || '')}</div>
                ${offs.length ? offs.map((o) => `<div style="font-size:12.5px;">👮 <strong>${esc(o.full_name)}</strong> · ${esc(o.phone)}</div>`).join('') : '<div class="meta">Chưa gắn CSKV</div>'}
              </div>`;
          })
          .join('')}
      `;
    } else if (appState.mgrAreaTab === 'reception') {
      bodyHtml = `
        <div class="sec-title">
          <span>Lịch tiếp dân</span>
          ${isAdmin ? `<button class="btn btn-primary btn-sm" id="btn-mgr-add-rec" type="button">+ Thêm lịch</button>` : ''}
        </div>
        ${appState.overview.reception_schedule
          .map(
            (s) => `
          <div class="card">
            <strong style="font-size:13px;color:var(--emerald);">${esc(s.date)} · ${esc(s.time)}</strong>
            <div style="font-size:13px;font-weight:600;margin:4px 0 2px;">${esc(s.officer)}</div>
            <div class="meta">${esc(s.room)} · ${esc(s.topic)}</div>
          </div>`
          )
          .join('')}
      `;
    } else if (appState.mgrAreaTab === 'users' && isAdmin) {
      bodyHtml = `
        <div class="sec-title">
          <span>Tài khoản đơn vị (${appState.users.length})</span>
          <button class="btn btn-primary btn-sm" id="btn-mgr-create-user" type="button">+ Tạo mới</button>
        </div>
        ${appState.users
          .map(
            (us) => `
          <div class="card">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
              <strong>${esc(us.full_name)}</strong>
              ${us.active ? '<span class="pill pill-green">Hoạt động</span>' : '<span class="pill pill-red">Đã khóa</span>'}
            </div>
            <div class="meta" style="margin-bottom:8px;"><code>${esc(us.username)}</code> · ${esc(roleLabel(us.role))} · ${esc(us.phone || '')}</div>
            <button class="btn ${us.active ? 'btn-danger' : 'btn-primary'} btn-sm" data-toggle-user="${esc(us.id)}" data-next="${us.active ? 'false' : 'true'}" type="button">
              ${us.active ? 'Khóa tài khoản' : 'Mở khóa'}
            </button>
          </div>`
          )
          .join('')}
      `;
    } else if (appState.mgrAreaTab === 'audit' && isAdmin) {
      bodyHtml = `
        <div class="sec-title">Nhật ký kiểm toán (${appState.auditLogs.length})</div>
        ${appState.auditLogs
          .slice(0, 40)
          .map(
            (l) => `
          <div class="audit-item">
            <div style="display:flex;justify-content:space-between;gap:6px;margin-bottom:3px;">
              <strong>${esc(l.action)}</strong>
              <span class="pill ${l.result === 'ALLOW' ? 'pill-green' : 'pill-red'}">${esc(l.result)}</span>
            </div>
            <div class="meta">${esc(l.actor_role || 'guest')} (${esc(l.actor_id || '-')}) · ${esc(l.resource_type)}:${esc(l.resource_id || '-')}</div>
            <div class="meta">${esc(l.created_at)}</div>
          </div>`
          )
          .join('')}
      `;
    } else if (appState.mgrAreaTab === 'qr' && isAdmin) {
      const appUrl = window.location.origin;
      bodyHtml = `
        <div class="card" style="text-align:center;">
          <strong style="font-size:14.5px;display:block;margin-bottom:6px;">Mã QR truy cập App Công an số</strong>
          <div class="meta" style="margin-bottom:10px;">Quét để mở ngay ứng dụng hợp nhất cho Người dân &amp; Cán bộ</div>
          ${buildDecorativeQR(appUrl)}
          <div class="meta" style="margin-top:10px;word-break:break-all;"><code>${esc(appUrl)}</code></div>
        </div>
      `;
    }

    return `
      <div class="filter-row">
        ${tabs.map(([k, lbl]) => `<button type="button" class="filter-chip ${appState.mgrAreaTab === k ? 'active' : ''}" data-mgr-area-tab="${k}">${lbl}</button>`).join('')}
      </div>
      ${bodyHtml}
    `;
  }

  function renderProfileTab() {
    const u = appState.user;
    return `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
          <strong>${u ? esc(u.full_name) : 'Khách vãng lai'}</strong>
          <span class="pill ${isManager() ? 'pill-amber' : 'pill-green'}">${esc(roleLabel(u ? u.role : 'guest'))}</span>
        </div>
        <div class="meta" style="margin:4px 0 12px;">${u ? `Tài khoản: ${esc(u.username)} · SĐT: ${esc(u.phone || 'Chưa cập nhật')}${u.locality ? ` · Địa bàn: ${esc(u.locality)}` : ''}` : 'Mọi công dân trên toàn quốc đều có thể đăng ký tài khoản hoặc đăng nhập để gửi phản ánh.'}</div>
        ${
          u
            ? `<button id="btn-chpw-prof" class="btn btn-primary btn-full" style="margin-bottom:8px;" type="button">🔑 Đổi mật khẩu</button>
               <button id="btn-switch-acc" class="btn btn-outline btn-full" style="margin-bottom:8px;" type="button">⇄ Chuyển tài khoản khác</button>
               <button id="btn-logout-prof" class="btn btn-outline btn-full" type="button">Đăng xuất</button>`
            : `<button id="btn-login-prof" class="btn btn-primary btn-full" style="margin-bottom:8px;" type="button">Đăng nhập ngay</button>
               <button id="btn-reg-prof" class="btn btn-outline btn-full" type="button">✨ Đăng ký tài khoản Người dân mới</button>`
        }
      </div>
      ${
        isManager()
          ? `<div class="card">
              <strong style="font-size:13.5px;">Giao diện bảng rộng cho máy tính</strong>
              <p class="meta">Bạn đang thao tác đầy đủ chức năng quản lý trên App. Nếu dùng màn hình lớn, bạn vẫn có thể mở thêm bản máy tính.</p>
              <a class="btn btn-outline btn-full" style="text-decoration:none;" href="/admin">🖥️ Mở bản máy tính (/admin) →</a>
            </div>`
          : `<div class="card">
              <strong style="font-size:13.5px;">Bạn là Cán bộ CSKV / Quản trị?</strong>
              <p class="meta">Đăng nhập bằng tài khoản cán bộ (<code>minh</code>, <code>huong</code>, <code>admin</code>) ngay tại đây — ứng dụng sẽ tự động mở các tab điều hành &amp; xử lý hồ sơ.</p>
              <button id="btn-login-mgr" class="btn btn-gold btn-full" type="button">🛡️ Đăng nhập Cán bộ / Quản trị</button>
            </div>`
      }
    `;
  }

  function render() {
    const main = document.getElementById('app-main');
    document.querySelectorAll('.bnav-item').forEach((b) => b.classList.toggle('active', b.dataset.tab === appState.tab));

    if (appState.subView) main.innerHTML = renderSubView();
    else if (appState.tab === 'home') main.innerHTML = renderHome();
    else if (appState.tab === 'reports') main.innerHTML = renderReportsTab();
    else if (appState.tab === 'chat') main.innerHTML = renderChatTab();
    else if (appState.tab === 'portal') main.innerHTML = renderPortalTab();
    else if (appState.tab === 'mgr_dashboard') main.innerHTML = renderMgrDashboard();
    else if (appState.tab === 'mgr_reports') main.innerHTML = renderMgrReports();
    else if (appState.tab === 'mgr_announcements') main.innerHTML = renderMgrAnnouncements();
    else if (appState.tab === 'mgr_areas') main.innerHTML = renderMgrAreas();
    else if (appState.tab === 'profile') main.innerHTML = renderProfileTab();

    bindEvents();
  }

  function bindEvents() {
    document.querySelectorAll('[data-open-sub]').forEach((b) => {
      b.addEventListener('click', () => {
        if (b.dataset.openSub === 'report-new') return openNewReportModal();
        appState.subView = b.dataset.openSub;
        render();
      });
    });
    document.querySelectorAll('[data-go-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        appState.subView = null;
        appState.tab = b.dataset.goTab;
        render();
      });
    });
    const backBtn = document.getElementById('btn-sub-back');
    if (backBtn) backBtn.addEventListener('click', () => { appState.subView = null; render(); });

    const btnNewRep = document.getElementById('btn-new-rep');
    if (btnNewRep) btnNewRep.addEventListener('click', () => openNewReportModal());

    const btnPromptLogin = document.getElementById('btn-prompt-login') || document.getElementById('btn-login-prof');
    if (btnPromptLogin) btnPromptLogin.addEventListener('click', () => openLoginModal('login'));

    const btnRegProf = document.getElementById('btn-reg-prof');
    if (btnRegProf) btnRegProf.addEventListener('click', () => openLoginModal('register'));

    const btnLoginMgr = document.getElementById('btn-login-mgr');
    if (btnLoginMgr) btnLoginMgr.addEventListener('click', () => openLoginModal('login'));

    const btnSwitchAcc = document.getElementById('btn-switch-acc');
    if (btnSwitchAcc) btnSwitchAcc.addEventListener('click', () => openLoginModal('login'));

    document.querySelectorAll('[data-open-mgr-rep]').forEach((el) => {
      el.addEventListener('click', () => openMgrReportModal(el.dataset.openMgrRep));
    });
    document.querySelectorAll('[data-rep-filter]').forEach((b) => {
      b.addEventListener('click', () => {
        appState.repFilter = b.dataset.repFilter;
        render();
      });
    });
    document.querySelectorAll('[data-mgr-area-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        appState.mgrAreaTab = b.dataset.mgrAreaTab;
        render();
      });
    });

    const btnMgrNewAnn = document.getElementById('btn-mgr-new-ann');
    if (btnMgrNewAnn) btnMgrNewAnn.addEventListener('click', openCreateAnnModal);

    document.querySelectorAll('[data-pub-ann]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/api/announcements/${b.dataset.pubAnn}/publish`, { method: 'POST' });
          toast('Đã duyệt và công bố lên Cổng thông tin số.');
          await refreshData();
        } catch (err) { toast(err.message); }
      });
    });
    document.querySelectorAll('[data-del-ann]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/api/announcements/${b.dataset.delAnn}`, { method: 'DELETE' });
          toast('Đã xóa bài viết.');
          await refreshData();
        } catch (err) { toast(err.message); }
      });
    });

    const btnAreaAssign = document.getElementById('btn-mgr-area-assign');
    if (btnAreaAssign) {
      btnAreaAssign.addEventListener('click', () => {
        openModal(
          'Gắn CSKV phụ trách địa bàn',
          `<form id="f-area">
            <div class="field"><label>Tổ dân phố</label><select id="fa-area" class="select">${appState.overview.areas.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></div>
            <div class="field"><label>Cảnh sát khu vực</label><select id="fa-off" class="select">${appState.overview.officers.map((o) => `<option value="${esc(o.id)}">${esc(o.full_name)}</option>`).join('')}</select></div>
            <button type="submit" class="btn btn-primary btn-full">Lưu phân công</button>
          </form>`
        );
        document.getElementById('f-area').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api(`/api/areas/${document.getElementById('fa-area').value}/assign-officer`, {
              method: 'POST',
              body: JSON.stringify({ officer_id: document.getElementById('fa-off').value })
            });
            closeModal(); toast('Đã gắn CSKV vào khu vực.'); await refreshData();
          } catch (err) { toast(err.message); }
        });
      });
    }

    const btnAddRec = document.getElementById('btn-mgr-add-rec');
    if (btnAddRec) {
      btnAddRec.addEventListener('click', () => {
        openModal(
          'Gắn cán bộ tiếp dân',
          `<form id="f-rec">
            <div class="field"><label>Ngày tiếp dân *</label><input id="fr-date" class="input" placeholder="Thứ Sáu, 18/12/2026" required /></div>
            <div class="field"><label>Khung giờ *</label><input id="fr-time" class="input" value="08:00 – 11:30" required /></div>
            <div class="field"><label>Cán bộ tiếp dân *</label><input id="fr-off" class="input" placeholder="Thiếu tá Bùi Thị Mai Lan" required /></div>
            <div class="field"><label>Nội dung *</label><input id="fr-topic" class="input" placeholder="Tiếp công dân định kỳ..." required /></div>
            <button type="submit" class="btn btn-primary btn-full">Thêm lịch tiếp dân</button>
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
            closeModal(); toast('Đã gắn cán bộ vào lịch tiếp dân.'); await refreshData();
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
          await refreshData();
        } catch (err) { toast(err.message); }
      });
    });

    const btnCreateUser = document.getElementById('btn-mgr-create-user');
    if (btnCreateUser) {
      btnCreateUser.addEventListener('click', () => {
        openModal(
          'Tạo tài khoản mới',
          `<form id="f-new-user">
            <div class="field"><label>Tên đăng nhập *</label><input id="nu-user" class="input" required placeholder="ví dụ: canbo2" /></div>
            <div class="field"><label>Họ và tên *</label><input id="nu-name" class="input" required placeholder="Trung úy Nguyễn Văn A" /></div>
            <div class="field"><label>Vai trò *</label><select id="nu-role" class="select"><option value="officer">Cán bộ xử lý (CSKV)</option><option value="citizen">Người dân</option><option value="unit_admin">Quản trị đơn vị</option></select></div>
            <div class="field"><label>Số điện thoại</label><input id="nu-phone" class="input" placeholder="0913 xxx xxx" /></div>
            <div class="field"><label>Mật khẩu khởi tạo (>= 6 ký tự) *</label><input id="nu-pass" type="password" class="input" value="123456" required minlength="6" /></div>
            <button type="submit" class="btn btn-primary btn-full">Tạo tài khoản</button>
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
            closeModal(); toast('Đã tạo tài khoản mới thành công.'); await refreshData();
          } catch (err) { toast(err.message); }
        });
      });
    }

    const btnLogoutProf = document.getElementById('btn-logout-prof');
    if (btnLogoutProf) btnLogoutProf.addEventListener('click', async () => { await api('/api/auth/logout', { method: 'POST' }); toast('Đã đăng xuất'); await refreshData(); });

    const btnChpwProf = document.getElementById('btn-chpw-prof');
    if (btnChpwProf) {
      btnChpwProf.addEventListener('click', () => {
        openModal(
          'Đổi mật khẩu tài khoản',
          `<form id="app-chpw-form">
            <div class="field"><label>Mật khẩu hiện tại *</label><input id="acp-old" type="password" class="input" required /></div>
            <div class="field"><label>Mật khẩu mới (>= 6 ký tự) *</label><input id="acp-new" type="password" class="input" required minlength="6" /></div>
            <button type="submit" class="btn btn-primary btn-full">Lưu mật khẩu mới</button>
          </form>`
        );
        document.getElementById('app-chpw-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          try {
            await api('/api/auth/change-password', {
              method: 'POST',
              body: JSON.stringify({
                old_password: document.getElementById('acp-old').value,
                new_password: document.getElementById('acp-new').value
              })
            });
            closeModal();
            toast('Đổi mật khẩu thành công!');
          } catch (err) {
            toast(err.message);
          }
        });
      });
    }

    document.querySelectorAll('[data-open-rep]').forEach((el) => {
      el.addEventListener('click', () => openReportDetail(el.dataset.openRep));
    });

    document.querySelectorAll('[data-open-ann]').forEach((el) => {
      el.addEventListener('click', () => {
        const a = appState.announcements.find((x) => x.id === el.dataset.openAnn);
        if (a) openModal(a.title, `<div class="meta" style="margin-bottom:8px;">${esc(a.type)} · ${esc(a.published_at || '')}</div><p style="font-size:13.5px;line-height:1.55;">${esc(a.content)}</p>`);
      });
    });

    const wq = document.getElementById('wanted-q');
    if (wq) {
      wq.addEventListener('input', (e) => {
        document.getElementById('wanted-list').innerHTML = renderWantedCards(e.target.value);
        bindWantedTips();
      });
    }
    bindWantedTips();

    const chatForm = document.getElementById('app-chat-form');
    const ask = async (q) => {
      if (!q.trim()) return;
      const historyPayload = appState.chat.slice(-8);
      appState.chat.push({ sender: 'user', text: q.trim() });
      render();
      const mainEl = document.getElementById('app-main');
      if (mainEl) mainEl.scrollTop = mainEl.scrollHeight;
      try {
        const res = await api('/api/chatbot', {
          method: 'POST',
          body: JSON.stringify({ question: q.trim(), history: historyPayload })
        });
        appState.chat.push({ sender: 'bot', text: res.reply });
        if (Array.isArray(res.suggestions) && res.suggestions.length) {
          appState.chatSuggestions = res.suggestions;
        }
      } catch (err) {
        appState.chat.push({ sender: 'bot', text: 'Xin lỗi, tạm thời chưa kết nối được tới máy chủ Trợ lý ảo.' });
      }
      render();
      const mainEl2 = document.getElementById('app-main');
      if (mainEl2) mainEl2.scrollTop = mainEl2.scrollHeight;
    };
    if (chatForm) {
      chatForm.addEventListener('submit', (e) => {
        e.preventDefault();
        ask(document.getElementById('app-chat-in').value);
      });
    }
    document.querySelectorAll('[data-quick-q]').forEach((b) => b.addEventListener('click', () => ask(b.dataset.quickQ)));
  }

  function bindWantedTips() {
    document.querySelectorAll('[data-tip-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = appState.overview.wanted_missing.find((x) => x.id === btn.dataset.tipId);
        if (!w) return;
        openNewReportModal({
          title: `Báo tin ${w.type}: ${w.name} (${w.id})`,
          desc: `Thông tin phát hiện liên quan đến ${w.name}: `,
          anon: true
        });
      });
    });
  }

  document.getElementById('btn-auth-action').addEventListener('click', () => {
    openLoginModal();
  });

  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('app-modal').addEventListener('click', (e) => {
    if (e.target.id === 'app-modal') closeModal();
  });

  refreshData();
})();
