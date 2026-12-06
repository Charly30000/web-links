# Instrucciones para trabajar en Web Links

- Responde siempre en español.
- Limita los cambios a lo pedido. Conserva las decisiones de [docs/decisiones.md](docs/decisiones.md) y el comportamiento existente fuera del alcance de la tarea. Evita rediseños, dependencias, migraciones y refactorizaciones ajenas al cambio solicitado.
- Mantén una arquitectura limpia, mantenible y escalable. Usa [docs/arquitectura.md](docs/arquitectura.md) para localizar dónde corresponde cada cambio y qué formatos deben seguir funcionando.
- Puedes realizar operaciones de lectura, escritura y edición. Crea, edita o elimina directamente los archivos del proyecto que requiera la tarea. Pide permiso para ejecutar los demás comandos. Pide permiso antes de detener o reiniciar procesos, incluidos los contenedores en marcha.
- Para comandos que generen artefactos, indica cuáles ejecutar y en qué orden si el usuario debe lanzarlos o si se agota el tiempo de ejecución. Evita los comandos que formatean archivos y deja los comandos de Flutter al usuario.
- Trata `./data` como datos del usuario. Mantén su compatibilidad y usa datos aislados al probar altas, cambios de orden, grupos o eliminaciones. Preserva el catálogo real al reconstruir la imagen.
- Actualiza el README y las decisiones técnicas cuando el usuario pida un cambio que las afecte. Incluye las limitaciones o decisiones nuevas en la entrega.
