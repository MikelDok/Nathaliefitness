@AGENTS.md

# NEA FITNESS — contexto del proyecto

## Qué es y para quién
PWA mobile-first de la marca **NEA FITNESS**, para **Nathalie, entrenadora personal**, y sus **clientas**.
Sustituye, entre otras cosas, el Excel de seguimiento de la entrenadora: programas de entreno con vídeo,
registro de series, progreso (peso, medidas, fotos), check-ins semanales,
nutrición (plan, diario con lector de código de barras, lista de la compra),
hábitos, chat 1 a 1 y agenda de citas. La entrenadora tiene su panel en `/coach`.
Hoy hay **una sola coach**, pero el esquema está preparado para varias (`coach_id`).
Coste objetivo: 0 €/mes (Vercel Hobby + Supabase Free). Fase actual: **piloto**.

Todo el producto (textos, comentarios, commits) va **en español**, con trato
en femenino a la clienta ("tu entrenadora", "estás lista"…).

## Stack
- **Next.js 16.4.6** (App Router, Turbopack). Lee `AGENTS.md`: esta versión
  tiene cambios respecto a lo conocido; consulta `node_modules/next/dist/docs/`.
- **React 19.2.8**, **TypeScript 5**, **Tailwind CSS 4** (tokens en
  `src/app/globals.css`: `bg`, `surface`, `raised`, `line`, `ink`, `muted`,
  `accent` dorado, `accent-ink`, `accent2` neutro cálido, `accent2-ink`, `ok`,
  `danger`). **Usa siempre tokens**,
  nunca colores sueltos (`red-300`, hex…): el tema claro solo redefine esos tokens.
- **Sistema visual** (rediseño 1/3, "deportivo y minimalista"):
  - Fuentes con `next/font/google` en el layout raíz (autoalojadas):
    **Barlow Condensed** 600/700 → `font-display` (h1, eyebrows, `.figure`,
    botones, chips, etiquetas de la barra; siempre en mayúsculas, tracking
    0.12–0.18em en etiquetas y -0.01em en títulos) y **Manrope** 400/500/700 →
    `font-sans` (resto del texto). Variables `--font-barlow` / `--font-manrope`
    mapeadas en `@theme inline`.
  - **Paleta "A · Minimal"** (negro, blanco y toques dorados; la eligió
    Nathalie en diciembre 2026, sustituye a la de la web de NEA). Tokens
    oscuros: bg `#0b0b0c`, surface `#1c1c1e`, raised `#28282b`, line
    `#313135`, ink `#f4f1ec`, muted `#a39d94`, accent `#d8b77e`, accent-ink
    `#0b0b0c`, accent2 `#d9d3c7`, accent2-ink `#0b0b0c`, ok `#7fc29b`, danger
    `#e8956b`. Claros: bg `#efede8`, surface `#ffffff`, raised `#e4e1da`, line
    `#d9d5cc`, ink `#141414`, muted `#57524a`, accent `#745824`, accent-ink
    `#fff`, accent2 `#3f3a33`, accent2-ink `#fff`, ok `#1f603b`, danger
    `#984410` (accent y danger claros, un punto más hondos que la propuesta
    `#765a26`/`#9a4511` para pasar AA sobre su tinte). surface/bg ≥ 1,15:1
    (tarjetas sin borde) y raised un escalón más. AA comprobado en ambos:
    todo el texto (ink, muted, accent, accent2, ok, danger) ≥ 4,5:1 sobre
    bg, surface, raised y sobre su tinte al 15 % (encima de bg y de
    surface). danger es naranja para no confundirse con el dorado. Si cambia
    bg, actualizar `THEME_COLOR` (`src/lib/theme.ts`) y el manifest.
  - **Botones y selección en ink, el dorado solo en detalles**: `.btn-primary`,
    `.chip-active` y todo lo relleno que se elige o se pulsa (día de la
    agenda, pestaña activa del panel en móvil, selector de tema, ejercicio de
    cargas, +250 ml del agua, burbujas propias del chat) van con fondo `ink` y
    texto `bg`. `accent` (dorado) solo en: "FITNESS" del logotipo de texto,
    anillo de Inicio, cifras destacadas, gráficas, resaltado del mapa
    corporal, pestaña activa de la barra inferior, checks de hábitos
    completados (`CheckDot`), contadores y badges de no leídos (sobre una
    pestaña activa en ink, invertidos: `accent-ink` con número dorado),
    enlaces, iconos activos, foco y tirador de los deslizadores.
  - **`accent2` (neutro cálido) solo** en: barra e icono del agua (`WaterCard`),
    checks de hábitos de Inicio y pestañas de semana/día de Nutrición
    (`chip(activo, true)` → `.chip-alt`, algo más gris que `.chip-active`).
  - Logo (`logo.png`, fondo casi negro): placa `.logo-mark` redondeada en los
    dos temas, con un filo de 1 px en `line` para que se separe del fondo
    negro del tema oscuro.
  - Clases base (en `@layer components`, así las utilidades las ajustan):
    `.card` (surface, sin borde, radio 14, padding 16), `.eyebrow`, `.figure`
    (display 700, tabular-nums), `.btn-primary` (píldora accent, display en
    mayúsculas, 44 px), `.chip` + `.chip-active`, `.field` (campo sin borde),
    `.logo-mark`. `h1` es display en mayúsculas por defecto (`@layer base`).
  - **Tarjetas solo para bloques de acción** (enlaces, botones); las listas de
    información van **planas** con separadores finos (`divide-y divide-line`).
  - Espaciado: márgenes laterales 20 px (`px-5`), 28 px entre bloques
    (`space-y-7`), 16 px dentro de tarjetas.
  - Iconos **lucide-react** a 20 px y trazo 1.75 (22 px en la barra) en vez de
    emojis decorativos de la interfaz. Los emojis solo en contenido que escribe
    la coach. Pantallas migradas: todas las de la clienta (Inicio, Entreno,
    detalle de ejercicio + `RestTimer`, Progreso, Nutrición, Compra, Hábitos,
    Check-in, Agenda, Mensajes, Sugerencias, FAQs, Perfil), BottomNav, login,
    `/recuperar`, `/nueva-contrasena`, `/privacidad`, y todo el panel de la
    coach (`CoachHeader`, Resumen, ficha, chat/agenda de la ficha, programas y
    constructor, nutrición, editor y lista de la compra, ejercicios,
    sugerencias, FAQs). Sin migrar: `diario/` (oculto). La hoja
    impresa de la compra sigue en papel blanco con hex (solo heredan la
    fuente de los h1).
  - Navegación del panel (`CoachHeader`): por debajo de md, rejilla de 3
    columnas (icono + etiqueta) sin deslizar; desde md, chips que
    saltan de línea si no caben. 12 pestañas (la primera, Plantillas; las
    últimas, Recetas, Alimentos y Ajustes); Mensajes lleva el contador de no leídos.
  - Panel: contenedor `max-w-5xl`; en escritorio, rejillas de 2 columnas
    (formulario en `.card` a un lado, lista plana al otro). Acciones de fila
    como iconos con `aria-label` (Pencil, Trash2, ArrowUp/ArrowDown,
    Eye/EyeOff, Copy). Badges ("Activo", "Plantilla", "Oculto", estados) como
    `chip` pequeño (`min-h-6 px-2.5 text-[10px]`).
  - **Borrados con doble toque**: `useConfirm` (`src/lib/useConfirm.ts`) +
    `DeleteButton`. El primer toque muestra "¿Borrar? Toca otra vez" y se
    desarma solo a los 3 s. Cualquier borrado nuevo debe usarlo (sin
    `confirm()` del navegador), y `deleteRow` (`src/lib/deleteRow.ts`): la RLS
    no da error si la sesión no puede borrar (responde con 0 filas), así que
    sin comprobarlo la pantalla diría "borrado" sin serlo.
  - Piezas comunes en `src/components/ui.tsx`: `PageHeader` (eyebrow + h1 de
    32 px, flecha de volver y acción opcionales), `EmptyState` (icono lucide de
    32 px en muted + una línea, sin caja), `CheckDot` (check redondo relleno en
    accent), `Avatar` (inicial en círculo), `ICON` (props de lucide: 20 px,
    trazo 1.75) y `chip(activo)`. Iconos por tipo de cita y de sugerencia en
    `src/components/icons.ts` (los `KINDS` de `lib/` ya no llevan emoji).
  - Dentro de una `.card` (surface), los campos y botones secundarios van en
    `bg-raised` para que se distingan. `.range` da estilo a los deslizadores
    (check-in). Componentes compartidos con el panel (`Chat`, `Appointments`,
    paneles de progreso, `ThemeSwitcher`) ya usan el sistema nuevo.
  - `Ring`: 108 px, trazo 12, sin halo, accent (ok con `done`). Frase del día
    de Inicio en `src/lib/quotes.ts` (7, una por día de la semana).
  **Zonas seguras (app instalada en iPhone)**: con `viewportFit: "cover"`
  y la barra de estado `black-translucent`, la página empieza bajo la hora y
  la batería. Todo contenedor que toque el borde superior suma
  `env(safe-area-inset-top)` (`pt-[calc(env(safe-area-inset-top)+…)]`):
  layout de pestañas, `CoachHeader`, detalle de ejercicio, login, recuperar,
  nueva contraseña, privacidad, créditos, bienvenida y el escáner. Lo fijo
  abajo (BottomNav, `RestTimer`, hoja de la guía) y el relleno inferior de
  las pantallas suman `safe-area-inset-bottom`. Una pantalla nueva fuera de
  esos layouts debe hacer lo mismo. En el navegador normal valen 0.
  Los títulos que reciben el foco por código (`h1[tabindex="-1"]`) no
  muestran anillo de foco.
- **Supabase** (`@supabase/supabase-js` 2.112): Auth email+contraseña,
  Postgres con RLS, Storage, Realtime (chat).
- Otras: `web-push` (avisos push, solo en el servidor), `lucide-react` (iconos), `react-muscle-highlighter` (mapa corporal),
  `@zxing/browser` (código de barras → Open Food Facts), `xlsx`
  (exportar progreso a Excel desde la ficha de la clienta), `recharts`
  (gráficas de progreso).
- Despliegue: **Vercel**, se redespliega solo con cada push a `main` en
  GitHub (`MikelDok/Nathaliefitness`).
