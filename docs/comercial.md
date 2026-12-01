# Workspace Comercial PDR

## Inicio y operación

Desde la portada del calendario, selecciona la tarjeta de PIONEROS, MATRIX u OLIMPO. Los cuatro perfiles administrativos continúan utilizando su acceso habitual. La jefatura entra con su correo verificado de Supabase mediante contraseña o enlace de acceso. El permiso global usa el mismo acceso comercial y permite cambiar la unidad en pantalla.

### Jefatura

1. En **Mi dotación**, revisa integrantes, estados y vigencias. Un integrante vigente queda activo para el indicador cuando su estado es Activo. Licencia, curso y vacaciones se contabilizan por separado.
2. En **Proyección semanal**, crea el rango, el período comercial y la meta UF. La semana captura los coordinadores y ejecutivos vigentes el día de inicio, además del catálogo de fuentes disponible entonces. Actualiza la dotación antes de crear la semana.
3. Despliega un coordinador y genera el enlace. Cópialo o abre WhatsApp para elegir al destinatario. Conserva el enlace solo en el canal autorizado. Generar uno nuevo invalida el anterior.
4. En **Entrevistas**, revisa el detalle recibido. Aprobar incorpora los datos una vez al consolidado. Devolver habilita correcciones y muestra el motivo al coordinador. **Editar detalle** permite registrar una carga manual o ajustar el consolidado conservando la respuesta original.
5. En **Calendario**, programa entrevistas de jefatura, reuniones y actividades. Puedes consultar el calendario mensual, semanal o en lista. Los vencimientos y el fin de semana comercial se derivan de sus registros de origen.
6. En **Minutas y compromisos**, registra asistentes y acuerdos. Despliega la minuta para asignar una tarea con coordinador, plazo y prioridad. La vista identifica compromisos pendientes cuyo plazo ya pasó.
7. En **Revisar y cerrar**, revisa las cantidades y confirma la fecha de cierre. Un formulario sin aprobar o la ausencia de minuta requiere justificación. El cierre guarda la fotografía en una sola transacción y revoca los enlaces.
8. En **Historial y reportes**, filtra y marca una o varias semanas. Excel contiene resumen, coordinadores, gestiones, minutas, compromisos, agenda y una hoja por semana con las siete agrupaciones P/R. PDF incluye resultados y acuerdos. Para descargar una revisión anterior, abre **Ver cierres**.

### Coordinador

Abre tu enlace individual en el navegador del celular. Despliega cada ejecutivo y registra las gestiones por fuente. Puedes añadir varias gestiones de un mismo ejecutivo. Los ceros son valores informados. Usa el estado correspondiente para una ausencia o una semana sin gestiones. Espera la confirmación del borrador antes de salir. Al enviar, el servidor valida tu dotación completa. Si la jefatura devuelve la respuesta, abre de nuevo el enlace y revisa el motivo.

### Administración

En **Historial y reportes** puedes asignar agrupaciones a las fuentes y otorgar o retirar permisos de usuarios verificados. El catálogo de cada semana se fija al crearla. Los permisos se asignan por UUID de Supabase Auth. Las invitaciones iniciales privadas se convierten en permisos en el primer acceso verificado. Para reabrir una semana, registra el motivo en su historial. Cada nuevo cierre agrega una revisión.

## Datos y reglas comprobados

Se revisaron las cuatro hojas de Detalle Mensual OLIMPO. Las semanas 1, 2 y 4 tienen el primer par P/R en D:E. La semana 3 lo tiene en C:D y contiene diez fórmulas con referencias a un libro externo. La plantilla tiene siete agrupaciones, un total P/R y columnas de UF y SMAD. La unidad de P/R y la fórmula de SMAD requieren definición comercial. El módulo permite informar esos valores independientemente. SMAD se exporta a nivel de gestión y no se agrega.

El catálogo inicial procede de la columna Fuente de los registros de Noviembre Comercial 26. Se verificaron once fuentes. Los meses históricos, las operaciones pendientes y las bajadas se excluyeron de la carga. Las equivalencias fuente–agrupación requieren configuración por el administrador. Los totales P/R incluyen los registros sin equivalencia. El cumplimiento UF usa UF vendidas divididas por la meta de la semana. Las entrevistas del calendario de jefatura se mantienen separadas de las gestiones de los ejecutivos.

