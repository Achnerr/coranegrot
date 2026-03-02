# MegaStore Global — Data Migration & REST API

A modern backend system that migrates a legacy flat-file (CSV) into a properly architected dual-database solution using **PostgreSQL** (relational) and **MongoDB** (NoSQL), exposed through a **RESTful API** built with **Express.js**.

---

## Tabla de Contenido

1. [Arquitectura General](#arquitectura-general)
2. [Justificacion del Modelo de Datos](#justificacion-del-modelo-de-datos)
3. [Estructura del Proyecto](#estructura-del-proyecto)
4. [Guia de Configuracion y Uso](#guia-de-configuracion-y-uso)
5. [Endpoints de la API](#endpoints-de-la-api)
6. [Guia de Migracion Masiva](#guia-de-migracion-masiva)
7. [Consultas de Inteligencia de Negocio](#consultas-de-inteligencia-de-negocio)
8. [Tecnologias Utilizadas](#tecnologias-utilizadas)

---

## Arquitectura General

```
CSV (archivo plano)
      │
      ▼
┌─────────────────────────────────────────────────────┐
│              Express.js REST API                     │
│  /api/migration  /api/products  /api/reports         │
└────────┬────────────────────────────┬────────────────┘
         │                            │
         ▼                            ▼
┌─────────────────┐        ┌─────────────────────┐
│   PostgreSQL     │        │     MongoDB          │
│ (Transaccional)  │        │  (Auditoria y Logs)  │
│                  │        │                      │
│ • categories     │        │ • audit_logs         │
│ • suppliers      │        │ • migration_logs     │
│ • products       │        │                      │
│ • customers      │        │                      │
│ • orders         │        │                      │
│ • order_items    │        │                      │
└─────────────────┘        └─────────────────────┘
```

---

## Justificacion del Modelo de Datos

### PostgreSQL — Por que relacional?

Los datos de negocio (clientes, productos, proveedores, ordenes) tienen **relaciones bien definidas** y requieren **transacciones ACID**, **integridad referencial** y **JOINs complejos** para reportes. Un motor relacional es la opcion natural.

#### Proceso de Normalizacion (1FN → 3FN)

**Punto de partida (0FN):** El CSV original tiene una fila plana por linea de orden, mezclando datos de cliente, producto, proveedor y transaccion — lleno de redundancia.

**1FN — Eliminar grupos repetitivos:**
- Cada celda tiene un valor atomico (ya se cumple en la estructura del CSV).
- Cada fila se identifica de forma unica por `(transaction_id, product_sku)`.

**2FN — Eliminar dependencias parciales:**
- `customer_name`, `customer_email`, `customer_address`, `customer_phone` dependen solo del cliente, no de la clave compuesta completa → extraidos a la tabla **`customers`**.
- `supplier_name`, `supplier_email` dependen solo del proveedor → extraidos a **`suppliers`**.
- `product_name`, `unit_price`, `product_category` dependen solo del `product_sku` → extraidos a **`products`**.

**3FN — Eliminar dependencias transitivas:**
- `product_category` es propiedad del producto, pero describe una *entidad categoria* → extraida a **`categories`** con su propia PK.
- Los campos `date` y `customer` dependen del `transaction_id` (cabecera de orden), no de las lineas individuales → extraidos a **`orders`**.
- Las lineas individuales (cantidad, precio unitario, total) forman la tabla **`order_items`**.

#### Esquema SQL Final (6 tablas, 3FN):

| Tabla | Proposito | Restriccion Clave |
|-------|-----------|-------------------|
| `categories` | Clasificacion de productos | `name UNIQUE` |
| `suppliers` | Datos maestros de proveedores | `email UNIQUE` |
| `products` | Catalogo de productos | `sku UNIQUE`, FK → categories, suppliers |
| `customers` | Datos maestros de clientes | `email UNIQUE` |
| `orders` | Cabeceras de transaccion | `transaction_code UNIQUE`, FK → customers |
| `order_items` | Lineas de detalle por orden | FK → orders, products |

### MongoDB — Por que NoSQL?

Dos colecciones se almacenan en MongoDB, cada una por una razon arquitectonica clara:

#### `audit_logs` — Por que snapshots embebidos?

- **Escritura frecuente, lectura infrecuente**: los logs de auditoria se agregan en cada DELETE pero rara vez se consultan masivamente.
- **Flexibilidad de esquema**: el campo `snapshot` almacena el estado completo de la entidad al momento de eliminarla. Como distintas entidades (productos, clientes) tienen estructuras diferentes, embeber el snapshot evita un esquema rigido.
- **Sin necesidad de JOINs**: al auditar, se necesita la foto completa en un solo documento — quien, que, cuando, y el registro eliminado completo. Embeber logra esto con una sola lectura.
- **Referenciar seria inutil**: el registro original de SQL se elimina, asi que una referencia (foreign key) apuntaria a nada.

#### `migration_logs` — Por que contadores embebidos?

- **Reporte autocontenido**: cada ejecucion de migracion es un solo documento con contadores insertados/omitidos por tabla, array de errores y tiempo.
- **Array de errores flexible**: cada migracion puede producir una cantidad variable de errores con estructuras diferentes — ideal para los arrays flexibles de MongoDB.
- **Sin relacion con otras entidades**: los logs de migracion son metadata operacional, no datos de negocio.

---

## Estructura del Proyecto

```
PruebaDB-master/
├── src/
│   ├── config/
│   │   ├── db.js                  # Pool de conexion PostgreSQL
│   │   └── mongo.js               # Conexion MongoDB/Mongoose
│   ├── models/
│   │   ├── AuditLog.js            # Esquema Mongoose para logs de auditoria
│   │   └── MigrationLog.js        # Esquema Mongoose para logs de migracion
│   ├── controllers/
│   │   ├── migrationController.js # Parseo de CSV y logica idempotente
│   │   ├── productController.js   # CRUD de productos + auditoria al eliminar
│   │   └── reportController.js    # Endpoints de consultas BI
│   ├── routes/
│   │   ├── migration.js
│   │   ├── products.js
│   │   └── reports.js
│   ├── middleware/
│   │   └── errorHandler.js
│   └── app.js                     # Punto de entrada
├── data/
│   └── AM-prueba-desempeno-data_m4.csv
├── sql/
│   └── schema.sql                 # DDL de referencia rapida
├── docs/
│   ├── AM-prueba-desempeno-data_m4.csv  # CSV de muestra
│   └── scripts/
│       ├── ddl.sql                # DDL completo con DROP + CREATE
│       └── mongo-validation.js    # Script de validacion MongoDB
├── postman/
│   └── MegaStore_Global.postman_collection.json
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

---

## Guia de Configuracion y Uso

### Prerequisitos

- **Node.js** >= 18.x
- **PostgreSQL** (local o Supabase)
- **MongoDB** (local o MongoDB Atlas)

---

### Paso 1 — Clonar el repositorio

```bash
git clone <url-del-repositorio>
cd PruebaDB-master
```

---

### Paso 2 — Instalar dependencias

```bash
npm install
```

---

### Paso 3 — Configurar variables de entorno

Copia el archivo de ejemplo y editalo con tus credenciales reales:

```bash
cp .env.example .env
```

Abre `.env` y completa los valores:

```env
PORT=3000

# PostgreSQL — pega tu connection string de Supabase o local
DATABASE_URL=postgresql://postgres:TU_PASSWORD@db.XXXX.supabase.co:5432/db_megastore_exam

# MongoDB Atlas — pega tu connection string de Atlas
MONGODB_URI=mongodb+srv://TU_USUARIO:TU_PASSWORD@cluster0.xxxxx.mongodb.net
MONGODB_DB=db_megastore_exam

# Ruta al archivo CSV
CSV_PATH=./data/AM-prueba-desempeno-data_m4.csv
```

**Si usas Supabase:**
1. Ve a tu proyecto en [supabase.com](https://supabase.com)
2. Settings → Database → Connection string (URI)
3. Copia la URI y reemplaza `[YOUR-PASSWORD]` con tu password

**Si usas MongoDB Atlas:**
1. Ve a tu cluster en [cloud.mongodb.com](https://cloud.mongodb.com)
2. Connect → Drivers → Copia la URI
3. Reemplaza `<username>` y `<password>`

---

### Paso 4 — Crear la base de datos en PostgreSQL

**Si usas Supabase:** la base de datos ya existe, no necesitas crearla.

**Si usas PostgreSQL local:**

```bash
psql -U postgres -c "CREATE DATABASE db_megastore_exam;"
```

> **Nota:** Las tablas se crean automaticamente al ejecutar la migracion (Paso 6). No necesitas correr el DDL manualmente. Si prefieres crearlas antes, puedes usar: `psql -U postgres -d db_megastore_exam -f docs/scripts/ddl.sql`

---

### Paso 5 — Iniciar el servidor

Modo desarrollo (con recarga automatica):

```bash
npm run dev
```

Modo produccion:

```bash
npm start
```

Deberias ver en la terminal:

```
MongoDB connected → db_megastore_exam
Server running on http://localhost:3000
```

Para verificar que el servidor esta corriendo, abre en tu navegador o en Postman:

```
GET http://localhost:3000/api/health
```

Respuesta esperada:

```json
{ "ok": true, "message": "MegaStore Global API is running" }
```

---

### Paso 6 — Ejecutar la migracion del CSV

En Postman, haz un **POST** sin body:

```
POST http://localhost:3000/api/migration
```

O desde la terminal:

```bash
curl -X POST http://localhost:3000/api/migration
```

Esto hace lo siguiente:
1. Crea las tablas en PostgreSQL si no existen
2. Lee el archivo CSV
3. Inserta categorias, proveedores, productos, clientes, ordenes y lineas de detalle
4. Guarda un log de la migracion en MongoDB

Respuesta esperada:

```json
{
  "ok": true,
  "message": "Migration success: 78 rows processed in 1234ms",
  "summary": {
    "inserted": {
      "categories": 3,
      "suppliers": 5,
      "products": 15,
      "customers": 9,
      "orders": 30,
      "order_items": 78
    },
    "skipped_duplicates": {
      "categories": 75,
      "suppliers": 73,
      "products": 63,
      "customers": 69,
      "orders": 48
    }
  },
  "errors_count": 0
}
```

> **Idempotencia:** Puedes ejecutar la migracion multiples veces sin crear duplicados. Las entidades maestras se detectan por su llave unica (email, SKU, nombre de categoria, codigo de transaccion).

---

### Paso 7 — Probar los endpoints

Importa la coleccion de Postman ubicada en `postman/MegaStore_Global.postman_collection.json` y prueba todos los endpoints.

---

## Endpoints de la API

### Health Check

| Metodo | Ruta | Descripcion |
|--------|------|-------------|
| GET | `/api/health` | Verificar estado del servidor |

### Migracion

| Metodo | Ruta | Descripcion |
|--------|------|-------------|
| POST | `/api/migration` | Ejecutar migracion del CSV (idempotente) |

### Productos (CRUD)

| Metodo | Ruta | Descripcion |
|--------|------|-------------|
| GET | `/api/products` | Listar todos los productos. Filtros: `?category=`, `?supplier=`, `?sort=price_asc\|price_desc` |
| GET | `/api/products/:id` | Obtener un producto por ID |
| POST | `/api/products` | Crear un producto nuevo |
| PUT | `/api/products/:id` | Actualizar un producto existente |
| DELETE | `/api/products/:id` | Eliminar un producto (guarda log de auditoria en MongoDB) |

**Ejemplo de body para crear/actualizar producto:**

```json
{
  "sku": "NEW-SKU-001",
  "name": "Producto Nuevo",
  "unit_price": 99000,
  "id_category": 1,
  "id_supplier": 1
}
```

**Ejemplo para eliminar con auditoria (header opcional):**

```
DELETE /api/products/1
Header: x-user: admin@megastore.com
```

### Reportes (Inteligencia de Negocio)

| Metodo | Ruta | Descripcion |
|--------|------|-------------|
| GET | `/api/reports/suppliers` | Analisis de proveedores: items vendidos y valor de inventario |
| GET | `/api/reports/customers/:id/history` | Historial completo de compras de un cliente |
| GET | `/api/reports/top-products?category=X` | Productos mas vendidos por categoria, ordenados por ingresos |
| GET | `/api/reports/audit-logs` | Consultar logs de auditoria. Filtros: `?entity=product`, `?action=DELETE` |

---

## Guia de Migracion Masiva

### Como funciona

1. **Crea las tablas** en PostgreSQL si no existen (`CREATE TABLE IF NOT EXISTS`).
2. **Parsea el CSV** usando la libreria `csv-parser` en modo streaming.
3. Para cada fila, aplica una estrategia **idempotente "get-or-create"**:
   - Busca si la entidad (categoria, proveedor, producto, cliente, orden) ya existe por su llave unica.
   - Si existe → la reutiliza (no la duplica).
   - Si no existe → la inserta y obtiene el nuevo ID.
4. **Las lineas de orden siempre se insertan** (representan items individuales).
5. **Guarda un log completo** de la migracion en MongoDB (insertados, omitidos, errores, duracion).

### Claves unicas para evitar duplicados

| Entidad | Campo unico |
|---------|-------------|
| Categories | `name` |
| Suppliers | `email` |
| Products | `sku` |
| Customers | `email` |
| Orders | `transaction_code` |

### Ejemplo

Si el cliente "Andres Lopez" aparece en 10 filas del CSV, el sistema:
- Crea **1 solo registro** en `customers`
- Vincula las **10 ordenes** a ese mismo cliente

---

## Consultas de Inteligencia de Negocio

### 1. Analisis de Proveedores

> "Necesito saber que proveedores nos han vendido mas productos (en cantidad de items) y cual es el valor total del inventario asociado a cada uno."

```
GET /api/reports/suppliers
```

Usa `JOIN` entre `suppliers → products → order_items` con `GROUP BY` y `SUM`.

### 2. Historial del Cliente

> "Quiero ver el historial de compras de un cliente especifico, detallando productos, fechas y el total gastado en cada transaccion."

```
GET /api/reports/customers/1/history
```

Retorna una respuesta estructurada con ordenes anidadas y lineas de detalle usando `JOIN` entre `customers → orders → order_items → products → categories`.

### 3. Productos Estrella por Categoria

> "Genera un listado de los productos mas vendidos dentro de una categoria especifica, ordenados por ingresos generados."

```
GET /api/reports/top-products?category=Electronics
GET /api/reports/top-products?category=Accessories
GET /api/reports/top-products?category=Home
```

Agrupa por producto y suma cantidades/ingresos, filtrado por nombre de categoria.

### 4. Logs de Auditoria

> "Mostrar todos los registros de auditoria de eliminaciones."

```
GET /api/reports/audit-logs?entity=product&action=DELETE
```

Consulta la coleccion `audit_logs` en MongoDB.

---

## Tecnologias Utilizadas

| Tecnologia | Uso |
|------------|-----|
| Node.js | Runtime |
| Express.js | Framework HTTP |
| PostgreSQL | Base de datos relacional (datos transaccionales) |
| MongoDB | Base de datos NoSQL (logs de auditoria y migracion) |
| Mongoose | ODM para MongoDB |
| pg (node-postgres) | Cliente de PostgreSQL |
| csv-parser | Parser de CSV en streaming |
| dotenv | Manejo de variables de entorno |
| cors | Cross-Origin Resource Sharing |

---

## Instalacion de Motores en Ubuntu (Referencia)

```bash
# Node.js 18+
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt install -y nodejs

# PostgreSQL
sudo apt install -y postgresql postgresql-contrib
sudo systemctl start postgresql
sudo -u postgres psql -c "CREATE DATABASE db_megastore_exam;"

# MongoDB 7.0
sudo apt install -y gnupg curl
curl -fsSL https://www.mongodb.org/static/pgp/server-7.0.asc | sudo gpg -o /usr/share/keyrings/mongodb-server-7.0.gpg --dearmor
echo "deb [ signed-by=/usr/share/keyrings/mongodb-server-7.0.gpg ] https://repo.mongodb.org/apt/ubuntu jammy/mongodb-org/7.0 multiverse" | sudo tee /etc/apt/sources.list.d/mongodb-org-7.0.list
sudo apt update && sudo apt install -y mongodb-org
sudo systemctl start mongod
```
