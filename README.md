# Web Links

Página personal de enlaces con tarjetas, iconos personalizados y temas claro y oscuro. Un único servidor en Rust sirve la página y guarda los cambios en el dispositivo donde se ejecuta.

## Iniciar con Docker

Con Docker y el comando `docker compose` disponibles, ejecuta el script para tu sistema.

| Sistema | Comando desde este directorio |
| --- | --- |
| Windows | `.\scripts\start.cmd` |
| Linux | `sh scripts/start.sh` |

También puedes usar `docker compose up --build -d`. Abre [http://localhost:3000](http://localhost:3000).

## Configuración

Edita `.env` en la raíz. Si falta, crea el archivo a partir de `.env.example`.

```dotenv
WEB_LINKS_PORT=3000
```

`WEB_LINKS_PORT` es el puerto publicado por Docker en el equipo anfitrión. Vuelve a lanzar el script para aplicar cambios. Desde otro dispositivo de la misma red, abre `http://IP_DEL_EQUIPO:3000` con el puerto configurado en `.env`. Cualquier persona que pueda abrir la página puede usar el editor.

## Editar enlaces

Abre **Editar enlaces** para crear, modificar o eliminar tarjetas. Una URL **absoluta** incluye `http://` o `https://`. Una **relativa**, como `/panel` o `./documentos`, se resuelve desde la dirección donde abras la página.

Usa **Añadir grupo** para organizar las tarjetas en secciones. Puedes elegir un grupo al editar el enlace, arrastrarlo de una sección a otra o dejarlo en **Sin grupo**. Al eliminar un grupo, sus enlaces pasan a **Sin grupo**.

Para cambiar la posición de un grupo, arrastra desde el asa que aparece junto a su nombre o usa las flechas arriba y abajo con el asa seleccionada. El orden se guarda y se refleja en la página principal.

Para cambiar el orden, arrastra un enlace desde el asa. Una copia con sombra sigue al puntero y las filas se apartan para dejar hueco. También puedes seleccionar el asa y pulsar la flecha arriba o abajo para cambiar la posición dentro de una sección. El orden se guarda al soltar la tarjeta.

Para los iconos personalizados, selecciona un archivo o arrástralo desde tus archivos a la caja **Icono personalizado**. Se recomienda una imagen cuadrada de **256 × 256 píxeles**. El editor acepta PNG, JPG y WebP de hasta 2048 × 2048 píxeles y 512 KB.

## Datos y copias de seguridad

Docker monta `./data` del anfitrión y conserva los enlaces y grupos en `data/links.json` y las imágenes en `data/icons/`. Una instalación nueva empieza vacía y crea el archivo al guardar el primer enlace o grupo. Copia esa carpeta para conservar los datos, idealmente cuando nadie esté editando.

## Documentación del proyecto

- [Instrucciones para agentes](AGENTS.md)
- [Decisiones de diseño y funcionamiento](docs/decisiones.md)
- [Arquitectura, almacenamiento y API](docs/arquitectura.md)

## Licencia

Web Links se distribuye bajo la licencia Apache 2.0. La imagen de Docker incluye una copia. [Texto completo de la licencia](LICENSE)
