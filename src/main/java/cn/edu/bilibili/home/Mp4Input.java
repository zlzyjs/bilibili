package cn.edu.bilibili.home;

import java.io.IOException;
import java.nio.ByteBuffer;

/** Small read-ahead window for validating local files and OSS objects alike. */
final class Mp4Input {
    interface RangeReader { byte[] read(long start, int length) throws IOException; }
    private final long length;
    private final RangeReader reader;
    private long position;
    private long windowStart = -1;
    private byte[] window = new byte[0];
    private int reads;

    Mp4Input(long length, RangeReader reader) {
        this.length = length;
        this.reader = reader;
    }

    long length() { return length; }
    void seek(long offset) throws IOException {
        if (offset < 0 || offset > length) throw new IOException("Invalid MP4 offset");
        position = offset;
    }
    void readFully(byte[] bytes) throws IOException {
        if (position > length - bytes.length) throw new IOException("Truncated MP4");
        if (position < windowStart || position + bytes.length > windowStart + window.length) {
            if (++reads > 4096) throw new IOException("MP4 metadata is too complex");
            windowStart = position;
            window = reader.read(position, (int) Math.min(65536, length - position));
        }
        if (position + bytes.length > windowStart + window.length) throw new IOException("Truncated MP4 range");
        System.arraycopy(window, (int) (position - windowStart), bytes, 0, bytes.length);
        position += bytes.length;
    }
    int readUnsignedByte() throws IOException {
        byte[] bytes = new byte[1]; readFully(bytes); return Byte.toUnsignedInt(bytes[0]);
    }
    int readInt() throws IOException {
        byte[] bytes = new byte[4]; readFully(bytes); return ByteBuffer.wrap(bytes).getInt();
    }
    long readLong() throws IOException {
        byte[] bytes = new byte[8]; readFully(bytes); return ByteBuffer.wrap(bytes).getLong();
    }
}
