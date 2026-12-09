const express = require("express");
const path = require("path");
const axios = require("axios");
const swaggerUi = require("swagger-ui-express");
const swaggerJsDoc = require("swagger-jsdoc");
const { requestHeaders, httpsAgent } = require("./controllers/scraperUtils");

// Tambahkan penanganan error global
process.on("uncaughtException", (err) => {
  console.error("Ada error yang tidak tertangkap:", err);
  // Tidak exit process agar aplikasi tetap berjalan
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Rejection at:", promise, "reason:", reason);
  // Tidak exit process agar aplikasi tetap berjalan
});

const app = express();
const port = process.env.PORT || 3001;
const rateLimiter = require("./middleware/rateLimiter");

app.use(rateLimiter);
app.use(
  express.static(path.join(__dirname, "frontend"), {
    etag: true,
    maxAge: "1y",
    immutable: true,
    setHeaders: (res, filePath) => {
      const fileName = path.basename(filePath);
      if (["index.html", "robots.txt", "sitemap.xml"].includes(fileName)) {
        res.setHeader("Cache-Control", "no-cache");
      }
    },
  })
);

// Middleware for CORS
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header(
    "Access-Control-Allow-Headers",
    "Origin, X-Requested-With, Content-Type, Accept, Authorization"
  );
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }
  next();
});

const swaggerOptions = {
  swaggerDefinition: {
    openapi: "3.0.0",
    info: {
      title: "Komiku Rest API",
      version: "1.0.0",
      description: "API untuk mengambil data komik dari Komiku",
    },
    servers: [
      {
        url: `http://localhost:${port}`,
      },
    ],
  },
  apis: ["./routes/*.js"],
};

const swaggerDocs = swaggerJsDoc(swaggerOptions);
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocs));

// Landing page untuk root route
app.get("/", (req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(
    '<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">' +
      "<title>Komiku REST API</title>" +
      "<style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0f172a;color:#e2e8f0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}.card{max-width:640px;width:100%;background:#1e293b;border-radius:16px;padding:40px;box-shadow:0 20px 60px rgba(0,0,0,.4)}h1{font-size:28px;color:#38bdf8;margin-bottom:8px}p.desc{color:#94a3b8;margin-bottom:24px;line-height:1.6}a.btn{display:inline-block;background:#0ea5e9;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:600;margin-bottom:28px}a.btn:hover{background:#0284c7}h2{font-size:14px;text-transform:uppercase;letter-spacing:1px;color:#64748b;margin-bottom:12px}ul{list-style:none}li{padding:8px 0;border-bottom:1px solid #334155;font-family:monospace;font-size:14px}li span{color:#38bdf8}footer{margin-top:24px;color:#475569;font-size:12px}</style>" +
      "</head><body><div class=\"card\"><h1>Komiku REST API</h1>" +
      "<p class=\"desc\">REST API berbasis Express.js untuk mengambil data komik (Manga, Manhwa, Manhua) dari Komiku secara terstruktur.</p>" +
      "<a class=\"btn\" href=\"/api-docs\">Buka Dokumentasi (Swagger UI)</a>" +
      "<h2>Endpoint</h2><ul>" +
      "<li><span>GET</span> /rekomendasi</li>" +
      "<li><span>GET</span> /terbaru</li>" +
      "<li><span>GET</span> /pustaka/page/:page</li>" +
      "<li><span>GET</span> /komik-populer/:kategori</li>" +
      "<li><span>GET</span> /search/:keyword</li>" +
      "<li><span>GET</span> /detail-komik/:slug</li>" +
      "<li><span>GET</span> /baca-chapter/:slug/:chapter</li>" +
      "<li><span>GET</span> /genre-all</li>" +
      "</ul><footer>Semua endpoint mengembalikan JSON. Rate limit berlaku.</footer></div></body></html>"
  );
});

const rekomendasiRoute = require("./routes/rekomendasi");
const terbaruRoute = require("./routes/terbaru");
const pustakaRouter = require("./routes/pustaka");
const komikPopulerRoute = require("./routes/komik-populer");
const detailKomikRoute = require("./routes/detail-komik");
const bacaChapterRoute = require("./routes/baca-chapter");
const searchRoute = require("./routes/search");
const berwarnaRoute = require("./routes/berwarna");
const genreAll = require("./routes/genre-all");
const genreDetail = require("./routes/genre-detail");
const genreRekomendasi = require("./routes/genre-rekomendasi");

// Root route
app.get("/", (req, res) => {
  res.setHeader("Cache-Control", "no-cache");
  res.sendFile(path.join(__dirname, "frontend", "index.html"));
});

app.get("/image-proxy", async (req, res) => {
  try {
    let rawUrl = (req.query.url || "").trim();
    if (!rawUrl) {
      return res.status(400).json({ error: "Parameter url tidak boleh kosong." });
    }
    // thumbnail.komiku.to sering timeout/unreachable, redirect/ganti ke komiku.org
    rawUrl = rawUrl.replace(/thumbnail\.komiku\.to/gi, "thumbnail.komiku.org");

    const imageUrl = new URL(rawUrl);
    const requestedReferer = req.query.referer
      ? new URL(req.query.referer, "https://komiku.org/")
      : new URL("https://komiku.org/");
    const referer =
      requestedReferer.hostname === "komiku.org"
        ? requestedReferer.toString()
        : "https://komiku.org/";
    const isAllowedHost =
      /(^|\.)komiku\.(org|to|id|me|co)$/i.test(imageUrl.hostname);

    if (!isAllowedHost) {
      return res.status(400).json({ error: "Domain gambar tidak diizinkan." });
    }

    const upstream = await axios.get(imageUrl.toString(), {
      httpsAgent,
      responseType: "stream",
      timeout: 15000,
      headers: {
        ...requestHeaders,
        Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
        Referer: referer,
      },
    });

    res.setHeader("Content-Type", upstream.headers["content-type"] || "image/webp");
    res.setHeader("Cache-Control", "public, max-age=86400");
    upstream.data.pipe(res);
  } catch (error) {
    console.error("Gagal proxy gambar:", error.message);
    res.status(502).json({ error: "Gagal mengambil gambar dari sumber." });
  }
});

app.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

app.use("/rekomendasi", rekomendasiRoute);
app.use("/terbaru", terbaruRoute);
app.use("/pustaka", pustakaRouter);
app.use("/komik-populer", komikPopulerRoute);
app.use("/detail-komik", detailKomikRoute);
app.use("/baca-chapter", bacaChapterRoute);
app.use("/search", searchRoute);
app.use("/berwarna", berwarnaRoute);
app.use("/genre-all", genreAll);
app.use("/genre-rekomendasi", genreRekomendasi);
app.use("/genre", genreDetail);

app.listen(port, () => {
  console.log(`Server jalan di http://localhost:${port}`);
});

module.exports = app;
