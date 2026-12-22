package cn.edu.bilibili.home;

import com.aliyun.oss.OSSException;
import com.aliyun.oss.ClientException;
import com.aliyun.oss.model.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

/** Upload manifests and video parts both live in OSS, across application restarts. */
@Component
class OssVideoUploads {
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(OssVideoUploads.class);
    static final int PART_SIZE = 8 * 1024 * 1024;
    static final long LIMIT = 5L * 1024 * 1024 * 1024;
    private final OssMedia oss;
    private final ObjectMapper json = new ObjectMapper();
    private final Object[] locks = new Object[64];
    record Manifest(String uploadId, long size) {}
    record Progress(long size, int partSize, List<Integer> parts, long uploaded, boolean complete) {}

    OssVideoUploads(OssMedia oss) {
        this.oss = oss;
        java.util.Arrays.setAll(locks, index -> new Object());
    }
    static String key(String uid, String token) {
        if (token == null || !token.matches("[a-f0-9]{32}")) throw new ResponseStatusException(BAD_REQUEST, "上传任务无效");
        return "media/videos/studio/" + uid + "-" + token + "/video.mp4";
    }
    private Object lock(String key) { return locks[Math.floorMod(key.hashCode(), locks.length)]; }

    Progress initialize(String key, long size) {
        if (size <= 0 || size > LIMIT) throw new ResponseStatusException(BAD_REQUEST, "视频大小须在 5 GB 以内");
        return execute(() -> {
            synchronized (lock(key)) {
                var client = oss.client();
                if (!client.doesObjectExist(oss.bucketName(), key + ".upload.json")) {
                    var metadata = new ObjectMetadata();
                    metadata.setContentType("video/mp4");
                    var request = new InitiateMultipartUploadRequest(oss.bucketName(), key, metadata);
                    String id = client.initiateMultipartUpload(request).getUploadId();
                    try {
                        byte[] bytes = json.writeValueAsBytes(new Manifest(id, size));
                        var meta = new ObjectMetadata();
                        meta.setContentLength(bytes.length);
                        meta.setContentType("application/json");
                        client.putObject(oss.bucketName(), key + ".upload.json", new ByteArrayInputStream(bytes), meta);
                    } catch (IOException | RuntimeException error) {
                        client.abortMultipartUpload(new AbortMultipartUploadRequest(oss.bucketName(), key, id));
                        throw error;
                    }
                }
                Manifest manifest = manifest(key);
                if (manifest.size() != size) throw new ResponseStatusException(CONFLICT, "上传任务与文件大小不一致，请重新选择视频");
                return progress(key, manifest);
            }
        });
    }
    Progress status(String key) { return execute(() -> { synchronized (lock(key)) { return progress(key, manifest(key)); } }); }

