# DataCleaner

DataCleaner permite importar, depurar y exportar archivos CSV y Excel. El procesamiento de los datos ocurre localmente en la aplicación.

## Funciones

- Importar CSV, TSV, TXT y libros `.xlsx`/`.xls`.
- Filtrar registros excluyendo valores de una columna, con selección manual o pegado de listas y sugerencias.
- Quitar prefijos celulares de valores con más de 10 dígitos.
- Buscar y gestionar duplicados; eliminar o conservar columnas; combinar bases.
- Deshacer cambios, restaurar los datos originales y consultar el historial.
- Exportar CSV y Excel, seleccionando columnas, formato y nombre del archivo.

## Desarrollo del frontend

Para ejecutar una vista local de desarrollo:

```sh
npm start
```

Abre `http://localhost:8080`. También puedes iniciar `python3 -m http.server 8080 --directory frontend`.

## Empaquetado de escritorio

La configuración PWA, el manifiesto web y el service worker se retiraron para el cambio a una aplicación de escritorio con Tauri. Este repositorio todavía no incluye el scaffolding de Tauri ni sus comandos de compilación.

## Estructura

- `frontend/index.html`: punto de entrada de la interfaz.
- `frontend/js/app.js`: eventos y coordinación de la aplicación.
- `frontend/js/core/`: modelo, estado y operaciones.
- `frontend/js/services/`: importación, exportación, filtros, duplicados y combinación.
- `frontend/js/ui/`: tabla, diálogos, pestañas y avisos.
- `frontend/css/`: estilos de la interfaz.
- `frontend/assets/`: iconos e imágenes.
- `frontend/lib/`: bibliotecas locales para procesar archivos CSV y Excel.
- `backend/`: reservado; actualmente no hay API propia.
- `tests/`: pruebas automatizadas existentes.

Los datos se mantienen en memoria y no persisten al cerrar o recargar la aplicación.