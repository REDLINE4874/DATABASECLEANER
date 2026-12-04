# DataCleaner

Aplicación de escritorio para importar, depurar y exportar archivos CSV y Excel. La interfaz está hecha con HTML, CSS y JavaScript; Tauri v2 la empaqueta como aplicación nativa. Los datos se procesan localmente y no requieren cuenta ni backend.

## Funciones

- Importa archivos CSV, TSV, TXT, `.xlsx` y `.xls`. Cada archivo se carga como una base independiente y cada hoja de Excel aparece en una pestaña.
- Filtra por valores de columna. Las casillas marcadas se excluyen del resultado, que se abre en una pestaña nueva sin modificar los datos de trabajo.
- Pega varios valores para marcar coincidencias separadas por saltos de línea o tabulaciones. La búsqueda ignora mayúsculas y minúsculas. La sugerencia **Calificaciones** incluye `094`, `095`, `112`, `114`, `117`, `118`, `150`, `151`, `154`, `159`, `161`, `162`, `197`, `237`, `238` y `239`.
- Quita los dos primeros dígitos de los valores de una columna celular que tengan más de 10 dígitos. La operación se puede deshacer.
- Concatena dos o más columnas en una sola, en su orden original y con separador configurable (espacio por defecto). Conserva el nombre de la primera columna seleccionada, omite celdas vacías y mantiene intactos los datos originales.
- Busca duplicados y permite resaltarlos, crear una tabla o eliminar excedentes.
- Conserva columnas marcadas y elimina las desmarcadas. También permite pegar nombres de columnas para seleccionar coincidencias sin distinguir mayúsculas y minúsculas. **Columnas de contacto** sugiere `phone_number`, `address1`, `address2`, `address3`, `province`, `nombre`, `celular` y `Telefono`.
- Combina bases o distintas hojas de Excel apilando registros por nombre de columna; aleatoriza registros, deshace operaciones, restaura datos originales y consulta el historial desde el sidebar.
- Exporta CSV o Excel. Permite elegir columnas manualmente o mediante nombres pegados, usar la sugerencia **Columnas de contacto**, definir formato y nombre del archivo.
- Usa tema oscuro y un sidebar que se puede contraer o expandir. La tabla ocupa el espacio principal de trabajo.

La información permanece en memoria; al cerrar o recargar la aplicación se pierde el trabajo no exportado.

## Requisitos para Windows

- Node.js y npm.
- Rust 1.92 o superior con la toolchain MSVC (requisito de `src-tauri/Cargo.toml`).
- Visual Studio Build Tools con la carga **Desktop development with C++**.
- WebView2 Runtime. Normalmente ya está instalado en Windows 10 y Windows 11.

## Instalar Tauri

Desde la raíz del repositorio, instala explícitamente la CLI de Tauri:

```powershell
npm install --save-dev @tauri-apps/cli
```

El paquete correcto es `@tauri-apps/cli` (ya declarado en `package.json`); no hace falta instalarlo globalmente. La primera compilación también descargará las dependencias Rust declaradas en `src-tauri/Cargo.toml`.

Comprueba que el entorno de compilación está listo:

```powershell
npx tauri info
```

## Ejecutar en modo desarrollo

Inicia la aplicación de escritorio desde la raíz del repositorio:

```powershell
npx tauri dev
```

`tauri dev` compila la aplicación en modo de desarrollo y abre la ventana DataCleaner usando los archivos de `frontend`. Mantén abierta la terminal para ver los mensajes de compilación y ejecución; detén el proceso con `Ctrl+C`.

## Crear el paquete de escritorio

```powershell
npx tauri build
```

`tauri build` compila la aplicación en modo release y genera los paquetes de distribución configurados en `src-tauri/tauri.conf.json`. En Windows, los resultados se guardan bajo `src-tauri/target/release/bundle/`.

Para compilar en modo debug sin crear instaladores:

```powershell
npx tauri build --debug --no-bundle
```

## Publicar instaladores automáticamente en GitHub

El workflow `.github/workflows/release.yml` compila los instaladores de Windows y los publica como assets de una GitHub Release al subir una etiqueta que comience con `v`. La versión de la etiqueta debe coincidir con `version` en `src-tauri/tauri.conf.json`.

Para publicar la versión actual (`0.1.0`), primero sube los cambios al repositorio y luego ejecuta:

```powershell
git tag v0.1.0
git push origin v0.1.0
```

Cuando termine la ejecución en la pestaña **Actions**, la release publicada y sus instaladores estarán en **Releases**. Para una versión posterior, actualiza primero `version` en `src-tauri/tauri.conf.json` y crea una etiqueta nueva, por ejemplo `v0.1.1`. El workflow necesita permiso `contents: write`; si GitHub lo bloquea, revisa **Settings → Actions → General → Workflow permissions** y permite escritura.

## Iconos

El icono fuente es `frontend/assets/icons/ICONO-DB.svg`. Los formatos de escritorio generados para Tauri están en `src-tauri/icons/` y se referencian desde `src-tauri/tauri.conf.json`. Para regenerarlos:

```powershell
npx tauri icon frontend/assets/icons/ICONO-DB.svg --output src-tauri/icons
```

## Vista web local opcional

Para revisar el frontend en un navegador durante el desarrollo:

```powershell
npm start
```

Esto sirve `frontend/` en `http://localhost:8080`. La app ya no usa manifest PWA, service worker ni funciones de instalación de Chrome.

## Estructura

- `frontend/`: interfaz, estilos, icono fuente y bibliotecas locales para importar archivos.
- `src-tauri/`: configuración y código Rust de Tauri, permisos e iconos de escritorio.
- `tests/`: pruebas automatizadas existentes (`npm test`).
- `package.json` y `package-lock.json`: comandos y versiones de las dependencias de Node.
- `.gitignore`: excluye `node_modules/`; `src-tauri/.gitignore` excluye artefactos de compilación de Rust.
