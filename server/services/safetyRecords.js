const { createHash } = require('node:crypto');
const multer = require('multer');
const { rateLimit } = require('../middleware/rateLimit');

const digest = value => createHash('sha256').update(value).digest('hex');

function requestError(status, message, code) {
  return Object.assign(new Error(message), { status, expose: true, publicCode: code });
}

function cleanText(value, min, max) {
  if (typeof value !== 'string') return null;
  const text = value.normalize('NFC').trim();
  return text.length >= min && text.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)
    ? text : null;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0 },
}).single('file');
const evidenceLimit = rateLimit({ limit: 20, windowMs: 15 * 60 * 1000, key: req => req.user.id });

const fileSignatures = [
  ['image/png', 'png', Buffer.from('89504e470d0a1a0a', 'hex')],
  ['image/jpeg', 'jpg', Buffer.from('ffd8ff', 'hex')],
  ['application/pdf', 'pdf', Buffer.from('%PDF-')],
];

function detectEvidence(file) {
  return fileSignatures.find(([mime, , signature]) => (
    file?.mimetype === mime && file.buffer.subarray(0, signature.length).equals(signature)
  ))?.[1];
}

function parseEvidence(req, res, next) {
  if (!req.is('multipart/form-data')) return next(requestError(415, 'Choose one PDF, JPEG or PNG.', 'evidenceType'));
  return upload(req, res, error => {
    if (error?.code === 'LIMIT_FILE_SIZE') return next(requestError(413, 'File exceeds 2 MB.', 'evidenceSize'));
    const extension = !error && detectEvidence(req.file);
    if (!extension) return next(requestError(415, 'Choose one PDF, JPEG or PNG.', 'evidenceType'));
    req.evidence = { content: req.file.buffer, extension, hash: digest(req.file.buffer) };
    return next();
  });
}

// column is a module-owned identifier, never a request value. Call under the parent row lock.
async function addEvidence(db, column, parentId, file) {
  const { rows } = await db.query(
    `SELECT id, sha256 FROM probashi_shield.safety_evidence WHERE ${column} = $1`, [parentId],
  );
  if (rows.some(row => row.sha256 === file.hash)) throw requestError(409, 'This file is already attached.', 'duplicateFile');
  if (rows.length >= 3) throw requestError(409, 'A maximum of three files can be attached.', 'evidenceLimit');
  const result = await db.query(
    `INSERT INTO probashi_shield.safety_evidence (${column}, extension, sha256, content)
     VALUES ($1, $2, $3, $4) RETURNING id`, [parentId, file.extension, file.hash, file.content],
  );
  return result.rows[0];
}

function downloadEvidence(res, evidence) {
  res.set('Content-Security-Policy', 'sandbox');
  res.attachment(`evidence-${evidence.id}.${evidence.extension}`).type('application/octet-stream');
  return res.send(evidence.content);
}

module.exports = { requestError, cleanText, digest, evidenceLimit, parseEvidence, addEvidence, downloadEvidence };
