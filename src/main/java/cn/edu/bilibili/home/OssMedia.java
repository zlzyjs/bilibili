package cn.edu.bilibili.home;

import com.aliyun.oss.OSS;
import com.aliyun.oss.OSSException;
import com.aliyun.oss.ClientException;
import com.aliyun.oss.model.ObjectMetadata;
import com.aliyun.oss.model.PutObjectRequest;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import com.aliyun.oss.OSSClientBuilder;
import com.aliyun.oss.ClientBuilderConfiguration;
import com.aliyun.oss.common.auth.DefaultCredentialProvider;
import com.aliyun.oss.common.comm.SignVersion;
import jakarta.annotation.PreDestroy;
import java.net.URI;
import java.time.Instant;
import java.util.Date;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE;
import static org.springframework.http.HttpStatus.NOT_FOUND;

@Component
class OssMedia {
    private static final long IMAGE_CACHE_MILLIS = 30 * 60 * 1000L;
    private static final int IMAGE_MAX_BYTES = 6 * 1024 * 1024;
    private static final long IMAGE_CACHE_MAX_BYTES = 64L * 1024 * 1024;
    private final OSS client;
    private final String bucket;
    private final java.util.Map<String, CachedImage> imageCache = new java.util.LinkedHashMap<>(64, 0.75f, true);
    private long imageCacheBytes;

    record CachedImage(byte[] bytes, String contentType, String etag, long expiresAt) {}

    OssMedia(@Value("${app.oss.endpoint:}") String endpoint,
             @Value("${app.oss.bucket:bilibili-media}") String bucket,
             @Value("${app.oss.access-key-id:}") String key,
             @Value("${app.oss.access-key-secret:}") String secret) {
        this.bucket = bucket;
        if (endpoint.isBlank() || key.isBlank() || secret.isBlank()) {
            client = null;
        } else {
            String host = URI.create(endpoint).getHost();
            if (host == null || !host.matches("oss-[a-z0-9-]+\\.aliyuncs\\.com")) {
                throw new IllegalArgumentException("OSS endpoint must be an HTTPS regional endpoint");
            }
            String region = host.substring(4, host.indexOf(".aliyuncs.com")).replace("-internal", "");
            var config = new ClientBuilderConfiguration();
            config.setSignatureVersion(SignVersion.V4);
            client = OSSClientBuilder.create().endpoint("https://" + host).region(region)
                    .credentialsProvider(new DefaultCredentialProvider(key, secret))
                    .clientConfiguration(config).build();
        }
    }

    URI location(String path, String directory) {
        if (path == null || !path.startsWith("oss://")) return null;
        String object = objectKey(path, directory);
        requireClient();
        return URI.create(client.generatePresignedUrl(bucket, object,
                Date.from(Instant.now().plusSeconds(3600))).toString());
    }