    void part(String key, int number, byte[] bytes) {
        execute(() -> {
            synchronized (lock(key)) {
                Manifest manifest = manifest(key);
                long count = (manifest.size() + PART_SIZE - 1) / PART_SIZE;
                long expected = Math.min(PART_SIZE, manifest.size() - (long) (number - 1) * PART_SIZE);
                if (number < 1 || number > count || bytes.length != expected) {
                    throw new ResponseStatusException(BAD_REQUEST, "分片编号或大小有误");
                }
                if (oss.client().doesObjectExist(oss.bucketName(), key)) throw new ResponseStatusException(CONFLICT, "视频已合并完成");
                oss.client().uploadPart(new UploadPartRequest(oss.bucketName(), key, manifest.uploadId(), number,
                        new ByteArrayInputStream(bytes), bytes.length));
                return null;
            }
        });
    }
    void complete(String key) {
        execute(() -> {
            synchronized (lock(key)) {
                Manifest manifest = manifest(key);
                if (oss.client().doesObjectExist(oss.bucketName(), key)) return null;
                var parts = parts(key, manifest);
                int count = (int) ((manifest.size() + PART_SIZE - 1) / PART_SIZE);
                if (parts.size() != count) throw new ResponseStatusException(CONFLICT, "视频分片尚未上传完成");
                var tags = new ArrayList<PartETag>();
                for (int index = 0; index < count; index++) {
                    var part = parts.get(index);
                    long expected = Math.min(PART_SIZE, manifest.size() - (long) index * PART_SIZE);
                    if (part.getPartNumber() != index + 1 || part.getSize() != expected) {
                        throw new ResponseStatusException(CONFLICT, "视频分片不完整");
                    }
                    tags.add(new PartETag(part.getPartNumber(), part.getETag()));
                }
                oss.client().completeMultipartUpload(new CompleteMultipartUploadRequest(oss.bucketName(), key, manifest.uploadId(), tags));
                return null;
            }
        });
    }
    private Manifest manifest(String key) throws IOException {
        try (var object = oss.client().getObject(oss.bucketName(), key + ".upload.json")) {
            return json.readValue(object.getObjectContent(), Manifest.class);
        }
    }
    private List<PartSummary> parts(String key, Manifest manifest) {
        var request = new ListPartsRequest(oss.bucketName(), key, manifest.uploadId());
        request.setMaxParts(1000); // 5 GB / 8 MB is at most 640 parts.
        return oss.client().listParts(request).getParts();
    }
    private Progress progress(String key, Manifest manifest) {
        if (oss.client().doesObjectExist(oss.bucketName(), key)) {
            if (oss.client().getObjectMetadata(oss.bucketName(), key).getContentLength() != manifest.size()) {
                throw new ResponseStatusException(CONFLICT, "OSS 视频大小不一致");
            }
            return new Progress(manifest.size(), PART_SIZE, List.of(), manifest.size(), true);
        }
        var parts = parts(key, manifest);
        return new Progress(manifest.size(), PART_SIZE, parts.stream().map(PartSummary::getPartNumber).toList(),
                parts.stream().mapToLong(PartSummary::getSize).sum(), false);
    }
    private interface Operation<T> { T run() throws IOException; }
    private <T> T execute(Operation<T> operation) {
        try { return operation.run(); }
        catch (OSSException error) {
            log.warn("OSS upload failed: code={}, requestId={}", error.getErrorCode(), error.getRequestId());
            throw uploadError(error);
        } catch (ClientException error) {
            log.warn("OSS upload connection failed: code={}", error.getErrorCode());
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "服务器连接 OSS 失败，请检查网络后重试", error);
        } catch (IOException error) {
            log.warn("OSS upload manifest read failed: type={}", error.getClass().getSimpleName());
            throw new ResponseStatusException(SERVICE_UNAVAILABLE, "OSS 上传任务信息读取失败，请重新选择视频或联系管理员", error);
        }
    }

    static ResponseStatusException uploadError(OSSException error) {
        String code = error.getErrorCode();
        String message;
        if ("AccessDenied".equals(code)) {
            var action = java.util.regex.Pattern.compile("<AuthAction>(oss:[A-Za-z]+)</AuthAction>")
                    .matcher(java.util.Objects.toString(error.getRawResponseError(), ""));
            String permission = action.find() ? "（缺少 " + action.group(1) + " 权限）" : "";
            message = "OSS 拒绝访问" + permission + "，请管理员为当前 AccessKey 对应的 RAM 用户补充投稿目录权限";
        } else if ("NoSuchUpload".equals(code)) {
            return new ResponseStatusException(CONFLICT, "OSS 分片任务已失效，请更换视频重新创建上传任务", error);
        } else if ("InvalidAccessKeyId".equals(code) || "SignatureDoesNotMatch".equals(code)) {
            message = "OSS 身份验证失败，请管理员检查 AccessKey 配置";
        } else {
            message = "OSS 上传请求失败，请联系管理员检查服务日志";
        }
        return new ResponseStatusException(SERVICE_UNAVAILABLE, message, error);
    }
}
