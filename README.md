# MegaStore Global — Data Migration & REST API

A modern backend system that migrates a legacy flat-file (CSV) into a properly architected dual-database solution using **PostgreSQL** (relational) and **MongoDB** (NoSQL), exposed through a **RESTful API** built with **Express.js**.

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Data Model Justification](#data-model-justification)
3. [Project Structure](#project-structure)
4. [Setup & Installation](#setup--installation)
5. [Running the Project](#running-the-project)
6. [API Endpoints](#api-endpoints)
7. [Migration Guide](#migration-guide)
8. [Business Intelligence Queries](#business-intelligence-queries)
9. [Technologies Used](#technologies-used)

---

## Architecture Overview

```
CSV (flat file)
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
│ (Transactional)  │        │  (Audit & Logs)      │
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

## Data Model Justification

### PostgreSQL — Why Relational?

The core business data (customers, products, suppliers, orders) has **well-defined relationships** and requires **ACID transactions**, **referential integrity**, and **complex joins** for reporting. A relational engine is the natural fit.

#### Normalization Process (1NF → 3NF)

**Starting Point (0NF):** The original CSV has a single flat row per order line item, mixing customer, product, supplier, and transaction data — full of redundancy.

**1NF — Eliminate repeating groups:**
- Each cell holds a single atomic value (already satisfied by the CSV structure).
- Every row is uniquely identifiable by `(transaction_id, product_sku)`.

**2NF — Remove partial dependencies:**
- `customer_name`, `customer_email`, `customer_address`, `customer_phone` depend only on the customer, not on the full composite key → extracted to **`customers`** table.
- `supplier_name`, `supplier_email` depend only on the supplier → extracted to **`suppliers`** table.
- `product_name`, `unit_price`, `product_category` depend only on `product_sku` → extracted to **`products`** table.

**3NF — Remove transitive dependencies:**
- `product_category` is a property of the product, but it describes a *category entity* → extracted to **`categories`** table with its own PK.
- The `date` and `customer` fields depend on the `transaction_id` (order header), not on individual line items → extracted to **`orders`** table.
- Individual line items (quantity, unit_price at purchase time, total) form the **`order_items`** junction table.

#### Final SQL Schema (6 tables, 3NF):

| Table | Purpose | Key Constraint |
|-------|---------|---------------|
| `categories` | Product classification | `name UNIQUE` |
| `suppliers` | Vendor master data | `email UNIQUE` |
| `products` | Product catalog | `sku UNIQUE`, FK → categories, suppliers |
| `customers` | Customer master data | `email UNIQUE` |
| `orders` | Transaction headers | `transaction_code UNIQUE`, FK → customers |
| `order_items` | Line items per order | FK → orders, products |

### MongoDB — Why NoSQL?

Two collections are stored in MongoDB, each for a clear architectural reason:

#### `audit_logs` — Why embedded snapshots?

- **Write-heavy, read-infrequent**: audit logs are appended on every DELETE but rarely queried in bulk.
- **Schema flexibility**: the `snapshot` field stores the full entity state at deletion time. Since different entities (products, customers) have different shapes, embedding the snapshot avoids a rigid schema.
- **No JOINs needed**: when auditing, you want the complete picture in a single document — the who, what, when, and the full deleted record. Embedding achieves this with a single read.
- **Referencing would be useless**: the original SQL record is deleted, so a reference (foreign key) to it would point to nothing.

#### `migration_logs` — Why embedded counters?

- **Self-contained execution report**: each migration run is a single document containing inserted/skipped counts per table, errors array, and timing.
- **Flexible error array**: each migration may produce a variable number of errors with different structures — a natural fit for MongoDB's flexible array fields.
- **No relationship to other entities**: migration logs are operational metadata, not business data.

---

## Project Structure

```
PruebaDB-master/
├── src/
│   ├── config/
│   │   ├── db.js                  # PostgreSQL connection pool
│   │   └── mongo.js               # MongoDB/Mongoose connection
│   ├── models/
│   │   ├── AuditLog.js            # Mongoose schema for audit logs
│   │   └── MigrationLog.js        # Mongoose schema for migration logs
│   ├── controllers/
│   │   ├── migrationController.js # CSV parsing & idempotent load logic
│   │   ├── productController.js   # CRUD for products + audit on delete
│   │   └── reportController.js    # BI query endpoints
│   ├── routes/
│   │   ├── migration.js
│   │   ├── products.js
│   │   └── reports.js
│   ├── middleware/
│   │   └── errorHandler.js
│   └── app.js                     # Entry point
├── data/
│   └── AM-prueba-desempeno-data_m4.csv
├── sql/
│   └── schema.sql                 # Quick-reference DDL
├── docs/
│   └── scripts/
│       ├── ddl.sql                # Full DDL with DROP + CREATE
│       └── mongo-validation.js    # MongoDB schema validation script
├── postman/
│   └── MegaStore_Global.postman_collection.json
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

---

## Setup & Installation

### Prerequisites

- **Node.js** >= 18.x
- **PostgreSQL** (local or Supabase)
- **MongoDB** (local or Atlas)

### 1. Clone the repository

```bash
git clone <repo-url>
cd PruebaDB-master
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

```bash
cp .env.example .env
```

Edit `.env` with your actual credentials:

```env
PORT=3000
DATABASE_URL=postgresql://postgres:yourpassword@localhost:5432/db_megastore_exam
MONGODB_URI=mongodb+srv://user:pass@cluster0.xxxxx.mongodb.net
MONGODB_DB=db_megastore_exam
CSV_PATH=./data/AM-prueba-desempeno-data_m4.csv
```

### 4. Create the PostgreSQL database and tables

```bash
# Create the database
psql -U postgres -c "CREATE DATABASE db_megastore_exam;"

# Run the DDL script
psql -U postgres -d db_megastore_exam -f docs/scripts/ddl.sql
```

### 5. (Optional) Set up MongoDB schema validation

```bash
mongosh < docs/scripts/mongo-validation.js
```

---

## Running the Project

### Development mode (with hot reload)

```bash
npm run dev
```

### Production mode

```bash
npm start
```

The server starts at `http://localhost:3000`.

Verify with:
```bash
curl http://localhost:3000/api/health
```

---

## API Endpoints

### Health Check

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Server status check |

### Migration

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/migration` | Run CSV migration (idempotent) |

### Products (CRUD)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/products` | List all products (supports `?category=` and `?supplier=` filters, `?sort=price_asc\|price_desc`) |
| GET | `/api/products/:id` | Get a single product by ID |
| POST | `/api/products` | Create a new product |
| PUT | `/api/products/:id` | Update an existing product |
| DELETE | `/api/products/:id` | Delete a product (saves audit log in MongoDB) |

### Reports (Business Intelligence)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/reports/suppliers` | Supplier analysis: items sold & inventory value |
| GET | `/api/reports/customers/:id/history` | Full purchase history for a customer |
| GET | `/api/reports/top-products?category=X` | Top products by revenue within a category |
| GET | `/api/reports/audit-logs` | Query audit logs (supports `?entity=` and `?action=` filters) |

---

## Migration Guide

The migration endpoint reads the CSV file and distributes data across the normalized PostgreSQL schema.

### How it works

1. **Parses the CSV** using `csv-parser` streaming library.
2. For each row, it applies an **idempotent "get-or-create"** strategy:
   - Checks if the entity (category, supplier, product, customer, order) already exists by its unique key.
   - If it exists → skip (reuse the existing ID).
   - If it doesn't → insert and get the new ID.
3. **Order items are always inserted** (they represent individual line items).
4. A **migration log** is saved to MongoDB with full statistics.

### Running the migration

```bash
# Using curl
curl -X POST http://localhost:3000/api/migration

# Or use the Postman collection
```

### Idempotency

Running the migration **multiple times** will NOT create duplicates:
- Categories are matched by `name` (UNIQUE).
- Suppliers are matched by `email` (UNIQUE).
- Products are matched by `sku` (UNIQUE).
- Customers are matched by `email` (UNIQUE).
- Orders are matched by `transaction_code` (UNIQUE).

---

## Business Intelligence Queries

### 1. Supplier Analysis

> "Which suppliers have sold the most products and what is the total inventory value per supplier?"

```
GET /api/reports/suppliers
```

Uses a SQL `JOIN` across `suppliers → products → order_items` with `GROUP BY` and `SUM` aggregations.

### 2. Customer Purchase History

> "Show the full purchase history for a specific customer with products, dates, and totals."

```
GET /api/reports/customers/1/history
```

Returns a structured response with nested orders and line items using `JOIN` across `customers → orders → order_items → products → categories`.

### 3. Top Products by Category

> "List the best-selling products within a category, ordered by revenue."

```
GET /api/reports/top-products?category=Electronics
GET /api/reports/top-products?category=Accessories
GET /api/reports/top-products?category=Home
```

Groups by product and sums quantities/revenue, filtered by category name.

### 4. Audit Logs

> "Show all deletion audit trails."

```
GET /api/reports/audit-logs?entity=product&action=DELETE
```

Queries MongoDB `audit_logs` collection.

---

## Technologies Used

| Technology | Purpose |
|-----------|---------|
| Node.js | Runtime |
| Express.js | HTTP framework |
| PostgreSQL | Relational database (transactional data) |
| MongoDB | NoSQL database (audit logs, migration logs) |
| Mongoose | MongoDB ODM |
| pg (node-postgres) | PostgreSQL client |
| csv-parser | Streaming CSV parser |
| dotenv | Environment variable management |
| cors | Cross-Origin Resource Sharing |

---

## Ubuntu Installation (Reference)

```bash
# Node.js 18+
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt install -y nodejs

# PostgreSQL
sudo apt install -y postgresql postgresql-contrib
sudo systemctl start postgresql
sudo -u postgres psql -c "CREATE DATABASE db_megastore_exam;"

# MongoDB
sudo apt install -y gnupg curl
curl -fsSL https://www.mongodb.org/static/pgp/server-7.0.asc | sudo gpg -o /usr/share/keyrings/mongodb-server-7.0.gpg --dearmor
echo "deb [ signed-by=/usr/share/keyrings/mongodb-server-7.0.gpg ] https://repo.mongodb.org/apt/ubuntu jammy/mongodb-org/7.0 multiverse" | sudo tee /etc/apt/sources.list.d/mongodb-org-7.0.list
sudo apt update && sudo apt install -y mongodb-org
sudo systemctl start mongod
```
