const express = require("express");
const pool = require("../db/pool");
const { uploadClienteFoto } = require("../middleware/uploadCliente");
const { uploadVideoCampana } = require("../middleware/uploadVideoCampana");
const { uploadInforme } = require("../middleware/uploadInforme");
const fs = require("fs");
const path = require("path");

const router = express.Router();

function requireAdmin(req, res, next) {
  if (!req.session.user) return res.redirect("/login");
  if (req.session.user.role !== "admin") return res.redirect("/login");
  next();
}

/* =========================
   DASHBOARD
========================= */
router.get("/", requireAdmin, async (req, res) => {
  try {
    const adminId = req.session.user.id_admin;

    const [[clientesCount]] = await pool.query(
      "SELECT COUNT(*) AS total FROM cliente WHERE activo=1"
    );
    const [[campanasCount]] = await pool.query(
      "SELECT COUNT(*) AS total FROM campana"
    );
    const [[campanasActivasCount]] = await pool.query(
      "SELECT COUNT(*) AS total FROM campana WHERE estado IS NOT NULL AND LOWER(estado)='activa'"
    );
    const [[presupuestoTotalRow]] = await pool.query(
      "SELECT COALESCE(SUM(presupuesto),0) AS total FROM campana"
    );
    const [[informesCount]] = await pool.query(
      "SELECT COUNT(*) AS total FROM informe"
    );
    const [[convsCount]] = await pool.query(
      "SELECT COUNT(*) AS total FROM conversacion WHERE id_admin=?",
      [adminId]
    );
    const [[noLeidosRow]] = await pool.query(
      `SELECT COUNT(*) AS total
       FROM mensaje m
       JOIN conversacion cv ON cv.id_conversacion = m.id_conversacion
       WHERE cv.id_admin=? AND m.leido=0 AND m.id_cliente_emisor IS NOT NULL`,
      [adminId]
    );

    const [[ultimoCliente]] = await pool.query(
      "SELECT nombre_empresa, fecha_registro FROM cliente WHERE activo=1 ORDER BY id_cliente DESC LIMIT 1"
    );
    const [[ultimaCampana]] = await pool.query(
      "SELECT titulo, estado, fecha_inicio, fecha_fin FROM campana ORDER BY id_campana DESC LIMIT 1"
    );
    const [[ultimoInforme]] = await pool.query(
      `SELECT i.nombre_archivo, i.fecha_subida, c.titulo AS campana_titulo
       FROM informe i
       JOIN campana c ON c.id_campana = i.id_campana
       ORDER BY i.id_informe DESC
       LIMIT 1`
    );

    res.render("admin/dashboard", {
      user: req.session.user,
      stats: {
        clientes: clientesCount.total,
        campanas: campanasCount.total,
        campanasActivas: campanasActivasCount.total,
        informes: informesCount.total,
        conversaciones: convsCount.total,
        mensajesNoLeidos: noLeidosRow.total,
        presupuestoTotal: Number(presupuestoTotalRow.total || 0),
      },
      recent: {
        ultimoCliente: ultimoCliente || null,
        ultimaCampana: ultimaCampana || null,
        ultimoInforme: ultimoInforme || null,
      },
    });
  } catch (err) {
    console.error(err);
    res.render("admin/dashboard", { user: req.session.user, stats: null, recent: null });
  }
});

/* =========================
   ADMINISTRADORES (listar + crear + editar + borrar lógico)
   RUTAS:
   - GET  /admin/administradores
   - POST /admin/administradores
   - GET  /admin/administradores/:id/editar
   - POST /admin/administradores/:id/editar
   - POST /admin/administradores/:id/eliminar
========================= */
router.get("/administradores", requireAdmin, async (req, res) => {
  try {
    // si añadiste "activo" con ALTER TABLE, esto va perfecto
    const [admins] = await pool.query(
      "SELECT id_admin, nombre, email, fecha_creacion, activo FROM administrador WHERE activo=1 ORDER BY id_admin DESC"
    );

    const flash = req.session.flash || null;
    delete req.session.flash;

    res.render("admin/administradores", { user: req.session.user, admins, flash });
  } catch (err) {
    console.error(err);
    // fallback si todavía no existe la columna activo
    const [admins] = await pool.query(
      "SELECT id_admin, nombre, email, fecha_creacion, 1 AS activo FROM administrador ORDER BY id_admin DESC"
    );

    const flash = req.session.flash || null;
    delete req.session.flash;

    res.render("admin/administradores", { user: req.session.user, admins, flash });
  }
});

