# LegalGrup

Aplicación web para diligenciar datos de clientes y generar poderes especiales en Word a partir de una plantilla administrada. El panel reúne documentos, registros importados, enlaces de diligenciamiento y trazabilidad.

## Arquitectura

- **Interfaz:** HTML, CSS y JavaScript con módulos nativos. Esbuild empaqueta la aplicación y el cliente de Supabase para publicarlos como archivos estáticos.
- **Publicación:** GitHub Pages; el mismo repositorio conserva el código fuente y el historial de cambios.
- **Identidad:** Supabase Auth; los permisos efectivos se consultan en `lg_staff` en cada operación protegida.
- **Operaciones:** Edge Function `legalgrup-api`, que valida la sesión o el enlace individual antes de acceder a los datos.
- **Persistencia:** PostgreSQL de Supabase. Las tablas de la aplicación tienen RLS y no conceden acceso directo a los roles `anon` ni `authenticated`.
- **Documentos:** sustitución de las variables de la plantilla `.docx`, conservación del archivo generado y huella SHA-256.

La clave publicable de Supabase identifica al proyecto y puede formar parte de la interfaz. Las claves secretas y `service_role` se usan exclusivamente en el servidor. No deben incorporarse al código del navegador ni al repositorio.

## Uso

1. El administrador inicial activa su cuenta mediante el enlace privado de configuración que le entrega el responsable del despliegue. Ese enlace es temporal y de un solo uso.
2. El equipo autorizado inicia sesión con su correo y contraseña.
3. En **Nuevo poder**, registra los datos y confirma su revisión. El servidor valida los campos y genera el Word.
4. En **Documentos**, consulta, descarga y revisa el historial de cada poder. La anulación exige privilegios de administrador y una justificación.
5. En **Importación**, revisa los registros precargados y corrige los que requieren atención antes de generar su documento.
6. En **Enlaces para clientes**, crea un enlace individual asociado a un radicado y un abogado. El cliente diligencia sus datos sin acceder al panel.

Los documentos se generan como archivos editables. La aplicación no incorpora firma electrónica ni acredita por sí misma la validez jurídica del documento.

## Publicación

Dirección del aplicativo en GitHub Pages: <https://mrprogramer1997.github.io/LegalGrup/>.

La compilación se realiza con `npm ci`, `npm run check` y `npm run build`. El resultado en `dist/` contiene únicamente los archivos públicos de la interfaz. El workflow `.github/workflows/pages.yml` compila y publica ese directorio con cada actualización de `main`; también permite ejecución manual.

El repositorio GitHub conserva las fuentes, el archivo de dependencias bloqueadas y el backend. No contiene los datos de clientes, los documentos generados ni las credenciales privadas.

### Activación inicial de GitHub Pages

Un administrador del repositorio debe abrir **Settings → Pages → Build and deployment → Source → GitHub Actions**. Luego puede ejecutar **Actions → Publish LegalGrup to GitHub Pages → Run workflow** seleccionando la rama `main`, o realizar un commit en `main`.

`actions/configure-pages` no puede habilitar un sitio nuevo con el `GITHUB_TOKEN` habitual. La activación requiere la configuración anterior o una credencial administradora apropiada. No se debe introducir un token personal en el código del workflow.

La dirección de GitHub Pages debe considerarse publicada solo después de que su workflow finalice correctamente y la URL responda con la aplicación. También debe estar autorizada en CORS del backend.

Los archivos de la interfaz utilizan rutas relativas para funcionar bajo `/LegalGrup/`. Los enlaces de diligenciamiento se generan a partir de la dirección abierta y conservan esa ruta.

## Backend

Proyecto Supabase: `poglvhekjskkoumstcli`.

El código de la Edge Function se encuentra en `supabase/functions/legalgrup-api/index.ts`. Su despliegue es independiente de la interfaz. Se utiliza la configuración `verify_jwt = false` porque la función también acepta enlaces individuales y la activación inicial; la función verifica internamente la autorización de cada operación.

Para un cambio de dominio deben actualizarse el origen permitido de CORS y la configuración pública del cliente. No es suficiente cambiar únicamente la dirección de la interfaz.

## Desarrollo local

Con Node.js 22 o posterior, instale las dependencias bloqueadas y genere la interfaz:

```bash
npm ci
npm run check
npm run build
python -m http.server 8080 --directory dist
```

El archivo `package-lock.json` permite reproducir las versiones instaladas. El SDK de Supabase y Esbuild usan versiones exactas en `package.json`; no se cargan scripts desde CDN en tiempo de ejecución.

El backend de producción restringe CORS al dominio publicado. Para pruebas integrales en otro origen, utilice un proyecto y una función de pruebas con su configuración propia.

## Datos y trazabilidad

Los clientes, abogados, archivos Word, contraseñas y enlaces privados no se almacenan en este repositorio. La base conserva los registros originales importados; corregir un registro para generar un documento no modifica el archivo Excel de origen.

La aplicación registra las operaciones de generación, descarga y anulación previstas en su API. Las acciones realizadas fuera de la aplicación, como cambios administrativos directos en Supabase, requieren el control operativo y la auditoría propios de esa plataforma.

## Referencias técnicas

- [GitHub Pages: workflows personalizados](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)
- [Permisos de configure-pages](https://github.com/actions/configure-pages/blob/main/action.yml)
- [Supabase: autorización de Edge Functions](https://supabase.com/docs/guides/functions/auth-headers)
- [Supabase: Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
