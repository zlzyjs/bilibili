package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import java.awt.image.BufferedImage;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Locale;
import java.text.Normalizer;
import com.fasterxml.jackson.databind.ObjectMapper;
import javax.imageio.ImageIO;
import org.springframework.dao.DataAccessException;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.multipart.MultipartHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.WebUtils;

import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/studio")
class StudioUploadController {
    private static final long VIDEO_LIMIT = 5L * 1024 * 1024 * 1024;
    private static final long COVER_LIMIT = 5L * 1024 * 1024;
    private static final int MAX_DURATION = 36000;
    private final AuthController auth;
    private final JdbcTemplate jdbc;
    private final OssMedia oss;
    private final StudioController studio;
    private final OssVideoUploads uploads;
    private final SubmissionJobs submissions;

    StudioUploadController(AuthController auth, JdbcTemplate jdbc, OssMedia oss, StudioController studio, OssVideoUploads uploads, SubmissionJobs submissions) {
        this.auth = auth;
        this.jdbc = jdbc;
        this.oss = oss;
        this.studio = studio;
        this.uploads = uploads;
        this.submissions = submissions;
    }

    private String uploadKey(HttpServletRequest request, String token, boolean write) {
        return OssVideoUploads.key(uploadOwner(request, write), token);
    }

    private String uploadOwner(HttpServletRequest request, boolean write) {
        var account = auth.currentMember(request);
        if (account == null) throw new ResponseStatusException(UNAUTHORIZED);
        if (!"Lv2".equals(account.level()) || (write && !auth.validCsrf(request))) {
            throw new ResponseStatusException(FORBIDDEN, "上传需要 Lv2 账号和有效登录会话");
        }
        return account.uid();
    }

    @GetMapping("/upload/submissions")
    java.util.List<SubmissionJobs.Item> submissionList(HttpServletRequest request) {
        return submissions.list(uploadOwner(request, false));
    }

    @GetMapping("/upload/{token}/submission/cover")
    ResponseEntity<byte[]> submissionCover(HttpServletRequest request, @PathVariable String token) {
        return ResponseEntity.ok().contentType(MediaType.IMAGE_JPEG).header("Cache-Control", "no-store")
                .header("X-Content-Type-Options", "nosniff").body(submissions.cover(uploadKey(request, token, false)));
    }

    record UploadStart(long size) {}
    @PostMapping("/upload/{token}/initialize")
    OssVideoUploads.Progress initialize(HttpServletRequest request, @PathVariable String token, @RequestBody UploadStart body) {
        return uploads.initialize(uploadKey(request, token, true), body.size());
    }
    @GetMapping("/upload/{token}/progress")
    OssVideoUploads.Progress progress(HttpServletRequest request, @PathVariable String token) {
        return uploads.status(uploadKey(request, token, false));
    }
    @PutMapping(value = "/upload/{token}/parts/{number}", consumes = MediaType.APPLICATION_OCTET_STREAM_VALUE)
    Map<String, Boolean> part(HttpServletRequest request, @PathVariable String token, @PathVariable int number) throws IOException {
        String key = uploadKey(request, token, true);
        if (request.getContentLengthLong() > OssVideoUploads.PART_SIZE) throw new ResponseStatusException(PAYLOAD_TOO_LARGE);
        byte[] bytes = request.getInputStream().readNBytes(OssVideoUploads.PART_SIZE + 1);
        if (bytes.length > OssVideoUploads.PART_SIZE) throw new ResponseStatusException(PAYLOAD_TOO_LARGE);
        uploads.part(key, number, bytes);
        return Map.of("ok", true);
    }
    @PostMapping("/upload/{token}/complete")
    Map<String, Boolean> complete(HttpServletRequest request, @PathVariable String token) {
        uploads.complete(uploadKey(request, token, true));
        return Map.of("ok", true);
    }

