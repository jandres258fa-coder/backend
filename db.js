import dotenv from "dotenv";
import pkg from "pg";

dotenv.config(); // 👈 Cargar variables antes de usarlas
const { Pool } = pkg;

// Crear el pool de conexión
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.NODE_ENV === "production"
      ? { rejectUnauthorized: false }
      : false,
});

// Verificar conexión al iniciar
pool
  .connect()
  .then((client) => {
    console.log("✅ Conexión exitosa a PostgreSQL");
    client.release(); // liberar el cliente al pool
  })
  .catch((err) => {
    console.error("❌ Error al conectar a PostgreSQL:", err.message);
  });

export default pool;
