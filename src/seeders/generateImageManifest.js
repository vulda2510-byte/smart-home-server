'use strict';
/**
 * ============================================================================
 * SINH DANH SÁCH ẢNH CẦN CHUẨN BỊ
 * ============================================================================
 *
 * Chạy:  node src/seeders/generateImageManifest.js
 *
 * Kết quả:
 *   docs/demo-image-manifest.txt  - MỖI DÒNG MỘT ĐƯỜNG DẪN (bản chính thức)
 *   docs/demo-image-map.txt       - bảng tra "loại | tên | đường dẫn" (phụ trợ)
 *
 * Danh sách được đọc THẲNG TỪ CƠ SỞ DỮ LIỆU chứ không dựng lại từ tệp dữ liệu
 * nguồn. Lý do: đề bài đòi hai tập hợp phải TRÙNG KHÍT nhau, mà cách chắc chắn
 * nhất để đạt điều đó là lấy đúng những gì đang thực sự nằm trong CSDL.
 *
 * Tệp này CHỈ ĐỌC cơ sở dữ liệu. Nó không ghi, không sửa, không xoá dòng nào,
 * và tuyệt đối không tạo ra tệp ảnh nào.
 */

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const db = require('../models');
const { Recipe, RecipeImage, Tip, Contest, UserProfile, User, sequelize } = db;
const { Op } = db.Sequelize;

const DOCS_DIR = path.join(__dirname, '../../docs');
const MANIFEST = path.join(DOCS_DIR, 'demo-image-manifest.txt');
const MAP = path.join(DOCS_DIR, 'demo-image-map.txt');

// Chỉ lấy các dòng do seeder demo tạo ra. Ảnh của dữ liệu gốc (và ảnh người
// dùng tự tải lên ở /uploads/) KHÔNG thuộc danh sách này - chúng đã có tệp
// thật rồi, đưa vào chỉ làm người đọc tưởng là còn thiếu.
const DEMO = prefix => ({ [Op.like]: `${prefix}%` });

async function collect() {
  const entries = [];

  const recipes = await Recipe.findAll({
    where: { id: DEMO('rec-demo-'), thumbnail_url: { [Op.ne]: null } },
    order: [['title', 'ASC']]
  });
  recipes.forEach(r => entries.push({ kind: 'Recipe', name: r.title, path: r.thumbnail_url }));

  // Ảnh thư viện của công thức: CỐ Ý dùng chung đường dẫn với ảnh đại diện của
  // chính công thức đó, nên sẽ trùng với dòng ở trên. Vẫn thu thập để đối
  // chiếu được với CSDL, phần trùng lặp xử lý ở bước sau.
  const gallery = await RecipeImage.findAll({
    where: { id: DEMO('rimg-demo-'), image_url: { [Op.ne]: null } },
    include: [{ model: Recipe, as: 'recipe', attributes: ['title'], required: false }],
    order: [['id', 'ASC']]
  });
  gallery.forEach(g => entries.push({
    kind: 'RecipeImage',
    name: (g.recipe ? g.recipe.title : g.recipe_id) + ' (gallery)',
    path: g.image_url,
    sharesWith: 'Recipe'
  }));

  const tips = await Tip.findAll({
    where: { id: DEMO('tip-demo-'), thumbnail_url: { [Op.ne]: null } },
    order: [['title', 'ASC']]
  });
  tips.forEach(t => entries.push({ kind: 'Tip', name: t.title, path: t.thumbnail_url }));

  const contests = await Contest.findAll({
    where: { id: DEMO('cts-demo-'), thumbnail_url: { [Op.ne]: null } },
    order: [['title', 'ASC']]
  });
  contests.forEach(c => entries.push({ kind: 'Contest', name: c.title, path: c.thumbnail_url }));

  // Ảnh đại diện: lấy MỌI hồ sơ đang trỏ vào /images/users/ (gồm 13 tài khoản
  // demo và tài khoản quản trị). Hồ sơ dùng ảnh tải lên ở /uploads/ bị loại ra
  // vì tệp đó đã tồn tại thật.
  const profiles = await UserProfile.findAll({
    where: { avatar_url: { [Op.like]: '/images/users/%' } },
    include: [{ model: User, as: 'user', attributes: ['username'], required: false }]
  });
  profiles.forEach(p => {
    const name = [p.first_name, p.last_name].filter(Boolean).join(' ')
      || (p.user ? p.user.username : p.user_id);
    entries.push({ kind: 'User', name, path: p.avatar_url });
  });

  return entries;
}

