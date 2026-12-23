package cn.edu.bilibili.home;

import java.lang.reflect.Proxy;
import java.util.Map;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;

/** Offline checks using a JDBC double. No database connection or writes. */
public class RegistrationConflictCheck {
    private static Object stub(Class<?> type, boolean phoneUsed, boolean nameUsed, String sql) {
        return Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type}, (proxy, method, args) -> {
            return switch (method.getName()) {
                case "sql" -> {
                    String query = (String) args[0];
                    if (!query.startsWith("SELECT COUNT(*) FROM usertable WHERE ")) throw new AssertionError(query);
                    yield stub(method.getReturnType(), phoneUsed, nameUsed, query);
                }
                case "param" -> proxy;
                case "query" -> stub(method.getReturnType(), phoneUsed, nameUsed, sql);
                case "single" -> (sql.contains("Phone=") ? phoneUsed : nameUsed) ? 1 : 0;
                default -> throw new AssertionError("Unexpected JDBC operation: " + method.getName());
            };
        });
    }

    public static void main(String[] args) throws Exception {
        var check = AuthController.class.getDeclaredMethod("registrationConflict", String.class, String.class);
        check.setAccessible(true);
        for (boolean phoneUsed : new boolean[]{false, true}) {
            for (boolean nameUsed : new boolean[]{false, true}) {
                var jdbc = (JdbcClient) stub(JdbcClient.class, phoneUsed, nameUsed, null);
                var result = (ResponseEntity<?>) check.invoke(new AuthController(jdbc), "13800000000", "test-name");
                if (!phoneUsed && !nameUsed) {
                    if (result != null) throw new AssertionError("Unused fields must be accepted");
                    continue;
                }
                if (result.getStatusCode().value() != 409) throw new AssertionError("Expected conflict");
                var body = (Map<?, ?>) result.getBody();
                var fields = (Map<?, ?>) body.get("fieldErrors");
                if (fields.containsKey("phone") != phoneUsed || fields.containsKey("name") != nameUsed)
                    throw new AssertionError(fields);
                if (phoneUsed && !"该手机号已被使用".equals(fields.get("phone"))) throw new AssertionError(fields);
                if (nameUsed && !"该昵称已被使用".equals(fields.get("name"))) throw new AssertionError(fields);
            }
        }
        System.out.println("PASS: phone-only, nickname-only, both-used and unused registration fields.");
    }
}
