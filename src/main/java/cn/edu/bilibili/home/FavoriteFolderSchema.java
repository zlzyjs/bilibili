package cn.edu.bilibili.home;

import jakarta.annotation.PostConstruct;
import java.sql.SQLException;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

@Component
class FavoriteFolderSchema {
    private final JdbcClient jdbc;

    FavoriteFolderSchema(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @PostConstruct
    void upgrade() {
        var optional = jdbc.sql("""
                SELECT IS_NULLABLE='YES' AND COLUMN_DEFAULT IS NULL FROM information_schema.COLUMNS
                WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='favourittable' AND COLUMN_NAME='FavoriteDescription'
                """).query(Boolean.class).optional();
        if (optional.orElse(false)) return;
        String column = "FavoriteDescription VARCHAR(200) NULL DEFAULT NULL COMMENT '收藏夹简介'";
        if (optional.isPresent()) {
            jdbc.sql("ALTER TABLE favourittable MODIFY COLUMN " + column).update();
            return;
        }
        try {
            jdbc.sql("ALTER TABLE favourittable ADD COLUMN " + column).update();
        } catch (DataAccessException ex) {
            // Another application instance can add the column after the existence check.
            if (!(ex.getMostSpecificCause() instanceof SQLException sql) || sql.getErrorCode() != 1060) throw ex;
        }
    }
}
