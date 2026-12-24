package cn.edu.bilibili.home;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;

/** Offline checks only: no database connection or stored data changes. */
public class StudioUploadCollectionCheck {
    static void check(boolean value, String message) {
        if (!value) throw new AssertionError(message);
    }
    static class FakeDb extends JdbcTemplate {
        int reads;
        @Override public <T> T queryForObject(String sql, Class<T> type, Object... args) {
            check(sql.startsWith("SELECT COUNT(*) FROM compilationtable"), "Only read the existing compilation table");
            check(sql.contains("CompilationID=CAST(? AS UNSIGNED) AND UID=CAST(? AS UNSIGNED)"), "Ownership must be checked");
            reads++;
            return type.cast("12".equals(args[1]) && Set.of("7", "9").contains(args[0]) ? 1 : 0);
        }
        @Override public int update(String sql, Object... args) { throw new AssertionError("Unexpected database write"); }
        @Override public void execute(String sql) { throw new AssertionError("Unexpected database command"); }
    }
    static void invalid(Runnable action) {
        try { action.run(); throw new AssertionError("Expected invalid collection rejection"); }
        catch (ResponseStatusException error) { check(error.getStatusCode().value() == 400, "Expected HTTP 400"); }
    }
    public static void main(String[] args) {
        var db = new FakeDb();
        var controller = new StudioUploadController(null, db, null, null, null, null);
        check(controller.selectedCollection("12", null, null) == null, "New upload may omit collection");
        check(controller.selectedCollection("12", "", "7") == null, "Explicit empty selection must remove the collection");
        check(controller.selectedCollection("12", "  ", "7") == null, "Blank selection must be optional");
        check(db.reads == 0, "Empty selection must not query ownership");
        check("7".equals(controller.selectedCollection("12", "7", null)), "New upload selection must be retained");
        check("9".equals(controller.selectedCollection("12", "9", "7")), "Editing must support changing collections");
        check("7".equals(controller.selectedCollection("12", null, "7")), "Older clients must retain the existing collection");
        check("9".equals(controller.selectedCollection("12", " 9 ", null)), "Whitespace must be normalized");
        invalid(() -> controller.selectedCollection("13", "7", null));
        invalid(() -> controller.selectedCollection("12", "88", null));
        invalid(() -> controller.selectedCollection("12", null, "88"));
        int reads = db.reads;
        for (String input : List.of("0", "-7", "7 OR 1=1", "abc"))
            invalid(() -> controller.selectedCollection("12", input, null));
        check(reads == db.reads, "Malformed IDs must be rejected before querying the database");
        System.out.println("PASS: optional collection, new upload, edit/change/remove, legacy clients, ownership, deleted collections and malformed IDs (offline).");
    }
}
