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
            widen("chargetable", "ChargeAmount");
            chargeConstraint("ck_charge_positive", "ChargeAmount > 0 AND ChargeAmount <= 999.99");
            chargeConstraint("ck_charge_price",
                    "(ChargeType = 0 AND ChargeAmount = 30.00) OR (ChargeType = 1 AND ChargeAmount >= 2.00)");
            System.out.println("[wallet-migration] done");
        } catch (Exception ex) {
            System.err.println("[wallet-migration] skip: " + ex.getMessage());
        }
    }

    private void widen(String table, String column) {
        var columns = jdbc.sql("""
                SELECT NUMERIC_PRECISION - NUMERIC_SCALE AS IntegerDigits, COLUMN_COMMENT
                FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table AND COLUMN_NAME = :column
                  AND DATA_TYPE = 'decimal'
                """).param("table", table).param("column", column)
                .query((rs, row) -> new AmountColumn(rs.getInt("IntegerDigits"), rs.getString("COLUMN_COMMENT")))
                .optional();
        if (columns.isPresent() && columns.get().integerDigits() < 4) {
            String comment = columns.get().comment().replace("\\", "\\\\").replace("'", "''");
            jdbc.sql("ALTER TABLE " + table + " MODIFY COLUMN " + column
                    + " decimal(8,2) NOT NULL COMMENT '" + comment + "'").update();
        }
    }

    private record AmountColumn(int integerDigits, String comment) {}

    private void chargeConstraint(String name, String expression) {
        var existing = jdbc.sql("""
                SELECT c.CHECK_CLAUSE
                FROM information_schema.TABLE_CONSTRAINTS t
                JOIN information_schema.CHECK_CONSTRAINTS c
                  ON c.CONSTRAINT_SCHEMA = t.CONSTRAINT_SCHEMA AND c.CONSTRAINT_NAME = t.CONSTRAINT_NAME
                WHERE t.TABLE_SCHEMA = DATABASE() AND t.TABLE_NAME = 'chargetable'
                  AND t.CONSTRAINT_TYPE = 'CHECK' AND t.CONSTRAINT_NAME = :name
                """).param("name", name).query(String.class).optional();
        if (existing.isPresent() && normalizedConstraint(existing.get()).equals(normalizedConstraint(expression))) {
            return;
        }
        String drop = existing.isPresent() ? "DROP CHECK " + name + ", " : "";
        jdbc.sql("ALTER TABLE chargetable " + drop + "ADD CONSTRAINT " + name
                + " CHECK (" + expression + ")").update();
    }

    private String normalizedConstraint(String expression) {
        return expression.replaceAll("[`\\s()]", "").toLowerCase(java.util.Locale.ROOT);
    }
}
