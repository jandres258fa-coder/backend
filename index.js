// index.js — Backend del Proyecto: Slot Machine Online “Fruit Spin Challenge”
import jwt from "jsonwebtoken";
import express from "express";
import http from "http";
import { Server } from "socket.io";
import cors from "cors";
import pkg from "pg";
import bcrypt from "bcrypt";
const { Pool } = pkg;

// ===============================
// 🔧 CONFIGURACIÓN BASE
// ===============================
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "http://localhost:3000", // frontend
    methods: ["GET", "POST"],
  },
});

app.use(cors());
app.use(express.json());

// ===============================
// 🗃️ CONEXIÓN A POSTGRESQL
// ===============================
const pool = new Pool({
  user: "postgres",
  host: "localhost",
  database: "postgres",
  password: "12345678",
  port: 5432,
});

// ===============================
// 🎰 FRUTAS Y PESOS (probabilidades)
// ===============================
const fruits = [
  { name: "Cereza", emoji: "🍒", score: 100, weight: 30 },
  { name: "Limón", emoji: "🍋", score: 200, weight: 25 },
  { name: "Naranja", emoji: "🍊", score: 300, weight: 20 },
  { name: "Uva", emoji: "🍇", score: 500, weight: 15 },
  { name: "Sandía", emoji: "🍉", score: 800, weight: 8 },
  { name: "Trébol dorado", emoji: "🍀", score: 1000, weight: 2 },
]; //ingles

/**
 * Elige una fruta según probabilidad (peso)
 */
function randomFruit() {
  const total = fruits.reduce((sum, f) => sum + f.weight, 0);
  let r = Math.random() * total;
  for (const fruit of fruits) {
    if (r < fruit.weight) return fruit;
    r -= fruit.weight;
  }
}

/**
 * Genera un giro de 3 fruits
 */
export function spinReels() {
  const combo = [randomFruit(), randomFruit(), randomFruit()];
  return combo.map((f) => f.emoji);
}

// ===============================
// 🎲 FUNCIÓN: seleccionar fruta con peso
// ===============================
function obtenerFrutaAleatoria() {
  const totalPeso = fruits.reduce((acc, f) => acc + f.weight, 0);
  const random = Math.random() * totalPeso;
  let suma = 0;
  for (const f of fruits) {
    suma += f.weight;
    if (random <= suma) return f;
  }
  return fruits[0];
}

// ===============================
// 🧮 FUNCIÓN: calcular puntaje del giro
// ===============================
function calcularPuntaje(combinacion) {
  const [a, b, c] = combinacion;
  if (a === b && b === c) {
    // Jackpot
    if (a === "🍀") return 3000;
    return fruits.find((f) => f.emoji === a).score;
  } else if (a === b || a === c || b === c) {
    const fruta = [a, b, c].sort()[1];
    const base = fruits.find((f) => f.emoji === fruta)?.score || 0;
    return Math.floor(base * 0.25);
  } else {
    return 10;
  }
}

// GET DE AUTENTICACION
app.get("/api/me", async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) return res.status(401).json({ error: "No token" });

    const token = authHeader.split(" ")[1];
    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || "clave_secreta_dev"
    );

    const result = await pool.query("SELECT * FROM usuarios WHERE id=$1", [
      decoded.id,
    ]);
    if (result.rows.length === 0) {
      return res.status(404).json({ msg: "Usuario no encontrado" });
    }

    const usuario = result.rows[0];
    res.json(usuario);
  } catch (error) {
    res.status(401).json({ error: "Token inválido" });
  }
});