    CachedImage cachedImage(String path, String directory) {
        String object = objectKey(path, directory);
        String process = imageProcess(directory, object);
        String cacheKey = process.isEmpty() ? object : object + "|" + process;
        long now = System.currentTimeMillis();
        synchronized (imageCache) {
            CachedImage hit = imageCache.get(cacheKey);
            if (hit != null) {
                if (hit.expiresAt() > now) return hit;
                imageCache.remove(cacheKey);
                imageCacheBytes -= hit.bytes().length;
            }
        }
        requireClient();
        try {
            return downloadImage(object, process, cacheKey, now);
        } catch (OSSException ex) {
            if ("NoSuchKey".equals(ex.getErrorCode())) throw new ResponseStatusException(NOT_FOUND, "图片不存在");
            if (!process.isEmpty()) {
                try {
                    return downloadImage(object, "", object, now);
                } catch (OSSException retry) {
                    if ("NoSuchKey".equals(retry.getErrorCode())) throw new ResponseStatusException(NOT_FOUND, "图片不存在");
                    throw new ResponseStatusException(SERVICE_UNAVAILABLE, "OSS 暂时无法读取图片", retry);
                } catch (IOException | ClientException retry) {
                    throw new ResponseStatusException(SERVICE_UNAVAILABLE, "OSS 暂时无法读取图片", retry);
                }
            }
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "OSS 暂时无法读取图片", ex);
        } catch (IOException | ClientException ex) {
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "OSS 暂时无法读取图片", ex);
        }
    }

    private CachedImage downloadImage(String object, String process, String cacheKey, long now) throws IOException {
        var request = new com.aliyun.oss.model.GetObjectRequest(bucket, object);
        if (!process.isEmpty()) request.setProcess(process);
        try (var stored = client.getObject(request)) {
            byte[] bytes = stored.getObjectContent().readNBytes(IMAGE_MAX_BYTES + 1);
            if (bytes.length == 0 || bytes.length > IMAGE_MAX_BYTES) return null;
            String contentType = stored.getObjectMetadata().getContentType();
            if (contentType == null || !contentType.startsWith("image/")) contentType = guessImageType(object);
            String rawEtag = stored.getObjectMetadata().getETag();
            String etag = rawEtag != null && !rawEtag.isBlank()
                    ? (rawEtag.startsWith("\"") ? rawEtag : "\"" + rawEtag + "\"")
                    : "\"" + Integer.toHexString(java.util.Arrays.hashCode(bytes)) + "\"";
            CachedImage image = new CachedImage(bytes, contentType, etag, now + IMAGE_CACHE_MILLIS);
            synchronized (imageCache) {
                CachedImage previous = imageCache.put(cacheKey, image);
                if (previous != null) imageCacheBytes -= previous.bytes().length;
                imageCacheBytes += bytes.length;
                var iterator = imageCache.entrySet().iterator();
                while (imageCacheBytes > IMAGE_CACHE_MAX_BYTES && iterator.hasNext()) {
                    var entry = iterator.next();
                    if (entry.getKey().equals(cacheKey)) continue;
                    imageCacheBytes -= entry.getValue().bytes().length;
                    iterator.remove();
                }
            }
            return image;
        }
    }

    private static String imageProcess(String directory, String object) {
        String lower = object.toLowerCase(java.util.Locale.ROOT);
        if (lower.endsWith(".gif") || lower.endsWith(".svg")) return "";
        if ("avatars/".equals(directory)) return "image/resize,m_lfit,w_160/format,webp/quality,q_80";
        return "image/resize,m_lfit,w_720/format,webp/quality,q_80";
    }

    private static String guessImageType(String object) {
        String lower = object.toLowerCase(java.util.Locale.ROOT);
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".gif")) return "image/gif";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        return "image/jpeg";
    }

    private String objectKey(String path, String directory) {
        String prefix = "oss://" + bucket + "/";
        if (!path.startsWith(prefix)) throw new ResponseStatusException(NOT_FOUND, "OSS 媒体路径无效");
        String object = path.substring(prefix.length());
        if (!((object.startsWith(directory) && object.length() > directory.length()) ||
                  (object.startsWith("media/" + directory) && object.length() > 6 + directory.length()))) {
            throw new ResponseStatusException(NOT_FOUND, "OSS 媒体路径无效");
        }
        return object;
    }

    String putAvatar(String uid, byte[] png) {
        return putImage("media/avatars/uploads/" + uid + "/", "image/png", png);
    }

    void streamVideo(String path, jakarta.servlet.http.HttpServletRequest request,
                     jakarta.servlet.http.HttpServletResponse response) throws IOException {
        String object = objectKey(path, "videos/");
        requireClient();
        try {
            long length = client.getObjectMetadata(bucket, object).getContentLength();
            long start = 0, end = length - 1;
            String range = request.getHeader("Range");
            if (range != null) {
                try {
                    var ranges = org.springframework.http.HttpRange.parseRanges(range);
                    if (ranges.size() != 1) throw new IllegalArgumentException();
                    start = ranges.get(0).getRangeStart(length);
                    end = ranges.get(0).getRangeEnd(length);
                    if (start > end || start >= length) throw new IllegalArgumentException();
                } catch (IllegalArgumentException ex) {
                    response.setStatus(416);
                    response.setHeader("Content-Range", "bytes */" + length);
                    return;
                }
                response.setStatus(206);
                response.setHeader("Content-Range", "bytes " + start + "-" + end + "/" + length);
            }
            response.setContentType("video/mp4");
            response.setHeader("Cache-Control", "no-store");
            response.setHeader("Accept-Ranges", "bytes");
            response.setContentLengthLong(end - start + 1);
            var get = new com.aliyun.oss.model.GetObjectRequest(bucket, object);
            get.setRange(start, end);
            try (var stored = client.getObject(get)) {
                stored.getObjectContent().transferTo(response.getOutputStream());
            }
        } catch (OSSException | ClientException ex) {
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "OSS 暂时无法读取视频", ex);
        }
    }

    String putImage(String prefix, String mime, byte[] bytes) {
        String hash;
        try {
            hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
        String object = prefix + hash + "." + mime.substring("image/".length());
        return put(new PutObjectRequest(bucket, object, new ByteArrayInputStream(bytes), metadata(mime, bytes.length)));
    }

    String reference(String object) {
        return "oss://" + bucket + "/" + object;
    }

    String putFile(String object, String mime, Path file) throws IOException {
        return put(new PutObjectRequest(bucket, object, file.toFile(), metadata(mime, Files.size(file))));
    }

    private static ObjectMetadata metadata(String mime, long length) {
        var metadata = new ObjectMetadata();
        metadata.setContentLength(length);
        metadata.setContentType(mime);
        return metadata;
    }

    private String put(PutObjectRequest upload) {
        requireClient();
        try {
            client.putObject(upload);
        } catch (OSSException ex) {
            if ("AccessDenied".equals(ex.getErrorCode())) {
                throw new ResponseStatusException(SERVICE_UNAVAILABLE, "OSS 尚未授予目标目录写权限", ex);
            }
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "OSS 暂时无法保存文件，请稍后重试", ex);
        } catch (ClientException ex) {
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "OSS 连接失败，请稍后重试", ex);
        }
        return reference(upload.getKey());
    }

    MessageStore.Image privateImage(String path, int limit) {
        String object = objectKey(path, "message/");
        String mime = switch (object.substring(object.lastIndexOf('.') + 1)) {
            case "png" -> "image/png";
            case "jpeg" -> "image/jpeg";
            case "gif" -> "image/gif";
            default -> throw new ResponseStatusException(NOT_FOUND, "私信图片不可用");
        };
        requireClient();
        try (var stored = client.getObject(bucket, object)) {
            byte[] bytes = stored.getObjectContent().readNBytes(limit + 1);
            if (bytes.length == 0 || bytes.length > limit) {
                throw new ResponseStatusException(NOT_FOUND, "私信图片不可用");
            }
            return new MessageStore.Image(mime, bytes);
        } catch (OSSException ex) {
            if ("NoSuchKey".equals(ex.getErrorCode())) {
                throw new ResponseStatusException(NOT_FOUND, "私信图片不存在");
            }
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "OSS 暂时无法读取私信图片", ex);
        } catch (IOException | ClientException ex) {
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "OSS 暂时无法读取私信图片", ex);
        }
    }

    private void requireClient() {
        if (client == null) throw new ResponseStatusException(SERVICE_UNAVAILABLE, "尚未配置 OSS");
    }

    @PreDestroy
    void close() { if (client != null) client.shutdown(); }

    String bucketName() { return bucket; }
    OSS client() { requireClient(); return client; }

    Mp4Input videoInput(String key) {
        requireClient();
        long length = client.getObjectMetadata(bucket, key).getContentLength();
        return new Mp4Input(length, (start, size) -> {
            var request = new com.aliyun.oss.model.GetObjectRequest(bucket, key);
            request.setRange(start, start + size - 1);
            try (var object = client.getObject(request)) {
                return object.getObjectContent().readNBytes(size);
            }
        });
    }
}
