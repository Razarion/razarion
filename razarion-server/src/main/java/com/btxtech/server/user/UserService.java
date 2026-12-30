package com.btxtech.server.user;

import com.btxtech.server.gameengine.ClientGameConnectionService;
import com.btxtech.server.gameengine.ClientSystemConnectionService;
import com.btxtech.server.gameengine.ServerGameEngineControl;
import com.btxtech.server.model.RegisterResult;
import com.btxtech.server.model.Roles;
import com.btxtech.server.model.SetNameError;
import com.btxtech.server.model.SetNameResult;
import com.btxtech.server.model.UserEntity;
import com.btxtech.server.rest.CallSign;
import org.springframework.data.domain.PageRequest;
import com.btxtech.server.model.engine.InventoryArtifactCountEntity;
import com.btxtech.server.model.engine.InventoryArtifactEntity;
import com.btxtech.server.model.engine.InventoryItemEntity;
import com.btxtech.server.model.engine.LevelEntity;
import com.btxtech.server.model.engine.LevelUnlockEntity;
import com.btxtech.server.model.engine.quest.QuestConfigEntity;
import com.btxtech.server.repository.UserRepository;
import com.btxtech.server.service.engine.LevelCrudService;
import com.btxtech.server.service.engine.PlanetRouteService;
import com.btxtech.server.service.engine.QuestConfigService;
import com.btxtech.server.service.engine.ServerGameEngineService;
import com.btxtech.server.service.history.HistoryService;
import com.btxtech.server.service.tracking.UserActivityService;
import com.btxtech.shared.datatypes.UserContext;
import com.btxtech.shared.dto.GameHistoryEntry;
import com.btxtech.shared.dto.InventoryInfo;
import com.btxtech.shared.dto.UserBackendInfo;
import com.btxtech.shared.gameengine.datatypes.config.QuestConfig;
import com.btxtech.shared.gameengine.planet.BaseItemService;
import com.btxtech.shared.gameengine.planet.quest.QuestService;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.transaction.Transactional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Lazy;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collection;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.NoSuchElementException;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;
import java.util.stream.Collectors;

import static com.btxtech.server.service.PersistenceUtil.extractId;


@Service
public class UserService implements UserDetailsService {
    /**
     * How long an unregistered player keeps their base after disconnecting, see
     * {@link #cleanupDisconnectedUnregisteredUsers()}. Long enough to survive a reload or a short
     * interruption, short enough that the start region does not run out of spawn points.
     */
    private static final long UNREGISTERED_DISCONNECT_GRACE_MINUTES = 60;
    /**
     * How long an unregistered player who can be recognised again ({@link #ANONYMOUS_COOKIE}) keeps
     * level, xp, quests and unlocks after disconnecting. The base goes after the grace above all the
     * same. Measured 2026-10-05: 5.6 % come back within three days, 7.3 % within seven - and until
     * now every one of them started over at level 1.
     */
    private static final long UNREGISTERED_RETENTION_DAYS = 14;
    /**
     * Carries {@link UserEntity#getAnonymousToken()}. The http session alone forgot an unregistered
     * player after 30 idle minutes, a closed browser or a server restart.
     */
    public static final String ANONYMOUS_COOKIE = "raz_anon";
    /**
     * A random key the game page gives its browser before its first request (index.html). The http session
     * cannot hold the first requests together: several go out without one, each answer opens another, and a
     * late one replaces the session the browser had. Requests with the same key are one new visitor.
     */
    public static final String VISIT_COOKIE = "raz_visit";
    private static final int VISIT_KEY_MIN_LENGTH = 16;
    private static final int VISIT_KEY_MAX_LENGTH = 64;
    private static final Duration ANONYMOUS_COOKIE_MAX_AGE = Duration.ofDays(30);
    /**
     * For a player who saved his progress the cookie is the account, so it lives as long as a
     * browser lets one live (Chrome caps at 400 days). It is renewed on every visit either way.
     */
    private static final Duration SAVED_PROGRESS_COOKIE_MAX_AGE = Duration.ofDays(400);
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private final Logger logger = LoggerFactory.getLogger(UserService.class);
    private final Duration checkIntervalRegisteredUser = Duration.ofMinutes(30);
    private final LevelCrudService levelCrudPersistence;
    private final Map<String, Instant> lastCheckedRegisteredUsers = new ConcurrentHashMap<>();
    /**
     * httpSessionId -&gt; userId of anonymous (unregistered) players. Concurrent because it is written
     * from websocket/request threads and now also pruned from the cleanup scheduler.
     */
    private final Map<String, String> anonymousMap = new ConcurrentHashMap<>();
    /**
     * httpSessionId -&gt; the {@link #ANONYMOUS_COOKIE} token this server last gave that session. The
     * first requests of a page go out in parallel before the browser has a session cookie, so the
     * server may open two sessions with two players: the browser then keeps the session cookie of one
     * answer and the anonymous cookie of the other. This server never noticed - the session decides
     * here - but the server of the other planet only has the cookie: on PROD 2026-12-28 it took an L12
     * player for his L1 twin and sent him back, and the two servers bounced him forever. Compared on
     * every request, so a wrong cookie is set right on the next one.
     */
    private final Map<String, String> cookieTokenBySession = new ConcurrentHashMap<>();
    /**
     * Serialises the creation of anonymous players per http session - see getOrCreateUserId().
     * Striped rather than one lock per session so nothing grows with the number of sessions.
     */
    private final Object[] anonymousCreationLocks = createLocks(64);
    /** The same per {@link #VISIT_COOKIE}, always taken inside the lock of the session. */
    private final Object[] visitCreationLocks = createLocks(64);
    /** {@link #VISIT_COOKIE} -&gt; the player created for it, as long as he is in recentlyCreatedAnonymousUsers. */
    private final Map<String, String> anonymousByVisit = new ConcurrentHashMap<>();
    /**
     * Anonymous players this server created within the last minute, trusted before their row is
     * visible: the transaction that inserts it commits after the lock is released.
     */
    private static final long RECENTLY_CREATED_MILLIS = 60000;
    private final Map<String, Long> recentlyCreatedAnonymousUsers = new ConcurrentHashMap<>();
    private final UserRepository userRepository;
    private final ServerGameEngineService serverGameEngineCrudPersistence;
    private final QuestConfigService questConfigService;
    private final RegisterService registerService;
    private final PasswordEncoder passwordEncoder;
    private final UserActivityService userActivityService;
    private final HistoryService historyService;
    @Autowired
    @Lazy
    private BaseItemService baseItemService;
    @Autowired
    @Lazy
    private QuestService questService;
    @Autowired
    @Lazy
    private ServerGameEngineControl serverGameEngineControl;
    @Autowired
    @Lazy
    private ClientGameConnectionService clientGameConnectionService;
    @Autowired
    @Lazy
    private ClientSystemConnectionService clientSystemConnectionService;
    /** Which server runs which planet - the cleanup leaves the players of other planets to their server. */
    @Autowired(required = false)
    @Lazy
    private PlanetRouteService planetRouteService;
    /** For committing a new anonymous player on its own, see {@link #createAnonymousUser}. */
    @Autowired(required = false)
    private PlatformTransactionManager transactionManager;
    /** The one account that gets {@link Roles#RECORDER}; empty means there is none. */
    @Value("${razarion.recorder.email:}")
    private String recorderEmail;

    /**
     * A password account that plays and holds no role: the only kind a sign-in link by mail may
     * open - see {@link ProgressSaveService}. The admin and the recorder keep their password.
     */
    public boolean isPlayerAccount(UserEntity userEntity) {
        return !userEntity.isAdmin() && !isRecorderEmail(userEntity.getEmail());
    }

    /** The admin or the recorder: the operator's own accounts, not a player - see NtfyService. */
    public boolean isStaff(String userId) {
        if (userId == null) {
            return false;
        }
        return userRepository.findByUserId(userId)
                .map(userEntity -> !isPlayerAccount(userEntity))
                .orElse(false);
    }

