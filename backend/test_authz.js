const assert = require('assert');
const http = require('http');
const { resetDB } = require('./db');
const { server } = require('./server');

function req(port, method, path, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (payload) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(payload);
    }
    const r = http.request({ hostname: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch (_) {}
        resolve({ status: res.statusCode, text, json });
      });
    });
    r.on('error', reject);
    if (payload) r.write(payload);
    r.end();
  });
}

async function login(port, username, password = '123456') {
  const res = await req(port, 'POST', '/api/auth/login', { body: { username, password } });
  assert.strictEqual(res.status, 200, `Login failed for ${username}`);
  return res.json.token;
}

async function run() {
  resetDB();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const tokLan = await login(port, 'lan');
    const tokNam = await login(port, 'nam');
    const tokMinh = await login(port, 'minh');
    const tokHuong = await login(port, 'huong');
    const tokAdmin = await login(port, 'admin');

    // CA 1: Người dân B (Nam) mở phản ánh của Người dân A (Lan) -> 403
    const c1 = await req(port, 'GET', '/api/reports/rep-1', { token: tokNam });
    assert.strictEqual(c1.status, 403, 'Ca 1 failed');
    console.log('[PASS] Ca 1: Nguoi dan B bi chan (403) khi mo phan anh cua Nguoi dan A');

    // CA 2: Hai can bo cung phu trach To 3; Chi Huong co gang tra loi ho so dang giao cho Anh Minh -> 403
    const c2 = await req(port, 'POST', '/api/reports/rep-1/respond', { token: tokHuong, body: { response: 'Test' } });
    assert.strictEqual(c2.status, 403, 'Ca 2 failed');
    console.log('[PASS] Ca 2: Chi can bo duoc giao ho so moi duoc tiep nhan/tra loi (403)');

    // CA 3: Quan tri chuyen rep-1 tu Anh Minh sang Chi Huong -> reset ve pending_acceptance, Anh Minh bi chan (403)
    const reassign = await req(port, 'POST', '/api/reports/rep-1/assign', {
      token: tokAdmin,
      body: { officer_id: 'officer_huong', reason: 'Anh Minh di cong tac dot xuat' }
    });
    assert.strictEqual(reassign.status, 200, 'Reassign failed');
    assert.strictEqual(reassign.json.report.status, 'pending_acceptance', 'Status must reset to pending_acceptance');
    const c3 = await req(port, 'POST', '/api/reports/rep-1/respond', { token: tokMinh, body: { response: 'Minh luu tre' } });
    assert.strictEqual(c3.status, 403, 'Ca 3 failed');
    console.log('[PASS] Ca 3: Sau khi chuyen can bo, trang thai reset ve Cho tiep nhan va can bo cu bi chan (403)');

    // CA 4: Khach & Nguoi dan truy cap ban nhap canh bao (ann-4) -> 403
    const c4Guest = await req(port, 'GET', '/api/announcements/ann-4');
    const c4Citizen = await req(port, 'GET', '/api/announcements/ann-4', { token: tokLan });
    assert.strictEqual(c4Guest.status, 403, 'Ca 4 guest failed');
    assert.strictEqual(c4Citizen.status, 403, 'Ca 4 citizen failed');
    console.log('[PASS] Ca 4: Khach va Nguoi dan bi chan (403) khi xem ban nhap canh bao');

    // CA 5: Phan anh an danh (rep-2) -> Admin & Can bo khong thay citizen_id/citizen_name/citizen_phone trong JSON
    const c5 = await req(port, 'GET', '/api/reports/rep-2', { token: tokAdmin });
    assert.strictEqual(c5.status, 200);
    assert.strictEqual(c5.json.report.sender_display, 'Người dân ẩn danh');
    assert.strictEqual(c5.json.report.citizen_id, undefined, 'Ca 5 leaked citizen_id');
    assert.strictEqual(c5.json.report.citizen_name, undefined, 'Ca 5 leaked citizen_name');
    assert.strictEqual(c5.json.report.citizen_phone, undefined, 'Ca 5 leaked citizen_phone');
    console.log('[PASS] Ca 5: Phan anh an danh loc sach PII (citizen_id/name/phone) khoi JSON API');

    // CA 6: Nguoi dan B (Nam) tai tep dinh kem cua Nguoi dan A (Lan) -> 403; Lan tai duoc -> 200
    const c6Deny = await req(port, 'GET', '/api/reports/rep-1/attachments/att-1', { token: tokNam });
    const c6Allow = await req(port, 'GET', '/api/reports/rep-1/attachments/att-1', { token: tokLan });
    assert.strictEqual(c6Deny.status, 403, 'Ca 6 deny failed');
    assert.strictEqual(c6Allow.status, 200, 'Ca 6 allow failed');
    console.log('[PASS] Ca 6: Chong IDOR tep dinh kem thanh cong (Nam: 403, Lan: 200)');

    // CA 7: Chi Huong sua/xoa ban nhap (ann-4) cua Anh Minh hoac sua bai da dang (ann-2) -> 403
    const c7a = await req(port, 'PUT', '/api/announcements/ann-4', { token: tokHuong, body: { title: 'Hack' } });
    const c7b = await req(port, 'PUT', '/api/announcements/ann-2', { token: tokMinh, body: { title: 'Hack' } });
    assert.strictEqual(c7a.status, 403, 'Ca 7a failed');
    assert.strictEqual(c7b.status, 403, 'Ca 7b failed');
    console.log('[PASS] Ca 7: Can bo bi chan (403) khi sua ban nhap nguoi khac hoac bai da cong bo');

    // CA 8: Nguoi dan A (Lan) xem lich su rep-1 -> KHONG thay ghi chu noi bo (is_public=false)
    const c8 = await req(port, 'GET', '/api/reports/rep-1', { token: tokLan });
    assert.strictEqual(c8.status, 200);
    const hasInternal = c8.json.report.events.some((e) => e.is_public === false || e.message.includes('[Nội bộ]'));
    assert.strictEqual(hasInternal, false, 'Ca 8 leaked internal events');
    console.log('[PASS] Ca 8: Lich su noi bo (ly do chuyen can bo) duoc tach sach khoi Nguoi dan');

    // CA 9: Khoa tai khoan Anh Minh (active=false) -> phien dang nhap cu cua Anh Minh bi chan ngay lap tuc (403)
    const lockRes = await req(port, 'PATCH', '/api/users/officer_minh', { token: tokAdmin, body: { active: false } });
    assert.strictEqual(lockRes.status, 200);
    const c9 = await req(port, 'GET', '/api/reports', { token: tokMinh });
    assert.strictEqual(c9.status, 403, 'Ca 9 failed');
    console.log('[PASS] Ca 9: Tai khoan bi khoa bi chan tuc thoi (403) du dung phien dang nhap cu');

    // CA 10: Quan tri tu khoa admin duy nhat -> 400; xoa/sua audit_logs -> 405
    const c10a = await req(port, 'PATCH', '/api/users/unit_admin', { token: tokAdmin, body: { active: false } });
    const c10b = await req(port, 'DELETE', '/api/audit-logs', { token: tokAdmin });
    assert.strictEqual(c10a.status, 400, 'Ca 10a failed');
    assert.strictEqual(c10b.status, 405, 'Ca 10b failed');
    console.log('[PASS] Ca 10: Chan tu khoa admin duy nhat (400) va bao ve audit_logs append-only (405)');

    console.log('\nALL 10/10 OWASP V2 AUTHORIZATION TESTS PASSED!');
  } finally {
    resetDB();
    server.close();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
