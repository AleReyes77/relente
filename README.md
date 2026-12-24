# Relente

![Portada: el nombre «relente» escrito con el dedo sobre un vidrio empañado](docs/portada.webp)

Una casa de perfumes a medida. El sitio es un vidrio empañado: se limpia con el cursor o con el dedo, y detrás hay un frasco de vidrio en 3D. Quien entra mezcla hasta tres materias, ve al momento la fórmula, el color y el precio, graba un nombre, comparte su perfume y lo pide.

> Relente es una marca ficticia creada como demostración. Los pedidos quedan guardados, pero no se cobran ni se envían.

| Parte | Con qué está hecha |
| --- | --- |
| Servidor | Rust, Axum 0.8, Tokio, SQLite (sqlx), plantillas Askama |
| Escena | Three.js 0.188 y sombreadores GLSL propios |
| Movimiento | GSAP con ScrollTrigger, Lenis |
| Interfaz | TypeScript sin framework, esbuild; 180 KB comprimidos en total |

## Empezar

Hace falta [Rust](https://rustup.rs) 1.88 o posterior, un compilador de C (SQLite se compila con el proyecto) y Node 22 o posterior.

```powershell
npm install
npm start
```

El sitio abre en http://localhost:5540. En VS Code basta con **F5** («Abrir en el navegador»).

La terminal muestra también el enlace al panel del taller, `/admin`, con el usuario `admin` y una clave nueva en cada arranque. Para fijarla, copia `.env.example` como `.env` y completa `ADMIN_PASSWORD`.

## Trabajar en el código

| Orden | Para qué |
| --- | --- |
| `npm run watch` | Recompila la interfaz al guardar; con el servidor encendido, basta recargar la página |
| `npm run typecheck` | Revisa los tipos de TypeScript |
| `npm test` | Pruebas del dominio y de la API completa, con una base de datos en memoria |
| `npm run lint` | Revisión estática de Rust |

```
src/domain/    Reglas del negocio: mezcla, color, precio, pedido. Sin web ni base de datos.
src/store/     Consultas a SQLite.
src/http/      Rutas, seguridad, límites, tarjetas PNG y páginas.
templates/     HTML que arma el servidor.
web/src/scene/ El frasco, el fondo y el vidrio empañado.
web/src/pages/ Lo que hace cada página.
migrations/    Cambios de la base de datos; se aplican solos al arrancar.
tests/         Pruebas de extremo a extremo de la API.
```

Las decisiones de diseño y sus motivos están en [docs/diseno.md](docs/diseno.md).

## Páginas y API

| Ruta | Qué hace |
| --- | --- |
| `/` | Portada |
| `/laboratorio` | Mezclador; con `?desde=<código>` parte de un perfume guardado |
| `/p/<código>` | Perfume guardado, para compartir |
| `/p/<código>/tarjeta.png` | Imagen de 1200×630 que se ve al pegar el enlace en un chat |
| `/pedido/<código>` | Pedido |
| `/seguimiento` | Consulta de un pedido con su número y el correo |
| `/admin` | Pedidos: buscar, filtrar y cambiar el estado |
| `/admin/orders/<número>` | Ficha de un pedido: hoja de preparación, datos de entrega, nota y borrado |
| `/admin/materials` | Marcar materias agotadas; dejan de poder elegirse y pedirse |
| `POST /api/quote` | Calcula fórmula, color, duración y precio sin guardar nada |
| `POST /api/formulas`, `GET /api/formulas/<código>` | Guarda y lee un perfume |
| `POST /api/orders` | Registra un pedido; repetir la misma clave no lo duplica |
| `POST /api/orders/find` | Estado de un pedido, solo si coinciden número y correo |
| `/health/live`, `/health/ready` | Estado del servidor |

## Publicarlo

`Dockerfile` arma una imagen con el servidor y la interfaz. En producción son obligatorias `BASE_URL`, la dirección pública del sitio, y `ADMIN_PASSWORD`, de 16 caracteres o más.

```bash
docker build -t relente .
docker run -p 8080:8080 -v relente:/app/data -e BASE_URL=https://tu-dominio.com -e ADMIN_PASSWORD=... relente
```

- Monta un volumen en `/app/data`: ahí vive la base de datos.
- Detrás de un proxy propio, agrega `TRUST_PROXY=true` para que los límites cuenten a cada visitante y no al proxy.
- SQLite atiende bien a un servidor. Para repartir la carga entre varios, `src/store/` es lo único que habría que llevar a PostgreSQL.
- Para vender de verdad faltan un cobro (por ejemplo, Stripe), correos de confirmación y los textos legales.

## El video

`static/video/relente.mp4` se puede volver a generar:

```powershell
npm install --no-save puppeteer-core
node scripts/video/grabar.mjs                              # filma el frasco; necesita el servidor encendido
wsl python3 scripts/video/musica.py data/video/musica.wav  # compone la música; necesita numpy
node scripts/video/montar.mjs                              # descarga los clips y monta todo; necesita ffmpeg
```

## Créditos

- **Fotos**, todas CC0: StockSnap; rawpixel (cuero y humo); Francisco Herrera (café) y Nilo Velez (azahar) en WordPress Photos.
- **Clips del video**: Mixkit, con su licencia gratuita (números 18308, 2846, 44818 y 50956).
- **Tipografía**: Google Sans Flex, con licencia SIL Open Font ([texto](static/fonts/OFL.txt)).
- Las tomas del frasco, la música, los iconos y la marca se hicieron para este proyecto.

## Licencia

© 2026 Alejandro Reyes. Todos los derechos reservados; el detalle está en [LICENSE](LICENSE). Las fotos, los clips, la tipografía y las bibliotecas conservan la licencia de sus autores.
