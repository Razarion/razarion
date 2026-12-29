<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <title>Privacy Policy – Razarion</title>
    <base href="/">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="description" content="What Razarion stores, why, and how to have it removed.">
    <link rel="icon" type="image/x-icon" href="/favicon.ico">
    <style>
        /* The same tokens as the landing page (index.ftl), inline for the same reason: no request
           in front of the first paint. Kept plain on purpose - a reviewer reads this page, nobody
           plays it, so none of the cockpit's animation is repeated here. */
        *{margin:0;padding:0;box-sizing:border-box}
        body{font-family:'Segoe UI',system-ui,-apple-system,sans-serif;background:#0a0a12;color:#cfe0f0;line-height:1.7}
        .wrap{max-width:760px;margin:0 auto;padding:3rem 1.5rem 5rem}
        a{color:#63c8ff}
        a:hover{color:#f73}
        h1{font-size:clamp(1.6rem,4vw,2.2rem);color:#fff;letter-spacing:0.06em;text-transform:uppercase;line-height:1.2}
        h2{font-size:1.15rem;color:#fff;margin:2.4rem 0 0.7rem;letter-spacing:0.04em}
        h3{font-size:1rem;color:#63c8ff;margin:1.4rem 0 0.4rem;font-weight:600}
        p{margin:0.7rem 0}
        ul{margin:0.6rem 0 0.6rem 1.3rem}
        li{padding:0.15rem 0}
        code{font-family:ui-monospace,'Cascadia Mono',Consolas,monospace;font-size:0.9em;color:#8ba3ba}
        .updated{color:#8ba3ba;font-size:0.9rem;margin-top:0.6rem}
        .lead{border-bottom:1px solid rgba(99,200,255,0.35);padding-bottom:1.2rem}
        .note{border-left:3px solid #f73;padding:0.6rem 0 0.6rem 1rem;margin:1.2rem 0;color:#e6eef7}
        footer{margin-top:3rem;padding-top:1.2rem;border-top:1px solid rgba(99,200,255,0.2);font-size:0.9rem;color:#8ba3ba}
        footer a{margin-right:1.2rem}
    </style>
</head>
<body>
<div class="wrap">
    <div class="lead">
        <h1>Privacy Policy</h1>
        <p class="updated">Razarion &middot; last updated 17 November 2026</p>
    </div>

    <p>Razarion is a free, nonprofit, open-source browser game. This page says what it stores about
        you, why, and how to have it removed. It is short because there is not much to describe: the
        site carries no advertising scripts, pixels or third-party analytics. What it does tell the
        advertising platforms is described in section 5.</p>

    <h2>1. Who is responsible</h2>
    <p>Beat Keller, operator of Razarion (<a href="https://razarion.com">razarion.com</a>).<br>
        Contact: <a href="mailto:beat.keller@btxtech.com">beat.keller@btxtech.com</a></p>

    <h2>2. What is stored</h2>

    <h3>Account data &mdash; only if you register</h3>
    <ul>
        <li>Your email address, used to verify the account and to reset a forgotten password</li>
        <li>Your password, stored only as a bcrypt hash &mdash; never in readable form</li>
        <li>Your player name, and the dates the account was created and verified</li>
    </ul>
    <p>You can play without registering. An unregistered visit stores no account data at all &mdash;
        only the game data below, found again on your next visit through a cookie (section 4).</p>

    <h3>Saving your progress &mdash; only if you choose to</h3>
    <p>"Save progress" lets you keep your game without an account and without a password, and
        continue it on another device:</p>
    <ul>
        <li><strong>By email.</strong> The address you type is used once, to send you a link. It is
            not stored. What is stored is a fingerprint of it (a SHA-256 hash), which lets the same
            address find your game again and cannot be turned back into the address. The link works
            once and for 30 minutes; only a hash of it is stored either.</li>
        <li><strong>With Facebook.</strong> Only Facebook's public profile permission is asked for,
            and of it only the id Facebook issues for Razarion is read &mdash; no name, no email
            address, no friends, no posts. That id, too, is stored only as a fingerprint.</li>
    </ul>
    <p>We cannot write to you from either fingerprint, and we do not.</p>

    <h3>Game data</h3>
    <p>The state of your base and your progress: level, experience, crystals, active and completed
        quests, inventory, unlocked units, and when your client connected and disconnected. This is
        the game itself &mdash; without it there is nothing to return to.</p>

    <h3>Visit data</h3>
    <p>When a page is opened, one record is written describing the visit:</p>
    <ul>
        <li>Which page, and the time the server received the request</li>
        <li>Your browser's user-agent string and the page you arrived from</li>
        <li>A session identifier, so several requests from one visit are counted as one visit</li>
        <li>Campaign parameters carried by the link you clicked &mdash; <code>utm_source</code>,
            <code>utm_medium</code>, <code>utm_campaign</code>, <code>fbclid</code>,
            <code>twclid</code>, <code>rdt_cid</code> &mdash; and the raw query string</li>
        <li>How the page performed and how it was used: load time, first paint, image load, time on
            page, viewport size, scroll depth, whether the page was ever visible, whether it was
            touched, whether the button was pressed, and how the page was left</li>
    </ul>

    <div class="note">
        <strong>Your IP address is not stored.</strong> It is not written to the visit record and
        not kept anywhere else. The one exception: so that the save-progress form cannot be used to
        flood somebody's inbox, the mails asked for from an IP address are counted in the server's
        memory for one hour &mdash; never written to disk or a database. Neither is anything else that would identify you personally to us,
        if you have not registered.
    </div>

    <h2>3. Why it is stored</h2>
    <ul>
        <li><strong>Account data</strong> &mdash; to give you an account and keep it yours. Without
            an email address a lost password cannot be reset.</li>
        <li><strong>Game data</strong> &mdash; to run the game and let you continue where you left
            off.</li>
        <li><strong>Reports to advertising platforms</strong> &mdash; to measure whether an ad
            brings players who actually play, and to let the platform show it to more people like
            them. Razarion is free and nonprofit; the ads are how new players find it.</li>
        <li><strong>Visit data</strong> &mdash; to see where visitors come from and why most of them
            leave before the game has loaded. It is read as counts, not as individual behaviour, and
            it is what tells us which parts of the game are too slow to reach.</li>
    </ul>

    <h2>4. Cookies and storage on your device</h2>
    <p>One session cookie, set by the web server so that a series of requests is recognised as one
        session. It expires when the browser session ends.</p>
    <p>One more cookie, <code>raz_anon</code>: a random token that brings you back to your own game
        when you return without an account. It lasts 30 days from your last visit, or 400 days once
        you have saved your progress, and holds nothing but that token.</p>
    <p>A third, <code>raz_visit</code>, is a random key for one start of the game. It keeps the first
        requests of the page together as one player and is gone after ten minutes.</p>
    <p>Two values are kept in your browser's local storage, which &mdash; unlike the session
        cookie &mdash; survives closing the browser:</p>
    <ul>
        <li><code>razVisitor</code> &mdash; a random, opaque name for this browser. It exists so
            that two visits from one browser can be told apart from two visits by two people. It is
            not your account, it restores nothing, and it is sent to this server only.</li>
        <li><code>razBoot</code> &mdash; which version of the loading screen this browser was
            given, so that it keeps the same one on the next visit instead of changing every time.</li>
    </ul>
    <p>Clearing your browser's site data for razarion.com removes all of them, and the site works
        exactly as before afterwards.</p>
    <p>There are no advertising cookies, no analytics cookies, and no third-party scripts, pixels or
        fonts on this site. The links to GitHub, X, Instagram and Facebook are ordinary
        links: they load nothing until you click them.</p>

    <h2>5. Who else can see it</h2>
    <ul>
        <li><strong>Hosting.</strong> The servers and databases run on Google Cloud Platform, which
            processes the data on our behalf and for no other purpose.</li>
        <li><strong>Email delivery.</strong> Verification, password-reset and save-progress messages
            are sent through an SMTP provider, which sees the recipient address and the message.</li>
        <li><strong>Facebook</strong>, only if you choose "Continue with Facebook": Facebook learns
            that you logged in to Razarion, as described in the
            <a href="https://www.facebook.com/privacy/policy" target="_blank" rel="noopener">Meta
            Privacy Policy</a>. You can remove Razarion in your Facebook settings at any time; Facebook
            then tells us, and we delete the stored fingerprint.</li>
        <li><strong>Advertising platforms.</strong> The campaign parameters above come from links we
            place on X, Meta (Facebook, Instagram) and Reddit. <em>Only if you arrived through such
            an ad</em>, our server reports back to that platform which steps of the game the click
            led to &mdash; the page was opened, the game started, the first base was placed, a quest
            was passed, a level was reached &mdash; so that the platform can show the ad to people
            likely to play. Each report carries the click id the platform itself put into the link
            (<code>fbclid</code>, <code>twclid</code>, <code>rdt_cid</code>), the step and its time;
            to Meta also your browser's user-agent string. No name, no email address, no IP address
            and nothing about your game beyond the step is sent. Which game a click id belongs to is
            held in the server's memory only and is gone when the server restarts (the click id
            itself is part of the visit record above). Without an ad click nothing is reported at all. What the platforms do with
            the reports is governed by their own privacy policies.</li>
    </ul>
    <p>Your data is never sold, never traded, and never used to build an advertising profile.</p>

    <h2>6. Google account data</h2>
    <p>Razarion publishes its own gameplay clips to its own YouTube channel using a tool built on
        YouTube Data API v3. That tool authorises with the operator's Google account and no other.
        It uses the scopes <code>youtube.upload</code> and <code>youtube</code> for one purpose:
        uploading a video and its thumbnail to the Razarion channel. It reads no other channel, and
        the refresh token it receives is stored locally on the operator's own machine.</p>
    <p>No visitor's Google account is ever accessed, and no visitor data is sent to Google as part
        of it.</p>
    <p>Razarion's use of information received from Google APIs adheres to the
        <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank"
           rel="noopener">Google API Services User Data Policy</a>, including the Limited Use
        requirements.</p>
    <p>What YouTube does with the videos once they are on the channel is governed by the
        <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube Terms of
        Service</a>, and what Google does with data it receives by the
        <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google Privacy
        Policy</a>.</p>

    <h3>Revoking it, and deleting what it holds</h3>
    <p>The authorisation can be withdrawn at any time at
        <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener">Google's
        permissions page</a>. It takes effect immediately: the stored token stops working and no
        further upload is possible without authorising again.</p>
    <p>The only thing kept from Google is that refresh token, in a file on the operator's own
        machine, plus the id of each video uploaded so the same clip is not uploaded twice. Deleting
        that file removes both. No Google account data is stored on any server, shared with anyone,
        or used for anything other than uploading to the Razarion channel.</p>

    <h2>7. How long it is kept</h2>
    <ul>
        <li><strong>Account and game data</strong> &mdash; until you ask for the account to be
            deleted.</li>
        <li><strong>Game data without an account</strong> &mdash; 14 days after your last visit, unless
            you saved your progress; then until you ask for it to be deleted.</li>
        <li><strong>Visit data</strong> &mdash; kept as long as it is useful for the traffic
            statistics it was collected for, and deleted once it is not.</li>
    </ul>

    <h2>8. Your rights</h2>
    <p>You can ask what is stored about you, have it corrected, have it deleted, object to its use,
        or receive a copy. Write to
        <a href="mailto:beat.keller@btxtech.com">beat.keller@btxtech.com</a> and you will get an
        answer. Deleting your account removes your account data and your game data.</p>

    <h2>9. Changes</h2>
    <p>If this policy changes, the date at the top changes with it. Razarion is open source &mdash;
        the code that does the storing described here can be read at
        <a href="https://github.com/Razarion/razarion" target="_blank" rel="noopener">github.com/Razarion/razarion</a>.</p>

    <footer>
        <a href="/">Home</a><a href="/terms">Terms of Service</a>
    </footer>
</div>
</body>
</html>