function sortForManifest(paths) {
  // Sắp theo thư mục trước (recipes -> tips -> contests -> users), rồi theo
  // bảng chữ cái trong từng thư mục, đúng thứ tự đề bài yêu cầu.
  const ORDER = ['/images/recipes/', '/images/tips/', '/images/contests/', '/images/users/'];
  const rank = p => {
    const i = ORDER.findIndex(dir => p.startsWith(dir));
    return i === -1 ? ORDER.length : i;
  };
  return [...paths].sort((a, b) => (rank(a) - rank(b)) || a.localeCompare(b));
}

(async () => {
  const entries = await collect();

  const allPaths = entries.map(e => e.path);
  const unique = sortForManifest([...new Set(allPaths)]);

  // --- Những đường dẫn được DÙNG CHUNG bởi nhiều bản ghi -------------------
  const counts = new Map();
  allPaths.forEach(p => counts.set(p, (counts.get(p) || 0) + 1));
  const shared = [...counts.entries()].filter(([, n]) => n > 1).map(([p]) => p);

  fs.mkdirSync(DOCS_DIR, { recursive: true });

  // --- Bản chính thức: mỗi dòng đúng một đường dẫn, không tiêu đề, không
  //     dấu đầu dòng, không JSON, không bảng ------------------------------
  fs.writeFileSync(MANIFEST, unique.join('\n') + '\n', 'utf8');

  // --- Bảng tra phụ trợ ---------------------------------------------------
  const mapLines = [];
  const KINDS = ['Recipe', 'RecipeImage', 'Tip', 'Contest', 'User'];
  for (const kind of KINDS) {
    entries.filter(e => e.kind === kind)
      .sort((a, b) => a.path.localeCompare(b.path))
      .forEach(e => mapLines.push(`${e.kind} | ${e.name} | ${e.path}`));
  }
  fs.writeFileSync(MAP, mapLines.join('\n') + '\n', 'utf8');

  // --- Đối chiếu CSDL <-> manifest ---------------------------------------
  const dbSet = new Set(allPaths);
  const fileLines = fs.readFileSync(MANIFEST, 'utf8').split('\n').filter(Boolean);
  const fileSet = new Set(fileLines);
  const missing = [...dbSet].filter(p => !fileSet.has(p));   // có trong CSDL, thiếu ở manifest
  const extra = [...fileSet].filter(p => !dbSet.has(p));     // có ở manifest, không có trong CSDL
  const dupLines = fileLines.length - fileSet.size;

  console.log('manifest : ' + MANIFEST);
  console.log('map      : ' + MAP);
  console.log('');
  console.log('database image references : ' + allPaths.length);
  console.log('unique paths (manifest)   : ' + unique.length);
  console.log('manifest lines            : ' + fileLines.length);
  console.log('duplicate manifest lines  : ' + dupLines);
  console.log('missing (in DB, not file) : ' + missing.length + (missing.length ? ' ' + JSON.stringify(missing) : ''));
  console.log('extra   (in file, not DB) : ' + extra.length + (extra.length ? ' ' + JSON.stringify(extra) : ''));
  console.log('');
  console.log('paths intentionally shared by more than one record: ' + shared.length);
  shared.forEach(p => console.log('   ' + p + '  (x' + counts.get(p) + ')'));
  console.log('');
  const byKind = {};
  entries.forEach(e => { byKind[e.kind] = (byKind[e.kind] || 0) + 1; });
  Object.entries(byKind).forEach(([k, v]) => console.log(`${k.padEnd(12)} ${v}`));

  await sequelize.close();
  process.exit(missing.length || extra.length || dupLines ? 1 : 0);
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
