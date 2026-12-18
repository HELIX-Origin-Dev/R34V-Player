package com.helixorigin.r34vplayer;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.net.Uri;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Embedded SafeBrowser WebView dialog sharing system WebView User-Agent and
 * rule34video.com session cookies with CapacitorHttp and HelixDownloads.
 */
@CapacitorPlugin(name = "HelixSafeBrowser")
public class HelixSafeBrowserPlugin extends Plugin {

    public static final String SITE_ORIGIN = "https://rule34video.com/";

    public static String getWebViewUserAgent(Context context) {
        try {
            return WebSettings.getDefaultUserAgent(context);
        } catch (Exception ex) {
            return "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36";
        }
    }

    public static String getCookieHeader() {
        String raw = CookieManager.getInstance().getCookie(SITE_ORIGIN);
        return raw != null ? raw : "";
    }

    private static boolean isAllowedTarget(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) {
            return false;
        }
        Uri uri = Uri.parse(rawUrl);
        if (!"https".equalsIgnoreCase(uri.getScheme())) {
            return false;
        }
        String host = uri.getHost();
        if (host == null) {
            return false;
        }
        String lower = host.toLowerCase(Locale.ROOT);
        return "rule34video.com".equals(lower) || lower.endsWith(".rule34video.com");
    }

    @PluginMethod
    public void getSessionInfo(PluginCall call) {
        JSObject result = new JSObject();
        result.put("userAgent", getWebViewUserAgent(getContext()));
        result.put("cookieHeader", getCookieHeader());
        call.resolve(result);
    }

    @PluginMethod
    public void clearCookies(PluginCall call) {
        CookieManager manager = CookieManager.getInstance();
        manager.removeAllCookies(ignored -> {
            manager.flush();
            call.resolve();
        });
    }

    @PluginMethod
    public void openBrowser(PluginCall call) {
        String requestedUrl = call.getString("url", SITE_ORIGIN + "login/");
        final String targetUrl = isAllowedTarget(requestedUrl) ? requestedUrl : SITE_ORIGIN;
        final String modalTitle = call.getString("title", "Safe Browser — R34V Player");
        final Activity activity = getActivity();
        if (activity == null || activity.isFinishing()) {
            call.reject("Activity unavailable");
            return;
        }

        final String ua = getWebViewUserAgent(getContext());
        final AtomicBoolean settled = new AtomicBoolean(false);

        activity.runOnUiThread(() -> {
            Dialog dialog = new Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen);
            Window window = dialog.getWindow();
            if (window != null) {
                window.setLayout(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                );
            }

            LinearLayout root = new LinearLayout(activity);
            root.setOrientation(LinearLayout.VERTICAL);
            root.setBackgroundColor(Color.parseColor("#090B12"));
            root.setFitsSystemWindows(true);

            LinearLayout header = new LinearLayout(activity);
            header.setOrientation(LinearLayout.HORIZONTAL);
            header.setGravity(Gravity.CENTER_VERTICAL);
            header.setBackgroundColor(Color.parseColor("#131627"));
            int padH = dp(activity, 12);
            int padV = dp(activity, 8);
            header.setPadding(padH, padV, padH, padV);

            TextView titleView = new TextView(activity);
            titleView.setText(modalTitle);
            titleView.setTextColor(Color.parseColor("#F1F5F9"));
            titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            header.addView(
                titleView,
                new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1.0f)
            );

            Button doneBtn = new Button(activity);
            doneBtn.setText("Done");
            doneBtn.setAllCaps(false);
            doneBtn.setTextColor(Color.parseColor("#090B12"));
            doneBtn.setBackgroundColor(Color.parseColor("#38BDF8"));
            LinearLayout.LayoutParams doneParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                dp(activity, 40)
            );
            doneParams.setMarginEnd(dp(activity, 8));
            header.addView(doneBtn, doneParams);

            Button cancelBtn = new Button(activity);
            cancelBtn.setText("Close");
            cancelBtn.setAllCaps(false);
            cancelBtn.setTextColor(Color.parseColor("#F1F5F9"));
            cancelBtn.setBackgroundColor(Color.parseColor("#242942"));
            header.addView(
                cancelBtn,
                new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(activity, 40))
            );

            WebView webView = new WebView(activity);
            WebSettings settings = webView.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setUserAgentString(ua);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(false);

            CookieManager cookies = CookieManager.getInstance();
            cookies.setAcceptCookie(true);
            cookies.setAcceptThirdPartyCookies(webView, true);

            final Runnable closeAndResolve = () -> {
                if (!settled.compareAndSet(false, true)) {
                    return;
                }
                cookies.flush();
                JSObject payload = new JSObject();
                payload.put("closed", true);
                payload.put("userAgent", ua);
                payload.put("cookieHeader", getCookieHeader());
                try {
                    webView.stopLoading();
                    webView.destroy();
                } catch (Exception ignored) {
                    // Best-effort cleanup
                }
                if (dialog.isShowing()) {
                    dialog.dismiss();
                }
                call.resolve(payload);
            };

            webView.setWebViewClient(
                new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        Uri url = request != null ? request.getUrl() : null;
                        return url == null || !"https".equalsIgnoreCase(url.getScheme());
                    }

                    @Override
                    public void onPageFinished(WebView view, String url) {
                        super.onPageFinished(view, url);
                        cookies.flush();
                    }
                }
            );

            doneBtn.setOnClickListener(v -> closeAndResolve.run());
            cancelBtn.setOnClickListener(v -> closeAndResolve.run());
            dialog.setOnCancelListener(d -> closeAndResolve.run());
            dialog.setOnDismissListener(d -> closeAndResolve.run());

            root.addView(
                header,
                new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                )
            );
            root.addView(
                webView,
                new LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    0,
                    1.0f
                )
            );

            dialog.setContentView(root);
            dialog.show();
            webView.loadUrl(targetUrl);
        });
    }

    private static int dp(Context context, int dp) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                dp,
                context.getResources().getDisplayMetrics()
            )
        );
    }
}
