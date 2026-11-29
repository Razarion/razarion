package com.btxtech.server.model.tracking;

/**
 * What the visitor was holding, as far as the user agent admits it.
 * <p>
 * UNKNOWN is not a device but a missing user agent: the later beacons of a cookie-less browser
 * arrive without one, and a crawler sends none at all. It is a value of its own rather than being
 * folded into the desktops, because how much of the traffic cannot be classified is worth reading.
 */
public enum TrackingDevice {
    MOBILE,
    TABLET,
    DESKTOP,
    UNKNOWN;

    /**
     * Tablet before mobile: an Android tablet carries "Android" too. iPadOS sends a Macintosh user
     * agent with no phone token at all and therefore lands in DESKTOP - the same error the Controls
     * tab reports rather than corrects, because correcting it would be a guess.
     * <p>
     * Kept in step with classifyDevice() in first-interaction-analyzer.ts, so the funnel and this
     * agree on what a phone is.
     */
    public static TrackingDevice of(String userAgent) {
        if (userAgent == null || userAgent.isEmpty()) {
            return UNKNOWN;
        }
        String normalized = userAgent.toLowerCase();
        if (normalized.contains("ipad") || normalized.contains("tablet")) {
            return TABLET;
        }
        if (normalized.contains("mobile") || normalized.contains("android")
                || normalized.contains("iphone") || normalized.contains("ipod")) {
            return MOBILE;
        }
        // The Facebook app fetching for itself sends only its own token - no browser string, and
        // therefore none of the words above. FB4A is Facebook for Android and FBIOS is Facebook for
        // iOS, so the device is known exactly; without this the whole lot counted as desktops. See
        // isAppFetch for what those rows are.
        if (normalized.startsWith("[fban/fb4a")) {
            return MOBILE;
        }
        if (normalized.startsWith("[fban/fbios")) {
            return MOBILE;
        }
        return DESKTOP;
    }

    /**
     * Whether the Facebook app fetched this page for itself rather than a browser showing it to
     * somebody. Such a request carries the app's token alone, with no browser string in front of
     * it - a real in-app browser sends the full Mozilla string and appends the token.
     * <p>
     * Over seven days of PROD these 952 requests produced: no play click, no exit event, no game
     * page and no client start, and not one of them was ever reported visible. They are the app
     * warming a link, and counting them as landing page views made every Meta conversion rate a
     * fifth too small.
     * <p>
     * Kept as a row rather than dropped at the door - how much of this there is, is worth reading -
     * but it is not part of any funnel denominator.
     */
    public static boolean isAppFetch(String userAgent) {
        return userAgent != null && userAgent.trim().toLowerCase().startsWith("[fban");
    }

    /**
     * Link previews, safety scanners, search engines and headless browsers - machines that open a
     * link nobody is looking at.
     * <p>
     * The own posts' links (utm_source social-*) were the case that showed it: 15.-28.11.2026
     * facebookexternalhit opened them 1829 times, about twenty times for every Facebook post, while
     * the posts themselves reached two or three people each; YouTube's links were opened by
     * Google-Safety and Googlebot. "Own posts" looked like the second channel after the ads and
     * brought three players in two months.
     * <p>
     * Kept as rows like {@link #isAppFetch}, kept out of every funnel denominator. Matched as whole
     * names, not as "bot" alone: CUBOT is a phone.
     * <p>
     * Kept in step with isCrawler() in first-interaction-analyzer.ts.
     */
    public static boolean isCrawler(String userAgent) {
        return userAgent != null && CRAWLER.matcher(userAgent).find();
    }

    private static final java.util.regex.Pattern CRAWLER = java.util.regex.Pattern.compile(
            "facebookexternalhit|facebookcatalog|meta-externalagent|google-safety|googlebot|google-inspectiontool"
                    + "|adsbot-google|mediapartners-google|headlesschrome|bingbot|twitterbot|applebot|yandexbot"
                    + "|duckduckbot|petalbot|ahrefsbot|semrushbot|gptbot|claudebot|bytespider|identity evaluator"
                    + "|crawler|spider",
            java.util.regex.Pattern.CASE_INSENSITIVE);

    /** Not a person looking at the page: the Facebook app warming a link, or a crawler. */
    public static boolean isMachine(String userAgent) {
        return isAppFetch(userAgent) || isCrawler(userAgent);
    }
}
