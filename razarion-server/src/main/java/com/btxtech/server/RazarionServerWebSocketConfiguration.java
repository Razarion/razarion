package com.btxtech.server;

import com.btxtech.server.gameengine.ClientConnectionService;
import com.btxtech.shared.CommonUrl;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.server.standard.ServletServerContainerFactoryBean;
import org.springframework.web.socket.server.support.HttpSessionHandshakeInterceptor;

@Configuration
@EnableWebSocket
public class RazarionServerWebSocketConfiguration implements WebSocketConfigurer {
    // A* paths over big maps can produce >1k waypoints (one DecimalPosition per cell).
    // JSON-encoded that easily exceeds the Tomcat/Spring default of 8 KB, which closes
    // the socket with code 1009. 1 MB is plenty even for worst-case 100k-budget paths.
    private static final int MAX_TEXT_MESSAGE_BUFFER_SIZE = 1024 * 1024;
    private static final int MAX_BINARY_MESSAGE_BUFFER_SIZE = 1024 * 1024;

    private final ClientConnectionService clientConnectionService;
    private final JwtDecoder jwtDecoder;

    public RazarionServerWebSocketConfiguration(ClientConnectionService clientConnectionService,
                                                JwtDecoder jwtDecoder) {
        this.clientConnectionService = clientConnectionService;
        this.jwtDecoder = jwtDecoder;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        // The one connection of a game page, and of the recorder (ClientConnectionService)
        registry.addHandler(clientConnectionService, CommonUrl.CONNECTION_WEB_SOCKET_ENDPOINT)
                .addInterceptors(httpSessionInterceptor(), new AuthHandshakeInterceptor(jwtDecoder))
                .setAllowedOrigins("*");
    }

    /**
     * With a session of its own when the request brings none that is still valid: a guest is known by
     * his http session, and the one of a phone laid aside for half an hour has expired. The handshake
     * then came without a session id, the server closed the socket with 1011 and the page reconnected
     * at once - twice a second, for up to 22 minutes (PROD, 9 times 1.-15.12.2026). With a new session
     * UserService recognises him by his cookie.
     */
    static HttpSessionHandshakeInterceptor httpSessionInterceptor() {
        HttpSessionHandshakeInterceptor interceptor = new HttpSessionHandshakeInterceptor();
        interceptor.setCreateSession(true);
        return interceptor;
    }

    @Bean
    public ServletServerContainerFactoryBean createWebSocketContainer() {
        ServletServerContainerFactoryBean container = new ServletServerContainerFactoryBean();
        container.setMaxTextMessageBufferSize(MAX_TEXT_MESSAGE_BUFFER_SIZE);
        container.setMaxBinaryMessageBufferSize(MAX_BINARY_MESSAGE_BUFFER_SIZE);
        return container;
    }
}
