const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const AdmZip = require('adm-zip');
const db = require('./db');
const PATHS = require('./paths');
const { genId, requireAuth } = require('./utils');

const router = express.Router();

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

// Обложка и ZIP-архив с главами — оба принимаются одним multipart-запросом,
// оба пишутся прямо в плоскую DATA_DIR.
const upload = multer({
  storage: multer.diskStorage({
    destination: PATHS.dataDir,
    filename: (req, file, cb) => {
      const kind = file.fieldname === 'cover' ? 'cov' : 'zip';
      cb(null, kind + '_' + genId('f') + path.extname(file.originalname || ''));
    }
  }),
  limits: { fileSize: 200 * 1024 * 1024 }
});

function serializeTitle(row, chapters) {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    category: row.category,
    desc: row.description,
    tags: JSON.parse(row.tags || '[]'),
    year: row.year,
    cover: row.cover,
    createdAt: row.created_at,
    chapters: (chapters || []).map(c => ({
      id: c.id,
      number: c.number,
      pages: JSON.parse(c.pages || '[]')
    }))
  };
}

function getChapters(titleId) {
  return db.prepare('SELECT * FROM chapters WHERE title_id = ? ORDER BY number ASC').all(titleId);
}

// Естественная сортировка ("2.jpg" перед "10.jpg") — иначе порядок
// страниц внутри архива будет лексикографическим и перемешает главы.
function naturalCompare(a, b) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

// Распаковывает ZIP, отбирает картинки в естественном порядке, режет их
// на страницы (photosPerPage файлов = 1 страница) и главы (pagesPerChapter
// страниц = 1 глава), записывает результат как отдельные файлы в
// DATA_DIR. Возвращает [{ number, pages: [url, url, ...] }].
function extractChaptersFromZip(zipPath, pagesPerChapter, photosPerPage) {
  const zip = new AdmZip(zipPath);
  const entries = zip.getEntries()
    .filter(e => !e.isDirectory && IMAGE_EXT.has(path.extname(e.entryName).toLowerCase()))
    .sort((a, b) => naturalCompare(a.entryName, b.entryName));

  if (entries.length === 0) return { error: 'zip_has_no_images' };

  // Каждая картинка сохраняется на диск как отдельный файл-страница.
  // Если photosPerPage > 1, несколько картинок относятся к одной
  // "странице" в смысле счёта, но физически это просто несколько
  // последовательных изображений в списке страниц главы — читалка
  // показывает их одно за другим.
  const pageUrls = entries.map(entry => {
    const filename = 'pg_' + genId('f') + path.extname(entry.entryName).toLowerCase();
    fs.writeFileSync(path.join(PATHS.dataDir, filename), entry.getData());
    return `/files/${filename}`;
  });

  const pagesCount = Math.ceil(pageUrls.length / photosPerPage);
  const pageGroups = [];
  for (let i = 0; i < pagesCount; i++) {
    pageGroups.push(pageUrls.slice(i * photosPerPage, (i + 1) * photosPerPage));
  }

  const chapters = [];
  for (let i = 0; i < pageGroups.length; i += pagesPerChapter) {
    const chapterPageGroups = pageGroups.slice(i, i + pagesPerChapter);
    chapters.push({
      number: chapters.length + 1,
      pages: chapterPageGroups.flat()
    });
  }

  return { chapters };
}

/* ---- Тайтлы ---- */

router.get('/', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  let rows;
  if (q) {
    rows = db.prepare('SELECT * FROM titles WHERE LOWER(name) LIKE ? ORDER BY created_at DESC').all(`%${q}%`);
  } else {
    rows = db.prepare('SELECT * FROM titles ORDER BY created_at DESC').all();
  }
  res.json({ titles: rows.map(r => serializeTitle(r, getChapters(r.id))) });
});

router.get('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM titles WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'not_found' });
  res.json({ title: serializeTitle(row, getChapters(row.id)) });
});

