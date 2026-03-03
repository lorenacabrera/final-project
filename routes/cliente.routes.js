const express = require("express");
const pool = require("../db/pool");

const router = express.Router();

function requireCliente(req, res, next) {
  if (!req.session.user) return res.redirect("/login");
  if (req.session.user.role !== "cliente") return res.redirect("/login");
  next();
}

router.get("/", requireCliente, (req, res) => {
  res.render("cliente/dashboard", { user: req.session.user });
});

// Campañas del cliente
router.get("/campanas", requireCliente, async (req, res) => {
  const [campanas] = await pool.query(
    "SELECT * FROM campana WHERE id_cliente=? ORDER BY id_campana DESC",
    [req.session.user.id_cliente]
  );
  res.render("cliente/campanas", { user: req.session.user, campanas });
});

// Informes por campañas del cliente
router.get("/informes", requireCliente, async (req, res) => {
  const [informes] = await pool.query(
    `
    SELECT i.*, c.titulo
    FROM informe i
    JOIN campana c ON c.id_campana = i.id_campana
    WHERE c.id_cliente = ?
    ORDER BY i.id_informe DESC
  `,
    [req.session.user.id_cliente]
  );

  res.render("cliente/informes", { user: req.session.user, informes });
});

/**
 * CHAT (cola)
 * - El cliente siempre escribe a UNA conversación.
 * - Si no existe, se crea con id_admin = NULL (sin asignar).
 * - El primer admin que responda la “toma” (lo haremos en admin.routes.js).
 */
router.get("/conversacion", requireCliente, async (req, res) => {
  const id_cliente = req.session.user.id_cliente;

  // Busca la última conversación del cliente (asignada o sin asignar)
  const [rows] = await pool.query(
    `
    SELECT cv.*,
           a.nombre AS admin_nombre
    FROM conversacion cv
    LEFT JOIN administrador a ON a.id_admin = cv.id_admin
    WHERE cv.id_cliente = ?
    ORDER BY cv.fecha_ultimo_mensaje DESC
    LIMIT 1
    `,
    [id_cliente]
  );

  let conv = rows[0];

  // Si no existe, crear una “sin admin”
  if (!conv) {
    await pool.query(
      "INSERT INTO conversacion (fecha_ultimo_mensaje, id_cliente, id_admin) VALUES (NOW(), ?, NULL)",
      [id_cliente]
    );

    const [newRows] = await pool.query(
      `
      SELECT cv.*,
             a.nombre AS admin_nombre
      FROM conversacion cv
      LEFT JOIN administrador a ON a.id_admin = cv.id_admin
      WHERE cv.id_cliente = ?
      ORDER BY cv.id_conversacion DESC
      LIMIT 1
      `,
      [id_cliente]
    );

    conv = newRows[0];
  }

  // Mensajes
  const [mensajes] = await pool.query(
    `
    SELECT m.*,
           a.nombre AS admin_nombre,
           cl.nombre_empresa AS cliente_nombre
    FROM mensaje m
    LEFT JOIN administrador a ON a.id_admin = m.id_admin_emisor
    LEFT JOIN cliente cl ON cl.id_cliente = m.id_cliente_emisor
    WHERE m.id_conversacion = ?
    ORDER BY m.id_mensaje ASC
    `,
    [conv.id_conversacion]
  );

  // Si aún no hay admin asignado, mostramos algo bonito
  conv.admin_nombre = conv.admin_nombre || "Sin asignar (esperando a un admin)";

  res.render("cliente/conversacion", { user: req.session.user, conv, mensajes });
});

router.post("/conversacion/mensajes", requireCliente, async (req, res) => {
  const { id_conversacion, contenido } = req.body;

  const [[maxRow]] = await pool.query(
    "SELECT COALESCE(MAX(id_mensaje),0) AS maxId FROM mensaje WHERE id_conversacion=?",
    [id_conversacion]
  );
  const nextId = maxRow.maxId + 1;

  await pool.query(
    `INSERT INTO mensaje
     (id_conversacion, id_mensaje, contenido, fecha_envio, leido, id_admin_emisor, id_cliente_emisor)
     VALUES (?,?,?,?,0,NULL,?)`,
    [id_conversacion, nextId, contenido, new Date(), req.session.user.id_cliente]
  );

  await pool.query("UPDATE conversacion SET fecha_ultimo_mensaje=NOW() WHERE id_conversacion=?", [
    id_conversacion,
  ]);

  res.redirect("/cliente/conversacion");
});

module.exports = router;
