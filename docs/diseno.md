# Decisiones de diseño

## La idea

«Relente» es la humedad que el aire suelta de noche. De ahí sale todo: la pantalla es un vidrio empañado y limpiarlo es lo primero que se hace en el sitio. Se eligió perfume a medida porque es un producto de margen alto, se repite (recarga) y cada mezcla produce un enlace único que la gente comparte.

- **Un solo gesto memorable.** El vaho aparece al llegar, al cambiar de página y al despedirse. Lo demás se mantiene callado.
- **Editorial con vidrio esmerilado.** Fotografía con el mismo grado de color, texto grande y paneles que desenfocan lo que tienen detrás.
- **Una familia tipográfica.** Google Sans Flex se estira de 25 a 151 % de ancho. La tipografía cinética es la misma letra cambiando de forma, no una fuente aparte.
- **Los iconos salen de la marca:** mismo trazo redondo.

## La escena

Cada cuadro se dibuja en este orden:

1. Las luces de la ciudad, a un cuarto de resolución: son manchas suaves y no se nota.
2. El fondo, el frasco (vidrio que refracta) y el líquido, en una textura con luz de alto rango.
3. El desenfoque de esa textura, compartido por el vaho y por los paneles esmerilados. El CSS no desenfoca nada.
4. La máscara de lo que se limpió, que se vuelve a empañar en unos segundos.
5. La mezcla final y, encima, las gotas; cada una es una lente que muestra la escena.

Reglas que mantienen la fluidez:

- **Un solo dueño por propiedad.** El desplazamiento decide la vista del frasco (`followKeyframes`) y la escena se acerca a ella. Dos animaciones nunca compiten.
- **La resolución se adapta.** Si los cuadros tardan, baja la de la escena, nunca la del texto. Si sobra tiempo, vuelve a subir.
- **Lo que no se ve no se dibuja.** Entre el video y las preguntas la escena se detiene.
- **El ruido es una textura.** Calcularlo en cada píxel era lo más caro en gráficas integradas.

Sin WebGL, las fotos y los paneles quedan a cargo del CSS y todo se puede comprar igual. Con «reducir movimiento» no hay desplazamiento suave ni texto que se estire.

## El servidor

- **El precio lo pone Rust.** El navegador envía la mezcla; el servidor calcula y guarda. El importe que mostraba la pantalla no se acepta como dato.
- **Dinero en centavos enteros** y porcentajes que siempre suman 100 (método del resto mayor).
- **Color en OKLab:** al mezclar azul con naranja sale un tono creíble, no gris.
- **Pedidos idempotentes.** Cada formulario lleva una clave única. Si se corta la red y se reintenta, no hay dos pedidos.
- **Todos los errores de un formulario a la vez,** cada uno junto a su campo.
- **El panel no necesita JavaScript.** Son formularios HTML: funcionan en cualquier navegador y la ficha se puede imprimir para el taller.
- **La hoja de preparación se calcula, no se guarda.** Sale de la mezcla con el mismo reparto exacto que los porcentajes, así que las cantidades siempre suman el frasco.
- **Consultar un pedido no revela nada.** Número equivocado y correo equivocado responden igual, la dirección nunca se muestra y los intentos están limitados.
- **Borrar borra.** Al eliminar un pedido no queda copia de los datos de la persona. El perfume, que no lleva datos personales, se conserva con su enlace.
- **Seguridad:** política de contenido sin código en línea, comprobación de origen en los envíos, límite de peticiones por IP, tamaño máximo del cuerpo y comparación de la clave en tiempo constante.