// Создаёт тайтл вместе с главами за один запрос.
// multipart/form-data:
//   cover: файл (опционально)
//   archive: ZIP с картинками (обязательно)
//   name, category, desc, tags (через запятую), year
//   pagesPerChapter: сколько страниц в одной главе
//   photosPerPage: сколько фото составляют одну страницу
//
// Используем upload.any() вместо upload.fields() — так multer не
// зависит от порядка полей в multipart-теле запроса и не может
// "потерять" файл cover, если он пришёл не в ожидаемой позиции
// относительно archive.
router.post('/', requireAuth, upload.any(), (req, res) => {
  const filesByField = {};
  for (const f of (req.files || [])) {
    (filesByField[f.fieldname] = filesByField[f.fieldname] || []).push(f);
  }

  const cleanupTemp = () => {
    const archiveFile = filesByField.archive && filesByField.archive[0];
    if (archiveFile) {
      fs.unlink(path.join(PATHS.dataDir, archiveFile.filename), () => {});
    }
  };

  const name = String(req.body.name || '').trim();
  if (!name) { cleanupTemp(); return res.status(400).json({ error: 'name_required' }); }

  const archiveFile = filesByField.archive && filesByField.archive[0];
  if (!archiveFile) return res.status(400).json({ error: 'archive_required' });

  const pagesPerChapter = Math.max(1, parseInt(req.body.pagesPerChapter, 10) || 10);
  const photosPerPage = Math.max(1, parseInt(req.body.photosPerPage, 10) || 1);

  let result;
  try {
    result = extractChaptersFromZip(path.join(PATHS.dataDir, archiveFile.filename), pagesPerChapter, photosPerPage);
  } catch (e) {
    cleanupTemp();
    return res.status(400).json({ error: 'invalid_zip' });
  }
  cleanupTemp();

  if (result.error) return res.status(400).json({ error: result.error });
  const chapters = result.chapters;
  if (chapters.length === 0) return res.status(400).json({ error: 'zip_has_no_images' });

  const titleId = genId('t');
  const tags = String(req.body.tags || '').split(',').map(t => t.trim()).filter(Boolean);
  const coverFile = filesByField.cover && filesByField.cover[0];
  const coverUrl = coverFile ? `/files/${coverFile.filename}` : null;

  const insertTitle = db.prepare(`
    INSERT INTO titles (id, owner_id, name, category, description, tags, year, cover, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertChapter = db.prepare(`
    INSERT INTO chapters (id, title_id, number, pages, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const tx = db.transaction(() => {
    insertTitle.run(
      titleId, req.userId, name,
      String(req.body.category || 'მანგა').trim(),
      String(req.body.desc || '').trim(),
      JSON.stringify(tags),
      Number(req.body.year) || new Date().getFullYear(),
      coverUrl,
      Date.now()
    );
    chapters.forEach(ch => {
      insertChapter.run(genId('ch'), titleId, ch.number, JSON.stringify(ch.pages), Date.now());
    });
  });
  tx();

  const row = db.prepare('SELECT * FROM titles WHERE id = ?').get(titleId);
  res.status(201).json({ title: serializeTitle(row, getChapters(titleId)) });
});

router.delete('/:id', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM titles WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'not_found' });
  if (row.owner_id !== req.userId) return res.status(403).json({ error: 'forbidden' });
  db.prepare('DELETE FROM titles WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

/* ---- Закладки ---- */

router.get('/me/bookmarks', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT t.* FROM bookmarks b JOIN titles t ON t.id = b.title_id
    WHERE b.user_id = ? ORDER BY b.saved_at DESC
  `).all(req.userId);
  res.json({ titles: rows.map(r => serializeTitle(r, getChapters(r.id))) });
});

router.put('/:id/bookmark', requireAuth, (req, res) => {
  db.prepare('INSERT OR REPLACE INTO bookmarks (user_id, title_id, saved_at) VALUES (?, ?, ?)')
    .run(req.userId, req.params.id, Date.now());
  res.json({ ok: true });
});

router.delete('/:id/bookmark', requireAuth, (req, res) => {
  db.prepare('DELETE FROM bookmarks WHERE user_id = ? AND title_id = ?').run(req.userId, req.params.id);
  res.json({ ok: true });
});

router.get('/:id/bookmark', requireAuth, (req, res) => {
  const row = db.prepare('SELECT 1 FROM bookmarks WHERE user_id = ? AND title_id = ?').get(req.userId, req.params.id);
  res.json({ bookmarked: !!row });
});

/* ---- Недавно прочитанное ---- */

router.get('/me/recent', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT t.* FROM recent r JOIN titles t ON t.id = r.title_id
    WHERE r.user_id = ? ORDER BY r.read_at DESC
  `).all(req.userId);
  res.json({ titles: rows.map(r => serializeTitle(r, getChapters(r.id))) });
});

router.put('/:id/recent', requireAuth, (req, res) => {
  db.prepare('INSERT OR REPLACE INTO recent (user_id, title_id, read_at) VALUES (?, ?, ?)')
    .run(req.userId, req.params.id, Date.now());
  res.json({ ok: true });
});

/* ---- Комментарии ---- */

router.get('/:id/comments', (req, res) => {
  const rows = db.prepare(`
    SELECT c.*, u.username, u.avatar FROM comments c JOIN users u ON u.id = c.user_id
    WHERE c.title_id = ? ORDER BY c.created_at DESC
  `).all(req.params.id);
  res.json({
    comments: rows.map(r => ({
      id: r.id, text: r.text, createdAt: r.created_at,
      author: { id: r.user_id, username: r.username, avatar: r.avatar }
    }))
  });
});

router.post('/:id/comments', requireAuth, (req, res) => {
  const text = String(req.body.text || '').trim();
  if (!text) return res.status(400).json({ error: 'text_required' });
  const title = db.prepare('SELECT id FROM titles WHERE id = ?').get(req.params.id);
  if (!title) return res.status(404).json({ error: 'not_found' });

  const id = genId('c');
  db.prepare('INSERT INTO comments (id, title_id, user_id, text, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, req.params.id, req.userId, text, Date.now());
  const user = db.prepare('SELECT username, avatar FROM users WHERE id = ?').get(req.userId);
  res.status(201).json({
    comment: { id, text, createdAt: Date.now(), author: { id: req.userId, username: user.username, avatar: user.avatar } }
  });
});

module.exports = router;
