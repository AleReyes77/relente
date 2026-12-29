-- Nota del taller sobre un pedido. Solo se ve en el panel.
ALTER TABLE orders ADD COLUMN note TEXT NOT NULL DEFAULT '';

-- Materias que no se pueden elegir hasta que vuelva a haber.
CREATE TABLE sold_out (
    material TEXT PRIMARY KEY NOT NULL,
    since    INTEGER NOT NULL
) STRICT;
