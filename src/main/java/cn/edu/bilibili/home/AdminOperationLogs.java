package cn.edu.bilibili.home;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.slf4j.LoggerFactory;
import java.util.Map;

/** Runs after controller transactions finish; never stores credentials or request bodies. */
@Component
class AdminOperationLogs implements HandlerInterceptor,WebMvcConfigurer {
    private final JdbcTemplate db;
    AdminOperationLogs(JdbcTemplate db){this.db=db;}
    @Override public void addInterceptors(InterceptorRegistry registry){registry.addInterceptor(this).addPathPatterns("/api/admin/**");}
    @Override public boolean preHandle(HttpServletRequest r,HttpServletResponse response,Object handler){
        var session=r.getSession(false);if(session!=null)r.setAttribute("log.operator",session.getAttribute("admin.uid"));return true;
    }
    /** Fills a natural-language template such as "启用角色「{}」（编号 #{}）" and stores it as the log description. */
    static void describe(HttpServletRequest r,String template,Object... values){
        StringBuilder text=new StringBuilder();int from=0;
        for(Object value:values){
            int at=template.indexOf("{}",from);
            if(at<0)break;
            text.append(template,from,at).append(value);
            from=at+2;
        }
        text.append(template,from,template.length());
        r.setAttribute("log.description",text.toString());
    }
    @Override public void afterCompletion(HttpServletRequest r,HttpServletResponse response,Object handler,Exception error){
        if(!java.util.Set.of("POST","PUT","PATCH","DELETE").contains(r.getMethod()))return;
        Object uid=r.getAttribute("log.operator");
        if(r.getRequestURI().equals("/api/admin/login")&&response.getStatus()<400)uid=null;
        if(uid==null){var session=r.getSession(false);if(session!=null)uid=session.getAttribute("admin.uid");}
        if(uid==null)return;
        String route=r.getRequestURI().substring("/api/admin/".length());
        String module=route.split("/")[0];
        String title=route.equals("password/verify")?"改密身份核验":Map.ofEntries(Map.entry("login","登录后台"),Map.entry("logout","退出登录"),Map.entry("password","修改登录密码"),Map.entry("phone","修改手机号"),Map.entry("profile","修改个人资料"),Map.entry("profiles","审核用户资料"),Map.entry("videos","审核视频"),Map.entry("video-list","管理入站必刷"),Map.entry("categories","管理视频分区"),Map.entry("report-types","管理举报类型"),Map.entry("access","管理角色与授权")).getOrDefault(module,"处理举报");
        Object action=r.getAttribute("log.action");
        Object described=r.getAttribute("log.description");
        String description=described!=null?described.toString():r.getMethod()+" /api/admin/"+route+(action==null?"":" · "+action);
        if(description.length()>500)description=description.substring(0,500);
        if(module.length()>80)module=module.substring(0,80);
        boolean success=error==null&&response.getStatus()<400;
        try{db.update("INSERT INTO operationlogtable(OperatorUID,OperationType,TargetType,OperationResult,OperationDescription) VALUES(?,?,?,?,?)",uid,title,module,success?1:0,description);}
        catch(org.springframework.dao.DataAccessException e){LoggerFactory.getLogger(AdminOperationLogs.class).warn("Could not persist administrator operation log for UID {}",uid);}
    }
}
