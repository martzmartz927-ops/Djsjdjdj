// Единая точка правды для путей к изменяемым данным (SQLite + все
// загруженные картинки). Всё лежит в одной директории DATA_DIR, чтобы
// на Railway/Render хватало одного volume/диска с одной точкой
// монтирования — никаких отдельных путей для обложек/страниц/аватаров.
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

module.exports = {
  dataDir: DATA_DIR,
  dbFile: path.join(DATA_DIR, 'gemanga.sqlite')
  // Обложки/страницы/аватары тоже пишутся прямо в DATA_DIR (см.
  // filePrefix в server.js) — единая плоская папка, без вложенности.
};
