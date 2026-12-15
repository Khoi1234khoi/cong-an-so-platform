const https = require('https');
const { canViewReport } = require('./authz');

// Normalize Vietnamese text for accent-insensitive & typo-tolerant matching
function stripAccents(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s/-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_WORDS = new Set([
  'co', 'khong', 'la', 'gi', 'nao', 'cho', 'xin', 'hoi', 've', 'cua', 'toi', 'minh', 'em', 'anh', 'chi',
  'thong', 'tin', 'duoc', 'bi', 'o', 'tai', 'va', 'hay', 'thi', 'vay', 'nha', 'nguoi', 'mot', 'cac'
]);

function tokenize(str) {
  return stripAccents(str).split(' ').filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

// Compute overlap / BM25-like relevance score between query and document text
function scoreText(queryNorm, queryTokens, docText) {
  const docNorm = stripAccents(docText);
  if (!docNorm) return 0;
  let score = 0;
  if (queryNorm.length >= 4 && docNorm.includes(queryNorm)) score += 8;
  const docTokens = new Set(docNorm.split(' '));
  for (const t of queryTokens) {
    if (docTokens.has(t)) score += 2.2;
    else if (t.length >= 3 && docNorm.includes(t)) score += 1.0;
  }
  return score;
}

function detectArea(db, qNorm) {
  // Direct "to 1" .. "to 6" / "khu 3"
  const numMatch = qNorm.match(/\b(?:to|khu|to dan pho|tdp)\s*(?:so\s*)?([1-6])\b/);
  if (numMatch) {
    return db.areas.find((a) => a.id === `to-${numMatch[1]}`) || null;
  }
  // Street / landmark lookup
  let best = null;
  let bestScore = 0;
  for (const a of db.areas) {
    const streets = stripAccents(a.streets).split(/[,–-]/).map((s) => s.trim()).filter((s) => s.length >= 4);
    for (const st of streets) {
      if (qNorm.includes(st)) return a;
    }
    const sc = scoreText(qNorm, tokenize(qNorm), `${a.name} ${a.streets}`);
    if (sc > bestScore && sc >= 3.2) {
      bestScore = sc;
      best = a;
    }
  }
  return best;
}

function detectProcedure(db, qNorm) {
  const aliases = [
    { id: 'tthc-1', keys: ['tam tru', 'thue tro', 'o tro', 'nha tro'] },
    { id: 'tthc-2', keys: ['thuong tru', 'nhap khau', 'chuyen khau', 'ho khau'] },
    { id: 'tthc-3', keys: ['ct07', 'xac nhan cu tru', 'giay cu tru', 'xac nhan noi o'] },
    { id: 'tthc-4', keys: ['can cuoc', 'cccd', 'cmt', 'chung minh', 'cap doi the', 'lam lai the'] },
    { id: 'tthc-5', keys: ['vneid', 'dinh danh dien tu', 'muc 2', 'muc do 2'] }
  ];
  for (const al of aliases) {
    if (al.keys.some((k) => qNorm.includes(k))) {
      return db.procedures.find((p) => p.id === al.id) || null;
    }
  }
  let best = null;
  let bestScore = 0;
  for (const p of db.procedures) {
    const sc = scoreText(qNorm, tokenize(qNorm), `${p.title} ${p.category} ${p.code}`);
    if (sc > bestScore && sc >= 3.5) {
      bestScore = sc;
      best = p;
    }
  }
  return best;
}

function detectAspect(qNorm) {
  return {
    fee: /\b(phi|le phi|tien|bao nhieu tien|mat tien|mien phi|gia)\b/.test(qNorm),
    duration: /\b(bao lau|may ngay|thoi han|thoi gian|nhanh khong|khi nao xong)\b/.test(qNorm),
    docs: /\b(giay to|ho so|can gi|mang gi|thu tuc|chuan bi)\b/.test(qNorm),
    online: /\b(online|truc tuyen|mang|app|vneid|cong dich vu cong|o nha)\b/.test(qNorm),
    phone: /\b(sdt|so dien thoai|goi|lien he|so may|hotline)\b/.test(qNorm),
    shift: /\b(lich truc|gio truc|khi nao truc|may gio|tiep dan)\b/.test(qNorm)
  };
}

function getOfficersForArea(db, areaId) {
  return db.officer_areas
    .filter((oa) => oa.area_id === areaId)
    .map((oa) => db.users.find((u) => u.id === oa.officer_id && u.active))
    .filter(Boolean);
}

// Reconstruct recent conversational context from history
function extractContext(db, history) {
  const ctx = { lastArea: null, lastProcedure: null, lastTopic: null };
  if (!Array.isArray(history)) return ctx;
  const recent = history.slice(-6);
  for (const msg of recent) {
    const norm = stripAccents(msg.text || '');
    const area = detectArea(db, norm);
    if (area) ctx.lastArea = area;
    const proc = detectProcedure(db, norm);
    if (proc) ctx.lastProcedure = proc;
  }
  return ctx;
}

function formatStatusVN(status) {
  const map = {
    pending_assignment: 'Chờ phân công',
    pending_acceptance: 'Chờ CSKV tiếp nhận',
    in_progress: 'Đang xác minh / xử lý',
    responded: 'Đã có kết quả phản hồi',
    closed: 'Đã đóng hồ sơ',
    rejected: 'Đã từ chối tiếp nhận'
  };
  return map[status] || status;
}

// Optional real LLM call if GEMINI_API_KEY is configured in environment
function callGeminiIfConfigured(db, user, question, history) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return Promise.resolve(null);

  const knowledgeSummary = {
    unit: db.unit,
    areas_and_cskv: db.areas.map((a) => ({
      area: a.name,
      streets: a.streets,
      officers: getOfficersForArea(db, a.id).map((o) => `${o.full_name} (${o.phone}, trực: ${o.shift})`)
    })),
    procedures: db.procedures.map((p) => ({ title: p.title, duration: p.duration, fee: p.fee, level: p.level, docs: p.docs })),
    leaders: db.leaders,
    reception_schedule: db.reception_schedule,
    published_announcements: db.announcements.filter((a) => a.status === 'published').map((a) => ({ type: a.type, title: a.title, summary: a.summary })),
    wanted_missing: db.wanted_missing.map((w) => ({ type: w.type, name: w.name, birth_year: w.birth_year, traits: w.traits, contact: w.contact }))
  };

  const systemPrompt =
    `Bạn là Trợ lý ảo thân thiện, tự nhiên của Công an ${db.unit.name}. ` +
    `Hãy đọc hiểu ý định thực sự của người dân và trả lời ngắn gọn, rõ ràng, tự nhiên, KHÔNG rập khuôn, chỉ dựa trên dữ liệu thực tế sau (không bịa số điện thoại hay thông tin): ` +
    JSON.stringify(knowledgeSummary);

  const contents = [];
  for (const h of (history || []).slice(-6)) {
    contents.push({ role: h.sender === 'user' ? 'user' : 'model', parts: [{ text: String(h.text || '') }] });
  }
  contents.push({ role: 'user', parts: [{ text: question }] });

  const payload = JSON.stringify({
    system_instruction: { parts: [{ text: systemPrompt }] },
    contents
  });

  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: 'generativelanguage.googleapis.com',
        path: `/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
        timeout: 6000
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
            resolve(text ? { reply: text.trim(), mode: 'llm', suggestions: [] } : null);
          } catch (_) {
            resolve(null);
          }
        });
      }
    );
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.write(payload);
    req.end();
  });
}

// Built-in smart Vietnamese NLU + Live DB Retrieval + Multi-turn Context
function localSmartAnswer(db, user, question, history) {
  const qNorm = stripAccents(question);
  const qTokens = tokenize(question);
  const aspect = detectAspect(qNorm);
  const ctx = extractContext(db, history);

  // 0. Greeting / thanks
  if (/^(xin chao|chao|hello|hi|alo|chao ban|chao ad)\b/.test(qNorm) && qTokens.length <= 4) {
    const greetName = user ? `, ${user.full_name}` : '';
    return {
      reply: `Chào bạn${greetName}! Bạn đang cần hỗ trợ về vấn đề gì tại ${db.unit.name}? Bạn cứ hỏi tự nhiên như: nhà ở đường nào thì ai là CSKV, làm tạm trú mất bao lâu, kiểm tra tiến độ phản ánh của mình, hay xử lý khi nghi ngờ lừa đảo nhé.`,
      suggestions: ['Nhà ở phố Trần Phú ai là CSKV?', 'Làm tạm trú mất bao lâu và bao nhiêu tiền?', 'Kiểm tra phản ánh của tôi']
    };
  }
  if (/^(cam on|thanks|thank you|ok|duoc roi)\b/.test(qNorm) && qTokens.length <= 5) {
    return {
      reply: `Rất vui được hỗ trợ bạn! Nếu cần thêm thông tin gì về an ninh trật tự hoặc thủ tục tại ${db.unit.name}, bạn cứ nhắn lại bất cứ lúc nào nhé.`,
      suggestions: ['Lịch tiếp dân tuần này', 'Cảnh báo lừa đảo mới nhất']
    };
  }

  // 1. Emergency / Danger / Crime in progress
  if (/\b(danh nhau|chem nhau|cuop|chay nha|chay no|nguy hiem|cap cuu|dot nhap|an trom|trom cap dang)\b/.test(qNorm)) {
    return {
      reply: `Nếu sự việc đang diễn ra và có nguy cơ ảnh hưởng đến tính mạng, tài sản ngay lúc này, bạn hãy:\n1. Gọi khẩn cấp 113 (hoặc 114 nếu cháy nổ) ngay lập tức.\n2. Gọi trực ban Công an ${db.unit.name}: ${db.unit.hotline} để tổ tuần tra xuống hiện trường ngay.\n\nNếu sự việc đã qua và bạn muốn trình báo kèm ảnh/video (có thể ẩn danh), hãy dùng mục "Phản ánh, góp ý".`,
      suggestions: ['Gửi phản ánh ẩn danh như thế nào?', 'Số điện thoại trực ban phường']
    };
  }

  // 2. Real-life Scam / Suspicious Call situation
  if (/\b(lua dao|otp|gia danh|chuyen tien|link la|apk|khoa sim|dong bo vneid|cong tac vien|chot don|bi lua)\b/.test(qNorm)) {
    const scamPost = db.announcements.find((a) => a.status === 'published' && a.type === 'Cảnh báo lừa đảo');
    return {
      reply: `Cảnh giác cao độ nhé! Đây là dấu hiệu rất điển hình của thủ đoạn lừa đảo mạo danh:\n• Công an ${db.unit.name} KHÔNG BAO GIỜ yêu cầu cài ứng dụng qua file .apk/link lạ, đọc mã OTP hay chuyển tiền qua điện thoại.\n• Bạn tuyệt đối không làm theo và hãy cúp máy ngay.\n• Nếu lỡ cung cấp thông tin hoặc chuyển tiền, gọi ngay trực ban ${db.unit.hotline} hoặc đến trụ sở (${db.unit.address}) để trình báo sớm nhất.${scamPost ? `\n\nTin cảnh báo đang công bố: "${scamPost.title}".` : ''}`,
      suggestions: ['Cách gửi phản ánh kèm ảnh chụp màn hình?', 'CSKV phụ trách khu vực tôi ở']
    };
  }

  // 3. Real-life Neighborhood Disturbance / Parking / Noise / Lost items
  if (/\b(on ao|karaoke|loa keo|do xe|chan loi|lan chiem|via he|mat trom|mat xe|gay roi|danh bac|te nan)\b/.test(qNorm)) {
    const area = detectArea(db, qNorm) || ctx.lastArea;
    const areaNote = area
      ? (() => {
          const offs = getOfficersForArea(db, area.id);
          return offs.length
            ? `\n• Tại ${area.name}, bạn có thể báo trực tiếp cho ${offs.map((o) => `${o.full_name} (${o.phone})`).join(' hoặc ')}.`
            : '';
        })()
      : '';
    return {
      reply: `Với tình huống mất trật tự/ảnh hưởng sinh hoạt như bạn nêu, bạn có thể xử lý nhanh theo 2 cách:\n• Gửi phản ánh trực tuyến ngay trong mục "Phản ánh, góp ý" (đính kèm ảnh hoặc video ngắn quay hiện trường). Nếu ngại va chạm hàng xóm, bạn cứ bật công tắc "Ẩn danh" — máy chủ sẽ ẩn hoàn toàn họ tên và SĐT của bạn trước cán bộ xử lý.${areaNote}\n• Nếu cần xử lý ngay trong đêm, gọi trực ban phường: ${db.unit.hotline}.`,
      suggestions: ['Gửi phản ánh ẩn danh có bị lộ thông tin không?', 'Phản ánh của tôi bao lâu được xử lý?']
    };
  }

  // 4. Checking own Report Status / Specific Report Code (Respects V2 Authz!)
  const codeMatch = qNorm.match(/\bpa[- ]?2026[- ]?(\d{3,4})\b/);
  const asksMyReports = /\b(phan anh cua toi|ho so cua toi|tien do|den dau roi|xu ly chua|tra cuu phan anh|bao cao cua toi)\b/.test(qNorm);
  if (codeMatch || asksMyReports) {
    if (!user) {
      return {
        reply: 'Để bảo vệ quyền riêng tư theo Mô hình phân quyền V2, bạn cần đăng nhập tài khoản Người dân trước thì tôi mới kiểm tra được tiến độ hồ sơ phản ánh của riêng bạn.',
        suggestions: ['Cách gửi phản ánh mới', 'Số điện thoại trực ban phường']
      };
    }
    if (codeMatch) {
      const codeTarget = `PA-2026-${codeMatch[1].padStart(4, '0')}`;
      const rep = db.reports.find((r) => r.code.toUpperCase() === codeTarget);
      if (!rep) {
        return { reply: `Tôi không tìm thấy hồ sơ mã #${codeTarget} trên hệ thống. Bạn kiểm tra lại mã giúp mình nhé.`, suggestions: ['Xem tất cả phản ánh của tôi'] };
      }
      if (!canViewReport(user, rep)) {
        return { reply: `Theo quy tắc bảo mật V2, hồ sơ #${codeTarget} không thuộc quyền truy cập của tài khoản hiện tại nên tôi không thể hiển thị nội dung.`, suggestions: ['Xem phản ánh của tôi'] };
      }
      const off = db.users.find((u) => u.id === rep.assigned_officer_id);
      return {
        reply: `Hồ sơ #${rep.code} ("${rep.title}"):\n• Trạng thái hiện tại: ${formatStatusVN(rep.status)}\n• CSKV phụ trách: ${off ? off.full_name : 'Đang chờ Quản trị phân công'}${rep.response ? `\n• Phản hồi từ Công an phường: ${rep.response}` : ''}`,
        suggestions: ['Làm sao liên hệ CSKV phụ trách?', 'Gửi phản ánh mới']
      };
    }
    const mine = db.reports.filter((r) => canViewReport(user, r));
    if (mine.length === 0) {
      return {
        reply: `Hiện tài khoản ${user.full_name} chưa có hồ sơ phản ánh nào trên hệ thống. Bạn có thể bấm vào tab "Phản ánh" bên dưới để gửi phản ánh mới nhé.`,
        suggestions: ['Gửi phản ánh ẩn danh thế nào?', 'CSKV phụ trách Tổ 3']
      };
    }
    const lines = mine.slice(0, 4).map((r) => `• #${r.code}: "${r.title}" — ${formatStatusVN(r.status)}`);
    return {
      reply: `Bạn hiện có ${mine.length} hồ sơ phản ánh:\n${lines.join('\n')}\n\nBạn muốn hỏi chi tiết mã hồ sơ nào (ví dụ: "Hồ sơ #${mine[0].code}") hoặc bấm sang tab "Phản ánh" để xem đầy đủ lịch sử và ảnh đính kèm?`,
      suggestions: [`Kiểm tra #${mine[0].code}`, 'Gửi phản ánh mới']
    };
  }

  // 5. Privacy / Anonymity question
  if (/\b(an danh|lo thong tin|bi mat|bao mat|giau ten)\b/.test(qNorm)) {
    return {
      reply: `Khi bạn bật chế độ "Ẩn danh" lúc gửi phản ánh:\n• Hệ thống áp dụng cơ chế Pseudonymous (chuẩn V2 & Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15): máy chủ tự động lọc bỏ hoàn toàn họ tên, số điện thoại và mã tài khoản của bạn khỏi dữ liệu gửi về cho Cán bộ xử lý và Quản trị đơn vị.\n• Trên giao diện cán bộ chỉ hiện "Người dân ẩn danh", nhưng bạn vẫn theo dõi được tiến độ bình thường trong mục "Phản ánh của tôi".`,
      suggestions: ['Cách gửi phản ánh kèm video?', 'Kiểm tra phản ánh của tôi']
    };
  }

  // 5b. Wanted & Missing Persons (checked BEFORE generic procedure search!)
  let bestWanted = null;
  let bestWantedScore = 0;
  for (const w of db.wanted_missing) {
    const sc = scoreText(qNorm, qTokens, `${w.type} ${w.name} ${w.birth_year} ${w.hometown} ${w.traits} ${w.note}`);
    if (sc > bestWantedScore) {
      bestWantedScore = sc;
      bestWanted = w;
    }
  }
  if (bestWantedScore >= 3.5 || /\b(truy na|truy tim|mat tich|di lac|tim nguoi)\b/.test(qNorm)) {
    if (bestWanted && bestWantedScore >= 2.2) {
      return {
        reply: `Thông tin trùng khớp trong danh sách ${bestWanted.type}:\n• Họ tên: ${bestWanted.name} (sinh năm ${bestWanted.birth_year}, ${bestWanted.hometown})\n• Chi tiết: ${bestWanted.note}\n• Đặc điểm nhận dạng: ${bestWanted.traits}\n• Ghi nhận gần nhất: ${bestWanted.last_seen}\n• Nếu có thông tin, hãy liên hệ ${bestWanted.contact} hoặc vào mục "Truy nã, truy tìm" bấm "Báo tin ẩn danh ngay".`,
        suggestions: ['Xem tất cả danh sách truy nã / mất tích', 'Cách gửi tin báo ẩn danh']
      };
    }
    return {
      reply: `Hiện Cổng đang công bố ${db.wanted_missing.length} thông báo Truy nã & Tìm người mất tích:\n${db.wanted_missing.map((w) => `• [${w.type}] ${w.name} (${w.birth_year}) — ${w.last_seen}`).join('\n')}\n\nBạn có thể hỏi cụ thể tên người hoặc mở mục "Truy nã, truy tìm" để báo tin ẩn danh.`,
      suggestions: ['Thông tin bà Lê Thị Hòa đi lạc', 'Thông tin cháu Trần Gia Huy']
    };
  }

  // 6. Specific Area or Street -> CSKV lookup (also supports follow-up via ctx.lastArea!)
  const detectedArea = detectArea(db, qNorm);
  const asksCSKV = /\b(cskv|canh sat khu vuc|can bo phu trach|ai quan ly|ai phu trach|o duong|o pho|o ngo|chung cu|cho hoa binh)\b/.test(qNorm);
  if (detectedArea || (asksCSKV && ctx.lastArea) || ((aspect.phone || aspect.shift) && ctx.lastArea && !detectProcedure(db, qNorm))) {
    const area = detectedArea || ctx.lastArea;
    if (area) {
      const offs = getOfficersForArea(db, area.id);
      if (offs.length === 0) {
        return { reply: `Hiện ${area.name} (${area.streets}) chưa có CSKV được gắn trên hệ thống. Bạn vui lòng gọi trực ban phường ${db.unit.hotline}.`, suggestions: ['Lịch tiếp dân tuần này'] };
      }
      if (aspect.phone && !aspect.shift) {
        return {
          reply: `Số điện thoại CSKV phụ trách ${area.name} (${area.streets}):\n${offs.map((o) => `• ${o.full_name}: ${o.phone}`).join('\n')}`,
          suggestions: [`Lịch trực của CSKV ${area.name}?`, 'Xem lịch tiếp dân lãnh đạo phường']
        };
      }
      if (aspect.shift && !aspect.phone) {
        return {
          reply: `Lịch trực tiếp dân của CSKV phụ trách ${area.name}:\n${offs.map((o) => `• ${o.full_name}: ${o.shift}`).join('\n')}`,
          suggestions: [`Số điện thoại CSKV ${area.name}?`, 'Thủ tục đăng ký tạm trú']
        };
      }
      return {
        reply: `Khu vực ${area.name} (${area.streets}) hiện do ${offs.length} Cảnh sát khu vực phụ trách:\n${offs.map((o) => `• ${o.full_name} — SĐT: ${o.phone} (${o.shift})`).join('\n')}`,
        suggestions: ['Thủ tục đăng ký tạm trú', 'Gửi phản ánh tại khu vực này']
      };
    }
  }
  if (asksCSKV) {
    const summary = db.areas.map((a) => {
      const offs = getOfficersForArea(db, a.id).map((o) => o.full_name).join(', ');
      return `• ${a.name} (${a.streets}): ${offs || 'Đang cập nhật'}`;
    });
    return {
      reply: `Danh sách CSKV phụ trách các tổ dân phố tại ${db.unit.name}:\n${summary.join('\n')}\n\nBạn ở tổ nào hoặc đường nào, nhắn tên đường mình tra nhanh số điện thoại giúp nhé!`,
      suggestions: ['Tôi ở phố Trần Phú', 'Số điện thoại CSKV Tổ 5']
    };
  }

  // 7. Procedures (Aspect-aware + Multi-turn follow-up!)
  const detectedProc = detectProcedure(db, qNorm);
  const proc = detectedProc || ((aspect.fee || aspect.duration || aspect.docs || aspect.online) ? ctx.lastProcedure : null);
  if (proc) {
    const parts = [];
    if (aspect.fee) parts.push(`• Lệ phí: ${proc.fee}`);
    if (aspect.duration) parts.push(`• Thời hạn giải quyết: ${proc.duration}`);
    if (aspect.online) parts.push(`• Hình thức nộp: ${proc.level} (Cổng DVC: ${proc.portal_url})`);
    if (aspect.docs || parts.length === 0) {
      parts.push(`• Hồ sơ cần chuẩn bị:\n  - ${proc.docs.join('\n  - ')}`);
      if (!aspect.duration) parts.push(`• Thời hạn: ${proc.duration}`);
      if (!aspect.fee) parts.push(`• Lệ phí: ${proc.fee}`);
      if (!aspect.online) parts.push(`• Hình thức: ${proc.level}`);
    }
    const followUps = [];
    if (!aspect.fee) followUps.push(`Lệ phí ${proc.title.toLowerCase()} bao nhiêu?`);
    if (!aspect.duration) followUps.push('Bao lâu thì có kết quả?');
    followUps.push('Lịch tiếp dân làm thủ tục');
    return {
      reply: `Thông tin thủ tục "${proc.title}" (Mã ${proc.code}):\n${parts.join('\n')}`,
      suggestions: followUps.slice(0, 3)
    };
  }
  if (/\b(thu tuc|hanh chinh|giay to|dich vu cong)\b/.test(qNorm)) {
    return {
      reply: `Hiện Công an ${db.unit.name} hỗ trợ tra cứu các thủ tục phổ biến:\n${db.procedures.map((p) => `• ${p.title} (${p.duration} · ${p.fee})`).join('\n')}\n\nBạn đang cần làm thủ tục nào để mình hướng dẫn chi tiết hồ sơ?`,
      suggestions: ['Đăng ký tạm trú cần giấy tờ gì?', 'Làm Căn cước / VNeID mức 2', 'Xin giấy xác nhận cư trú CT07']
    };
  }

  // 8. Reception Schedule & Ward Leaders (Day-aware & Leader-aware!)
  if (/\b(lich tiep dan|tiep cong dan|lanh dao|truong cong an|pho truong|chu tich|thu hai|thu ba|thu tu|thu nam|thu sau|thu 2|thu 3|thu 4|thu 5|thu 6|gap lanh dao)\b/.test(qNorm)) {
    const dayMap = [
      { re: /\b(thu hai|thu 2|t2)\b/, key: 'thứ hai' },
      { re: /\b(thu ba|thu 3|t3)\b/, key: 'thứ ba' },
      { re: /\b(thu tu|thu 4|t4)\b/, key: 'thứ tư' },
      { re: /\b(thu nam|thu 5|t5)\b/, key: 'thứ năm' },
      { re: /\b(thu sau|thu 6|t6)\b/, key: 'thứ sáu' }
    ];
    for (const d of dayMap) {
      if (d.re.test(qNorm)) {
        const hit = db.reception_schedule.find((s) => s.date.toLowerCase().includes(d.key));
        if (hit) {
          return {
            reply: `Lịch tiếp dân vào ${hit.date}:\n• Khung giờ: ${hit.time}\n• Cán bộ tiếp dân: ${hit.officer} (${hit.position})\n• Địa điểm: ${hit.room}\n• Nội dung: ${hit.topic}`,
            suggestions: ['Danh sách lãnh đạo phường', 'Thủ tục hành chính công']
          };
        }
      }
    }
    if (/\b(lanh dao|truong cong an|pho truong|chu tich)\b/.test(qNorm)) {
      return {
        reply: `Thông tin Lãnh đạo Phường & Chỉ huy Công an ${db.unit.name}:\n${db.leaders.map((l) => `• ${l.name} (${l.role}) — Tiếp dân: ${l.schedule} · SĐT: ${l.phone}`).join('\n')}`,
        suggestions: ['Lịch tiếp dân Thứ 5 có ai trực?', 'CSKV phụ trách Tổ 3']
      };
    }
    return {
      reply: `Lịch tiếp công dân tuần này tại ${db.unit.name}:\n${db.reception_schedule.map((s) => `• ${s.date} (${s.time}): ${s.officer} — ${s.topic}`).join('\n')}`,
      suggestions: ['Thông tin lãnh đạo phường', 'Thủ tục xác nhận cư trú CT07']
    };
  }

  // 10. Semantic fallback across Published Announcements
  let bestAnn = null;
  let bestAnnScore = 0;
  for (const a of db.announcements.filter((x) => x.status === 'published')) {
    const sc = scoreText(qNorm, qTokens, `${a.type} ${a.title} ${a.summary} ${a.content}`);
    if (sc > bestAnnScore) {
      bestAnnScore = sc;
      bestAnn = a;
    }
  }
  if (bestAnn && bestAnnScore >= 4.0) {
    return {
      reply: `Tôi tìm thấy thông tin liên quan trên Cổng thông tin số (${bestAnn.type} · ${bestAnn.published_at}):\n"${bestAnn.title}"\n\n${bestAnn.content}`,
      suggestions: ['Cảnh báo lừa đảo mới nhất', 'Lịch tiếp dân tuần này']
    };
  }

  // 11. Natural fallback that invites rephrasing without sounding robotic
  return {
    reply: `Mình chưa nắm rõ hết ý câu hỏi "${question}" của bạn. Bạn có thể nói rõ hơn một chút không — ví dụ tên đường/tổ bạn đang ở, tên thủ tục bạn cần làm, tình huống an ninh đang gặp phải, hoặc mã hồ sơ phản ánh để mình tra cứu chính xác từ dữ liệu của ${db.unit.name} nhé!`,
    suggestions: ['Tôi ở phố Trần Phú, ai là CSKV?', 'Hàng xóm hát karaoke ồn sau 23h xử lý sao?', 'Làm tạm trú mất bao lâu và bao nhiêu tiền?']
  };
}

async function generateChatReply(db, user, question, history = []) {
  // 1. Use live Gemini LLM with grounded RAG context if GEMINI_API_KEY is configured
  const llmResult = await callGeminiIfConfigured(db, user, question, history);
  if (llmResult) return llmResult;

  // 2. Otherwise use the built-in smart Vietnamese NLU + Live DB Retrieval + Multi-turn Context engine
  return { ...localSmartAnswer(db, user, question, history), mode: 'smart_nlu' };
}

module.exports = { generateChatReply };
