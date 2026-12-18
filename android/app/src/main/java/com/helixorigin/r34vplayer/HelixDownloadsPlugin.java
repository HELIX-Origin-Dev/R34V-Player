package com.helixorigin.r34vplayer;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Native Android MP4 download manager with HTTP Range `.part` resume,
 * throttled progress broadcasts, poster capture, `tasks.json` persistence,
 * and offline metadata store under `filesDir/r34v_downloads`.
 */
@CapacitorPlugin(name = "HelixDownloads")
public class HelixDownloadsPlugin extends Plugin {

    private static final String OFFLINE_ORIGIN_PREFIX = "https://localhost/__r34v_offline__";
    private static final int MAX_CONCURRENCY = 4;
    private static final int CONNECT_TIMEOUT_MS = 20_000;
    private static final int READ_TIMEOUT_MS = 45_000;
    private static final long PROGRESS_THROTTLE_MS = 400L;

    private static final class TaskState {
        final String id;
        final int videoId;
        final String title;
        final String qualityLabel;
        final String url;
        final String pageUrl;
        final String thumbUrl;
        final String fileName;
        final String destPath;
        final long durationSec;
        final String durationText;
        final List<String> tags;
        final List<String> categories;
        final List<String> models;
        final long createdAt;

        volatile String status;
        volatile long receivedBytes;
        volatile long totalBytes;
        volatile long speedBps;
        volatile long etaSeconds;
        volatile String error;

        final AtomicBoolean stopRequested = new AtomicBoolean(false);
        volatile String pendingStopStatus = "paused";

        TaskState(
            String id,
            int videoId,
            String title,
            String qualityLabel,
            String url,
            String pageUrl,
            String thumbUrl,
            String fileName,
            String destPath,
            long durationSec,
            String durationText,
            List<String> tags,
            List<String> categories,
            List<String> models,
            long createdAt,
            String status,
            long receivedBytes,
            long totalBytes,
            String error
        ) {
            this.id = id;
            this.videoId = videoId;
            this.title = title;
            this.qualityLabel = qualityLabel;
            this.url = url;
            this.pageUrl = pageUrl;
            this.thumbUrl = thumbUrl;
            this.fileName = fileName;
            this.destPath = destPath;
            this.durationSec = durationSec;
            this.durationText = durationText;
            this.tags = tags;
            this.categories = categories;
            this.models = models;
            this.createdAt = createdAt;
            this.status = status;
            this.receivedBytes = receivedBytes;
            this.totalBytes = totalBytes;
            this.speedBps = 0L;
            this.etaSeconds = 0L;
            this.error = error;
        }

        JSObject toTaskJson() {
            JSObject obj = new JSObject();
            obj.put("id", id);
            obj.put("videoId", videoId);
            obj.put("title", title);
            obj.put("qualityLabel", qualityLabel);
            obj.put("url", url);
            obj.put("pageUrl", pageUrl);
            obj.put("thumbUrl", thumbUrl);
            obj.put("fileName", fileName);
            obj.put("destPath", destPath);
            obj.put("status", status);
            obj.put("receivedBytes", receivedBytes);
            obj.put("totalBytes", totalBytes);
            obj.put("speedBps", speedBps);
            obj.put("etaSeconds", etaSeconds);
            if (error != null) {
                obj.put("error", error);
            }
            obj.put("createdAt", createdAt);
            return obj;
        }

        JSONObject toPersistJson() throws Exception {
            JSONObject obj = new JSONObject();
            obj.put("id", id);
            obj.put("videoId", videoId);
            obj.put("title", title);
            obj.put("qualityLabel", qualityLabel);
            obj.put("url", url);
            obj.put("pageUrl", pageUrl);
            obj.put("thumbUrl", thumbUrl);
            obj.put("fileName", fileName);
            obj.put("destPath", destPath);
            obj.put("durationSec", durationSec);
            obj.put("durationText", durationText);
            obj.put("tags", new JSONArray(tags));
            obj.put("categories", new JSONArray(categories));
            obj.put("models", new JSONArray(models));
            obj.put("createdAt", createdAt);
            obj.put("status", status);
            obj.put("receivedBytes", receivedBytes);
            obj.put("totalBytes", totalBytes);
            if (error != null) {
                obj.put("error", error);
            }
            return obj;
        }
    }