- Sin tests ni ESLint configurados. Verificación: `npm run build` + probar en
  `npm run dev`. Pruebas en script: `node scripts/probar-categorias.mjs`
  (categorías de la lista de la compra), `node scripts/probar-revisiones.mjs`
  (fechas de las revisiones), `node scripts/probar-push.mjs` (envío de
  avisos push, sin red ni datos reales), `node scripts/probar-alimentos.mjs`
  (macros por gramos y productos de Open Food Facts),
  `node scripts/probar-dieta.mjs` (ingredientes con alimentos, totales,
  raciones, suma en la lista de la compra y clave de las casillas) y
  `node scripts/probar-meet.mjs` (enlaces de Meet y cuándo sale el botón) y
  `node scripts/probar-pagos.mjs` (renovaciones, vencimientos e ingresos) y
  `node scripts/probar-avisos.mjs` (avisos automáticos: quién, cuándo, sin repetir) y
  `node scripts/probar-necesidades.mjs` (cuestionario, ajustes y avisos de la calculadora).

## Arquitectura
- Casi todas las páginas son **client components** (`"use client"`) que leen
  y escriben directamente en Supabase con `getSupabase()` (`src/lib/supabase.ts`,
  cliente singleton, flujo de auth **implícito** por defecto). La seguridad la
  da **RLS**, no el frontend.
- **Modo demo**: sin variables de entorno, `getSupabase()` devuelve `null` y
  las pantallas usan `src/lib/demo-data.ts`. `NEXT_PUBLIC_REQUIRE_AUTH=false`
  fuerza la demo aunque haya Supabase (`src/lib/config.ts`).
- La sesión se comparte entre pestañas del navegador: `CoachGate` cierra el
  panel si en otra pestaña se entra con otra cuenta. Para probar clienta y
  coach a la vez, una de las dos en una ventana de incógnito.
- Protección de rutas en cliente: `AuthGate` (pestañas de clienta: sin sesión →
  `/login`, coach → `/coach`, clienta sin `profiles.onboarded_at` →
  `/bienvenida`; si esa consulta falla, no redirige) y `CoachGate` (panel). `homePath()` en
  `src/lib/auth.ts` decide el destino según `profiles.role`.

## Estructura y rutas
```
src/app/
  login/                 Acceso (público)
  recuperar/             Pedir enlace de recuperación (público)
  nueva-contrasena/      Destino del enlace del correo (público)
  privacidad/            Política de privacidad piloto (público)
  creditos/              Licencias de terceros (público, lee THIRD_PARTY_NOTICES.md)
  bienvenida/            Bienvenida de la clienta (3 pantallas; ?repaso=1 desde Perfil)
  cuestionario/          Cuestionario inicial (tras la bienvenida y desde Perfil)
  (tabs)/                Clienta, con AuthGate + BottomNav
    page.tsx             Inicio
    entreno/  progreso/  nutricion/  diario/  compra/
    habitos/  checkin/   mensajes/   agenda/  perfil/
    sugerencias/  faqs/  (se llega desde Perfil; diario/ sin accesos, oculto)
    (pdf)/ (grupo aparte, sin BottomNav): nutricion/pdf  entreno/pdf  progreso/pdf
    guia/                Guía de ejercicios con mapa corporal (desde Entreno)
  ejercicio/[id]/        Detalle de ejercicio + registro de series
  coach/                 Entrenadora, con CoachGate
    page.tsx             Panel (lista de clientas)
    clientes/[id]/       Ficha de clienta (+ /chat, /agenda, /pagos, /informe imprimible)
                         nutricion/[id] y programas/[id] tienen además /pdf
    plantillas/          Todas las plantillas (entreno y nutrición): abrir, duplicar, cargar a una clienta
    programas/[id]  ejercicios/  nutricion/[id] (+ /compra imprimible)  recetas/
    alimentos/           Base de alimentos (historial, búsqueda, escáner)
    importar/            Subir un PDF o Word → plantillas (+ copia para una clienta)
    ajustes/             Configuración de la calculadora nutricional (0035)
    pagos/               Cifras del mes, vencimientos e ingresos (0032)
    sugerencias/  faqs/  mensajes/
src/components/          AuthGate, CoachGate, BottomNav, Chat, Appointments,
                         BarcodeScanner, PasswordForm, ChangePassword, …
src/lib/                 supabase, config, auth, chat, agenda, ics,
                         measurements, media, demo-data
supabase/migrations/     SQL numerado, se ejecuta a mano en el SQL Editor
```

## Modelo de datos y RLS clave
- `profiles` (1:1 con `auth.users`): `role` (`coach` | `client`), `coach_id`
  (la entrenadora de cada clienta). Se crea por trigger al registrarse y se
  asigna a la coach automáticamente (0002, 0003).
- Función `is_coach_of(target)`: base de casi todas las policies de la coach.
  Patrón general: la clienta accede a sus filas (`client_id = auth.uid()`), la
  coach a las de sus clientas (`is_coach_of(client_id)`).
- **Fotos de progreso**: la coach SOLO ve las que la clienta marca
  (`progress_photos.shared_with_coach`, por defecto `false`), tanto en la tabla
  como en el bucket `progress-photos` (0005). No relajar nunca esta regla.
- **Hilos por `client_id`**: chat (`messages`) y citas (`appointments`) no tienen
  tabla de conversación; el hilo ES la clienta y la coach se deriva de
  `profiles.coach_id`. Si falla un envío, el texto se queda en el campo y el
  error real de Supabase va a la consola (`[Chat]`). Ficheros del chat en el bucket privado `chat-media`,
  carpeta `{client_id}/…`, controlados por `in_chat_thread()`.
- **Bandeja de chats** (`/coach/mensajes`, pestaña "Mensajes" del panel con
  contador de no leídos): una fila por clienta con el último mensaje
  (`messagePreview`: texto, "Foto" o "Vídeo"), hora relativa (`inboxTime`
  en `src/lib/chat.ts`) y no leídos (de la clienta con `read_at` null).
  Última actividad primero; sin mensajes, al final. Abre el chat de la
  ficha. Sin migración: lee `messages` con la RLS y agrega en el cliente
  (los 300 mensajes más recientes y, si no basta, una consulta por clienta
  que falte), y se refresca con Realtime (INSERT y UPDATE de `messages`),
  al volver a la pestaña y, en el contador, al cambiar de pantalla.
  **Mejora futura** si crecen las clientas o los mensajes: una vista o RPC
  (`distinct on (client_id)` + recuento de no leídos) que devuelva una fila
  por hilo; hoy `unreadByThread` trae una fila por mensaje sin leer (tope
  de 1000 filas de la API).
- Citas: no se borran (sin policy de delete); se cancelan con `status`.
- Registro de series (`exercise_logs`): **un registro por clienta, ejercicio
  del programa y día** (índice único, 0015) y **guardado automático** desde
  el detalle de ejercicio (`src/lib/logDraft.ts`): el primer ✓ crea el
  registro (upsert), los siguientes lo actualizan y desmarcar todas lo borra;
  reps/kg de una serie marcada se envían 0,8 s después de editar y la nota al
  salir del campo. `sets` guarda **solo las series marcadas** como
  `{reps, kg, n}` (`n` = nº de serie; los registros antiguos no lo llevan y
  todos los lectores usan solo `reps`/`kg`). Mientras Supabase no confirma,
  borrador en `localStorage["nea:log:{ejercicio}:{día}"]`; se reenvía al
  volver la conexión, al siguiente ✓, al abrir cualquier ejercicio o Entreno.
  Entreno da un ejercicio por hecho desde la primera serie (también si está
  pendiente de enviar). "Última sesión" es la última anterior a hoy. El botón
  final es "Siguiente ejercicio" (siguiente visible del día) o "Volver al
  entreno".
- **Esquema de series** (`program_exercises.set_scheme`, texto): fuente
  única `src/lib/scheme.ts`. Formato canónico: series separadas por "/" y
  rango con guion dentro de cada una (`6-10/6-10/6-10/6-10`, `10/10/10/10`,
  `8/8/6`); lo que no son series (cardio, calentamiento: "15 min") es texto
  libre. `parseScheme` lee también lo antiguo (espacios, `4x10`, `4x6-10`,
  `10-10-10-10` = 4 series; dos números con guion = rango de 1 serie).
  `schemeSummary` ("4 series · 6-10 reps", cabecera del detalle) y
  `schemeShort` ("4×6-10", listas de Entreno y del constructor). El
  constructor usa `SchemeEditor` (tipo, series − N +, reps fijas/rango,
  "Personalizar por serie", texto libre para cardio y calentamiento,
  descanso) al añadir y al tocar una fila ya añadida; la fila muestra el
  descanso como texto. En el detalle de ejercicio hay una fila por serie con
  su objetivo encima del campo; las fijas vienen con su número, las de rango
  con las reps de esa serie en la última sesión (o el mínimo), y un esquema
  de texto da una sola fila. `supabase/convertir_esquemas.sql` (no es
  migración, se aplica a mano una vez) pasa los 2 esquemas antiguos de la
  base a canónico; la app los lee bien igualmente.
- **Hábitos**: se archivan (`habits.active = false`), no se borran:
  `habit_logs` tiene `on delete cascade`. En la ficha, lápiz (título en
  línea), Archivar/Reactivar (archivados tachados y al final) y papelera
  solo si el hábito no tiene ningún registro (se comprueba otra vez justo
  antes de borrar). Inicio y `/habitos` de la clienta solo muestran los
  activos; ella también puede archivar, pero **solo Nathalie reactiva**
  (desde la ficha). Decisión tomada (opción A, diciembre 2026): no se
  distingue quién archivó cada hábito, así que no hay "Pausar/Reactivar"
  para la clienta.
- Constructor: flechas para subir/bajar (renumera el día 1..n), selector
  para cambiar el ejercicio de una fila (misma fila: sus `exercise_logs`
  se conservan) y **nota para la clienta** (`program_exercises.coach_notes`),
  que ella ve en el detalle del ejercicio ("Nota de tu entrenadora") y con
  un icono en Entreno. Duplicar y copiar semana copian `coach_notes` y
  `hidden`.
