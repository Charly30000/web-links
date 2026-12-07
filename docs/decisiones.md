# Decisiones del proyecto

## Aplicación

- Web Links es una página ligera de tarjetas, con HTML, CSS y JavaScript servido por un único proceso en Rust con Axum. El objetivo es que consuma poca memoria en reposo y sea fácil de desplegar.
- La edición se hace en una ventana modal que permite crear, modificar y eliminar enlaces. Se puede cerrar al hacer clic o tocar fuera. Durante una petición de guardado la ventana permanece abierta.
- Cada tarjeta puede usar una URL absoluta HTTP o HTTPS, o una URL relativa a la dirección desde la que se abre Web Links. Los enlaces se pueden dejar sin grupo o asignar a un grupo con nombre.
- Los grupos se pueden crear, renombrar, reordenar y eliminar en el editor. Se reordenan con el asa del encabezado, por arrastre o con el teclado. Al eliminar un grupo, sus enlaces pasan a «Sin grupo». La página principal muestra los grupos que tienen enlaces en su orden guardado y, después, la lista de enlaces sin grupo.
- El orden de las tarjetas se cambia arrastrando el asa con ratón o toque. Mientras se arrastra, una copia con sombra sigue al puntero y el resto de las filas se mueve para dejar hueco. Al confirmar el orden, el editor conserva las filas visibles para evitar parpadeos. Se puede arrastrar dentro de un grupo o entre grupos. Con el teclado, las flechas del asa reordenan dentro de la sección y el selector Grupo cambia la asignación.

## Aspecto e iconos

- El modo oscuro usa fondos negros, azul noche y añil. El claro usa tarjetas blancas, acentos índigo y una cabecera con degradado azul lavanda. La primera visita sigue el tema del sistema y la elección del usuario se guarda en el navegador.
- El icono de la pestaña, el logotipo, los controles y el icono predeterminado de las tarjetas son SVG. Cada icono tiene su propio archivo en `public/assets`. Para cargar un icono personalizado se puede elegir un archivo o soltarlo en la caja de la imagen. Se aceptan PNG, JPG y WebP de hasta 512 KB y 2048 × 2048 píxeles, con una recomendación de 256 × 256 píxeles.

## Datos y despliegue

- El almacenamiento está en el equipo que ejecuta la aplicación. Docker monta `./data`, que contiene `links.json` y `icons/`. Mantén vacío el catálogo inicial y guarda las tarjetas y sus iconos personalizados en `./data`.
- Docker Compose publica el puerto indicado por `WEB_LINKS_PORT` en `.env`, con `3000` por defecto. El mapeo permite abrir la página desde la IP de red del equipo anfitrión y dirige las peticiones al puerto interno `8080`.
- Los scripts de arranque están en `scripts/start.cmd` para Windows y `scripts/start.sh` para Linux. La imagen final contiene el ejecutable compilado con la web incorporada.

## Licencia

El proyecto usa Apache 2.0. El archivo `LICENSE` acompaña al código y se incluye en la imagen de Docker. [Texto completo de la licencia](../LICENSE)