    private boolean isRecorderEmail(String email) {
        return recorderEmail != null && !recorderEmail.isBlank() && recorderEmail.trim().equalsIgnoreCase(email);
    }

    void setTransactionManager(PlatformTransactionManager transactionManager) {
        this.transactionManager = transactionManager;
    }

    public UserService(LevelCrudService levelCrudPersistence,
                       UserRepository userRepository,
                       ServerGameEngineService serverGameEngineCrudPersistence,
                       QuestConfigService questConfigService,
                       RegisterService registerService,
                       PasswordEncoder passwordEncoder,
                       UserActivityService userActivityService,
                       HistoryService historyService) {
        this.levelCrudPersistence = levelCrudPersistence;
        this.userRepository = userRepository;
        this.serverGameEngineCrudPersistence = serverGameEngineCrudPersistence;
        this.questConfigService = questConfigService;
        this.registerService = registerService;
        this.passwordEncoder = passwordEncoder;
        this.userActivityService = userActivityService;
        this.historyService = historyService;
    }

    private static Object[] createLocks(int count) {
        Object[] locks = new Object[count];
        for (int i = 0; i < count; i++) {
            locks[i] = new Object();
        }
        return locks;
    }

    /** The player has a running game: his system connection is open. */
    public boolean hasOpenSystemConnection(String userId) {
        return userId != null && clientSystemConnectionService.getClientSystemConnection(userId) != null;
    }

    public static Authentication removeAnonymousAuthentication(Authentication authentication) {
        if (authentication == null
                || !authentication.isAuthenticated()
                || authentication instanceof AnonymousAuthenticationToken) {
            return null;
        }
        return authentication;
    }

    private UserBackendInfo userEntity2UserBackendInfo(UserEntity userEntity) {
        var clientSystemConnection = clientSystemConnectionService.getClientSystemConnection(userEntity.getUserId());
        var clientGameConnection = clientGameConnectionService.getClientGameConnection(userEntity.getUserId());
        var playerBase = baseItemService.getPlayerBase4UserId(userEntity.getUserId());

        UserBackendInfo userBackendInfo = new UserBackendInfo()
                .name(userEntity.getName())
                .callSign(CallSign.of(userEntity.getUserId()))
                .creationDate(userEntity.getCreationDate())
                .verificationStartedDate(userEntity.getVerificationStartedDate())
                .verificationDoneDate(userEntity.getVerificationDoneDate())
                .progressSavedDate(userEntity.getProgressSavedDate())
                .email(userEntity.getEmail())
                .userId(userEntity.getUserId())
                .levelId(extractId(userEntity.getLevel(), LevelEntity::getId))
                .levelNumber(extractId(userEntity.getLevel(), LevelEntity::getNumber))
                .xp(userEntity.getXp())
                .crystals(userEntity.getCrystals())
                .activeQuest(extractId(userEntity.getActiveQuest(), QuestConfigEntity::getId))
                .systemConnectionOpened(userEntity.getSystemConnectionOpened() != null ? Date.from(userEntity.getSystemConnectionOpened().atZone(ZoneId.systemDefault()).toInstant()) : null)
                .systemConnectionClosed(userEntity.getSystemConnectionClosed() != null ? Date.from(userEntity.getSystemConnectionClosed().atZone(ZoneId.systemDefault()).toInstant()) : null)
                .systemConnectionOpen(clientSystemConnection != null)
                .systemConnectionLastMessageSent(clientSystemConnection != null ? clientSystemConnection.getLastMessageSent() : null)
                .systemConnectionLastMessageReceived(clientSystemConnection != null ? clientSystemConnection.getLastMessageReceived() : null)
                .gameConnectionOpen(clientGameConnection != null)
                .gameConnectionLastMessageSent(clientGameConnection != null ? clientGameConnection.getLastMessageSent() : null)
                .gameConnectionLastMessageReceived(clientGameConnection != null ? clientGameConnection.getLastMessageReceived() : null);
        if (userEntity.getCompletedQuestIds() != null && !userEntity.getCompletedQuestIds().isEmpty()) {
            userBackendInfo.completedQuestIds(userEntity.getCompletedQuest().stream().map(QuestConfigEntity::getId).collect(Collectors.toList()));
        }
        if (userEntity.getLevelUnlockEntities() != null && !userEntity.getLevelUnlockEntities().isEmpty()) {
            userBackendInfo.unlockedIds(userEntity.getLevelUnlockEntities().stream().map(LevelUnlockEntity::getId).collect(Collectors.toList()));
        }
        if (playerBase != null) {
            userBackendInfo.setBaseId(playerBase.getBaseId());
        }
        userBackendInfo.setPlanetId(planetId(userEntity));
        // No game history here: it is one Mongo query per user, and the table shows it only in the
        // expanded row. The panel asks for it when a row is opened.
        return userBackendInfo;
    }

    /** The planet of the player's level, null where there is only one. */
    private Integer planetId(UserEntity userEntity) {
        if (planetRouteService == null || !planetRouteService.isConfigured() || userEntity.getLevel() == null) {
            return null;
        }
        return planetRouteService.planetId4Level(userEntity.getLevel().getId());
    }

    @Override
    @Transactional
    public UserDetails loadUserByUsername(String username) throws UsernameNotFoundException {
        var userEntity = userRepository.findByEmail(username).orElseThrow();

        return new UserDetails() {

            @Override
            public Collection<? extends GrantedAuthority> getAuthorities() {
                if (userEntity.isAdmin()) {
                    return List.of(new SimpleGrantedAuthority(Roles.ADMIN));
                } else if (isRecorderEmail(userEntity.getEmail())) {
                    return List.of(new SimpleGrantedAuthority(Roles.RECORDER));
                } else {
                    return List.of();
                }
            }

            @Override
            public String getPassword() {
                return userEntity.getPasswordHash();
            }

            @Override
            public String getUsername() {
                return userEntity.getEmail();
            }
        };
    }

    @Transactional
    public String getUserIdByEmail(String email) {
        try {
            return userRepository.findByEmail(email)
                    .map(UserEntity::getUserId)
                    .orElseThrow(() -> new UsernameNotFoundException(email));
        } catch (UsernameNotFoundException e) {
            logger.warn(e.getMessage(), e);
            throw e;
        }
    }