router.post("/administradores", requireAdmin, async (req, res) => {
  try {
    const { nombre, email, contrasena } = req.body || {};

    if (!nombre || !email || !contrasena) {
      req.session.flash = { type: "danger", message: "Faltan campos obligatorios (nombre, email o contraseña)." };
      return res.redirect("/admin/administradores#nuevoAdmin");
    }

    // Evita duplicados por email 
    const [exist] = await pool.query("SELECT id_admin FROM administrador WHERE email=?", [email]);
    if (exist.length) {
      req.session.flash = { type: "danger", message: "Ya existe un administrador con ese email." };
      return res.redirect("/admin/administradores#nuevoAdmin");
    }

    // intento insertar con activo; si falla, inserto sin activo
    try {
      await pool.query(
        `INSERT INTO administrador (nombre, email, contrasena, fecha_creacion, activo)
         VALUES (?,?,?,CURDATE(),1)`,
        [nombre, email, contrasena]
      );
    } catch (e) {
      await pool.query(
        `INSERT INTO administrador (nombre, email, contrasena, fecha_creacion)
         VALUES (?,?,?,CURDATE())`,
        [nombre, email, contrasena]
      );
    }

    req.session.flash = { type: "success", message: "Administrador creado ✅" };
    res.redirect("/admin/administradores");
  } catch (err) {
    console.error(err);
    req.session.flash = { type: "danger", message: "Error creando administrador ❌" };
    res.redirect("/admin/administradores");
  }
});

router.get("/administradores/:id/editar", requireAdmin, async (req, res) => {
  try {
    const id = req.params.id;

    const [[admin]] = await pool.query(
      "SELECT id_admin, nombre, email, fecha_creacion, activo FROM administrador WHERE id_admin=?",
      [id]
    );
    if (!admin) return res.redirect("/admin/administradores");

    const flash = req.session.flash || null;
    delete req.session.flash;

    res.render("admin/administrador_editar", { user: req.session.user, admin, flash });
  } catch (err) {
    console.error(err);
    res.redirect("/admin/administradores");
  }
});

router.post("/administradores/:id/editar", requireAdmin, async (req, res) => {
  try {
    const id = req.params.id;
    const { nombre, email, contrasena } = req.body || {};

    if (!nombre || !email) {
      req.session.flash = { type: "danger", message: "Nombre y email son obligatorios." };
      return res.redirect(`/admin/administradores/${id}/editar`);
    }

    // si cambian el email, compruebo que no exista ya en otro admin
    const [exist] = await pool.query(
      "SELECT id_admin FROM administrador WHERE email=? AND id_admin<>?",
      [email, id]
    );
    if (exist.length) {
      req.session.flash = { type: "danger", message: "Ese email ya está usado por otro administrador." };
      return res.redirect(`/admin/administradores/${id}/editar`);
    }

    if (contrasena && contrasena.trim() !== "") {
      await pool.query(
        "UPDATE administrador SET nombre=?, email=?, contrasena=? WHERE id_admin=?",
        [nombre, email, contrasena, id]
      );
    } else {
      await pool.query(
        "UPDATE administrador SET nombre=?, email=? WHERE id_admin=?",
        [nombre, email, id]
      );
    }

    req.session.flash = { type: "success", message: "Administrador actualizado ✅" };
    res.redirect("/admin/administradores");
  } catch (err) {
    console.error(err);
    req.session.flash = { type: "danger", message: "Error actualizando administrador ❌" };
    res.redirect(`/admin/administradores/${req.params.id}/editar`);
  }
});

