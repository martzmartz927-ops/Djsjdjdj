const path = require('path');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const PATHS = require('./paths');
const authRoutes = require('./auth');
const userRoutes = require('./users');
const titleRoutes = require('./titles');
const notificationRoutes = require('./notifications');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors({ origin: process.env.CORS_ORIGIN || true, credentials: true }));
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));

// Все загруженные картинки (обложки/страницы/аватары) лежат плоско в
// DATA_DIR и раздаются как статика по /files/<filename>.
app.use('/files', express.static(PATHS.dataDir));

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/titles', titleRoutes);
app.use('/api/notifications', notificationRoutes);

// Фронтенд — плоские файлы index.html/app.js/app.css лежат в той же
// папке, что и сервер. Отдаём явным списком, чтобы не раздавать
// серверный код (db.js, auth.js и т.д.) как публичную статику.
const FRONTEND_FILES = ['index.html', 'app.js', 'app.css'];
FRONTEND_FILES.forEach(file => {
  app.get('/' + file, (req, res) => res.sendFile(path.join(__dirname, file)));
});

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/files')) return next();
  res.sendFile(path.join(__dirname, 'index.html'), (err) => {
    if (err) next();
  });
});

app.use((err, req, res, next) => {
  console.error(err);
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: 'file_too_large' });
  }
  res.status(500).json({ error: 'server_error' });
});

app.listen(PORT, () => {
  console.log(`GeManga server running on http://localhost:${PORT}`);
});
