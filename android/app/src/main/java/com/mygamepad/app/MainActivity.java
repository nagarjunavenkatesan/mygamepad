package com.mygamepad.app;

import android.annotation.SuppressLint;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;

public class MainActivity extends AppCompatActivity {
    private static final String PREFS = "my_game_pad_prefs";
    private static final String KEY_URL = "last_url";
    private static final String DEFAULT_URL = "http://127.0.0.1:37890/controller?transport=usb";

    private SharedPreferences prefs;
    private WebView webView;
    private LinearLayout setupView;
    private EditText urlInput;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#060f0d"));

        // Native setup launcher view (zero ads, clean Cyber Emerald theme)
        setupView = buildSetupView();
        root.addView(setupView, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.MATCH_PARENT
        ));

        // Fullscreen hardware-accelerated WebView for My Game Pad controller
        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#060f0d"));
        webView.setVisibility(View.GONE);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                Toast.makeText(MainActivity.this,
                        "Cannot reach PC Receiver: " + description, Toast.LENGTH_LONG).show();
                showSetup();
            }
        });
        root.addView(webView, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.MATCH_PARENT
        ));

        setContentView(root);
        enableImmersiveMode();

        // Support deep-link URL via mygamepad://connect?url=...
        Uri data = getIntent() != null ? getIntent().getData() : null;
        if (data != null && data.getQueryParameter("url") != null) {
            openControllerUrl(data.getQueryParameter("url"));
        } else {
            String saved = prefs.getString(KEY_URL, DEFAULT_URL);
            urlInput.setText(saved);
        }
    }

    private LinearLayout buildSetupView() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(64, 48, 64, 48);
        box.setBackgroundColor(Color.parseColor("#060f0d"));

        TextView title = new TextView(this);
        title.setText("MY GAME PAD");
        title.setTextSize(26);
        title.setTextColor(Color.parseColor("#34d399"));
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        TextView subtitle = new TextView(this);
        subtitle.setText("Ad-Free • Secure Wi-Fi / Bluetooth PAN / USB Controller");
        subtitle.setTextSize(13);
        subtitle.setTextColor(Color.parseColor("#8fb3a8"));
        subtitle.setGravity(Gravity.CENTER);
        subtitle.setPadding(0, 8, 0, 28);
        box.addView(subtitle);

        urlInput = new EditText(this);
        urlInput.setHint("http://192.168.1.X:37890/controller?transport=wifi");
        urlInput.setSingleLine(true);
        urlInput.setTextColor(Color.parseColor("#ecfdf5"));
        urlInput.setHintTextColor(Color.parseColor("#5c8276"));
        urlInput.setBackgroundColor(Color.parseColor("#0d221c"));
        urlInput.setPadding(28, 22, 28, 22);
        LinearLayout.LayoutParams inputParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        inputParams.setMargins(0, 0, 0, 20);
        box.addView(urlInput, inputParams);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setGravity(Gravity.CENTER);

        Button connectBtn = new Button(this);
        connectBtn.setText("Connect to PC");
        connectBtn.setTextColor(Color.parseColor("#05110e"));
        connectBtn.setBackgroundColor(Color.parseColor("#10b981"));
        connectBtn.setPadding(36, 18, 36, 18);
        connectBtn.setOnClickListener(v -> openControllerUrl(urlInput.getText().toString().trim()));
        btnRow.addView(connectBtn);

        View spacer = new View(this);
        btnRow.addView(spacer, new LinearLayout.LayoutParams(24, 1));

        Button usbBtn = new Button(this);
        usbBtn.setText("USB Quick Connect");
        usbBtn.setTextColor(Color.parseColor("#ecfdf5"));
        usbBtn.setBackgroundColor(Color.parseColor("#173a30"));
        usbBtn.setPadding(32, 18, 32, 18);
        usbBtn.setOnClickListener(v -> openControllerUrl(DEFAULT_URL));
        btnRow.addView(usbBtn);

        box.addView(btnRow);
        return box;
    }

    private void openControllerUrl(String url) {
        if (url == null || url.isEmpty() || !(url.startsWith("http://") || url.startsWith("https://"))) {
            Toast.makeText(this, "Enter a valid http:// or https:// URL from PC Dashboard", Toast.LENGTH_SHORT).show();
            return;
        }
        prefs.edit().putString(KEY_URL, url).apply();
        setupView.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        webView.loadUrl(url);
        enableImmersiveMode();
    }

    private void showSetup() {
        webView.setVisibility(View.GONE);
        setupView.setVisibility(View.VISIBLE);
    }

    private void enableImmersiveMode() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
        );
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enableImmersiveMode();
    }

    @Override
    public void onBackPressed() {
        if (webView.getVisibility() == View.VISIBLE) {
            showSetup();
        } else {
            super.onBackPressed();
        }
    }
}