router.post("/administradores/:id/eliminar", requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);

    // no te deja borrar a ti mismo
    if (req.session.user?.id_admin && Number(req.session.user.id_admin) === id) {
      req.session.flash = { type: "danger", message: "No puedes eliminar tu propia cuenta estando logueado." };
      return res.redirect("/admin/administradores");
    }

    // borrado lógico si existe 'activo', si no existe -> borrado físico
    try {
      await pool.query("UPDATE administrador SET activo=0 WHERE id_admin=?", [id]);
    } catch (e) {
      await pool.query("DELETE FROM administrador WHERE id_admin=?", [id]);
    }

    req.session.flash = { type: "success", message: "Administrador eliminado ✅" };
    res.redirect("/admin/administradores");
  } catch (err) {
    console.error(err);
    req.session.flash = { type: "danger", message: "No se pudo eliminar el administrador ❌" };
    res.redirect("/admin/administradores");
  }
});

/* =========================
   CLIENTES
========================= */
router.get("/clientes", requireAdmin, async (req, res) => {
  const [clientes] = await pool.query(
    "SELECT * FROM cliente WHERE activo=1 ORDER BY id_cliente DESC"
  );
  res.render("admin/clientes", { user: req.session.user, clientes });
});

router.post(
  "/clientes",
  requireAdmin,
  uploadClienteFoto.single("foto"),
  async (req, res) => {
    try {
      const body = req.body || {};
      const { nombre_empresa, persona_contacto, telefono, email, contrasena } = body;

      if (!nombre_empresa || !email || !contrasena) {
        return res.status(400).send("Faltan campos obligatorios (empresa, email o contraseña).");
      }

      const foto = req.file ? `/uploads/clientes/${req.file.filename}` : null;

      await pool.query(
        `INSERT INTO cliente (nombre_empresa, persona_contacto, telefono, email, contrasena, fecha_registro, foto, activo)
         VALUES (?,?,?,?,?,CURDATE(),?,1)`,
        [nombre_empresa, persona_contacto || null, telefono || null, email, contrasena, foto]
      );

      res.redirect("/admin/clientes");
    } catch (err) {
      console.error(err);
      res.status(500).send("Error creando cliente");
    }
  }
);

router.get("/clientes/:id/editar", requireAdmin, async (req, res) => {
  const id = req.params.id;
  const [[cliente]] = await pool.query("SELECT * FROM cliente WHERE id_cliente=?", [id]);
  if (!cliente) return res.redirect("/admin/clientes");
  res.render("admin/cliente_editar", { user: req.session.user, cliente });
});

router.post(
  "/clientes/:id/editar",
  requireAdmin,
  uploadClienteFoto.single("foto"),
  async (req, res) => {
    try {
      const id = req.params.id;
      const body = req.body || {};
      const { nombre_empresa, persona_contacto, telefono, email } = body;

      if (!nombre_empresa || !email) {
        return res.status(400).send("Faltan campos obligatorios (empresa o email).");
      }

      const [[old]] = await pool.query("SELECT foto FROM cliente WHERE id_cliente=?", [id]);
      const foto = req.file ? `/uploads/clientes/${req.file.filename}` : (old?.foto || null);

      await pool.query(
        `UPDATE cliente
         SET nombre_empresa=?, persona_contacto=?, telefono=?, email=?, foto=?
         WHERE id_cliente=?`,
        [nombre_empresa, persona_contacto || null, telefono || null, email, foto, id]
      );

      res.redirect("/admin/clientes");
    } catch (err) {
      console.error(err);
      res.status(500).send("Error editando cliente");
    }
  }
);

router.post("/clientes/:id/eliminar", requireAdmin, async (req, res) => {
  try {
    const id = req.params.id;
    await pool.query("UPDATE cliente SET activo=0 WHERE id_cliente=?", [id]);
    res.redirect("/admin/clientes");
  } catch (err) {
    console.error(err);
    res.status(500).send("Error eliminando cliente");
  }
});

/* =========================
   CAMPAÑAS (listar + crear)
========================= */
router.get("/campanas", requireAdmin, async (req, res) => {
  const [campanas] = await pool.query(`
    SELECT c.*, cl.nombre_empresa, cl.foto AS cliente_foto
    FROM campana c
    JOIN cliente cl ON cl.id_cliente = c.id_cliente
    ORDER BY c.id_campana DESC
  `);

  const [clientes] = await pool.query(
    "SELECT id_cliente, nombre_empresa FROM cliente WHERE activo=1 ORDER BY nombre_empresa"
  );

  const flash = req.session.flash || null;
  delete req.session.flash;

  res.render("admin/campanas", { user: req.session.user, campanas, clientes, flash });
});

