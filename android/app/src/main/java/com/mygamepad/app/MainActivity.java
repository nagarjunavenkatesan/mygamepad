package com.mygamepad.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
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
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

public class MainActivity extends Activity {
    private static final String PREFS = "my_game_pad_prefs";
    private static final String KEY_URL = "last_url";
    private static final String KEY_NAME = "last_name";
    private static final String USB_URL = "http://127.0.0.1:37890/controller?transport=usb";
    private static final int DISCOVERY_PORT = 37891;
    private static final String DISCOVERY_MAGIC = "MYGAMEPAD_DISCOVER";

    private SharedPreferences prefs;
    private WebView webView;
    private View setupView;
    private LinearLayout pcListBox;
    private LinearLayout manualBox;
    private TextView scanStatus;
    private EditText urlInput;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Map<String, DiscoveredPc> foundPcs = new LinkedHashMap<>();
    private volatile boolean scanning = false;
    private Thread scanThread;
    private WifiManager.MulticastLock multicastLock;

    private static class DiscoveredPc {
        final String name;
        final String ip;
        final int port;
        final String url;
        final boolean requirePin;

        DiscoveredPc(String name, String ip, int port, String url, boolean requirePin) {
            this.name = name;
            this.ip = ip;
            this.port = port;
            this.url = url;
            this.requirePin = requirePin;
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);

        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                multicastLock = wm.createMulticastLock("mygamepad_discovery");
                multicastLock.setReferenceCounted(false);
            }
        } catch (Exception ignored) {}

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#060f0d"));

        setupView = buildSetupView();
        root.addView(setupView, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.MATCH_PARENT
        ));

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
                        "Lost connection to PC. Tap a PC below to reconnect.", Toast.LENGTH_LONG).show();
                showSetup();
            }
        });
        root.addView(webView, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.MATCH_PARENT
        ));

        setContentView(root);
        enableImmersiveMode();

        Uri data = getIntent() != null ? getIntent().getData() : null;
        if (data != null && data.getQueryParameter("url") != null) {
            openControllerUrl(data.getQueryParameter("url"), "PC Link");
        } else {
            String saved = prefs.getString(KEY_URL, "");
            if (!saved.isEmpty()) urlInput.setText(saved);
            startDiscovery();
        }
    }

    private GradientDrawable roundedBox(String fillHex, String strokeHex, int radiusPx) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(Color.parseColor(fillHex));
        d.setCornerRadius(radiusPx);
        if (strokeHex != null) d.setStroke(2, Color.parseColor(strokeHex));
        return d;
    }

    private View buildSetupView() {
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.parseColor("#060f0d"));
        scroll.setFillViewport(true);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(64, 34, 64, 34);

        TextView title = new TextView(this);
        title.setText("MY GAME PAD");
        title.setTextSize(26);
        title.setTypeface(null, Typeface.BOLD);
        title.setTextColor(Color.parseColor("#34d399"));
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        scanStatus = new TextView(this);
        scanStatus.setText("Scanning Wi-Fi for your Windows PC…");
        scanStatus.setTextSize(13);
        scanStatus.setTextColor(Color.parseColor("#8fb3a8"));
        scanStatus.setGravity(Gravity.CENTER);
        scanStatus.setPadding(0, 6, 0, 18);
        box.addView(scanStatus);

        // Auto-discovered PC cards container
        pcListBox = new LinearLayout(this);
        pcListBox.setOrientation(LinearLayout.VERTICAL);
        pcListBox.setGravity(Gravity.CENTER_HORIZONTAL);
        LinearLayout.LayoutParams listParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        listParams.setMargins(0, 0, 0, 16);
        box.addView(pcListBox, listParams);

        // One-tap quick action row
        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setGravity(Gravity.CENTER);

        Button scanBtn = new Button(this);
        scanBtn.setText("Scan Again");
        scanBtn.setTextColor(Color.parseColor("#05110e"));
        scanBtn.setBackground(roundedBox("#10b981", null, 20));
        scanBtn.setPadding(34, 14, 34, 14);
        scanBtn.setOnClickListener(v -> startDiscovery());
        btnRow.addView(scanBtn);

        View sp1 = new View(this);
        btnRow.addView(sp1, new LinearLayout.LayoutParams(18, 1));

        Button usbBtn = new Button(this);
        usbBtn.setText("USB Connect");
        usbBtn.setTextColor(Color.parseColor("#ecfdf5"));
        usbBtn.setBackground(roundedBox("#112e26", "#34d399", 20));
        usbBtn.setPadding(30, 14, 30, 14);
        usbBtn.setOnClickListener(v -> openControllerUrl(USB_URL, "USB PC"));
        btnRow.addView(usbBtn);

        View sp2 = new View(this);
        btnRow.addView(sp2, new LinearLayout.LayoutParams(18, 1));

        Button manualToggle = new Button(this);
        manualToggle.setText("Manual / BT");
        manualToggle.setTextColor(Color.parseColor("#8fb3a8"));
        manualToggle.setBackground(roundedBox("#0c201b", "#2a5c4d", 20));
        manualToggle.setPadding(26, 14, 26, 14);
        manualToggle.setOnClickListener(v -> manualBox.setVisibility(
                manualBox.getVisibility() == View.VISIBLE ? View.GONE : View.VISIBLE
        ));
        btnRow.addView(manualToggle);

        box.addView(btnRow);

        // Collapsible manual URL / Bluetooth PAN input
        manualBox = new LinearLayout(this);
        manualBox.setOrientation(LinearLayout.HORIZONTAL);
        manualBox.setGravity(Gravity.CENTER);
        manualBox.setVisibility(View.GONE);
        LinearLayout.LayoutParams manualParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        manualParams.setMargins(0, 18, 0, 0);

        urlInput = new EditText(this);
        urlInput.setHint("http://192.168.1.X:37890/controller?transport=wifi");
        urlInput.setSingleLine(true);
        urlInput.setTextColor(Color.parseColor("#ecfdf5"));
        urlInput.setHintTextColor(Color.parseColor("#5c8276"));
        urlInput.setBackground(roundedBox("#0d221c", "#2a5c4d", 16));
        urlInput.setPadding(24, 16, 24, 16);
        LinearLayout.LayoutParams inputP = new LinearLayout.LayoutParams(
                0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        inputP.setMargins(0, 0, 14, 0);
        manualBox.addView(urlInput, inputP);

        Button goBtn = new Button(this);
        goBtn.setText("Connect");
        goBtn.setTextColor(Color.parseColor("#05110e"));
        goBtn.setBackground(roundedBox("#f59e0b", null, 16));
        goBtn.setPadding(28, 16, 28, 16);
        goBtn.setOnClickListener(v -> openControllerUrl(urlInput.getText().toString().trim(), "Manual PC"));
        manualBox.addView(goBtn);

        box.addView(manualBox, manualParams);

        // Render saved last PC card immediately if present
        renderPcList();
        scroll.addView(box);
        return scroll;
    }

    private void renderPcList() {
        pcListBox.removeAllViews();

        if (foundPcs.isEmpty()) {
            String lastUrl = prefs.getString(KEY_URL, "");
            String lastName = prefs.getString(KEY_NAME, "Last Connected PC");
            if (!lastUrl.isEmpty() && !lastUrl.equals(USB_URL)) {
                pcListBox.addView(buildPcCard(lastName + " (Last Used)", lastUrl, "Tap to reconnect"));
            }
            return;
        }

        for (DiscoveredPc pc : foundPcs.values()) {
            String sub = pc.ip + ":" + pc.port + (pc.requirePin ? " • PIN Protected" : " • Tap to play");
            pcListBox.addView(buildPcCard(pc.name, pc.url, sub));
        }
    }

    private View buildPcCard(String name, String url, String subtitle) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.HORIZONTAL);
        card.setGravity(Gravity.CENTER_VERTICAL);
        card.setBackground(roundedBox("#0d2821", "#34d399", 22));
        card.setPadding(34, 22, 34, 22);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMargins(0, 0, 0, 12);
        card.setLayoutParams(lp);

        LinearLayout info = new LinearLayout(this);
        info.setOrientation(LinearLayout.VERTICAL);
        info.setLayoutParams(new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        TextView nameTv = new TextView(this);
        nameTv.setText(name);
        nameTv.setTextSize(17);
        nameTv.setTypeface(null, Typeface.BOLD);
        nameTv.setTextColor(Color.parseColor("#ecfdf5"));
        info.addView(nameTv);

        TextView subTv = new TextView(this);
        subTv.setText(subtitle);
        subTv.setTextSize(12);
        subTv.setTextColor(Color.parseColor("#8fb3a8"));
        info.addView(subTv);

        card.addView(info);

        TextView badge = new TextView(this);
        badge.setText("CONNECT ▶");
        badge.setTextSize(12);
        badge.setTypeface(null, Typeface.BOLD);
        badge.setTextColor(Color.parseColor("#05110e"));
        badge.setBackground(roundedBox("#34d399", null, 18));
        badge.setPadding(24, 12, 24, 12);
        card.addView(badge);

        card.setOnClickListener(v -> openControllerUrl(url, name));
        return card;
    }

    private void startDiscovery() {
        stopDiscovery();
        scanning = true;
        foundPcs.clear();
        renderPcList();
        scanStatus.setText("Searching Wi-Fi for My Game Pad on Windows PC…");

        scanThread = new Thread(() -> {
            DatagramSocket socket = null;
            try {
                if (multicastLock != null && !multicastLock.isHeld()) multicastLock.acquire();
                socket = new DatagramSocket(null);
                socket.setReuseAddress(true);
                socket.setBroadcast(true);
                socket.setSoTimeout(700);
                socket.bind(new InetSocketAddress(DISCOVERY_PORT));

                byte[] probe = DISCOVERY_MAGIC.getBytes(StandardCharsets.UTF_8);
                long end = System.currentTimeMillis() + 15000;
                byte[] buf = new byte[1024];

                while (scanning && System.currentTimeMillis() < end) {
                    try {
                        DatagramPacket sendPkt = new DatagramPacket(
                                probe, probe.length, InetAddress.getByName("255.255.255.255"), DISCOVERY_PORT);
                        socket.send(sendPkt);
                    } catch (Exception ignored) {}

                    try {
                        DatagramPacket recv = new DatagramPacket(buf, buf.length);
                        socket.receive(recv);
                        String text = new String(recv.getData(), 0, recv.getLength(), StandardCharsets.UTF_8);
                        if (text.startsWith("{")) {
                            JSONObject json = new JSONObject(text);
                            if ("My Game Pad".equals(json.optString("app"))) {
                                String ip = json.optString("ip", recv.getAddress().getHostAddress());
                                int port = json.optInt("port", 37890);
                                String name = json.optString("name", "Windows PC");
                                String url = json.optString("url", "http://" + ip + ":" + port + "/controller?transport=wifi");
                                boolean reqPin = json.optBoolean("requirePin", false);
                                String key = ip + ":" + port;
                                mainHandler.post(() -> {
                                    foundPcs.put(key, new DiscoveredPc(name, ip, port, url, reqPin));
                                    scanStatus.setText("PC found! Tap CONNECT below to start playing.");
                                    renderPcList();
                                });
                            }
                        }
                    } catch (Exception ignored) {}
                }

                mainHandler.post(() -> {
                    if (foundPcs.isEmpty()) {
                        scanStatus.setText("No PC found yet. Open My Game Pad on Windows, same Wi-Fi, then tap Scan Again.");
                    }
                });
            } catch (Exception e) {
                mainHandler.post(() -> scanStatus.setText("Tap Scan Again, USB Connect, or Manual / BT."));
            } finally {
                if (socket != null) socket.close();
                if (multicastLock != null && multicastLock.isHeld()) {
                    try { multicastLock.release(); } catch (Exception ignored) {}
                }
                scanning = false;
            }
        });
        scanThread.start();
    }

    private void stopDiscovery() {
        scanning = false;
        if (scanThread != null) {
            scanThread.interrupt();
            scanThread = null;
        }
    }

    private void openControllerUrl(String url, String name) {
        if (url == null || url.isEmpty() || !(url.startsWith("http://") || url.startsWith("https://"))) {
            Toast.makeText(this, "Enter a valid http:// or https:// URL", Toast.LENGTH_SHORT).show();
            return;
        }
        stopDiscovery();
        prefs.edit().putString(KEY_URL, url).putString(KEY_NAME, name != null ? name : "Windows PC").apply();
        setupView.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        webView.loadUrl(url);
        enableImmersiveMode();
    }

    private void showSetup() {
        webView.setVisibility(View.GONE);
        setupView.setVisibility(View.VISIBLE);
        startDiscovery();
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
    protected void onDestroy() {
        stopDiscovery();
        super.onDestroy();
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
