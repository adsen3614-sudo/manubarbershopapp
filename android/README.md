# ManuBarbershop — Proyecto Android

Wrapper nativo de Android (WebView sin dependencias externas) que empaqueta la app web de **ManuBarbershop** dentro de un APK.

## Qué incluye
- Carga los archivos locales bajo `https://appassets.androidplatform.net/` para que `fetch('./config.json')`, `localStorage`, `clipboard` y la sincronización remota (GitHub, Google Apps Script, `ve.dolarapi.com`) funcionen correctamente.
- Soporte de videos `.mp4` locales (HTTP `Range` / `206 Partial Content`).
- Selector de archivos (`<input type="file">`) para subir comprobantes de Pago Móvil.
- Apertura externa de enlaces de **WhatsApp** (`wa.me`), **TikTok**, **Instagram**, **Facebook** y otros sitios.
- Íconos de lanzador reales (PNG en `mdpi`..`xxxhdpi` e ícono adaptativo) generados desde `assets/images/manu.png`.
- Manejo del botón Atrás y barras del sistema oscuras (`#0B0D14`).

## Actualizar los archivos web en el APK
Cada vez que modifiques `index.html`, `app.js`, `style.css`, `config.json`, `ads.json`, `promos.json` o `assets/`, ejecuta desde la raíz del repo:

```powershell
powershell -ExecutionPolicy Bypass -File android\sync-web.ps1
```

## Abrir y compilar en Android Studio
1. Abre **Android Studio** → **Open** → selecciona la carpeta `android`.
2. Espera a que termine la sincronización de Gradle.
3. Para generar el APK de prueba: **Build → Build App Bundle(s) / APK(s) → Build APK(s)**.
4. El APK queda en `android\app\build\outputs\apk\debug\app-debug.apk`.

## Emulador (opcional)
Si quieres probar en el emulador `Medium_Phone_API_36.1`, descarga primero su imagen de sistema desde una terminal normal de Windows (o desde **Device Manager** en Android Studio):

```powershell
android sdk install "system-images/android-36.1/google_apis_playstore/x86_64"
```
