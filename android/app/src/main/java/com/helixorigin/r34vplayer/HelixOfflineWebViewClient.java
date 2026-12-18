package com.helixorigin.r34vplayer;

import android.content.Context;
import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Serves offline downloaded MP4 videos (with full HTTP Range / 206 Partial
 * Content seeking support) and posters over the app's own HTTPS origin
 * (`/__r34v_offline__/...`), strictly confined to `filesDir/r34v_downloads`.
 */
public class HelixOfflineWebViewClient extends BridgeWebViewClient {

    public static final String OFFLINE_PREFIX = "/__r34v_offline__/";
    private static final Pattern RANGE_PATTERN = Pattern.compile("^bytes=(\\d*)-(\\d*)$");

    private final Bridge capacitorBridge;
    private final File downloadsRoot;

    public HelixOfflineWebViewClient(Bridge bridge, Context context) {
        super(bridge);
        this.capacitorBridge = bridge;
        this.downloadsRoot = new File(context.getFilesDir(), "r34v_downloads");
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri uri = request != null ? request.getUrl() : null;
        if (uri != null && isOfflineSubresourceRequest(request, uri)) {
            return handleOfflineRequest(request, uri);
        }
        return super.shouldInterceptRequest(view, request);
    }

    private boolean isOfflineSubresourceRequest(WebResourceRequest request, Uri uri) {
        if (request.isForMainFrame()) {
            return false;
        }
        String path = uri.getPath();
        if (path == null || !path.startsWith(OFFLINE_PREFIX)) {
            return false;
        }
        String localUrl = capacitorBridge.getLocalUrl();
        if (localUrl == null || uri.getScheme() == null || uri.getHost() == null) {
            return false;
        }
        Uri appOrigin = Uri.parse(localUrl);
        return (
            uri.getScheme().equalsIgnoreCase(appOrigin.getScheme()) &&
            uri.getHost().equalsIgnoreCase(appOrigin.getHost()) &&
            effectivePort(uri) == effectivePort(appOrigin)
        );
    }

    private static int effectivePort(Uri uri) {
        int port = uri.getPort();
        if (port != -1) {
            return port;
        }
        return "https".equalsIgnoreCase(uri.getScheme()) ? 443 : 80;
    }

    private WebResourceResponse handleOfflineRequest(WebResourceRequest request, Uri uri) {
        String rel = uri.getPath().substring(OFFLINE_PREFIX.length());
        int split = rel.indexOf('/');
        if (split <= 0 || split == rel.length() - 1) {
            return errorResponse(400, "Bad Request");
        }
        String kind = rel.substring(0, split);
        String videoId = rel.substring(split + 1);
        if (!isDigitsOnly(videoId)) {
            return errorResponse(403, "Forbidden");
        }

        try {
            if ("poster".equals(kind)) {
                return servePoster(videoId);
            }
            if ("video".equals(kind)) {
                return serveVideoWithRange(request, videoId);
            }
            return errorResponse(404, "Not Found");
        } catch (IOException ex) {
            return errorResponse(500, "Internal Server Error");
        }
    }

