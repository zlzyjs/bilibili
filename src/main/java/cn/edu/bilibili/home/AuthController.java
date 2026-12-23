package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpSession;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.*;

import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/auth")
class AuthController {
    private static final String USER_ID = "auth.uid";
    static final String PASSWORD_VERSION = "auth.passwordVersion";
    private static final String CSRF = "auth.csrf";
    private static final BigInteger MAX_UID = BigInteger.ONE.shiftLeft(64).subtract(BigInteger.ONE);
    private static final java.security.SecureRandom RANDOM = new java.security.SecureRandom();
    private final JdbcClient jdbc;
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder();
    private final String dummyHash = passwords.encode(UUID.randomUUID().toString());

    AuthController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/csrf")
    ResponseEntity<Map<String, String>> csrf(HttpSession session) {
        String token;
        synchronized (session) {
            token = (String) session.getAttribute(CSRF);
            if (token == null) {
                token = UUID.randomUUID().toString();
                session.setAttribute(CSRF, token);
            }
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("token", token));
    }

    @GetMapping("/me")
    ResponseEntity<?> me(HttpServletRequest request) {
        Member member = currentMember(request);
        if (member == null) return error(HttpStatus.UNAUTHORIZED, "请先登录");
        HttpSession session = request.getSession(false);
        boolean adminSession = session != null && member.uid().equals(session.getAttribute("admin.uid"));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of(
                "uid", member.uid(), "name", member.name(), "level", member.level(), "adminSession", adminSession));
    }

    @GetMapping(value = "/captcha", produces = "image/png")
    ResponseEntity<byte[]> captcha(HttpSession session) throws java.io.IOException {
        String code = String.format("%06d", RANDOM.nextInt(1000000));
        synchronized (session) {
            session.setAttribute("auth.captcha", code);
            session.setAttribute("auth.captcha.expiry", System.currentTimeMillis() + 120000);
        }
        var image = new java.awt.image.BufferedImage(120, 40, java.awt.image.BufferedImage.TYPE_INT_RGB);
        var g = image.createGraphics();
        g.setColor(java.awt.Color.WHITE); g.fillRect(0, 0, 120, 40);
        g.setFont(new java.awt.Font("SansSerif", java.awt.Font.BOLD, 23));
        for (int i = 0; i < 6; i++) {
            g.setColor(new java.awt.Color(30 + RANDOM.nextInt(100), 60 + RANDOM.nextInt(80), 100 + RANDOM.nextInt(100)));
            g.drawString(code.substring(i, i + 1), 7 + i * 18, 27 + RANDOM.nextInt(5));
        }
        for (int i = 0; i < 8; i++) {
            g.setColor(new java.awt.Color(160, 190, 210));
            g.drawLine(RANDOM.nextInt(120), RANDOM.nextInt(40), RANDOM.nextInt(120), RANDOM.nextInt(40));
        }
        g.dispose();
        var bytes = new java.io.ByteArrayOutputStream();
        javax.imageio.ImageIO.write(image, "png", bytes);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(bytes.toByteArray());
    }

    private boolean validCaptcha(HttpServletRequest request, String supplied) {
        HttpSession session = request.getSession(false);
        if (session == null) return false;
        synchronized (session) {
            Object expected = session.getAttribute("auth.captcha");
            Object expiry = session.getAttribute("auth.captcha.expiry");
            session.removeAttribute("auth.captcha");
            session.removeAttribute("auth.captcha.expiry");
            return expected instanceof String code && expiry instanceof Long until
                    && until > System.currentTimeMillis() && code.equals(supplied);
        }
    }

    @PostMapping("/register")
    ResponseEntity<?> register(@RequestBody Registration input, HttpServletRequest request) {
        if (!validCsrf(request)) return csrfError();
        if (currentMember(request) != null) return error(HttpStatus.CONFLICT, "请先退出当前账号");
        if (!validPhone(input.phone())) return error(HttpStatus.BAD_REQUEST, "请输入有效的 11 位手机号");
        if (!validCaptcha(request, input.captcha())) return error(HttpStatus.BAD_REQUEST, "验证码错误或已过期，请刷新重试");
        if (input.password() == null || !input.password().equals(input.confirmation()))
            return error(HttpStatus.BAD_REQUEST, "两次输入的密码不一致");
        String name = input.name() == null ? "" : input.name().strip();
        if (name.isEmpty() || name.codePointCount(0, name.length()) > 16
                || name.codePoints().anyMatch(Character::isISOControl)) {
            return error(HttpStatus.BAD_REQUEST, "请输入 1 至 16 个字符的昵称");
        }
        if (!validNewPassword(input.password())) {
            return error(HttpStatus.BAD_REQUEST, "密码至少 8 个字符，须包含大小写字母和数字，最多 72 个 UTF-8 字节");
        }
        ResponseEntity<?> conflict = registrationConflict(input.phone(), name);
        if (conflict != null) return conflict;
        var keys = new GeneratedKeyHolder();
        String hash = passwords.encode(input.password());
        int inserted;
        try {
            inserted = jdbc.sql("""
                    INSERT INTO usertable (Name, Password, LevelID, Phone)
                    SELECT :name, :hash, LevelID, :phone FROM userleveltable WHERE LevelName = 'Lv0'
                    """).param("phone", input.phone()).param("name", name).param("hash", hash).update(keys);
        } catch (DuplicateKeyException ex) {
            // Recheck to identify a conflict introduced by a concurrent registration.
            conflict = registrationConflict(input.phone(), name);
            return conflict != null ? conflict : error(HttpStatus.CONFLICT, "注册信息冲突，请刷新后重试");
        }
        if (inserted != 1) return error(HttpStatus.SERVICE_UNAVAILABLE, "注册暂不可用，缺少初始用户等级");
        String uid = keys.getKey().toString();
        startSession(request, uid, hash);
        return ResponseEntity.status(HttpStatus.CREATED).body(new Member(uid, name, "Lv0"));
    }

    private ResponseEntity<?> registrationConflict(String phone, String name) {
        Map<String, String> fields = new java.util.LinkedHashMap<>();
        if (jdbc.sql("SELECT COUNT(*) FROM usertable WHERE Phone=:phone")
                .param("phone", phone).query(Integer.class).single() > 0) {
            fields.put("phone", "该手机号已被使用");
        }
        if (jdbc.sql("SELECT COUNT(*) FROM usertable WHERE Name=:name")
                .param("name", name).query(Integer.class).single() > 0) {
            fields.put("name", "该昵称已被使用");
        }
        return fields.isEmpty() ? null : ResponseEntity.status(HttpStatus.CONFLICT)
                .cacheControl(CacheControl.noStore())
                .body(Map.of("message", String.join("；", fields.values()), "fieldErrors", fields));
    }

    @PostMapping("/signature")
    ResponseEntity<?> signature(@RequestBody Signature input, HttpServletRequest request) {
        if (!validCsrf(request)) return csrfError();
        Member member = currentMember(request);
        if (member == null) return error(HttpStatus.UNAUTHORIZED, "请先登录");
        String value = input.value() == null ? "" : input.value().strip();
        if (value.codePointCount(0, value.length()) > 60 || value.codePoints().anyMatch(Character::isISOControl)) {
            return error(HttpStatus.BAD_REQUEST, "个性签名最多 60 个字，且须为单行文字");
        }
        jdbc.sql("UPDATE usertable SET Signature=:signature WHERE UID=CAST(:uid AS UNSIGNED) AND AccountStatus='active'")
                .param("signature", value).param("uid", member.uid()).update();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(new Signature(value));
    }

    @PostMapping("/login")
    ResponseEntity<?> login(@RequestBody Credentials input, HttpServletRequest request) {
        if (!validCsrf(request)) return csrfError();
        if (!validCaptcha(request, input.captcha())) return error(HttpStatus.BAD_REQUEST, "验证码错误或已过期，请刷新重试");
        if (!validPhone(input.phone()) || !validPassword(input.password())) {
            return error(HttpStatus.BAD_REQUEST, "请输入有效的 11 位手机号和密码");
        }
        Account account = jdbc.sql("""
                SELECT CAST(u.UID AS CHAR) AS UID, u.Name, u.Password, u.AccountStatus, l.LevelName
                FROM usertable u JOIN userleveltable l ON l.LevelID = u.LevelID
                WHERE u.Phone = :phone
                """).param("phone", input.phone()).query((rs, row) -> new Account(
                new Member(rs.getString("UID"), rs.getString("Name"), rs.getString("LevelName")),
                rs.getString("Password"), rs.getString("AccountStatus"))).optional().orElse(null);
        boolean matched = passwords.matches(input.password(), account == null ? dummyHash : account.hash());
        if (!matched || account == null) return error(HttpStatus.UNAUTHORIZED, "手机号或密码错误");
        if (!"active".equals(account.status())) return error(HttpStatus.FORBIDDEN, "该账号已被停用");

        jdbc.sql("CALL sp_record_login_exp(CAST(:uid AS UNSIGNED))").param("uid", account.member().uid())
                .query(Integer.class).single();
        startSession(request, account.member().uid(), account.hash());
        return ResponseEntity.ok(currentMember(request));
    }

    record PhoneChange(String newPhone, String confirmation, String currentPassword) {}

    @PostMapping("/phone")
    ResponseEntity<?> changePhone(@RequestBody PhoneChange input, HttpServletRequest request) {
        if (!validCsrf(request)) return csrfError();
        Member member = currentMember(request);
        if (member == null) return error(HttpStatus.UNAUTHORIZED, "请重新登录");
        return updateOwnPhone(input, member.uid(), request.getSession(false));
    }

    ResponseEntity<?> updateOwnPhone(PhoneChange input, String uid, HttpSession session) {
        if (!validPhone(input.newPhone()))
            return error(HttpStatus.BAD_REQUEST,"请输入有效的 11 位手机号");
        if (!input.newPhone().equals(input.confirmation()))
            return error(HttpStatus.BAD_REQUEST,"两次输入的手机号不一致");

        synchronized (session) {
            long now = System.currentTimeMillis();
            if (session.getAttribute("phone.nextAttempt") instanceof Long next && next > now)
                return error(HttpStatus.TOO_MANY_REQUESTS,"操作频繁，请稍后再试");
            int attempts = session.getAttribute("phone.attempts") instanceof Integer count ? count : 0;
            if (attempts >= 5) return error(HttpStatus.TOO_MANY_REQUESTS,"验证失败次数过多，请重新登录");
            session.setAttribute("phone.nextAttempt",now+2000);
            session.setAttribute("phone.attempts",attempts+1);
        }
        var row = jdbc.sql("SELECT Phone,Password FROM usertable WHERE UID=CAST(:uid AS UNSIGNED)").param("uid",uid).query().singleRow();
        String password = input.currentPassword();
        if (!validPassword(password) || !passwords.matches(password,(String)row.get("Password")))
            return error(HttpStatus.BAD_REQUEST,"当前密码错误");
        session.removeAttribute("phone.attempts");
        if (input.newPhone().equals(row.get("Phone"))) return error(HttpStatus.BAD_REQUEST,"新手机号与当前手机号相同");
        if (jdbc.sql("SELECT COUNT(*) FROM usertable WHERE Phone=:phone").param("phone",input.newPhone()).query(Integer.class).single() > 0)
            return error(HttpStatus.CONFLICT,"该手机号已被使用");
        try {
            // A fresh BCrypt salt revokes old sessions and password grants without changing the login password.
            int changed = jdbc.sql("""
                    UPDATE usertable SET Phone=:phone, Password=:hash WHERE UID=CAST(:uid AS UNSIGNED)
                    AND AccountStatus='active' AND SHA2(Password,256)=:version
                    """).param("phone",input.newPhone()).param("hash",passwords.encode(password))
                    .param("uid",uid).param("version",session.getAttribute(PASSWORD_VERSION)).update();
            if (changed != 1) return error(HttpStatus.CONFLICT,"账号状态已变化，请重新登录");
        } catch (DuplicateKeyException ex) {
            return error(HttpStatus.CONFLICT,"该手机号已被使用");
        }
        session.invalidate();
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/security")
    ResponseEntity<?> security(HttpServletRequest request) {
        Member member = currentMember(request);
        if (member == null) return error(HttpStatus.UNAUTHORIZED, "请先登录");
        String phone = jdbc.sql("SELECT Phone FROM usertable WHERE UID=CAST(:uid AS UNSIGNED)")
                .param("uid", member.uid()).query(String.class).optional().orElse("");
        String masked = validPhone(phone) ? phone.substring(0,3) + "****" + phone.substring(7) : "未设置";
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("phone", masked));
    }

    @GetMapping("/password/puzzle")
    ResponseEntity<?> passwordPuzzle(HttpServletRequest request) throws java.io.IOException {
        Member member = currentMember(request);
        if (member == null) return error(HttpStatus.UNAUTHORIZED, "请重新登录");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(PasswordPuzzle.create(request.getSession(false), member.uid()));
    }

    record PasswordCheck(String phone, String puzzleId, Integer position) {}
    record PasswordChange(String newPassword, String confirmation, String verification) {}
    private record PasswordGrant(String uid, String sessionId, String token, long expires, String version) {}

    private static final String RECOVERY = "password.recovery";
    // Phone + puzzle recovery is only for the locally hosted classroom demo.
    @org.springframework.beans.factory.annotation.Value("${server.address:}")
    private String serverAddress;

    @PostMapping("/recovery/puzzle")
    ResponseEntity<?> recoveryPuzzle(HttpServletRequest request) throws java.io.IOException {
        if (!validCsrf(request)) return csrfError();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(PasswordPuzzle.create(request.getSession(false), RECOVERY));
    }

    @PostMapping("/recovery/verify")
    ResponseEntity<?> verifyRecovery(@RequestBody PasswordCheck input, HttpServletRequest request) {
        if (!validCsrf(request)) return csrfError();
        HttpSession session = request.getSession(false);
        if (!"127.0.0.1".equals(serverAddress) && !"::1".equals(serverAddress))
            return error(HttpStatus.FORBIDDEN, "演示找回功能仅适用于本地运行的服务");
        var result = PasswordPuzzle.consume(session, RECOVERY, input.puzzleId(), input.position());
        if (result != PasswordPuzzle.Result.MATCHED) return error(HttpStatus.BAD_REQUEST, result.message);
        if (!validPhone(input.phone())) return error(HttpStatus.BAD_REQUEST,"请输入有效的 11 位手机号");
        var account = jdbc.sql("SELECT CAST(UID AS CHAR) AS UID, Password FROM usertable WHERE Phone=:phone AND AccountStatus='active'")
                .param("phone",input.phone()).query((rs,n) -> Map.entry(rs.getString("UID"),rs.getString("Password")))
                .optional().orElse(null);
        if (account == null) return error(HttpStatus.BAD_REQUEST,"未找到可用账号，请核对手机号");
        String token = UUID.randomUUID().toString();
        session.setAttribute(RECOVERY, new PasswordGrant(account.getKey(), session.getId(), token,
                System.currentTimeMillis()+300000, passwordVersion(account.getValue())));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("verification",token));
    }

    @PostMapping("/recovery")
    ResponseEntity<?> resetPassword(@RequestBody PasswordChange input, HttpServletRequest request) {
        if (!validCsrf(request)) return csrfError();
        HttpSession session = request.getSession(false);
        if (!(session.getAttribute(RECOVERY) instanceof PasswordGrant grant))
            return error(HttpStatus.PRECONDITION_FAILED, "验证已失效，请重新验证手机号");
        return applyPassword(input, grant.uid(), session, grant);
    }

    @PostMapping("/password/verify")
    ResponseEntity<?> verifyPasswordChange(@RequestBody PasswordCheck input, HttpServletRequest request) {
        if (!validCsrf(request)) return csrfError();
        Member member = currentMember(request);
        if (member == null) return error(HttpStatus.UNAUTHORIZED, "请重新登录");
        return verifyPhone(input, member.uid(), request);
    }

    ResponseEntity<?> verifyPhone(PasswordCheck input, String uid, HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        var result = PasswordPuzzle.consume(session, uid, input.puzzleId(), input.position());
        if (result != PasswordPuzzle.Result.MATCHED) return error(HttpStatus.BAD_REQUEST, result.message);
        synchronized (session) {
            long now = System.currentTimeMillis();
            if (session.getAttribute("password.nextPhone") instanceof Long next && next > now)
                return error(HttpStatus.TOO_MANY_REQUESTS, "操作频繁，请稍后再试");
            if (session.getAttribute("password.phoneFails") instanceof Integer fails && fails >= 5)
                return error(HttpStatus.TOO_MANY_REQUESTS, "手机号验证失败次数过多，请重新登录");
            int attempts = session.getAttribute("password.phoneFails") instanceof Integer count ? count : 0;
            session.setAttribute("password.phoneFails", attempts + 1);
            session.setAttribute("password.nextPhone", now + 3000);
            session.removeAttribute("password.grant");
        }
        if (!validPhone(input.phone()) || jdbc.sql("""
                SELECT COUNT(*) FROM usertable WHERE UID=CAST(:uid AS UNSIGNED)
                AND Phone=:phone AND AccountStatus='active'
                """).param("uid", uid).param("phone", input.phone()).query(Integer.class).single() != 1)
            return error(HttpStatus.BAD_REQUEST, "手机号与当前账号不匹配，请重新输入");
        String token = UUID.randomUUID().toString();
        session.removeAttribute("password.phoneFails");
        session.setAttribute("password.grant", new PasswordGrant(uid, session.getId(), token, System.currentTimeMillis()+300000,
                (String) session.getAttribute(PASSWORD_VERSION)));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("verification", token));
    }

    @PostMapping("/password")
    ResponseEntity<?> changePassword(@RequestBody PasswordChange input, HttpServletRequest request) {
        if (!validCsrf(request)) return csrfError();
        Member member = currentMember(request);
        if (member == null) return error(HttpStatus.UNAUTHORIZED, "请重新登录");
        return updateOwnPassword(input, member.uid(), request.getSession(false));
    }

    ResponseEntity<?> updateOwnPassword(PasswordChange input, String uid, HttpSession session) {
        return applyPassword(input, uid, session, (PasswordGrant)session.getAttribute("password.grant"));
    }

    private ResponseEntity<?> applyPassword(PasswordChange input, String uid, HttpSession session, PasswordGrant grant) {
        if (grant == null || !grant.uid().equals(uid) || !grant.sessionId().equals(session.getId())
                || !grant.token().equals(input.verification()) || grant.expires() <= System.currentTimeMillis())
            return error(HttpStatus.PRECONDITION_FAILED, "验证已失效，请重新验证手机号");
        if (!validNewPassword(input.newPassword()))
            return error(HttpStatus.BAD_REQUEST, "新密码至少 8 个字符，须包含大小写字母和数字，最多 72 个 UTF-8 字节");
        if (!input.newPassword().equals(input.confirmation()))
            return error(HttpStatus.BAD_REQUEST, "两次输入的新密码不一致");
        synchronized (session) {
            long now = System.currentTimeMillis();
            if (session.getAttribute("password.nextAttempt") instanceof Long next && next > now)
                return error(HttpStatus.TOO_MANY_REQUESTS, "操作频繁，请稍后再试");
            session.setAttribute("password.nextAttempt", now + 2000);
        }
        String hash = jdbc.sql("SELECT Password FROM usertable WHERE UID=CAST(:uid AS UNSIGNED)")
                .param("uid", uid).query(String.class).single();
        if (passwords.matches(input.newPassword(), hash))
            return error(HttpStatus.BAD_REQUEST, "新密码不能与当前密码相同");
        int changed = jdbc.sql("""
                UPDATE usertable SET Password=:hash WHERE UID=CAST(:uid AS UNSIGNED)
                AND AccountStatus='active' AND SHA2(Password,256)=:version
                """).param("hash", passwords.encode(input.newPassword())).param("uid", uid)
                .param("version", grant.version()).update();
        if (changed != 1) return error(HttpStatus.CONFLICT, "账号状态已变化，请重新登录");
        session.invalidate();
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/logout")
    ResponseEntity<?> logout(HttpServletRequest request) {
        if (!validCsrf(request)) return csrfError();
        request.getSession(false).invalidate();
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/me/summary")
    ResponseEntity<?> mySummary(HttpServletRequest request) {
        Member member = currentMember(request);
        if (member == null) return error(HttpStatus.UNAUTHORIZED, "请先登录");
        MemberSummary summary = jdbc.sql("""
                SELECT u.Experience,
                  (SELECT COUNT(*) FROM relationtable r WHERE r.UID = u.UID AND r.RelationType = 0) AS following,
                  (SELECT COUNT(*) FROM relationtable r WHERE r.TargetUID = u.UID AND r.RelationType = 0) AS followers,
                  (SELECT COUNT(*) FROM videotable v WHERE v.UID = u.UID AND v.VideoStatus = 'published' AND v.VisibleStatus = 'public' AND EXISTS (SELECT 1 FROM videopendingaudittable approved_p JOIN audittable approved_a ON approved_a.TargetType=1 AND approved_a.TargetID=approved_p.PendingAuditID WHERE approved_p.VideoID=v.VideoID AND approved_a.AuditStatus=1)) AS videos,
                  (SELECT COALESCE(SUM(c.CoinChange), 0) FROM coinrecordtable c WHERE c.UID = u.UID) AS coins,
                  (SELECT COALESCE(SUM(p.BCoinAmount), 0) FROM bcoinpurchasetable p WHERE p.UID = u.UID AND p.OrderStatus = 0)
                    - (SELECT COALESCE(SUM(cc.BCoinAmount), 0) FROM bcoinconsumptiontable cc WHERE cc.UID = u.UID AND cc.OrderStatus = 0) AS bcoins,
                  (SELECT MIN(l.RequiredExperience) FROM userleveltable l WHERE l.LevelID > u.LevelID) AS nextExp
                FROM usertable u
                WHERE u.UID = CAST(:uid AS UNSIGNED) AND u.AccountStatus = 'active'
                """).param("uid", member.uid()).query((rs, row) -> new MemberSummary(
                member.uid(), member.name(), member.level(),
                rs.getLong("Experience"),
                rs.getObject("nextExp") == null ? null : rs.getLong("nextExp"),
                rs.getLong("following"), rs.getLong("followers"), rs.getLong("videos"),
                rs.getDouble("coins"), rs.getDouble("bcoins"))).optional().orElse(null);
        if (summary == null) return error(HttpStatus.UNAUTHORIZED, "请先登录");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(summary);
    }

    Member currentMember(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session == null || !(session.getAttribute(USER_ID) instanceof String uid)
                || !(session.getAttribute(PASSWORD_VERSION) instanceof String version)) return null;
        return jdbc.sql("""
                SELECT CAST(u.UID AS CHAR) AS UID, u.Name, l.LevelName
                FROM usertable u JOIN userleveltable l ON l.LevelID = u.LevelID
                WHERE u.UID = CAST(:uid AS UNSIGNED) AND u.AccountStatus = 'active'
                AND SHA2(u.Password,256)=:version
                """).param("uid", uid).param("version", version).query((rs, row) -> new Member(
                rs.getString("UID"), rs.getString("Name"), rs.getString("LevelName"))).optional().orElse(null);
    }

    // Bind the session to the exact BCrypt hash verified at login, without storing it in the session.
    static String passwordVersion(String hash) {
        try {
            return java.util.HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(hash.getBytes(StandardCharsets.UTF_8)));
        } catch (java.security.NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    void startAdminSession(HttpServletRequest request, String uid, String hash) {
        startSession(request, uid, hash);
        request.getSession().setAttribute("admin.uid", uid);
    }

    private void startSession(HttpServletRequest request, String uid, String hash) {
        HttpSession session = request.getSession();
        request.changeSessionId();
        session.setAttribute(USER_ID, uid);
        session.setAttribute(PASSWORD_VERSION, passwordVersion(hash));
        session.removeAttribute("admin.id");
        session.removeAttribute("admin.uid");
        session.removeAttribute(CSRF);
    }

    boolean validCsrf(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        String supplied = request.getHeader("X-CSRF-Token");
        return session != null && session.getAttribute(CSRF) instanceof String token
                && supplied != null && MessageDigest.isEqual(token.getBytes(StandardCharsets.UTF_8),
                supplied.getBytes(StandardCharsets.UTF_8));
    }

    static boolean validUid(String uid) {
        return uid != null && uid.matches("[1-9][0-9]{0,19}") && new BigInteger(uid).compareTo(MAX_UID) <= 0;
    }

    static boolean validPhone(String phone) {
        return phone != null && phone.matches("^1[3-9][0-9]{9}$");
    }

    private static boolean validNewPassword(String password) {
        return validPassword(password) && password.matches("(?s)^(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9]).{8,}$");
    }

    static boolean validPassword(String password) {
        return password != null && !password.isEmpty() && password.length() <= 72
                && password.getBytes(StandardCharsets.UTF_8).length <= 72;
    }

    private static ResponseEntity<?> csrfError() {
        return error(HttpStatus.FORBIDDEN, "页面会话已失效，请重试");
    }

    private static ResponseEntity<?> error(HttpStatus status, String message) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).body(Map.of("message", message));
    }

    record Registration(String phone, String name, String password, String confirmation, String captcha) {}
    record Credentials(String phone, String password, String captcha) {}
    record Signature(String value) {}
    record Member(String uid, String name, String level) {}
    record MemberSummary(String uid, String name, String level, long experience, Long nextExp,
                         long following, long followers, long videos, double coins, double bcoins) {}
    private record Account(Member member, String hash, String status) {}
}