// ===============================
// 🧑‍💻 API REST: registro, login, ranking
// ===============================
app.post("/api/registro", async (req, res) => {
  const { nombre, correo, password } = req.body;
  try {
    const existe = await pool.query("SELECT * FROM usuarios WHERE correo=$1", [
      correo,
    ]);
    if (existe.rows.length > 0)
      return res.status(400).json({ msg: "Correo ya registrado" });
    await pool.query(
      "INSERT INTO usuarios (nombre, correo, password_hash, puntaje_total) VALUES ($1, $2, $3, 0)",
      [nombre, correo, password] // en producción: usar bcrypt
    );
    res.json({ msg: "Usuario registrado" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error en el servidor" });
  }
});

app.post("/api/login", async (req, res) => {
  const { correo, password } = req.body;

  try {
    // 1️⃣ Buscar el usuario por correo
    const result = await pool.query("SELECT * FROM usuarios WHERE correo=$1", [
      correo,
    ]);
    if (result.rows.length === 0) {
      return res.status(404).json({ msg: "Usuario no encontrado" });
    }

    const usuario = result.rows[0];

    // 2️⃣ Comparar contraseñas
    const match = await bcrypt.compare(password, usuario.password_hash);
    if (!match) {
      return res.status(400).json({ msg: "Contraseña incorrecta" });
    }

    // 3️⃣ Crear token JWT
    const token = jwt.sign(
      {
        id: usuario.id,
        nombre: usuario.nombre,
        correo: usuario.correo,
      },
      process.env.JWT_SECRET || "clave_secreta_dev", // Usa variable de entorno en producción
      { expiresIn: "2h" } // Expira en 2 horas
    );

    // 4️⃣ Retornar datos del usuario y token
    res.json({
      id: usuario.id,
      nombre: usuario.nombre,
      puntaje_total: usuario.puntaje_total,
      token,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error en el servidor" });
  }
});

app.get("/api/ranking", async (req, res) => {
  const result = await pool.query(
    "SELECT id, nombre, puntaje_total FROM usuarios ORDER BY puntaje_total DESC LIMIT 5"
  );
  res.json(result.rows);
});

// ===============================
// 🔁 SOCKET.IO - LÓGICA DE JUEGO
// ===============================
io.on("connection", (socket) => {
  console.log("🟢 Usuario conectado:", socket.id);

  socket.on("girar", async ({ usuarioId }) => {
    try {
      const combinacion = [
        obtenerFrutaAleatoria().emoji,
        obtenerFrutaAleatoria().emoji,
        obtenerFrutaAleatoria().emoji,
      ];
      const puntaje = calcularPuntaje(combinacion);
      let mensaje = `Ganaste +${puntaje} pts`;
      
      if (puntaje >= 3000) {
        mensaje = `🎉 ¡JACKPOT! ¡Increíble victoria! (+${puntaje} pts)`;
      } else if (puntaje >= 800) {
        mensaje = `🌟 ¡Gran victoria! (+${puntaje} pts)`;
      } else if (puntaje >= 300) {
        mensaje = `✨ ¡Buen tiro! (+${puntaje} pts)`;
      } else if (puntaje >= 100) {
        mensaje = `👍 ¡Pequeña victoria! (+${puntaje} pts)`;
      }

      // Actualizar DB
      await pool.query(
        "INSERT INTO giros (usuario_id, combinacion, puntaje_obtenido, fecha) VALUES ($1, $2, $3, NOW())",
        [usuarioId, combinacion, puntaje]
      );

      const user = await pool.query(
        "UPDATE usuarios SET puntaje_total = puntaje_total + $1 WHERE id=$2 RETURNING puntaje_total",
        [puntaje, usuarioId]
      );

      const total = user.rows[0].puntaje_total;

      // Emitir resultado al jugador
      socket.emit("resultadoGiro", { combinacion, mensaje, total });

      // Emitir jackpot si es necesario
      if (combinacion.every((f) => f === "🍀")) {
        io.emit(
          "jackpot",
          "🎉 ¡JACKPOT! Alguien consiguió tres tréboles dorados 🍀🍀🍀"
        );
      }

      // Actualizar ranking global
      const ranking = await pool.query(
        "SELECT nombre, puntaje_total FROM usuarios ORDER BY puntaje_total DESC LIMIT 5"
      );
      io.emit("rankingUpdate", ranking.rows);
    } catch (err) {
      console.error("Error en giro:", err);
    }
  });

  socket.on("disconnect", () => {
    console.log("🔴 Usuario desconectado:", socket.id);
  });
});

// ===============================
// 🚀 INICIO DEL SERVIDOR
// ===============================
const PORT = 4000;
server.listen(PORT, () =>
  console.log(`✅ Servidor “Fruit Spin Challenge” corriendo en puerto ${PORT}`)
);