    private WebResourceResponse servePoster(String videoId) throws IOException {
        File postersDir = new File(downloadsRoot, "posters");
        File poster = new File(postersDir, videoId + ".jpg");
        String canonicalRoot = postersDir.getCanonicalPath() + File.separator;
        if (!poster.getCanonicalPath().startsWith(canonicalRoot) || !poster.isFile()) {
            return errorResponse(404, "Not Found");
        }
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "private, max-age=3600");
        headers.put("Content-Length", String.valueOf(poster.length()));
        return new WebResourceResponse(
            "image/jpeg",
            null,
            200,
            "OK",
            headers,
            new FileInputStream(poster)
        );
    }

    private WebResourceResponse serveVideoWithRange(WebResourceRequest request, String videoId)
        throws IOException {
        File videosDir = new File(downloadsRoot, "videos");
        File videoFile = new File(videosDir, videoId + ".mp4");
        String canonicalRoot = videosDir.getCanonicalPath() + File.separator;
        if (!videoFile.getCanonicalPath().startsWith(canonicalRoot) || !videoFile.isFile()) {
            return errorResponse(404, "Not Found");
        }

        long totalLength = videoFile.length();
        if (totalLength <= 0L) {
            return errorResponse(404, "Not Found");
        }

        String rangeHeader = findHeaderIgnoreCase(request.getRequestHeaders(), "Range");
        if (rangeHeader != null && !rangeHeader.trim().isEmpty()) {
            Matcher matcher = RANGE_PATTERN.matcher(rangeHeader.trim());
            if (!matcher.matches()) {
                return rangeNotSatisfiable(totalLength);
            }
            String startStr = matcher.group(1);
            String endStr = matcher.group(2);
            long start;
            long end;
            try {
                if (startStr.isEmpty() && endStr.isEmpty()) {
                    return rangeNotSatisfiable(totalLength);
                } else if (startStr.isEmpty()) {
                    long suffix = Long.parseLong(endStr);
                    if (suffix <= 0L) {
                        return rangeNotSatisfiable(totalLength);
                    }
                    start = Math.max(0L, totalLength - suffix);
                    end = totalLength - 1L;
                } else {
                    start = Long.parseLong(startStr);
                    end = endStr.isEmpty()
                        ? totalLength - 1L
                        : Math.min(totalLength - 1L, Long.parseLong(endStr));
                }
            } catch (NumberFormatException ex) {
                return rangeNotSatisfiable(totalLength);
            }

            if (start < 0L || start > end || end >= totalLength) {
                return rangeNotSatisfiable(totalLength);
            }

            long length = end - start + 1L;
            RandomAccessFile raf = new RandomAccessFile(videoFile, "r");
            try {
                raf.seek(start);
            } catch (IOException ex) {
                raf.close();
                throw ex;
            }
            InputStream bounded = new BoundedRafInputStream(raf, length);
            Map<String, String> headers = new HashMap<>();
            headers.put("Accept-Ranges", "bytes");
            headers.put("Content-Range", "bytes " + start + "-" + end + "/" + totalLength);
            headers.put("Content-Length", String.valueOf(length));
            headers.put("Cache-Control", "private, max-age=3600");
            return new WebResourceResponse(
                "video/mp4",
                null,
                206,
                "Partial Content",
                headers,
                bounded
            );
        }

        Map<String, String> headers = new HashMap<>();
        headers.put("Accept-Ranges", "bytes");
        headers.put("Content-Length", String.valueOf(totalLength));
        headers.put("Cache-Control", "private, max-age=3600");
        return new WebResourceResponse(
            "video/mp4",
            null,
            200,
            "OK",
            headers,
            new FileInputStream(videoFile)
        );
    }

    private static WebResourceResponse rangeNotSatisfiable(long totalLength) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Range", "bytes */" + totalLength);
        return new WebResourceResponse(
            "text/plain",
            "utf-8",
            416,
            "Range Not Satisfiable",
            headers,
            new ByteArrayInputStream(new byte[0])
        );
    }

    private static WebResourceResponse errorResponse(int status, String reason) {
        return new WebResourceResponse(
            "text/plain",
            "utf-8",
            status,
            reason,
            new HashMap<>(),
            new ByteArrayInputStream(new byte[0])
        );
    }

    private static String findHeaderIgnoreCase(Map<String, String> headers, String target) {
        if (headers == null) return null;
        for (Map.Entry<String, String> entry : headers.entrySet()) {
            if (entry.getKey() != null && entry.getKey().equalsIgnoreCase(target)) {
                return entry.getValue();
            }
        }
        return null;
    }

    private static boolean isDigitsOnly(String value) {
        if (value == null || value.isEmpty()) return false;
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c < '0' || c > '9') return false;
        }
        return true;
    }

    private static final class BoundedRafInputStream extends InputStream {
        private final RandomAccessFile raf;
        private long remaining;
        private boolean closed = false;

        BoundedRafInputStream(RandomAccessFile raf, long length) {
            this.raf = raf;
            this.remaining = length;
        }

        @Override
        public int read() throws IOException {
            if (closed || remaining <= 0L) return -1;
            int b = raf.read();
            if (b != -1) remaining--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (closed || remaining <= 0L) return -1;
            int toRead = (int) Math.min(len, remaining);
            int n = raf.read(b, off, toRead);
            if (n > 0) remaining -= n;
            return n;
        }

        @Override
        public void close() throws IOException {
            if (!closed) {
                closed = true;
                raf.close();
            }
        }
    }
}