router.post("/campanas", requireAdmin, uploadVideoCampana.single("video"), async (req, res) => {
  try {
    const { titulo, descripcion, estado, fecha_inicio, fecha_fin, presupuesto, id_cliente, video_url } = req.body;

    const videoFinal = req.file ? `/uploads/videos/${req.file.filename}` : (video_url || null);

    await pool.query(
      `INSERT INTO campana (titulo, descripcion, estado, fecha_inicio, fecha_fin, presupuesto, id_cliente, id_admin_creador, video_url)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        titulo,
        descripcion || null,
        estado || null,
        fecha_inicio || null,
        fecha_fin || null,
        presupuesto || null,
        id_cliente,
        req.session.user.id_admin,
        videoFinal,
      ]
    );

    req.session.flash = { type: "success", message: "Campaña añadida con éxito ✅" };
    res.redirect("/admin/campanas");
  } catch (err) {
    console.error(err);
    res.status(500).send("Error creando campaña");
  }
});

/* =========================
   DETALLE CAMPAÑA + EDITAR + BORRAR
========================= */
router.get("/campanas/:id", requireAdmin, async (req, res) => {
  const id = req.params.id;

  const [[campana]] = await pool.query(
    `SELECT c.*, cl.nombre_empresa, cl.persona_contacto, cl.telefono, cl.email,
            cl.foto AS cliente_foto
     FROM campana c
     JOIN cliente cl ON cl.id_cliente = c.id_cliente
     WHERE c.id_campana = ?`,
    [id]
  );

  if (!campana) return res.redirect("/admin/campanas");

  const [clientes] = await pool.query(
    "SELECT id_cliente, nombre_empresa FROM cliente WHERE activo=1 ORDER BY nombre_empresa"
  );

  const flash = req.session.flash || null;
  delete req.session.flash;

  res.render("admin/campana_detalle", { user: req.session.user, campana, clientes, flash });
});

router.post("/campanas/:id/editar", requireAdmin, uploadVideoCampana.single("video"), async (req, res) => {
  try {
    const id = req.params.id;

    const {
      titulo,
      descripcion,
      estado,
      fecha_inicio,
      fecha_fin,
      presupuesto,
      id_cliente,
      video_url,
      quitar_video,
    } = req.body;

    if (!titulo || !id_cliente) {
      req.session.flash = { type: "danger", message: "Faltan campos obligatorios (título o cliente)." };
      return res.redirect(`/admin/campanas/${id}#editarCampana`);
    }

    const [[old]] = await pool.query("SELECT video_url FROM campana WHERE id_campana=?", [id]);
    let videoFinal = old?.video_url || null;

    if (quitar_video) {
      videoFinal = null;
    } else {
      if (req.file) {
        videoFinal = `/uploads/videos/${req.file.filename}`;
      } else if (typeof video_url === "string" && video_url.trim() !== "") {
        videoFinal = video_url.trim();
      }
    }

    await pool.query(
      `UPDATE campana
       SET titulo=?,
           descripcion=?,
           estado=?,
           fecha_inicio=?,
           fecha_fin=?,
           presupuesto=?,
           id_cliente=?,
           video_url=?
       WHERE id_campana=?`,
      [
        titulo,
        descripcion || null,
        estado || null,
        fecha_inicio || null,
        fecha_fin || null,
        (presupuesto === "" || presupuesto === undefined) ? null : presupuesto,
        id_cliente,
        videoFinal,
        id,
      ]
    );

    req.session.flash = { type: "success", message: "Cambios guardados ✅" };
    res.redirect(`/admin/campanas/${id}`);
  } catch (err) {
    console.error(err);
    req.session.flash = { type: "danger", message: "Error guardando cambios ❌" };
    res.redirect(`/admin/campanas/${req.params.id}`);
  }
});

router.post("/campanas/:id/eliminar", requireAdmin, async (req, res) => {
  try {
    const id = req.params.id;

    await pool.query("DELETE FROM informe WHERE id_campana=?", [id]);
    await pool.query("DELETE FROM campana WHERE id_campana=?", [id]);

    req.session.flash = { type: "success", message: "Campaña eliminada ✅" };
    res.redirect("/admin/campanas");
  } catch (err) {
    console.error(err);
    req.session.flash = { type: "danger", message: "No se pudo borrar la campaña (¿tiene datos relacionados?)" };
    res.redirect(`/admin/campanas/${req.params.id}`);
  }
});

