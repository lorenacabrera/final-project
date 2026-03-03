const express = require("express");
const session = require("express-session");
require("dotenv").config();

const authRoutes = require("./routes/auth.routes");
const adminRoutes = require("./routes/admin.routes");
const clienteRoutes = require("./routes/cliente.routes");

const app = express();

// Body
app.use(express.urlencoded({ extended: false }));
app.use(express.json());

// Session
app.use(
  session({
    secret: process.env.SESSION_SECRET || "secret",
    resave: false,
    saveUninitialized: false,
  })
);

// Views + static
app.set("view engine", "ejs");
app.use(express.static("public"));

// ✅ IMPORTANTE: servir uploads (fotos + videos)
app.use("/uploads", express.static("public/uploads"));

// Routes
app.use("/", authRoutes);
app.use("/admin", adminRoutes);
app.use("/cliente", clienteRoutes);

// Home redirect
app.get("/home", (req, res) => {
  if (!req.session.user) return res.redirect("/login");
  if (req.session.user.role === "admin") return res.redirect("/admin");
  return res.redirect("/cliente");
});

const PORT = 3000;
app.listen(PORT, () => console.log(`Servidor en http://localhost:${PORT}`));
