package com.hkamori.liner;

import android.content.res.Configuration;
import android.graphics.Color;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import com.getcapacitor.CapConfig;
import java.util.Locale;

public class MainActivity extends BridgeActivity {

    private float safeTopDp = 0f;
    private float safeBottomDp = 0f;
    private float safeLeftDp = 0f;
    private float safeRightDp = 0f;

    @Override
    protected void load() {
        this.config = buildConfigWithWebViewUserAgent();
        super.load();
        configureEdgeToEdge();

        if (this.bridge != null && this.bridge.getWebView() != null) {
            final WebView webView = this.bridge.getWebView();
            CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
            this.bridge.setWebViewClient(
                new BridgeWebViewClient(this.bridge) {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        // Keep subframe/iframe redirects (e.g. human-check verification) inside the iframe;
                        // main-frame external URLs (e.g. Google/Discord OAuth) still open in the browser.
                        if (request != null && !request.isForMainFrame()) {
                            return false;
                        }
                        return super.shouldOverrideUrlLoading(view, request);
                    }

                    @Override
                    public void onPageFinished(WebView view, String url) {
                        super.onPageFinished(view, url);
                        applySafeAreaInsetsToWebView(view);
                    }
                }
            );
            installSafeAreaInsetsListener(webView);
        }
    }

    @SuppressWarnings("deprecation")
    private void configureEdgeToEdge() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);

        int nightMode = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean isLight = nightMode != Configuration.UI_MODE_NIGHT_YES;
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(
            getWindow(),
            getWindow().getDecorView()
        );
        if (controller != null) {
            controller.setAppearanceLightStatusBars(isLight);
            controller.setAppearanceLightNavigationBars(isLight);
        }
    }

    private void installSafeAreaInsetsListener(final WebView webView) {
        final View root = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            float density = getResources().getDisplayMetrics().density;
            if (density <= 0f) density = 1f;
            safeTopDp = bars.top / density;
            safeBottomDp = bars.bottom / density;
            safeLeftDp = bars.left / density;
            safeRightDp = bars.right / density;
            applySafeAreaInsetsToWebView(webView);
            return windowInsets;
        });
        ViewCompat.requestApplyInsets(root);
    }

    private void applySafeAreaInsetsToWebView(final WebView webView) {
        if (webView == null) return;
        final String js = String.format(
            Locale.US,
            "(function(){var s=document.documentElement&&document.documentElement.style;if(!s)return;" +
                "s.setProperty('--safe-area-top','%.1fpx');" +
                "s.setProperty('--safe-area-bottom','%.1fpx');" +
                "s.setProperty('--safe-area-left','%.1fpx');" +
                "s.setProperty('--safe-area-right','%.1fpx');})();",
            safeTopDp,
            safeBottomDp,
            safeLeftDp,
            safeRightDp
        );
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    @SuppressWarnings("deprecation")
    private CapConfig buildConfigWithWebViewUserAgent() {
        CapConfig defaults = CapConfig.loadDefault(this);
        String userAgent = defaults.getOverriddenUserAgentString();
        if (userAgent == null || userAgent.isEmpty()) {
            userAgent = WebSettings.getDefaultUserAgent(this);
        }

        return new CapConfig.Builder(this)
            .setHTML5mode(defaults.isHTML5Mode())
            .setServerUrl(defaults.getServerUrl())
            .setErrorPath(defaults.getErrorPath())
            .setHostname(defaults.getHostname())
            .setStartPath(defaults.getStartPath())
            .setAndroidScheme(defaults.getAndroidScheme())
            .setAllowNavigation(defaults.getAllowNavigation())
            .setOverriddenUserAgentString(userAgent)
            .setAppendedUserAgentString(defaults.getAppendedUserAgentString())
            .setBackgroundColor(defaults.getBackgroundColor())
            .setAllowMixedContent(defaults.isMixedContentAllowed())
            .setCaptureInput(defaults.isInputCaptured())
            .setWebContentsDebuggingEnabled(defaults.isWebContentsDebuggingEnabled())
            .setLoggingEnabled(defaults.isLoggingEnabled())
            .setInitialFocus(defaults.isInitialFocus())
            .setUseLegacyBridge(defaults.isUsingLegacyBridge())
            .setZoomableWebView(defaults.isZoomableWebView())
            .setResolveServiceWorkerRequests(defaults.isResolveServiceWorkerRequests())
            .setPluginsConfiguration(defaults.getObject("plugins"))
            .create();
    }
}
