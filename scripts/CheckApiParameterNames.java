import java.lang.annotation.Annotation;
import java.lang.reflect.*;
import java.net.*;
import java.nio.file.*;
import java.util.*;
import java.util.zip.ZipFile;

/** Inspects the packaged controllers without starting Spring or touching the database. */
public class CheckApiParameterNames {
    static final Set<String> NAMED=Set.of("RequestParam","PathVariable","RequestPart","RequestHeader","CookieValue","SessionAttribute","RequestAttribute","MatrixVariable");
    static String attribute(Annotation annotation,String name)throws Exception {
        try{return Objects.toString(annotation.annotationType().getMethod(name).invoke(annotation),"");}
        catch(NoSuchMethodException absent){return "";}
    }
    public static void main(String[] args)throws Exception {
        Path artifact=Path.of(args.length==0?"target/bilibili-home-1.0.0.jar":args[0]).toAbsolutePath();
        var failures=new ArrayList<String>();int controllers=0,parameters=0;
        URL classes=new URI("jar:"+artifact.toUri()+"!/BOOT-INF/classes/").toURL();
        try(var archive=new ZipFile(artifact.toFile());var loader=new URLClassLoader(new URL[]{classes},CheckApiParameterNames.class.getClassLoader()) {
            @Override protected Class<?> loadClass(String name,boolean resolve)throws ClassNotFoundException {
                if(!name.startsWith("cn.edu.bilibili.home."))return super.loadClass(name,resolve);
                synchronized(getClassLoadingLock(name)) {
                    Class<?> result=findLoadedClass(name);
                    if(result==null)result=findClass(name);
                    if(resolve)resolveClass(result);
                    return result;
                }
            }
        }) {
            var entries=archive.entries();
            while(entries.hasMoreElements()) {
                String entry=entries.nextElement().getName();
                if(!entry.startsWith("BOOT-INF/classes/cn/edu/bilibili/home/")||!entry.endsWith("Controller.class")||entry.contains("$"))continue;
                Class<?> controller=Class.forName(entry.substring("BOOT-INF/classes/".length(),entry.length()-6).replace('/','.'),false,loader);controllers++;
                for(Method method:controller.getDeclaredMethods())for(Parameter parameter:method.getParameters())for(Annotation annotation:parameter.getAnnotations()) {
                    if(!annotation.annotationType().getName().startsWith("org.springframework.web.bind.annotation.")||!NAMED.contains(annotation.annotationType().getSimpleName()))continue;
                    parameters++;
                    boolean explicit=!attribute(annotation,"name").isEmpty()||!attribute(annotation,"value").isEmpty();
                    boolean allValues=Map.class.isAssignableFrom(parameter.getType());
                    if(!explicit&&!allValues&&!parameter.isNamePresent())failures.add(controller.getSimpleName()+"."+method.getName()+" "+parameter.getType().getSimpleName());
                }
            }
        }
        if(controllers==0||parameters==0)throw new AssertionError("No packaged controller parameters found");
        if(!failures.isEmpty())throw new AssertionError("Missing request parameter names: "+failures);
        System.out.println("PASS: "+controllers+" packaged controllers, "+parameters+" named request parameters; no missing binding metadata.");
    }
}
