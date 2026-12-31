package com.jaryn.stockroom;

import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.time.Duration;
import java.util.function.Supplier;
import org.springframework.context.annotation.Configuration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.web.socket.*;
import org.springframework.web.socket.config.annotation.*;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.databind.ObjectMapper;

// A committed revision is both a cache namespace and a durable, coalescing
// event. Clients reload authorized snapshots, never trusting socket payloads.
@Configuration(proxyBeanMethods=false)
@EnableScheduling
@EnableWebSocket
public class BoardUpdates extends TextWebSocketHandler implements WebSocketConfigurer {
    private final Set<WebSocketSession> clients = ConcurrentHashMap.newKeySet();
    private final JdbcTemplate db;
    private final StringRedisTemplate redis;
    private final ObjectMapper mapper;
    private final boolean enabled;
    private String last = "";

    public BoardUpdates(JdbcTemplate db, StringRedisTemplate redis, ObjectMapper mapper,
                        @Value("${board.cache:false}") boolean enabled) {
        this.db=db; this.redis=redis; this.mapper=mapper; this.enabled=enabled;
    }

    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(this, "/api/live");
    }

    @Override public void afterConnectionEstablished(WebSocketSession session) throws Exception {
        if (session.getPrincipal()==null) {session.close(CloseStatus.POLICY_VIOLATION);return;}
        clients.add(session);
    }

    @Override public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        clients.remove(session);
    }

    private String revision() {
        return db.queryForObject("SELECT namespace || ':' || revision FROM board_revision WHERE id=1", String.class);
    }

    @Scheduled(fixedDelay=450)
    public void deliver() {
        if (clients.isEmpty()) return;
        String next=revision();
        if (next.equals(last)) return;
        last=next;
        for (var session:clients) {
            try { session.sendMessage(new TextMessage("refresh")); }
            catch(Exception ex) { clients.remove(session); try { session.close(); } catch(Exception ignored) {} }
        }
    }

    public Object orders(Supplier<Object> query) {
        if (!enabled) return query.get();
        String key="stockroom:orders:v1:"+revision();
        try {
            String json=redis.opsForValue().get(key);
            if(json!=null) return mapper.readTree(json);
        } catch (RuntimeException offline) {return query.get();}
        Object rows=query.get();
        try {redis.opsForValue().set(key,mapper.writeValueAsString(rows),Duration.ofSeconds(30));}
        catch (RuntimeException offline) { /* The database read already succeeded. */ }
        return rows;
    }
}