    @PostMapping(value = "/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    Map<String, String> upload(HttpServletRequest request) {
        var account = auth.currentMember(request);
        if (account == null) throw new ResponseStatusException(UNAUTHORIZED);
        if (!auth.validCsrf(request) || !"Lv2".equals(account.level())) {
            throw new ResponseStatusException(FORBIDDEN, "视频投稿需要 Lv2 账号和有效登录会话");
        }
        var body = WebUtils.getNativeRequest(request, MultipartHttpServletRequest.class);
        if (body == null) throw invalid("请选择视频和封面");
        String editId = field(body, "editId");
        var original = editId.isEmpty() ? null : studio.editableVideo(account.uid(), editId);
        String title = field(body, "title");
        String description = field(body, "description");
        String category = field(body, "category");
        String visibility = field(body, "visibility");
        String statement = original == null ? field(body, "statement") : String.valueOf(original.statement());
        String tags = validatedTags(field(body, "tags"));
        String token = field(body, "submission");
        if (title.isEmpty() || title.codePointCount(0, title.length()) > 80 || description.length() > 5000
                || !AuthController.validUid(category) || !statement.matches("[1-6]")
                || !("public".equals(visibility) || "private".equals(visibility)) || !token.matches("[a-f0-9]{32}")) {
            throw invalid("请检查标题、分区、创作声明和可见范围");
        }
        String collection = selectedCollection(account.uid(), body.getParameter("collection"),
                original == null ? null : original.collection());
        var video = body.getFile("video");
        var cover = body.getFile("cover");
        boolean ossVideo = "true".equals(field(body, "ossVideo"));
        if (original == null && ((!ossVideo && (video == null || video.isEmpty())) || cover == null || cover.isEmpty())) throw invalid("请提供视频和封面");
        if ((video != null && video.getSize() > VIDEO_LIMIT) || (cover != null && cover.getSize() > COVER_LIMIT)) {
            throw new ResponseStatusException(PAYLOAD_TOO_LARGE, "视频或封面超过大小限制");
        }
        String name = account.uid() + "-" + token;
        String videoKey = "media/videos/studio/" + name + "/video.mp4";
        String coverKey = "media/covers/studio/" + name + ".jpg";
        String lock = "studio:" + name;
        if ("true".equals(field(body, "background"))) {
            if (video != null && !video.isEmpty()) throw invalid("后台提交需要先完成 OSS 分片上传");
            MultipartFile copiedCover = copyCover(cover);
            submissions.submit(videoKey, new SubmissionJobs.Details(account.uid(), token, title, editId, visibility),
                    copiedCover == null ? null : coverBytes(copiedCover), stage -> {
                if (ossVideo) {
                    stage.accept("正在合并视频分片");
                    uploads.complete(videoKey);
                }
                stage.accept("正在校验视频");
                return submit(account.uid(), null, copiedCover, videoKey, coverKey, title, description,
                        category, collection, Integer.parseInt(statement), visibility, tags, editId, original, ossVideo, lock, stage).get("id");
            });
            return Map.of("task", token);
        }
        return submit(account.uid(), video, cover, videoKey, coverKey, title, description, category, collection,
                Integer.parseInt(statement), visibility, tags, editId, original, ossVideo, lock, stage -> {});
    }

    String selectedCollection(String uid, String requested, String fallback) {
        String collection = requested == null ? fallback : requested.strip();
        if (collection == null || collection.isEmpty()) return null;
        if (!AuthController.validUid(collection)) throw invalid("请选择有效的合集");
        Integer owned = jdbc.queryForObject("SELECT COUNT(*) FROM compilationtable WHERE CompilationID=CAST(? AS UNSIGNED) AND UID=CAST(? AS UNSIGNED)",
                Integer.class, collection, uid);
        if (owned == null || owned == 0) throw invalid("合集不存在或不属于当前账号，请重新选择");
        return collection;
    }

    @GetMapping("/upload/{token}/submission")
    SubmissionJobs.Status submissionStatus(HttpServletRequest request, @PathVariable String token) {
        return submissions.status(uploadKey(request, token, false));
    }

    @DeleteMapping("/upload/{token}/submission")
    ResponseEntity<Void> discardFailedSubmission(HttpServletRequest request, @PathVariable String token) {
        submissions.discardFailed(uploadKey(request, token, true));
        return ResponseEntity.noContent().build();
    }

