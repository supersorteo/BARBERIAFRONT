# Informe UX + Plan de mejoras: flujo demo intuitivo

## Hallazgos verificados en código (qué es real)

### CRÍTICOS — bloquean el flujo demo

| ID | Hallazgo | Archivo / Línea | Veredicto |
|---|---|---|---|
| C5 | Banner "Registrá tu barbería gratis" → apunta a `/barberia-demo/login`, no a `/registro` | `landing.component.html:68` | ✅ REAL |
| C3 | Tab "Soy barbero" en demo sin credenciales; `precargarDemo()` fuerza `tab='dueno'` y limpia el form al cambiar a barbero | `login.component.ts:46,130-133` | ✅ REAL |
| C11b | Guard después de logout redirige a `/login` (genérico) en vez de `/:slug/login` porque `user` ya fue borrado por `logout()` | `auth.guard.ts:44` | ✅ REAL |
| C10 | Diálogo "¿Cancelar turno?" tiene dos botones "Cancelar" (cerrar) y "Sí, cancelar" (confirmar) | `mi-agenda.component.ts:122-127`, `alert.service.ts:36` | ✅ REAL |

### ALTOS — dañan la comprensión del producto

| ID | Hallazgo | Archivo / Línea | Veredicto |
|---|---|---|---|
| C2 | Home dice "Probá gratis 14 días — sin tarjeta" pero código de activación es requerido | `corteo-home.component.html:195,227` | ✅ REAL |
| C4 | "Volver" en `/registro` va fijo a `/barberia-demo`; si el usuario vino de `/` no vuelve a la home | `registro.component.html:44` | ✅ REAL |
| C9 | Fecha de confirmación de reserva se muestra como ISO crudo `2026-12-08` sin formatear | `landing.component.html:538` | ✅ REAL |
| C14 | Placeholder `tudominio.com/tu-slug/login` hardcodeado visible para el usuario en 2 pantallas | `registro.component.html:163`, `login.component.html:58` | ✅ REAL |
| C11a | Tab no se restaura a "Soy barbero" al hacer logout | `mi-agenda.component.ts:317-328`, `admin.component.ts:487-498` | ✅ REAL |

### MEDIOS — UX mejorable

| ID | Hallazgo | Archivo / Línea | Veredicto |
|---|---|---|---|
| C8 | Selector de fecha usa formato del locale del navegador | `landing.component.html:614` | ✅ REAL |
| C6 | Formulario de registro pide datos del negocio completos ANTES de mostrar el wizard de plan/pago | `registro.component.html:40-167,217-225` | ✅ REAL |
| C1 | Comparación `plan.tipo === 'EMPRENDEDOR'` es case-sensitive | `corteo-home.component.html:203` | ✅ POTENCIAL (defensivo) |

### ARQUITECTURAL — trabajo mayor, sprint separado

| ID | Hallazgo | Veredicto |
|---|---|---|
| C7 | URL no cambia entre secciones del admin; toda la navegación es por `tabActiva` | ✅ REAL — implica crear 10+ rutas nuevas |

---

## Estado de implementación

| Sprint | Estado |
|---|---|
| Sprint A — Flujo demo sin callejones | ✅ COMPLETADO |
| Sprint B — Navegación y sesión correcta | ✅ COMPLETADO |
| Sprint C — Registro más claro (plan antes del form) | ✅ COMPLETADO |
| Sprint D — Admin panel demo y navegación | 🔄 EN PROGRESO |

---

## SPRINT D: Flujo demo — admin panel y navegación

### BUG CRÍTICO D0 — `precargarDemo()` sobreescribe el tab de barbero

**Archivo:** `login.component.ts` línea 53

`precargarDemo()` siempre fuerza `this.tab = 'dueno'`, anulando el Sprint B3.

**Fix:** En `ngOnInit`, respetar el tab cargado de localStorage:
```typescript
if (this.tenantSlug === DEMO_SLUG) {
  if (this.tab === 'barbero') {
    this.precargarDemoBarbero();
  } else {
    this.precargarDemo();
  }
}
```
Y eliminar `this.tab = 'dueno'` de `precargarDemo()`.

---

### D1 — Post-logout desde admin: demo redirige a la landing

**Archivo:** `admin.component.ts` → `cerrarSesion()`

Solo para `slug === 'barberia-demo'`: navegar a `/${slug}` en vez de `/${slug}/login`.

---

### D2 — Logout visible en topbar del admin

**Archivo:** `admin.component.html` → sección `atp-actions`

Agregar botón "Salir" junto a "Tour" y "Ver sitio". Estilo `atp-btn--danger` en `admin-premium.css`.

---

### D3 — Skip del diálogo de confirmación para demo

**Archivo:** `admin.component.ts` → `cerrarSesion()`

Si `slug === 'barberia-demo'`: logout directo sin `alert.confirm()`.

---

### D4 — CTA "Ver agenda del barbero" en dashboard (demo only)

**Archivos:** `admin.component.ts` y `admin.component.html`

Banner visible solo cuando `usuario?.tenantId === 'barberia-demo'`. Botón "Ver agenda →" que:
1. Guarda `login_tab = 'barbero'`
2. Logout
3. Navega a `/barberia-demo/login`

Pre-credenciales se cargan automáticamente (D0 fix). Usuario solo toca "Ingresar".

---

### D5 — "Volver" en login form de `/barberia-demo/login`

**Archivos:** `login.component.ts` y `login.component.html`

Nuevo método `volverDesdeLogin()`:
- `tenantSlug === DEMO_SLUG` → navega a `/barberia-demo`
- `!tenantSlug` → `vista = 'gateway'` (comportamiento actual para `/login`)

---

### D6 — demo-nav "Inicio" en `/barberia-demo/login`

**Archivo:** `login.component.html`

Si `tenantSlug === DEMO_SLUG`, navegar a `/barberia-demo` en vez de `vista = 'gateway'`.

---

## Verificación Sprint D

1. `/barberia-demo/login` como barbero → tab 'barbero' activo + credenciales pre-cargadas (D0)
2. Admin panel → topbar tiene botón "Salir" visible (D2)
3. Click "Salir" en demo → logout sin confirm → aterriza en `/barberia-demo` (D1 + D3)
4. Dashboard admin demo → banner "Ver agenda del barbero" → 2 clicks para ver la agenda (D4)
5. `/barberia-demo/login` → "Volver" → va a `/barberia-demo`, no al gateway (D5)
6. demo-nav "Inicio" en `/barberia-demo/login` → va a `/barberia-demo` (D6)
