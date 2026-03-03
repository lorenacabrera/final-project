const express = require("express");
const pool = require("../db/pool");

const router = express.Router();

router.get("/", (req, res) => res.redirect("/login"));

router.get("/login", (req, res) => {
  res.render("login", { error: null });
});

router.post("/login", async (req, res) => {
  const { email, password } = req.body;

  try {
    // 1️ Buscar en administrador
    const [admins] = await pool.query(
      "SELECT id_admin, nombre, email FROM administrador WHERE email=? AND contrasena=? AND activo=1",
      [email, password]
    );

    if (admins.length) {
      req.session.user = {
        role: "admin",
        id_admin: admins[0].id_admin,
        nombre: admins[0].nombre,
        email: admins[0].email,
      };
      return res.redirect("/admin");
    }

    // 2️ Buscar en cliente
    const [clientes] = await pool.query(
      "SELECT id_cliente, nombre_empresa, email FROM cliente WHERE email=? AND contrasena=? AND activo=1",
      [email, password]
    );

    if (clientes.length) {
      req.session.user = {
        role: "cliente",
        id_cliente: clientes[0].id_cliente,
        nombre: clientes[0].nombre_empresa,
        email: clientes[0].email,
      };
      return res.redirect("/cliente");
    }

    //  No existe en ninguna tabla
    return res.render("login", { error: "Email o contraseña incorrectos." });

  } catch (err) {
    console.error(err);
    return res.render("login", { error: "Error interno del servidor." });
  }
});

router.get("/logout", (req, res) => {
  req.session.destroy(() => res.redirect("/login"));
});

module.exports = router;
