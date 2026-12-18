package com.btxtech.server;

import org.junit.jupiter.api.Test;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.web.socket.server.support.HttpSessionHandshakeInterceptor;

import java.util.HashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/**
 * A guest whose http session expired while his phone lay aside must get one with the handshake:
 * without its id the connection was closed with 1011 again and again (PROD, December 2026).
 */
class HandshakeSessionTest {
    @Test
    void anExpiredSessionIsReplacedByANewOne() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();

        Object sessionId = handshake(request);

        assertNotNull(sessionId);
        assertEquals(request.getSession(false).getId(), sessionId);
    }

    @Test
    void aValidSessionIsKept() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest();
        MockHttpSession session = new MockHttpSession();
        request.setSession(session);

        assertEquals(session.getId(), handshake(request));
    }

    private static Object handshake(MockHttpServletRequest request) throws Exception {
        Map<String, Object> attributes = new HashMap<>();
        RazarionServerWebSocketConfiguration.httpSessionInterceptor()
                .beforeHandshake(new ServletServerHttpRequest(request), null, null, attributes);
        return attributes.get(HttpSessionHandshakeInterceptor.HTTP_SESSION_ID_ATTR_NAME);
    }
}