    /**
     * Current HTTP session id from the request bound to this thread, or {@code null} when there is
     * no request context (e.g. game-engine thread). Does not create a session (getSession(false)).
     */
    public String currentHttpSessionId() {
        ServletRequestAttributes attr = (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
        if (attr != null) {
            HttpSession session = attr.getRequest().getSession(false);
            if (session != null) {
                return session.getId();
            }
        }
        return null;
    }

    /**
     * The HTTP session id, creating the session when the request has none. For callers that need
     * something to join on later without wanting a player invented for them - see
     * {@link #getUserIdFromContextOrNull()}.
     */
    public String getOrCreateHttpSessionId() {
        ServletRequestAttributes attr = (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
        if (attr == null) {
            return null;
        }
        HttpSession session = attr.getRequest().getSession(true);
        return session != null ? session.getId() : null;
    }

    /**
     * Who this request belongs to, or {@code null} when nobody is known yet. The counterpart of
     * {@link #getOrCreateUserIdFromContext()} for callers that only observe: tracking.
     * <p>
     * Creating a player for an observation invents one. The game page reports its first startup
     * task from the plain page script, before the Angular app has attached the login token, so
     * that request looks like a first-time visitor even when a registered player is starting - and
     * the server answered it with a brand new anonymous user. The history then showed the attempt
     * under that throwaway id: no name, level 1, no base, no quests, for a player who had all four.
     */
    @Transactional
    public String getUserIdFromContextOrNull() {
        Authentication authentication = removeAnonymousAuthentication(
                SecurityContextHolder.getContext().getAuthentication());
        if (authentication != null) {
            try {
                return getUserIdByEmail(authentication.getName());
            } catch (UsernameNotFoundException e) {
                return null;
            }
        }
        String httpSessionId = currentHttpSessionId();
        if (httpSessionId == null) {
            return null;
        }
        String userId = anonymousMap.get(httpSessionId);
        if (userId == null) {
            // A returning player before his first game request of this visit.
            UserEntity returning = findReturningAnonymousUser(readAnonymousCookie());
            return returning != null ? returning.getUserId() : null;
        }
        // A dead id says less than nothing here - the row would name a player that no longer exists.
        return userRepository.findByUserId(userId).isPresent() ? userId : null;
    }

    /**
     * Not transactional, and neither are {@link #getUserContextFromContext()} and
     * {@link #getOrCreateUserId(Authentication, String, String)}: a new player is committed in a transaction of
     * its own, and inside a surrounding one that took a second database connection while the request held its
     * first. Five new visitors at once held all ten connections and waited for more - HTTP 500 for everybody
     * for a minute (PROD 2026-12-29). Now the transactions follow each other on one connection.
     */
    public String getOrCreateUserIdFromContext() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        authentication = removeAnonymousAuthentication(authentication);
        ServletRequestAttributes attr = (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
        String httpSessionId = null;
        if (attr != null) {
            HttpServletRequest request = attr.getRequest();
            HttpSession session = request.getSession(true);
            if (session != null) {
                httpSessionId = session.getId();
            }
        }
        if (authentication == null && httpSessionId == null) {
            throw new IllegalStateException("authentication and httpSessionId is null");
        }
        if (authentication != null) {
            return getOrCreateUserId(authentication, httpSessionId);
        }
        // First request of this http session: the player is either new or coming back, and in both
        // cases the cookie has to be (re)issued - a new token, or another 30 days for the old one.
        boolean firstOfSession = !anonymousMap.containsKey(httpSessionId);
        String cookie = readAnonymousCookie();
        String userId = getOrCreateUserId(null, httpSessionId, cookie);
        String given = cookieTokenBySession.get(httpSessionId);
        // given == null: this session has not had its cookie yet - the first try can come to nothing
        // (response already sent), and then it has to be the next request.
        if (firstOfSession || given == null || !given.equals(cookie)) {
            writeAnonymousCookie(attr, userId);
        }
        return userId;
    }

    private String readAnonymousCookie() {
        ServletRequestAttributes attr = (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
        return attr != null ? readAnonymousCookie(attr.getRequest()) : null;
    }

    public static String readAnonymousCookie(HttpServletRequest request) {
        return readCookie(request, ANONYMOUS_COOKIE);
    }

    private static String readVisitKey() {
        ServletRequestAttributes attr = (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
        String key = attr != null ? readCookie(attr.getRequest(), VISIT_COOKIE) : null;
        return key != null && key.length() >= VISIT_KEY_MIN_LENGTH && key.length() <= VISIT_KEY_MAX_LENGTH ? key : null;
    }

    private static String readCookie(HttpServletRequest request, String name) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return null;
        }
        for (Cookie cookie : cookies) {
            if (name.equals(cookie.getName()) && cookie.getValue() != null && !cookie.getValue().isBlank()) {
                return cookie.getValue();
            }
        }
        return null;
    }

    /**
     * This browser stops being anybody: the http session lets go of its player and ends. The player
     * himself stays - a saved one can come back by his link - only this browser no longer leads to
     * him. See FreshStartController, which clears the cookie and the storage along with it.
     */
    public void forgetBrowser(HttpServletRequest request) {
        jakarta.servlet.http.HttpSession session = request.getSession(false);
        if (session == null) {
            return;
        }
        String httpSessionId = session.getId();
        synchronized (anonymousCreationLocks[Math.floorMod(httpSessionId.hashCode(), anonymousCreationLocks.length)]) {
            anonymousMap.remove(httpSessionId);
            cookieTokenBySession.remove(httpSessionId);
        }
        try {
            session.invalidate();
        } catch (IllegalStateException e) {
            // Invalidated already.
        }
    }

    /** Joins the caller's transaction or runs in one of its own. Without a transaction manager (unit tests) plain. */
    private <T> T inTransaction(Supplier<T> work) {
        if (transactionManager == null) {
            return work.get();
        }
        return new TransactionTemplate(transactionManager).execute(status -> work.get());
    }

    private UserEntity findUserInOwnTransaction(String userId) {
        if (transactionManager == null) {
            return userRepository.findByUserId(userId).orElse(null);
        }
        TransactionTemplate transactionTemplate = new TransactionTemplate(transactionManager);
        transactionTemplate.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
        transactionTemplate.setReadOnly(true);
        return transactionTemplate.execute(status -> userRepository.findByUserId(userId).orElse(null));
    }

    private void writeAnonymousCookie(ServletRequestAttributes attr, String userId) {
        HttpServletResponse response = attr != null ? attr.getResponse() : null;
        if (response == null || response.isCommitted()) {
            return;
        }
        // Read in a transaction of its own. A player just created by createAnonymousUser() is committed,
        // but the caller's transaction does not see him if it read before (MariaDB repeatable read):
        // a browser with the cookie of a player who is gone looked that token up first, found nobody,
        // got a new player - and no cookie, because here the new row was not there. On the next
        // planet's server he was a stranger and started on level 1 (local phone test 2026-12-28).
        UserEntity userEntity = findUserInOwnTransaction(userId);
        String token = userEntity != null ? userEntity.getAnonymousToken() : null;
        if (token == null) {
            return;
        }
        Duration maxAge = userEntity.getProgressSavedDate() != null ? SAVED_PROGRESS_COOKIE_MAX_AGE : ANONYMOUS_COOKIE_MAX_AGE;
        jakarta.servlet.http.HttpSession session = attr.getRequest().getSession(false);
        if (session != null) {
            cookieTokenBySession.put(session.getId(), token);
        }
        response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(ANONYMOUS_COOKIE, token)
                .httpOnly(true)
                .secure(attr.getRequest().isSecure())
                .sameSite("Lax")
                .path("/")
                .maxAge(maxAge)
                .build()
                .toString());
    }

    /**
     * Makes this browser the given unregistered player from the next request on: the http session
     * points at him and the cookie carries his token - what opening a save or sign-in link does,
     * see {@link ProgressSaveService#useLink}. Whoever this session was before stays behind and is
     * cleaned up like any player who left.
     */
    @Transactional
    public void adoptPlayer(String userId) {
        ServletRequestAttributes attr = (ServletRequestAttributes) RequestContextHolder.getRequestAttributes();
        if (attr == null) {
            return;
        }
        userRepository.applyAnonymousTokenIfMissing(userId, newAnonymousToken());
        String httpSessionId = attr.getRequest().getSession(true).getId();
        synchronized (anonymousCreationLocks[Math.floorMod(httpSessionId.hashCode(), anonymousCreationLocks.length)]) {
            anonymousMap.put(httpSessionId, userId);
        }
        writeAnonymousCookie(attr, userId);
    }

    /**
     * The unregistered player the cookie names, or {@code null}. A player who registered since keeps
     * the token in his row but is no longer anonymous - he comes back through his login.
     */
    private UserEntity findReturningAnonymousUser(String anonymousToken) {
        if (anonymousToken == null) {
            return null;
        }
        return userRepository.findByAnonymousToken(anonymousToken)
                .filter(userEntity -> userEntity.createRegisterState() == UserContext.RegisterState.UNREGISTERED)
                .orElse(null);
    }

    /**
     * One anonymous player per http session, also when the page asks several things at once.
     * <p>
     * The game page fires its first requests in parallel - the cold game context, startup tracking,
     * the first-interaction beacon - before the session has a player. Each one found no mapping and
     * created its own, the last put won, and the answers already sent carried the others. Measured
     * on PROD 2026-09-11..18: of 1180 new players, 37 placed their base and never got a quest; 26 of
     * them had more than one user id in their startup session, against 4 of the 1142 who got one.
     * The client knew itself under one id and its base under another, so the base was a friend's -
     * the builder yellow and unselectable, no quest ever activated - until a reload.
     */
    public String getOrCreateUserId(Authentication auth, String httpSessionId) {
        return getOrCreateUserId(auth, httpSessionId, null);
    }

    /**
     * @param anonymousToken the value of {@link #ANONYMOUS_COOKIE}, if the request carried one
     */
    public String getOrCreateUserId(Authentication auth, String httpSessionId, String anonymousToken) {
        Authentication login = removeAnonymousAuthentication(auth);
        if (login != null) {
            return inTransaction(() -> getUserIdByEmail(login.getName()));
        }
        synchronized (anonymousCreationLocks[Math.floorMod(httpSessionId.hashCode(), anonymousCreationLocks.length)]) {
            return getOrCreateAnonymousUserId(httpSessionId, anonymousToken);
        }
    }

    private String getOrCreateAnonymousUserId(String httpSessionId, String anonymousToken) {
        String known = inTransaction(() -> findAnonymousUserId(httpSessionId, anonymousToken));
        if (known != null) {
            return known;
        }
        String visitKey = readVisitKey();
        if (visitKey == null) {
            return createAndRememberAnonymousUser(httpSessionId);
        }
        synchronized (visitCreationLocks[Math.floorMod(visitKey.hashCode(), visitCreationLocks.length)]) {
            String sameVisit = anonymousByVisit.get(visitKey);
            if (sameVisit != null && isRecentlyCreated(sameVisit)) {
                anonymousMap.put(httpSessionId, sameVisit);
                return sameVisit;
            }
            String anonymousUserId = createAndRememberAnonymousUser(httpSessionId);
            anonymousByVisit.values().removeIf(userId -> !isRecentlyCreated(userId));
            anonymousByVisit.put(visitKey, anonymousUserId);
            return anonymousUserId;
        }
    }

    private String createAndRememberAnonymousUser(String httpSessionId) {
        String anonymousUserId = createAnonymousUser(httpSessionId);
        anonymousMap.put(httpSessionId, anonymousUserId);
        long now = System.currentTimeMillis();
        recentlyCreatedAnonymousUsers.values().removeIf(createdAt -> now - createdAt > RECENTLY_CREATED_MILLIS);
        recentlyCreatedAnonymousUsers.put(anonymousUserId, now);
        return anonymousUserId;
    }

    /** The player of this http session or of the cookie, or {@code null} for a new visitor. */
    private String findAnonymousUserId(String httpSessionId, String anonymousToken) {
        String userId = anonymousMap.get(httpSessionId);
        if (userId != null) {
            // Created a moment ago by a request of the same page: its transaction may not have
            // committed yet, so the row is not visible here - but the player exists.
            if (isRecentlyCreated(userId) || userRepository.findByUserId(userId).isPresent()) {
                return userId;
            }
            // The user is gone but the HTTP session outlived it - cleanupDisconnectedUnregisteredUsers()
            // deletes an unregistered player once nothing can bring him back, while the browser tab
            // may stay open. Handing the dead id out anyway is what produced the reconnect storm of
            // 2026-08-01: onClientSystemConnectionOpened() threw, the socket closed with 1011, the
            // client reconnected at once and the whole thing repeated 9373 times from a single tab.
            // Recovering here rather than at the call sites covers every way a user can disappear.
            logger.info("Anonymous user {} no longer exists, issuing a new one for the http session", userId);
            anonymousMap.remove(httpSessionId);
        }
        UserEntity returning = findReturningAnonymousUser(anonymousToken);
        if (returning != null) {
            logger.info("Anonymous user {} is back on level {}", returning.getUserId(),
                    returning.getLevel() != null ? returning.getLevel().getNumber() : null);
            historyService.onAnonymousUserReturned(returning, httpSessionId);
            anonymousMap.put(httpSessionId, returning.getUserId());
            return returning.getUserId();
        }
        return null;
    }

    private boolean isRecentlyCreated(String userId) {
        Long createdAt = recentlyCreatedAnonymousUsers.get(userId);
        return createdAt != null && System.currentTimeMillis() - createdAt <= RECENTLY_CREATED_MILLIS;
    }

    /**
     * Drops the http-session mappings pointing at a deleted user. {@link #getOrCreateUserId} would
     * recover without this, but the map is never otherwise pruned - it held one entry per http session
     * ever seen, which only stayed bounded as long as the pod was evicted daily.
     */
    private void forgetAnonymousSessions(String userId) {
        if (userId != null) {
            anonymousMap.values().removeIf(userId::equals);
            cookieTokenBySession.keySet().retainAll(anonymousMap.keySet());
            recentlyCreatedAnonymousUsers.remove(userId);
        }
    }

    /**
     * Commits the new player before the id leaves the creation lock.
     * <p>
     * Saved in the caller's transaction, the row stayed invisible until that request finished, while
     * a parallel request of the same page already had the id from {@link #anonymousMap}. The cold
     * game context asked the database for it, found nothing and answered HTTP 500 - the game gave up
     * on its first screen. All 15 such 500s on PROD 2026-09-20..27 came 0.2 to 1.6 s after the
     * USER_CREATED of that very visitor. Without a transaction manager (unit tests) it saves as before.
     */
    private String createAnonymousUser(String httpSessionId) {
        String userId;
        if (transactionManager != null) {
            TransactionTemplate transactionTemplate = new TransactionTemplate(transactionManager);
            transactionTemplate.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
            userId = transactionTemplate.execute(status -> saveNewAnonymousUser());
        } else {
            userId = saveNewAnonymousUser();
        }
        userActivityService.onUserCreated(userId, httpSessionId);
        return userId;
    }

    private String saveNewAnonymousUser() {
        var userEntity = new UserEntity();
        userEntity.setUserId(UUID.randomUUID().toString());
        userEntity.setAnonymousToken(newAnonymousToken());
        userEntity.setLevel(levelCrudPersistence.getStarterLevel());
        userEntity.setCreationDate(new Date());
        return userRepository.save(userEntity).getUserId();
    }

    private static String newAnonymousToken() {
        byte[] bytes = new byte[32];
        SECURE_RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public UserContext getUserContextFromContext() {
        var userId = getOrCreateUserIdFromContext();
        return inTransaction(() -> getUserContext(userId));
    }

    public UserContext getUserContext(String userId) {
        return userRepository.findByUserId(userId)
                .orElseThrow(() -> new NoSuchElementException("No user " + userId))
                .toUserContext();
    }

    @Transactional
    public UserContext getUserContextTransactional(String userId) {
        return getUserContext(userId);
    }

    @Transactional
    public void persistLevel(String userId, LevelEntity newLevel) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        userEntity.setLevel(newLevel);
        userRepository.save(userEntity);
    }

    @Transactional
    public QuestConfig getAndSaveNewQuest(String userId) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        if (userEntity.getActiveQuest() == null) {
            QuestConfigEntity newQuest = serverGameEngineCrudPersistence.getQuest4LevelAndIgnoreCompleted(userEntity.getLevel(), userEntity.getCompletedQuestIds());
            userEntity.setActiveQuest(newQuest);
            userRepository.save(userEntity);
            if (newQuest != null) {
                return newQuest.toQuestConfig();
            }
        }
        return null;
    }