/* =========================
   INFORMES (PRO: subida real + ver/descargar + borrar)
========================= */
router.get("/informes", requireAdmin, async (req, res) => {
  const [campanas] = await pool.query("SELECT id_campana, titulo FROM campana ORDER BY id_campana DESC");

  const [informes] = await pool.query(`
    SELECT i.*, c.titulo
    FROM informe i
    JOIN campana c ON c.id_campana = i.id_campana
    ORDER BY i.id_informe DESC
  `);

  const flash = req.session.flash || null;
  delete req.session.flash;

  res.render("admin/informes", { user: req.session.user, campanas, informes, flash });
});

router.post("/informes", requireAdmin, uploadInforme.single("archivo"), async (req, res) => {
  try {
    const { id_campana, nombre_archivo } = req.body;

    if (!id_campana || !nombre_archivo) {
      req.session.flash = { type: "danger", message: "Faltan campos obligatorios (campaña o nombre)." };
      return res.redirect("/admin/informes");
    }

    if (!req.file) {
      req.session.flash = { type: "danger", message: "Tienes que subir un archivo (PDF o imagen)." };
      return res.redirect("/admin/informes");
    }

    const ruta_archivo = `/uploads/informes/${req.file.filename}`;

    await pool.query(
      "INSERT INTO informe (nombre_archivo, ruta_archivo, fecha_subida, id_campana) VALUES (?,?,CURDATE(),?)",
      [nombre_archivo, ruta_archivo, id_campana]
    );

    req.session.flash = { type: "success", message: "Informe subido con éxito ✅" };
    res.redirect("/admin/informes");
  } catch (err) {
    console.error(err);
    req.session.flash = { type: "danger", message: "Error subiendo informe ❌" };
    res.redirect("/admin/informes");
  }
});

router.post("/informes/:id/eliminar", requireAdmin, async (req, res) => {
  try {
    const id = req.params.id;

    const [[row]] = await pool.query("SELECT ruta_archivo FROM informe WHERE id_informe=?", [id]);
    await pool.query("DELETE FROM informe WHERE id_informe=?", [id]);

    const ruta = row?.ruta_archivo || "";
    if (ruta.startsWith("/uploads/informes/")) {
      const abs = path.join(process.cwd(), "public", ruta);
      fs.unlink(abs, () => {});
    }

    req.session.flash = { type: "success", message: "Informe eliminado ✅" };
    res.redirect("/admin/informes");
  } catch (err) {
    console.error(err);
    req.session.flash = { type: "danger", message: "No se pudo eliminar el informe ❌" };
    res.redirect("/admin/informes");
  }
});

/* =========================
   CONVERSACIONES (cola + asignación al responder)
========================= */

// Lista: conversaciones del admin + las que están “sin asignar”
router.get("/conversaciones", requireAdmin, async (req, res) => {
  const adminId = req.session.user.id_admin;

  const [convs] = await pool.query(
    `
    SELECT cv.*,
           cl.nombre_empresa,
           a.nombre AS admin_nombre
    FROM conversacion cv
    JOIN cliente cl ON cl.id_cliente = cv.id_cliente
    LEFT JOIN administrador a ON a.id_admin = cv.id_admin
    WHERE (cv.id_admin = ? OR cv.id_admin IS NULL)
    ORDER BY (cv.id_admin IS NULL) DESC, cv.fecha_ultimo_mensaje DESC
    `,
    [adminId]
  );

  const [clientes] = await pool.query(
    "SELECT id_cliente, nombre_empresa FROM cliente WHERE activo=1 ORDER BY nombre_empresa"
  );

  res.render("admin/conversaciones", { user: req.session.user, convs, clientes });
});

