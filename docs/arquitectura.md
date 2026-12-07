# Arquitectura y compatibilidad

| Área | Archivos y responsabilidad |
| --- | --- |
| Arranque | `src/main.rs` abre los datos y arranca el servidor HTTP. |
| HTTP | `src/http.rs` sirve los recursos incluidos en el binario, valida entradas y define las rutas JSON, de formularios e iconos. Las escrituras del editor envían `X-Web-Links-Edit`. |
| Almacenamiento | `src/store.rs` mantiene el catálogo en memoria y lo escribe en disco de forma atómica. Usa la misma sección crítica para altas, ediciones, orden y cambios de grupos. |
| Interfaz | `public/index.html`, `public/styles.css` y `public/app.js` gestionan las tarjetas, los grupos y el editor. `public/theme.js` aplica la preferencia del tema. |
| Arrastre | `public/reorder.js` controla ratón, toque, teclado, desplazamiento y vista previa del orden. La vista previa se descarta al cancelar un arrastre. |
| Despliegue | `Dockerfile` compila e incluye los recursos web. `compose.yaml` monta `./data` y publica el puerto configurado en `.env`. |

## Compatibilidad del catálogo

`data/links.json` acepta la lista JSON histórica de enlaces. Con grupos, el archivo guarda un objeto con las listas `groups` y `links`. Los enlaces usan un `group_id` opcional y los grupos tienen un identificador estable y un nombre. Guardar un catálogo sin grupos conserva el formato de lista. Abrir la aplicación con un catálogo existente solo carga los datos.

El catálogo y sus relaciones de grupo se guardan juntos en la misma escritura. Los iconos personalizados se guardan aparte en `data/icons/` y se referencian desde el enlace. Las copias de seguridad deben incluir la carpeta `data` completa.

## API utilizada por la interfaz

- `GET /api/catalog` carga en una petición los enlaces y los grupos. `GET /api/links` sigue devolviendo la lista de enlaces.
- `POST /api/groups` crea un grupo. `PUT /api/groups/{id}` cambia su nombre y `DELETE /api/groups/{id}` lo elimina y deja sus enlaces sin grupo. Las tres rutas devuelven el catálogo actualizado.
- `PUT /api/groups/{id}/position` mueve un grupo antes de otro usando `before`. Un `before` nulo coloca el grupo al final de los grupos con nombre. Devuelve el catálogo actualizado.
- Los formularios de alta y edición de enlaces admiten `group_id`. Omitirlo en una edición conserva la asignación. Enviar el campo vacío quita el grupo.
- `PUT /api/links/{id}/position` admite `before` y `group_id`. Un `before` nulo coloca el enlace al final del grupo de destino. Omitir `group_id` conserva el grupo actual y enviarlo como `null` lo deja sin grupo.

Las pruebas que cambien datos deben usar un catálogo aislado. Para comprobar un cambio en el almacenamiento, verifica también la apertura de la lista histórica y que los iconos y las tarjetas guardadas se conservan.
