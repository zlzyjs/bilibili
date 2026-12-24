package cn.edu.bilibili.home;

import java.lang.reflect.Proxy;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.server.ResponseStatusException;

/** Offline authorization checks using a fake JdbcClient; never connects to a database. */
public class RemovedVideoEditCheck {
    static boolean removed = true;
    static boolean pending;
    static boolean exists = true;
    static int deletes;
    static void check(boolean value) { if (!value) throw new AssertionError(); }
    static void rejected(int status, Runnable action) {
        try { action.run(); throw new AssertionError("Expected HTTP " + status); }
        catch (ResponseStatusException error) { check(error.getStatusCode().value() == status); }
    }
    static Object proxy(Class<?> type, java.lang.reflect.InvocationHandler handler) {
        return Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type}, handler);
    }
    public static void main(String[] args) {
        var jdbc = (JdbcClient) proxy(JdbcClient.class, (client, method, values) -> {
            check(method.getName().equals("sql"));
            String sql = (String) values[0];
            boolean delete = sql.startsWith("CALL sp_delete_own_video");
            check(delete || sql.stripLeading().startsWith("SELECT CASE"));
            return proxy(JdbcClient.StatementSpec.class, (statement, operation, params) -> {
                if (operation.getName().equals("param")) return statement;
                if (operation.getName().equals("update")) {
                    check(delete); deletes++; return 1;
                }
                check(operation.getName().equals("query") && !delete);
                return proxy(JdbcClient.MappedQuerySpec.class, (query, result, ignored) -> {
                    check(result.getName().equals("optional"));
                    return exists ? Optional.of(new StudioController.OwnedVideo("cover", "video", 1, "2", null, 60, removed, pending)) : Optional.empty();
                });
            });
        });
        var auth = new AuthController(null) {
            @Override Member currentMember(jakarta.servlet.http.HttpServletRequest request) { return new Member("12", "Uploader", "Lv2"); }
            @Override boolean validCsrf(jakarta.servlet.http.HttpServletRequest request) { return true; }
        };
        var controller = new StudioController(jdbc, auth, null, null, null);
        rejected(409, () -> controller.editableVideo("12", "42"));
        rejected(409, () -> controller.editDetails("42", null));
        rejected(409, () -> controller.edit("42", new StudioController.Edit("Title", "Description"), null));
        check(controller.deleteVideo("42", null).getStatusCode().value() == 204 && deletes == 1);
        removed = false;
        check(!controller.editableVideo("12", "42").removed());
        pending = true;
        rejected(409, () -> controller.editableVideo("12", "42"));
        rejected(409, () -> controller.editDetails("42", null));
        rejected(409, () -> controller.edit("42", new StudioController.Edit("Title", "Description"), null));
        check(controller.deleteVideo("42", null).getStatusCode().value() == 204 && deletes == 2);
        pending = false;
        exists = false;
        rejected(404, () -> controller.editableVideo("12", "42"));
        check(deletes == 2);
        System.out.println("PASS: removed/pending video edit details and metadata rejected, deletion preserved, ordinary videos editable and missing/foreign videos hidden (fake JDBC only).");
    }
}
