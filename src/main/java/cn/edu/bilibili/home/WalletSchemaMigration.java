package cn.edu.bilibili.home;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
class WalletSchemaMigration implements ApplicationRunner {
    private final JdbcClient jdbc;

    WalletSchemaMigration(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        try {
            widen("bcoinpurchasetable", "PaymentAmount");
            widen("bcoinpurchasetable", "BCoinAmount");
            widen("bcoinconsumptiontable", "PaymentAmount");
            widen("bcoinconsumptiontable", "BCoinAmount");
            System.out.println("[wallet-migration] done");
        } catch (Exception ex) {
            System.err.println("[wallet-migration] skip: " + ex.getMessage());
        }
    }

    private void widen(String table, String column) {
        String type = jdbc.sql("""
                SELECT COLUMN_TYPE FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND COLUMN_NAME = :column
                """).param("table", table).param("column", column).query(String.class).optional().orElse("");
        if (type.toLowerCase().startsWith("decimal(5")) {
            jdbc.sql("ALTER TABLE " + table + " MODIFY COLUMN " + column + " decimal(8,2) NOT NULL").update();
        }
    }
}
