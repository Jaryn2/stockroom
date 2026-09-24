package com.jaryn.stockroom;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;

@Configuration
class SecurityConfig {
    @Bean
    BCryptPasswordEncoder passwordEncoder() { return new BCryptPasswordEncoder(); }

    @Bean
    InMemoryUserDetailsManager users(@Value("${DEMO_PASSWORD}") String password, BCryptPasswordEncoder encoder) {
        return new InMemoryUserDetailsManager(
            User.withUsername("worker").password(encoder.encode(password)).roles("WORKER").build(),
            User.withUsername("manager").password(encoder.encode(password)).roles("MANAGER").build());
    }

    @Bean
    SecurityFilterChain security(HttpSecurity http) throws Exception {
        // Session cookies stay off JavaScript. Every write also needs a CSRF token.
        return http.authorizeHttpRequests(auth -> auth
                .requestMatchers("/api/session", "/api/health", "/", "/index.html", "/assets/**", "/favicon.svg").permitAll()
                .requestMatchers("/api/adjustments/*/review").hasRole("MANAGER")
                .anyRequest().authenticated())
            .formLogin(form -> form.loginProcessingUrl("/api/login")
                .successHandler((req, res, auth) -> res.setStatus(204))
                .failureHandler((req, res, error) -> res.sendError(401)))
            .logout(logout -> logout.logoutUrl("/api/logout").logoutSuccessHandler((req, res, auth) -> res.setStatus(204)))
            .exceptionHandling(errors -> errors.authenticationEntryPoint((req, res, err) -> res.sendError(401)))
            .build();
    }
}
