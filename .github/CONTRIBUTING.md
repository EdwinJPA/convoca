# Contribuir

1. Crea una rama desde `main`.
2. Instala las dependencias con `npm ci`.
3. Haz cambios pequeños y añade pruebas para el comportamiento nuevo.
4. Ejecuta `npm run check` antes de abrir el pull request.

## Convenciones

- Commits con [Conventional Commits](https://www.conventionalcommits.org/es/) en inglés.
- Código, archivos y variables en inglés; textos visibles en español.
- El código se explica con nombres claros. Las decisiones se documentan en [`docs/architecture.md`](../docs/architecture.md).
- Respeta las capas: el dominio no conoce Discord ni la base de datos.
- Todo comando nuevo necesita una política de acceso en `command-filter.js`.

## Pruebas

| Comando | Alcance |
| --- | --- |
| `npm run test:unit` | Rápidas y sin base de datos |
| `npm run test:integration` | Usan un MongoDB temporal que se descarga solo |
| `npm run test:coverage` | Todas, con informe de cobertura |
