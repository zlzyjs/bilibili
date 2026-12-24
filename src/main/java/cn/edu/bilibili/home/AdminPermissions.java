package cn.edu.bilibili.home;

import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Stable identifiers shared by API authorization and the permission editor. */
final class AdminPermissions {
    record Entry(long id, Long parent, String type, String section, String action, String name) {
        public boolean isSuperOnly(){return section.equals("roles")||section.equals("grants")||section.equals("video-list")||(section.equals("categories")&&action.equals("create"));}
    }
    static final List<Entry> CATALOG = new ArrayList<>();
    static {
        module(100,"用户管理");
        page(110,100,"users","用户列表");
        page(120,100,"profiles","资料审核","approve","通过申请","reject","退回申请");
        page(130,100,"report-users","举报用户处理","keep","保留账号","remove","禁用账号");
        module(200,"视频管理");
        page(240,200,"video-list","入站必刷管理","create","加入入站必刷","edit","编辑推荐标签","delete","移出入站必刷");
        page(210,200,"videos","视频审核","approve","通过申请","reject","退回申请");
        page(220,200,"report-videos","举报视频处理","keep","保留视频","remove","下架视频");
        page(230,200,"categories","视频分区","create","新增分区","edit","编辑分区","delete","删除分区");
        module(300,"互动管理");
        page(310,300,"report-danmaku","举报弹幕","keep","保留弹幕","remove","移除弹幕");
        page(320,300,"report-comments","举报评论","keep","保留评论","remove","移除评论");
        page(330,300,"report-replies","举报回复","keep","保留回复","remove","移除回复");
        module(400,"系统管理");
        page(410,400,"roles","角色管理","create","新增角色","edit","编辑角色资料","permissions","配置角色权限","enable","启用角色","disable","禁用角色","delete","删除角色");
        page(420,400,"grants","用户授权","assign","分配角色","revoke","撤销角色","permissions","配置个人权限");
        page(430,400,"report-types","举报类型","create","新增类型","edit","编辑类型","enable","启用类型","disable","禁用类型");
    }
    private static void module(long id,String name){CATALOG.add(new Entry(id,null,"module","","",name));}
    private static void page(long id,long parent,String section,String name,String... actions){
        CATALOG.add(new Entry(id,parent,"page",section,"",name));
        for(int i=0;i<actions.length;i+=2)CATALOG.add(new Entry(id+i/2+1,id,"action",section,actions[i],actions[i+1]));
    }
    static long id(String section,String action){return CATALOG.stream().filter(e->e.section().equals(section)&&e.action().equals(action)).findFirst().orElseThrow(()->new ResponseStatusException(HttpStatus.BAD_REQUEST,"不支持的权限操作")).id();}
    static Set<Long> normalize(Collection<Long> ids){
        Set<Long> result=new LinkedHashSet<>();
        for(Long id:ids){
            Entry e=CATALOG.stream().filter(v->Objects.equals(v.id(),id)&&!v.type().equals("module")).findFirst().orElseThrow(()->new ResponseStatusException(HttpStatus.BAD_REQUEST,"权限目录无效"));
            if(e.isSuperOnly())throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    e.section().equals("video-list")?"入站必刷管理仅限超级管理员":e.section().equals("categories")?"新增分区仅限超级管理员":"角色管理和用户授权仅限超级管理员");
            if(e.type().equals("action"))result.add(e.parent());
            result.add(id);
        }
        return result;
    }
    private AdminPermissions(){}
}
