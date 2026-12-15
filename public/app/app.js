(function () {
  'use strict';

  const appState = {
    tab: 'home',
    subView: null,
    user: null,
    overview: null,
    announcements: [],
    reports: [],
    chat: [
      { sender: 'bot', text: 'Xin chào! Tôi là Trợ lý ảo Công an Phường Hòa Bình. Bạn cứ hỏi tự nhiên như: nhà ở đường nào thì ai là CSKV, làm tạm trú mất bao lâu, hàng xóm mở loa ồn xử lý sao, hoặc kiểm tra tiến độ phản ánh của bạn nhé!' }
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

  async function refreshData() {
    const [meRes, ovRes, annRes] = await Promise.all([
      api('/api/auth/me').catch(() => ({ user: null })),
      api('/api/public/overview'),
      api('/api/announcements')
    ]);
    appState.user = meRes.user;
    appState.overview = ovRes;
    appState.announcements = annRes.announcements || [];
    if (appState.user && appState.user.role === 'citizen') {
      const repRes = await api('/api/reports').catch(() => ({ reports: [] }));
      appState.reports = repRes.reports || [];
    } else {
      appState.reports = [];
    }
    updateHeader();
    render();
  }

  function updateHeader() {
    const u = appState.user;
    document.getElementById('app-greet').textContent = u ? `Xin chào, ${u.full_name}` : 'Chế độ Khách (Chưa đăng nhập)';
    document.getElementById('btn-auth-action').textContent = u ? 'Đăng xuất' : 'Đăng nhập';
  }

  function openLoginModal() {
    openModal(
      'Đăng nhập App Người dân',
      `
      <form id="login-form">
        <div class="field">
          <label>Tên đăng nhập</label>
          <input id="lg-user" class="input" value="lan" required />
        </div>
        <div class="field">
          <label>Mật khẩu</label>
          <input id="lg-pass" type="password" class="input" value="123456" required />
        </div>
        <div class="meta" style="margin-bottom:12px;">Thử nhanh: <code>lan</code> (Chị Lan) hoặc <code>nam</code> (Anh Nam) · Mật khẩu: <code>123456</code></div>
        <button type="submit" class="btn btn-primary btn-full">Đăng nhập</button>
      </form>
      `
    );
    document.getElementById('login-form').addEventListener('submit', async (e) => {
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

  function openNewReportModal(prefill = {}) {
    if (!appState.user || appState.user.role !== 'citizen') {
      toast('Vui lòng đăng nhập tài khoản Người dân để gửi phản ánh.');
      openLoginModal();
      return;
    }
    const areas = (appState.overview && appState.overview.areas) || [];
    openModal(
      'Gửi phản ánh, góp ý mới',
      `
      <form id="rep-form">
        <div class="field">
          <label>Tiêu đề *</label>
          <input id="rf-title" class="input" required value="${esc(prefill.title || '')}" placeholder="Ví dụ: Đỗ xe cản lối đi..." />
        </div>
        <div class="field">
          <label>Tổ dân phố *</label>
          <select id="rf-area" class="select">
            ${areas.map((a) => `<option value="${esc(a.id)}" ${a.id === (appState.user.area_id || 'to-3') ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Địa điểm cụ thể</label>
          <input id="rf-loc" class="input" placeholder="Ngõ, số nhà, khu vực..." />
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
            area_id: document.getElementById('rf-area').value,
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

  function renderProfileTab() {
    const u = appState.user;
    return `
      <div class="card">
        <strong>${u ? esc(u.full_name) : 'Khách vãng lai'}</strong>
        <div class="meta" style="margin:4px 0 12px;">${u ? `Tài khoản: ${esc(u.username)} · Vai trò: ${esc(u.role)} · SĐT: ${esc(u.phone)}` : 'Đăng nhập để gửi phản ánh và theo dõi hồ sơ cá nhân.'}</div>
        ${
          u
            ? `<button id="btn-chpw-prof" class="btn btn-primary btn-full" style="margin-bottom:8px;" type="button">🔑 Đổi mật khẩu</button>
               <button id="btn-logout-prof" class="btn btn-outline btn-full" type="button">Đăng xuất</button>`
            : `<button id="btn-login-prof" class="btn btn-primary btn-full" type="button">Đăng nhập ngay</button>`
        }
      </div>
      <div class="card">
        <strong style="font-size:13.5px;">Chuyển sang Web Quản lý Cán bộ</strong>
        <p class="meta">Dành cho Cảnh sát khu vực và Quản trị đơn vị xử lý phản ánh, duyệt tin và xem Audit Log.</p>
        <a class="btn btn-outline btn-full" style="text-decoration:none;" href="/admin">Mở Web Quản lý (/admin) →</a>
      </div>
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
    if (btnPromptLogin) btnPromptLogin.addEventListener('click', openLoginModal);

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

  document.querySelectorAll('.bnav-item').forEach((b) => {
    b.addEventListener('click', () => {
      appState.subView = null;
      appState.tab = b.dataset.tab;
      render();
    });
  });

  document.getElementById('btn-auth-action').addEventListener('click', async () => {
    if (appState.user) {
      await api('/api/auth/logout', { method: 'POST' });
      toast('Đã đăng xuất');
      await refreshData();
    } else {
      openLoginModal();
    }
  });

  document.getElementById('modal-close').addEventListener('click', closeModal);
  document.getElementById('app-modal').addEventListener('click', (e) => {
    if (e.target.id === 'app-modal') closeModal();
  });

  refreshData();
})();
