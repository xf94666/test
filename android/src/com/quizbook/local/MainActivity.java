package com.quizbook.local;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentResolver;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class MainActivity extends Activity {

    private static final String TAG = "QuizBook";
    private static final String HOST = "https://app.local/";
    private static final String PREFS = "quizbook";
    private static final String KEY_SERVER = "server";
    private static final int REQ_FILE = 1001;
    private static final long MAX_SHARE_BYTES = 25L * 1024 * 1024;

    private WebView web;
    private Updater updater;
    private View mask;
    private ValueCallback<Uri[]> fileCallback;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final List<SharedItem> sharedItems = new ArrayList<>();

    private static final class SharedItem {
        String token;
        String name;
        String mime;
        long size;
        File file;
        String text;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= 21) {
            applyChrome(false);
        }
        buildUi();
        loadApp();
        cleanupSharedCache();
        handleIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    /** 默认浅色；网页切深色时同步系统栏，避免白底配黑状态栏。 */
    private void applyChrome(boolean dark) {
        if (Build.VERSION.SDK_INT < 21) return;
        getWindow().setStatusBarColor(Color.parseColor(dark ? "#0B1118" : "#F3F6FA"));
        getWindow().setNavigationBarColor(Color.parseColor(dark ? "#0E161F" : "#FFFFFF"));
        int flags = 0;
        if (!dark && Build.VERSION.SDK_INT >= 23) flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (!dark && Build.VERSION.SDK_INT >= 26) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        getWindow().getDecorView().setSystemUiVisibility(flags);
    }

    private void buildUi() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0B1118"));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#0B1118"));
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        ProgressBar bar = new ProgressBar(this);
        box.addView(bar);
        TextView tv = new TextView(this);
        tv.setText("资料与记录");
        tv.setTextSize(15);
        tv.setTextColor(Color.parseColor("#8D9EB0"));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.topMargin = dp(14);
        box.addView(tv, lp);

        mask = box;
        root.addView(mask, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(root);

        ui.postDelayed(new Runnable() {
            @Override public void run() { hideMask(); }
        }, 12000);
    }

    private int dp(int v) {
        return (int) (v * getResources().getDisplayMetrics().density + 0.5f);
    }

    private void hideMask() {
        if (mask != null && mask.getVisibility() == View.VISIBLE) {
            mask.setVisibility(View.GONE);
        }
    }

    @SuppressWarnings("SetJavaScriptEnabled")
    private void loadApp() {
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        if (Build.VERSION.SDK_INT >= 21) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        }
        if (Build.VERSION.SDK_INT >= 29) {
            s.setForceDark(WebSettings.FORCE_DARK_OFF);
        }

        web.addJavascriptInterface(new Bridge(), "Native");
        updater = new Updater(this, web);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (u == null || !"app.local".equals(u.getHost())) return null;
                String path = u.getPath();
                if (path == null || path.isEmpty() || "/".equals(path)) path = "/index.html";
                if (path.startsWith("/shared/")) {
                    SharedItem item = findShared(path.substring("/shared/".length()));
                    if (item != null && item.file != null && item.file.exists()) {
                        try {
                            FileInputStream fis = new FileInputStream(item.file);
                            Map<String, String> headers = new HashMap<>();
                            headers.put("Content-Type", item.mime);
                            headers.put("Content-Length", String.valueOf(item.file.length()));
                            headers.put("Cache-Control", "no-store");
                            return new WebResourceResponse(item.mime, null, 200, "OK", headers, fis);
                        } catch (Exception e) {
                            Log.w(TAG, "shared miss " + path);
                        }
                    }
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                            new HashMap<String, String>(), new ByteArrayInputStream("not found".getBytes()));
                }
                try {
                    InputStream in = getAssets().open(path.substring(1));
                    Map<String, String> headers = new HashMap<>();
                    headers.put("Cache-Control", "no-store");
                    String mime = mimeOf(path);
                    return new WebResourceResponse(mime, isText(mime) ? "utf-8" : null, 200, "OK", headers, in);
                } catch (Exception e) {
                    Log.w(TAG, "asset miss " + path);
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                            new HashMap<String, String>(), new ByteArrayInputStream("not found".getBytes()));
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                hideMask();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                Log.e(TAG, "render process gone");
                ui.post(new Runnable() {
                    @Override public void run() {
                        Toast.makeText(MainActivity.this, "界面进程重启", Toast.LENGTH_SHORT).show();
                        recreate();
                    }
                });
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(android.webkit.ConsoleMessage cm) {
                Log.e(TAG, "console " + cm.message() + " @" + cm.lineNumber());
                return true;
            }

            @Override
            public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("提示")
                        .setMessage(message)
                        .setPositiveButton("知道了", new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface dialog, int which) { result.confirm(); }
                        })
                        .setOnCancelListener(new DialogInterface.OnCancelListener() {
                            @Override public void onCancel(DialogInterface dialog) { result.cancel(); }
                        })
                        .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("请确认")
                        .setMessage(message)
                        .setPositiveButton("确定", new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface dialog, int which) { result.confirm(); }
                        })
                        .setNegativeButton("取消", new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface dialog, int which) { result.cancel(); }
                        })
                        .setOnCancelListener(new DialogInterface.OnCancelListener() {
                            @Override public void onCancel(DialogInterface dialog) { result.cancel(); }
                        })
                        .show();
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, final JsPromptResult result) {
                final EditText input = new EditText(MainActivity.this);
                input.setSingleLine(true);
                input.setText(defaultValue == null ? "" : defaultValue);
                input.setSelection(input.getText().length());
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("请输入")
                        .setMessage(message)
                        .setView(input)
                        .setPositiveButton("确定", new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface dialog, int which) { result.confirm(input.getText().toString()); }
                        })
                        .setNegativeButton("取消", new DialogInterface.OnClickListener() {
                            @Override public void onClick(DialogInterface dialog, int which) { result.cancel(); }
                        })
                        .setOnCancelListener(new DialogInterface.OnCancelListener() {
                            @Override public void onCancel(DialogInterface dialog) { result.cancel(); }
                        })
                        .show();
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = callback;
                try {
                    Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("*/*");
                    i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                            "application/msword",
                            "application/pdf",
                            "image/*",
                            "text/plain"
                    });
                    startActivityForResult(Intent.createChooser(i, "选择题库文件"), REQ_FILE);
                    return true;
                } catch (Exception e) {
                    fileCallback = null;
                    Toast.makeText(MainActivity.this, "没有可用的文件选择器", Toast.LENGTH_SHORT).show();
                    return false;
                }
            }
        });

        web.loadUrl(HOST + "index.html");
    }

    private String mimeOf(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".webmanifest")) return "application/manifest+json";
        return "application/octet-stream";
    }

    private boolean isText(String mime) {
        return mime.startsWith("text/") || mime.contains("javascript") || mime.contains("json");
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == REQ_FILE) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
            if (fileCallback != null) {
                fileCallback.onReceiveValue(result);
                fileCallback = null;
            }
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (updater != null) updater.clearNotice();
        if (web != null) {
            web.post(new Runnable() {
                @Override public void run() {
                    web.evaluateJavascript("window.__qbResume && window.__qbResume()", null);
                }
            });
        }
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.removeJavascriptInterface("Native");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    // ── 接收其他应用分享 / 打开的文件 ───────────────────────
    private void cleanupSharedCache() {
        try {
            File dir = new File(getCacheDir(), "shared");
            File[] files = dir.listFiles();
            if (files != null) {
                for (File f : files) f.delete();
            }
        } catch (Exception e) {
            Log.w(TAG, "cleanup shared failed");
        }
    }

    private void handleIntent(final Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (action == null) return;
        if (!Intent.ACTION_SEND.equals(action)
                && !Intent.ACTION_SEND_MULTIPLE.equals(action)
                && !Intent.ACTION_VIEW.equals(action)) {
            return;
        }

        final String type = intent.getType();
        String text = Intent.ACTION_VIEW.equals(action) ? null : intent.getStringExtra(Intent.EXTRA_TEXT);
        final List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_VIEW.equals(action)) {
            Uri data = intent.getData();
            if (data != null) uris.add(data);
        } else if (Intent.ACTION_SEND.equals(action)) {
            Uri stream = streamOf(intent);
            if (stream != null) uris.add(stream);
        } else {
            ArrayList<Uri> streams = streamsOf(intent);
            if (streams != null) uris.addAll(streams);
        }
        if ((text == null || text.trim().isEmpty()) && uris.isEmpty()) return;

        final String sharedText = text == null ? null
                : (text.length() > 200000 ? text.substring(0, 200000) : text);

        new Thread(new Runnable() {
            @Override public void run() {
                int added = 0;
                int failed = 0;
                if (sharedText != null && !sharedText.trim().isEmpty()) {
                    addSharedText(sharedText);
                    added++;
                }
                for (Uri uri : uris) {
                    if (importSharedUri(uri, type)) added++; else failed++;
                }
                final int ok = added;
                final int bad = failed;
                ui.post(new Runnable() {
                    @Override public void run() {
                        if (ok > 0) {
                            notifyShared();
                            Toast.makeText(MainActivity.this, "收到 " + ok + " 个分享内容", Toast.LENGTH_SHORT).show();
                        } else if (bad > 0) {
                            Toast.makeText(MainActivity.this, "分享内容不支持，或超过 25MB", Toast.LENGTH_LONG).show();
                        }
                    }
                });
            }
        }).start();
    }

    @SuppressWarnings("deprecation")
    private Uri streamOf(Intent intent) {
        Object o = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        return o instanceof Uri ? (Uri) o : null;
    }

    @SuppressWarnings("deprecation")
    private ArrayList<Uri> streamsOf(Intent intent) {
        return intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
    }

    private boolean addSharedText(String text) {
        SharedItem it = new SharedItem();
        it.token = "t" + System.currentTimeMillis() + "_" + (sharedItems.size() + 1);
        it.name = "分享文本";
        it.mime = "text/plain";
        it.text = text;
        it.size = text.getBytes().length;
        synchronized (sharedItems) {
            sharedItems.add(it);
        }
        return true;
    }

    private boolean importSharedUri(Uri uri, String type) {
        ContentResolver resolver = getContentResolver();
        String name = null;
        long size = -1;
        try (Cursor c = resolver.query(uri,
                new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int si = c.getColumnIndex(OpenableColumns.SIZE);
                if (ni >= 0) name = c.getString(ni);
                if (si >= 0 && !c.isNull(si)) size = c.getLong(si);
            }
        } catch (Exception e) {
            Log.w(TAG, "query shared failed");
        }
        if (name == null || name.trim().isEmpty()) {
            String last = uri.getLastPathSegment();
            name = last == null ? "分享文件" : last;
        }
        name = safeName(name);

        String mime = type;
        if (mime == null || mime.isEmpty() || "*/*".equals(mime)) {
            try { mime = resolver.getType(uri); } catch (Exception e) {}
        }
        String ext = extOf(name);
        if (ext.isEmpty()) ext = extForMime(mime);
        if (!isAllowedExt(ext)) {
            Log.w(TAG, "shared type not supported: " + name + " " + mime);
            return false;
        }
        if (extOf(name).isEmpty()) name = name + ext;
        if (mime == null || mime.isEmpty()) mime = mimeForName(name);
        if (size > MAX_SHARE_BYTES) {
            Log.w(TAG, "shared file too large: " + size);
            return false;
        }

        File dir = new File(getCacheDir(), "shared");
        if (!dir.exists() && !dir.mkdirs()) return false;
        String token = "s" + System.currentTimeMillis() + "_" + (sharedItems.size() + 1);
        File out = new File(dir, token + ext);
        long total = 0;
        InputStream in = null;
        FileOutputStream fos = null;
        try {
            in = resolver.openInputStream(uri);
            if (in == null) return false;
            fos = new FileOutputStream(out);
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > MAX_SHARE_BYTES) throw new RuntimeException("too large");
                fos.write(buf, 0, n);
            }
            fos.close();
            fos = null;
        } catch (Exception e) {
            Log.w(TAG, "copy shared failed: " + e.getMessage());
            out.delete();
            return false;
        } finally {
            try { if (in != null) in.close(); } catch (Exception e) {}
            try { if (fos != null) fos.close(); } catch (Exception e) {}
        }
        if (total < 1) {
            out.delete();
            return false;
        }

        SharedItem it = new SharedItem();
        it.token = token;
        it.name = name;
        it.mime = mime;
        it.size = total;
        it.file = out;
        synchronized (sharedItems) {
            sharedItems.add(it);
        }
        return true;
    }

    private String extOf(String name) {
        if (name == null) return "";
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        int dot = name.lastIndexOf('.');
        if (dot < 0 || dot <= slash) return "";
        String e = name.substring(dot).toLowerCase();
        return e.length() <= 10 ? e : "";
    }

    private String extForMime(String mime) {
        if (mime == null) return "";
        String m = mime.toLowerCase();
        if (m.equals("application/pdf")) return ".pdf";
        if (m.equals("application/msword")) return ".doc";
        if (m.contains("wordprocessingml.document")) return ".docx";
        if (m.startsWith("image/png")) return ".png";
        if (m.startsWith("image/jpeg")) return ".jpg";
        if (m.startsWith("image/webp")) return ".webp";
        if (m.startsWith("image/gif")) return ".gif";
        if (m.startsWith("text/markdown")) return ".md";
        if (m.startsWith("text/plain")) return ".txt";
        return "";
    }

    private boolean isAllowedExt(String ext) {
        return ".pdf".equals(ext) || ".doc".equals(ext) || ".docx".equals(ext)
                || ".png".equals(ext) || ".jpg".equals(ext) || ".jpeg".equals(ext)
                || ".webp".equals(ext) || ".gif".equals(ext)
                || ".txt".equals(ext) || ".md".equals(ext);
    }

    private SharedItem findShared(String token) {
        synchronized (sharedItems) {
            for (SharedItem it : sharedItems) {
                if (it.token.equals(token)) return it;
            }
        }
        return null;
    }

    private String sharedInfoJson() {
        JSONArray arr = new JSONArray();
        synchronized (sharedItems) {
            for (SharedItem it : sharedItems) {
                try {
                    JSONObject o = new JSONObject();
                    o.put("token", it.token);
                    o.put("name", it.name);
                    o.put("mime", it.mime);
                    o.put("size", it.size);
                    if (it.text != null) o.put("text", it.text);
                    arr.put(o);
                } catch (Exception e) {}
            }
        }
        return arr.toString();
    }

    private void notifyShared() {
        final WebView w = web;
        if (w == null) return;
        w.post(new Runnable() {
            @Override public void run() {
                w.evaluateJavascript("window.__qbSharedChanged && window.__qbSharedChanged()", null);
            }
        });
    }

    // ── 与网页的桥 ──────────────────────────────────────────
    private class Bridge {

        @JavascriptInterface
        public String server() {
            return prefs().getString(KEY_SERVER, defaultServer());
        }

        @JavascriptInterface
        public void setServer(String url) {
            String v = url == null ? "" : url.trim();
            while (v.endsWith("/")) v = v.substring(0, v.length() - 1);
            prefs().edit().putString(KEY_SERVER, v).apply();
        }

        @JavascriptInterface
        public void ready() {
            ui.post(new Runnable() {
                @Override public void run() { hideMask(); }
            });
        }

        @JavascriptInterface
        public void setTheme(final String theme) {
            ui.post(new Runnable() {
                @Override public void run() { applyChrome("dark".equals(theme)); }
            });
        }

        /** Android 8+ 需要单独允许“安装未知应用”，否则更新包打不开安装器。 */
        @JavascriptInterface
        public boolean canInstall() {
            try {
                if (Build.VERSION.SDK_INT >= 26) {
                    return getPackageManager().canRequestPackageInstalls();
                }
            } catch (Exception e) {
                return false;
            }
            return true;
        }

        @JavascriptInterface
        public void openInstallSettings() {
            ui.post(new Runnable() {
                @Override public void run() {
                    try {
                        Intent i;
                        if (Build.VERSION.SDK_INT >= 26) {
                            i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + getPackageName()));
                        } else {
                            i = new Intent(Settings.ACTION_SECURITY_SETTINGS);
                        }
                        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(i);
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "打不开安装权限设置，请到系统设置里允许安装未知应用", Toast.LENGTH_LONG).show();
                    }
                }
            });
        }

        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void checkUpdate() {
            if (updater != null) updater.check();
        }

        @JavascriptInterface
        public void downloadUpdate(String url, String tag) {
            if (updater != null) updater.download(url, tag);
        }

        @JavascriptInterface
        public void installUpdate() {
            if (updater != null) updater.installLocal();
        }

        @JavascriptInterface
        public String sharedInfo() {
            return sharedInfoJson();
        }

        @JavascriptInterface
        public void clearShared(String token) {
            synchronized (sharedItems) {
                for (int i = sharedItems.size() - 1; i >= 0; i--) {
                    SharedItem it = sharedItems.get(i);
                    if (it.token.equals(token)) {
                        if (it.file != null) it.file.delete();
                        sharedItems.remove(i);
                    }
                }
            }
        }

        @JavascriptInterface
        public void openDoc(String url, String name) {
            downloadAndOpen(url, name);
        }

        @JavascriptInterface
        public void openUrl(String url) {
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            } catch (Exception e) {
                Toast.makeText(MainActivity.this, "打不开链接", Toast.LENGTH_SHORT).show();
            }
        }

        @JavascriptInterface
        public String api(String path, String method, String body, String token) {
            String base = server();
            if (base == null || base.isEmpty()) {
                return err("服务器地址为空，请在「我的」里设置");
            }
            HttpURLConnection conn = null;
            try {
                URL url = new URL(base + path);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                if (token != null && !token.isEmpty()) conn.setRequestProperty("Authorization", "Bearer " + token);
                String m = method == null ? "GET" : method.trim().toUpperCase();
                boolean sendBody = "POST".equals(m) || "PATCH".equals(m) || "PUT".equals(m);
                if ("PATCH".equals(m)) {
                    // HttpURLConnection 不认 PATCH，借用 POST + 覆盖头，服务端会还原成 PATCH
                    conn.setRequestMethod("POST");
                    conn.setRequestProperty("X-HTTP-Method-Override", "PATCH");
                } else {
                    conn.setRequestMethod(m);
                }
                if (sendBody) {
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                    byte[] out = (body == null ? "{}" : body).getBytes("UTF-8");
                    conn.setFixedLengthStreamingMode(out.length);
                    OutputStream os = conn.getOutputStream();
                    os.write(out);
                    os.close();
                }
                int code = conn.getResponseCode();
                InputStream is = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
                String text = readAll(is);
                if (code < 200 || code >= 300) {
                    String msg = text == null ? "" : text;
                    if (msg.length() > 300) msg = msg.substring(0, 300);
                    return err("HTTP " + code + " " + msg);
                }
                return text == null ? "{}" : text;
            } catch (Exception e) {
                return err(e.getClass().getSimpleName() + ": " + e.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
    }

    private void downloadAndOpen(final String url, final String rawName) {
        final String name = safeName(rawName);
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    File base = getExternalFilesDir(null);
                    if (base == null) base = getFilesDir();
                    File dir = new File(base, "docs");
                    if (!dir.exists()) dir.mkdirs();
                    File out = new File(dir, name);
                    HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                    conn.setConnectTimeout(10000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "quizbook");
                    conn.setInstanceFollowRedirects(true);
                    int code = conn.getResponseCode();
                    if (code != 200) throw new RuntimeException("HTTP " + code);
                    InputStream in = conn.getInputStream();
                    FileOutputStream fos = new FileOutputStream(out);
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = in.read(buf)) > 0) fos.write(buf, 0, n);
                    fos.close();
                    in.close();
                    conn.disconnect();
                    if (out.length() < 1) throw new RuntimeException("空文件");
                    final Uri uri = DocProvider.uriFor(out);
                    final String mime = mimeForName(name);
                    ui.post(new Runnable() {
                        @Override public void run() {
                            Intent i = new Intent(Intent.ACTION_VIEW);
                            i.setDataAndType(uri, mime);
                            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                            try {
                                startActivity(Intent.createChooser(i, "用其他应用打开"));
                            } catch (Exception e) {
                                Toast.makeText(MainActivity.this, "没有能打开这种文件的应用", Toast.LENGTH_SHORT).show();
                            }
                        }
                    });
                } catch (Exception e) {
                    ui.post(new Runnable() {
                        @Override public void run() {
                            Toast.makeText(MainActivity.this, "下载失败：" + e.getMessage(), Toast.LENGTH_SHORT).show();
                        }
                    });
                }
            }
        }).start();
    }

    private String safeName(String name) {
        String n = name == null ? "file" : name.trim();
        if (n.isEmpty()) n = "file";
        n = n.replaceAll("[\\\\/:*?\"<>|\\r\\n]", "_");
        if (n.length() > 100) n = n.substring(0, 100);
        return n;
    }

    private String mimeForName(String name) {
        String n = name.toLowerCase();
        if (n.endsWith(".pdf")) return "application/pdf";
        if (n.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        if (n.endsWith(".doc")) return "application/msword";
        if (n.endsWith(".png")) return "image/png";
        if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
        if (n.endsWith(".webp")) return "image/webp";
        if (n.endsWith(".txt")) return "text/plain";
        if (n.endsWith(".md")) return "text/markdown";
        if (n.endsWith(".pptx")) return "application/vnd.openxmlformats-officedocument.presentationml.presentation";
        if (n.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        return "*/*";
    }

    private String err(String msg) {
        try {
            return "{\"__error\":" + JSONObject.quote(msg == null ? "unknown" : msg) + "}";
        } catch (Exception e) {
            return "{\"__error\":\"unknown\"}";
        }
    }

    private String readAll(InputStream is) {
        if (is == null) return "";
        try {
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) >= 0) bos.write(buf, 0, n);
            is.close();
            return new String(bos.toByteArray(), "UTF-8");
        } catch (Exception e) {
            return "";
        }
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private String defaultServer() {
        try {
            InputStream in = getAssets().open("server.txt");
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[1024];
            int n;
            while ((n = in.read(buf)) >= 0) bos.write(buf, 0, n);
            in.close();
            String s = new String(bos.toByteArray(), "UTF-8").trim();
            return s.isEmpty() ? "http://127.0.0.1:8730" : s;
        } catch (Exception e) {
            return "http://127.0.0.1:8730";
        }
    }
}
