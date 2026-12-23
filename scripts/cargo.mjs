/**
 * Ejecuta cargo con las herramientas a mano: `node scripts/cargo.mjs run`.
 *
 * En Windows agrega al PATH las carpetas habituales de Rust y de GCC (SQLite
 * se compila en C), para que funcione en cualquier terminal sin configurar nada.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

const tools = [join(homedir(), ".cargo/bin"), join(homedir(), ".winlibs/mingw64/bin")].filter(existsSync);
const pathName = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";
const env = { ...process.env, [pathName]: [...tools, process.env[pathName]].join(delimiter) };

const cargo = spawn("cargo", process.argv.slice(2), { stdio: "inherit", env });
cargo.on("error", () => {
  console.error("No se encontró «cargo». Instala Rust desde https://rustup.rs y vuelve a intentarlo.");
  process.exitCode = 1;
});
cargo.on("exit", (code) => (process.exitCode = code ?? 0));
// Ctrl+C llega también al servidor, que cierra con calma; aquí solo se espera.
process.on("SIGINT", () => undefined);
