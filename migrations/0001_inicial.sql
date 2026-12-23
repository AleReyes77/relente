CREATE TABLE formulas (
    code       TEXT PRIMARY KEY NOT NULL,
    name       TEXT NOT NULL,
    doses      TEXT NOT NULL CHECK (json_valid(doses)),
    strength   TEXT NOT NULL CHECK (strength IN ('bruma', 'rocio', 'aguacero')),
    size_ml    INTEGER NOT NULL CHECK (size_ml IN (30, 50, 100)),
    house      INTEGER NOT NULL DEFAULT 0 CHECK (house IN (0, 1)),
    created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX formulas_house ON formulas (house) WHERE house = 1;

CREATE TABLE orders (
    number          TEXT PRIMARY KEY NOT NULL,
    formula_code    TEXT NOT NULL REFERENCES formulas (code),
    plan            TEXT NOT NULL CHECK (plan IN ('una_vez', 'recarga')),
    -- El precio se congela al pedir: un cambio de tarifa no altera pedidos viejos.
    total_cents     INTEGER NOT NULL CHECK (total_cents > 0),
    customer        TEXT NOT NULL,
    email           TEXT NOT NULL,
    address         TEXT NOT NULL,
    city            TEXT NOT NULL,
    country         TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pendiente'
                    CHECK (status IN ('pendiente', 'macerando', 'enviado', 'cancelado')),
    -- Evita pedidos dobles si el navegador reintenta el envío.
    idempotency_key TEXT NOT NULL UNIQUE,
    created_at      INTEGER NOT NULL
) STRICT;

CREATE INDEX orders_recent ON orders (created_at DESC);
