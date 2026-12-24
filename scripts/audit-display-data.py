"""Read-only coverage inventory for statistics, rankings and moderation samples.

Every query runs in a MySQL-enforced read-only transaction. This tool never
starts the application (startup can run migrations) and never calls routines.
"""
import importlib.util
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.stdout.reconfigure(encoding="utf-8")
spec = importlib.util.spec_from_file_location("level_audit", ROOT / "scripts/check-level-permissions.py")
level = importlib.util.module_from_spec(spec)
spec.loader.exec_module(level)
mysql_query = level.query


def query(sql):
    return mysql_query("START TRANSACTION READ ONLY;\n" + sql + ";\nROLLBACK;")


def main():
    result = {"clock": query("SELECT NOW() now, @@session.time_zone timezone")[0]}
    columns = query("""SELECT c.TABLE_NAME, c.COLUMN_NAME, c.DATA_TYPE
        FROM information_schema.columns c JOIN information_schema.tables t
        ON t.TABLE_SCHEMA=c.TABLE_SCHEMA AND t.TABLE_NAME=c.TABLE_NAME
        WHERE c.TABLE_SCHEMA=DATABASE() AND t.TABLE_TYPE='BASE TABLE'
        ORDER BY c.TABLE_NAME,c.ORDINAL_POSITION""")
    tables = sorted({c["TABLE_NAME"] for c in columns})
    result["tables"] = query(" UNION ALL ".join(
        f"SELECT '{t}' name, COUNT(*) total FROM `{t}`" for t in tables))
    sources = [
        ("注册", "usertable", "RegistrationTime", "1=1"),
        ("公开视频", "videotable", "UploadTime", "VideoStatus='published' AND VisibleStatus='public'"),
        ("有效播放", "videoplaysessiontable", "CountTime", "CountTime IS NOT NULL"),
        ("点赞", "liketable", "LikeTime", "LikeTargetType=0"),
        ("投币", "coinrecordtable", "ChangeTime", "CoinChange<0 AND VideoID IS NOT NULL"),
        ("收藏", "collectvideotable", "CollectTime", "1=1"),
        ("转发", "forwardtable", "ForwardTime", "1=1"),
        ("评论", "commenttable", "CommentTime", "CommentStatus='active'"),
        ("弹幕", "danmakutable", "SendTime", "DanmakuStatus='active'"),
        ("回复", "replytable", "ReplyTime", "1=1"),
        ("审核完成", "audittable", "AuditTime", "AuditStatus IN (1,2)"),
        ("举报", "reporttable", "ReportTime", "TargetType IN (0,1,2,3,5)"),
        ("举报处理", "reporthandletable", "HandleTime", "HandleTime IS NOT NULL"),
    ]
    result["timeCoverage"] = query(" UNION ALL ".join(f"""SELECT '{name}' name,
        COUNT(*) total, MIN({time}) earliest, MAX({time}) latest,
        SUM({time}>=CURDATE() AND {time}<=NOW()) today,
        SUM({time}>=CURDATE()-INTERVAL 6 DAY AND {time}<=NOW()) days7,
        SUM({time}>=CURDATE()-INTERVAL 29 DAY AND {time}<=NOW()) days30,
        COUNT(DISTINCT IF({time}>=CURDATE()-INTERVAL 29 DAY AND {time}<=NOW(),DATE({time}),NULL)) activeDays30
        FROM {table} WHERE {condition}""" for name, table, time, condition in sources))
    result["levels"] = query("""SELECT l.LevelName,u.AccountStatus,COUNT(*) amount
        FROM usertable u JOIN userleveltable l USING(LevelID) GROUP BY 1,2""")
    result["admins"] = query("""SELECT u.UID,u.Name,l.LevelName,u.AccountStatus,
        GROUP_CONCAT(DISTINCT r.RoleName ORDER BY r.RoleID) roles,
        MAX(r.RoleID=1 AND r.RoleStatus='active') superAdmin
        FROM usertable u JOIN userleveltable l USING(LevelID)
        JOIN userroletable ur USING(UID) JOIN roletable r USING(RoleID)
        WHERE r.RoleStatus='active' GROUP BY u.UID,u.Name,l.LevelName,u.AccountStatus""")
    result["adminPermissions"] = query("""SELECT up.UID,
        GROUP_CONCAT(DISTINCT up.PermissionID ORDER BY up.PermissionID) permissions
        FROM userrolepermissiontable up
        JOIN userroletable ur ON ur.UID=up.UID AND ur.RoleID=up.RoleID
        JOIN roletable r ON r.RoleID=ur.RoleID AND r.RoleStatus='active'
        JOIN rolepermissiontable rp ON rp.RoleID=up.RoleID AND rp.PermissionID=up.PermissionID
        GROUP BY up.UID""")
    result["auditWorkload"] = query("""SELECT ReviewerUID,TargetType,AuditStatus,COUNT(*) amount
        FROM audittable GROUP BY 1,2,3""")
    result["reportWorkload"] = query("""SELECT h.HandlerUID,r.TargetType,r.Status,COUNT(*) amount,
        COUNT(DISTINCT r.TargetID) objects FROM reporttable r
        LEFT JOIN reporthandletable h USING(ReportID) GROUP BY 1,2,3""")
    result["adminsWithoutPending"] = [admin for admin in result["admins"]
        if not any(row["ReviewerUID"] == admin["UID"] and row["AuditStatus"] == "0"
                   for row in result["auditWorkload"])
        and not any(row["HandlerUID"] == admin["UID"] and row["Status"] == "0"
                    for row in result["reportWorkload"])]
    result["creatorCoverage"] = query("""SELECT COUNT(*) creators,
        SUM(NOT EXISTS(SELECT 1 FROM chargetable c WHERE c.UPUID=u.UID)) withoutCharges,
        SUM(NOT EXISTS(SELECT 1 FROM relationtable r WHERE r.TargetUID=u.UID AND r.RelationType=0)) withoutFans
        FROM usertable u WHERE EXISTS(SELECT 1 FROM videotable v
        WHERE v.UID=u.UID AND v.VideoStatus='published')""")[0]
    result["categories"] = query("""SELECT c.CategoryID,c.CategoryName,
        COUNT(v.VideoID) videos, SUM(v.VideoStatus='published' AND v.VisibleStatus='public') publicVideos
        FROM videocategorytable c LEFT JOIN videotable v USING(CategoryID) GROUP BY 1,2""")
    result["rankIssues"] = query("""SELECT RankType,COUNT(*) issues,MAX(SettlementTime) latest
        FROM videorankissuetable GROUP BY RankType""")
    result["rankScores"] = query("""SELECT RankType,MAX(SettlementTime) latest,COUNT(*) entries,
        COUNT(DISTINCT CategoryID) categories FROM videorankscoretable GROUP BY RankType""")
    result["retention"] = query("""SELECT n,COUNT(DISTINCT u.UID) eligible,COUNT(DISTINCT p.UID) returnedUsers
        FROM usertable u CROSS JOIN (SELECT 1 n UNION ALL SELECT 7 UNION ALL SELECT 30) horizon
        LEFT JOIN videoplaysessiontable p ON p.UID=u.UID
          AND p.CountTime>=DATE(u.RegistrationTime)+INTERVAL n DAY
          AND p.CountTime<DATE(u.RegistrationTime)+INTERVAL (n+1) DAY
        WHERE u.RegistrationTime>=CURDATE()-INTERVAL 59 DAY
          AND DATE(u.RegistrationTime)+INTERVAL (n+1) DAY<=NOW() GROUP BY n""")
    # Reuse the permission matrix, but force its SQL through our read-only wrapper.
    level.query = query
    result["levelViolations"] = level.audit()
    output = ROOT / ".local/display-data-audit.json"
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({key: result[key] for key in
        ("clock", "timeCoverage", "adminsWithoutPending", "creatorCoverage", "levelViolations")},
        ensure_ascii=False, indent=2))
    print("Report:", output)


if __name__ == "__main__":
    main()