// Crear conversación manual (opcional) -> también sin asignar o asignada a este admin.
// Yo lo dejo asignado a este admin, porque si el admin la crea es porque la va a llevar.
router.post("/conversaciones", requireAdmin, async (req, res) => {
  const { id_cliente } = req.body;
  const adminId = req.session.user.id_admin;

  // Si ya existe una conversación del cliente sin asignar o asignada a este admin, no duplicar
  const [exist] = await pool.query(
    "SELECT id_conversacion FROM conversacion WHERE id_cliente=? AND (id_admin=? OR id_admin IS NULL) LIMIT 1",
    [id_cliente, adminId]
  );

  if (!exist.length) {
    await pool.query(
      "INSERT INTO conversacion (fecha_ultimo_mensaje, id_cliente, id_admin) VALUES (NOW(), ?, ?)",
      [id_cliente, adminId]
    );
  }

  res.redirect("/admin/conversaciones");
});

// Ver conversación:
// - Permitimos verla si es del admin, o si está sin asignar (para que el primero que responda la “tome”)
router.get("/conversaciones/:id", requireAdmin, async (req, res) => {
  const id = req.params.id;
  const adminId = req.session.user.id_admin;

  const [[conv]] = await pool.query(
    `
    SELECT cv.*,
           cl.nombre_empresa,
           a.nombre AS admin_nombre
    FROM conversacion cv
    JOIN cliente cl ON cl.id_cliente=cv.id_cliente
    LEFT JOIN administrador a ON a.id_admin = cv.id_admin
    WHERE cv.id_conversacion=? AND (cv.id_admin=? OR cv.id_admin IS NULL)
    `,
    [id, adminId]
  );
  if (!conv) return res.redirect("/admin/conversaciones");

  const [mensajes] = await pool.query(
    `
    SELECT m.*,
           a.nombre AS admin_nombre,
           cl.nombre_empresa AS cliente_nombre
    FROM mensaje m
    LEFT JOIN administrador a ON a.id_admin = m.id_admin_emisor
    LEFT JOIN cliente cl ON cl.id_cliente = m.id_cliente_emisor
    WHERE m.id_conversacion=?
    ORDER BY m.id_mensaje ASC
    `,
    [id]
  );

  conv.admin_nombre = conv.admin_nombre || "Sin asignar";

  res.render("admin/conversacion", { user: req.session.user, conv, mensajes });
});

// Enviar mensaje (AQUÍ SE ASIGNA la conversación si estaba sin admin)
router.post("/conversaciones/:id/mensajes", requireAdmin, async (req, res) => {
  const id_conversacion = req.params.id;
  const { contenido } = req.body;
  const adminId = req.session.user.id_admin;

  // 1) Verificar que la conversación existe y se puede tomar
  const [[conv]] = await pool.query(
    "SELECT id_conversacion, id_admin FROM conversacion WHERE id_conversacion=?",
    [id_conversacion]
  );
  if (!conv) return res.redirect("/admin/conversaciones");

  // Si ya está asignada a otro admin => no permitir
  if (conv.id_admin !== null && Number(conv.id_admin) !== Number(adminId)) {
    return res.status(403).send("Esta conversación ya está asignada a otro administrador.");
  }

  // 2) Si está sin asignar, asignarla AL PRIMER ADMIN QUE RESPONDE
  if (conv.id_admin === null) {
    await pool.query("UPDATE conversacion SET id_admin=? WHERE id_conversacion=? AND id_admin IS NULL", [
      adminId,
      id_conversacion,
    ]);
  }

  // 3) Insertar mensaje con id incremental
  const [[maxRow]] = await pool.query(
    "SELECT COALESCE(MAX(id_mensaje),0) AS maxId FROM mensaje WHERE id_conversacion=?",
    [id_conversacion]
  );
  const nextId = maxRow.maxId + 1;

  await pool.query(
    `INSERT INTO mensaje
     (id_conversacion, id_mensaje, contenido, fecha_envio, leido, id_admin_emisor, id_cliente_emisor)
     VALUES (?,?,?,?,0,?,NULL)`,
    [id_conversacion, nextId, contenido, new Date(), adminId]
  );

  await pool.query("UPDATE conversacion SET fecha_ultimo_mensaje=NOW() WHERE id_conversacion=?", [id_conversacion]);

  res.redirect(`/admin/conversaciones/${id_conversacion}`);
});


/* Captura errores Multer */
router.use((err, req, res, next) => {
  if (err) {
    console.error("UPLOAD ERROR:", err.message);
    return res.status(400).send("Error subiendo archivo: " + err.message);
  }
  next();
});

module.exports = router;
