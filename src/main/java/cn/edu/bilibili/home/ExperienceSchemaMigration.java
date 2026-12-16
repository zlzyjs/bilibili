package cn.edu.bilibili.home;

import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 充电会产生新的经验记录（RewardType=3，单次经验可达金额整数），
 * 但 experiencerecordtable 原约束只允许 RewardType in (0,1,2)、ExperienceChange in (0,1,2)，
 * 且 ExperienceChange 列为 tinyint（上限 255）。应用启动时幂等地放宽这些限制。
 * 迁移失败不阻断启动：充电仍会更新 usertable.Experience，仅经验记录可能缺失。
 */
@Component
class ExperienceSchemaMigration implements ApplicationRunner {
    private final JdbcClient jdbc;

    ExperienceSchemaMigration(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        try {
            String ddl = jdbc.sql("SHOW CREATE TABLE experiencerecordtable")
                    .query((rs, row) -> rs.getString(2)).single();
            if (!checkClauseAllows(ddl, "experiencerecordtable_chk_1", "3")) {
                replaceCheck("experiencerecordtable_chk_1", "RewardType in (0,1,2,3)");
            }
            if (!checkClauseAllows(ddl, "experiencerecordtable_chk_2", "between")) {
                replaceCheck("experiencerecordtable_chk_2", "ExperienceChange between 0 and 1000");
            }
            widenColumnType();
            System.out.println("[exp-migration] done");
        } catch (Exception ex) {
            System.err.println("[exp-migration] skip: " + ex.getMessage());
        }
    }

    /** 从 SHOW CREATE TABLE 中截取该约束的定义片段，判断是否已包含目标标记（幂等）。 */
    private boolean checkClauseAllows(String ddl, String name, String marker) {
        int idx = ddl.indexOf("`" + name + "`");
        if (idx < 0) return true; // 约束不存在，视为无需改动
        int next = ddl.indexOf("CONSTRAINT", idx + 1);
        String segment = next < 0 ? ddl.substring(idx) : ddl.substring(idx, next);
        return segment.toLowerCase().contains(marker.toLowerCase());
    }

    private void replaceCheck(String name, String clause) {
        jdbc.sql("ALTER TABLE experiencerecordtable DROP CHECK " + name).update();
        jdbc.sql("ALTER TABLE experiencerecordtable ADD CONSTRAINT " + name
                + " CHECK (" + clause + ")").update();
    }

    private void widenColumnType() {
        String type = jdbc.sql("""
                SELECT COLUMN_TYPE FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA = DATABASE()
                  AND TABLE_NAME = 'experiencerecordtable'
                  AND COLUMN_NAME = 'ExperienceChange'
                """).query(String.class).optional().orElse("");
        if (type.toLowerCase().contains("tinyint")) {
            jdbc.sql("ALTER TABLE experiencerecordtable MODIFY COLUMN ExperienceChange smallint UNSIGNED NOT NULL")
                    .update();
        }
    }
}