- Programa activo: como mucho uno por clienta, vía RPC `set_active_program` (0008).
- **Plantillas de nutrición y plan activo** (0021, lógica en
  `src/lib/mealPlans.ts`): una plantilla es un `meal_plan` con
  `client_id` null; `meal_plans.goal` (`volumen` | `definicion` |
  `mantenimiento`, opcional, lista fija `GOALS`) sirve para filtrarlas
  (también por rango de kcal, `KCAL_RANGES`). `meal_plans.is_active`: como
  mucho **un plan activo por clienta** (índice único parcial) y **la
  clienta solo ve el activo** (Nutrición, Compra y el diario filtran
  `is_active`; sin activo, estado vacío). Desde la 0022 lo garantiza
  también la RLS: "client reads own meal_plan" y "client reads own meals"
  solo dejan leer su plan activo y sus comidas (los planes en preparación
  y las plantillas no los lee). Reglas de activación:
  - una plantilla nunca está activa (check `meal_plans_active_needs_client`);
  - un plan nuevo, asignado o duplicado para una clienta se activa solo si
    ella no tiene ninguno activo (trigger `meal_plans_auto_activate`); si
    no, queda **en preparación** hasta pulsar "Activar";
  - "Activar" usa la RPC `set_active_meal_plan` (patrón de la 0008, solo
    la coach): desactiva el resto en la misma transacción;
  - borrar el plan activo deja a la clienta sin activo (no se activa otro
    solo).
  **Asignar o duplicar COPIA** el plan (objetivo, kcal y macros, semanas)
  con todas sus comidas (foto, ingredientes, instrucciones) en una sola
  transacción: RPC `duplicate_meal_plan(plan, clienta | null, título)`. La
  fecha de inicio no se copia (es de cada clienta). Cambiar la plantilla
  no toca los planes asignados. En `/coach/nutricion`: secciones
  Plantillas y Planes de clientas, Duplicar (como plantilla o para una
  clienta, título "(copia)" editable) y borrar con doble toque (comidas en
  cascada; sus fotos siguen la regla de foto en uso). En la ficha, bloque
  Nutrición (`components/ClientNutrition.tsx`): plan activo, los que están
  en preparación con Activar y "Asignar plan" desde una plantilla, que abre
  el editor. El editor muestra para quién es el plan y su estado.
- Medidas (0019): orden de Nathalie: Peso, Cuello, Pecho, Bíceps izq/der,
  Cintura, Cadera, Muslo izq/der, Gemelo izq/der. Columnas por lado:
  `biceps_l_cm`/`biceps_r_cm`, `thigh_l_cm`/`thigh_r_cm`,
  `calf_l_cm`/`calf_r_cm` (`numeric(5,1)`). Cada `Field` lleva `short`
  (tablas, chips, historial), `group`/`side` (la pareja va en una misma fila
  del formulario, `EXTRA_ROWS`) y `legacy`. De legado: `arm_cm`, `thigh_cm`,
  `calf_cm`, `shoulders_cm` y `legs_cm`: fuera del formulario y visibles
  (historial, gráficas, ficha, Excel, informe) solo si tienen datos; no se
  convierten a izquierdo/derecho.
- Medidas: definición única en `src/lib/measurements.ts` (formulario, ficha,
  Excel e informe); añadir una medida = tocar ese archivo + una migración.
- `profiles` tiene **permisos de columna** (0012): la clienta solo puede
  actualizar `full_name`, `avatar_url`, `goals`, `dietary_prefs` y
  `water_goal_ml`; nunca `role` ni `coach_id`. Si se añade una columna
  editable por la clienta, hay que añadirla al `grant update (...)`.
- Notas privadas de la coach: tabla `client_notes` (solo policy de coach), no
  columna en `profiles`: los permisos de columna son por rol de Postgres y
  coach y clienta comparten `authenticated`, así que una columna en su propia
  fila sería legible por la clienta. Por apartados desde la 0031
  (`components/ClientNotes.tsx`): `allergies`, `disliked_foods`,
  `wanted_foods`, `exercise_prefs` y la nota libre de siempre (`body`), cada
  uno se guarda solo al salir del campo. `AllergyNotice` ("Alergias: …") sale
  arriba de la ficha y en el editor de su plan; si no se pueden leer, el
  editor lo dice. Son texto libre: cruzarlas con los ingredientes está
  pendiente. Se leen con `select("*")` para que la ficha funcione sin la 0031.
- **Foto de perfil** (0031, `src/lib/avatars.ts`): bucket **privado**
  `avatars` (2 MB, JPG/PNG/WebP), un archivo por clienta en
  `{su id}/avatar.ext` (la policy no admite otro nombre).
  `profiles.avatar_url` guarda **la ruta, no una URL**: se firma con
  `useAvatars(filas)` y se pinta con `UserAvatar` (sin foto o si falla, la
  inicial). La clienta la sube, cambia o quita en Perfil (`AvatarEditor`, a
  512 px); la coach solo la ve (Resumen, ficha, bandeja y chat).
- **Google Meet** (0031, `src/lib/meet.ts`, `components/Meet.tsx`): enlace
  fijo de la coach en `profiles.meet_url` (Resumen → Videollamadas; se cambia
  solo con la RPC `set_meet_url` y se lee con `coach_meet_url()`, porque la
  clienta no lee la fila de su coach) y uno opcional por cita en
  `appointments.meet_url`, que gana al fijo y que solo cambia la coach
  (trigger `appointments_guard_meet_url`). "Unirse a la videollamada" sale
  solo en citas de tipo videollamada, confirmadas y con enlace, desde 15 min
  antes hasta el final. Una cita en curso sigue en la lista de próximas.