    private Map<String, String> submit(String uid, MultipartFile video, MultipartFile cover, String videoKey,
            String coverKey, String title, String description, String category, String collection, int statement,
            String visibility, String tags, String editId, StudioController.OwnedVideo original, boolean ossVideo, String lock,
            java.util.function.Consumer<String> stage) {
        return jdbc.execute((ConnectionCallback<Map<String, String>>) connection -> {
            // Keep the MySQL lock and submission procedure on the same connection.
            var session = JdbcClient.create(new SingleConnectionDataSource(connection, true));
            Integer acquired = session.sql("SELECT GET_LOCK(:lock, 0)").param("lock", lock)
                    .query(Integer.class).optional().orElse(0);
            if (acquired != 1) {
                throw new ResponseStatusException(CONFLICT, "该投稿正在提交处理中，请稍后重试");
            }
            try {
                String existing = receipt(session, uid, oss.reference(videoKey), videoKey);
                if (existing != null) return Map.of("id", existing);
                return uploadAndSubmit(session, uid, video, cover, videoKey, coverKey,
                        title, description, category, collection, statement, visibility, tags, editId, original, ossVideo, stage);
            } finally {
                session.sql("SELECT RELEASE_LOCK(:lock)").param("lock", lock).query(Integer.class).optional();
            }
        });
    }

    private static MultipartFile copyCover(MultipartFile cover) {
        if (cover == null || cover.isEmpty()) return null;
        try {
            byte[] bytes = cover.getBytes();
            String filename = cover.getOriginalFilename();
            String contentType = cover.getContentType();
            return new MultipartFile() {
                public String getName() { return "cover"; }
                public String getOriginalFilename() { return filename; }
                public String getContentType() { return contentType; }
                public boolean isEmpty() { return bytes.length == 0; }
                public long getSize() { return bytes.length; }
                public byte[] getBytes() { return bytes; }
                public java.io.InputStream getInputStream() { return new java.io.ByteArrayInputStream(bytes); }
                public void transferTo(java.io.File target) throws IOException { Files.write(target.toPath(), bytes); }
            };
        } catch (IOException error) { throw invalid("无法读取封面，请重试"); }
    }
    private static byte[] coverBytes(MultipartFile cover) {
        try { return cover.getBytes(); }
        catch (IOException error) { throw invalid("无法读取封面，请重试"); }
    }