    @Transactional
    public void setActiveQuest(String userId, int questId) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        userEntity.setActiveQuest(questConfigService.getEntity(questId));
        userRepository.save(userEntity);
    }

    @Transactional
    public QuestConfig findActiveQuestConfig4CurrentUser(String userId) {
        return getActiveQuest(userId);
    }

    @Transactional
    public void persistXp(String userId, int xp) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        userEntity.setXp(xp);
        userRepository.save(userEntity);
    }

    @Transactional
    public void addCompletedServerQuest(String userId, QuestConfig questConfig) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        userEntity.addCompletedQuest(questConfigService.getEntity(questConfig.getId()));
        userEntity.setActiveQuest(null);
        userRepository.save(userEntity);
    }

    @Transactional
    public List<Integer> findActivePassedQuestId(String userId) {
        List<Integer> ids = new ArrayList<>();
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        if (userEntity.getActiveQuest() != null) {
            ids.add(userEntity.getActiveQuest().getId());
        }
        List<Integer> completedIds = userEntity.getCompletedQuestIds();
        if (completedIds != null) {
            ids.addAll(completedIds);
        }
        return ids;
    }

    @Transactional
    public QuestConfig getActiveQuest(String userId) {
        QuestConfigEntity questConfigEntity = userRepository.findByUserId(userId).orElseThrow().getActiveQuest();
        if (questConfigEntity != null) {
            return questConfigEntity.toQuestConfig();
        }
        return null;
    }

    /**
     * All users that currently have a persisted active quest, mapped userId -> QuestConfig.
     * Used on planet (re)start to re-register the live quest-progress conditions, which only live
     * in-memory in {@code QuestService.progressMap} and are otherwise lost after a restart.
     */
    @Transactional
    public Map<String, QuestConfig> findActiveQuests4Users() {
        Map<String, QuestConfig> result = new HashMap<>();
        userRepository.findAll().forEach(userEntity -> {
            QuestConfigEntity activeQuest = userEntity.getActiveQuest();
            if (activeQuest != null && userEntity.getUserId() != null) {
                result.put(userEntity.getUserId(), activeQuest.toQuestConfig());
            }
        });
        return result;
    }

    /** The id of the user's active quest, or null. For the recorder, which needs no more of it. */
    @Transactional
    public Integer findActiveQuestId(String userId) {
        return userRepository.findByUserId(userId)
                .map(UserEntity::getActiveQuest)
                .map(QuestConfigEntity::getId)
                .orElse(null);
    }

    @Transactional
    public void clearActiveQuest(String userId) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        userEntity.setActiveQuest(null);
        userRepository.save(userEntity);
    }

    @Transactional
    public Collection<Integer> unlockedEntityIds(String userId) {
        var unlocks = userRepository.findByUserId(userId).orElseThrow().getLevelUnlockEntities();
        if (unlocks != null) {
            return unlocks.stream()
                    .map(LevelUnlockEntity::getId)
                    .collect(Collectors.toList());
        } else {
            return null;
        }
    }

    @Transactional
    public void persistCrystals(String userId, int crystals) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        userEntity.setCrystals(crystals);
        userRepository.save(userEntity);
    }

    @Transactional
    public void persistAddCrystals(String userId, int crystals) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        userEntity.addCrystals(crystals);
        userRepository.save(userEntity);
    }

    @Transactional
    public void persistAddInventoryItem(String userId, InventoryItemEntity inventoryItemEntity) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        userEntity.addInventoryItem(inventoryItemEntity);
        userRepository.save(userEntity);
    }

    @Transactional
    public void persistRemoveInventoryItem(String userId, InventoryItemEntity inventoryItemEntity) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        userEntity.removeInventoryItem(inventoryItemEntity);
        userRepository.save(userEntity);
    }

    @Transactional
    public void persistAddInventoryArtifact(String userId, InventoryArtifactEntity inventoryArtifactEntity) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        userEntity.addInventoryArtifact(inventoryArtifactEntity);
        userRepository.save(userEntity);
    }

    /**
     * Buy an inventory item for crystals. Returns false if the user has too few crystals.
     */
    @Transactional
    public boolean buyInventoryItem(String userId, InventoryItemEntity inventoryItemEntity) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        Integer crystalCost = inventoryItemEntity.getCrystalCost();
        if (crystalCost == null || crystalCost > userEntity.getCrystals()) {
            return false;
        }
        userEntity.removeCrystals(crystalCost);
        userEntity.addInventoryItem(inventoryItemEntity);
        userRepository.save(userEntity);
        return true;
    }

    /**
     * Buy an artifact for crystals. Returns false if the user has too few crystals.
     */
    @Transactional
    public boolean buyInventoryArtifact(String userId, InventoryArtifactEntity inventoryArtifactEntity) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        Integer crystalCost = inventoryArtifactEntity.getCrystalCost();
        if (crystalCost == null || crystalCost > userEntity.getCrystals()) {
            return false;
        }
        userEntity.removeCrystals(crystalCost);
        userEntity.addInventoryArtifact(inventoryArtifactEntity);
        userRepository.save(userEntity);
        return true;
    }

    /**
     * Assemble an inventory item from the artifacts the user owns (workshop). Consumes the
     * required artifacts and adds the item to the user's inventory. Returns false if the user
     * does not own the required artifact set.
     */
    @Transactional
    public boolean assembleInventoryItem(String userId, InventoryItemEntity inventoryItemEntity) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        List<InventoryArtifactCountEntity> costs = inventoryItemEntity.getInventoryArtifactCosts();
        if (costs == null || costs.isEmpty()) {
            return false;
        }
        List<InventoryArtifactEntity> owned = userEntity.getInventoryArtifacts();
        if (owned == null) {
            return false;
        }
        Map<Integer, Long> ownedCount = owned.stream()
                .collect(Collectors.groupingBy(InventoryArtifactEntity::getId, Collectors.counting()));
        for (InventoryArtifactCountEntity cost : costs) {
            Integer artifactId = cost.getInventoryArtifact().getId();
            if (ownedCount.getOrDefault(artifactId, 0L) < cost.getCount()) {
                return false;
            }
        }
        for (InventoryArtifactCountEntity cost : costs) {
            Integer artifactId = cost.getInventoryArtifact().getId();
            int toRemove = cost.getCount();
            for (var it = owned.iterator(); toRemove > 0 && it.hasNext(); ) {
                if (artifactId.equals(it.next().getId())) {
                    it.remove();
                    toRemove--;
                }
            }
        }
        userEntity.addInventoryItem(inventoryItemEntity);
        userRepository.save(userEntity);
        return true;
    }

    @Transactional
    public void setCompletedQuest(String userId, List<Integer> completedQuestIds) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        userEntity.setCompletedQuest(completedQuestIds.stream().map(questId -> {
            QuestConfigEntity questConfigEntity = questConfigService.getEntity(questId);
            if (questConfigEntity == null) {
                throw new IllegalArgumentException("No QuestConfigEntity for id: " + questId);
            }
            return questConfigEntity;
        }).collect(Collectors.toList()));
        userRepository.save(userEntity);
    }

    @Transactional
    public void setUnlocked(String userId, List<Integer> unlockedIds) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        userEntity.setLevelUnlockEntities(unlockedIds.stream().map(unlockedId -> {
            LevelUnlockEntity levelUnlockEntity = levelCrudPersistence.readLevelUnlockEntity(unlockedId);
            if (levelUnlockEntity == null) {
                throw new IllegalArgumentException("No LevelUnlockEntity for id: " + unlockedId);
            }
            return levelUnlockEntity;
        }).collect(Collectors.toList()));
        userRepository.save(userEntity);
    }

    @Transactional
    public InventoryInfo readInventoryInfo(String userId) {
        return userRepository.findByUserId(userId).orElseThrow().toInventoryInfo();
    }

    @Transactional
    public int readCrystals(String userId) {
        return userRepository.findByUserId(userId).orElseThrow().getCrystals();
    }

    @Transactional
    public void persistUnlockViaCrystals(String userId, int levelUnlockEntityId) {
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        LevelUnlockEntity levelUnlockEntity = levelCrudPersistence.readLevelUnlockEntity(levelUnlockEntityId);
        if (levelUnlockEntity.getCrystalCost() > userEntity.getCrystals()) {
            throw new IllegalArgumentException("User does not have enough crystals to unlock LevelUnlockEntity. User id: " + userEntity.getId() + " LevelUnlockEntity id: " + levelUnlockEntity.getId());
        }
        userEntity.addLevelUnlockEntity(levelUnlockEntity);
        userEntity.removeCrystals(levelUnlockEntity.getCrystalCost());
    }

    /**
     * userId to display name, for the ids given. One query instead of one per id, and ids without
     * a user - or without a name, which is most of them - simply do not appear in the result.
     */
    @Transactional
    public Map<String, String> getUserNames(Collection<String> userIds) {
        if (userIds.isEmpty()) {
            return Map.of();
        }
        Map<String, String> names = new HashMap<>();
        userRepository.findByUserIdIn(userIds).forEach(userEntity -> {
            if (userEntity.getName() != null) {
                names.put(userEntity.getUserId(), userEntity.getName());
            }
        });
        return names;
    }

    /**
     * userId to level number, for the ids given. Only for users that still exist - the history view
     * falls back to the LEVEL_UP trail, which also covers the ones already cleaned up.
     */
    @Transactional
    public Map<String, Integer> getUserLevelNumbers(Collection<String> userIds) {
        if (userIds.isEmpty()) {
            return Map.of();
        }
        Map<String, Integer> levels = new HashMap<>();
        userRepository.findByUserIdIn(userIds).forEach(userEntity -> {
            if (userEntity.getLevel() != null) {
                levels.put(userEntity.getUserId(), userEntity.getLevel().getNumber());
            }
        });
        return levels;
    }

    /** How many the backend shows of the newest users and of the newest registrations. */
    public static final int BACKEND_NEWEST = 10;
    /** At most this many search hits; a search that finds more is too wide to read anyway. */
    public static final int BACKEND_SEARCH_LIMIT = 50;

    /**
     * The backend's user tab no longer loads every user - some 3000 in November 2026, 300 more each
     * day of a campaign, and the table of all of them froze the page. It shows these short lists
     * and a search.
     */
    @Transactional
    public List<UserBackendInfo> getNewestUserBackendInfos() {
        return toBackendInfos(userRepository.findNewestForBackendInfo(PageRequest.of(0, BACKEND_NEWEST)));
    }

    @Transactional
    public List<UserBackendInfo> getNewestRegisteredUserBackendInfos() {
        return toBackendInfos(userRepository.findNewestRegisteredForBackendInfo(PageRequest.of(0, BACKEND_NEWEST)));
    }

    @Transactional
    public List<UserBackendInfo> getNewestSavedUserBackendInfos() {
        return toBackendInfos(userRepository.findNewestSavedForBackendInfo(PageRequest.of(0, BACKEND_NEWEST)));
    }

    /**
     * Name, email, user id or call sign, any part of them, case ignored. The call sign is what the
     * chat and the ticker show of an anonymous player, so it is what one comes looking with; it is
     * derived from the user id and not stored, hence matched here over all ids.
     */
    @Transactional
    public List<UserBackendInfo> searchUserBackendInfos(String query) {
        String needle = normalizeSearch(query);
        if (needle == null) {
            return List.of();
        }
        Set<String> byCallSign = userIdsWithCallSign(userRepository.findAllUserIds(), needle);
        return toBackendInfos(userRepository.searchForBackendInfo("%" + needle + "%",
                // An empty IN list is not portable SQL; an id nobody has stands in for it.
                byCallSign.isEmpty() ? Set.of("-") : byCallSign,
                PageRequest.of(0, BACKEND_SEARCH_LIMIT)));
    }

    /** Lower case and trimmed, without the LIKE wildcards; null when there is nothing to search for. */
    static String normalizeSearch(String query) {
        if (query == null) {
            return null;
        }
        String needle = query.trim().toLowerCase(Locale.ROOT).replace("%", "").replace("_", "");
        return needle.length() < 2 ? null : needle;
    }

    static Set<String> userIdsWithCallSign(Collection<String> userIds, String needle) {
        Set<String> matches = new HashSet<>();
        for (String userId : userIds) {
            if (CallSign.of(userId).toLowerCase(Locale.ROOT).contains(needle)) {
                matches.add(userId);
            }
        }
        return matches;
    }

    private List<UserBackendInfo> toBackendInfos(List<UserEntity> userEntities) {
        return userEntities.stream().map(this::userEntity2UserBackendInfo).collect(Collectors.toList());
    }

    @Transactional
    public List<UserBackendInfo> getUserBackendInfos() {
        return userRepository.findAllForBackendInfo()
                .stream()
                .map(this::userEntity2UserBackendInfo)
                .collect(Collectors.toList());
    }

    /** The history of a single user, asked for when its row in the user table is expanded. */
    public List<GameHistoryEntry> getGameHistoryEntries(String userId) {
        return historyService.loadGameHistoryEntries(userId);
    }

    public boolean shouldCheckRegisteredUser(String email) {
        return Duration.between(lastCheckedRegisteredUsers.getOrDefault(email, Instant.EPOCH), Instant.now())
                .compareTo(checkIntervalRegisteredUser) > 0;
    }

    public boolean registeredUserExists(String email) {
        return userRepository.findByEmail(email).isPresent();
    }

    public void updateLastCheckedRegisteredUser(String email) {
        lastCheckedRegisteredUsers.put(email, Instant.now());
    }

    @Transactional
    public void onClientSystemConnectionOpened(String userId) {
        var userEntity = userRepository.findByUserId(userId).orElse(null);
        if (userEntity == null) {
            // getOrCreateUserId() has just made sure the user exists, so only a delete racing the
            // handshake gets here. Never throw: this runs inside afterConnectionEstablished(), and an
            // exception there closes the fresh socket with 1011 - which the client answers with an
            // immediate reconnect, at one attempt per second for as long as the tab is open.
            logger.warn("System connection opened for unknown user {} - deleted during the handshake?", userId);
            return;
        }
        userEntity.setSystemConnectionOpened(LocalDateTime.now());
        userEntity.setSystemConnectionClosed(null);
        userRepository.save(userEntity);
    }

    @Transactional
    public void onClientSystemConnectionClosed(String userId) {
        var userEntity = userRepository.findByUserId(userId).orElse(null);
        if (userEntity == null) {
            // User may be deleted
            return;
        }
        userEntity.setSystemConnectionClosed(LocalDateTime.now());
        userRepository.save(userEntity);
    }

    /**
     * Not one transaction, on purpose. Sending the verification mail is a blocking SMTP round trip and
     * used to sit inside the transaction, between reading the user and saving him: the snapshot loaded
     * before the mail went out was written back seconds later, reverting everything the game-engine
     * thread had persisted for that row meanwhile. On 2026-08-14 it cost a player his level-up - the
     * engine wrote level 4 / xp 0, this commit put level 3 / xp 20 back, and the next quest's xp was
     * spent climbing to level 4 a second time. He ran out of quests at 20/40 xp with no way forward.
     * <p>
     * So the mail goes out first and the account data lands in one targeted update afterwards
     * ({@link UserRepository#applyRegistration}), which touches no progression column at all. A mail
     * that cannot be sent still leaves the player unregistered, as before.
     */
    public RegisterResult registerByEmail(String email, String password) {
        if (email == null || email.isEmpty()) {
            return RegisterResult.INVALID_EMAIL;
        }
        if (password == null || password.isEmpty()) {
            return RegisterResult.INVALID_PASSWORD;
        }
        var userId = getOrCreateUserIdFromContext();
        var userEntity = userRepository.findByUserId(userId).orElseThrow();
        if (userEntity.getEmail() != null) {
            logger.warn("User hase already an email. UserId {} email {}", userId, email);
        }
        SetNameError setNameError = verifyEmail(email);
        if (setNameError != null) {
            switch (setNameError) {
                case TO_SHORT:
                    return RegisterResult.INVALID_EMAIL;
                case ALREADY_USED:
                    return RegisterResult.EMAIL_ALREADY_USED;
                case UNKNOWN_ERROR:
                    return RegisterResult.UNKNOWN_ERROR;
                default:
                    logger.warn("verifyEmail(email): {}. Unknown result: {}", email, setNameError);
            }
        }
        String verificationId = UUID.randomUUID().toString().toUpperCase();
        try {
            registerService.sendEmailVerifyEmail(email, verificationId);
        } catch (Exception e) {
            logger.error("Could not send the verification email to {}", email, e);
            return RegisterResult.UNKNOWN_ERROR;
        }
        historyService.onUserLoggedIn(userEntity, currentHttpSessionId());
        userRepository.applyRegistration(userId,
                email,
                passwordEncoder.encode(password),
                verificationId,
                new Date());
        return RegisterResult.OK;
    }

    @Transactional
    public SetNameError verifyEmail(String email) {
        if (email == null || email.isEmpty()) {
            return SetNameError.TO_SHORT;
        }
        return userRepository.findByEmail(email)
                .map(userEntity -> SetNameError.ALREADY_USED)
                .orElse(null);
    }

    @Transactional
    public void mgmtDeleteUnregisteredUser(String userId) {
        userRepository.findByUserId(userId).ifPresent(userEntity -> {
            if (userEntity.createRegisterState() == UserContext.RegisterState.UNREGISTERED) {
                forgetAnonymousSessions(userEntity.getUserId());
                userRepository.delete(userEntity);
            }
        });
    }

    @Transactional
    public void mgmtDeleteUser(String userId) {
        userRepository.findByUserId(userId).ifPresent(userEntity -> {
            logger.info("Mgmt deleting user: {}", userEntity);
            forgetAnonymousSessions(userEntity.getUserId());
            userRepository.delete(userEntity);
        });
    }

    /**
     * Only the unregistered players nothing can bring back: rows from before the anonymous cookie.
     * The others come back through it after the restart as well and are left to
     * {@link #cleanupDisconnectedUnregisteredUsers()}, which runs with the planet up and can take
     * their quest progress along.
     */
    @Transactional
    public void cleanupUnregisteredUsersStartup() {
        if (isBasesStayForGood()) {
            return;
        }
        userRepository.findAll()
                .stream()
                .filter(userEntity -> userEntity.createRegisterState() == UserContext.RegisterState.UNREGISTERED)
                .filter(userEntity -> userEntity.getAnonymousToken() == null)
                .filter(this::isOnThisPlanet)   // the other planet's server cleans its own
                .forEach(userEntity -> {
                    logger.info("Removing unregistered user startup: {}", userEntity);
                    forgetAnonymousSessions(userEntity.getUserId());
                    userRepository.delete(userEntity);
                });
    }

    @Transactional
    public boolean verifyEmailVerificationId(String verificationId) {
        List<UserEntity> optionalUser = userRepository.findPendingVerificationUsers(verificationId);

        if (optionalUser.isEmpty()) {
            logger.warn("No user {} for email verification id", verificationId);
            return false;
        }

        if (optionalUser.size() > 1) {
            logger.warn("More then one User for email verification id {}. Using first user", verificationId);
        }

        UserEntity userEntity = optionalUser.get(0);

        userEntity.setVerifiedDone();
        userRepository.save(userEntity);
        return true;
    }

    @Transactional
    public void deleteUser() {
        var userId = getOrCreateUserIdFromContext();
        removeUserFromRunningPlanet(userId);
        forgetAnonymousSessions(userId);
        userRepository.delete(userRepository.findByUserId(userId).orElseThrow());
        SecurityContextHolder.clearContext();
        logger.info("User deleted: {}", userId);
    }

    /**
     * Detaches a user from the live game engine before the {@link UserEntity} is deleted: removes the
     * base and the in-memory quest progress. Both only live in the planet (and its Mongo backup), not
     * in the SQL DB. Without this the deleted user leaves an ownerless base and a quest-progress entry
     * behind, which then fail on every planet restore ({@code UserService.getUserContext} -> no value
     * present / {@code QuestService.restore() No AbstractConditionProgress for HumanPlayerId}).
     */
    private void removeUserFromRunningPlanet(String userId) {
        if (userId == null) {
            return;
        }
        try {
            deleteBaseByUser(userId);
        } catch (Throwable t) {
            logger.warn("Could not delete base of user {}", userId, t);
        }
        try {
            questService.deactivateActorCondition(userId);
        } catch (Throwable t) {
            logger.warn("Could not deactivate quest condition of user {}", userId, t);
        }
    }

    /**
     * Takes the base of an unregistered player off the planet an hour after he disconnected, and the
     * player himself once nothing can bring him back: right away without the anonymous cookie,
     * after {@link #UNREGISTERED_RETENTION_DAYS} with it. A player who returns in between keeps his
     * level, xp, quests and unlocks and places a new base.
     * <p>
     * The start region has a fixed number of spawn points ({@code ServerGameEngineConfigEntity}
     * builds a hardcoded path of 33), and a point only counts as free while at most
     * {@code positionMaxItems} base items sit within {@code positionRadius} of it. Every base that
     * stays behind occupies one for good, so the region silently fills up until
     * {@link com.btxtech.server.service.engine.StartPositionFinderService} finds nothing at all -
     * and a new player is then dropped at a random spot, possibly inside somebody else's base.
     * <p>
     * Until now the only thing that ever freed those points again was
     * {@link #cleanupUnregisteredUsersStartup()}, which runs on server start. That used to happen
     * daily because the pod was evicted for memory pressure; since the pod got its own memory
     * request that restart is gone, and with it the accidental cleanup.
     * <p>
     * Registered players keep their base regardless - they are expected to come back. So does a
     * player who saved his progress by the mail link: until 2026-11 he kept level and quests but
     * found his base gone an hour after leaving like everybody else, so saving had nothing to show
     * for itself in the game.
     * <p>
     * On the PvP planet nobody's base goes, see {@link #isBasesStayForGood()}.
     */
    @Transactional
    @Scheduled(fixedRate = 60000)
    public void cleanupDisconnectedUnregisteredUsers() {
        var now = LocalDateTime.now();
        var cutoff = now.minusMinutes(UNREGISTERED_DISCONNECT_GRACE_MINUTES);
        closeConnectionsThatEndedWithoutSayingSo(cutoff);
        Set<String> gameOpen = openGameConnectionUserIds();
        keepTheCloseStampFreshWhileTheGameIsOpen(gameOpen);
        deleteAnonymousUsersThatNeverConnected(cutoff, gameOpen);
        if (isBasesStayForGood()) {
            return;
        }
        // Only users whose connection actually closed: onClientSystemConnectionOpened() resets the
        // timestamp to null, so anyone currently playing is out of both queries by construction.
        removeBasesOfRetainedUsers(cutoff);
        for (UserEntity userEntity : userRepository.findInactiveForGood(cutoff, now.minusDays(UNREGISTERED_RETENTION_DAYS))) {
            if (!isOnThisPlanet(userEntity)) {
                continue;
            }
            if (userEntity.createRegisterState() != UserContext.RegisterState.UNREGISTERED || userEntity.getProgressSavedDate() != null) {
                continue;
            }
            logger.info("Removing unregistered user disconnected since {}: {}",
                    userEntity.getSystemConnectionClosed(), userEntity);
            // Not deleteBaseByUser(): the in-memory quest progress has to go as well, or the next
            // planet restore trips over a progress entry whose user no longer exists.
            removeUserFromRunningPlanet(userEntity.getUserId());
            forgetAnonymousSessions(userEntity.getUserId());
            userRepository.delete(userEntity);
        }
    }

    /**
     * On the PvP planet a base stands until another player or a bot destroys it, or its owner gives it
     * up: the bases of players who are away are what the others attack. The players stay as well, a
     * base without its owner fails on every planet restore ({@link #removeUserFromRunningPlanet}).
     * Decided by the planet and not by the base, because the cleanups also run before the planet and
     * its bases are restored. When the spawn points are taken, StartPositionFinderService looks for
     * another free place.
     */
    private boolean isBasesStayForGood() {
        return serverGameEngineCrudPersistence != null && serverGameEngineCrudPersistence.isPvpPlanet();
    }

    /**
     * The base only - the spawn point is what cannot wait two weeks. The quest progress stays with
     * the player: his quest is still active when he comes back, and only the base is new.
     * <p>
     * A saved player is left out by the query and checked once more before his base goes, as the
     * row deletion above does: one lookup per base actually removed, against a player losing the
     * one thing saving keeps for him.
     */
    private void removeBasesOfRetainedUsers(LocalDateTime cutoff) {
        for (String userId : userRepository.findRetainedUserIdsInactiveSince(cutoff)) {
            var playerBase = baseItemService.getPlayerBase4UserId(userId);
            if (playerBase == null) {
                continue;
            }
            if (userRepository.findByUserId(userId).map(u -> u.getProgressSavedDate() != null).orElse(false)) {
                continue;
            }
            logger.info("Removing the base of unregistered user {}, his progress waits for his return", userId);
            try {
                baseItemService.deleteBase(playerBase.getBaseId());
            } catch (Throwable t) {
                logger.warn("Could not delete base of user {}", userId, t);
            }
        }
    }

    /**
     * Writes the close timestamp for connections that ended without anybody noticing.
     *
     * The timestamp comes from the websocket close event alone and no idle timeout is configured,
     * so a socket that dies without a close frame - a locked phone, a swiped-away tab, a network
     * that stops - never produces one. The row then claims to be connected for good, and the
     * deletion above can never see it: it asks for a close time, and there is none. Measured on
     * PROD on 2026-09-16, one of the four anonymous players who had connected sat in that state,
     * and only a server restart would have cleared him.
     *
     * Repairing the missing event rather than adding a second deletion rule, on purpose. The grace
     * keeps meaning "sixty minutes after the connection ended" instead of gaining a second meaning
     * that has to be kept in step with the first. It also makes the race harmless: a player who is
     * reloading gets a close stamped and clears it again on reconnect, where a rule that deleted
     * straight away would take his base during those seconds.
     *
     * The open-connection map is the authority on who is playing, not the row - that is the whole
     * point, since the row is what is wrong.
     */
    /**
     * Whether the player belongs to the planet this server runs. A server knows only its own
     * connections: to the server of planet 2 every player of planet 1 looks disconnected. See
     * docs/game-design/planet-split.md.
     */
    private boolean isOnThisPlanet(UserEntity userEntity) {
        if (planetRouteService == null || !planetRouteService.isConfigured() || userEntity.getLevel() == null) {
            return true;
        }
        return planetRouteService.foreignPlanetPath(userEntity.getLevel().getId()) == null;
    }

    private void closeConnectionsThatEndedWithoutSayingSo(LocalDateTime cutoff) {
        var openConnections = clientSystemConnectionService.getOpenConnections();
        for (UserEntity userEntity : userRepository.findOpenSince(cutoff)) {
            if (openConnections.containsKey(userEntity.getUserId())) {
                continue;
            }
            if (!isOnThisPlanet(userEntity)) {
                // Connected to the server of his planet, not to this one
                continue;
            }
            logger.info("System connection of {} ended without a close event, opened {}",
                    userEntity.getUserId(), userEntity.getSystemConnectionOpened());
            userEntity.setSystemConnectionClosed(LocalDateTime.now());
            userRepository.save(userEntity);
        }
    }

    /**
     * A player whose system connection is gone while his game connection still runs is playing,
     * and the close stamp is moved along with him until the game connection ends too. The grace
     * then starts with his last socket, not his first.
     * <p>
     * On PROD on 2026-11-29 a phone in Instagram's browser lost its system connection at 08:39 and
     * played on over the game connection - four bot bases destroyed, level 15 - while the close stamp
     * stood at 08:39; at 09:39 the base of a player in the middle of a fight would have gone. Only a
     * network drop at 09:16 that made the browser notice and reconnect saved it.
     */
    private void keepTheCloseStampFreshWhileTheGameIsOpen(Set<String> gameOpen) {
        for (String userId : gameOpen) {
            userRepository.findByUserId(userId).ifPresent(userEntity -> {
                if (userEntity.getSystemConnectionClosed() == null) {
                    return;
                }
                userEntity.setSystemConnectionClosed(LocalDateTime.now());
                userRepository.save(userEntity);
            });
        }
    }

    private Set<String> openGameConnectionUserIds() {
        if (clientGameConnectionService == null) {
            return Set.of();
        }
        return clientGameConnectionService.getOpenConnections().keySet();
    }

    /**
     * Deletes anonymous users that never connected at all.
     *
     * Every game start writes more than one: the tracking beacon creates a user before anybody
     * plays, and only one of them goes on to open a connection. They own nothing - no base, no
     * spawn point - but no cleanup could see them either, because all of them key on a connection
     * timestamp and these have none. Eleven of the fifteen anonymous rows on PROD on 2026-09-16
     * were exactly this, arriving at about nine an hour and cleared only by a server restart.
     *
     * Measured from creation, because that is the only evidence of life such a row has. The grace
     * is the same one, which leaves a player who is still loading far more room than he needs -
     * the connection opens seconds after the user is created, and opening it takes the row out of
     * this query.
     */
    private void deleteAnonymousUsersThatNeverConnected(LocalDateTime cutoff, Set<String> gameOpen) {
        var cutoffDate = Date.from(cutoff.atZone(ZoneId.systemDefault()).toInstant());
        for (UserEntity userEntity : userRepository.findNeverConnectedBefore(cutoffDate)) {
            if (!isOnThisPlanet(userEntity)) {
                continue;
            }
            if (userEntity.createRegisterState() != UserContext.RegisterState.UNREGISTERED) {
                continue;
            }
            if (gameOpen.contains(userEntity.getUserId())) {
                continue;
            }
            logger.info("Removing anonymous user that never connected, created {}: {}",
                    userEntity.getCreationDate(), userEntity.getUserId());
            forgetAnonymousSessions(userEntity.getUserId());
            userRepository.delete(userEntity);
        }
    }

    @Scheduled(fixedRate = 60000)
    @Transactional
    public void cleanupUnverifiedUsersAfter24h() {
        if (isBasesStayForGood()) {
            return;
        }
        var cutoff = LocalDateTime.now().minusHours(24);
        List<UserEntity> oldUnverified = userRepository.findUnverifiedUsersOlderThan(cutoff);

        for (UserEntity user : oldUnverified) {
            if (!isOnThisPlanet(user)) {
                continue;   // his base is on the other planet's server, which deletes him
            }
            logger.info("Deleting unverified user older than 24h: {}", user);
            removeUserFromRunningPlanet(user.getUserId());
            forgetAnonymousSessions(user.getUserId());
            userRepository.delete(user);
        }
    }


    private void deleteBaseByUser(String userId) {
        var playerBase = baseItemService.getPlayerBase4UserId(userId);
        if (playerBase != null) {
            baseItemService.deleteBase(playerBase.getBaseId());
        }
    }

    @Transactional
    public SetNameResult setName(String name) {
        SetNameError setNameError = verifySetName(name);
        if (setNameError != null) {
            return new SetNameResult().errorResult(setNameError);
        }
        var userId = getOrCreateUserIdFromContext();
        UserEntity userEntity = userRepository.findByUserId(userId).orElseThrow();
        userEntity.setName(name);
        userRepository.save(userEntity);
        serverGameEngineControl.updateUserName(userId, name);
        return new SetNameResult().userName(name);
    }

    @Transactional
    public SetNameError verifySetName(String name) {
        if (name == null || name.isEmpty()) {
            return SetNameError.TO_SHORT;
        }

        if (name.length() < 3) {
            return SetNameError.TO_SHORT;
        }
        UserContext userContext = getUserContextFromContext();
        if (!userContext.registered()) {
            throw new IllegalStateException("Only registered user chan set a name: " + userContext);
        }
        if (userContext.emailNotVerified()) {
            throw new IllegalStateException("Only email verified user can set a name: " + userContext);
        }
        if (userContext.checkName()) {
            throw new IllegalStateException("The name has already been set: " + userContext);
        }

        // "Razarion" and "Razarion AI" are the chat's own voices (ChatService); nobody may write as them
        if (name.trim().toLowerCase().startsWith("razarion") || userRepository.existsByNameIgnoreCase(name)) {
            return SetNameError.ALREADY_USED;
        }

        return null;
    }
}
