package cn.edu.bilibili.home;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import static org.springframework.http.HttpStatus.*;

/** One decision per object. Individual reports are evidence, never independent sanctions. */
final class ReportModeration {
    record Target(String table, String key, String state, String change, String terminal, String subject,
                  String sanction, int result) {
        String selectState(String id) {
            return "SELECT "+state+" FROM "+table+" WHERE "+key+"="+id;
        }
    }

    // Only these fixed identifiers and expressions are interpolated into queries.
    static Target target(int type) {
        return switch (type) {
            case 0 -> new Target("videotable","VideoID","IF(VideoStatus='published',VisibleStatus,VideoStatus)",
                    "VideoStatus='removed',VisibleStatus='private'","removed","视频","下架",2);
            case 1 -> new Target("danmakutable","DanmakuID","DanmakuStatus","DanmakuStatus='removed'","removed","弹幕","删除",1);
            case 2 -> new Target("commenttable","CommentID","CommentStatus","CommentStatus='removed'","removed","评论","删除",1);
            case 3 -> new Target("replytable","ReplyID","ReplyStatus","ReplyStatus='removed'","removed","回复","删除",1);
            case 5 -> new Target("usertable","UID","AccountStatus","AccountStatus='banned'","banned","账号","禁用",3);
            default -> throw new ResponseStatusException(BAD_REQUEST,"无效的举报对象");
        };
    }

    private final JdbcTemplate db;
    private final TransactionTemplate tx;

    ReportModeration(JdbcTemplate db, TransactionTemplate tx) {
        this.db = db;
        this.tx = tx;
    }

    record Decision(int count, String message, String reason) {}

    Decision decide(int type, Map<String,String> input, Object admin, int result, String reason) {
        Target object = target(type);
        String id = input.get("targetId");
        if (!"group".equals(input.get("scope")) || !AuthController.validUid(id)
                || !AuthController.validUid(input.get("id")) || !AuthController.validUid(input.get("pendingCount")))
            throw new ResponseStatusException(BAD_REQUEST,"请从举报列表按对象统一处理全部待处理举报");
        boolean remove = result != 0;
        if (remove && (result != object.result || !"true".equals(input.get("confirmed"))))
            throw new ResponseStatusException(BAD_REQUEST,"请核实违规情况并确认处理范围");

        return tx.execute(status -> {
            db.queryForList("SELECT RoleID FROM roletable WHERE RoleID=1 FOR UPDATE");
            if (type == 5 && remove) protectLastAdmin(id);
            String state = lockState(object,id);
            Long category=type==0?db.queryForObject("SELECT CategoryID FROM videotable WHERE VideoID=CAST(? AS UNSIGNED)",Long.class,id):null;
            Integer eligible=db.queryForObject("SELECT fn_moderator_eligible(?,?,?)",Integer.class,admin,type+2,category);
            if(eligible==null||eligible!=1)throw new ResponseStatusException(FORBIDDEN,"当前账号没有处理该事项的权限或分区授权");
            var handlers=db.queryForList("SELECT CAST(h.HandlerUID AS CHAR) FROM reporttable r JOIN reporthandletable h USING(ReportID) WHERE r.TargetType=? AND r.TargetID=CAST(? AS UNSIGNED) AND r.Status=0 ORDER BY r.ReportID FOR UPDATE",String.class,type,id);
            if(handlers.stream().anyMatch(uid->!Objects.equals(uid,admin.toString())))
                throw new ResponseStatusException(FORBIDDEN,"该举报事项未分配给你");
            if (!state.equals(input.get("targetState"))) throw conflict("对象状态已变化，请重新核实");
            boolean resolved = state.equals(object.terminal);
            if (resolved && !remove) throw conflict("对象已"+object.sanction+"，请合并结案");

            // The list supplies the latest pending ID and the count, never a client-selected subset.
            List<String> ids = db.queryForList("""
                    SELECT CAST(ReportID AS CHAR) FROM reporttable
                    WHERE TargetType=? AND TargetID=CAST(? AS UNSIGNED) AND Status=0
                    ORDER BY ReportID FOR UPDATE
                    """,String.class,type,id);
            if (ids.isEmpty() || !ids.get(ids.size()-1).equals(input.get("id"))
                    || !Integer.toString(ids.size()).equals(input.get("pendingCount")))
                throw conflict("待处理举报已变化，请重新确认处理范围");

            if (remove && !resolved) {
                int changed = db.update("UPDATE "+object.table+" SET "+object.change+
                        " WHERE "+object.key+"=CAST(? AS UNSIGNED)",id);
                if (changed != 1 || !object.terminal.equals(lockState(object,id)))
                    throw conflict("对象状态更新失败，未结案");
            }
            String note = resolved ? object.subject+"已"+object.sanction+"，本次仅合并结案。" : reason;
            // Bound statement size without splitting the transaction or modifying historical decisions.
            for (int i=0; i<ids.size(); i+=500)
                close(ids.subList(i,Math.min(i+500,ids.size())),admin,result,note);
            db.execute("CALL sp_refresh_moderation_assignments()");
            String outcome = resolved ? "已"+object.sanction+"，未重复处罚" : remove ? "已"+object.sanction : "维持原状";
            String closed = ids.size()==1 ? "已结案 1 条举报" : "已合并结案 "+ids.size()+" 条举报";
            return new Decision(ids.size(),object.subject+" #"+id+" "+outcome+"，"+closed,note);
        });
    }

    private String lockState(Target object, String id) {
        var states = db.queryForList(object.selectState("CAST(? AS UNSIGNED)")+" FOR UPDATE",String.class,id);
        if (states.size()!=1) throw conflict("举报对象不存在，未结案");
        return states.get(0);
    }

    private void close(List<String> ids, Object admin, int result, String reason) {
        String in = " AND ReportID IN ("+String.join(",",Collections.nCopies(ids.size(),"CAST(? AS UNSIGNED)"))+")";
        List<Object> args = new ArrayList<>(List.of(admin,result,reason));
        args.addAll(ids);
        int handled = db.update("UPDATE reporthandletable SET HandlerUID=?,HandleResult=?,HandleReason=?,HandleTime=NOW()"
                +" WHERE HandleResult IS NULL"+in,args.toArray());
        int closed = db.update("UPDATE reporttable SET Status=1 WHERE Status=0"+in,ids.toArray());
        if (handled!=ids.size() || closed!=ids.size()) throw conflict("举报处理记录不完整，已撤销本次操作");
    }

    private void protectLastAdmin(String id) {
        db.queryForList("SELECT RoleID FROM roletable WHERE RoleID=1 FOR UPDATE");
        var admins = db.queryForList("""
                SELECT CAST(u.UID AS CHAR) FROM userroletable ur JOIN usertable u USING(UID)
                WHERE ur.RoleID=1 AND u.AccountStatus='active' FOR UPDATE
                """,String.class);
        if (admins.size()==1 && admins.contains(id)) throw conflict("至少需要保留一位启用的超级管理员");
    }

    private static ResponseStatusException conflict(String message) {
        return new ResponseStatusException(CONFLICT,message);
    }
}
