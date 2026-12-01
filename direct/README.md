# LumoStudy directo con n8n

La copia tiene tres pantallas. En el mapa creas y editas cursos, unidades y lecciones y subes un TXT. En Práctica usas tarjetas, quiz y repasos pendientes. En Examen SMA contestas preguntas y ves la evidencia después de responder. Se desbloquea al alcanzar el 70 % en la práctica de la versión vigente.

## Recorrido

LumoStudy envía el archivo directamente al webhook de n8n. El flujo verifica quién lo subió y confirma después de registrar el trabajo en Supabase. n8n analiza el TXT mediante la API de IA seleccionada, valida las referencias, reúne los bloques y guarda el paquete. LumoStudy consulta Supabase para leerlo y guardar el avance.

El mismo archivo en la misma lección reutiliza el número del trabajo. Un resultado anterior o incompleto conserva el paquete vigente. El reintento de un trabajo fallido reutiliza el TXT guardado. El flujo permite tres intentos en el nodo de IA ante errores de comunicación. La comprobación de citas usa fragmentos del texto original que se recuperan por número.

## Archivos y configuración

- `workflow.json` es el flujo importable en n8n. `npm run workflow:n8n-direct` lo regenera a partir del validador y de la definición de los nodos.
- `schema.sql` se aplica a un **proyecto Supabase separado y vacío**. Contiene las cinco tablas, los permisos por dueño y las operaciones de guardado y lectura. La base original usa otro esquema.
- En la app se configuran `VITE_DIRECT_SUPABASE_URL`, `VITE_DIRECT_SUPABASE_PUBLISHABLE_KEY` y `VITE_DIRECT_N8N_WEBHOOK`. Esos tres datos son públicos.
- n8n usa `LUMO_SUPABASE_URL`, `LUMO_SUPABASE_PUBLISHABLE_KEY`, `LUMO_SUPABASE_SERVICE_ROLE_KEY`, `LUMO_AI_URL`, `LUMO_AI_MODEL` y, cuando corresponde, `LUMO_AI_KEY`. La clave de escritura y la de IA van únicamente en el entorno privado de n8n. Este flujo requiere acceso a variables de entorno en las expresiones y una instancia de n8n de confianza.
- Al exportar el flujo se puede fijar `LUMO_APP_ORIGIN` al dominio público de la app. n8n comprueba el encabezado de origen antes de ejecutar los nodos y necesita ese valor escrito en el webhook. La sesión y el permiso de edición se verifican al recibir cada archivo.
- `local/` contiene el acceso y las comprobaciones del laboratorio local. El laboratorio usa PostgreSQL y PostgREST reales y una puerta local de acceso para las cuentas de prueba. Supabase Auth sustituye esa puerta en un proyecto alojado.
- El laboratorio usa una IA local por defecto. La variable privada opcional `LUMO_OPENAI_API_KEY` activa OpenAI al reiniciar n8n. Se guarda fuera del repositorio y el navegador jamás la recibe.

## Comprobaciones

`npm run test:n8n-direct` comprueba el formato, las referencias al TXT y la unión de bloques. `npm run build` compila la interfaz. El contrato SQL de `local/schema-contract.sql` se ejecuta únicamente en el laboratorio y revierte sus datos de prueba al terminar.
