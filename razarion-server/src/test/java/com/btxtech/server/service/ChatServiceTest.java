package com.btxtech.server.service;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * What lets anonymous players into the chat without letting a flood in: a stable guest name, a
 * cleaned and capped message, and a limit per player.
 */
class ChatServiceTest {
    private final ChatService chatService = new ChatService(null, null, null, null);

    @Test
    void guestNameIsTheTickerCallSign() {
        String name = ChatService.guestName("761c5379-30b3-4616-a208-4a34431f9d8e");
        assertEquals(name, ChatService.guestName("761c5379-30b3-4616-a208-4a34431f9d8e"));
        assertEquals(com.btxtech.server.rest.CallSign.of("761c5379-30b3-4616-a208-4a34431f9d8e"), name);
        assertTrue(name.matches("[A-Z][a-z]+-\\d{2}"), name);
    }

    @Test
    void keepsOnlyTheShortcodeOfAnInstagramLink() {
        assertEquals("https://www.instagram.com/reel/Dfm54pojyCd/",
                ChatService.normalizeInstagramUrl("https://www.instagram.com/reel/Dfm54pojyCd/?utm_source=ig_embed&utm_campaign=loading"));
        assertEquals("https://www.instagram.com/reel/Dfm54pojyCd/", ChatService.normalizeInstagramUrl("https://instagram.com/razariongame/reel/Dfm54pojyCd"));
        assertEquals("https://www.instagram.com/p/Dfm54pojyCd/", ChatService.normalizeInstagramUrl(" https://www.instagram.com/p/Dfm54pojyCd/ "));
    }

    @Test
    void refusesWhatIsNotAnInstagramPost() {
        assertNull(ChatService.normalizeInstagramUrl("https://evil.example/reel/Dfm54pojyCd/"));
        assertNull(ChatService.normalizeInstagramUrl("https://www.instagram.com/razariongame/"));
        assertNull(ChatService.normalizeInstagramUrl("javascript:alert(1)"));
        assertNull(ChatService.normalizeInstagramUrl("https://www.instagram.com/reel/<script>/"));
        assertNull(ChatService.normalizeInstagramUrl(null));
    }

    @Test
    void leftNoobIslandNamesThePlayer() {
        assertEquals("Falcon-42 just left the Noob Island and landed on the mainland!", ChatService.leftNoobIslandText("Falcon-42"));
    }

    @Test
    void cleanTrimsJoinsLinesAndCaps() {
        assertEquals("how do i play", ChatService.clean("  how do i play \n", 300));
        assertEquals("a b", ChatService.clean("a\r\nb", 300));
        assertEquals(300, ChatService.clean("x".repeat(1000), 300).length());
        assertEquals("", ChatService.clean(null, 300));
    }

    @Test
    void oneMessagePerGap() {
        assertTrue(chatService.allowed("a", 0));
        assertFalse(chatService.allowed("a", ChatService.MIN_GAP_MS - 1));
        assertTrue(chatService.allowed("a", ChatService.MIN_GAP_MS));
        // Somebody else is not held up by it
        assertTrue(chatService.allowed("b", 1));
    }

    @Test
    void burstPerWindow() {
        long t = 0;
        for (int i = 0; i < ChatService.BURST; i++, t += ChatService.MIN_GAP_MS) {
            assertTrue(chatService.allowed("a", t));
        }
        assertFalse(chatService.allowed("a", t));
        // Once the window has moved past the first one, there is room again
        assertTrue(chatService.allowed("a", ChatService.WINDOW_MS + 1));
    }

    /**
     * Planet split: two servers, one chat. A message of the other planet's server reaches this one's
     * players through the database; one written here, already sent, is not sent a second time.
     */
    @Test
    void relaysTheOtherServersMessagesOnly() {
        var repository = org.mockito.Mockito.mock(com.btxtech.server.repository.ChatMessagesRepository.class);
        var connections = org.mockito.Mockito.mock(com.btxtech.server.gameengine.ClientSystemConnectionService.class);
        var relaying = new ChatService(repository, null, connections, null);
        org.mockito.Mockito.when(repository.findTopByOrderByIdDesc()).thenReturn(java.util.Optional.of(message(4L)));
        relaying.relayFromOtherServers();   // starts after the newest message
        var mine = message(5L);
        org.mockito.Mockito.when(repository.save(org.mockito.ArgumentMatchers.any())).thenReturn(mine);
        relaying.answer("Hello");
        var theirs = message(6L);
        org.mockito.Mockito.when(repository.findTop200ByIdGreaterThanOrderByIdAsc(4L)).thenReturn(java.util.List.of(mine, theirs));

        relaying.relayFromOtherServers();

        org.mockito.Mockito.verify(connections, org.mockito.Mockito.times(2)).sendChatMessage(org.mockito.ArgumentMatchers.any());
        org.mockito.Mockito.verify(repository).findTop200ByIdGreaterThanOrderByIdAsc(4L);
    }

    private static com.btxtech.server.model.ChatMessageEntity message(long id) {
        var entity = new com.btxtech.server.model.ChatMessageEntity().init(null, "x", "text " + id);
        org.springframework.test.util.ReflectionTestUtils.setField(entity, "id", id);
        return entity;
    }
}