    private final CopyOnWriteArrayList<TaskState> tasks = new CopyOnWriteArrayList<>();
    private final Map<String, TaskState> byId = new ConcurrentHashMap<>();
    private final Set<String> runningIds = ConcurrentHashMap.newKeySet();
    private final ExecutorService executor = Executors.newFixedThreadPool(MAX_CONCURRENCY);
    private final Object stateLock = new Object();
    private volatile int configuredConcurrency = 2;
    private volatile long lastProgressBroadcastMs = 0L;
    private volatile boolean initialized = false;

    private File getDownloadsRoot() {
        File dir = new File(getContext().getFilesDir(), "r34v_downloads");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    private void ensureLoaded() {
        if (initialized) return;
        synchronized (stateLock) {
            if (initialized) return;
            File root = getDownloadsRoot();
            File tasksFile = new File(root, "tasks.json");
            if (tasksFile.isFile()) {
                try {
                    JSONArray arr = new JSONArray(readTextFile(tasksFile));
                    for (int i = 0; i < arr.length(); i++) {
                        JSONObject raw = arr.optJSONObject(i);
                        if (raw == null) continue;
                        int videoId = raw.optInt("videoId", 0);
                        String id = raw.optString("id", "");
                        if (videoId <= 0 || id.isEmpty()) continue;
                        String st = raw.optString("status", "paused");
                        if ("downloading".equals(st)) {
                            st = "paused";
                        }
                        File partFile = new File(raw.optString("destPath", "") + ".part");
                        long received = raw.optLong("receivedBytes", 0L);
                        if ("paused".equals(st) && partFile.isFile()) {
                            received = partFile.length();
                        }
                        TaskState task = new TaskState(
                            id,
                            videoId,
                            raw.optString("title", "Video #" + videoId),
                            raw.optString("qualityLabel", ""),
                            raw.optString("url", ""),
                            raw.optString("pageUrl", ""),
                            raw.optString("thumbUrl", ""),
                            raw.optString("fileName", videoId + ".mp4"),
                            raw.optString("destPath", new File(new File(root, "videos"), videoId + ".mp4").getAbsolutePath()),
                            raw.optLong("durationSec", 0L),
                            raw.optString("durationText", ""),
                            readStringList(raw.optJSONArray("tags")),
                            readStringList(raw.optJSONArray("categories")),
                            readStringList(raw.optJSONArray("models")),
                            raw.optLong("createdAt", System.currentTimeMillis()),
                            st,
                            received,
                            raw.optLong("totalBytes", 0L),
                            raw.has("error") ? raw.optString("error", null) : null
                        );
                        tasks.add(task);
                        byId.put(id, task);
                    }
                } catch (Exception ignored) {
                    // Start clean if tasks store is unreadable
                }
            }
            initialized = true;
        }
    }

    private void persistTasks() {
        synchronized (stateLock) {
            File root = getDownloadsRoot();
            JSONArray arr = new JSONArray();
            for (TaskState task : tasks) {
                try {
                    arr.put(task.toPersistJson());
                } catch (Exception ignored) {
                    // Skip unserializable item
                }
            }
            File tmp = new File(root, "tasks.json.tmp");
            File target = new File(root, "tasks.json");
            try {
                writeBytes(tmp, arr.toString().getBytes(StandardCharsets.UTF_8));
                if (target.exists()) target.delete();
                tmp.renameTo(target);
            } catch (IOException ignored) {
                tmp.delete();
            }
        }
    }

    private JSArray tasksArrayJson() {
        JSArray arr = new JSArray();
        for (TaskState task : tasks) {
            arr.put(task.toTaskJson());
        }
        return arr;
    }

    private void broadcastTasks(boolean force) {
        long now = System.currentTimeMillis();
        if (!force && (now - lastProgressBroadcastMs) < PROGRESS_THROTTLE_MS) {
            return;
        }
        lastProgressBroadcastMs = now;
        JSObject payload = new JSObject();
        payload.put("tasks", tasksArrayJson());
        notifyListeners("downloadProgress", payload);
    }

    @PluginMethod
    public void start(PluginCall call) {
        ensureLoaded();
        int videoId = call.getInt("videoId", 0);
        String url = call.getString("url", "");
        if (videoId <= 0 || url == null || !url.startsWith("https://")) {
            call.reject("Valid videoId and HTTPS stream URL are required");
            return;
        }

        int maxConcurrent = call.getInt("maxConcurrentDownloads", 2);
        this.configuredConcurrency = Math.max(1, Math.min(MAX_CONCURRENCY, maxConcurrent));

        File root = getDownloadsRoot();
        File videosDir = new File(root, "videos");
        videosDir.mkdirs();
        String fileName = videoId + ".mp4";
        File destFile = new File(videosDir, fileName);

        String title = call.getString("title", "Video #" + videoId);
        String qualityLabel = call.getString("qualityLabel", "");
        String pageUrl = call.getString("pageUrl", "");
        String thumbUrl = call.getString("thumbUrl", "");
        long durationSec = call.getInt("durationSec", 0);
        String durationText = call.getString("durationText", "");
        List<String> tags = readJsStringList(call.getArray("tags"));
        List<String> categories = readJsStringList(call.getArray("categories"));
        List<String> models = readJsStringList(call.getArray("models"));

        String taskId = "dl-" + videoId + "-" + UUID.randomUUID().toString().substring(0, 8);
        TaskState task = new TaskState(
            taskId,
            videoId,
            title,
            qualityLabel,
            url,
            pageUrl,
            thumbUrl,
            fileName,
            destFile.getAbsolutePath(),
            durationSec,
            durationText,
            tags,
            categories,
            models,
            System.currentTimeMillis(),
            "queued",
            0L,
            0L,
            null
        );

        tasks.add(0, task);
        byId.put(taskId, task);
        persistTasks();
        broadcastTasks(true);
        pumpQueue();

        JSObject res = new JSObject();
        res.put("task", task.toTaskJson());
        call.resolve(res);
    }

    private void pumpQueue() {
        List<TaskState> toRun = new ArrayList<>();
        synchronized (stateLock) {
            for (TaskState task : tasks) {
                if (runningIds.size() >= configuredConcurrency) break;
                if ("queued".equals(task.status) && runningIds.add(task.id)) {
                    task.stopRequested.set(false);
                    task.status = "downloading";
                    task.error = null;
                    toRun.add(task);
                }
            }
        }
        if (!toRun.isEmpty()) {
            persistTasks();
            broadcastTasks(true);
            for (TaskState task : toRun) {
                executor.execute(() -> runTask(task));
            }
        }
    }

    private void runTask(TaskState task) {
        try {
            executeTask(task);
        } finally {
            runningIds.remove(task.id);
            persistTasks();
            broadcastTasks(true);
            pumpQueue();
        }
    }

    private void executeTask(TaskState task) {
        File root = getDownloadsRoot();
        File videosDir = new File(root, "videos");
        File postersDir = new File(root, "posters");
        File metaDir = new File(root, "meta");
        videosDir.mkdirs();
        postersDir.mkdirs();
        metaDir.mkdirs();

        File destFile = new File(videosDir, task.videoId + ".mp4");
        File partFile = new File(videosDir, task.videoId + ".mp4.part");

        long existingBytes = partFile.isFile() ? partFile.length() : 0L;
        task.receivedBytes = existingBytes;

        HttpURLConnection conn = null;
        try {
            String userAgent = HelixSafeBrowserPlugin.getWebViewUserAgent(getContext());
            String cookieHeader = HelixSafeBrowserPlugin.getCookieHeader();

            URL url = new URL(task.url);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("User-Agent", userAgent);
            conn.setRequestProperty("Referer", HelixSafeBrowserPlugin.SITE_ORIGIN);
            if (!cookieHeader.isEmpty()) {
                conn.setRequestProperty("Cookie", cookieHeader);
            }
            if (existingBytes > 0L) {
                conn.setRequestProperty("Range", "bytes=" + existingBytes + "-");
            }

            int statusCode = conn.getResponseCode();
            boolean append = false;
            if (statusCode == 206 && existingBytes > 0L) {
                append = true;
            } else if (statusCode >= 200 && statusCode < 300) {
                append = false;
                existingBytes = 0L;
                task.receivedBytes = 0L;
            } else {
                throw new IOException("HTTP " + statusCode);
            }

            long contentLength = conn.getContentLengthLong();
            if (contentLength > 0L) {
                task.totalBytes = append ? existingBytes + contentLength : contentLength;
            }

            long startedAt = System.currentTimeMillis();
            long sessionBytes = 0L;

            try (InputStream in = new BufferedInputStream(conn.getInputStream());
                 FileOutputStream out = new FileOutputStream(partFile, append)) {
                byte[] buf = new byte[32_768];
                int n;
                while ((n = in.read(buf)) != -1) {
                    if (task.stopRequested.get()) {
                        break;
                    }
                    out.write(buf, 0, n);
                    sessionBytes += n;
                    task.receivedBytes += n;

                    long elapsedMs = Math.max(100L, System.currentTimeMillis() - startedAt);
                    long speed = (sessionBytes * 1000L) / elapsedMs;
                    task.speedBps = speed;
                    if (task.totalBytes > task.receivedBytes && speed > 0L) {
                        task.etaSeconds = (task.totalBytes - task.receivedBytes) / speed;
                    } else {
                        task.etaSeconds = 0L;
                    }
                    broadcastTasks(false);
                }
                out.getFD().sync();
            }

            if (task.stopRequested.get()) {
                task.speedBps = 0L;
                task.etaSeconds = 0L;
                if ("cancelled".equals(task.pendingStopStatus)) {
                    partFile.delete();
                    task.receivedBytes = 0L;
                    task.status = "cancelled";
                } else {
                    task.status = "paused";
                }
                return;
            }

            if (destFile.exists() && !destFile.delete()) {
                throw new IOException("Could not overwrite target video file");
            }
            if (!partFile.renameTo(destFile)) {
                throw new IOException("Could not finalize MP4 file");
            }

            if (task.totalBytes <= 0L) {
                task.totalBytes = destFile.length();
            }
            task.receivedBytes = destFile.length();
            task.speedBps = 0L;
            task.etaSeconds = 0L;

            // Poster image fetch is best-effort.
            if (task.thumbUrl != null && task.thumbUrl.startsWith("https://")) {
                downloadPosterBestEffort(task.thumbUrl, new File(postersDir, task.videoId + ".jpg"), userAgent, cookieHeader);
            }

            writeOfflineMetadata(metaDir, task, destFile);
            task.status = "completed";
        } catch (Exception ex) {
            task.speedBps = 0L;
            task.etaSeconds = 0L;
            if (task.stopRequested.get()) {
                if ("cancelled".equals(task.pendingStopStatus)) {
                    partFile.delete();
                    task.status = "cancelled";
                } else {
                    task.status = "paused";
                }
            } else {
                task.status = "failed";
                task.error = ex.getMessage() != null ? ex.getMessage() : "Download failed";
            }
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private static void downloadPosterBestEffort(
        String rawUrl,
        File posterFile,
        String userAgent,
        String cookieHeader
    ) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(rawUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(10_000);
            conn.setReadTimeout(15_000);
            conn.setRequestProperty("User-Agent", userAgent);
            conn.setRequestProperty("Referer", HelixSafeBrowserPlugin.SITE_ORIGIN);
            if (!cookieHeader.isEmpty()) {
                conn.setRequestProperty("Cookie", cookieHeader);
            }
            if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(posterFile)) {
                    byte[] buf = new byte[16_384];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                    }
                }
            }
        } catch (Exception ignored) {
            posterFile.delete();
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private static void writeOfflineMetadata(File metaDir, TaskState task, File destFile)
        throws IOException {
        JSONObject meta = new JSONObject();
        try {
            meta.put("videoId", task.videoId);
            meta.put("title", task.title);
            meta.put("pageUrl", task.pageUrl);
            meta.put("filePath", destFile.getAbsolutePath());
            meta.put("qualityLabel", task.qualityLabel);
            meta.put("fileSizeBytes", destFile.length());
            meta.put("durationSec", task.durationSec);
            meta.put("durationText", task.durationText);
            meta.put("tags", new JSONArray(task.tags));
            meta.put("categories", new JSONArray(task.categories));
            meta.put("models", new JSONArray(task.models));
            meta.put("downloadedAt", System.currentTimeMillis());
        } catch (Exception ex) {
            throw new IOException("Failed to serialize video metadata", ex);
        }
        writeBytes(
            new File(metaDir, task.videoId + ".json"),
            meta.toString().getBytes(StandardCharsets.UTF_8)
        );
    }

    @PluginMethod
    public void pause(PluginCall call) {
        ensureLoaded();
        TaskState task = byId.get(call.getString("taskId", ""));
        if (task != null) {
            if ("queued".equals(task.status)) {
                task.status = "paused";
                persistTasks();
                broadcastTasks(true);
            } else if ("downloading".equals(task.status)) {
                task.pendingStopStatus = "paused";
                task.stopRequested.set(true);
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        ensureLoaded();
        TaskState task = byId.get(call.getString("taskId", ""));
        if (task != null) {
            if ("queued".equals(task.status) || "paused".equals(task.status)) {
                new File(task.destPath + ".part").delete();
                task.status = "cancelled";
                task.receivedBytes = 0L;
                task.speedBps = 0L;
                task.etaSeconds = 0L;
                persistTasks();
                broadcastTasks(true);
            } else if ("downloading".equals(task.status)) {
                task.pendingStopStatus = "cancelled";
                task.stopRequested.set(true);
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void resume(PluginCall call) {
        ensureLoaded();
        TaskState task = byId.get(call.getString("taskId", ""));
        if (task != null && "paused".equals(task.status)) {
            task.status = "queued";
            task.error = null;
            persistTasks();
            broadcastTasks(true);
            pumpQueue();
        }
        call.resolve();
    }

    @PluginMethod
    public void retry(PluginCall call) {
        ensureLoaded();
        TaskState task = byId.get(call.getString("taskId", ""));
        if (task != null && ("failed".equals(task.status) || "cancelled".equals(task.status))) {
            task.status = "queued";
            task.error = null;
            persistTasks();
            broadcastTasks(true);
            pumpQueue();
        }
        call.resolve();
    }

    @PluginMethod
    public void remove(PluginCall call) {
        ensureLoaded();
        String id = call.getString("taskId", "");
        TaskState task = byId.remove(id);
        if (task != null) {
            task.pendingStopStatus = "cancelled";
            task.stopRequested.set(true);
            tasks.remove(task);
            if (!"completed".equals(task.status)) {
                new File(task.destPath + ".part").delete();
            }
            persistTasks();
            broadcastTasks(true);
        }
        call.resolve();
    }

    @PluginMethod
    public void clearFinished(PluginCall call) {
        ensureLoaded();
        tasks.removeIf(task -> {
            String st = task.status;
            boolean done = "completed".equals(st) || "failed".equals(st) || "cancelled".equals(st);
            if (done) {
                byId.remove(task.id);
            }
            return done;
        });
        persistTasks();
        broadcastTasks(true);
        call.resolve();
    }

    @PluginMethod
    public void list(PluginCall call) {
        ensureLoaded();
        JSObject res = new JSObject();
        res.put("tasks", tasksArrayJson());
        call.resolve(res);
    }

    @PluginMethod
    public void openFolder(PluginCall call) {
        ensureLoaded();
        TaskState task = byId.get(call.getString("taskId", ""));
        if (task != null) {
            File file = new File(task.destPath);
            if (file.isFile()) {
                Activity activity = getActivity();
                if (activity != null) {
                    Uri shareUri = FileProvider.getUriForFile(
                        activity,
                        activity.getPackageName() + ".fileprovider",
                        file
                    );
                    Intent intent = new Intent(Intent.ACTION_SEND);
                    intent.setType("video/mp4");
                    intent.putExtra(Intent.EXTRA_STREAM, shareUri);
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    Intent chooser = Intent.createChooser(intent, task.title);
                    activity.runOnUiThread(() -> {
                        try {
                            activity.startActivity(chooser);
                        } catch (Exception ignored) {
                            // No share handler available
                        }
                    });
                }
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void getOfflineLibrary(PluginCall call) {
        JSObject res = new JSObject();
        res.put("offline", scanOfflineItems());
        call.resolve(res);
    }

    @PluginMethod
    public void deleteOffline(PluginCall call) {
        int videoId = call.getInt("videoId", 0);
        if (videoId > 0) {
            File root = getDownloadsRoot();
            new File(new File(root, "videos"), videoId + ".mp4").delete();
            new File(new File(root, "videos"), videoId + ".mp4.part").delete();
            new File(new File(root, "posters"), videoId + ".jpg").delete();
            new File(new File(root, "meta"), videoId + ".json").delete();
        }
        JSObject res = new JSObject();
        res.put("offline", scanOfflineItems());
        call.resolve(res);
    }

    private JSArray scanOfflineItems() {
        List<JSObject> records = new ArrayList<>();
        File root = getDownloadsRoot();
        File metaDir = new File(root, "meta");
        File videosDir = new File(root, "videos");
        File postersDir = new File(root, "posters");
        File[] files = metaDir.listFiles((dir, name) -> name.endsWith(".json"));
        if (files != null) {
            for (File metaFile : files) {
                try {
                    JSONObject raw = new JSONObject(readTextFile(metaFile));
                    int videoId = raw.optInt("videoId", 0);
                    if (videoId <= 0) continue;
                    File videoFile = new File(videosDir, videoId + ".mp4");
                    if (!videoFile.isFile()) continue;

                    File posterFile = new File(postersDir, videoId + ".jpg");
                    JSObject item = new JSObject();
                    item.put("videoId", videoId);
                    item.put("title", raw.optString("title", "Video #" + videoId));
                    item.put("pageUrl", raw.optString("pageUrl", ""));
                    item.put("filePath", videoFile.getAbsolutePath());
                    item.put("mediaUrl", OFFLINE_ORIGIN_PREFIX + "/video/" + videoId);
                    if (posterFile.isFile()) {
                        item.put("posterPath", posterFile.getAbsolutePath());
                        item.put("posterUrl", OFFLINE_ORIGIN_PREFIX + "/poster/" + videoId);
                    } else {
                        item.put("posterUrl", "");
                    }
                    item.put("qualityLabel", raw.optString("qualityLabel", ""));
                    item.put("fileSizeBytes", raw.optLong("fileSizeBytes", videoFile.length()));
                    item.put("durationSec", raw.optLong("durationSec", 0L));
                    item.put("durationText", raw.optString("durationText", ""));
                    item.put("tags", copyJsonArray(raw.optJSONArray("tags")));
                    item.put("categories", copyJsonArray(raw.optJSONArray("categories")));
                    item.put("models", copyJsonArray(raw.optJSONArray("models")));
                    item.put("downloadedAt", raw.optLong("downloadedAt", metaFile.lastModified()));
                    records.add(item);
                } catch (Exception ignored) {
                    // Skip corrupted metadata file
                }
            }
        }
        Collections.sort(
            records,
            (a, b) -> Long.compare(b.optLong("downloadedAt", 0L), a.optLong("downloadedAt", 0L))
        );
        JSArray out = new JSArray();
        for (JSObject rec : records) {
            out.put(rec);
        }
        return out;
    }

    private static JSArray copyJsonArray(JSONArray src) {
        JSArray out = new JSArray();
        if (src == null) return out;
        for (int i = 0; i < src.length(); i++) {
            out.put(src.optString(i, ""));
        }
        return out;
    }

    private static List<String> readStringList(JSONArray arr) {
        List<String> list = new ArrayList<>();
        if (arr == null) return list;
        for (int i = 0; i < arr.length(); i++) {
            String s = arr.optString(i, "").trim();
            if (!s.isEmpty()) list.add(s);
        }
        return list;
    }

    private static List<String> readJsStringList(JSArray arr) {
        List<String> list = new ArrayList<>();
        if (arr == null) return list;
        for (int i = 0; i < arr.length(); i++) {
            String s = arr.optString(i, "").trim();
            if (!s.isEmpty()) list.add(s);
        }
        return list;
    }

    private static void writeBytes(File file, byte[] bytes) throws IOException {
        File parent = file.getParentFile();
        if (parent != null && !parent.exists()) {
            parent.mkdirs();
        }
        try (FileOutputStream fos = new FileOutputStream(file)) {
            fos.write(bytes);
        }
    }

    private static String readTextFile(File file) throws IOException {
        try (FileInputStream fis = new FileInputStream(file);
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = fis.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }
}
