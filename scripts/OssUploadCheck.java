package cn.edu.bilibili.home;

import com.aliyun.oss.OSS;
import com.aliyun.oss.model.*;
import java.io.ByteArrayInputStream;
import java.lang.reflect.Proxy;
import java.nio.ByteBuffer;
import java.util.*;
import org.springframework.web.server.ResponseStatusException;

/** Run against an in-memory OSS double. No database or cloud writes. */
public class OssUploadCheck {
    public static void main(String[] args) throws Exception {
        var denied = new com.aliyun.oss.OSSException("denied", "AccessDenied", "request", "host", "", "", "");
        denied.setRawResponseError("<Error><AuthAction>oss:ListParts</AuthAction></Error>");
        check(OssVideoUploads.uploadError(denied).getReason().contains("oss:ListParts"), "actionable permission error");
        Map<String, byte[]> objects = new HashMap<>();
        Map<Integer, byte[]> parts = new TreeMap<>();
        OSS client = (OSS) Proxy.newProxyInstance(OSS.class.getClassLoader(), new Class<?>[]{OSS.class}, (proxy, method, values) -> {
            return switch (method.getName()) {
                case "doesObjectExist" -> objects.containsKey((String) values[1]);
                case "initiateMultipartUpload" -> {
                    var result = new InitiateMultipartUploadResult(); result.setUploadId("test-upload"); yield result;
                }
                case "putObject" -> {
                    objects.put((String) values[1], ((java.io.InputStream) values[2]).readAllBytes());
                    yield new PutObjectResult();
                }
                case "getObject" -> {
                    byte[] bytes;
                    if (values[0] instanceof GetObjectRequest request) {
                        byte[] all = objects.get(request.getKey());
                        long[] range = request.getRange();
                        bytes = Arrays.copyOfRange(all, (int) range[0], (int) range[1] + 1);
                    } else bytes = objects.get((String) values[1]);
                    var object = new OSSObject(); object.setObjectContent(new ByteArrayInputStream(bytes)); yield object;
                }
                case "getObjectMetadata" -> {
                    var metadata = new ObjectMetadata(); metadata.setContentLength(objects.get((String) values[1]).length); yield metadata;
                }
                case "uploadPart" -> {
                    var request = (UploadPartRequest) values[0];
                    parts.put(request.getPartNumber(), request.getInputStream().readAllBytes());
                    yield new UploadPartResult();
                }
                case "listParts" -> {
                    var request = (ListPartsRequest) values[0];
                    var listing = new PartListing();
                    var summaries = new ArrayList<PartSummary>();
                    parts.forEach((number, bytes) -> {
                        var part = new PartSummary(); part.setPartNumber(number); part.setSize(bytes.length); part.setETag("etag-" + number); summaries.add(part);
                    });
                    listing.setParts(summaries); yield listing;
                }
                case "completeMultipartUpload" -> {
                    var request = (CompleteMultipartUploadRequest) values[0];
                    var output = new java.io.ByteArrayOutputStream();
                    for (var bytes : parts.values()) output.write(bytes);
                    objects.put(request.getKey(), output.toByteArray()); yield new CompleteMultipartUploadResult();
                }
                default -> throw new AssertionError("Unexpected OSS call " + method.getName());
            };
        });
        var oss = new OssMedia("", "test", "", "");
        var field = OssMedia.class.getDeclaredField("client"); field.setAccessible(true); field.set(oss, client);
        String key = OssVideoUploads.key("1", "a".repeat(32));
        var uploads = new OssVideoUploads(oss);
        int size = OssVideoUploads.PART_SIZE + 10;
        check(uploads.initialize(key, size).uploaded() == 0, "initial progress");
        uploads.part(key, 1, new byte[OssVideoUploads.PART_SIZE]);
        check(uploads.status(key).uploaded() == OssVideoUploads.PART_SIZE, "confirmed progress");
        check(new OssVideoUploads(oss).initialize(key, size).parts().equals(List.of(1)), "restart recovery");
        expectFailure(() -> uploads.part(key, 2, new byte[9]));
        expectFailure(() -> uploads.complete(key));
        uploads.part(key, 2, new byte[10]);
        uploads.complete(key);
        uploads.complete(key);
        check(uploads.status(key).complete(), "idempotent completion");
        expectFailure(() -> uploads.part(key, 2, new byte[10]));
        expectFailure(() -> uploads.initialize(key, size - 1));

        // Tiny valid MP4 metadata with a large mdat skipped by range reads.
        byte[] header = new byte[20];
        ByteBuffer.wrap(header).putInt(12, 1000).putInt(16, 2000);
        byte[] handler = new byte[12]; ByteBuffer.wrap(handler).putInt(8, 0x76696465);
        byte[] movie = box("moov", join(box("mvhd", header), box("trak", box("mdia", box("hdlr", handler)))));
        byte[] video = join(box("ftyp", new byte[8]), box("mdat", new byte[2 * 1024 * 1024]), movie);
        objects.put(key, video);
        check(StudioUploadController.mp4Duration(oss.videoInput(key)) == 2, "remote MP4 validation");
        objects.put(key, new byte[20]);
        expectFailure(() -> StudioUploadController.mp4Duration(oss.videoInput(key)));
        System.out.println("OSS checks passed: recovery, part validation, incomplete merge, idempotency, remote MP4 validation.");
    }
    interface Checked { void run() throws Exception; }
    static void expectFailure(Checked action) throws Exception {
        try { action.run(); } catch (ResponseStatusException expected) { return; }
        throw new AssertionError("Expected validation failure");
    }
    static void check(boolean valid, String label) { if (!valid) throw new AssertionError(label); }
    static byte[] box(String type, byte[] body) {
        return ByteBuffer.allocate(8 + body.length).putInt(8 + body.length)
                .put(type.getBytes(java.nio.charset.StandardCharsets.US_ASCII)).put(body).array();
    }
    static byte[] join(byte[]... arrays) throws Exception {
        var output = new java.io.ByteArrayOutputStream();
        for (byte[] array : arrays) output.write(array);
        return output.toByteArray();
    }
}
