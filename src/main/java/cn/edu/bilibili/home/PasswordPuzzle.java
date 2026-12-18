package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpSession;
import java.awt.*;
import java.awt.geom.*;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.UUID;
import javax.imageio.ImageIO;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

final class PasswordPuzzle {
    private static final SecureRandom random = new SecureRandom();
    private static final String KEY = "password.puzzle";
    private record Answer(String id, String uid, String sessionId, int x, long issued) {}
    record Images(String id, String background, String piece) {}

    static Images create(HttpSession session, String uid) throws IOException {
        int x = random.nextInt(76, 297), y = random.nextInt(12, 113);
        String id = UUID.randomUUID().toString();
        synchronized (session) {
            long now = System.currentTimeMillis();
            if (session.getAttribute(KEY) instanceof Answer previous && now - previous.issued < 600)
                throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "请稍后再刷新拼图");
            session.setAttribute(KEY, new Answer(id, uid, session.getId(), x, now));
        }
        BufferedImage scene = landscape();
        Area tile = new Area(new RoundRectangle2D.Double(x+7,y+10,42,42,6,6));
        tile.add(new Area(new Ellipse2D.Double(x+21,y+1,14,14)));
        tile.add(new Area(new Ellipse2D.Double(x+44,y+24,14,14)));
        tile.subtract(new Area(new Ellipse2D.Double(x+1,y+24,14,14)));
        tile.subtract(new Area(new Ellipse2D.Double(x+21,y+44,14,14)));
        BufferedImage piece = new BufferedImage(60,180,BufferedImage.TYPE_INT_ARGB);
        Graphics2D p = graphics(piece);
        p.translate(-x,0);
        p.setClip(tile);
        p.drawImage(scene,0,0,null);
        p.setClip(null);
        p.setColor(Color.WHITE);
        p.setStroke(new BasicStroke(2));
        p.draw(tile);
        p.dispose();
        Graphics2D g = graphics(scene);
        g.setColor(new Color(10,25,52,165));
        g.fill(tile);
        g.setColor(new Color(255,255,255,210));
        g.draw(tile);
        g.dispose();
        return new Images(id, png(scene), png(piece));
    }

    enum Result {
        MATCHED(null),
        INVALID("此拼图已失效，请使用新拼图验证"),
        EXPIRED("拼图已超过 2 分钟有效期，请重新验证"),
        MISSING_POSITION("未收到滑块位置，请重新拖动"),
        MISALIGNED("拼图未对齐，请重新拖动滑块");

        final String message;
        Result(String message) { this.message = message; }
    }

    static Result consume(HttpSession session, String uid, String id, Integer position) {
        synchronized (session) {
            if (!(session.getAttribute(KEY) instanceof Answer answer) || !answer.id.equals(id)) return Result.INVALID;
            session.removeAttribute(KEY);
            if (!answer.uid.equals(uid) || !answer.sessionId.equals(session.getId())) return Result.INVALID;
            if (System.currentTimeMillis() - answer.issued >= 120000) return Result.EXPIRED;
            if (position == null) return Result.MISSING_POSITION;
            return Math.abs((long) position - answer.x) <= 4 ? Result.MATCHED : Result.MISALIGNED;
        }
    }

    private static String png(BufferedImage image) throws IOException {
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(image,"png",bytes);
        return "data:image/png;base64," + Base64.getEncoder().encodeToString(bytes.toByteArray());
    }

    private static Graphics2D graphics(BufferedImage image) {
        Graphics2D g = image.createGraphics();
        g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
        return g;
    }

    private static BufferedImage landscape() {
        BufferedImage image = new BufferedImage(360,180,BufferedImage.TYPE_INT_RGB);
        Graphics2D g = graphics(image);
        boolean dusk = random.nextBoolean();
        Color sky = new Color(dusk ? 0x7668b9 : 0x409dda);
        Color light = new Color(dusk ? 0xffc2a0 : 0xe3fff7);
        g.setPaint(new GradientPaint(0,0,sky,0,110,light));
        g.fillRect(0,0,360,180);
        int sun = random.nextInt(40,320);
        g.setColor(new Color(255,249,210));
        g.fillOval(sun-17,25,34,34);
        g.setColor(new Color(255,255,255,95));
        for (int i=0;i<18;i++) g.fillRoundRect(random.nextInt(355),random.nextInt(8,74),random.nextInt(16,85),3,3,3);
        for (int layer=0;layer<3;layer++) {
            double phase = random.nextDouble()*6;
            Polygon ridge = new Polygon();
            ridge.addPoint(0,130);
            for (int i=0;i<=360;i+=4) {
                double h = Math.sin(i*.034+phase)*15 + Math.cos(i*.09+phase)*5;
                ridge.addPoint(i, 72+layer*16+(int)h+random.nextInt(4));
            }
            ridge.addPoint(360,130);
            g.setColor(new Color(24,56,100,75+layer*45));
            g.fill(ridge);
        }
        g.setPaint(new GradientPaint(0,126,light,0,180,sky.darker()));
        g.fillRect(0,126,360,54);
        g.setColor(new Color(255,255,255,130));
        for(int i=0;i<110;i++) g.fillRect(random.nextInt(360),random.nextInt(127,180),random.nextInt(3,30),1);
        g.setColor(new Color(20,45,75));
        for(int i=0;i<7;i++) {
            int x=random.nextInt(30,320), y=random.nextInt(15,60);
            g.drawPolyline(new int[]{x,x+4,x+9},new int[]{y,y+3,y-1},3);
        }
        for(int i=0;i<24;i++) {
            int x=random.nextInt(70), y=95+x+random.nextInt(25);
            if(random.nextBoolean()) x=360-x;
            for(int j=0;j<4;j++) g.fillPolygon(new int[]{x,x-7-j*2,x+7+j*2},new int[]{y+j*10,y+j*10+25,y+j*10+25},3);
        }
        g.dispose();
        return image;
    }
}