- **Revisiones periódicas** (0023, lógica en `src/lib/reviews.ts`):
  pesaje, medidas y fotos cada `profiles.review_every_days` días (7, 14,
  21 o 28; 14 por defecto). Reglas:
  - cuenta como hecha cuando la clienta guarda una medición con **algún
    valor** (peso o cualquier medida; una fila solo con nota no cuenta).
    Las fotos se recuerdan en el aviso, pero no son obligatorias;
  - próxima = última medición + frecuencia; le toca si hoy ≥ próxima.
    Sin ninguna medición le toca desde el primer día ("Registra tus
    medidas iniciales") y el retraso se cuenta desde su alta;
  - fechas en días locales (`reviewStatus`, `daysBetween` con
    `src/lib/dates`); el servidor no calcula fechas (su `current_date` es
    UTC). Prueba: `node scripts/probar-revisiones.mjs` (hoy justo, ayer,
    cambio de mes y de año, bisiesto, cambio de hora, primera vez);
  - **permisos**: la clienta lee su frecuencia pero no la cambia (la
    columna NO está en el `grant update (...)` de `profiles`; no añadirla:
    coach y clienta comparten el rol `authenticated`). La coach la cambia
    solo con la RPC `set_review_frequency(clienta, días)` (security
    definer: comprueba `is_coach`, `is_coach_of` y el valor);
  - `review_overview()` (security invoker, con la RLS de quien llama): una
    fila por clienta con frecuencia, última revisión y alta. La clienta
    solo ve la suya; la coach, las de sus clientas.
  Pantallas: tarjeta en Inicio solo si le toca (`ReviewCard`, lleva a
  `/progreso#medicion`, que baja al formulario y enfoca el peso); en
  Progreso una línea "Próxima revisión: miércoles 16 dic" (`ReviewLine`).
  Panel: bloque Revisiones en la ficha (`ClientReview`: frecuencia,
  última y próxima) y "Revisiones pendientes" en el Resumen
  (`ReviewsPending`, de más retraso a menos; sin ninguna, no sale). Sin
  la 0023 aplicada no sale ningún aviso. El recordatorio push: «Avisos automáticos».
- Agua: `water_logs` (una fila por clienta y día, `ml`); objetivo en
  `profiles.water_goal_ml` (2000 por defecto).
- Ejercicios ocultos: `program_exercises.hidden`. Es presentación, no
  seguridad: la RLS no cambia (los registros antiguos conservan el nombre) y
  Entreno filtra `hidden = false`. Duplicar y copiar semana lo copian.
- Tema claro/oscuro: `html[data-theme="light"]` redefine los tokens en
  `globals.css` (contraste AA comprobado; acento claro `#745824`). Preferencia
  en `localStorage["nea:theme"]` (`dark` por defecto | `light` | `system`),
  lógica en `src/lib/theme.ts`. Script inline en el `<head>` del layout raíz
  (sin parpadeo) + `ThemeSync` (reaplica tras el remontaje de Strict Mode en
  desarrollo y sigue a "Sistema"). Selector `ThemeSwitcher` en Perfil y en la
  cabecera del panel. Los PDF (`.sheet`) son papel blanco con los tokens
  claros en ambos temas; el manifest se queda en el bg oscuro (`#0b0b0c`).
- **Fechas de calendario en hora local**: `src/lib/dates.ts` es la fuente
  única (`localDay`, `localMonday`, `parseLocalDay`, `addDays`) para
  `performed_at`, `logged_on` (hábitos y agua), `week_start` (check-ins),
  `measured_at`, `eaten_on` y los "hoy" de Inicio, Entreno y la agenda. Nunca
  `toISOString().slice(0, 10)` (da el día en UTC: en España, entre las 00:00
  y la 01:00/02:00 contaba como el día anterior) ni `new Date("YYYY-MM-DD")`
  para mostrar una fecha. `toDay`/`parseDay` (progress) y
  `dateKey`/`parseDateKey` (agenda) son alias de estas.
- Cifras decimales en pantalla con coma: `fmtNum` / `fmtDelta` de
  `src/lib/progress.ts` (el Excel conserva números).
- **PDF** (`components/print/`): vistas imprimibles + `window.print()`, A4, sin
  librerías. `PrintPage` pone la barra (no se imprime) y la hoja `.sheet`
  (`globals.css`): tokens claros, **nada por debajo de 11 pt**.
  - `MealPlanPdf` y `ProgramPdf`: con id, la coach (editor, Plantillas); sin id,
    el plan activo de la clienta. `?semana=2` elige la semana; `volver=lista`
    vuelve a Plantillas.
  - Nutrición: la semana en una página si cabe (`Week` mide una copia oculta de
    182 mm); si no, una por día; su compra al final. La clienta no ve kcal ni
    macros y su consulta no los pide; la coach, con casilla sin marcar.
  - Entreno: los ejercicios ocultos no salen, tampoco para la coach.
  - `EvolutionPdf` (`/coach/clientes/[id]/informe` y `/progreso/pdf`): rango,
    peso, medidas y fotos. **La coach, solo las compartidas**; la clienta, todas
    las suyas. "Primera y última" va por ángulo. URLs firmadas de 120 s; no deja
    imprimir hasta que cargan, y la que falla deja un hueco con aviso. La gráfica
    es un SVG propio: Recharts mide la pantalla y no sirve para papel.
- **Pagos, ingresos y altas/bajas** (0032, solo la coach; la app NO cobra).
  Cálculos puros en `src/lib/billing.ts`; formulario único `PaymentForm`.
  - `client_billing` (cuota, una fila por clienta), `payments` y
    `client_status_log`. Nada de esto va en `profiles`: la clienta lee su
    fila. Borrar una clienta borra también sus pagos (cascade).
  - **Próxima renovación** (`next_due`): la mueve el trigger
    `payments_next_due` al registrar, editar el periodo o borrar un pago, en
    la misma transacción; la app no la calcula aparte. Nunca retrocede por un
    pago antiguo y respeta la corregida a mano. Puntual pagada → null.
  - Se conserva el día de inicio (31 ene → 28 feb → 31 mar), salvo que la
    renovación se corrija a otro día (`nextRenewal`).
  - **Estado** (activa, pausada, finalizada) = último cambio por fecha; sin
    historial, activa. El alta la apunta el trigger `profiles_log_signup`.
    Pausada o finalizada: sin vencimientos y fuera de "Necesitan un empujón"
    y "Revisiones pendientes" del Resumen. **No cambia su acceso a la app.**
    Al reactivar se pide la nueva renovación.
  - Cobrado = pagos con fecha del mes; previsto = renovaciones que caen en el
    mes, pagadas o no; vencido = todas las cuotas atrasadas (hoy no cuenta
    como vencida). Importes con `parseNum(texto, 2)` y `fmtEuro`; sumas con
    `sum` (céntimos).
  - Aviso `DuePayments` en el Resumen (vencidas y a 7 días) y aviso push diario (0034).
- **Cifras escritas a mano**: fuente única `parseNum` (`src/lib/numbers.ts`).
  Acepta coma o punto decimal; un punto seguido de exactamente 3 cifras es de
  miles ("1.900" → 1900, "1.900,5" → 1900,5); vacío → null; redondea a 1
  decimal; devuelve `NaN` si no es una cifra no negativa, para avisar en vez
  de guardar 0. La usan el alta y el editor de planes de comida; los campos
  van como `type="text" inputMode="decimal"`. Medidas (Progreso) tiene su
  propio lector y se queda así.
- Gráficas de progreso: cálculos puros en `src/lib/progress.ts` (rangos,
  series por medida, kg máximo por sesión y ejercicio, formatos es-ES; las
  fechas `YYYY-MM-DD` se leen como locales con `parseDay`). Gráfica base
  `components/charts/TrendChart` (colores con `var(--color-…)`) y paneles en
  `components/progress/` (`TrendPanel`, `MeasurePanel`, `LoadsPanel`, con
  prop `compact` para la ficha). Diferencias en color neutro.
- Planes de comida por semanas (0014): `meal_plans.weeks` (1-4) y
  `meals.week` (por defecto 1, los planes antiguos son de 1 semana). Con
  `starts_on`, la semana actual la calcula `currentWeek` (`src/lib/meals.ts`)
  y **rota** al acabar el plan; sin fecha, semana 1. El editor bloquea bajar
  el nº de semanas si las que se quitan tienen comidas. "Copiar semana" como
  en programas. Duplicar y asignar planes: ver "Plantillas de nutrición y plan activo".
- Lista de la compra: lógica única en `src/lib/shopping.ts` (`parseLine`,
  `aggregate`, `formatItem`, `toPlainText`). `parseLine` ignora guiones y
  viñetas al principio ("- 20 g pan wasa"). La clienta (`/compra`) elige una
  semana; la coach (`/coach/nutricion/[id]/compra`) varias, copia texto para
  WhatsApp e imprime una hoja blanca (con hex).
  **Agrupada por categorías del súper** (sin IA, sin migración), en este
  orden: Frutas y verduras · Carne y pescado · Huevos y lácteos · Pan,
  cereales y legumbres · Despensa · Congelados · Bebidas · Otros; solo las
  que tienen algo, alfabético dentro. `categorizeItem(nombre)` y
  `groupByCategory` en `src/lib/shopping.ts`; lo usan las dos pantallas,
  la hoja impresa y el texto de WhatsApp (cabeceras `*Categoría*`). La
  clienta ve cada producto en su categoría, con lo marcado tachado al
  final, "x de y" por categoría y "Desmarcar todo" (doble toque).
  Los alimentos de la base se suman por `food_id`.
  **Si algo cae en "Otros", añade la palabra en `CATEGORY_KEYWORDS`**
  (mismo archivo), en la categoría que toque: da igual tildes, mayúsculas
  y singular/plural ("tomate" vale para "Tomates"). Reglas: se comparan
  palabras enteras ("pan" no atrapa "panceta"); gana la expresión más
  larga ("tomate frito" → Despensa aunque "tomate" sea verdura; "leche de
  avena" → lácteos aunque "avena" sea cereal); a igualdad, la que sale
  antes; `congelado/a` manda a Congelados (`FROZEN`) y
  `lata/conserva/bote/tarro/frito` pasan fruta, verdura, carne y pescado a
  Despensa (`PRESERVED`: "atún en lata"). Tras tocar el diccionario:
  `node scripts/probar-categorias.mjs` (casos esperados, incluidos los
  falsos positivos; añade ahí el caso nuevo).
- **Casillas de la lista de la compra** (0031, `src/lib/shoppingChecks.ts`):
  `shopping_checks` guarda una fila por producto **marcado** (clienta, plan,
  semana, `item_key`); desmarcar la borra. `item_key` sale de `itemKey`
  (`src/lib/shopping.ts`): nombre normalizado + unidad, sin cantidad. Si se
  cambia cómo se calcula, se desmarca lo que tengan marcado. Los checks de
  productos que ya no están se ignoran. No caducan: al repetir semana sigue
  marcado hasta "Desmarcar todo" (borra toda la semana). Cada toque se ve al
  momento y queda pendiente (en memoria) hasta que se confirma; se reintenta
  al volver la conexión o a la app, que es también cuando se lee lo del otro
  móvil (sin Realtime a propósito). La coach no las lee (sin policy).
- Macros de nutrición en `numeric(6,1)` (0018) en `meals` y `meal_plans`.
  **La clienta no ve kcal ni macros** (decisión de Nathalie, para todas, sin
  opción por clienta): la pestaña Nutrición ni siquiera pide esas columnas.
  Es presentación, no seguridad: la RLS le deja leerlas. El panel de la coach
  las muestra y edita. El título del plan lo ve la clienta, así que no debe
  llevar kcal. Las comidas se editan con el lápiz de cada fila (mismo
  formulario lateral; conserva plan, semana y día).
- **Apartado Plantillas** (`/coach/plantillas`, primera pestaña del panel):
  todas las plantillas, en Entreno (`programs.is_template`) y Nutrición
  (`meal_plans` con `client_id` null; pestaña en `?tab=nutricion`), con
  buscador y filtro por objetivo. Sin migración: no hay fecha de
  modificación, se enseña la de creación.
  - Abrir usa los editores de siempre con `?from=plantillas`: la flecha
    vuelve a Plantillas (también desde la lista de la compra y el importador).
  - **Cargar a una clienta** COPIA la plantilla y activa la copia en el
    momento (el anterior queda inactivo, no se borra), aunque ya tuviera otro.
    Es distinto de "Asignar plan" en la ficha y "Duplicar" en Nutrición, que
    la dejan en preparación si ya tiene uno activo. El título de la copia se
    puede cambiar antes: lo ve la clienta.
  - Copiar un programa: `copyProgram` y `activateProgram`
    (`src/lib/programs.ts`), también en Programas; si falla a mitad, borra lo
    creado. Planes: `copyPlan`/`activatePlan`.
- **Login**: el correo se limpia con `normalizeEmail` (sin espacios y en
  minúsculas; el iPhone añade un espacio al autocompletar) y `loginErrorText`
  distingue demasiados intentos, sin conexión y credenciales (`src/lib/auth.ts`).
- **Importar un documento, PDF o Word** (`/coach/importar`, desde Plantillas, Programas y
  Nutrición, "Subir documento"): lee el formato habitual de Nathalie (tabla
  LUNES…DOMINGO, consejos y tablas "DÍA n · SERIES · REPETICIONES ·
  DESCANSO") y crea un programa y un plan de comidas normales, editables.
  Sin IA y sin subir el archivo: `pdfjs-dist` (carga diferida, build
  `legacy`) en el navegador.
  - **Siempre crea la plantilla**; si se elige una clienta, además su copia,
    activa por defecto (casilla "Que lo vea ya"). Mismo nombre en las dos,
    editable antes de guardar.
  - **Word (.docx)**: `src/lib/docxPages.ts` lo lee con `mammoth` (carga
    diferida) y recoloca sus tablas como páginas con texto y bordes, para que
    `importPlan.ts` sea el mismo que con el PDF. Admite viñetas automáticas,
    celdas combinadas y el "DÍA n" escrito encima de la tabla. Probado con
    documentos de prueba, aún no con un Word de Nathalie. `.doc` no:
    "Guárdalo como .docx o PDF".
  - `src/lib/pdfPages.ts` saca texto con posición y bordes de las tablas;
    `src/lib/importPlan.ts` (puro) lo interpreta; `src/lib/importSave.ts`
    guarda (si algo falla, borra lo creado) y la pantalla deja revisar antes.
  - **Nada se inventa ni se pierde**: "FALLO" → esquema `4 x fallo`
    (`parseScheme` da `count` y salen 4 filas en el detalle); "NECESARIO" →
    `rest_seconds` null + nota; "10-12/10-12" en 3 series → 3 series de
    10-12 con nota de un lado y el otro, con aviso; texto fuera de las
    tablas → indicaciones. Las franjas no vienen escritas: se suponen por
    nº de filas y se pueden cambiar. Las comidas sin título
    reciben un nombre por sus alimentos (`nameFromIngredients`, reglas
    fijas), editable al revisar. El texto dentro de imágenes no se lee
    (el fijo de Nathalie está en `TRAINING_TIPS`).
  - Ejercicios: se enlazan solos si el nombre es igual al de la biblioteca;
    los parecidos solo se sugieren y el resto se crea sin vídeo.
  - Las semanas del programa repiten los días del documento.
  - Al guardar se abre el programa creado (o el plan, si no hay programa); con
    avisos, se queda en la pantalla para leerlos. En las listas, lo creado en
    las últimas 24 h lleva la etiqueta "Nuevo" (`isNew`, `src/lib/dates.ts`).
  - Pruebas: `node scripts/probar-importar.mjs` y, para ver qué se lee de un
    documento, `node scripts/leer-documento.mjs plan.pdf` (o `.docx`). No subir documentos de
    clientas al repositorio.
- **Indicaciones generales** (`components/PlanNotes.tsx`): `programs.notes` y
  `meal_plans.notes` (0027). La coach las edita en los dos editores; la
  clienta las ve plegadas en Entreno y Nutrición. Las de `meal_plans` se leen
  en una consulta aparte, para que sin la 0027 el plan se siga viendo.
- **Orden de los macros (regla global)**: siempre **Proteína · Grasa ·
  Hidratos**, con las kcal delante si aparecen ("370 kcal · P 13,2 · G 6,7 ·
  C 59,5"). Vale para formularios (`MacroFields`), listas, fichas y totales.
- **Base de alimentos** (0025, `/coach/alimentos`, solo la coach; las
  clientas no leen nada). Todo en gramos y 4 valores **por 100 g**: kcal,
  proteína, grasa, hidratos. Lógica en `src/lib/foods.ts` (`macrosFor`,
  búsqueda, historial), ficha reutilizable en `components/FoodSheet.tsx`.
  - `foods`: `coach_id` null = base común importada (solo lectura:
    `bls`, la 0026); con `coach_id`, los suyos: `propio` (a mano, los
    edita y borra) u `off` (Open Food Facts). `source_ref` = código de
    barras o código BLS. Índice único (`source`, `source_ref`): con una
    segunda coach habría que añadirle `coach_id`, o no podría guardar un
    producto que ya tenga la primera. `search_text` (generada, sin tildes)
    es donde se busca.
  - **Base común: BLS 4.0** (0026): 758 genéricos crudos y cocinados del
    Max Rubner-Institut (CC BY 4.0: hay que citarlo; está en la ficha y en
    `/creditos`), elegidos y traducidos a mano. La migración se genera con
    `node scripts/generar-alimentos-bls.mjs <excel> <salida.sql>` desde el
    Excel `NEA_alimentos_para_revisar.xlsx` (fuera del repositorio). Está
    cargada **sin la revisión de Nathalie**: cuando llegue, el mismo script
    da el SQL de la migración siguiente (actualiza por código, conserva el
    historial y borra los marcados "No").
  - `food_usage`: historial por alimento y franja (`slot` '' = sin franja).
    Se apunta con la RPC `register_food_use`. Borrar un alimento borra su
    historial. En Alimentos, Guardar solo apunta el uso; en el día de la
    dieta, además, añade el alimento.
  - **Open Food Facts**: va por `/api/alimentos` (`src/lib/offServer.ts`,
    solo coaches) porque el navegador no deja fijar el `User-Agent` que
    piden. Límites: 10 búsquedas y 15 fichas por minuto e IP, y **prohíben
    buscar mientras se teclea**: la base propia se busca al teclear (300 ms)
    y OFF solo con Intro o el botón. No cambiarlo. Texto →
    `search.openfoodfacts.org` filtrado a España (`cgi/search.pl` da 503 a
    menudo); código → `api/v2/product`. Se descartan los productos sin los
    4 valores o con valores imposibles. Se guardan en `foods` la primera vez
    que se usan. Licencia ODbL: la ficha cita y enlaza la fuente.
  - Prueba: `node scripts/probar-alimentos.mjs`.
- **Día de la dieta con alimentos** (0030, `/coach/nutricion/[id]`): la
  coach busca un alimento, pone los gramos y Guardar; todo se suma solo.
  - **Ingredientes** (`meals.ingredients` y `recipes.ingredients`, jsonb), dos
    formatos que conviven: **texto** ("200 g lentejas": comidas a mano o
    importadas, macros a mano) y **alimento en gramos** `{name, qty, unit:"g",
    food_id, kcal100, protein100, fat100, carbs100}`, con una COPIA de los
    valores: editar o borrar el alimento no cambia la dieta. **Todo lo que lea
    ingredientes debe aceptar los dos** (`Ingredient`, `isFood`,
    `ingredientText` en `src/lib/ingredientText.ts`, que es lo único que
    importan las pantallas de la clienta; el cálculo está en
    `src/lib/ingredients.ts`). La clienta ve "150 g Pechuga de pollo", nunca
    kcal; los valores por 100 g sí van en la respuesta de la API
    (presentación, no seguridad, como los macros).
  - Con alimentos, los totales son la suma de sus filas ya redondeadas y se
    guardan en las columnas de siempre. Una comida de texto no admite
    alimentos: el + de su franja crea otra.
  - El + sigue con la última comida de la franja si aún tiene el nombre
    propuesto; si tiene nombre propio (o es una receta), crea una nueva. Se
    cambia en el selector "Plato". El nombre propuesto (`proposedName`) se
    actualiza solo hasta que ella lo cambia. Quitar el último alimento borra
    la comida si no tiene nada más suyo.
  - Objetivo = `meal_plans.kcal_target`; sin él, ni barra ni %.
  - "Escribir una comida a mano" conserva el formulario de siempre.
- **`FoodPicker`** (`components/FoodPicker.tsx`) es el buscador único (historial,
  búsqueda, escáner, crear alimento, recetas): lo usan Alimentos, el día y las
  recetas. No copiarlo. Con `slot`, el historial pone primero lo usado en esa
  franja y apunta ahí el uso.
- **Biblioteca de recetas** (0020, `/coach/recetas`, 8ª pestaña del panel):
  `recipe_categories` (secciones propias de Nathalie, nombre libre y
  `position`; flechas para ordenar) y `recipes` (nombre, `kcal`/`protein_g`/
  `fat_g`/`carbs_g` `numeric(6,1)`, `ingredients` jsonb con una línea por
  ingrediente como `meals`, `instructions`, `photo_url`, `updated_at` por
  trigger). Borrar una categoría deja sus recetas en "Sin categoría"
  (`on delete set null`). RLS: solo su coach (`coach_id = auth.uid()` y
  `is_coach()`); **la clienta no lee recetas**. Lógica en
  `src/lib/recipes.ts`; foto y miniatura en `components/RecipePhoto.tsx`
  (`usePhotoDraft`: la foto elegida se comprime a 1000 px y **se sube al
  guardar**, no al elegirla); macros con `parseNum` y `MacroFields`.
  Desde la 0030 las recetas se hacen con alimentos: `recipes.servings`
  (raciones, 1-50), **ingredientes de la receta entera y macros de UNA
  ración**. Las guardadas desde una comida de texto se editan a mano.
  **Regla de copiar**: al añadir una receta a un plan (pestaña Recetas del
  buscador) se COPIA una ración en `meals` (`recipeDish`); cambiar o borrar la receta
  después no toca los planes. Al revés, "Guardar como receta" en cada
  comida crea una receta copia. Duplicar comida, copiar día y copiar semana
  conservan `photo_url`.
- **Fotos de platos**: bucket PÚBLICO `recipe-photos` (fotos de comida, no
  datos personales), rutas `{coach_id}/{uuid}.jpg`, 5 MB y solo
  JPG/PNG/WebP. Solo la coach sube, cambia y borra en su carpeta. Recetas y
  comidas guardan la URL pública; una receta duplicada o una comida copiada
  comparten el mismo archivo. **Una foto en uso no se borra nunca**: la
  policy de delete usa `recipe_photo_in_use()` (security definer, mira
  todas las `meals` y `recipes`), así que al cambiar o quitar la foto de una
  receta o comida, o al borrarlas, la app intenta borrar el archivo anterior
  (`removePhotoIfUnused`) y solo se borra si ya no lo usa nadie. La clienta
  ve la foto en Nutrición (miniatura y grande al desplegar, carga diferida).
- Franjas de comida: lista y orden únicos en `src/lib/meals.ts` (`MEAL_SLOTS`,
  `sortBySlot`), usados por el editor de la coach y la pestaña de la clienta.
- Sugerencias (`suggestions`, 0013): la clienta inserta y lee las suyas, sin
  update ni delete; la coach lee y actualiza las de sus clientas, sin delete.
  Permisos de columna: insert solo de `client_id, kind, body, screen` y update
  solo de `status, coach_reply`; `updated_at` lo pone un trigger. Tipos y
  estados en `src/lib/suggestions.ts`.
- Mapa corporal: `src/lib/muscles.ts` es la fuente única (zonas, grupos de la
  biblioteca `MUSCLE_GROUPS` que usa el panel, mapeo grupo → zonas y palabra
  de "Hoy trabajas"; normaliza mayúsculas y tildes; Cardio y Movilidad sin
  zona). `BodyMap` envuelve `react-muscle-highlighter` (modelo femenino):
  la librería solo acepta colores, así que lee los tokens con
  `getComputedStyle` y repinta al cambiar `data-theme` (oscuro: cuerpo en
  raised, músculo entre line y muted al 30 %, resaltado al 85 %; claro: cuerpo
  en raised, músculo entre line y muted al 20 %, resaltado al 60 %). Añade el teclado y ARIA que la librería no trae. Úsalo
  siempre con `BodyMapLazy` (`next/dynamic`, `ssr:false`): ~59 KB gzip que
  solo cargan Guía, Inicio, Entreno y el detalle de ejercicio. Los dibujos
  son MIT (react-native-body-highlighter vía react-muscle-highlighter):
  mantener `THIRD_PARTY_NOTICES.md` y la página `/creditos`, enlazada desde
  `/privacidad`. Usos: `/guia` (biblioteca de su coach por zona, vídeo en
  hoja inferior, sin registro), "Hoy trabajas" en Inicio y "Este día
  trabajas" en Entreno (`MuscleDay`, solo ejercicios visibles; no sale en
  descanso ni sin programa) y mini silueta en el detalle de ejercicio.
- Bienvenida (`/bienvenida`, 0016): la primera vez que entra una clienta
  (también las que ya usaban la app). Tres pantallas (hola de Nathalie, lo que
  va a encontrar, instalar la app y activar los avisos; el objetivo y el agua
  están en el cuestionario), con puntos de progreso, Atrás/Saltar,
  deslizar y foco en el título de cada pantalla; las ocultas son `inert`.
  Textos, foto opcional (`WELCOME_PHOTO`, si es null sale el logo) y opciones
  de agua en `src/lib/welcome.ts`, para que Nathalie los cambie. Al
  terminar o saltar se pasa a `/cuestionario`, que guarda `goals`,
  `water_goal_ml` y `onboarded_at`. Desde Perfil, `?repaso=1` no marca nada y vuelve a Perfil.
  En demo, una vez por sesión del navegador (`sessionStorage`).
- Instalación de la PWA: `src/lib/install.ts` (`useInstall`, detección
  android / ios-safari / ios-otro / ordenador, "Ahora no" 7 días en
  `localStorage["nea:install-snooze"]`) y `components/Install.tsx`
  (`InstallGuide`, `InstallCard` en Inicio, `InstallRow` en Perfil). El
  `beforeinstallprompt` de Android lo guarda `INSTALL_SCRIPT` en el `<head>`
  del layout raíz (llega en el login, antes de montar Inicio). Instalada =
  `display-mode: standalone`, `navigator.standalone` o `appinstalled`. El
  service worker (`public/sw.js`) es solo para los avisos push, sin caché:
  si Chrome no ofrece el aviso nativo de instalar, salen las instrucciones
  del menú ⋮. Para probar en escritorio,
  solo en desarrollo: `localStorage["nea:install-debug"]` = `android`,
  `android-prompt`, `ios-safari`, `ios-other` o `desktop`.
- **Avisos push del chat** (fase 1, 0024): "Nathalie te ha escrito" /
  "Lara te ha escrito" + "3 mensajes nuevos", **nunca el texto** (puede
  haber datos de salud y se ve con el móvil bloqueado). Un aviso por
  conversación (tag `chat-{client_id}`, `chatTag`) que se reemplaza y
  vuelve a sonar; al abrir ese chat se cierra (`closeNotifications`).
  Al tocarlo abre `/mensajes` (clienta) o `/coach/clientes/[id]/chat`
  (coach); sin sesión, AuthGate/CoachGate mandan a `/login?next=…` y
  `afterLogin` (`src/lib/auth.ts`) vuelve ahí si es de su lado de la app.
  Flujo:
  1. `public/sw.js` (lo registra `components/ServiceWorker.tsx` en el
     layout raíz): solo `push` y `notificationclick` (enfoca una ventana
     abierta y navega, o abre una). **Sin caché offline ni fetch.**
     `next.config.ts` lo sirve sin caché.
  2. Suscripción por dispositivo en `push_subscriptions` (endpoint único,
     varios por usuaria). RLS: cada usuaria lee/crea/borra **solo las
     suyas**; la coach NO ve las de sus clientas. Se guarda con la RPC
     `save_push_subscription` (si el navegador era de otra cuenta, pasa a
     la que activa). Cerrar sesión borra la del dispositivo
     (`forgetDevicePush`).
  3. Trigger `messages_push` (AFTER INSERT en `messages`) → `pg_net`
     encola un POST con **solo el id del mensaje** a `/api/push/mensaje`
     con `Authorization: Bearer <secreto>`. URL y secreto en **Supabase
     Vault** (`push_webhook_url`, `push_webhook_secret`). Todo en un bloque
     que atrapa errores: **el mensaje se guarda siempre**; sin secretos,
     el trigger no hace nada. pg_net solo envía tras el commit.
  4. La ruta (Node) comprueba el secreto, lee con la service role el
     mensaje, la destinataria (la coach de la clienta o la clienta) y sus
     no leídos, y envía con `web-push` (TTL 24 h, urgencia alta). Borra
     las suscripciones que responden 404/410. Si ya está leído, no avisa.
     `/api/push/prueba` envía el aviso de prueba a los dispositivos de
     quien lo pide (token de sesión de Supabase).
  Lógica de envío pura en `src/lib/pushServer.ts` (sin imports `@/`, la
  prueba la transpila), variables y `web-push` en `src/lib/pushEnv.ts`,
  cliente en `src/lib/push.ts` (`usePush`) y pantallas en
  `components/Push.tsx`: `PushRow` en Perfil (sustituye a "Notificaciones
  · Próximamente"), `PushCard` en Inicio y en el Resumen del panel
  (mientras no estén activados; "Ahora no" 7 días en
  `localStorage["nea:push-snooze"]`) y `PushSettings` en la columna
  lateral del Resumen. Activar, "Enviar aviso de prueba" y Desactivar.
  **iPhone: solo con la app instalada en la pantalla de inicio e iOS
  16.4+**; en Safari normal no existe la API, así que en vez del botón
  sale "Añade la app a tu pantalla de inicio para recibir avisos" (en
  Inicio solo si la tarjeta de instalar no está ya a la vista). iOS exige
  pedir el permiso dentro del toque: `enable()` lo pide antes de nada.
  Bloqueados → texto para activarlos en Ajustes. En demo: "Activar" pide
  el permiso y la prueba es un aviso local (sin servidor). Para ver los
  estados en desarrollo: `localStorage["nea:push-debug"]` =
  `ios-install`, `ios-old`, `denied`, `unsupported`, `off` u `on`.
  **Probar**: `node scripts/probar-push.mjs` (lógica, cifrado real de
  web-push descifrado como el móvil, caducadas, la ruta y `?next=`); en
  producción, "Enviar aviso de prueba" y un mensaje entre dos móviles.
  Si no llega: diagnóstico de escrituras ("Push: configuración"), logs de
  la función en Vercel (`[push]`) y
  `select * from net._http_response order by created desc limit 10;`
  (respuesta de la ruta: 401 = secreto distinto, 503 = faltan variables).
  Los demás avisos: «Avisos automáticos».
- **Avisos automáticos** (0034; amplía los avisos del chat):
  - **Por evento**: trigger único `push_on_event(tipo)` → `push_call` → pg_net →
    `/api/push/evento` con `{kind, id}`. Clienta: `dieta` y `entreno` (al pasar a
    activo), `respuesta`, `cita` (solo las que crea la coach). Coach: `checkin`
    (nuevo, no al corregirlo) y `alta`. La URL sale de `push_webhook_url`
    cambiando `/mensaje` por la ruta: no hay secretos nuevos.
  - **Diarios**: pg_cron (`nea-avisos-diarios`, `0 7,8 * * *` en UTC) →
    `push_daily()`, que solo sigue si en Madrid son las 9 → `/api/push/diario`.
    `revision` (el día que toca y 2 días después, solo esos dos), `cumple`
    (a ella y a la coach) y `cuotas` (coach, sin nombres ni importes). Pausadas y
    finalizadas, nada. Si algo no se puede leer, no se envía nada.
    Probar ahora: `select public.push_daily(true);`
  - **Sin repetir**: `push_claim` reserva en `push_log` (solo service role): 10 min
    por persona y tipo en los eventos (en los de la coach, además por clienta) y
    una vez al día en los diarios. Si no llega a ningún móvil, se libera.
  - **Interruptores**: `push_muted` guarda los tipos DESACTIVADOS (sin filas, todos
    activos). Tipos y textos en `src/lib/pushKinds.ts`; pantalla `PushPrefs`
    (Perfil y Resumen). El chat también los respeta. Un tipo nuevo necesita
    ampliar el check de la tabla.
  - Lógica en `src/lib/pushEvents.ts`. Los avisos no llevan datos de salud ni importes.
  - **Fecha de nacimiento**: `profiles.birth_date`, `components/BirthDate.tsx`; la
    clienta la edita en Perfil y la coach en la ficha con la RPC `set_birth_date`
    (`src/lib/birthday.ts`). La reutilizará la calculadora.
- **Calculadora de necesidades y cuestionario inicial** (0035):
  - **Las cuentas las hace la base** (`nutrition_recalc`), no la app: las provoca
    la clienta (se pesa, cambia sus datos) pero solo las ve la coach. No duplicar
    la fórmula en TypeScript. `src/lib/needs.ts` solo tiene textos, comprobaciones
    y avisos. Triggers diferidos (`nutrition_on_change`): un cálculo por
    transacción, y un fallo del cálculo nunca impide guardar.
  - Tablas: `nutrition_intake` (cuestionario: lo escribe la clienta, la coach lo
    lee), `nutrition_config` (parámetros, una fila por coach; los valores por
    defecto son los DEFAULT de las columnas), `nutrition_params` (ajustes de la
    coach por clienta; vacío = automático), `nutrition_calcs` (cálculo automático:
    la última fila es la vigente y todas, el historial; solo escribe la base) y
    `nutrition_targets` (**planificación asignada**, solo la cambia la coach).
  - El peso sale siempre de `measurements` (el último) y la edad de
    `profiles.birth_date`: el cuestionario solo crea la primera medición con peso.
    Cumplir años no recalcula por sí solo; se actualiza en el siguiente cambio.
  - Tramos: 7.500 pasos es Ligera y 10.000, Moderada (el límite de arriba entra).
    El factor incluye el entreno. El % ajustado vale solo para el objetivo con el
    que se eligió (`pct_goal`); fuera de rango se queda en el límite.
  - Fijos en la función: 4/9/4 kcal por gramo y redondeos (kcal a 10, gramos a 1).
  - `calc_id` de la planificación = cálculo que había al decidirla o revisarla; si
    hay otro con cifras distintas, la ficha avisa ("El cálculo ha cambiado").
  - El editor del plan usa la planificación asignada como objetivo y, si no hay,
    `meal_plans.kcal_target`. Bloque de la ficha: `components/ClientNeeds.tsx`.
  - Alergias, gustos y preferencias "según la clienta" salen junto a cada apartado
    de `client_notes` sin pisarlo, y sus alergias también en `AllergyNotice`.
  - Primer acceso: bienvenida → `/cuestionario`, que marca `onboarded_at` al
    guardar o con "Lo completo luego" (`IntakeCard` lo recuerda en Inicio). Las que
    ya usaban la app solo ven el recordatorio.
- FAQs (`faqs`, 0013): la coach gestiona las suyas; la clienta lee solo las
  `published` de su coach (mismo patrón que `exercises`). Orden por `position`.

## Migraciones (`supabase/migrations/`)
Se ejecutan **a mano y en orden** en el SQL Editor de Supabase. Escríbelas
re-ejecutables (`if not exists`, `drop policy if exists`, `on conflict`).
| Nº | Contenido |
|---|---|
| 0001 | Esquema inicial + RLS + `is_coach_of` |
| 0002 | Trigger que crea `profiles` al registrarse |
| 0003 | Asignar la clienta a la coach al registrarse |
| 0004 | Ejercicios de ejemplo (opcional, una sola vez) |
| 0005 | Policies de Storage del bucket `progress-photos` |
| 0006 | Diario de alimentos (`food_diary`) |
| 0007 | La coach gestiona hábitos de sus clientas |
| 0008 | Programa activo por clienta (`set_active_program`) |
| 0009 | Medidas extra + nota por registro |
| 0010 | Chat (`messages`, Realtime, bucket `chat-media`) |
| 0011 | Agenda (`appointments`) + `programs.starts_on` / `weekdays` |
| 0012 | `client_notes`, `water_logs`, `profiles.water_goal_ml` + permisos de columna en `profiles`, `program_exercises.hidden` |
| 0013 | Buzón de sugerencias (`suggestions`, permisos de columna) y FAQs (`faqs`) |
| 0014 | Planes de comida por semanas: `meal_plans.weeks` (1-4), `meal_plans.starts_on`, `meals.week` |
| 0015 | Un registro por clienta, ejercicio y día en `exercise_logs` (borra duplicados previos conservando el más reciente + índice único) |
| 0016 | `profiles.onboarded_at` (bienvenida vista) + `grant update (onboarded_at)` |
| 0017 | Reaplica la seguridad de `messages` de la 0010 (en producción quedó sin policies: el chat no enviaba) |
| 0018 | Macros con decimales: `meals` y `meal_plans` (kcal y g) pasan de `int` a `numeric(6,1)` |
| 0019 | Medidas por lado: `biceps_l_cm`/`_r_cm`, `thigh_l_cm`/`_r_cm`, `calf_l_cm`/`_r_cm`; `arm_cm`, `thigh_cm`, `calf_cm` y `shoulders_cm` pasan a legado (no se borran) |
| 0020 | Biblioteca de recetas: `recipe_categories`, `recipes` (solo su coach), `is_coach()`, bucket público `recipe-photos` con policies de la coach en su carpeta y `recipe_photo_in_use()` (no se borra una foto en uso) |
| 0021 | Plantillas y plan de comidas activo: `meal_plans.goal` e `is_active` (uno por clienta, plantillas nunca activas), backfill (el más reciente activo), trigger de activación automática y RPC `set_active_meal_plan` y `duplicate_meal_plan` |

| 0022 | La clienta solo lee su plan de comidas activo y sus comidas (policies "client reads own meal_plan" y "client reads own meals") |

| 0023 | Revisiones periódicas: `profiles.review_every_days` (7/14/21/28, 14 por defecto; sin grant de update), RPC `set_review_frequency` (solo su coach) y `review_overview()` (security invoker) |

| 0024 | Avisos push del chat: `pg_net`, `push_subscriptions` (RLS solo las suyas), RPC `save_push_subscription` y trigger `messages_push` (URL y secreto en Vault) |

| 0025 | Base de alimentos: `foods` (por 100 g; base común con `coach_id` null + los de la coach), `food_usage` (historial), RPC `register_food_use`, `unaccent` + `pg_trgm`. Solo coach; clientas y anon sin acceso. Aplicada (diciembre 2026) |

| 0026 | Base común de alimentos: 758 genéricos del BLS 4.0 (`source = 'bls'`, `coach_id` null) y `bls` en el check de `foods.source`. Aplicada (diciembre 2026) |

| 0027 | Indicaciones del plan de comidas: `meal_plans.notes` y `duplicate_meal_plan` las copia. Aplicada (diciembre 2026) |

| 0028 | Solo una entrenadora crea contenido: `is_coach()` en las policies de la coach de `leads`, `exercises`, `programs`, `program_exercises`, `meal_plans`, `meals` y `faqs`. **Aplicada** en producción (28/12/2026) |

| 0029 | Reparar Storage: los 3 buckets (`progress-photos`, `chat-media`, `recipe-photos`), las 11 policies de `storage.objects` (0005, 0010, 0020) y `in_chat_thread` / `recipe_photo_in_use`. **APLICADA** a mano en producción (28/12/2026). Después se le añadió el bucket `avatars` (0031): 4 buckets y 16 policies. **Si se vacía Storage, ejecutar la 0029** (los archivos no se recuperan) |

| 0030 | Recetas nuevas: `recipes.servings` y **borrado de todas las recetas y categorías** (solo la primera vez que se ejecuta; no toca `meals`). **Aplicada** en producción (28/12/2026) |

| 0031 | Tanda 13: `shopping_checks`, apartados de `client_notes`, bucket privado `avatars` y Google Meet (`profiles.meet_url`, `appointments.meet_url`, RPC `set_meet_url` y `coach_meet_url`). No borra datos. **Aplicada** en producción (30/12/2026), comprobación OK |

| 0032 | Pagos y altas/bajas: `client_billing`, `payments` (trigger que mueve la próxima renovación) y `client_status_log` (alta automática al crear la cuenta + alta de las que ya existían). Solo la coach. No borra datos. **PENDIENTE de aplicar** (sin ella la app funciona; Pagos y Estado lo avisan) |

| 0033 | Endurecer funciones: `search_path` fijo en `is_coach_of` y `touch_updated_at`; las SECURITY DEFINER sin acceso para anon y, con sesión, solo las 8 que usan las policies o la app; las de trigger, nadie. No toca datos. **PENDIENTE de aplicar**, después de la 0032 |

| 0034 | Avisos automáticos: `profiles.birth_date` (+ RPC `set_birth_date`), `push_muted`, `push_log` (`push_claim`), 6 triggers `push_on_event` y tarea diaria con `pg_cron` (`push_daily`). No borra datos ni envía nada al aplicarla. **PENDIENTE de aplicar**, después de la 0033 |

| 0035 | Calculadora nutricional y cuestionario inicial: 5 tablas `nutrition_*`, cálculo por triggers diferidos, RPC `save_intake` y `reset_nutrition_config`. No borra ni cambia datos. **PENDIENTE de aplicar**, después de la 0034 |

**La siguiente es `0036_…`.** Una función SECURITY DEFINER nueva lleva siempre
`set search_path = public` y `revoke execute … from public, anon` (y también
`authenticated` si es de trigger); si la usa la app, añadirla a la lista de la 0033.

En Supabase `storage.objects` es versionado: ya no hay índice único simple
(`bucket_id`, `name`), sino parciales (`idx_objects_null_version`,
`idx_objects_current_version`). En SQL, usar `on conflict do nothing` **sin
columnas** (con ellas da 42P10) y, para cambiar un archivo, un update aparte.

**Diagnóstico de escrituras**: `supabase/diagnostico_escrituras.sql` (no es
una migración). Pegado en el SQL Editor, hace cada escritura de la app como
la clienta de prueba y como su coach (RLS, permisos de columna, triggers
reales), deshace todo y devuelve una tabla OK/FALLA con el código de error.
Necesita aplicadas todas las migraciones (hoy, hasta la 0035): si falta la
tabla de alguna, se para entero. Úsalo tras aplicar una migración o si algo "no se guarda". Si se añade una
escritura nueva a la app, añádela también ahí. Las pruebas con `'neg'`
comprueban lo que NO se debe poder hacer (p. ej. que la clienta lea
recetas): dan OK si quedan bloqueadas.

## Variables de entorno (`.env.local`, y las mismas en Vercel)
```
NEXT_PUBLIC_SUPABASE_URL=https://<proyecto>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<clave publishable, sb_publishable_…>
NEXT_PUBLIC_REQUIRE_AUTH=false   # opcional: fuerza el modo demo
# Avisos push (0024). Solo NEXT_PUBLIC_VAPID_PUBLIC_KEY es pública.
NEXT_PUBLIC_VAPID_PUBLIC_KEY=<clave pública VAPID>
VAPID_PRIVATE_KEY=<clave privada VAPID>          # SECRETA
VAPID_SUBJECT=mailto:<correo de contacto>        # o https://<dominio>
SUPABASE_SERVICE_ROLE_KEY=<clave secret, sb_secret_…>  # SECRETA, solo servidor
PUSH_WEBHOOK_SECRET=<aleatorio largo>            # SECRETA, igual que en Vault
```
- Claves VAPID: `npx web-push generate-vapid-keys` (una vez; si se
  cambian, todas tienen que volver a activar los avisos). Secreto del
  webhook: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
- En Supabase (SQL Editor, no en el repositorio), tras la 0024:
  `select vault.create_secret('https://<dominio>/api/push/mensaje', 'push_webhook_url');`
  y `select vault.create_secret('<PUSH_WEBHOOK_SECRET>', 'push_webhook_secret');`
  (para cambiarlos, `vault.update_secret(id, valor)`).
- Sin las variables de push, la app funciona igual y la ruta responde 503.
- **Usa las claves nuevas de Supabase** (Project Settings → API Keys): la
  "publishable" (`sb_publishable_…`) en `NEXT_PUBLIC_SUPABASE_ANON_KEY` y la
  "secret" (`sb_secret_…`) en `SUPABASE_SERVICE_ROLE_KEY`. Los nombres de las
  variables no cambian. Son las que hay en Vercel desde el 30/12/2026: Supabase
  retira las antiguas (`anon` y `service_role`, JWT `eyJ…`) a principios de
  2027; no volver a ellas. Un `.env.local` con la antigua dejará de funcionar.
- **Notificaciones configuradas en producción (30/12/2026)**: las 5 variables
  de push en Vercel y los 2 secretos en Vault (`push_webhook_url`,
  `push_webhook_secret`). Claves VAPID regeneradas: quien hubiera activado los
  avisos antes de esa fecha tiene que activarlos otra vez.
- **Nunca** la clave secret (ni la antigua `service_role`) en el frontend ni en variables `NEXT_PUBLIC_*`:
  solo como `SUPABASE_SERVICE_ROLE_KEY` (servidor), que lee `src/lib/pushEnv.ts`.
- `.env*` está en `.gitignore`: no subir nunca credenciales.

## Estado actual (noviembre 2026)
- Mejoras 1–4 hechas (commit inicial): pantallas conectadas a Supabase, panel
  de la coach, check-in, fotos, nutrición y diario, hábitos, progreso ampliado
  con Excel e informe, chat y agenda.
- Dependencias revisadas con `npm audit` (diciembre 2026): Next 16.3.4 →
  **16.4.6** (versión fija exacta; cerraba 1 aviso crítico con 17 avisos
  de Next) y `source-map-js` 1.2.1 → 1.3.0 (indirecta, solo al compilar).
  `npm audit` queda en **0 vulnerabilidades**. Sin cambios de código.
- Recuperación de contraseña (`/recuperar` → `/nueva-contrasena`) y cambio de
  contraseña desde Perfil.
- Página `/privacidad` (texto piloto con marcadores `[NOMBRE COMPLETO / CONTACTO]`
  y `[CONTACTO]` que debe rellenar Nathalie).
- En Perfil, "Datos y objetivos" edita `profiles.goals` (la coach lo ve en la
  ficha); "Preferencias alimentarias" sigue como **Próximamente** (texto,
  no botones). "Avisos" activa las notificaciones push y elige los tipos.
- Descansos entre series (`rest_seconds`) y temporizador de descanso en el
  detalle del ejercicio (`src/lib/useRestTimer.ts`, `RestTimer`).
- Notas privadas de la coach, registro de agua, franja "Picoteo" y ejercicios
  ocultos (0012).
- Buzón de sugerencias (Perfil → `/sugerencias`; panel → `/coach/sugerencias`,
  con contador de nuevas en el Resumen) y FAQs (Perfil → `/faqs`; panel →
  `/coach/faqs`). Sin contenido sembrado: las FAQs las escribe Nathalie. En
  modo demo hay 3 FAQs y 1 sugerencia de ejemplo en `demo-data.ts`.
- Gráficas de progreso con Recharts: en Progreso (peso con rango, medidas con
  selector, cargas por ejercicio con marcas personales) y versión compacta de
  peso y cargas en la ficha. Datos de demo con fechas relativas a hoy
  (`demoMeasurements`, `demoLoadLogs`).
- Tema claro/oscuro/sistema (clienta y panel) y decimales con coma.
- Planes de comida de varias semanas (pestañas en el editor y en Nutrición,
  fecha de inicio) y lista de la compra en el panel (copiar e imprimir).
- Rediseño visual completo (3 encargos): sistema base, pantallas de la
  clienta y panel de la coach.
- Mapa corporal: guía de ejercicios por músculo, "Hoy trabajas" y grupos
  Gemelos y Antebrazos en la biblioteca.
- Guardado automático de series con borrador local y reintento sin conexión
  (requiere la 0015 aplicada).
- Fecha "de hoy" en hora local en toda la app (`src/lib/dates.ts`).
- Bienvenida de 3 pantallas y aviso para instalar la app (requiere la 0016).
- Paleta de la web de NEA (berenjena, rosa intenso y lila) en la app;
  sustituida después por la paleta A.
- Franja negra (`#0b0b0c`, antes berenjena) tras la barra de estado en el
  tema claro de la app instalada (`.status-bar-strip`: iOS pinta la hora en
  blanco).
- Series y rangos de repeticiones en el constructor, editables tras añadir
  (`src/lib/scheme.ts`, `SchemeEditor`).
- Nutrición: macros con decimales (requiere la 0018), editar comidas,
  ingredientes con guion en la lista de la compra y kcal/macros ocultas a la
  clienta.
- Panel (encargo 1B): hábitos editables y archivables desde la ficha
  (opción A), orden, cambio de ejercicio y nota por ejercicio en el
  constructor, y navegación del panel en rejilla en el móvil.
- Bandeja de chats `/coach/mensajes` con contador de no leídos.
- Medidas izquierda/derecha (0019 **aplicada** en producción, diciembre
  2026). Al aplicarla había 3 registros con `arm_cm`, `thigh_cm` y
  `calf_cm` (ninguno con `shoulders_cm`): se quedan como legado
  "(antiguo)", sin convertir.
- Paleta "A · Minimal" (negro, blanco y toques dorados), **elegida por
  Nathalie** (diciembre 2026): botones y selección en ink, dorado solo en
  detalles, `accent2` neutro. Sin migración.
- Biblioteca de recetas (`/coach/recetas`), "Añadir desde biblioteca" y
  "Guardar como receta" en el editor de planes y foto del plato en la
  Nutrición de la clienta. 0020 **aplicada** en producción (diciembre
  2026): comprobación correcta, bucket `recipe-photos` público y
  diagnóstico de escrituras todo OK, también las pruebas negativas y el
  borrado de una foto sin uso. "Series (guardado automático)" sale SIN
  DATOS mientras la clienta de prueba no tenga un programa activo con
  ejercicios.
- Plantillas de nutrición con objetivo, plan de comidas activo (la clienta
  solo ve el activo), duplicar/asignar/borrar planes y bloque Nutrición en
  la ficha. 0021 **aplicada** en producción (diciembre 2026): comprobación
  1 clienta con plan, 1 con plan activo después del backfill, 0 plantillas
  activas y 0 clientas con más de un activo; diagnóstico de escrituras
  todo OK (pruebas "Planes:" y negativas de la clienta).
- Lista de la compra agrupada por categorías del súper (clienta, panel,
  WhatsApp e impresión), sin migración.
- RLS: la clienta solo lee su plan de comidas activo (0022 **aplicada**
  en producción, diciembre 2026): las 4 policies de `meal_plans` y
  `meals` comprobadas (las de la clienta con `is_active`, las de la coach
  sin cambios) y diagnóstico todo OK, también "lee su plan activo y sus
  comidas" y "NO lee un plan en preparación" (bloqueado, 0 filas).
- Revisiones periódicas: aviso en Inicio, próxima fecha en Progreso,
  frecuencia en la ficha y "Revisiones pendientes" en el Resumen. 0023
  **aplicada** en producción (diciembre 2026): comprobación 2 clientas,
  las 2 con 14 días, sin permiso de update en la columna y las dos RPC
  creadas; diagnóstico todo OK, también las 4 pruebas negativas de
  "Revisiones:" (update directo de la clienta → 42501).

- Tanda 13 (diciembre 2026): casillas de la compra, notas por apartados,
  foto de perfil y Meet (0031 **aplicada**, 30/12/2026).
- Tanda 16 (diciembre 2026): cuotas, pagos, ingresos y altas/bajas en el
  panel (0032 **pendiente de aplicar**).
- Tanda 14 (diciembre 2026): PDF de nutrición, entreno y evolución; 0033
  **pendiente de aplicar**.
- Tanda 17 (diciembre 2026): avisos automáticos, interruptores por tipo y fecha
  de nacimiento; 0034 **pendiente de aplicar**.
- Tanda 15 (diciembre 2026): cuestionario inicial, calculadora de necesidades y
  Ajustes; 0035 **pendiente de aplicar**.

## Pendientes conocidos
- **Otras fuentes de alimentos** (estudiadas en diciembre 2026). BEDCA (969
  alimentos) no tiene descarga oficial y sus condiciones piden autorización
  expresa de AESAN/BEDCA para usos comerciales en formato electrónico: no
  importarla sin ese permiso. **AESAN 2022** (~28.000 envasados con EAN,
  reutilizable citando la fuente): descartada, 199 de 200 de una muestra ya
  están en Open Food Facts y con mejores nombres. Ojo con USDA: sus
  hidratos incluyen la fibra. **MyFitnessPal**: su API no admite solicitudes
  nuevas y sus términos prohíben extraer datos. **FatSecret**: los planes
  gratuitos solo traen datos de EE. UU. (España, plan Premier con precio a
  consultar) y los macros no se pueden guardar más de 24 h.
  Al importar otra, ampliar el check de `foods.source`, `SOURCE_LABEL` y
  `findByCode`.
- **Form-check**: la clienta sube vídeos de su ejecución para que la coach los
  corrija. `src/lib/media.ts` ya es genérico para reutilizarlo.
- **"Leaked password protection"** (aviso del Security Advisor): solo en el plan
  Pro de Supabase o superior; en Free no se puede activar y el aviso se queda.
- **SMTP propio** (p. ej. Resend con dominio verificado) en Supabase → Auth →
  SMTP Settings: sin él, Supabase solo envía correos a miembros de la
  organización y las clientas no reciben el de recuperación. Revisar también
  Rate Limits y traducir la plantilla "Reset Password".
- **Supabase → URL Configuration**: Site URL = dominio de Vercel; Redirect URLs
  con `/nueva-contrasena` (producción y `http://localhost:3000`).
- **Baja de cuenta / borrado en cascada**: la mayoría de tablas apuntan a
  `profiles` sin `on delete cascade` y los archivos de Storage no se borran
  solos. Hoy borrar a una clienta es manual; hace falta migración con
  `cascade` + limpieza de Storage (y quizá un botón de baja).
- **Revisión RGPD**: peso, medidas y fotos son datos de salud (categoría
  especial). Consentimiento explícito y revisión por alguien de protección de
  datos antes del lanzamiento; confirmar que la región del proyecto Supabase
  es UE (`eu-west-1`, Irlanda), como dice `/privacidad`.
- `npm audit`: en 0 desde diciembre 2026. Revisarlo de vez en cuando y,
  si Next pide subir de versión, leer antes `node_modules/next/dist/docs/`.
- **Diario (`diario/`, oculto)**: `food_diary.kcal` sigue siendo `int` (0006) y
  las macros escritas a mano se leen con `+valor`, así que un decimal o una
  coma fallan como fallaban los planes antes de la 0018. Si se recupera el
  diario: migración a `numeric(6,1)` y `parseNum` (`src/lib/numbers.ts`).

## Forma de trabajar
- Cambios pequeños y en commits separados, con mensaje en español.
- Antes de commit: `npm run build` sin errores.
- No tocar funcionalidad que no se ha pedido; confirmar el plan antes de cambios
  grandes.
