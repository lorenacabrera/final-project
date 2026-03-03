const multer = require("multer");
const path = require("path");

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, "public/uploads/videos"),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `campana_${Date.now()}${ext}`);
  },
});

function fileFilter(req, file, cb) {
  const ok = ["video/mp4", "video/webm", "video/ogg"];
  if (ok.includes(file.mimetype)) return cb(null, true);
  cb(new Error("Formato de vídeo no permitido. Usa MP4/WebM/Ogg."));
}

const uploadVideoCampana = multer({
  storage,
  fileFilter,
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
});

module.exports = { uploadVideoCampana };
