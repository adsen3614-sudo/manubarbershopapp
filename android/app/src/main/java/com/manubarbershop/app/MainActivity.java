package com.manubarbershop.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.content.res.AssetManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.provider.Settings;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends Activity {

    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String APP_START_URL = "https://" + APP_HOST + "/index.html";
    private static final String FALLBACK_WEB_URL = "https://manubarbershopapp.vercel.app/";
    private static final String WWW_ROOT = "www/";
    private static final int FILE_CHOOSER_REQUEST_CODE = 1001;
    private static final int INSTALL_PERMISSION_REQUEST_CODE = 1002;
    private static final int BG_COLOR = Color.parseColor("#0B0D14");
    private static final int STATUS_BAR_COLOR = Color.parseColor("#EA580C");

    private WebView webView;
    private ValueCallback<Uri[]> filePathCallback;
    private Object backInvokedCallback;
    private long lastBackPressedMs = 0L;
    private String pendingApkUrl;
    private String pendingApkTag;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        try {
            FrameLayout root = new FrameLayout(this);
            root.setBackgroundColor(BG_COLOR);
            root.setLayoutParams(new ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));

            View statusBarBg = new View(this);
            statusBarBg.setBackgroundColor(STATUS_BAR_COLOR);
            statusBarBg.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    0,
                    Gravity.TOP
            ));
            root.addView(statusBarBg);

            View navBarBg = new View(this);
            navBarBg.setBackgroundColor(STATUS_BAR_COLOR);
            navBarBg.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    0,
                    Gravity.BOTTOM
            ));
            root.addView(navBarBg);

            webView = new WebView(this);
            webView.setBackgroundColor(BG_COLOR);
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
            webView.setLayoutParams(new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));

            // Keep WebView safely inside system bars and soft keyboard on API 30+
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Api30Helper.applySystemBarPadding(root, webView, statusBarBg, navBarBg);
            } else {
                root.setFitsSystemWindows(true);
            }

            WebSettings settings = webView.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(true);
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setSupportMultipleWindows(true);
            settings.setJavaScriptCanOpenWindowsAutomatically(true);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            settings.setTextZoom(100);
            settings.setLoadWithOverviewMode(true);
            settings.setUseWideViewPort(true);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                webView.setWebViewClient(new Api26WebViewClient());
            } else {
                webView.setWebViewClient(new AppWebViewClient());
            }
            webView.setWebChromeClient(new AppWebChromeClient());
            webView.addJavascriptInterface(new ManuAndroidBridge(), "ManuAndroid");

            root.addView(webView);
            setContentView(root);
            // Must run after setContentView so DecorView exists (avoids NPE in getInsetsController on API 30+)
            configureSystemBars();

            registerBackHandler();
            requestNotificationPermissionIfNeeded();
            checkForAppUpdate();

            boolean restored = false;
            if (savedInstanceState != null) {
                try {
                    restored = webView.restoreState(savedInstanceState) != null;
                } catch (Throwable ignored) {
                    restored = false;
                }
            }
            if (!restored) {
                webView.loadUrl(APP_START_URL);
            }
        } catch (Throwable err) {
            showStartupErrorScreen(err);
        }
    }

    private void showStartupErrorScreen(Throwable err) {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BG_COLOR);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad = Math.round(24 * getResources().getDisplayMetrics().density);
        box.setPadding(pad, pad * 2, pad, pad);

        TextView title = new TextView(this);
        title.setText("No se pudo iniciar la app");
        title.setTextColor(Color.WHITE);
        title.setTextSize(20);
        title.setPadding(0, 0, 0, pad / 2);

        TextView msg = new TextView(this);
        String detail = err != null
                ? (err.getClass().getSimpleName() + ": " + (TextUtils.isEmpty(err.getMessage()) ? "sin detalle" : err.getMessage()))
                : "Error desconocido";
        msg.setText("Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")\n" + detail);
        msg.setTextColor(Color.parseColor("#CBD5E1"));
        msg.setTextSize(14);
        msg.setPadding(0, 0, 0, pad);

        Button openWebBtn = new Button(this);
        openWebBtn.setText("Abrir versión web");
        openWebBtn.setOnClickListener(v -> openExternalUri(Uri.parse(FALLBACK_WEB_URL)));

        box.addView(title);
        box.addView(msg);
        box.addView(openWebBtn);
        scroll.addView(box);
        setContentView(scroll);
    }

    @SuppressWarnings("deprecation")
    private void configureSystemBars() {
        Window window = getWindow();
        window.setStatusBarColor(STATUS_BAR_COLOR);
        window.setNavigationBarColor(STATUS_BAR_COLOR);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Api30Helper.setDarkSystemBars(window);
        }
    }

    private void checkForAppUpdate() {
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL("https://api.github.com/repos/adsen3614-sudo/manubarbershopapp/releases/latest");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(6000);
                conn.setRequestProperty("Accept", "application/vnd.github+json");
                conn.setRequestProperty("User-Agent", "ManuBarbershop-Android");

                if (conn.getResponseCode() != 200) return;

                BufferedReader reader = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
                );
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
                reader.close();

                org.json.JSONObject json = new org.json.JSONObject(sb.toString());
                String tagName = json.optString("tag_name", "").replaceFirst("^[vV]", "").trim();
                if (tagName.isEmpty()) return;

                String currentVersion = getPackageManager()
                        .getPackageInfo(getPackageName(), 0).versionName;
                if (currentVersion == null) currentVersion = "0.0.0";

                if (!isNewerVersion(tagName, currentVersion)) return;

                String apkUrl = null;
                org.json.JSONArray assets = json.optJSONArray("assets");
                if (assets != null) {
                    for (int i = 0; i < assets.length(); i++) {
                        org.json.JSONObject asset = assets.optJSONObject(i);
                        if (asset == null) continue;
                        String name = asset.optString("name", "").toLowerCase(Locale.US);
                        if (name.endsWith(".apk")) {
                            apkUrl = asset.optString("browser_download_url", "");
                            break;
                        }
                    }
                }
                if (apkUrl == null || apkUrl.isEmpty()) return;

                final String finalApkUrl = apkUrl;
                final String finalTag = tagName;
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    new AlertDialog.Builder(MainActivity.this)
                            .setTitle("Actualización disponible")
                            .setMessage("Hay una nueva versión de ManuBarbershop (" + finalTag + "). Actualiza para tener las últimas mejoras.")
                            .setPositiveButton("Actualizar ahora", (dialog, which) -> startInAppUpdate(finalApkUrl, finalTag))
                            .setNegativeButton("Más tarde", null)
                            .show();
                });
            } catch (Throwable ignored) {
                // Silent fail when offline or rate-limited
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private void startInAppUpdate(String apkUrl, String versionTag) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
            pendingApkUrl = apkUrl;
            pendingApkTag = versionTag;
            Toast.makeText(this, "Activa 'Instalar apps desconocidas' para ManuBarbershop", Toast.LENGTH_LONG).show();
            try {
                Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())
                );
                startActivityForResult(permIntent, INSTALL_PERMISSION_REQUEST_CODE);
            } catch (ActivityNotFoundException ex) {
                Toast.makeText(this, "No se pudo abrir la configuración de permisos", Toast.LENGTH_SHORT).show();
            }
            return;
        }

        int pad = Math.round(20 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad / 2, pad, pad / 2);

        TextView statusText = new TextView(this);
        statusText.setText("Conectando...");
        statusText.setPadding(0, 0, 0, pad / 2);

        ProgressBar progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setIndeterminate(true);

        box.addView(statusText);
        box.addView(progressBar);

        final boolean[] cancelled = new boolean[]{false};
        AlertDialog dialog = new AlertDialog.Builder(this)
                .setTitle("Actualizando a v" + versionTag)
                .setView(box)
                .setCancelable(false)
                .setNegativeButton("Cancelar", (d, w) -> cancelled[0] = true)
                .show();

        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(apkUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(15000);
                conn.setRequestProperty("User-Agent", "ManuBarbershop-Android");
                conn.connect();

                if (conn.getResponseCode() != HttpURLConnection.HTTP_OK) {
                    throw new IOException("HTTP " + conn.getResponseCode());
                }

                long totalBytes = conn.getContentLengthLong();
                File updatesDir = new File(getCacheDir(), "updates");
                if (!updatesDir.exists()) {
                    updatesDir.mkdirs();
                }
                File apkFile = new File(updatesDir, "update.apk");

                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(apkFile)) {
                    byte[] buffer = new byte[8192];
                    long downloaded = 0;
                    int read;
                    int lastPct = -1;
                    while ((read = in.read(buffer)) != -1) {
                        if (cancelled[0]) {
                            apkFile.delete();
                            return;
                        }
                        out.write(buffer, 0, read);
                        downloaded += read;
                        if (totalBytes > 0) {
                            int pct = (int) ((downloaded * 100L) / totalBytes);
                            if (pct != lastPct) {
                                lastPct = pct;
                                final int fPct = pct;
                                final String mbText = String.format(
                                        Locale.US,
                                        "Descargando... %d%% (%.1f / %.1f MB)",
                                        fPct,
                                        downloaded / (1024f * 1024f),
                                        totalBytes / (1024f * 1024f)
                                );
                                runOnUiThread(() -> {
                                    if (!isFinishing() && !isDestroyed()) {
                                        progressBar.setIndeterminate(false);
                                        progressBar.setProgress(fPct);
                                        statusText.setText(mbText);
                                    }
                                });
                            }
                        }
                    }
                    out.flush();
                }

                if (cancelled[0]) return;
                runOnUiThread(() -> {
                    if (dialog.isShowing()) dialog.dismiss();
                    installApkFile();
                });
            } catch (Throwable err) {
                if (cancelled[0]) return;
                runOnUiThread(() -> {
                    if (dialog.isShowing()) dialog.dismiss();
                    Toast.makeText(MainActivity.this, "Error al descargar la actualización", Toast.LENGTH_LONG).show();
                });
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    private void installApkFile() {
        try {
            Uri apkUri = Uri.parse("content://" + getPackageName() + ".apkprovider/update.apk");
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                    | Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            startActivity(intent);
        } catch (ActivityNotFoundException ex) {
            Toast.makeText(this, "No se pudo abrir el instalador de paquetes", Toast.LENGTH_SHORT).show();
        }
    }

    private static boolean isNewerVersion(String remote, String local) {
        String[] rParts = remote.split("\\.");
        String[] lParts = local.split("\\.");
        int len = Math.max(rParts.length, lParts.length);
        for (int i = 0; i < len; i++) {
            int r = i < rParts.length ? parseVersionPart(rParts[i]) : 0;
            int l = i < lParts.length ? parseVersionPart(lParts[i]) : 0;
            if (r > l) return true;
            if (r < l) return false;
        }
        return false;
    }

    private static int parseVersionPart(String part) {
        try {
            return Integer.parseInt(part.replaceAll("[^0-9]", ""));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1003);
            }
        }
    }

    private class ManuAndroidBridge {
        @JavascriptInterface
        public void showNotification(int id, String title, String body) {
            ReminderReceiver.showNow(MainActivity.this, id, title, body);
        }

        @JavascriptInterface
        public void scheduleBookingReminder(String bookingId, String title, String body, long triggerAtMillis) {
            if (triggerAtMillis <= System.currentTimeMillis()) return;
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            int reqCode = bookingId != null ? bookingId.hashCode() : (int) (triggerAtMillis & 0x7fffffff);
            Intent intent = new Intent(MainActivity.this, ReminderReceiver.class);
            intent.putExtra(ReminderReceiver.EXTRA_ID, reqCode);
            intent.putExtra(ReminderReceiver.EXTRA_TITLE, title);
            intent.putExtra(ReminderReceiver.EXTRA_BODY, body);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getBroadcast(MainActivity.this, reqCode, intent, flags);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, triggerAtMillis, pi);
            }
        }

        @JavascriptInterface
        public boolean shareToWhatsApp(String text, String base64DataUrl) {
            if (base64DataUrl == null || base64DataUrl.isEmpty()) return false;
            try {
                String base64 = base64DataUrl;
                int commaIdx = base64.indexOf(',');
                if (commaIdx >= 0) {
                    base64 = base64.substring(commaIdx + 1);
                }
                byte[] bytes = android.util.Base64.decode(base64, android.util.Base64.DEFAULT);
                File sharedDir = new File(getCacheDir(), "shared");
                if (!sharedDir.exists()) sharedDir.mkdirs();
                File imgFile = new File(sharedDir, "comprobante.jpg");
                try (FileOutputStream fos = new FileOutputStream(imgFile)) {
                    fos.write(bytes);
                    fos.flush();
                }

                Uri uri = Uri.parse("content://" + getPackageName() + ".apkprovider/comprobante.jpg");
                Intent intent = new Intent(Intent.ACTION_SEND);
                intent.setType("image/jpeg");
                intent.putExtra(Intent.EXTRA_STREAM, uri);
                intent.putExtra(Intent.EXTRA_TEXT, text != null ? text : "");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

                intent.setPackage("com.whatsapp");
                try {
                    startActivity(intent);
                    return true;
                } catch (ActivityNotFoundException ignored) {
                    intent.setPackage("com.whatsapp.w4b");
                    try {
                        startActivity(intent);
                        return true;
                    } catch (ActivityNotFoundException ignored2) {
                        intent.setPackage(null);
                        startActivity(Intent.createChooser(intent, "Enviar comprobante"));
                        return true;
                    }
                }
            } catch (Throwable err) {
                return false;
            }
        }

        @JavascriptInterface
        public void cancelBookingReminder(String bookingId) {
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am == null || bookingId == null) return;
            int reqCode = bookingId.hashCode();
            Intent intent = new Intent(MainActivity.this, ReminderReceiver.class);
            int flags = PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getBroadcast(MainActivity.this, reqCode, intent, flags);
            if (pi != null) {
                am.cancel(pi);
                pi.cancel();
            }
        }
    }

    private void registerBackHandler() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backInvokedCallback = Api33BackHelper.register(this, this::handleBackNavigation);
        }
    }

    private void handleBackNavigation() {
        if (webView != null) {
            webView.evaluateJavascript(
                    "(function(){ return typeof window.__manuHandleBack === 'function' ? window.__manuHandleBack() : false; })()",
                    value -> {
                        if ("true".equals(value)) {
                            return;
                        }
                        if (webView != null && webView.canGoBack()) {
                            webView.goBack();
                            return;
                        }
                        long now = System.currentTimeMillis();
                        if (now - lastBackPressedMs < 2000L) {
                            finish();
                        } else {
                            lastBackPressedMs = now;
                            Toast.makeText(MainActivity.this, "Presiona atrás de nuevo para salir", Toast.LENGTH_SHORT).show();
                        }
                    }
            );
            return;
        }
        long now = System.currentTimeMillis();
        if (now - lastBackPressedMs < 2000L) {
            finish();
        } else {
            lastBackPressedMs = now;
            Toast.makeText(this, "Presiona atrás de nuevo para salir", Toast.LENGTH_SHORT).show();
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        handleBackNavigation();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backInvokedCallback != null) {
            Api33BackHelper.unregister(this, backInvokedCallback);
            backInvokedCallback = null;
        }
        if (filePathCallback != null) {
            filePathCallback.onReceiveValue(null);
            filePathCallback = null;
        }
        if (webView != null) {
            webView.stopLoading();
            ViewGroup parent = (ViewGroup) webView.getParent();
            if (parent != null) {
                parent.removeView(webView);
            }
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == INSTALL_PERMISSION_REQUEST_CODE) {
            String url = pendingApkUrl;
            String tag = pendingApkTag;
            pendingApkUrl = null;
            pendingApkTag = null;
            if (url != null && tag != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && getPackageManager().canRequestPackageInstalls()) {
                startInAppUpdate(url, tag);
            }
            return;
        }
        if (requestCode != FILE_CHOOSER_REQUEST_CODE) {
            return;
        }
        if (filePathCallback == null) {
            return;
        }
        Uri[] results = null;
        if (resultCode == Activity.RESULT_OK && data != null) {
            ClipData clipData = data.getClipData();
            if (clipData != null && clipData.getItemCount() > 0) {
                results = new Uri[clipData.getItemCount()];
                for (int i = 0; i < clipData.getItemCount(); i++) {
                    results[i] = clipData.getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
        }
        filePathCallback.onReceiveValue(results);
        filePathCallback = null;
    }

    private void openExternalUri(Uri uri) {
        if (uri == null) {
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        } catch (ActivityNotFoundException ex) {
            Toast.makeText(this, "No se encontró una aplicación para abrir este enlace.", Toast.LENGTH_SHORT).show();
        }
    }

    private boolean isInternalUrl(Uri uri) {
        if (uri == null) {
            return false;
        }
        String scheme = uri.getScheme();
        String host = uri.getHost();
        return "https".equalsIgnoreCase(scheme) && APP_HOST.equalsIgnoreCase(host);
    }

    private class AppWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (isInternalUrl(uri)) {
                return false;
            }
            openExternalUri(uri);
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!isInternalUrl(uri)) {
                return null;
            }
            return serveLocalAsset(uri, request.getRequestHeaders());
        }
    }

    private class AppWebChromeClient extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(
                WebView webView,
                ValueCallback<Uri[]> filePathCallback,
                FileChooserParams fileChooserParams
        ) {
            if (MainActivity.this.filePathCallback != null) {
                MainActivity.this.filePathCallback.onReceiveValue(null);
            }
            MainActivity.this.filePathCallback = filePathCallback;

            Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            String[] acceptTypes = fileChooserParams != null ? fileChooserParams.getAcceptTypes() : null;
            if (acceptTypes != null && acceptTypes.length > 0 && acceptTypes[0] != null && !acceptTypes[0].trim().isEmpty()) {
                intent.setType(acceptTypes[0].trim());
            } else {
                intent.setType("image/*");
            }
            if (fileChooserParams != null && fileChooserParams.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            }

            try {
                startActivityForResult(Intent.createChooser(intent, "Seleccionar comprobante"), FILE_CHOOSER_REQUEST_CODE);
                return true;
            } catch (ActivityNotFoundException ex) {
                MainActivity.this.filePathCallback = null;
                Toast.makeText(MainActivity.this, "No se pudo abrir el selector de archivos.", Toast.LENGTH_SHORT).show();
                return false;
            }
        }

        @Override
        public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
            if (resultMsg == null || !(resultMsg.obj instanceof WebView.WebViewTransport)) {
                return false;
            }
            WebView tempWebView = new WebView(view.getContext());
            final boolean[] destroyed = new boolean[]{false};
            Runnable destroyTemp = () -> {
                if (destroyed[0]) return;
                destroyed[0] = true;
                try {
                    tempWebView.stopLoading();
                    tempWebView.destroy();
                } catch (Throwable ignored) {
                }
            };
            tempWebView.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                    Uri uri = request != null ? request.getUrl() : null;
                    if (isInternalUrl(uri)) {
                        if (webView != null) {
                            webView.loadUrl(uri.toString());
                        }
                    } else if (uri != null) {
                        openExternalUri(uri);
                    }
                    v.post(destroyTemp);
                    return true;
                }
            });
            tempWebView.postDelayed(destroyTemp, 10000);
            WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
            transport.setWebView(tempWebView);
            resultMsg.sendToTarget();
            return true;
        }
    }

    private WebResourceResponse serveLocalAsset(Uri uri, Map<String, String> requestHeaders) {
        String rawPath = uri.getPath();
        if (rawPath == null || rawPath.isEmpty() || "/".equals(rawPath)) {
            rawPath = "/index.html";
        }
        String decoded = Uri.decode(rawPath);
        if (decoded == null || decoded.contains("..") || decoded.contains("\\")) {
            return notFoundResponse();
        }
        String relativePath = decoded.startsWith("/") ? decoded.substring(1) : decoded;
        if (relativePath.isEmpty()) {
            relativePath = "index.html";
        }
        String assetPath = WWW_ROOT + relativePath;
        String mimeType = guessMimeType(relativePath);
        String encoding = isTextMime(mimeType) ? "UTF-8" : null;

        AssetManager assets = getAssets();
        Map<String, String> responseHeaders = new HashMap<>();
        responseHeaders.put("Cache-Control", "no-cache");
        responseHeaders.put("Access-Control-Allow-Origin", "*");

        String rangeHeader = findHeaderIgnoreCase(requestHeaders, "Range");
        if (rangeHeader != null && rangeHeader.startsWith("bytes=")) {
            try {
                AssetFileDescriptor afd = assets.openFd(assetPath);
                long totalLength = afd.getLength();
                if (totalLength >= 0) {
                    long[] range = parseByteRange(rangeHeader, totalLength);
                    if (range != null) {
                        long start = range[0];
                        long end = range[1];
                        long contentLength = (end - start) + 1;
                        FileInputStream fis = afd.createInputStream();
                        skipFully(fis, start);
                        responseHeaders.put("Accept-Ranges", "bytes");
                        responseHeaders.put("Content-Range", "bytes " + start + "-" + end + "/" + totalLength);
                        responseHeaders.put("Content-Length", String.valueOf(contentLength));
                        return new WebResourceResponse(
                                mimeType,
                                encoding,
                                206,
                                "Partial Content",
                                responseHeaders,
                                new BoundedInputStream(fis, contentLength, afd)
                        );
                    }
                }
                afd.close();
            } catch (IOException ignored) {
                // Fall back to regular full-asset stream below
            }
        }

        try {
            InputStream stream = assets.open(assetPath);
            responseHeaders.put("Accept-Ranges", "bytes");
            return new WebResourceResponse(mimeType, encoding, 200, "OK", responseHeaders, stream);
        } catch (IOException ex) {
            return notFoundResponse();
        }
    }

    private WebResourceResponse notFoundResponse() {
        return new WebResourceResponse(
                "text/plain",
                "UTF-8",
                404,
                "Not Found",
                null,
                new ByteArrayInputStream("Not Found".getBytes())
        );
    }

    private static String findHeaderIgnoreCase(Map<String, String> headers, String key) {
        if (headers == null || key == null) {
            return null;
        }
        for (Map.Entry<String, String> entry : headers.entrySet()) {
            if (key.equalsIgnoreCase(entry.getKey())) {
                return entry.getValue();
            }
        }
        return null;
    }

    private static long[] parseByteRange(String header, long totalLength) {
        String spec = header.substring("bytes=".length()).trim();
        int comma = spec.indexOf(',');
        if (comma >= 0) {
            spec = spec.substring(0, comma).trim();
        }
        int dash = spec.indexOf('-');
        if (dash < 0 || totalLength <= 0) {
            return null;
        }
        try {
            String startStr = spec.substring(0, dash).trim();
            String endStr = spec.substring(dash + 1).trim();
            long start;
            long end;
            if (startStr.isEmpty()) {
                long suffix = Long.parseLong(endStr);
                start = Math.max(0, totalLength - suffix);
                end = totalLength - 1;
            } else {
                start = Long.parseLong(startStr);
                end = endStr.isEmpty() ? totalLength - 1 : Long.parseLong(endStr);
            }
            if (start < 0 || start >= totalLength || end < start) {
                return null;
            }
            end = Math.min(end, totalLength - 1);
            return new long[]{start, end};
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private static void skipFully(InputStream in, long bytesToSkip) throws IOException {
        long remaining = bytesToSkip;
        while (remaining > 0) {
            long skipped = in.skip(remaining);
            if (skipped <= 0) {
                if (in.read() == -1) {
                    break;
                }
                remaining--;
            } else {
                remaining -= skipped;
            }
        }
    }

    private static String guessMimeType(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".ico")) return "image/x-icon";
        if (lower.endsWith(".mp4")) return "video/mp4";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    private static boolean isTextMime(String mime) {
        return mime.startsWith("text/")
                || "application/javascript".equals(mime)
                || "application/json".equals(mime)
                || "image/svg+xml".equals(mime);
    }

    private class Api26WebViewClient extends AppWebViewClient {
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (isFinishing() || isDestroyed()) {
                return true;
            }
            try {
                if (view != null) {
                    ViewGroup parent = (ViewGroup) view.getParent();
                    if (parent != null) {
                        parent.removeView(view);
                    }
                    view.destroy();
                }
                if (webView == view) {
                    webView = null;
                }
                recreate();
            } catch (Throwable err) {
                showStartupErrorScreen(err);
            }
            return true;
        }
    }

    private static final class Api30Helper {
        static void applySystemBarPadding(View root, View webView, View statusBarBg, View navBarBg) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets sys = insets.getInsets(
                        WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime()
                );
                int navBottom = insets.getInsets(WindowInsets.Type.navigationBars()).bottom;
                view.setPadding(sys.left, 0, sys.right, 0);
                ViewGroup.LayoutParams sbLp = statusBarBg.getLayoutParams();
                if (sbLp != null && sbLp.height != sys.top) {
                    sbLp.height = sys.top;
                    statusBarBg.setLayoutParams(sbLp);
                }
                ViewGroup.LayoutParams nbLp = navBarBg.getLayoutParams();
                if (nbLp != null && nbLp.height != navBottom) {
                    nbLp.height = navBottom;
                    navBarBg.setLayoutParams(nbLp);
                }
                ViewGroup.MarginLayoutParams wvLp = (ViewGroup.MarginLayoutParams) webView.getLayoutParams();
                if (wvLp != null && (wvLp.topMargin != sys.top || wvLp.bottomMargin != sys.bottom)) {
                    wvLp.topMargin = sys.top;
                    wvLp.bottomMargin = sys.bottom;
                    webView.setLayoutParams(wvLp);
                }
                return WindowInsets.CONSUMED;
            });
        }

        static void setDarkSystemBars(Window window) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || window == null) return;
            try {
                View decor = window.getDecorView();
                if (decor == null) return;
                WindowInsetsController controller = window.getInsetsController();
                if (controller != null) {
                    controller.setSystemBarsAppearance(
                            0,
                            WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                    );
                }
            } catch (Throwable ignored) {
                // Non-fatal cosmetic styling
            }
        }
    }

    private static final class Api33BackHelper {
        static Object register(Activity activity, Runnable onBack) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return null;
            android.window.OnBackInvokedCallback cb = onBack::run;
            activity.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    cb
            );
            return cb;
        }

        static void unregister(Activity activity, Object callback) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || callback == null) return;
            if (callback instanceof android.window.OnBackInvokedCallback) {
                activity.getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(
                        (android.window.OnBackInvokedCallback) callback
                );
            }
        }
    }

    private static final class BoundedInputStream extends InputStream {
        private final InputStream delegate;
        private final AssetFileDescriptor afd;
        private long remaining;

        BoundedInputStream(InputStream delegate, long length, AssetFileDescriptor afd) {
            this.delegate = delegate;
            this.remaining = length;
            this.afd = afd;
        }

        @Override
        public int read() throws IOException {
            if (remaining <= 0) return -1;
            int b = delegate.read();
            if (b != -1) remaining--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (remaining <= 0) return -1;
            int toRead = (int) Math.min(len, remaining);
            int read = delegate.read(b, off, toRead);
            if (read != -1) remaining -= read;
            return read;
        }

        @Override
        public void close() throws IOException {
            try {
                delegate.close();
            } finally {
                afd.close();
            }
        }
    }
}