    private Map<String, String> uploadAndSubmit(JdbcClient session, String uid, MultipartFile video,
            MultipartFile cover, String videoKey, String coverKey, String title, String description,
            String category, String collection, int statement, String visibility, String tags, String editId, StudioController.OwnedVideo original, boolean ossVideo,
            java.util.function.Consumer<String> stage) {
        Path directory = null;
        Path videoFile = null;
        Path coverFile = null;
        try {
            directory = Files.createTempDirectory("bili-studio-");
            videoFile = directory.resolve("video.mp4");
            coverFile = directory.resolve("cover.jpg");
            int duration = original == null ? 0 : original.duration();
            String videoPath = original == null ? null : original.content();
            String coverPath = original == null ? null : original.cover();
            if (ossVideo) {
                var progress = uploads.status(videoKey);
                if (!progress.complete()) throw new ResponseStatusException(CONFLICT, "请先完成视频上传");
                duration = mp4Duration(oss.videoInput(videoKey));
                videoPath = oss.reference(videoKey);
            } else if (video != null && !video.isEmpty()) {
                video.transferTo(videoFile);
                duration = mp4Duration(videoFile);
                videoPath = oss.putFile(videoKey, "video/mp4", videoFile);
            }
            if (cover != null && !cover.isEmpty()) {
                writeCover(cover, coverFile);
                coverPath = oss.putFile(coverKey, "image/jpeg", coverFile);
            }
            if (videoPath == null || coverPath == null) throw invalid("请提供视频和封面");
            stage.accept("正在提交审核");
            if (!editId.isEmpty()) studio.editableVideo(uid, editId);
            String id = session.sql("""
                CALL sp_submit_video_audit_with_tags(:uid,:editId,:title,:description,:cover,:video,
                    :statement,:category,:collection,:duration,:visibility,:tags)
                """).param("uid", uid).param("editId", editId.isEmpty() ? null : editId, java.sql.Types.VARCHAR)
                    .param("collection", collection, java.sql.Types.VARCHAR)
                    .param("title", title).param("description", description)
                    .param("cover", coverPath).param("video", videoPath).param("statement", statement)
                    .param("category", category).param("duration", duration).param("visibility", visibility)
                    .param("tags", tags)
                    .query((rs, row) -> rs.getString("VideoID")).single();
            return Map.of("id", id);
        } catch (DataAccessException error) {
            if (error.getMostSpecificCause() instanceof java.sql.SQLException sql && "45000".equals(sql.getSQLState())) {
                String message = "Change published video visibility outside audit".equals(sql.getMessage())
                        ? "当前投稿流程不支持修改已发布视频的可见范围，请恢复原可见范围后重试"
                        : "投稿未满足审核规则，请检查稿件状态、分区及合集后重试";
                throw new ResponseStatusException(CONFLICT, message, error);
            }
            throw error;
        } catch (IOException error) {
            throw new ResponseStatusException(INTERNAL_SERVER_ERROR, "读取投稿文件失败，请重试", error);
        } finally {
            delete(coverFile);
            delete(videoFile);
            delete(directory);
        }
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    @ResponseStatus(PAYLOAD_TOO_LARGE)
    Map<String, String> tooLarge() {
        return Map.of("message", "视频最多 5 GB，封面最多 5 MB");
    }

    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<Map<String, String>> uploadError(ResponseStatusException error) {
        String message = error.getReason() == null ? "登录后才能提交视频" : error.getReason();
        return ResponseEntity.status(error.getStatusCode()).body(Map.of("message", message));
    }

    private String receipt(JdbcClient session, String uid, String remotePath, String localPath) {
        return session.sql("""
            SELECT CAST(VideoID AS CHAR) FROM videopendingaudittable
            WHERE UID=CAST(:uid AS UNSIGNED) AND VideoContent IN (:remote,:local)
            ORDER BY PendingAuditID LIMIT 1
            """).param("uid", uid).param("remote", remotePath).param("local", localPath)
                .query(String.class).optional().orElseGet(() -> session.sql("""
                    SELECT CAST(VideoID AS CHAR) FROM videotable
                    WHERE UID=CAST(:uid AS UNSIGNED) AND VideoContent IN (:remote,:local)
                    ORDER BY VideoID LIMIT 1
                    """).param("uid", uid).param("remote", remotePath).param("local", localPath)
                        .query(String.class).optional().orElse(null));
    }

    static String validatedTags(String json) {
        try {
            if (json.length() > 12000) throw invalid("标签内容过长");
            var mapper = new ObjectMapper();
            var input = mapper.readTree(json);
            if (input == null || !input.isArray() || input.size() < 1 || input.size() > 10) {
                throw invalid("请添加 1 到 10 个标签");
            }
            var tags = new ArrayList<String>();
            var seen = new HashSet<String>();
            for (var item : input) {
                if (!item.isTextual()) throw invalid("标签必须为文字");
                String tag = Normalizer.normalize(item.textValue().strip(), Normalizer.Form.NFC);
                int length = tag.codePointCount(0, tag.length());
                if (length < 1 || length > 50) throw invalid("每个标签须为 1 到 50 字");
                if (seen.add(tag.toLowerCase(Locale.ROOT))) tags.add(tag);
            }
            return mapper.writeValueAsString(tags);
        } catch (IOException error) {
            throw invalid("标签格式有误");
        }
    }

    private static String field(MultipartHttpServletRequest body, String name) {
        String value = body.getParameter(name);
        return value == null ? "" : value.strip();
    }

    private static void delete(Path file) {
        if (file == null) return;
        try {
            Files.deleteIfExists(file);
        } catch (IOException error) {
            System.getLogger(StudioUploadController.class.getName()).log(System.Logger.Level.WARNING,
                    "Could not remove an incomplete upload", error);
        }
    }

    private static void writeCover(MultipartFile cover, Path target) throws IOException {
        try (var input = cover.getInputStream(); var imageInput = ImageIO.createImageInputStream(input)) {
            if (imageInput == null) throw invalid("无法读取封面");
            var readers = ImageIO.getImageReaders(imageInput);
            if (!readers.hasNext()) throw invalid("封面必须是 JPG 或 PNG 图片");
            var reader = readers.next();
            try {
                if (!java.util.Set.of("jpeg", "png").contains(reader.getFormatName().toLowerCase(java.util.Locale.ROOT))) {
                    throw invalid("封面必须是 JPG 或 PNG 图片");
                }
                reader.setInput(imageInput);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width < 1 || height < 1 || width > 8192 || height > 8192) throw invalid("封面尺寸不受支持");
                int sample = Math.max(1, (Math.max(width, height) + 1599) / 1600);
                var settings = reader.getDefaultReadParam();
                settings.setSourceSubsampling(sample, sample, 0, 0);
                var source = reader.read(0, settings);
                var image = new BufferedImage(source.getWidth(), source.getHeight(), BufferedImage.TYPE_INT_RGB);
                var graphics = image.createGraphics();
                try { graphics.drawImage(source, 0, 0, java.awt.Color.WHITE, null); }
                finally { graphics.dispose(); }
                try (var output = Files.newOutputStream(target, java.nio.file.StandardOpenOption.CREATE_NEW, java.nio.file.StandardOpenOption.WRITE)) {
                    if (!ImageIO.write(image, "jpg", output)) throw new IOException("JPEG writer not available");
                }
            } catch (javax.imageio.IIOException ex) {
                throw invalid("封面损坏，请重新选择");
            } finally {
                reader.dispose();
            }
        }
    }

