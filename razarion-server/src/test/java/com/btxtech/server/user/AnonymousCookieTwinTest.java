package com.btxtech.server.user;

import com.btxtech.server.model.UserEntity;
import com.btxtech.server.repository.UserRepository;
import com.btxtech.server.service.engine.LevelCrudService;
import com.btxtech.server.service.history.HistoryService;
import com.btxtech.server.service.tracking.UserActivityService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * The first requests of a page leave before the browser has a session cookie: the server can open two
 * sessions with two players, and the browser keeps the session of one and the anonymous cookie of the
 * other. On PROD 2026-12-28 the server of planet 2, which only has the cookie, took an L12 player for
 * his L1 twin and sent him back to planet 1, which sent him to planet 2 again, forever.
 */
class AnonymousCookieTwinTest {
    private final Map<String, UserEntity> rows = new HashMap<>();
    private UserService userService;

    @BeforeEach
    void setUp() {
        UserRepository userRepository = mock(UserRepository.class);
        userService = new UserService(mock(LevelCrudService.class), userRepository, null, null, null, null,
                mock(UserActivityService.class), mock(HistoryService.class));
        when(userRepository.save(any(UserEntity.class))).thenAnswer(invocation -> {
            UserEntity userEntity = invocation.getArgument(0);
            rows.put(userEntity.getUserId(), userEntity);
            return userEntity;
        });
        when(userRepository.findByUserId(anyString())).thenAnswer(invocation -> Optional.ofNullable(rows.get(invocation.<String>getArgument(0))));
        when(userRepository.findByAnonymousToken(anyString())).thenAnswer(invocation -> rows.values().stream()
                .filter(row -> invocation.getArgument(0).equals(row.getAnonymousToken())).findFirst());
    }

    @AfterEach
    void tearDown() {
        RequestContextHolder.resetRequestAttributes();
    }

    /**
     * Returns the anonymous cookie set on the answer, or null.
     */
    private String request(MockHttpSession session, String cookie, String[] userId) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setSession(session);
        if (cookie != null) {
            request.setCookies(new Cookie(UserService.ANONYMOUS_COOKIE, cookie));
        }
        MockHttpServletResponse response = new MockHttpServletResponse();
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request, response));
        userId[0] = userService.getOrCreateUserIdFromContext();
        String setCookie = response.getHeader(HttpHeaders.SET_COOKIE);
        if (setCookie == null) {
            return null;
        }
        assertTrue(setCookie.startsWith(UserService.ANONYMOUS_COOKIE + "="), setCookie);
        return setCookie.substring(UserService.ANONYMOUS_COOKIE.length() + 1, setCookie.indexOf(';'));
    }

    @Test
    void theCookieOfTheTwinIsSetRightOnTheNextRequest() {
        String[] kept = new String[1];
        String[] twin = new String[1];
        MockHttpSession keptSession = new MockHttpSession(null, "kept");
        String keptToken = request(keptSession, null, kept);
        // The parallel first request, its own session and player; the browser keeps its cookie.
        String twinToken = request(new MockHttpSession(null, "twin"), null, twin);
        assertNotEquals(kept[0], twin[0]);

        String[] next = new String[1];
        assertEquals(keptToken, request(keptSession, twinToken, next));
        assertEquals(kept[0], next[0]);
        assertEquals(kept[0], rows.values().stream().filter(row -> keptToken.equals(row.getAnonymousToken())).findFirst().orElseThrow().getUserId());
    }

    /** The key the page sets before its first request holds them together, whatever session each one has. */
    @Test
    void requestsOfOneVisitAreOnePlayer() {
        String visit = "0123456789abcdef0123456789abcdef";
        String one = visit(new MockHttpSession(null, "one"), visit);
        assertEquals(one, visit(new MockHttpSession(null, "two"), visit));
        assertNotEquals(one, visit(new MockHttpSession(null, "three"), "another-visit-of-another-browser"));
        assertNotEquals(visit(new MockHttpSession(null, "four"), "short"), visit(new MockHttpSession(null, "five"), "short"));
    }

    private String visit(MockHttpSession session, String key) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setSession(session);
        request.setCookies(new Cookie(UserService.VISIT_COOKIE, key));
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request, new MockHttpServletResponse()));
        return userService.getOrCreateUserIdFromContext();
    }

    @Test
    void aRightCookieIsNotSetAgain() {
        String[] userId = new String[1];
        MockHttpSession session = new MockHttpSession(null, "one");
        String token = request(session, null, userId);

        assertNull(request(session, token, userId));
    }

    /**
     * The cookie of a player who is gone (deleted unregistered player, another database): a new
     * player, and his cookie on the same answer. Without it the next planet's server did not know
     * him (local phone test 2026-12-28; there the gap was the transaction, which this mock does not
     * have - checked against MariaDB by hand).
     */
    @Test
    void aStaleCookieIsReplaced() {
        String[] userId = new String[1];
        String token = request(new MockHttpSession(null, "stale"), "tokenOfSomebodyGone", userId);
        assertNotEquals(null, token);
        assertNotEquals("tokenOfSomebodyGone", token);
        assertEquals(userId[0], rows.values().stream().filter(row -> token.equals(row.getAnonymousToken())).findFirst().orElseThrow().getUserId());
    }
}
