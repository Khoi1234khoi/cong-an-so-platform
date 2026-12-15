const crypto = require('crypto');
const { saveDB, nowVN } = require('./db');

function recordAudit(db, { unitId, actorId, action, resourceType, resourceId, result, ip }) {
  db.audit_logs.unshift({
    id: 'aud-' + crypto.randomBytes(4).toString('hex'),
    unit_id: unitId || db.unit.id,
    actor_id: actorId || 'guest',
    action,
    resource_type: resourceType,
    resource_id: String(resourceId || ''),
    result,
    ip_address: ip || '127.0.0.1',
    created_at: nowVN()
  });
  if (db.audit_logs.length > 500) db.audit_logs.length = 500;
  saveDB(db);
}

// Check if user can view a specific report (V2 Object-Level Authorization)
function canViewReport(user, report) {
  if (!user || !user.active) return false;
  if (user.role === 'citizen') return report.citizen_id === user.id;
  if (user.role === 'officer') {
    return report.unit_id === user.unit_id && report.assigned_officer_id === user.id;
  }
  if (user.role === 'unit_admin') {
    return report.unit_id === user.unit_id;
  }
  return false;
}

// DTO Projection: strips PII when is_anonymous=true for officer/unit_admin,
// and strips internal events (is_public=false) for citizen!
function projectReport(db, user, report) {
  const area = db.areas.find((a) => a.id === report.area_id);
  const officer = db.users.find((u) => u.id === report.assigned_officer_id);
  const citizen = db.users.find((u) => u.id === report.citizen_id);

  const hideIdentity = report.is_anonymous && user.role !== 'citizen';

  const events = db.report_events
    .filter((e) => e.report_id === report.id)
    .filter((e) => user.role !== 'citizen' || e.is_public === true);

  const attachments = db.report_attachments
    .filter((a) => a.report_id === report.id)
    .filter((a) => user.role !== 'citizen' || a.is_public === true)
    .map((a) => ({
      id: a.id,
      file_name: a.file_name,
      mime_type: a.mime_type,
      size_bytes: a.size_bytes,
      url: `/api/reports/${report.id}/attachments/${a.id}`,
      created_at: a.created_at
    }));

  const dto = {
    id: report.id,
    code: report.code,
    unit_id: report.unit_id,
    area_id: report.area_id,
    area_name: report.locality ? report.locality : (area ? area.name : report.area_id),
    locality: report.locality || '',
    category: report.category,
    title: report.title,
    location: report.location,
    description: report.description,
    is_anonymous: Boolean(report.is_anonymous),
    assigned_officer_id: report.assigned_officer_id,
    assigned_officer_name: officer ? officer.full_name : null,
    status: report.status,
    reject_reason: report.reject_reason || '',
    response: report.response || '',
    rating: report.rating || null,
    rating_comment: report.rating_comment || '',
    created_at: report.created_at,
    attachments,
    events
  };

  if (hideIdentity) {
    // Test Case 5: ABSOLUTELY NO citizen_id, citizen_name, citizen_phone in JSON!
    dto.sender_display = 'Người dân ẩn danh';
  } else {
    dto.citizen_id = report.citizen_id;
    dto.citizen_name = citizen ? citizen.full_name : 'Người dân';
    dto.citizen_phone = citizen ? citizen.phone : '';
    dto.sender_display = citizen ? citizen.full_name : 'Người dân';
  }

  return dto;
}

function sanitizeUser(u) {
  return {
    id: u.id,
    username: u.username,
    role: u.role,
    unit_id: u.unit_id,
    full_name: u.full_name,
    rank: u.rank || '',
    title: u.title || '',
    phone: u.phone || '',
    area_id: u.area_id || '',
    locality: u.locality || '',
    shift: u.shift || '',
    active: Boolean(u.active),
    created_at: u.created_at
  };
}

module.exports = {
  recordAudit,
  canViewReport,
  projectReport,
  sanitizeUser
};
