package cn.edu.bilibili.home;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.web.filter.ShallowEtagHeaderFilter;

@SpringBootApplication
@EnableScheduling
public class BilibiliHomeApplication {
    public static void main(String[] args) {
        SpringApplication.run(BilibiliHomeApplication.class, args);
    }

    @Bean
    FilterRegistrationBean<ShallowEtagHeaderFilter> staticEtagFilter() {
        FilterRegistrationBean<ShallowEtagHeaderFilter> registration = new FilterRegistrationBean<>(new ShallowEtagHeaderFilter());
        registration.addUrlPatterns("*.js", "*.css", "*.png", "*.jpg", "*.jpeg", "*.gif", "*.svg", "*.webp", "*.ico");
        registration.setName("staticEtagFilter");
        return registration;
    }
}