    static int mp4Duration(Path file) throws IOException {
        try (var fileInput = new RandomAccessFile(file.toFile(), "r")) {
            return mp4Duration(new Mp4Input(fileInput.length(), (start, size) -> {
                fileInput.seek(start);
                byte[] bytes = new byte[size];
                fileInput.readFully(bytes);
                return bytes;
            }));
        }
    }

    static int mp4Duration(Mp4Input input) throws IOException {
        Box movie = null;
        boolean fileType = false;
        boolean media = false;
        for (long start = 0, end = input.length(); start < end;) {
            Box box = boxAt(input, start, end);
            if ("ftyp".equals(box.type()) && box.end() - box.data() >= 8) fileType = true;
            if ("moov".equals(box.type())) movie = box;
            if ("mdat".equals(box.type()) && box.end() > box.data()) media = true;
            start = box.end();
        }
        if (!fileType || !media || movie == null || !hasVideoTrack(input, movie)) throw invalid("请选择有效的 MP4 视频");
        Box header = child(input, movie, "mvhd");
        if (header == null || header.end() - header.data() < 20) throw invalid("无法读取视频时长");
        input.seek(header.data());
        int version = input.readUnsignedByte();
        if (version != 0 && (version != 1 || header.end() - header.data() < 32)) throw invalid("无法读取视频时长");
        input.seek(header.data() + (version == 1 ? 20 : 12));
        long scale = Integer.toUnsignedLong(input.readInt());
        long duration = version == 1 ? input.readLong() : Integer.toUnsignedLong(input.readInt());
        if (scale == 0 || duration <= 0 || duration > scale * MAX_DURATION) throw invalid("视频时长须大于 0 秒且不超过 10 小时");
        return (int) ((duration + scale - 1) / scale);
    }

    private static boolean hasVideoTrack(Mp4Input input, Box movie) throws IOException {
        for (long start = movie.data(); start < movie.end();) {
            Box track = boxAt(input, start, movie.end());
            start = track.end();
            if (!"trak".equals(track.type())) continue;
            Box media = child(input, track, "mdia");
            Box handler = media == null ? null : child(input, media, "hdlr");
            if (handler != null && handler.end() - handler.data() >= 12) {
                input.seek(handler.data() + 8);
                if (input.readInt() == 0x76696465) return true;
            }
        }
        return false;
    }

    private static Box child(Mp4Input input, Box parent, String type) throws IOException {
        for (long start = parent.data(); start < parent.end();) {
            Box box = boxAt(input, start, parent.end());
            if (type.equals(box.type())) return box;
            start = box.end();
        }
        return null;
    }

    private static Box boxAt(Mp4Input input, long start, long end) throws IOException {
        if (end - start < 8) throw invalid("MP4 文件不完整");
        input.seek(start);
        long size = Integer.toUnsignedLong(input.readInt());
        byte[] type = new byte[4];
        input.readFully(type);
        int header = 8;
        if (size == 1 && end - start >= 16) {
            size = input.readLong();
            header = 16;
        } else if (size == 0) {
            size = end - start;
        }
        if (size < header || size > end - start) throw invalid("MP4 文件不完整");
        return new Box(new String(type, java.nio.charset.StandardCharsets.ISO_8859_1), start + header, start + size);
    }

    private static ResponseStatusException invalid(String message) {
        return new ResponseStatusException(BAD_REQUEST, message);
    }

    private record Box(String type, long data, long end) {}
}