Mi dotación abre directamente archivos XLS y XLSX en el navegador y solicita confirmación de los conteos. El importador alternativo de Python lee DOTACION VIG con xlrd. Verifica la jerarquía y los duplicados. Usa el identificador laboral para generar una clave estable por unidad. Solo persiste nombre, clave, coordinador, estado y fecha de vigencia. FINIQUITADOS, fechas de nacimiento y datos de clientes se excluyen. La carga explícita actualiza los integrantes incluidos. Para registrar una baja, usa el estado Inactivo y su vigencia. La fotografía semanal conserva los datos ya capturados.

## Operación técnica

El módulo reutiliza Vite, Supabase JS y la identidad visual del calendario. Las variables públicas están en `.env.example`. La ejecución local habitual usa `npm ci` y `npm run dev`. La ruta `/?unidad=OLIMPO` abre la jefatura y `/?formulario#TOKEN` abre la captura. El fragmento mantiene el token fuera de la petición HTTP inicial. La base conserva únicamente su hash. Los enlaces caducan a los siete días y las respuestas usan control de versión.

La migración comercial crea tablas en el esquema privado `commercial` con RLS habilitada y acceso directo revocado. Las dos funciones públicas acotan los permisos por unidad y formulario, tienen un search_path vacío y serializan las operaciones de una misma unidad. Los avisos del asesor sobre SECURITY DEFINER en esos puntos de entrada corresponden a sus permisos explícitos. La auditoría conserva los envíos, aprobaciones, cambios manuales, cierres y reaperturas. El módulo utiliza memoria para los datos de negocio y el nombre de la unidad seleccionada en sessionStorage. La aplicación requiere conexión.

Para preparar otra dotación, instala xlrd 2.x en un entorno de Python y ejecuta `python scripts/roster_import.py ARCHIVO.xls --unit OLIMPO --effective AAAA-MM-DD --out ARCHIVO_PRIVADO.roster.json`. Al omitir `--out` se validan las filas sin escribir datos. Importa el archivo privado desde Mi dotación. La transacción sólo admite integrantes del contexto autorizado.

Para habilitar el acceso por correo, el administrador de Supabase debe tener configurados el proveedor Email, un remitente que pueda entregar a los correos corporativos y la URL de retorno del despliegue en la lista de redirecciones. Registra las invitaciones fuera de Git con el hash SHA-256 del correo confirmado en minúsculas y el alcance correspondiente. Los usuarios verifican su propia identidad. Las credenciales y los originales de dotación quedan fuera del repositorio.

### Verificación

`npm test` ejecuta la suite original y la prueba del flujo PostgreSQL en PGlite. La prueba comercial usa datos sintéticos para verificar acceso por unidad, revocación, borrador, concurrencia, reenvío, aprobación, cierre y versiones, además de abrir los archivos XLSX y PDF producidos. `npx playwright test` ejecuta jefatura y coordinador móvil en contextos separados contra la migración real en una base local de prueba. Puede indicarse un navegador Chromium instalado en PDR_BROWSER_PATH. El correo y WhatsApp requieren validación con los destinatarios reales.

### Respaldo, recuperación y publicación

Respalda la base en almacenamiento privado cifrado mediante el mecanismo habilitado en el proyecto. Para un respaldo lógico del esquema usa `pg_dump --format=custom --schema=commercial --file=comercial.dump` con una conexión administrativa configurada fuera de Git. Guarda también la migración y un respaldo compatible de las identidades Auth, que son dependencias del esquema. Verifica una restauración en una base aislada antes de intervenir en un entorno compartido. Restaura con pg_restore en esa base, compara conteos de integrantes, permisos y revisiones y abre una exportación de una semana cerrada. La restauración integral de Supabase restaura el proyecto completo y afecta al calendario.

Publica primero la rama en Preview y comprueba los accesos existentes y el envío de correo. Para revertir la interfaz se puede promover el despliegue Vercel anterior. Conserva los datos y revisiones comerciales al revertir el frontend. La publicación en main requiere aprobación del responsable. Verifica el plan contratado antes de habilitar la operación comercial.

[Respaldos de Supabase](https://supabase.com/docs/guides/platform/backups) · [Condiciones de Vercel](https://vercel.com/legal/terms)
