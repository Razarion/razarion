package com.btxtech.client.jso;

import org.teavm.jso.JSBody;

/**
 * The path of the server that runs the player's planet: "" for the root, "/planet2" for the
 * second one. Every REST call and the connection of the game go there. Remembered in the
 * localStorage, so a start costs no extra request; a server that runs another planet answers
 * the cold context with the right path and the client reloads. See
 * docs/game-design/planet-split.md.
 */
public final class PlanetPath {
    private PlanetPath() {
    }

    @JSBody(script = "try { var v = window.localStorage.getItem('razarion.planetPath'); return v ? v : ''; } catch (e) { return ''; }")
    public static native String get();

    @JSBody(params = {"path"}, script = "try { if (path) { window.localStorage.setItem('razarion.planetPath', path); } else { window.localStorage.removeItem('razarion.planetPath'); } } catch (e) {}")
    public static native void set(String path);

    /**
     * Counts a redirect to the server of another planet and says whether it may happen: at most
     * twice a minute per tab. More means two servers disagree about the player and send him back
     * and forth - a reload loop that only closing the tab ended (PROD 2026-12-28).
     */
    @JSBody(script = "try { var now = Date.now(); var raw = window.sessionStorage.getItem('razarion.planetBounces');"
            + " var list = (raw ? JSON.parse(raw) : []).filter(function (t) { return now - t < 60000; });"
            + " if (list.length >= 2) { return false; }"
            + " list.push(now); window.sessionStorage.setItem('razarion.planetBounces', JSON.stringify(list)); return true;"
            + " } catch (e) { return true; }")
    public static native boolean mayBounce();

    /**
     * The url with the planet's path in front, for an absolute path of this origin.
     */
    public static String prefix(String url) {
        if (url != null && url.startsWith("/")) {
            return get() + url;
        }
        return url;
    }
}
